// Email through Resend, from hello@keepstally.com.
// Investor emails are sent only when the owner presses Send on each one. Portal sign-in codes go only to investors
// the owner has turned the portal on for, and only when that investor asks for a code.
export const mailConfigured = (env) => !!env.RESEND_API_KEY && env.MAIL_ON !== "off";
// HTML copy of a plain-text email: escaped paragraphs; a "Before you send money" paragraph is boxed so it stands out.
export function toHtml(text) {
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const paras = String(text).split(/\n{2,}/).map((p) => {
    const inner = esc(p).replace(/\n/g, "<br>");
    return /^Before you send money/.test(p)
      ? `<p style="margin:0 0 16px;padding:12px 14px;border:2px solid #1a1a1a;border-radius:8px;font-weight:600">${inner}</p>`
      : `<p style="margin:0 0 16px">${inner}</p>`;
  });
  return `<div style="font:16px/1.5 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#1a1a1a;max-width:560px">${paras.join("")}</div>`;
}
// Other companies' mail: it says whose it is, replies go to them, and no bank numbers.
export const fromName = (company) => String(company || "").replace(/[<>"@\r\n,;:\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
export const hasBankNumber = (t) => /\d{9,}/.test(String(t)) || (/\b(routing|aba|iban|swift|acct|account (no|number|#))\b/i.test(String(t)) && /\d{4,}/.test(String(t)));
export const companyFooter = (company) => `\n\nSent through Keeps Tally for ${fromName(company) || "a company"}. Reply to reach them.`;
export async function sendMail(env, { to, subject, text, from, reply_to }) {
  if (!mailConfigured(env)) throw new Error("Email isn't set up yet (RESEND_API_KEY).");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${String(env.RESEND_API_KEY).trim()}`, "content-type": "application/json" },
    body: JSON.stringify({ from: from || env.MAIL_FROM || "Keeps Tally <hello@keepstally.com>", to: [to], subject, text, html: toHtml(text), reply_to: reply_to || env.MAIL_REPLY_TO || "hello@keepstally.com" })
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.message || `The email service answered ${res.status}.`);
  return out.id || null;
}
