// "GENERATE QR CODE" BUTTON.
// What this does: refuses while anything is missing or wrong. Otherwise it makes the QR code from the answers (lcPayload
// makes the text, lcDrawQr draws the codes): one code, or as many as the answers need (at most 16; codes 3 and up go on
// extra pages after the QR code page, two to a page). Then it goes to the QR code page and says what it did.
if (typeof lcRules != "function") {
  app.alert("The form's checks did not start, so nothing has been checked yet. Open the form in Adobe Acrobat or Acrobat Reader and allow JavaScript (the yellow bar's Options, or Preferences > JavaScript > Enable Acrobat JavaScript), then close and reopen the form. If it still happens, the form was built from damaged files: build it again.", 1);
} else {
  if (typeof lcState == "object") lcState.checked = 1;   // a copied form shows its red boxes only from now on
  var missing = lcRules(this);         // labels of the mandatory questions that are blank (it also has .bad and .first)
  var wrong = missing.bad || [];       // "<question>: <what is wrong>" for each wrong answer
  var messages = [];                   // the parts of the message to show

  // "- first\n- second ..." with at most 15 lines; if there are more: "- ... and 3 more".
  var bulletList = function (items) {
    var text = "- " + items.slice(0, 15).join("\n- ");
    if (items.length > 15) text += "\n- ... and " + (items.length - 15) + " more";
    return text;
  };

  if (missing.length) {
    messages.push(missing.length + " mandatory question" + (missing.length > 1 ? "s are" : " is") + " still blank:\n" + bulletList(missing));
  }
  if (wrong.length) {
    messages.push(wrong.length + " answer" + (wrong.length > 1 ? "s need" : " needs") + " correcting:\n" + bulletList(wrong));
  }

  if (messages.length) {
    // Something to fix: no code is made.
    app.alert("The QR code cannot be generated yet. The boxes concerned are outlined in red.\n\n" + messages.join("\n\n") + "\n\nPlease correct them, then press Generate QR Code again.", 1);
    var firstBox = missing.first && this.getField(missing.first);
    if (firstBox) firstBox.setFocus();
  } else {
    try {
      var qrBox = this.getField("__qr");          // the hidden box that keeps the text of the codes
      qrBox.value = lcPayload(this);
      var codeCount = lcDrawQr(this, qrBox.value);
      var shortened = [];                         // long answers that had to be cut to fit 16 codes
      try { this.pageNum = qrBox.page; } catch (e) {}   // a viewer may refuse to change page inside a click that added pages: the codes are drawn all the same
      try { shortened = JSON.parse(qrBox.value).truncated || []; } catch (e) {}
      if (codeCount == 1) {
        app.alert("The QR code has been generated from your answers (" + qrBox.value.length + " characters). Press Print Form to print the form with the QR code.", 3);
      } else {
        // Where the codes are: two on the QR code page and the rest, two to a page, on the extra pages after it.
        var whereAreThey;
        var firstCount = lcFirst(this);
        if (codeCount > firstCount) {
          whereAreThey = (firstCount == 1 ? "one on the QR code block and the rest, two to a page, on the " : "two on the QR code page and the rest, two to a page, on the ") + lcPagesFor(codeCount, firstCount) + " page" + (lcPagesFor(codeCount, firstCount) > 1 ? "s" : "") + " after it";
        } else {
          whereAreThey = "one under the other";
        }
        var cutNote = "";
        if (shortened.length) {
          cutNote = "\n\nEven " + codeCount + " codes are too small for everything you typed, so these long answers were shortened in the QR codes (the form itself is unchanged): " + shortened.join(", ") + ".";
        }
        app.alert("Your answers (" + qrBox.value.length + " characters) need " + codeCount + " QR codes, so " + codeCount + " codes have been generated: " + whereAreThey + ". The Bank scans all " + codeCount + " codes. Press Print Form to print the form with the QR codes." + cutNote, shortened.length ? 1 : 3);
      }
    } catch (e) {
      app.alert("The QR code could not be generated: " + e + "\nPlease send this message to the form's maintainer.", 1);
    }
  }
}