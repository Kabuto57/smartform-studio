// "PRINT FORM" BUTTON.
// What this does: prints only once the QR code exists and still matches the current answers, so the printed codes always
// carry the answers that are on the paper. That means: every code needed is on its page, none is left over, and the
// pages after the last code in use are not printed.
// Example: answers were changed after Generate QR Code was pressed -> "Your answers have changed ... press Generate QR Code again".
var qrBox = this.getField("__qr");
var textNow = typeof lcPayload == "function" ? lcPayload(this) : "";   // what the codes should say, with today's answers
var sameAnswers = false;      // do the codes on the form carry these answers?
var codesProblem = "";        // what is wrong with the codes on the pages ("" = nothing)
try { sameAnswers = JSON.stringify(JSON.parse(qrBox.value).data) == JSON.stringify(JSON.parse(textNow).data); } catch (e) {}
try { codesProblem = lcQrCheck(this, qrBox.value); } catch (e) { codesProblem = String(e); }
if (!/\S/.test(qrBox.value)) {
  app.alert("Please press Generate QR Code first, so the printed form carries the QR code.", 1);
} else if (!sameAnswers) {
  app.alert("Your answers have changed since the QR code was generated. Please press Generate QR Code again, then Print Form.", 1);
} else if (codesProblem) {
  app.alert("The QR codes in the form do not match your answers (" + codesProblem + "). Please press Generate QR Code again, then Print Form.", 1);
} else {
  this.print(true, 0, lcLastPage(this, qrBox.value), false, true);   // the form up to the last QR code page in use
}