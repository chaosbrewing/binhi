/**
 * What /api/health and /api/auth/me say about the four feature flags (Task 8). Disposable test database only.
 * Nothing leaves this machine: the billing provider is the built-in fake, and AI is never called (no request is made to it).
 */
import { afterEach, describe, expect, it } from "vitest";
import type { BinhiApp } from "../../src/server/app.js";
import { api, testApp } from "../helpers.js";
import { MARKER_KEY } from "../fake-openai.js";

const FLAGS = ["ai", "billing", "plansEnforced", "legalPublished"] as const;
const ON = {
  ai: { BINHI_AI_ENABLED: "true", BINHI_OPENAI_API_KEY: MARKER_KEY },
  billing: { BINHI_BILLING_ENABLED: "true", BINHI_BILLING_PROVIDER: "fake" },
  plansEnforced: { BINHI_PLANS_ENFORCED: "true", BINHI_PLANS_CUTOFF: "2020-01-01T00:00:00Z" },
  legalPublished: { BINHI_LEGAL_PUBLISHED: "true", BINHI_LEGAL_TEST_BYPASS: "1", BINHI_REPORT_ADDRESS: "reports@binhi.test", BINHI_COMPLAINTS_ADDRESS: "complaints@binhi.test" },
} as const;

let open: BinhiApp[] = [];
afterEach(async () => {
  await Promise.all(open.map((a) => a.close()));
  open = [];
});
async function start(env: Record<string, string> = {}): Promise<BinhiApp> {
  const app = await testApp(env);
  open.push(app);
  return app;
}
const health = async (app: BinhiApp) => {
  // Anonymous and without the editor header: the endpoint is public and read-only.
  const res = await app.app.inject({ method: "GET", url: "/api/health" });
  expect(res.statusCode).toBe(200);
  return res.json();
};

describe("GET /api/health flags", () => {
  it("reports all four flags false by default, next to the existing fields", async () => {
    const body = await health(await start());
    expect(body).toEqual({ ok: true, service: "binhi", version: "0.1.0", env: "test", signupEnabled: true, ai: false, billing: false, plansEnforced: false, legalPublished: false });
  });

  for (const flag of FLAGS) {
    it(`turns on only "${flag}" when only that setting is on`, async () => {
      const body = await health(await start(ON[flag]));
      for (const other of FLAGS) expect(body[other], `${flag} on, ${other}`).toBe(other === flag);
    });
  }

  it("reports all four true when all four settings are on, and each is a real boolean", async () => {
    const body = await health(await start({ ...ON.ai, ...ON.billing, ...ON.plansEnforced, ...ON.legalPublished }));
    for (const flag of FLAGS) expect(body[flag], flag).toBe(true);
  });

  it("keeps the signup field as it was", async () => {
    expect((await health(await start({ BINHI_ALLOW_SIGNUP: "false" }))).signupEnabled).toBe(false);
  });

  it("carries no secret, address or key", async () => {
    const text = JSON.stringify(await health(await start({ ...ON.ai, ...ON.billing, ...ON.plansEnforced, ...ON.legalPublished })));
    expect(text).not.toContain(MARKER_KEY);
    expect(text).not.toContain("binhi.test");
    expect(text).not.toContain("2020-01-01");
  });
});

describe("GET /api/auth/me and plansEnforced (the account page reads it to show or hide Plan and usage)", () => {
  it("says false by default, signed in or not", async () => {
    const app = await start();
    expect((await api(app.app, null).get("/api/auth/me")).json().plansEnforced).toBe(false);
  });

  it("says true while enforcement is on, and false again when it is off", async () => {
    const on = await start(ON.plansEnforced);
    expect((await api(on.app, null).get("/api/auth/me")).json().plansEnforced).toBe(true);
    const off = await start();
    expect((await api(off.app, null).get("/api/auth/me")).json().plansEnforced).toBe(false);
  });

  it("is not set by the other flags", async () => {
    const app = await start({ ...ON.ai, ...ON.billing, ...ON.legalPublished });
    expect((await api(app.app, null).get("/api/auth/me")).json().plansEnforced).toBe(false);
  });
});
