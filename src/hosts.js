// Company addresses. app.keepstally.com stays the front door and
// my.keepstally.com stays the operator's own investors' portal. Each company gets <name>.keepstally.com for its staff and
// my-<name>.keepstally.com for its investors. The address only CHOOSES the account; the server still checks that the
// person belongs to it. Cookies stay host-only (no Domain attribute anywhere). Off until the operator sets COMPANY_DOMAIN.
export const RESERVED = new Set(["app", "my", "www", "api", "admin", "mail", "investors"]);
export function slugOk(s) {
  return typeof s === "string" && /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])$/.test(s) && !s.includes("--") && !RESERVED.has(s) && !/^(my|app|www)-/.test(s);
}
export function slugFrom(name) {
  let s = String(name || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").replace(/-{2,}/g, "-").slice(0, 40).replace(/-+$/g, "");
  while (/^(my|app|www)-/.test(s)) s = s.replace(/^(my|app|www)-/, "");
  if (s.length < 2) s = `co-${s || "x"}`;
  return RESERVED.has(s) ? `co-${s}` : s;
}
// Which kind of address a request came to. Local tests may name the host in x-kt-host (only with DEV_NO_AUTH on localhost).
export function hostOf(request, url, env) {
  const local = env.DEV_NO_AUTH === "1" && ["localhost", "127.0.0.1"].includes(url.hostname);
  return String((local && request.headers.get("x-kt-host")) || url.hostname).toLowerCase();
}
export function hostKind(host, env) {
  const base = String(env.COMPANY_DOMAIN || "").toLowerCase().replace(/^\.+/, "");
  if (!base || !host.endsWith(`.${base}`)) return { kind: "default" };
  const label = host.slice(0, -(base.length + 1));
  if (label.includes(".")) return { kind: "none" };
  if (label === "my") return { kind: "portal", account: 1 };
  if (RESERVED.has(label)) return { kind: "default" };
  if (label.startsWith("my-")) return slugOk(label.slice(3)) ? { kind: "portal", slug: label.slice(3) } : { kind: "none" };
  return slugOk(label) ? { kind: "staff", slug: label } : { kind: "none" };
}
export async function accountBySlug(env, slug) {
  const r = await env.DB.prepare("SELECT id FROM accounts WHERE slug = ? AND id <> 1").bind(slug).first().catch(() => null);
  return r ? r.id : null;
}
// The exact staff address of a company, as Keeps Watch saves it: https://<slug>.<COMPANY_DOMAIN>, no path, no slash.
export const staffUrl = (env, slug) => `https://${slug}.${String(env.COMPANY_DOMAIN || "").toLowerCase().replace(/^\.+|\.+$/g, "")}`;
// An env that carries the chosen account to the code below it (the bindings stay as they are).
export const withAccount = (env, key, id) => Object.assign(Object.create(env), { [key]: id });
