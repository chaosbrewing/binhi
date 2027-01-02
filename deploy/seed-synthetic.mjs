#!/usr/bin/env node
/**
 * Puts a little made-up data into a BINHI that is being rehearsed: one account, one website, one image, published.
 *   node deploy/seed-synthetic.mjs https://localhost:8443
 * For rehearsal and staging only. Never run it against a BINHI that holds real people's data.
 * Prints the published address path (/s/<slug>/) on the last line.
 */
const base = (process.argv[2] ?? "").replace(/\/$/, "");
if (!base) {
  console.error("usage: node deploy/seed-synthetic.mjs <base address>");
  process.exit(2);
}
const TINY_PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR4nGP4z8DwHwyBNAgAAEoIBf+mKRSyAAAAAElFTkSuQmCC", "base64");
let cookie = "";
async function call(method, path, { json, body, headers = {} } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { "x-binhi-request": "editor", ...(cookie ? { cookie } : {}), ...(json ? { "content-type": "application/json" } : {}), ...headers },
    body: json ? JSON.stringify(json) : body,
  });
  const set = res.headers.getSetCookie?.() ?? [];
  if (set.length) cookie = set.map((c) => c.split(";")[0]).join("; ");
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : {};
}
const email = `rehearsal-${Date.now().toString(36)}@example.com`;
await call("POST", "/api/auth/signup", { json: { email, password: "rehearsal only, made up", displayName: "Rehearsal" } });
const { site } = await call("POST", "/api/sites", { json: { name: "Rehearsal site", templateId: "blank" } });
await call("POST", `/api/sites/${site.id}/assets`, { body: TINY_PNG, headers: { "content-type": "image/png", "x-binhi-filename": "dot.png", "x-binhi-alt": "A dot" } });
const published = await call("POST", `/api/sites/${site.id}/publish`);
const state = published.publication?.state ?? published.state ?? "unknown";
if (state !== "live") throw new Error(`publication is "${state}", expected "live": ${JSON.stringify(published).slice(0, 300)}`);
const page = await fetch(`${base}/s/${site.slug}/`);
if (page.status !== 200) throw new Error(`published page -> ${page.status}`);
console.log(`account, site, image and publication created; published page answers 200`);
console.log(`/s/${site.slug}/`);
