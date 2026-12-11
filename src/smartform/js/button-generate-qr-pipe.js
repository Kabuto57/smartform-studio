// "GENERATE QR CODE" BUTTON (pipe-format form).
// What this does: the same as the ordinary Generate QR Code button, but the QR codes hold the old smart form's 4
// pipe-delimited records (lcPipeText, a new line between records) instead of the JSON text. lcDrawQr does not pad or
// change that text. As many codes as the text needs (at most 16), on the same pages as the ordinary form.
if (typeof lcRules != "function") {
  app.alert("The form's checks did not start, so nothing has been checked yet. Open the form in Adobe Acrobat or Acrobat Reader and allow JavaScript (the yellow bar's Options, or Preferences > JavaScript > Enable Acrobat JavaScript), then close and reopen the form. If it still happens, the form was changed after it was built: ask the form's maintainer.", 1);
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
      var recordsText = lcPipeText(this);
      qrBox.value = recordsText;
      var codeCount = lcDrawQr(this, recordsText);
      try { this.pageNum = qrBox.page; } catch (e) {}   // a viewer may refuse to change page inside a click that added pages: the codes are drawn all the same
      if (codeCount == 1) {
        app.alert("The QR code has been generated from your answers (" + recordsText.length + " characters). Press Print Form to print the form with the QR code.", 3);
      } else {
        // Where the codes are: two on the QR code page and the rest, two to a page, on the extra pages after it.
        var whereAreThey;
        var firstCount = lcFirst(this);
        if (codeCount > firstCount) {
          whereAreThey = (firstCount == 1 ? ": one on the QR code block and the rest, two to a page, on the " : ": two on the QR code page and the rest, two to a page, on the ") + lcPagesFor(codeCount, firstCount) + " page" + (lcPagesFor(codeCount, firstCount) > 1 ? "s" : "") + " after it";
        } else {
          whereAreThey = ", one under the other";
        }
        app.alert("Your answers (" + recordsText.length + " characters) need " + codeCount + " QR codes, so " + codeCount + " codes have been generated" + whereAreThey + ". The Bank scans all " + codeCount + " codes. Press Print Form to print the form with the QR codes.", 3);
      }
    } catch (e) {
      app.alert("The QR code could not be generated: " + e + "\nPlease send this message to the form's maintainer.", 1);
    }
  }
}