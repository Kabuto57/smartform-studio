// BEFORE SAVING OR PRINTING.
// What this does: shows the same list as Check form, but only if something is missing or wrong. It adds a warning when QR
// codes were generated and the pages no longer hold them all (lcQrCheck). It only warns: it does not stop the save or print.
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

  // If QR codes were generated: are they all still on the pages?
  try {
    var qrBox = this.getField("__qr");
    var codesProblem = qrBox && /\S/.test(qrBox.value) && typeof lcQrCheck == "function" ? lcQrCheck(this, qrBox.value) : "";
    if (codesProblem) messages.push("The QR codes in the form are not complete (" + codesProblem + "). Press Generate QR Code again.");
  } catch (e) {}

  // Shown once: an event that fires again within 3 seconds of the warning closing is a repeat, not a new save / print.
  if (messages.length && new Date().getTime() - lcWarnedAt > 3000) {
    app.alert((event.name == "WillPrint" ? "Before printing: " : "Before saving: ") + "this form is not ready to send. The boxes concerned are outlined in red.\n\n" + messages.join("\n\n") + "\n\nPlease correct them before you send the form.", 1);
    lcWarnedAt = new Date().getTime();
  }
}