// EVERY QR CODE IS A COMPLETE JSON OBJECT. lc-form's script (acrobat-js.ts, generated: not edited here) cuts the payload text into byte slices, one per code, with the
// structured-append header. This patch, applied to the document script of every JSON-QR form, swaps the three places that do the cutting for lcPackQr (qr-pack.js, the
// same plain JavaScript the unit test runs): lcCodes counts the packed codes, lcDrawQr draws each packed text as a code of its own, with no structured-append header.
// Everything else (lcPayload, the buttons, the page logic, the 16-code limit and the shortening of long paragraphs before it) is lc-form's and stays as it is.
// The pipe-format form (qrFormat "pipe") is not patched: its codes carry pipe-delimited records, not JSON.
import PACK_JS from "./qr-pack.js?raw";

const SWAPS: [string, string][] = [
  ["return Math.ceil(lcBytes(text).length / LC_QR_CAP);", "return lcPackQr(text, LC_QR_CAP).length;"],
  ["var sliceSize = count ? Math.ceil(byteString.length / count) : 0;", "var parts = count ? lcPackQr(text, LC_QR_CAP) : [];   // one JSON object per code (qr-pack.js)"],
  ["codes.push(lcQrMatrix(byteString.slice(k * sliceSize, (k + 1) * sliceSize), count > 1 ? [k, count, parity] : null));", "codes.push(lcQrMatrix(lcBytes(parts[k]), null));   // no structured-append header: each code is read on its own, \"part\" gives the order"],
];
/** The document script template with the packing swapped in (before the script is filled in or renamed for the menu PDF). */
export const withQrObjects = (script: string): string => {
  for (const [from] of SWAPS) if (script.split(from).length !== 2) throw new Error(`lcCodes / lcDrawQr changed: the QR objects patch (src/smartform/qr-objects.ts) no longer fits: ${from.slice(0, 50)}`);
  return SWAPS.reduce((s, [from, to]) => s.replace(from, () => to), script) + "\n" + PACK_JS.replace(/^export /m, "").trimEnd() + "\n";
};
