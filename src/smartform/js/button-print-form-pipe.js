// "PRINT FORM" BUTTON (pipe-format form).
// What this does: prints only once the QR codes exist and still carry the current records, every code needed is on its
// page and none is left over. The hidden box may keep, change (Acrobat makes each a space) or drop the new lines between
// records (the records hold none themselves), so lcPipeStoredMatches accepts exactly those; the count of codes uses the current records.
var qrBox = this.getField("__qr");
var recordsNow = typeof lcPipeText == "function" ? lcPipeText(this) : "";   // what the codes should say, with today's answers
var sameAnswers = false;      // do the codes on the form carry these records?
var codesProblem = "";        // what is wrong with the codes on the pages ("" = nothing)
try { sameAnswers = lcPipeStoredMatches(qrBox.value, this); } catch (e) {}
try { codesProblem = lcQrCheck(this, recordsNow); } catch (e) { codesProblem = String(e); }
if (!/\S/.test(qrBox.value)) {
  app.alert("Please press Generate QR Code first, so the printed form carries the QR code.", 1);
} else if (!sameAnswers) {
  app.alert("Your answers have changed since the QR code was generated. Please press Generate QR Code again, then Print Form.", 1);
} else if (codesProblem) {
  app.alert("The QR codes in the form do not match your answers (" + codesProblem + "). Please press Generate QR Code again, then Print Form.", 1);
} else {
  this.print(true, 0, lcLastPage(this, recordsNow), false, true);   // the form up to the last QR code page in use
}