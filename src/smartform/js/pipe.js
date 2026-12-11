// =====================================================================================================================
// THE PIPE-DELIMITED RECORDS (the old smart form's barcode text), built from the form file's position table.
//
// What this does: instead of the JSON text, the QR codes of this form carry 4 "records". A record is one long line of
// positions, and every position ends with the "|" sign (a "pipe"), like this:
//   LC01|2026-03-05|USD|1250.50|...|
// What goes in each position is decided by the form file (FORM["pipe"]), which is pasted in below as lcPipe.
//
// lcPipe = [record 1's entries, record 2's entries, ...]. Each entry describes one position (the old "1_01" ... "4_03").
// An entry can be any ONE of these:
//   {"c": text}                         a fixed text, the same every time
//   {"id": q}                           the answer to question q, as typed. It can also have:
//                                         "max": cut the answer to this many characters
//                                         "as": "amount" (1250 -> 1250.00) or "date" (05/03/2026 -> 2026-03-05)
//                                         "codes": {answer: code}  (an answer that is not listed gives nothing)
//   {"lines": [q, ...]}                 each answer that is not blank, inside [ ]       e.g. [Line one][Line two]
//   {"join": [q, ...]}                  the answers that are not blank, with one space between
//   {"tpl": {"when": tick box, "parts": [...]}}   a sentence. Its parts are text with {q} marks (each is replaced by
//                                       the answer to q), or ["map", q, {answer: text}], or
//                                       ["list", q, separator, [[option, text], ...]], or ["if", q, text if answered, else text]
//   {"qty": {"on", "o", "c", "head", "tail"}}      "head IN n ORIGINALS AND m COPIES<tail>."
// Any entry may also have:
//   "if": [q, [answers]]    the position is blank unless the answer to q is one of these
//   "d"                     a text to use when the result is blank
//   "chop": true            wrap the result into lines (see lcPipeChop)
// =====================================================================================================================
var lcPipe = __PIPE__;

// The ids of the paragraph questions (the entries with "chop"): the only ones whose Enter key is kept. Worked out the
// first time it is needed (null until then).
var lcPipeLong = null;

// ---------------------------------------------------------------------------------------------------------------------
// lcPipeAnswers(d): every answer, by question id.
//   d  the PDF document.
// Returns {question id: answer}: text as typed (not trimmed); a ticked tick box is "true" (not there when not ticked);
// a "tick any" question is the list of ticked options.
//
// The records' own signs | [ ] { } and line breaks must never come from an answer. The keystroke filter refuses to type
// them, but a value put in by other means (an import, autofill, a pasted new line) skips that filter. So each one is
// turned into a space. Only the paragraph questions keep Enter: the records write it as {}, and any kind of line
// break there counts as one Enter (a carriage return, "\r").
// ---------------------------------------------------------------------------------------------------------------------
function lcPipeAnswers(d) {
  var GROUPS = {__GROUPS__};   // "tick any" questions: question id -> its list of options
  var answers = {};
  var i, j, n, field, partOfGroup, text, entry, k;

  // First time only: which questions are paragraph questions?
  if (!lcPipeLong) {
    lcPipeLong = {};
    for (i = 0; i < lcPipe.length; i++) {
      for (j = 0; j < lcPipe[i].length; j++) {
        entry = lcPipe[i][j];
        if (!entry.chop) continue;
        if (entry.id) lcPipeLong[entry.id] = 1;
        for (k = 0; entry.join && k < entry.join.length; k++) lcPipeLong[entry.join[k]] = 1;
      }
    }
  }

  // The box's name is kept in the variable n and the line below is written in exactly this way on purpose: build_all.py
  // finds that line and adds a filter to it, so that one form of the joined PDF does not read another form's boxes.
  for (i = 0; i < d.numFields; i++) {
    n = d.getNthFieldName(i);
    if (/^__/.test(n) || /__list$/.test(n)) continue;   // the form's own helper boxes and the date drop-down lists
    field = d.getField(n);
    if (!field || field.type == "button" || field.type == "signature") continue;

    // One option of a "tick any" question is named "<question>__<number>".
    partOfGroup = /^(.+)__(\d+)$/.exec(n);
    if (partOfGroup && GROUPS[partOfGroup[1]]) {
      if (field.value != "Off") {
        if (!answers[partOfGroup[1]]) answers[partOfGroup[1]] = [];
        answers[partOfGroup[1]].push(GROUPS[partOfGroup[1]][+partOfGroup[2]]);
      }
      continue;
    }
    if (field.type == "checkbox") {
      if (field.value != "Off") answers[n] = "true";
      continue;
    }
    if (field.type == "radiobutton") {
      text = field.value == "Off" ? "" : String(field.value);
    } else {
      text = String(field.valueAsString);
    }
    if (lcPipeLong[n]) {
      // A paragraph: every kind of line break becomes one carriage return (Enter); the other special signs become spaces.
      text = text.replace(/\r\n|\n/g, "\r").replace(/[|\[\]{}]/g, " ");
    } else {
      // An ordinary answer: the special signs and all line breaks become spaces.
      text = text.replace(/[|\[\]{}\r\n]/g, " ");
    }
    if (text !== "") answers[n] = text;
  }
  return answers;
}

// ---------------------------------------------------------------------------------------------------------------------
// lcPipeChop(text): long text in lines, as the old form wrote it.
//   Leading and trailing blanks and Enters are dropped.
//   Up to 65 characters: kept as one line (an Enter inside becomes {}).
//   Longer: cut at spaces into lines. Each line is padded with spaces to 65 characters and followed by {}.
//   A single word longer than 65 characters is cut at 65. With Enters inside, each paragraph is cut on its own.
// Returns "" for nothing.
// Example (with a line length of 10 instead of 65): "aaa bbb ccc ddd" -> "aaa bbb   {}ccc ddd"
// ---------------------------------------------------------------------------------------------------------------------
function lcPipeChop(text) {
  var MAX = 65;   // characters in a line

  // Without blanks at the start and the end.
  function trim(text) {
    return text.replace(/^\s+/, "").replace(/\s+$/, "");
  }
  // Without Enters (carriage returns) at the start and the end.
  function trimEnters(text) {
    return text.replace(/^\r+/, "").replace(/\r+$/, "");
  }
  // Adds spaces to the end until the line is MAX characters long.
  function padLine(line) {
    while (line.length < MAX) line += " ";
    return line;
  }
  // Text without spaces, cut into lines of MAX characters, each followed by {} (the last piece has none).
  function cutIntoLines(piece) {
    var result = "";
    while (piece.length > 0) {
      if (piece.length > MAX) {
        result += piece.slice(0, MAX) + "{}";
        piece = piece.slice(MAX);
      } else {
        result += piece;
        piece = "";
      }
    }
    return result;
  }
  // Text with spaces but no Enter inside: fills the lines word by word.
  function fillByWords(paragraph) {
    var words = paragraph.split(" ");
    var lines = [];        // the finished lines
    var line = "";         // the line being filled (each word is followed by a space)
    var result = "";
    var i;
    for (i = 0; i < words.length; i++) {
      if (words[i].length > MAX) words[i] = cutIntoLines(words[i]);   // a word too long for a line is cut first
    }
    for (i = 0; i < words.length; i++) {
      if ((line + words[i]).length > MAX) {
        // The word does not fit on this line.
        if (words[i].length <= MAX) {
          // Finish this line and try the same word again on a fresh one.
          i--;
          lines.push(padLine(line) + "{}");
          line = "";
        } else {
          // A cut-up long word: finish this line if it has something, then the word has its own line(s).
          if (line !== "") line = padLine(line) + "{}";
          lines.push(line + words[i] + " ");
          line = "";
        }
      } else {
        line += words[i] + " ";
      }
    }
    if (line !== "") lines.push(line);
    // Join the lines; the very last space (after the last word) is not wanted.
    for (i = 0; i < lines.length; i++) {
      if (i == lines.length - 1 && lines[i].slice(-1) == " ") result += lines[i].slice(0, lines[i].length - 1);
      else result += lines[i];
    }
    return result;
  }
  // Text with Enters inside: each paragraph on its own, with {} between paragraphs.
  // hasSpaces: the text has spaces, so fill by words (and do not trim); otherwise trim each paragraph and cut it.
  function paragraphs(whole, hasSpaces) {
    var parts = whole.split("\r");
    var result = "";
    var i;
    for (i = 0; i < parts.length; i++) {
      if (hasSpaces) {
        if (parts[i].length > MAX) parts[i] = fillByWords(parts[i]);
      } else {
        parts[i] = cutIntoLines(trim(parts[i]));
      }
      result += parts[i] + (i < parts.length - 1 ? "{}" : "");
    }
    return result;
  }

  if (text == null || text.length <= 0) return "";
  text = trim(trimEnters(text));
  if (text.length <= 0) return "";
  // Short enough for one line: as it is (each Enter inside becomes {}).
  if (text.length <= MAX) return trim(text.replace(/\r/g, "{}"));
  var hasSpace = text.indexOf(" ") > 0;
  var hasEnter = text.indexOf("\r") > 0;
  if (!hasSpace) return hasEnter ? paragraphs(text, false) : cutIntoLines(text);
  return hasEnter ? paragraphs(text, true) : fillByWords(text);
}

// ---------------------------------------------------------------------------------------------------------------------
// lcPipeValue(entry, answers): the text of ONE position (see the list of entry kinds at the top).
//   entry    one entry of lcPipe.
//   answers  the answers by question id (from lcPipeAnswers).
// Returns the text, without the "|" that follows it.
// ---------------------------------------------------------------------------------------------------------------------
function lcPipeValue(entry, answers) {
  var value = "";

  // The answer to question id as text ("" if there is none, or if it is a list).
  function answerOf(id) {
    var answer = answers[id];
    return typeof answer == "string" ? answer : "";
  }
  // Is item one of the items of list?
  function has(list, item) {
    for (var i = 0; i < list.length; i++) {
      if (list[i] == item) return true;
    }
    return false;
  }
  // Replaces every {question id} in the text by that question's answer.
  function fill(template) {
    return template.replace(/\{(\w+)\}/g, function (mark, id) { return answerOf(id); });
  }

  // {"lines": [q, ...]}: each answer that is not blank, inside [ ].
  function linesValue() {
    var result = "";
    for (var i = 0; i < entry.lines.length; i++) {
      if (answerOf(entry.lines[i]) !== "") result += "[" + answerOf(entry.lines[i]) + "]";
    }
    return result;
  }

  // {"join": [q, ...]}: the answers that are not blank, one space between.
  function joinValue() {
    var filled = [];
    for (var i = 0; i < entry.join.length; i++) {
      if (answerOf(entry.join[i]) !== "") filled.push(answerOf(entry.join[i]));
    }
    return filled.join(" ");
  }

  // {"tpl": ...}: a sentence made of parts. It is blank unless its tick box ("when") is ticked.
  function templateValue() {
    var template = entry.tpl;
    var result = "";
    var part, picks, ticked, m;
    if (answerOf(template.when) != "true") return "";
    for (var i = 0; i < template.parts.length; i++) {
      part = template.parts[i];
      if (typeof part == "string") {
        result += fill(part);                                    // plain text, with {question} marks
      } else if (part[0] == "map") {
        // ["map", q, {answer: text}]: the text that goes with the answer to q (nothing if the answer is not listed)
        result += fill(part[2].hasOwnProperty(answerOf(part[1])) ? part[2][answerOf(part[1])] : "");
      } else if (part[0] == "if") {
        // ["if", q, text if answered, text if not]
        result += fill(answerOf(part[1]) !== "" ? part[2] : part[3]);
      } else if (part[0] == "list") {
        // ["list", q, separator, [[option, text], ...]]: the texts of the ticked options, in the table's order.
        // No option ticked: no sentence at all.
        picks = [];
        ticked = answers[part[1]] || [];
        for (m = 0; m < part[3].length; m++) {
          if (has(ticked, part[3][m][0])) picks.push(part[3][m][1]);
        }
        if (!picks.length) return "";
        result += picks.join(part[2]);
      }
    }
    return result;
  }

  // {"qty": ...}: "<head> IN 2 ORIGINALS AND 1 COPY<tail>." from the number of originals (o) and copies (c).
  // Example: 2 originals, 1 copy -> " IN 2 ORIGINALS AND 1 COPY"; 1 original, no copies -> " IN 1 ORIGINAL".
  function quantityValue() {
    var qty = entry.qty;
    var originals = answerOf(qty.o);
    var copies = answerOf(qty.c);
    var tail, phrase;
    if (answerOf(qty.on) != "true" || (originals === "" && copies === "")) return "";
    tail = qty.tail && answerOf(qty.tail[0]) !== "" ? fill(qty.tail[1]) : "";
    if (originals == "0" && copies == "0") {
      phrase = "";
    } else if (originals === "" || originals == "0") {
      phrase = " IN " + copies + " " + (copies == "1" ? "COPY" : "COPIES");
    } else if (copies === "" || copies == "0") {
      phrase = " IN " + originals + " " + (originals == "1" ? "ORIGINAL" : "ORIGINALS");
    } else {
      phrase = " IN " + originals + " " + (originals == "1" ? "ORIGINAL" : "ORIGINALS") + " AND " + copies + " " + (copies == "1" ? "COPY" : "COPIES");
    }
    if (phrase !== "" || tail !== "") return qty.head + phrase + tail + ".";
    return "";
  }

  // {"id": q, ...}: the answer as typed, then shaped by "max", "as" and "codes".
  function answerValue() {
    var result = answerOf(entry.id);
    var dateParts;
    if (entry.max != null) result = result.slice(0, entry.max);
    if (entry.as == "amount") {
      // No commas. Always two decimals: 1250 -> 1250.00, 1250.5 -> 1250.50 (text that is not a number stays as it is).
      result = result.replace(/,/g, "");
      if (/^\d+$/.test(result)) result += ".00";
      else if (/^\d+\.\d$/.test(result)) result += "0";
    }
    if (entry.as == "date") {
      // DD/MM/YYYY -> YYYY-MM-DD (blank if it is not a date in that shape).
      dateParts = /^(\d\d)\/(\d\d)\/(\d{4})$/.exec(result);
      result = dateParts ? dateParts[3] + "-" + dateParts[2] + "-" + dateParts[1] : "";
    }
    if (entry.codes) result = entry.codes.hasOwnProperty(result) ? entry.codes[result] : "";
    return result;
  }

  // Only if the entry's "if" condition holds (or it has none).
  if (!entry["if"] || has(entry["if"][1], answerOf(entry["if"][0]))) {
    if (entry.c != null) value = entry.c;
    else if (entry.lines) value = linesValue();
    else if (entry.join) value = joinValue();
    else if (entry.tpl) value = templateValue();
    else if (entry.qty) value = quantityValue();
    else if (entry.id) value = answerValue();
    if (entry.chop) value = lcPipeChop(value);
  }
  // A blank result uses the entry's own "d" text, if it has one.
  if (value === "" && entry.d != null) value = entry.d;
  return value;
}

// ---------------------------------------------------------------------------------------------------------------------
// lcPipeRecords(d, answers): the records, as a list of text (one text per record, each position followed by "|").
//   d        the PDF document.
//   answers  optional. The answers to use; by default they are read from the PDF.
// ---------------------------------------------------------------------------------------------------------------------
function lcPipeRecords(d, answers) {
  var records = [];
  var i, j, record;
  answers = answers || lcPipeAnswers(d);
  for (i = 0; i < lcPipe.length; i++) {
    record = "";
    for (j = 0; j < lcPipe[i].length; j++) record += lcPipeValue(lcPipe[i][j], answers) + "|";
    records.push(record);
  }
  return records;
}

// What goes into the QR code: the records, a new line between them.
function lcPipeText(d) {
  return lcPipeRecords(d).join("\n");
}

// Is the text kept in the hidden box the current records? The box is single-line, so a viewer may have changed the new lines
// between records: Acrobat Pro turns each into one space, others keep them, write CR or CRLF, or drop them. The records hold
// no line break themselves, so only those separators are allowed; any other difference (even one extra space) is a change.
// Example: for the records "A|" and "B|", the stored text "A| B|" (Acrobat) matches; "A|  B|" or "A| B |" does not.
function lcPipeStoredMatches(stored, d) {
  var records = lcPipeRecords(d);
  var separators = ["\n", "\r\n", "\r", " ", ""];
  var i;
  stored = String(stored);
  for (i = 0; i < separators.length; i++) {
    if (stored == records.join(separators[i])) return true;
  }
  return false;
}