// ADD / REMOVE AN ATTACHED FORM (e.g. the Bill of Exchange on the OBC form). Built into the PDF as the document script "lcAttach".
// The attached form's pages are hidden templates in the PDF; "Add" copies them in after the main form's pages and fills them from
// the main form's answers, "Remove" deletes them again. ONE script for every attachment: all that differs is lcAttachTable, the
// attach data of the form (model.ts, Attach), filled in when the PDF is built:
//   code    the attached form's name in field names ("BE" -> "BE.currency"); its pages are the templates BE_0, BE_1 ...
//   pages   how many pages it has
//   first   the id of a box on its first page (used to find where the spawned pages sit in the PDF)
//   label   what to call it in messages
//   map     the table, one row per copy:  to (its boxes)  <-  from (this form's box), need (other boxes that must be answered),
//           lock (read-only while it has a value), cases (the answer of "from" picks a text; {box} is that box's answer),
//           decimals (an amount: no decimals for the currencies in zero, else 2; "of" is the currency box)
// Acrobat's JavaScript is old-style (ES3/ES5): "var" and "function" only; plain ASCII only (the build checks this).
var lcAttachTable = __TABLE__;
var lcAttachLast = [];   // what each row wrote last time: a row is written again only when its answer changed, so a box the person typed over stays

function lcPageOf(f) {   // a box with widgets on a template and on a spawned page may give an array (or -1) for .page: the spawned page's number
  var p = f ? f.page : -1, best = -1, i;
  if (typeof p == "number") return p;
  if (p && typeof p.length == "number") {
    for (i = 0; i < p.length; i++) if (typeof p[i] == "number" && p[i] > best) best = p[i];
  }
  return best;
}
function lcAttachRun(d) { lcRules___CODE__(d); }   // the attached form's own rules: colours, amount in words
function lcAttachFirst(d) {   // the number of the attached form's first page, -1 when it is not in the PDF
  var p = lcPageOf(d.getField(lcAttachTable.code + "." + lcAttachTable.first));
  return p >= 1 ? p : -1;
}
function lcAttachSpawn(d, name, nPage) {   // Template.spawn (Reader too), else the older Doc.spawnPageFromTemplate; the boxes keep their names
  var template = null, firstError = null;
  try {
    template = d.getTemplate ? d.getTemplate(name) : null;
    if (template) { template.spawn({nPage: nPage, bRename: false, bOverlay: false}); return; }
  } catch (e) { firstError = e; }
  try {
    if (typeof d.spawnPageFromTemplate == "function") { d.spawnPageFromTemplate(name, nPage, false, false); return; }
  } catch (e2) { firstError = e2; }
  throw new Error("could not add the page " + name + (firstError ? " (" + firstError + ")" : ""));
}
function lcAttachAnswer(d, key) {   // a box's answer as text ("" when blank)
  var f = d.getField(key), v;
  if (!f) return "";
  v = String(f.value);
  return v == "Off" ? "" : v.replace(/^\s+|\s+$/g, "");
}
function lcAttachAmount(text, currency, rule) {   // 1250.5 -> "1,250.50" ("1,251" for a currency with no decimals)
  var n = Number(text.replace(/,/g, "")), zero = false, i, parts;
  if (text == "" || isNaN(n)) return text;
  for (i = 0; i < rule.zero.length; i++) if (rule.zero[i] == currency) zero = true;
  parts = n.toFixed(zero ? 0 : 2).split(".");
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return parts.join(".");
}
function lcAttachRow(d, row) {   // the text a row gives, or null when it gives none (its boxes are then cleared and open)
  var text = lcAttachAnswer(d, row.from), i, holes = 0, answered = 0;
  for (i = 0; row.need && i < row.need.length; i++) if (lcAttachAnswer(d, row.need[i]) == "") return null;
  if (row.cases) {
    if (!row.cases.hasOwnProperty(text)) return null;
    text = row.cases[text].replace(/\{([A-Za-z0-9_]+)\}/g, function (m, key) {
      var a = lcAttachAnswer(d, key);
      holes++;
      if (a != "") answered++;
      return a;
    });
    return holes && !answered ? "" : text.replace(/^\s+|\s+$/g, "");   // "{days} days {after}" with both blank is blank
  }
  if (text == "") return null;
  return row.decimals ? lcAttachAmount(text, lcAttachAnswer(d, row.decimals.of), row.decimals) : text;
}
function lcAttachFill(d, all) {   // writes the table into the attached form's boxes (all = every row, else only the rows whose answer changed)
  var rows = lcAttachTable.map, calculateWas = d.calculate, i, j, text, f;
  d.calculate = false;
  try {
    for (i = 0; i < rows.length; i++) {
      text = lcAttachRow(d, rows[i]);
      if (!all && lcAttachLast[i] === text) continue;
      lcAttachLast[i] = text;
      for (j = 0; j < rows[i].to.length; j++) {
        f = d.getField(lcAttachTable.code + "." + rows[i].to[j]);
        if (!f) continue;
        f.readonly = false;
        f.value = text === null ? "" : text;
        f.readonly = !!(rows[i].lock && text !== null);
      }
    }
  } finally { d.calculate = calculateWas; }
  lcAttachRun(d);
}
function lcAttachButtons(d) {   // Add shows while the attached form is absent, Remove while it is there
  var here = lcAttachFirst(d) >= 1, add = d.getField("__attach_add"), remove = d.getField("__attach_remove");
  if (add) add.display = here ? display.hidden : display.visible;
  if (remove) remove.display = here ? display.visible : display.hidden;
}
function lcAttachDrop(d) {   // deletes the attached form's pages, clears its boxes and opens the ones the table locked
  var rows = lcAttachTable.map, first = lcAttachFirst(d), calculateWas = d.calculate, i, j, f;
  if (first >= 1) for (i = d.numPages - 1; i >= first; i--) d.deletePages(i);
  d.calculate = false;
  try {
    for (i = 0; i < rows.length; i++) for (j = 0; j < rows[i].to.length; j++) {
      f = d.getField(lcAttachTable.code + "." + rows[i].to[j]);
      if (f) f.readonly = false;
    }
    try { d.resetForm([lcAttachTable.code]); } catch (e) {}
  } finally { d.calculate = calculateWas; }
  lcAttachLast = [];
  lcAttachButtons(d);
}
function lcAttachAdd(d) {   // the Add button: copy the pages in (once), fill them, go to them
  var i, step = "start";
  try {
    if (lcAttachFirst(d) < 1) {
      for (i = 0; i < lcAttachTable.pages; i++) {
        step = "add page " + (i + 1);
        lcAttachSpawn(d, lcAttachTable.code + "_" + i, d.numPages);
      }
      if (typeof lcDates___CODE__ == "function") lcDates___CODE__(d);
    }
    step = "fill in";
    lcAttachFill(d, true);
    lcAttachButtons(d);
    d.pageNum = lcAttachFirst(d);
  } catch (e) {
    try { lcAttachDrop(d); } catch (e2) {}
    app.alert("This PDF viewer would not add the " + lcAttachTable.label + " (step " + step + ", " + e.name + ": " + e.message + "). Viewer: " + app.viewerType + " " + app.viewerVersion + ".", 1);
  }
}
function lcAttachRemove(d) {   // the Remove button: ask, then delete (this button sits on the main form, never on the pages it deletes)
  if (lcAttachFirst(d) < 1) { lcAttachButtons(d); return; }
  if (app.alert("Remove the " + lcAttachTable.label + "? Its pages and everything typed on them will be deleted.", 2, 2) != 4) return;
  try { lcAttachDrop(d); } catch (e) { app.alert("This PDF viewer could not remove the " + lcAttachTable.label + " (" + e.name + ": " + e.message + ").", 1); }
}
function lcAttachRefresh(d) { if (lcAttachFirst(d) >= 1) lcAttachFill(d, false); }   // a box the table reads was changed
function lcAttachCheck(d, missing) {   // Check form: adds the attached form's blanks and wrong answers (only while it is in the PDF)
  var more, i, bad = missing.bad || [], first = missing.first;
  if (lcAttachFirst(d) < 1) return missing;
  more = lcRules___CODE__(d);
  for (i = 0; i < more.length; i++) missing.push(lcAttachTable.label + ": " + more[i]);
  for (i = 0; more.bad && i < more.bad.length; i++) bad.push(lcAttachTable.label + ": " + more.bad[i]);
  missing.bad = bad;
  if (!first && more.first) missing.first = lcAttachTable.code + "." + more.first;
  return missing;
}
try { lcAttachButtons(this); } catch (e) {}
