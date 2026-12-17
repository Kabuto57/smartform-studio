// THE SAMPLE FORMS AND ANSWERS: the LC and the guarantee that the studio opens with, and a sample answer for every kind of question.
// Contents, in order (each section starts with a line `// ===== from <old file> =====` and keeps that file's own top comment):
//   src/lc.ts                          The Irrevocable Documentary Credit (LC) application, rebuilt by hand from the bank's smart
//   src/sample.ts                      SAMPLE FORMS AND ANSWERS

import { choicesOf, isRequired, type Field, type Rule, type Section, type Template, type Values } from "./model";
import { CURRENCIES, COUNTRIES } from "./lists";

// ===== from src/lc.ts ===========================================================================================

// The Irrevocable Documentary Credit (LC) application, rebuilt by hand from the bank's smart form so it has
// the same sections, the same fields (and only those), the same wording and the same mandatory rules.
// Source: the LC subform of Trade-Smartform.pdf (its subforms, captions and mandatoryChange scripts).
// One deliberate difference: ticking a "Documents Required" row (and the other tick-to-fill rows) makes
// that row's own boxes mandatory. The smart form only unlocks them (mandatoryChange(..., 0)).
//
// HOW TO EDIT: each question is one line. For example
//   text("term_days", "Term: days", { requiredIf: when("drafts_at", "Term"), format: "number" }),
// means: a half-width text box called term_days, labelled "Term: days", mandatory only when Drafts at = Term,
// digits only. The PDF, the in-PDF checks, the studio and the workbench all follow from these lines.
//   ...req                         always mandatory
//   requiredIf: ticked("x")        mandatory (and unlocked) only when tick box x is ticked
//   requiredIf: when("x", "A")     mandatory only when x is "A"
//   activeIf: ticked("x")          only applies when x is ticked, but optional
//   max: 35                        at most 35 characters
//   format: "amount"               amount / number / phone / account (see FORMATS in form/types.ts)
// After a change: npm test.

const when = (field: string, ...values: string[]): Rule[] => [{ field, values }];
const ticked = (field: string) => when(field, "true");
const text = (id: string, label: string, more: Partial<Field> = {}): Field => ({ id, label, kind: "text", half: true, ...more });
const tick = (id: string, label: string, more: Partial<Field> = {}): Field => ({ id, label, kind: "check", ...more });
const pick = (id: string, label: string, options: string[], more: Partial<Field> = {}): Field => ({ id, label, kind: "radio", options, ...more });
const req = { required: true };

const sections: Section[] = [
  { title: "Application", fields: [
    { id: "application_date", label: "Date", kind: "date", half: true, ...req },
  ] },
  { title: "Mode of Advising", fields: [
    pick("mode_of_advising", "Mode of advising", ["Full Swift", "Registered Airmail", "Airmail with Brief Swift", "Courier Service", "Courier Service with Brief Swift"], req),
  ] },
  { title: "Applicant", fields: [
    text("applicant_name", "Applicant name", { ...req, half: false, max: 35 }),
    text("applicant_address_1", "Applicant address", { ...req, half: false, max: 35 }),
    text("applicant_address_2", "Applicant address (line 2)", { half: false, max: 35 }),
    text("applicant_address_3", "Applicant address (line 3)", { half: false, max: 35 }),
    text("applicant_address_4", "Applicant address (line 4)", { half: false, max: 35 }),
    text("contact_name", "Contact party for this application & confirmation of FX rate: Name", { ...req, half: false, max: 35 }),
    text("contact_tel", "Contact party: Tel no", { ...req, max: 15, format: "phone" }),
    text("contact_fax", "Contact party: Fax no", { max: 15, format: "phone" }),
  ] },
  { title: "For Bank Use Only", bankOnly: true, fields: [
    text("dc_no", "DC no"),
    text("bank_code", "Bank code"),
  ] },
  { title: "Advising Bank (at Issuing Bank's option, if no nomination)", fields: [
    text("advising_bank_name", "Name", { half: false, max: 35 }),
    text("advising_bank_address_1", "Address", { half: false, max: 35 }),
    text("advising_bank_address_2", "Address (line 2)", { half: false, max: 35 }),
    text("advising_bank_address_3", "Address (line 3)", { half: false, max: 35 }),
  ] },
  { title: "For the Benefit of a 3rd Party", fields: [
    text("third_party_name", "Name", { half: false, max: 35 }),
    text("third_party_address_1", "Address", { half: false, max: 35 }),
    text("third_party_address_2", "Address (line 2)", { half: false, max: 35 }),
    text("third_party_address_3", "Address (line 3)", { half: false, max: 35 }),
  ] },
  { title: "Beneficiary", fields: [
    text("beneficiary_name", "Beneficiary's name", { ...req, half: false, max: 35 }),
    text("beneficiary_address_1", "Beneficiary's address", { ...req, half: false, max: 35 }),
    text("beneficiary_address_2", "Beneficiary's address (line 2)", { half: false, max: 35 }),
    text("beneficiary_address_3", "Beneficiary's address (line 3)", { half: false, max: 35 }),
    text("beneficiary_address_4", "Beneficiary's address (line 4)", { half: false, max: 35 }),
    text("beneficiary_contact", "Contact person", { half: false, max: 35 }),
    text("beneficiary_tel", "Tel no", { max: 15, format: "phone" }),
    text("beneficiary_fax", "Fax no", { max: 15, format: "phone" }),
  ] },
  { title: "Credit Amount (Currency & Figures)", fields: [
    { id: "currency", label: "Currency", kind: "select", options: CURRENCIES, half: true, ...req },
    text("amount", "Amount", { ...req, format: "amount" }),
    pick("gst", "For local DCs, amount is (if not checked, it will be inclusive of GST)", ["inclusive of GST", "No GST"]),
    tick("tolerance", "Tolerance on credit amount & goods quantity"),
    text("tolerance_plus", "Tolerance + (%)", { requiredIf: ticked("tolerance"), max: 2, format: "number" }),
    text("tolerance_minus", "Tolerance - (%)", { requiredIf: ticked("tolerance"), max: 2, format: "number" }),
  ] },
  { title: "Price Basis", fields: [
    pick("price_basis", "Price basis", ["FOB", "CFR", "CIF", "Local Delivery", "FCA", "CIP", "CPT", "Others"], req),
    text("price_basis_other", "Others (please specify)", { half: false, max: 35, requiredIf: when("price_basis", "Others") }),
  ] },
  { title: "Shipment", fields: [
    pick("partial_shipment", "Partial shipment", ["allowed", "not allowed"], { ...req, half: true }),
    pick("transhipment", "Transhipment", ["allowed", "not allowed"], { ...req, half: true }),
    { id: "shipment_from", label: "Shipment from", kind: "select", half: true, options: ["Port of Loading / Airport of Departure", "Dispatch from", "Place of Taking in charge", "Place of Receipt"] },
    text("shipment_from_place", "Shipment from: place", { max: 35, requiredIf: [{ field: "shipment_from", values: [""], not: true }] }),
    text("shipment_from_place_2", "Shipment from: place (line 2)", { half: false }),
    { id: "shipment_to", label: "Shipment to", kind: "select", half: true, options: ["Port of Discharge / Airport of Destination", "For Transportation to", "Place of Final Destination", "Place of Delivery"] },
    text("shipment_to_place", "Shipment to: place", { max: 35, requiredIf: [{ field: "shipment_to", values: [""], not: true }] }),
    text("shipment_to_place_2", "Shipment to: place (line 2)", { half: false }),
    { id: "latest_shipment_date", label: "Latest shipment date", kind: "date", half: true },
  ] },
  { title: "Expiry and Presentation", fields: [
    { id: "expiry_date", label: "Date of expiry (in beneficiary's country)", kind: "date", half: true, ...req },
    text("presentation_days", "Presentation period (days after shipment)", { format: "number" }),
  ] },
  { title: "Back-to-back DC", fields: [
    tick("back_to_back", "This is a back-to-back DC to be issued against the master credit (the \"Master DC\")"),
    text("master_dc_no", "Master credit no", { requiredIf: ticked("back_to_back"), max: 20 }),
    text("master_dc_issued_by", "Issued by", { requiredIf: ticked("back_to_back"), max: 35 }),
  ] },
  { title: "Drafts", fields: [
    tick("drafts", "Drafts for the percentage of invoice value below, at"),
    text("drafts_percent", "Percentage of invoice value (%)", { requiredIf: ticked("drafts"), format: "number", max: 3 }),
    pick("drafts_at", "Drafts at", ["Sight", "Term", "Date"], { requiredIf: ticked("drafts") }),
    text("term_days", "Term: days", { requiredIf: when("drafts_at", "Term"), format: "number" }),
    text("term_after", "days after", { requiredIf: when("drafts_at", "Term"), max: 35 }),
    { id: "draft_date", label: "Date", kind: "date", half: true, requiredIf: when("drafts_at", "Date") },
    pick("term_prepay", "If it is a term LC, please select one", ["You may prepay the acceptance of this term LC at the cost of beneficiary", "You may not prepay the acceptance of this term LC"],
      { requiredIf: when("drafts_at", "Term") }),
  ] },
  { title: "Documents Required", fields: [
    tick("doc_bill_of_lading", "Full set of Clean on Board marine bills of lading"),
    pick("bl_made_out_to", "Made out to", ["order of the Bank", "order blank endorsed", "other (specify)"], { requiredIf: ticked("doc_bill_of_lading") }),
    text("bl_made_out_to_other", "Made out to (other)", { requiredIf: when("bl_made_out_to", "other (specify)"), max: 70 }),
    pick("bl_freight", "Marked Freight", ["Prepaid", "Collect"], { half: true, requiredIf: ticked("doc_bill_of_lading") }),
    text("bl_notify_party", "Notify party (if not specified, notify party is considered to be applicant)", { half: false, max: 114, requiredIf: ticked("doc_bill_of_lading") }),

    tick("doc_air_waybill", "Original Air Waybill consigned to the Bank"),
    pick("awb_freight", "Marked Freight", ["Prepaid", "Collect"], { half: true, requiredIf: ticked("doc_air_waybill") }),
    text("awb_notify_party", "Notify party (if not specified, notify party is considered to be applicant)", { half: false, max: 114, requiredIf: ticked("doc_air_waybill") }),

    tick("doc_delivery_order", "Delivery order signed by beneficiary made out to applicant"),
    text("do_originals", "Delivery order: originals", { requiredIf: ticked("doc_delivery_order"), max: 2, format: "number" }),
    text("do_copies", "Delivery order: copies", { requiredIf: ticked("doc_delivery_order"), max: 2, format: "number" }),
    { id: "do_countersigned_by", label: "Countersigned by how many of our signatories", kind: "select", half: true, options: ["One", "Two"], requiredIf: ticked("doc_delivery_order") },
    { id: "do_signature_verified", label: "Whose signature(s) ... to be verified by the Bank", kind: "select", half: true, options: ["need", "need not"], requiredIf: ticked("doc_delivery_order") },

    tick("doc_insurance", "Marine/Air Insurance Policy or Certificate in duplicate, in Singapore in the currency of the credit, covering Institute Cargo Clauses (A), Institute War Clauses, Institute Strikes Clauses / Strikes, Riots and Civil Commotion"),
    { id: "insurance_arrangement", label: "For FOB/CFR/FCA/CPT", kind: "select", half: false,
      options: ["Insurance cover note attached", "Covered by ultimate buyer", "Please arrange insurance on our behalf", "Insurance covered by applicant under open Cover No."], activeIf: ticked("doc_insurance") },
    text("insurance_cover_no", "Open cover no", { max: 20, requiredIf: when("insurance_arrangement", "Insurance covered by applicant under open Cover No.") }),
    text("insurance_cover_with", "With", { max: 35, requiredIf: when("insurance_arrangement", "Insurance covered by applicant under open Cover No.") }),

    tick("doc_beneficiary_certificate", "Beneficiary's certificate stating 1 set of non-negotiable documents has been sent to applicant"),
    { id: "bencert_sent_by", label: "Sent by", kind: "checks", options: ["faxed", "mailed", "couriered"], requiredIf: ticked("doc_beneficiary_certificate") },
    text("bencert_days", "Within (days after shipment)", { requiredIf: ticked("doc_beneficiary_certificate"), format: "number" }),

    tick("doc_commercial_invoice", "Signed commercial invoice"),
    text("invoice_originals", "Commercial invoice: originals", { requiredIf: ticked("doc_commercial_invoice"), max: 2, format: "number" }),
    text("invoice_copies", "Commercial invoice: copies", { requiredIf: ticked("doc_commercial_invoice"), max: 2, format: "number" }),

    tick("doc_packing_list", "Packing list"),
    text("packing_list_originals", "Packing list: originals", { requiredIf: ticked("doc_packing_list"), max: 2, format: "number" }),
    text("packing_list_copies", "Packing list: copies", { requiredIf: ticked("doc_packing_list"), max: 2, format: "number" }),

    tick("doc_weight_note", "Weight note"),
    text("weight_note_originals", "Weight note: originals", { requiredIf: ticked("doc_weight_note"), max: 2, format: "number" }),
    text("weight_note_copies", "Weight note: copies", { requiredIf: ticked("doc_weight_note"), max: 2, format: "number" }),

    tick("doc_certificate_of_origin", "Certificate of origin"),
    text("origin_originals", "Certificate of origin: originals", { requiredIf: ticked("doc_certificate_of_origin"), max: 2, format: "number" }),
    text("origin_copies", "Certificate of origin: copies", { requiredIf: ticked("doc_certificate_of_origin"), max: 2, format: "number" }),
    text("origin_country", "Showing country of origin as", { requiredIf: ticked("doc_certificate_of_origin"), max: 35 }),

    tick("doc_other", "Other documents"),
    text("other_documents_1", "Other documents", { half: false, max: 70, requiredIf: ticked("doc_other") }),
    text("other_documents_2", "Other documents (line 2)", { half: false, max: 70, activeIf: ticked("doc_other") }),
  ] },
  { title: "Goods Description", fields: [
    { id: "goods_description", label: "Goods description (if space is insufficient, attach additional information with Company's stamp, signed by authorised signors)", kind: "long", max: 6500, ...req },
  ] },
  { title: "Additional Conditions", fields: [
    { id: "additional_conditions", label: "Additional conditions (if space is insufficient, attach additional information with Company's stamp, signed by authorised signors)", kind: "long", max: 6500 },
  ] },
  { title: "Charges, Confirmation and Settlement", fields: [
    tick("bank_charges", "All bank charges are for account of", req),
    pick("bank_charges_for", "Charges for account of", ["Beneficiary, except charges at DC Issuing Bank's counter", "Applicant (including all charges incurred inside and outside of DC Issuing Bank's country)"],
      { requiredIf: ticked("bank_charges") }),
    tick("confirmation", "Confirmation required"),
    pick("confirmation_charges", "Confirmation charges", ["Applicant", "Beneficiary"], { requiredIf: ticked("confirmation") }),
    tick("post_shipment_financing", "Please provide us with post-shipment financing under Documentary Credit (\"TR/BRP\") financing for 100% value of all documentary presentations made in compliance with this DC, but where there are discrepancies, we hereby agree to waive all such discrepancies"),
    pick("financing_type", "Financing", ["SGD financing", "Foreign Currency Financing", "Apply Forward Contract"], { requiredIf: ticked("post_shipment_financing") }),
    { id: "financing_currency", label: "Foreign currency financing in (type of currency)", kind: "select", half: true, options: CURRENCIES, requiredIf: when("financing_type", "Foreign Currency Financing") },
    text("forward_contract_no", "Forward contract no", { max: 20, requiredIf: when("financing_type", "Apply Forward Contract") }),
    tick("advance_payment", "We authorise you to debit DC amount in full from our account for advance payment"),
    text("advance_payment_account", "Account no for advance payment", { requiredIf: ticked("advance_payment"), max: 20, format: "account" }),
    tick("debit_issuance_charges", "Please debit all DC issuance charges to our account with you"),
    text("issuance_charges_account", "Account no for DC issuance charges", { ...req, max: 17, format: "account" }),
  ] },
  { title: "Declaration and Signature", signoff: true,
    note: "We request you to issue an irrevocable documentary credit on the terms above. We confirm that the details given are true and complete, and agree that the credit is subject to the Uniform Customs and Practice for Documentary Credits (UCP 600) and to the Bank's terms and conditions for documentary credits.",
    fields: [
      text("authorised_person", "Name and title of authorised person(s)", { half: false }),
    ] },
];

export const LC: { code: string; template: Template; defaults: Values } = {
  code: "LC",
  template: {
    title: "Irrevocable Documentary Credit Application", note: "Please complete in block letters. Dates are DD/MM/YYYY.", sections,
    issuer: "Demo Bank · Trade Services", formCode: "Form LC-01 · v1.0 · Nov 2026",
  },
  defaults: { mode_of_advising: "Full Swift", presentation_days: "21", bank_charges: true, bank_charges_for: "Beneficiary, except charges at DC Issuing Bank's counter", post_shipment_financing: true, debit_issuance_charges: true },
};

/** A realistic import LC: steel coils from Shanghai, FOB, 90 days after bill of lading date. */
export const LC_SAMPLE: Values = {
  application_date: "02/11/2026", mode_of_advising: "Full Swift",
  applicant_name: "TAN ENGINEERING PTE LTD", applicant_name_2: "STEEL IMPORTS DIVISION", applicant_name_3: "TRADE FINANCE DEPARTMENT", applicant_name_4: "GROUP PURCHASING",
  applicant_address_1: "12 Marina Boulevard", applicant_address_2: "#20-01 Tower 3", applicant_address_3: "Marina Bay Financial Centre", applicant_address_4: "Singapore",
  applicant_postal_code: "018982", applicant_town: "SINGAPORE", applicant_country: "SG",
  contact_name: "TAN WEI MING", contact_tel: "+65 6123 4567", contact_fax: "+65 6123 4568",
  dc_no: "DC2026-0457", bank_code: "BK-1042",
  advising_bank_name: "BANK OF SHANGHAI", advising_bank_address_1: "100 Century Avenue", advising_bank_address_2: "Pudong New District", advising_bank_address_3: "Shanghai, China",
  third_party_name: "GLOBAL TRADE AGENCY LTD", third_party_name_2: "HONG KONG BRANCH", third_party_name_3: "EXPORT SERVICES UNIT", third_party_name_4: "ATTN OPERATIONS",
  third_party_address_1: "5 Queens Road Central", third_party_address_2: "Central", third_party_address_3: "Level 12", third_party_address_4: "Hong Kong",
  third_party_postal_code: "999077", third_party_town: "HONG KONG", third_party_country: "HK",
  beneficiary_name: "SHANGHAI EASTERN STEEL CO LTD", beneficiary_name_2: "EXPORT DIVISION", beneficiary_name_3: "SALES DEPARTMENT", beneficiary_name_4: "ATTN MR LI",
  beneficiary_address_1: "88 Pudong Avenue", beneficiary_address_2: "Pudong New District", beneficiary_address_3: "Shanghai 200120", beneficiary_address_4: "China",
  beneficiary_postal_code: "200120", beneficiary_town: "SHANGHAI", beneficiary_country: "CN",
  beneficiary_contact: "LI MING", beneficiary_tel: "+86 21 58881234", beneficiary_fax: "+86 21 58881235",
  currency: "USD", amount: "480,000.00", gst: "No GST", tolerance: true, tolerance_plus: "5", tolerance_minus: "5",
  price_basis: "FOB", partial_shipment: "not allowed", transhipment: "allowed",
  // the options that show the most boxes: a place AND a port on each side
  shipment_from: "Place of Taking in charge", shipment_from_place: "Shanghai Warehouse", shipment_from_place_2: "Baoshan District",
  shipment_from_port: "Shanghai Port", shipment_from_port_2: "Yangshan Terminal",
  shipment_to: "Place of Final Destination", shipment_to_place: "Jurong Warehouse", shipment_to_place_2: "Tuas Industrial Estate",
  shipment_to_port: "Singapore Port", shipment_to_port_2: "PSA Pasir Panjang",
  latest_shipment_date: "15/12/2026", expiry_date: "31/12/2026", presentation_days: "21",
  drafts: true, drafts_percent: "100", drafts_at: "Term", term_days: "90", term_after: "bill of lading date", term_prepay: "You may not prepay the acceptance of this term LC",
  back_to_back: true, master_dc_no: "MDC-2026-0091", master_dc_issued_by: "ABC BANK LTD",
  doc_bill_of_lading: true, bl_made_out_to: "other (specify)", bl_made_out_to_other: "SHANGHAI EASTERN STEEL CO LTD", bl_freight: "Collect", bl_notify_party: "TAN ENGINEERING PTE LTD, 12 Marina Boulevard, Singapore 018982",
  doc_air_waybill: true, awb_freight: "Collect", awb_notify_party: "TAN ENGINEERING PTE LTD, 12 Marina Boulevard, Singapore 018982",
  doc_delivery_order: true, do_originals: "3", do_copies: "2", do_countersigned_by: "One", do_signature_verified: "need",
  doc_insurance: true, insurance_arrangement: "Insurance covered by applicant under open Cover No.", insurance_cover_no: "OC-2026-0457", insurance_cover_with: "Example Insurance Pte Ltd",
  doc_beneficiary_certificate: true, bencert_couriered: true, bencert_days: "7",
  doc_commercial_invoice: true, invoice_originals: "3", invoice_copies: "3",
  doc_packing_list: true, packing_list_originals: "3", packing_list_copies: "3",
  doc_weight_note: true, weight_note_originals: "2", weight_note_copies: "2",
  doc_certificate_of_origin: true, origin_originals: "1", origin_copies: "2", origin_country: "China",
  doc_other: true, other_documents_1: "QUALITY CERTIFICATE ISSUED BY SGS", other_documents_2: "INSPECTION CERTIFICATE BEFORE SHIPMENT",
  hs_code: "7208.39",
  goods_description: "500 MT hot-rolled steel coils, grade SAE1006, 2.0mm x 1250mm, as per proforma invoice PI-2026-118 dated 20/10/2026. FOB Shanghai (Incoterms 2020).",
  additional_conditions: "All documents must show the credit number. Third party documents are acceptable except the invoice.",
  bank_charges: true, bank_charges_for: "Beneficiary, except charges at DC Issuing Bank's counter",
  confirmation: true, confirmation_charges: "Beneficiary",
  post_shipment_financing: true, financing_type: "Foreign Currency Financing", financing_currency_text: "USD",
  advance_payment: true, advance_payment_account: "072-123456-7",
  debit_issuance_charges: true, issuance_charges_account: "072-123456-7", authorised_person: "TAN WEI MING, Director",
  // The same story under the master-key ids of the design "LC compact, design A" (src/designs/lc-compact-a.json). Another form with this title takes only the ids it has.
  Applicant_Address_1: "12 Marina Boulevard", Applicant_Address_2: "#20-01 Tower 3", Applicant_Address_3: "Marina Bay Financial Centre", Applicant_Address_4: "Singapore",
  Beneficiary_Name: "SHANGHAI EASTERN STEEL CO LTD", Beneficiary_Name_2: "EXPORT DIVISION", Beneficiary_Name_3: "SALES DEPARTMENT", Beneficiary_Name_4: "ATTN MR LI",
  Beneficiary_Address_1: "88 Pudong Avenue", Beneficiary_Address_2: "Pudong New District", Beneficiary_Address_3: "Shanghai 200120", Beneficiary_Address_4: "China",
  Beneficiary_Postal_Code: "200120", Beneficiary_Town: "SHANGHAI", Beneficiary_Country: "CN",
  Beneficiary_Contact: "LI MING", Beneficiary_Tel: "+86 21 58881234", Beneficiary_Fax: "+86 21 58881235",
  Advising_Bank_Name: "BANK OF SHANGHAI", Advising_Bank_Address_1: "100 Century Avenue", Advising_Bank_Address_2: "Pudong New District", Advising_Bank_Address_3: "Shanghai, China",
  Add_value: "5", Minus_Value: "5", Price_Basis_Incoterms: "FOB", Partial_Shipment: "not allowed", Transhipment: "allowed",
  Port_Of_Loading: "Shanghai Port", Port_Of_Loading_2: "Yangshan Terminal", Port_Of_Destination: "Singapore Port", Port_Of_Destination_2: "PSA Pasir Panjang",
  Place_Of_Receipt: "Shanghai Warehouse", Place_Of_Receipt_2: "Baoshan District", Place_Of_Destination: "Jurong Warehouse", Place_Of_Destination_2: "Tuas Industrial Estate",
  Latest_Shipment_Date: "15/12/2026", Expiry_Date: "31/12/2026", Presentation_Period: "21",
  Checkbox_Drafts: true, Drafts_Percent: "100", DC_Tenor: "Term", DC_Tenor_Days: "90", DC_Tenor_Days_after: "bill of lading date", Checkbox_Back_To_Back: true,
  Special_Paragraph_Bills_of_Lading: true, Special_Paragraph_Air_Waybill: true, Special_Paragraph_Delivery_Order: true, Special_Paragraph_Insurance_Policy: true,
  Special_Paragraph_Beneficiary_Certificate: true, Special_Paragraph_Beneficiary_Certificate_Couriered: true,
  Special_Paragraph_Other_Documents: true,
  Special_Paragraph_Commercial_Invoice: true, Special_Paragraph_Commercial_Invoice_Originals: "3",
  Special_Paragraph_Packing_List: true, Special_Paragraph_Packing_List_Originals: "3", Special_Paragraph_Packing_List_Copies: "3",
  Special_Paragraph_Weight_Note: true, Special_Paragraph_Weight_Note_Originals: "2", Special_Paragraph_Weight_Note_Copies: "2",
  Special_Paragraph_Certificate_of_Origin: true, Special_Paragraph_Certificate_of_Origin_Originals: "1", Special_Paragraph_Certificate_of_Origin_Copies: "2", Special_Paragraph_Certificate_of_Origin_Country: "China",
  HS_Code: "7208.39",
  Goods_Description: "500 MT hot-rolled steel coils, grade SAE1006, 2.0mm x 1250mm, as per proforma invoice PI-2026-118 dated 20/10/2026. FOB Shanghai (Incoterms 2020).",
  Special_Instructions: "All documents must show the credit number. Third party documents are acceptable except the invoice.",
  Checkbox_All_Bank_Charges_Outside_Issuing: true, All_Bank_Charges_Outside_Issuing: "Beneficiary, except charges at DC Issuing Bank's counter",
  Confirmation_Required: true, financing_currency: "USD",
};


// ===== from src/sample.ts =======================================================================================

// SAMPLE FORMS AND ANSWERS
// The banker's guarantee example the studio can open, and sampleFor(): believable answers for any form,
// so "Fill with sample" shows what a completed form looks like.

export const GUARANTEE: Template = {
  title: "Banker's Guarantee Application",
  note: "Please complete in block letters. Fields marked with a date take DD/MM/YYYY. Return the signed form to your relationship manager or any branch.",
  sections: [
    {
      title: "Applicant",
      fields: [
        { id: "applicant_name", label: "Applicant name", kind: "text", required: true },
        { id: "applicant_address", label: "Applicant address", kind: "long", required: true },
        { id: "applicant_town", label: "Town", kind: "text", half: true },
        { id: "applicant_country", label: "Country", kind: "select", options: COUNTRIES, half: true },
        { id: "applicant_tel", label: "Tel no", kind: "text", half: true, required: true },
        { id: "applicant_email", label: "Email", kind: "text", half: true },
      ],
    },
    {
      title: "Guarantee amount and type",
      fields: [
        { id: "currency", label: "Currency", kind: "select", options: CURRENCIES, half: true },
        { id: "amount", label: "Amount", kind: "text", half: true, required: true },
        { id: "amount_in_words", label: "Amount in words", kind: "text" },
        {
          id: "guarantee_type",
          label: "Type of guarantee",
          kind: "radio",
          options: ["Performance", "Tender / bid", "Advance payment", "Financial", "Other"],
        },
      ],
    },
    {
      title: "For the benefit of (third party)",
      fields: [
        { id: "beneficiary_name", label: "Beneficiary name", kind: "text", required: true },
        { id: "beneficiary_address", label: "Beneficiary address", kind: "long" },
        { id: "beneficiary_town", label: "Town", kind: "text", half: true },
        { id: "beneficiary_country", label: "Country", kind: "select", options: COUNTRIES, half: true },
        { id: "purpose", label: "Purpose / contract reference", kind: "text" },
      ],
    },
    {
      title: "Dates",
      fields: [
        { id: "effective_date", label: "Effective date", kind: "date", half: true, required: true },
        { id: "expiry_date", label: "Expiry date", kind: "date", half: true, required: true },
        { id: "claim_expiry_date", label: "Claim expiry date", kind: "date", half: true },
      ],
    },
    {
      title: "Requirements of the issuing bank",
      fields: [
        {
          id: "wording",
          label: "Guarantee wording",
          kind: "radio",
          options: ["Bank's standard wording", "Beneficiary's wording (attached)"],
        },
        {
          id: "delivery",
          label: "Deliver the guarantee by",
          kind: "radio",
          options: ["Collect at branch", "Courier to applicant", "Courier to beneficiary"],
        },
        {
          id: "attachments",
          label: "Documents attached",
          kind: "checks",
          options: ["Contract / tender", "Beneficiary's wording", "Board resolution", "Other"],
        },
        { id: "debit_account", label: "Debit charges and margin from account no", kind: "text", half: true },
        { id: "margin", label: "Cash margin", kind: "radio", half: true, options: ["Yes", "No"] },
      ],
    },
    {
      title: "Declaration",
      fields: [
        {
          id: "agree",
          label:
            "I / We request the bank to issue the guarantee above and agree to the bank's terms and conditions for guarantees, which I / we have read.",
          kind: "check",
          required: true,
        },
        { id: "signatory_name", label: "Authorised signatory name", kind: "text", half: true, required: true },
        { id: "signed_date", label: "Date", kind: "date", half: true },
      ],
    },
  ],
};

export const SAMPLE: Values = {
  applicant_name: "TAN ENGINEERING PTE LTD",
  applicant_address: "12 Marina Boulevard\n#20-01 Tower 3",
  applicant_town: "Singapore",
  applicant_country: "Singapore",
  applicant_tel: "+65 6123 4567",
  applicant_email: "finance@tan-eng.com.sg",
  currency: "SGD",
  amount: "250,000.00",
  amount_in_words: "Two hundred and fifty thousand Singapore dollars only",
  guarantee_type: "Performance",
  beneficiary_name: "HARBOUR DEVELOPMENT AUTHORITY",
  beneficiary_address: "1 Harbourfront Avenue",
  beneficiary_town: "Singapore",
  beneficiary_country: "Singapore",
  purpose: "Contract HDA/2026/114 - Pier 3 refurbishment",
  effective_date: "01/11/2026",
  expiry_date: "31/10/2027",
  claim_expiry_date: "31/01/2028",
  wording: "Beneficiary's wording (attached)",
  delivery: "Courier to beneficiary",
  attachments: ["Contract / tender", "Beneficiary's wording"],
  debit_account: "072-123456-7",
  margin: "No",
  agree: true,
  signatory_name: "TAN WEI MING",
  signed_date: "29/10/2026",
};

const day = (plus: number) => {
  const d = new Date();
  d.setDate(d.getDate() + plus);
  return d.toLocaleDateString("en-GB");
};
const TEXT: [RegExp, string][] = [
  [/e-?mail/i, "finance@tan-eng.com.sg"],
  [/tel|phone|mobile|fax|contact (no|number)/i, "+65 6123 4567"],
  [/passport|\bic\b/i, "S1234567A"],
  [/swift/i, "EXBKSGSG"],
  [/cif|registration|ref|acc(ount)? ?no|account|\b(dc|cr|lc) no/i, "072-123456-7"],
  [/word/i, "Two hundred and fifty thousand only"],
  [/plus|minus|%/i, "5"],
  [/amount|sum|value/i, "250,000.00"],
  [/currency/i, "SGD"],
  [/copies|originals/i, "2"],
  [/(beneficiary|third party|3party|drawee|consignee|buyer).*address.*3/i, "Singapore 098632"],
  [/(beneficiary|third party|3party|drawee|consignee|buyer).*address.*2/i, "HarbourFront Centre"],
  [/(beneficiary|third party|3party|drawee|consignee|buyer).*address/i, "1 Harbourfront Avenue"],
  [/country|\bport|airport|place/i, "Singapore"],
  [/address.*3/i, "Singapore 018982"],
  [/address.*2/i, "#20-01 Tower 3"],
  [/address/i, "12 Marina Boulevard"],
  [/days|period|term|tenor/i, "90"],
  [/(beneficiary|third party|drawee).*(contact|person|attention)/i, "LIM MEI LING"],
  [/bank|correspondent/i, "Example Bank Ltd, Singapore"],
  [/beneficiary|drawee|third party|3party|consignee|buyer|notify/i, "HARBOUR DEVELOPMENT AUTHORITY"],
  [/signat|contact|attention|person/i, "TAN WEI MING"],
  [/name|applicant|drawer|seller|shipper|company/i, "TAN ENGINEERING PTE LTD"],
  [/\brate\b/i, "1.35"],
  [/\bno\b|number|code|\bid\b/i, "REF-2026-0114"],
];
const STORY = "Steel fittings for Pier 3 refurbishment, contract HDA/2026/114";

/** The compact LC (src/designs/lc-compact-a.json) renamed boxes to the master keys (#45): its new id -> the id LC_SAMPLE still answers under (same box position). */
const COMPACT_A_OLD_ID: Record<string, string> = { Application_Date: "application_date", Mode_Of_Advising: "mode_of_advising", Applicant_Name: "applicant_name", Applicant_Name_2: "applicant_name_2", Applicant_Name_3: "applicant_name_3", Applicant_Name_4: "applicant_name_4", Applicant_Postal_Code: "applicant_postal_code", Applicant_Town: "applicant_town", Applicant_Country: "applicant_country", Contact_Name: "contact_name", Contact_Tel: "contact_tel", Contact_Fax: "contact_fax", Third_Party_Name: "third_party_name", Third_Party_Name_2: "third_party_name_2", Third_Party_Name_3: "third_party_name_3", Third_Party_Name_4: "third_party_name_4", Third_Party_Address_1: "third_party_address_1", Third_Party_Address_2: "third_party_address_2", Third_Party_Address_3: "third_party_address_3", Third_Party_Address_4: "third_party_address_4", Third_Party_Postal_Code: "third_party_postal_code", Third_Party_Town: "third_party_town", Third_Party_Country: "third_party_country", DC_No: "dc_no", Bank_Code: "bank_code", Currency: "currency", Amount: "amount", GST: "gst", Checkbox_Tolerance: "tolerance", Add_Value: "Add_value", Price_Basis_Other: "price_basis_other", DC_Tenor_Days_After: "DC_Tenor_Days_after", Term_Prepay: "term_prepay", Master_DC_No: "master_dc_no", Master_DC_Issued_By: "master_dc_issued_by", Checkbox_Bill_Of_Lading: "Special_Paragraph_Bills_of_Lading", BL_Made_Out_To: "bl_made_out_to", BL_Made_Out_To_Other: "bl_made_out_to_other", BL_Freight: "bl_freight", BL_Notify_Party: "bl_notify_party", Checkbox_Air_Waybill: "Special_Paragraph_Air_Waybill", AWB_Freight: "awb_freight", AWB_Notify_Party: "awb_notify_party", Checkbox_Delivery_Order: "Special_Paragraph_Delivery_Order", DO_Originals: "do_originals", DO_Copies: "do_copies", DO_Countersigned_By: "do_countersigned_by", DO_Signature_Verified: "do_signature_verified", Checkbox_Insurance_Policy: "Special_Paragraph_Insurance_Policy", Insurance_Arrangement: "insurance_arrangement", Insurance_Cover_No: "insurance_cover_no", Insurance_Cover_With: "insurance_cover_with", Checkbox_Beneficiary_Certificate: "Special_Paragraph_Beneficiary_Certificate", Checkbox_Beneficiary_Certificate_Couriered: "Special_Paragraph_Beneficiary_Certificate_Couriered", Beneficiary_Certificate_Days: "bencert_days", Checkbox_Commercial_Invoice: "Special_Paragraph_Commercial_Invoice", Special_Paragraph_Commercial_Invoice_Copies: "invoice_copies", Checkbox_Packing_List: "Special_Paragraph_Packing_List", Checkbox_Weight_Note: "Special_Paragraph_Weight_Note", Checkbox_Certificate_Of_Origin: "Special_Paragraph_Certificate_of_Origin", Special_Paragraph_Certificate_Of_Origin_Originals: "Special_Paragraph_Certificate_of_Origin_Originals", Special_Paragraph_Certificate_Of_Origin_Copies: "Special_Paragraph_Certificate_of_Origin_Copies", Special_Paragraph_Certificate_Of_Origin_Country: "Special_Paragraph_Certificate_of_Origin_Country", Checkbox_Other_Documents: "Special_Paragraph_Other_Documents", Other_Documents_1: "other_documents_1", Other_Documents_2: "other_documents_2", Checkbox_Confirmation_Required: "Confirmation_Required", Confirmation_Charges: "confirmation_charges", Checkbox_Debit_Issuance_Charges: "debit_issuance_charges", Issuance_Charges_Account: "issuance_charges_account", Checkbox_Advance_Payment: "advance_payment", Advance_Payment_Account: "advance_payment_account", Checkbox_Post_Shipment_Financing: "post_shipment_financing", Financing_Type: "financing_type", Financing_Currency: "financing_currency", Authorised_Person: "authorised_person" };

/** Plausible answers for any form, so every bank form can be tried end to end. The simple guarantee keeps its own. */
export function sampleFor(t: Template): Values {
  if (t.title === "Validation test form") { // the Validation test form (src/designs/validation-test.json): a valid set, easy to break one rule at a time
    return {
      req_applicant_name: "Tan Engineering Pte Ltd", cm_amend: false, sh_agent: "Yes", sh_agent_name: "Lim Trading Agency", lk_terms: "Usance", lk_tenor_days: "90",
      issuing_entity: "DEMO BANK (CHINA) LTD", issuing_branch: "SHANGHAI BRANCH (CHINA)", pf_unit: "Demo Bank Trade Services Singapore", pf_delivery: "Courier",
      pf_note: "Courier to the applicant's registered address", pf_ccy: "USD", pf_amt: "12,500.00", ch_ref: "REF-2026-0042", ch_num: "61234567", ch_let: "TANENG", ch_alnum: "CUST2026A1",
      ch_swift: "500 MT hot-rolled steel coils, as per proforma invoice PI-2026-118.", ch_port: "Shanghai Port", ch_port_2: "Yangshan Terminal", nd_bene: "Shanghai Eastern Steel", nd_addr: "88 Pudong Avenue",
      cur_ccy: "USD", cur_amt: "1,250.50", dt_app: day(0), dt_ship: day(30), dt_exp: day(60), dt_deliver: day(7), dt_issue: day(0), dt_mature: day(90),
      dt_open: day(0), dt_close: day(5), dt_last: day(0), dt_cutoff: day(10), ch_cif: "1234567", ch_ref12: "553010012345", fd_rate: "1,234.50",
      bic: "DEMOSGSG", oo_phone: "+65 6123 4567",
      buyers_rows: "2", buyer_name: "Eastern Steel Co", buyer_addr: "88 Harbour Road", buyer_ccy: "USD", buyer_val: "1,000.00", buyer_name_2: "Northern Metals Ltd", buyer_city_2: "Osaka, Japan", buyer_addr_2: "5 Port Street", buyer_ccy_2: "JPY", buyer_val_2: "250000",
      zh_sc: "新加坡陈氏工程有限公司", zh_tc: "新加坡陳氏工程有限公司", zh_mix: "Tan Engineering 陈氏工程", zh_free: "请于二零二六年十二月前交货。", zh_swift: "Steel coils",
      settle_rows: "1", st_ref: "100200300400", st_loan: "5551234", st_instr: "Full", roll_rows: "1", ro_ref: "100200300401", ro_loan: "5551235",
      sf_ccy: "USD", sf_amt: "1,250.50", sf_tenor: "Term", sf_days: "90", sf_name: "Tan Engineering Pte Ltd",
    };
  }
  if (t.title === LC.template.title) {
    // only the boxes this form has (the basic LC has one place box per side and no Town / Country / name lines); a box whose id was renamed (the compact LC's master-key ids) takes its old id's answer
    return Object.fromEntries(t.sections.flatMap(s => s.fields).flatMap(f => { const v = LC_SAMPLE[f.id] ?? LC_SAMPLE[COMPACT_A_OLD_ID[f.id]]; return v === undefined ? [] : [[f.id, v]]; }));
  }
  const out: Values = {};
  for (const f of t.sections.flatMap(s => s.fields)) {
    const own = SAMPLE[f.id],
      opts = (f.optionsBy ? choicesOf(f, out) : f.options ?? []).filter(o => !o.startsWith("<"));
    if (
      own !== undefined &&
      !(f.kind !== "long" && String(own).includes("\n")) &&
      (!opts.length || [own].flat().every(v => opts.includes(v as string)))
    ) {
      out[f.id] = own;
      continue;
    }
    const guess = TEXT.find(([re]) => re.test(f.label))?.[1];
    switch (f.kind) {
      case "check":
        if (f.required) out[f.id] = true;
        break; // ponytail: ticking every box would pick conflicting options
      case "radio":
        out[f.id] = opts[0] ?? "";
        break;
      case "checks":
        out[f.id] = opts.slice(0, 1);
        break;
      case "select":
        out[f.id] = opts.find(o => o === guess) ?? opts[0] ?? "";
        break;
      case "date":
        out[f.id] = day(
          /claim/i.test(f.label)
            ? 462
            : /expir|until|latest|last/i.test(f.label)
              ? 372
              : /effective|ship|from/i.test(f.label)
                ? 7
                : 0,
        );
        break;
      case "long":
        out[f.id] = /address/i.test(f.label) ? "12 Marina Boulevard\n#20-01 Tower 3" : (guess ?? STORY);
        break;
      default: {
        const byFormat: Record<string, string> = { number: "2", amount: "250,000.00", phone: "+65 6123 4567", account: "072-123456-7", cif: "1234567", ref12: "553010012345", fx8: "12345678", fx2: "01", swift: "EXBKSGSG", letters: "TANENG", alnum: "REF2026" };
        let val = (f.format && byFormat[f.format]) ?? guess ?? (/purpose|goods|descri|instruction|remark|service|detail/i.test(f.label) ? STORY : "SAMPLE");
        if (f.swiftSet) val = val.replace(/[#&@%~]/g, "");
        out[f.id] = val;
      }
    }
  }
  // Answers that only apply after another choice stay blank unless that choice was made.
  for (const f of t.sections.flatMap(s => s.fields)) if (f.requiredIf && !isRequired(f, out)) delete out[f.id];
  return out;
}
