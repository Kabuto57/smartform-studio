// "SAVE AND PRINT" BUTTON (a copied form's one QR button; the other forms' buttons are unchanged).
// What this does, in one press: checks the form as Check form does (nothing is made while anything is missing or wrong),
// makes the QR code from the answers while a "making the QR code" message shows, then opens printing (no file is saved).
// The first code is in the form's QR block; a long application gets more codes on extra pages (two to a page) after the last page.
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
    // Something to fix: no code is made and nothing is printed.
    app.alert("The form cannot be printed yet. The boxes concerned are outlined in red.\n\n" + messages.join("\n\n") + "\n\nPlease correct them, then press Save and Print again.", 1);
    var firstBox = missing.first && this.getField(missing.first);
    if (firstBox) firstBox.setFocus();
  } else {
    var working = null;                           // the "making the QR code" message (Acrobat's progress bar, where the viewer has one)
    try { working = app.thermometer; working.duration = 1; working.text = "Making the QR code ..."; working.begin(); } catch (e) { working = null; }
    var made = false;
    var shortened = [];                           // long answers that had to be cut to fit 16 codes
    var qrBox = this.getField("__qr");            // the hidden box that keeps the text of the codes
    try {
      qrBox.value = lcPayload(this);
      lcDrawQr(this, qrBox.value);
      try { shortened = JSON.parse(qrBox.value).truncated || []; } catch (e) {}
      made = true;
    } catch (e) {
      app.alert("The QR code could not be made: " + e + "\nPlease send this message to the form's maintainer.", 1);
    }
    try { if (working) working.end(); } catch (e) {}
    if (made) {
      var codesProblem = "";
      try { codesProblem = lcQrCheck(this, qrBox.value); } catch (e) { codesProblem = String(e); }
      if (codesProblem) {
        app.alert("The QR codes in the form do not match your answers (" + codesProblem + "). Please press Save and Print again.", 1);
      } else {
        if (shortened.length) app.alert("The answers are too long even for the most QR codes allowed, so these long answers were shortened in the QR codes (the form itself is unchanged): " + shortened.join(", ") + ".", 1);
        this.print(true, 0, lcLastPage(this, qrBox.value), false, true);   // the form up to the last QR code page in use
      }
    }
  }
}