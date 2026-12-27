// Investor profile rules, shared by the Worker and the page. Keeps Tally never stores tax IDs or bank numbers.
// Any text field: refuse SSN or EIN shapes and any run of nine or more digits (a ZIP+4 like 15201-1234 is fine).
export function looksSecret(s) {
  const t = String(s || "").replace(/\s/g, "");
  return (/\d{3}-?\d{2}-?\d{4}(?!\d)|\b\d{2}-\d{7}\b|\d{9,}/.test(t)) && !/^\d{5}-\d{4}$/.test(t);
}
// Phone fields: remove spaces, dashes, dots, brackets and a leading +, then accept 10 digits or 11 starting
// with 1. The SSN shape (3-2-4 with dashes or spaces) and exactly nine digits are a tax ID, not a phone.
export const phoneSecret = (s) => { const v = String(s || "").trim(); return /^\d{3}[\s-]\d{2}[\s-]\d{4}$/.test(v) || v.replace(/[\s().+-]/g, "").length === 9 && /^\d+$/.test(v.replace(/[\s().+-]/g, "")); };
export function phoneOk(s) {
  const v = String(s || "").trim();
  if (!v) return true;
  if (phoneSecret(v)) return false;
  const d = v.replace(/^\+/, "").replace(/[\s().-]/g, "");
  return /^\d+$/.test(d) && (d.length === 10 || (d.length === 11 && d[0] === "1"));
}
export const PHONE_MSG = "Enter a 10-digit phone number.";
export const SECRET_MSG = "This looks like a tax ID or bank number. Keeps Tally doesn't store those. Remove it to save.";

// One message per field, or "" when the value is fine. The page shows it under that field only and clears it on input.
export function fieldError(value, isPhone) {
  const v = String(value || "").trim();
  if (!v) return "";
  if (isPhone) return phoneOk(v) ? "" : phoneSecret(v) ? SECRET_MSG : PHONE_MSG;
  return looksSecret(v) ? SECRET_MSG : "";
}
// One phone format everywhere: (412) 555-0100, whatever was typed. Values that aren't a 10 or 11-digit phone stay as typed.
export function formatPhone(value) {
  const d = String(value || "").replace(/\D/g, "");
  const t = d.length === 11 && d[0] === "1" ? d.slice(1) : d;
  return t.length === 10 ? `(${t.slice(0, 3)}) ${t.slice(3, 6)}-${t.slice(6)}` : String(value || "").trim();
}
