// "CHECK FORM" BUTTON.
// What this does: lists what is still blank or wrong (at most 15 of each) and puts the cursor on the first problem.
// If there is nothing to fix, it says the form is ready.
// Example: 2 mandatory questions are blank and 1 answer is wrong -> one message that lists all 3 and says the red boxes
// are the ones to fix.
if (typeof lcRules != "function") {
  // The document script did not run (JavaScript is off, or the form is damaged), so nothing can be checked.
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
    app.alert("This form is not ready to send. The boxes concerned are outlined in red.\n\n" + messages.join("\n\n") + "\n\nPlease correct them before you send the form.", 1);
    // Put the cursor in the first box with a problem.
    var firstBox = missing.first && this.getField(missing.first);
    if (firstBox) firstBox.setFocus();
  } else {
    app.alert("All mandatory questions are answered and every answer is in the right format. You can save the form and send it.", 3);
  }
}