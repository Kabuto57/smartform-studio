// "RESET FORM" BUTTON.
// What this does: asks "are you sure?" first. If yes: sets every answer back to how the form started, wipes the QR codes,
// and checks the form again (so the boxes get their starting colours).
// (app.alert returns 4 when the person presses Yes.)
if (app.alert("Are you sure you want to reset the form? All your answers will be cleared.", 2, 2) == 4) {
  this.resetForm();
  if (typeof lcDrawQr == "function") {
    try { lcDrawQr(this, ""); } catch (e) {}   // "" = draw no codes and remove the extra pages; a failure here does not matter
  }
  if (typeof lcDates == "function") lcDates(this);
  if (typeof lcState == "object") lcState.checked = 0;
  if (typeof lcRules == "function") lcRules(this);
}