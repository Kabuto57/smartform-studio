// The Acrobat JavaScript this studio writes into every smart-form PDF, and its constants. The scripts are plain JavaScript files in ./js/ (this
// repository owns them: edit them there; they are no longer generated from lc-form). Acrobat reads ES3/ES5: var and function only, ASCII only (pdf.ts
// refuses anything else). The Fill step runs the same document.js and pipe.js (scripts/fill-engine-plugin.ts builds them into the Fill step: the virtual module "virtual:fill-engine").
import DOCUMENT from "./js/document.js?raw";
import PIPE from "./js/pipe.js?raw";
import MENU_TEXT from "./js/menu.js?raw";
import B0 from "./js/button-check-form.js?raw";
import B1 from "./js/button-reset-form.js?raw";
import B2 from "./js/button-generate-qr.js?raw";
import B3 from "./js/button-print-form.js?raw";
import B4 from "./js/button-save-and-print.js?raw";
import B5 from "./js/button-generate-qr-pipe.js?raw";
import B6 from "./js/button-print-form-pipe.js?raw";
import B7 from "./js/button-before-save.js?raw";

export const DOCUMENT_JS: string = DOCUMENT;
export const PIPE_JS: string = PIPE;
export const BUTTON_JS: Record<string, string> = {
 "check-form": B0,
 "reset-form": B1,
 "generate-qr": B2,
 "print-form": B3,
 "save-and-print": B4,
 "generate-qr-pipe": B5,
 "print-form-pipe": B6,
 "before-save": B7,
};
export const MENU_JS: string = MENU_TEXT;
export const RULES_ON_EVENT = "lcRules(this, event.target.name);";
export const RULES_ON_CALC = "/*calc*/lcRules(this, event.source ? event.source.name : null);";
export const FUNCTIONS: string[] = [
 "lcRules",
 "lcDates",
 "lcPayload",
 "lcQrMatrix",
 "lcDrawQr",
 "lcWords",
 "lcModel",
 "lcDeps",
 "lcState",
 "lcBytes",
 "lcCodes",
 "lcExtra",
 "lcSlot",
 "lcPagesFor",
 "lcLastPage",
 "lcQrCheck"
];
export const TERMS_TEXT = "I have read and agree to the Bank's terms and conditions for trade applications.";
export const MENU: [string, [string, string][]][] = [
 [
  "Import",
  [
   [
    "lc_form.py",
    "LC"
   ],
   [
    "lc_amendment_form.py",
    "LCA"
   ]
  ]
 ],
 [
  "Export",
  [
   [
    "eblc_form.py",
    "EBLC"
   ],
   [
    "bill_of_exchange_eblc_form.py",
    "BEEBLC"
   ],
   [
    "obc_form.py",
    "OBC"
   ],
   [
    "bill_of_exchange_obc_form.py",
    "BEOBC"
   ],
   [
    "bill_of_exchange_form.py",
    "BE"
   ]
  ]
 ],
 [
  "Loans",
  [
   [
    "import_financing_form.py",
    "DBRP"
   ],
   [
    "export_financing_form.py",
    "EXP"
   ]
  ]
 ],
 [
  "Guarantees",
  [
   [
    "bg_form.py",
    "BG"
   ],
   [
    "sblc_form.py",
    "SBLC"
   ],
   [
    "bg_amendment_form.py",
    "BGA"
   ],
   [
    "sblc_amendment_form.py",
    "SBLCA"
   ]
  ]
 ]
];
export const FORMATS: Record<string, [string, string, string]> = {
 "number": [
  "[^0-9]",
  "^\\d+$",
  "should be a whole number"
 ],
 "amount": [
  "[^0-9.,]",
  "^\\d{1,3}(,?\\d{3})*(\\.\\d{1,2})?$",
  "is not an amount"
 ],
 "phone": [
  "[^0-9+() -]",
  "^\\+?[\\d ()-]*\\d[\\d ()-]*$",
  "is not a phone number (digits, spaces, + - ( ) only)"
 ],
 "account": [
  "[^0-9-]",
  "^\\d[\\d-]*\\d$|^\\d$",
  "is not an account number (digits and - only)"
 ],
 "cif": [
  "[^0-9]",
  "^\\d{7}$",
  "should be your 7-digit C.I.F. number"
 ],
 "ref12": [
  "[^0-9]",
  "^\\d{12}$",
  "should be a 12-digit reference number (e.g. 553010012345)"
 ],
 "fx8": [
  "[^0-9]",
  "^\\d{8}$",
  "should be an 8-digit FX contract number"
 ],
 "fx2": [
  "[^0-9]",
  "^\\d{2}$",
  "should be a 2-digit FX contract sequence"
 ],
 "swift": [
  "[^A-Za-z0-9]",
  "^[A-Za-z0-9]{8}([A-Za-z0-9]{3})?$",
  "is not a SWIFT address (8 or 11 letters and digits)"
 ]
};
export const BAD_CHARS = "[^A-Za-z0-9 .,\\-/()':?+#&@%\\r\\n]";
