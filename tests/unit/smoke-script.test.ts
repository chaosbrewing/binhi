/**
 * scripts/smoke.mjs --expect-dark (Task 8). The script runs as a child process against a stub server on loopback that
 * answers like a healthy BINHI. Nothing here contacts the published site or any other host.
 */
import { createServer, type Server } from "node:http";
import { spawn } from "node:child_process";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const SCRIPT = fileURLToPath(new URL("../../scripts/smoke.mjs", import.meta.url));
const DARK = { ok: true, service: "binhi", version: "0.1.0", env: "production", signupEnabled: true, ai: false, billing: false, plansEnforced: false, legalPublished: false };

let servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.map((s) => new Promise((done) => s.close(done))));
  servers = [];
});

/** A loopback server that passes every ordinary smoke check and serves `health` at /api/health. */
async function stub(health: Record<string, unknown>): Promise<string> {
  const server = createServer((req, res) => {
    const url = req.url ?? "";
    const headers = { "x-content-type-options": "nosniff", "content-type": "application/json" };
    if (url === "/api/health") return void res.writeHead(200, headers).end(JSON.stringify(health));
    if (url === "/signin") return void res.writeHead(200, { "content-type": "text/html" }).end('<html><div id="root"></div></html>');
    if (url.startsWith("/s/_binhi/runtime.js")) return void res.writeHead(200, { "content-type": "text/javascript" }).end("//");
    if (url.startsWith("/s/")) return void res.writeHead(410, { "content-security-policy": "default-src 'none'" }).end("gone");
    if (url === "/api/sites") return void res.writeHead(req.method === "POST" ? 403 : 401, headers).end("{}");
    res.writeHead(404).end();
  });
  servers.push(server);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

function smoke(...args: string[]): Promise<{ code: number | null; out: string }> {
  return new Promise((done) => {
    const child = spawn(process.execPath, [SCRIPT, ...args], { env: { ...process.env, BINHI_PUBLIC_URL: "" } });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => done({ code, out }));
  });
}

describe("scripts/smoke.mjs --expect-dark", () => {
  it("passes on a dark deployment and says so", async () => {
    const r = await smoke(await stub(DARK), "--expect-dark");
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("deployment is dark");
    expect(r.out).toContain("ai=false billing=false plansEnforced=false legalPublished=false");
  });

  for (const flag of ["ai", "billing", "plansEnforced", "legalPublished"]) {
    it(`fails when only "${flag}" is on, and names it`, async () => {
      const r = await smoke(await stub({ ...DARK, [flag]: true }), "--expect-dark");
      expect(r.code, r.out).toBe(1);
      expect(r.out).toContain(`NOT DARK: ${flag} is on`);
    });
  }

  it("names every flag that is on", async () => {
    const r = await smoke(await stub({ ...DARK, ai: true, billing: true }), "--expect-dark");
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("NOT DARK: ai, billing are on");
  });

  it("fails when /api/health reports no flags (an older build), rather than assuming dark", async () => {
    const { ai, billing, plansEnforced, legalPublished, ...old } = DARK;
    void [ai, billing, plansEnforced, legalPublished];
    const r = await smoke(await stub(old), "--expect-dark");
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("does not report ai, billing, plansEnforced, legalPublished");
  });

  it("fails when a flag is not a boolean", async () => {
    const r = await smoke(await stub({ ...DARK, billing: "false" }), "--expect-dark");
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("does not report billing");
  });

  it("accepts the option before the address", async () => {
    const r = await smoke("--expect-dark", await stub({ ...DARK, legalPublished: true }));
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("NOT DARK: legalPublished is on");
  });

  it("without the option, flags that are on do not fail the run; they are only shown", async () => {
    const r = await smoke(await stub({ ...DARK, ai: true }));
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("ai=true");
    expect(r.out).not.toContain("deployment is dark");
  });

  it("refuses an unknown option instead of ignoring it", async () => {
    const r = await smoke(await stub(DARK), "--expect-darkk");
    expect(r.code, r.out).toBe(2);
    expect(r.out).toContain("Unknown option: --expect-darkk");
  });
});
