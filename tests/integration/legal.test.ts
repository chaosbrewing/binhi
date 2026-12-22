/**
 * Terms acceptance and "Export my data" (Task 7). Disposable test database only. The billing provider is the fake one
 * and OpenAI is a loopback fake; nothing leaves this machine. The legal text itself is never checked here: with legal
 * on, the approval check is skipped through BINHI_LEGAL_TEST_BYPASS=1, which only NODE_ENV=test honours.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { BinhiApp } from "../../src/server/app.js";
import type { OAuthIntent, SocialProvider } from "../../src/core/auth.js";
import { auditLog, billingEvents, subscriptions, users } from "../../src/server/db/schema.js";
import { newId } from "../../src/core/ids.js";
import type { PlanDisplayTable } from "../../src/core/plans.js";
import { SESSION_COOKIE } from "../../src/server/auth/session.js";
import { FakeProvider } from "../../src/server/billing/fake.js";
import { createBrandKitDocument, createDesignDocument } from "../../src/core/creative/index.js";
import { api, createSite, testApp, TINY_PNG, type Session } from "../helpers.js";
import { MARKER_KEY, startFakeOpenAi, type FakeOpenAi } from "../fake-openai.js";
import { SyntheticIssuer, fixtureEnv } from "../oauth-fixture.js";
import { TERMS } from "../../src/server/legal/terms.js";
import { PRIVACY } from "../../src/server/legal/privacy.js";
import { REFUNDS } from "../../src/server/legal/refunds.js";
import { REPORTS } from "../../src/server/legal/reports.js";
import { COMPLAINTS } from "../../src/server/legal/complaints.js";

const TEXTS = [TERMS, PRIVACY, REFUNDS, REPORTS, COMPLAINTS];
const DRAFT_NOTICE = "Not reviewed by a lawyer";

const COMPLETE: PlanDisplayTable = {
  plus: { price: "TEST-PRICE-PLUS", currency: "TEST-CURRENCY", tax: "TEST-TAX-NOTE", period: "test-period" },
  pro: { price: "TEST-PRICE-PRO", currency: "TEST-CURRENCY", tax: "TEST-TAX-NOTE", period: "test-period" },
};
const ADDRESSES = { BINHI_REPORT_ADDRESS: "reports@binhi.test", BINHI_COMPLAINTS_ADDRESS: "complaints@binhi.test" };
const legalOn = { BINHI_LEGAL_PUBLISHED: "true", BINHI_LEGAL_TEST_BYPASS: "1", ...ADDRESSES };
const billingOn = { BINHI_BILLING_ENABLED: "true", BINHI_BILLING_PROVIDER: "fake" };
const SENTENCE = "A quote card about patience for my friend Rosa";

let ip = 1;
/** A different address per call, so the sign-up limiter (20 per address per 10 minutes) never interferes. */
const freshIp = () => `203.0.113.${(ip++ % 250) + 1}`;

async function passwordSignup(app: BinhiApp, extra: Record<string, unknown> = {}) {
  const email = `u${Math.random().toString(36).slice(2)}@example.com`;
  const res = await api(app.app, null).post("/api/auth/signup", { email, password: "correct horse battery", displayName: "Tester", ...extra }, { headers: { "x-forwarded-for": freshIp() } });
  const cookie = res.cookies.find((c) => c.name === SESSION_COOKIE);
  return { res, email, session: cookie ? ({ cookie: `${cookie.name}=${cookie.value}`, user: res.json().user } as Session) : null };
}

/** An account as it exists today: created before the legal pages, never accepted anything. */
async function oldAccount(app: BinhiApp): Promise<Session> {
  const id = newId("usr");
  const email = `${id}@example.com`;
  await app.db.insert(users).values({ id, email, passwordHash: "not-a-real-hash", displayName: "Old timer", createdAt: new Date("2025-01-01T00:00:00Z"),
    // Verified, so these tests see only the terms gate; the email gate (D-W9) is tested in billing.test.ts.
    emailVerifiedAt: new Date("2025-01-01T00:00:00Z") });
  const session = await app.services.sessions.create(id, "legal-test");
  return { cookie: `${SESSION_COOKIE}=${session.token}`, user: { id, email, displayName: "Old timer" } };
}

const me = async (app: BinhiApp, s: Session | null) => (await api(app.app, s).get("/api/auth/me")).json();
const termsRow = async (app: BinhiApp, userId: string) => (await app.db.select({ v: users.termsVersion, at: users.termsAcceptedAt }).from(users).where(eq(users.id, userId)))[0]!;

describe("terms with legal off (the shipped default)", () => {
  let off: BinhiApp;
  let fake: FakeOpenAi;
  let provider: FakeProvider;
  beforeAll(async () => {
    fake = await startFakeOpenAi();
    provider = new FakeProvider();
    off = await testApp({ BINHI_AI_ENABLED: "true", BINHI_OPENAI_API_KEY: MARKER_KEY, BINHI_AI_ENDPOINT: fake.endpoint, ...billingOn }, { billingProvider: provider, planDisplay: COMPLETE });
  });
  afterAll(async () => {
    await off.close();
    await fake.close();
  });

  it("says termsRequired is false for everyone and publishes no legal settings", async () => {
    expect(await me(off, null)).toMatchObject({ user: null, termsRequired: false, legal: null });
    const old = await oldAccount(off);
    expect(await me(off, old)).toMatchObject({ user: { id: old.user.id }, termsRequired: false, legal: null });
    const { session } = await passwordSignup(off);
    expect((await me(off, session!)).termsRequired).toBe(false);
  });

  it("does not record anything at sign-up when the box is sent while legal is off", async () => {
    const { res, session } = await passwordSignup(off, { acceptTerms: "1" });
    expect(res.statusCode).toBe(200);
    expect(await termsRow(off, session!.user.id)).toEqual({ v: null, at: null });
  });

  it("does not block AI drafting or checkout for an account that never accepted", async () => {
    const old = await oldAccount(off);
    const draft = await api(off.app, old).post("/api/ai/drafts", { sentence: SENTENCE });
    expect(draft.statusCode, draft.body).toBe(201);
    const checkout = await api(off.app, old).post("/api/billing/checkout", { plan: "plus", renewalConfirmed: true });
    expect(checkout.statusCode, checkout.body).toBe(200);
    expect(provider.checkouts).toHaveLength(1);
  });

  it("serves no legal text: every legal address answers 404 with no draft text, signed in or not (Task 7 fix 1)", async () => {
    const old = await oldAccount(off);
    for (const s of [null, old]) {
      for (const slug of [...TEXTS.map((t) => t.slug), "nope", "../terms"]) {
        const r = await api(off.app, s).get(`/api/legal/${slug}`);
        expect(r.statusCode, slug).toBe(404);
        expect(r.body).not.toContain(DRAFT_NOTICE);
        expect(r.body).not.toContain("[COMPANY LEGAL NAME]");
      }
    }
  });

  it("refuses POST /api/account/terms with 409 and writes nothing", async () => {
    const old = await oldAccount(off);
    const res = await api(off.app, old).post("/api/account/terms", { version: "1" });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("LEGAL_NOT_PUBLISHED");
    expect(await termsRow(off, old.user.id)).toEqual({ v: null, at: null });
  });
});

describe("terms with legal on", () => {
  let on: BinhiApp;
  let fake: FakeOpenAi;
  let provider: FakeProvider;
  const issuer = new SyntheticIssuer();
  beforeAll(async () => {
    fake = await startFakeOpenAi();
    provider = new FakeProvider();
    on = await testApp({ ...fixtureEnv(), ...legalOn, BINHI_AI_ENABLED: "true", BINHI_OPENAI_API_KEY: MARKER_KEY, BINHI_AI_ENDPOINT: fake.endpoint, ...billingOn }, { billingProvider: provider, planDisplay: COMPLETE, oidcFetchImpl: issuer.fetch });
  });
  afterAll(async () => {
    await on.close();
    await fake.close();
  });
  beforeEach(() => {
    fake.reset();
    provider.checkouts.length = 0;
    provider.portals.length = 0;
    provider.cancellations.length = 0;
  });

  const cookieOf = (r: { cookies: { name: string; value: string }[] }, name: string) => {
    const found = r.cookies.find((c) => c.name === name);
    return found ? `${found.name}=${found.value}` : "";
  };
  async function socialSignIn(p: SocialProvider): Promise<Session> {
    const started = await api(on.app, null).post(`/api/auth/${p}/start`, { intent: "login" satisfies OAuthIntent }, { headers: { "x-forwarded-for": freshIp() } });
    expect(started.statusCode, started.body).toBe(200);
    const data = issuer.authorize(started.json().redirectUrl, { sub: `${p}-${Math.random().toString(36).slice(2)}`, email: `${p}-${Math.random().toString(36).slice(2)}@example.invalid` });
    const binding = cookieOf(started, `binhi_oauth_${p}`);
    const r = p === "google"
      ? await on.app.inject({ method: "GET", url: `/api/auth/google/callback?${new URLSearchParams(data)}`, headers: { cookie: binding } })
      : await on.app.inject({ method: "POST", url: "/api/auth/apple/callback", headers: { cookie: binding, "content-type": "application/x-www-form-urlencoded" }, payload: new URLSearchParams(data).toString() });
    expect(r.headers.location, r.body).toBe("/");
    const c = cookieOf(r, SESSION_COOKIE);
    return { cookie: c, user: (await me(on, { cookie: c } as Session)).user };
  }

  it("publishes the terms version and both addresses to the page, signed in or not", async () => {
    const legal = { termsVersion: "1", reportAddress: "reports@binhi.test", complaintsAddress: "complaints@binhi.test" };
    expect(await me(on, null)).toMatchObject({ user: null, termsRequired: false, legal });
    expect((await me(on, await oldAccount(on))).legal).toEqual(legal);
  });

  it("requires the terms from an account created before the pages existed", async () => {
    const old = await oldAccount(on);
    expect((await me(on, old)).termsRequired).toBe(true);
  });

  it("requires the terms from new Google and Apple accounts", async () => {
    for (const p of ["google", "apple"] as const) {
      const s = await socialSignIn(p);
      expect(s.user, p).toBeTruthy();
      expect((await me(on, s)).termsRequired, p).toBe(true);
      expect((await termsRow(on, s.user.id)).v, p).toBeNull();
    }
  });

  it("refuses a password sign-up without the box ticked, and creates no account", async () => {
    for (const extra of [{}, { acceptTerms: "" }, { acceptTerms: true }, { acceptTerms: "0" }, { acceptTerms: "2" }]) {
      const { res, email } = await passwordSignup(on, extra);
      expect(res.statusCode, JSON.stringify(extra)).toBe(400);
      expect(res.json().error.code, JSON.stringify(extra)).toBe("TERMS_NOT_ACCEPTED");
      expect(await on.db.select().from(users).where(eq(users.email, email))).toHaveLength(0);
    }
  });

  it("records acceptance in the same request when the box is ticked, so the new account is not asked again", async () => {
    const before = Date.now();
    const { res, session } = await passwordSignup(on, { acceptTerms: "1" });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().termsRequired).toBe(false);
    const row = await termsRow(on, session!.user.id);
    expect(row.v).toBe("1");
    expect(row.at!.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect((await me(on, session!)).termsRequired).toBe(false);
    const audits = await on.db.select().from(auditLog).where(eq(auditLog.actorId, session!.user.id));
    expect(audits.map((a) => a.action)).toContain("terms.accepted");
  });

  it("says termsRequired at sign-in for an account that has not accepted", async () => {
    const created = await passwordSignup(on, { acceptTerms: "1" });
    await on.db.update(users).set({ termsVersion: null, termsAcceptedAt: null }).where(eq(users.id, created.session!.user.id));
    const login = await api(on.app, null).post("/api/auth/login", { email: created.email, password: "correct horse battery" }, { headers: { "x-forwarded-for": freshIp() } });
    expect(login.statusCode).toBe(200);
    expect(login.json().termsRequired).toBe(true);
  });

  it("refuses a wrong version with 400 and keeps the terms required; the current version clears it", async () => {
    const old = await oldAccount(on);
    for (const version of ["0", "2", "", " 1", 1, null]) {
      const res = await api(on.app, old).post("/api/account/terms", { version });
      expect(res.statusCode, String(version)).toBe(400);
      expect((await me(on, old)).termsRequired).toBe(true);
    }
    expect((await api(on.app, null).post("/api/account/terms", { version: "1" })).statusCode).toBe(401);
    const ok = await api(on.app, old).post("/api/account/terms", { version: "1" });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json()).toEqual({ ok: true, termsRequired: false });
    expect((await me(on, old)).termsRequired).toBe(false);
    expect((await termsRow(on, old.user.id)).v).toBe("1");
  });

  it("creates no subscription row, no billing event and no provider call when terms are accepted", async () => {
    const old = await oldAccount(on);
    const subsBefore = (await on.db.select().from(subscriptions)).length;
    const eventsBefore = (await on.db.select().from(billingEvents)).length;
    expect((await api(on.app, old).post("/api/account/terms", { version: "1" })).statusCode).toBe(200);
    expect(await on.db.select().from(subscriptions).where(eq(subscriptions.userId, old.user.id))).toHaveLength(0);
    expect(await on.db.select().from(subscriptions)).toHaveLength(subsBefore);
    expect(await on.db.select().from(billingEvents)).toHaveLength(eventsBefore);
    expect(provider.checkouts).toHaveLength(0);
    expect(provider.portals).toHaveLength(0);
    expect(provider.cancellations).toHaveLength(0);
  });

  it("refuses AI drafting with 403 TERMS_REQUIRED until accepted, without calling OpenAI", async () => {
    const old = await oldAccount(on);
    const refused = await api(on.app, old).post("/api/ai/drafts", { sentence: SENTENCE });
    expect(refused.statusCode).toBe(403);
    expect(refused.json().error.code).toBe("TERMS_REQUIRED");
    expect(fake.received).toHaveLength(0);
    await api(on.app, old).post("/api/account/terms", { version: "1" });
    const drafted = await api(on.app, old).post("/api/ai/drafts", { sentence: SENTENCE });
    expect(drafted.statusCode, drafted.body).toBe(201);
  });

  it("refuses checkout with 403 TERMS_REQUIRED until accepted, without calling the provider; the portal is not gated", async () => {
    const old = await oldAccount(on);
    const refused = await api(on.app, old).post("/api/billing/checkout", { plan: "plus", renewalConfirmed: true });
    expect(refused.statusCode).toBe(403);
    expect(refused.json().error.code).toBe("TERMS_REQUIRED");
    expect(provider.checkouts).toHaveLength(0);
    // Managing or cancelling an existing subscription never waits for the terms.
    expect((await api(on.app, old).post("/api/billing/portal")).json().error.code).toBe("NO_SUBSCRIPTION");
    await api(on.app, old).post("/api/account/terms", { version: "1" });
    const ok = await api(on.app, old).post("/api/billing/checkout", { plan: "plus", renewalConfirmed: true });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(provider.checkouts).toHaveLength(1);
  });

  it("serves each of the five texts without sign-in, not cached, and 404 for anything else (Task 7 fix 1)", async () => {
    for (const t of TEXTS) {
      const r = await api(on.app, null).get(`/api/legal/${t.slug}`);
      expect(r.statusCode, t.slug).toBe(200);
      expect(r.headers["cache-control"]).toBe("no-store");
      expect(r.json()).toEqual({ slug: t.slug, title: t.title, markdown: t.markdown });
    }
    for (const slug of ["nope", "TERMS", "legal-approved", "constructor", "__proto__"]) expect((await api(on.app, null).get(`/api/legal/${slug}`)).statusCode, slug).toBe(404);
  });

  it("reports nothing recorded when there is no live account row to record on (Task 7 fix 1)", async () => {
    expect(await on.services.terms.accept("usr_does_not_exist", "1")).toBe(false);
    const old = await oldAccount(on);
    expect(await on.services.terms.accept(old.user.id, "1")).toBe(true);
  });

  it("makes everyone accept again when BINHI_TERMS_VERSION changes", async () => {
    const accepted = (await passwordSignup(on, { acceptTerms: "1" })).session!;
    const old = await oldAccount(on);
    await api(on.app, old).post("/api/account/terms", { version: "1" });
    const bumped = await testApp({ ...fixtureEnv(), ...legalOn, BINHI_TERMS_VERSION: "2", BINHI_AI_ENABLED: "true", BINHI_OPENAI_API_KEY: MARKER_KEY, BINHI_AI_ENDPOINT: fake.endpoint, ...billingOn }, { billingProvider: provider, planDisplay: COMPLETE, truncate: false });
    try {
      for (const s of [accepted, old]) {
        expect((await me(bumped, s)).termsRequired).toBe(true);
        expect((await api(bumped.app, s).post("/api/ai/drafts", { sentence: SENTENCE })).json().error.code).toBe("TERMS_REQUIRED");
        expect((await api(bumped.app, s).post("/api/account/terms", { version: "1" })).statusCode).toBe(400);
        expect((await api(bumped.app, s).post("/api/account/terms", { version: "2" })).statusCode).toBe(200);
        expect((await me(bumped, s)).termsRequired).toBe(false);
      }
      // A sign-up on the bumped server must send the new version.
      expect((await passwordSignup(bumped, { acceptTerms: "1" })).res.statusCode).toBe(400);
      expect((await passwordSignup(bumped, { acceptTerms: "2" })).res.statusCode).toBe(200);
    } finally {
      await bumped.close();
    }
  });
});

describe("export my data", () => {
  let b: BinhiApp;
  beforeAll(async () => {
    b = await testApp({ ...legalOn });
  });
  afterAll(async () => b.close());

  async function fill(s: Session, label: string) {
    const site = await createSite(b.app, s, "blank", `${label} site`);
    const doc = createDesignDocument(800, 600);
    const project = (await api(b.app, s).post("/api/projects", { kind: "design", name: `${label} design`, document: doc })).json().project;
    const kit = (await api(b.app, s).post("/api/brand-kits", { name: `${label} kit`, document: createBrandKitDocument() })).json().kit;
    expect((await api(b.app, s).put("/api/template-library/favorites/tpl.design.quote-card")).statusCode).toBe(200);
    const lib = (await api(b.app, s).post("/api/library", TINY_PNG, { headers: { "content-type": "image/png", "x-binhi-filename": `${label}-library.png` } })).json().asset;
    const media = (await api(b.app, s).post(`/api/sites/${site.id}/assets`, TINY_PNG, { headers: { "content-type": "image/png", "x-binhi-filename": `${label}-media.png` } })).json().asset;
    return { site, project, kit, lib, media };
  }

  it("requires sign-in", async () => {
    const res = await api(b.app, null).get("/api/account/export");
    expect(res.statusCode).toBe(401);
  });

  it("contains the account's own sites, projects, brand kits, favourites and media index, nothing of another user's and no password hash", async () => {
    const mine = (await passwordSignup(b, { acceptTerms: "1" })).session!;
    const theirs = (await passwordSignup(b, { acceptTerms: "1" })).session!;
    const a = await fill(mine, "Mine");
    const t = await fill(theirs, "Theirs");

    const res = await api(b.app, mine).get("/api/account/export");
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers["content-type"]).toMatch(/^application\/json/);
    expect(res.headers["content-disposition"]).toMatch(/^attachment; filename="binhi-export-\d{4}-\d{2}-\d{2}\.json"$/);
    expect(res.headers["cache-control"]).toBe("no-store");
    const body = res.json();
    expect(Object.keys(body).sort()).toEqual(["account", "brandKits", "exportedAt", "mediaIndex", "projects", "sites", "templateFavorites"]);
    expect(Number.isNaN(Date.parse(body.exportedAt))).toBe(false);
    expect(body.account).toEqual({ id: mine.user.id, email: mine.user.email, displayName: "Tester", createdAt: expect.any(String) });
    expect(body.sites).toEqual([{ id: a.site.id, name: "Mine site", slug: a.site.slug, document: expect.objectContaining({ pages: expect.any(Array) }), revision: expect.any(Number) }]);
    expect(body.projects).toEqual([{ id: a.project.id, kind: "design", name: "Mine design", document: expect.objectContaining({ width: 800, height: 600 }) }]);
    expect(body.brandKits.map((k: { id: string; name: string }) => [k.id, k.name])).toEqual([[a.kit.id, "Mine kit"]]);
    expect(body.templateFavorites).toEqual(["tpl.design.quote-card"]);
    expect(body.mediaIndex.map((m: { id: string }) => m.id).sort()).toEqual([a.lib.id, a.media.id].sort());
    for (const m of body.mediaIndex) expect(Object.keys(m).sort()).toEqual(["byteSize", "filename", "id", "url"]);
    expect(body.mediaIndex.find((m: { id: string }) => m.id === a.lib.id)).toEqual({ id: a.lib.id, filename: "Mine-library.png", byteSize: TINY_PNG.length, url: `https://binhi.test/api/library/${a.lib.id}/file` });

    const text = res.body;
    for (const id of [theirs.user.id, t.site.id, t.project.id, t.kit.id, t.lib.id, t.media.id, theirs.user.email, "Theirs"]) expect(text).not.toContain(id);
    const [row] = await b.db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, mine.user.id));
    expect(text).not.toContain(row!.hash);
    expect(text.toLowerCase()).not.toMatch(/password|hash|scrypt|session|token/);
  });

  it("is not gated by the terms, so a person who does not accept can still take their data", async () => {
    const old = await oldAccount(b);
    expect((await me(b, old)).termsRequired).toBe(true);
    expect((await api(b.app, old).get("/api/account/export")).statusCode).toBe(200);
  });

  it("is rate limited per account", async () => {
    const s = (await passwordSignup(b, { acceptTerms: "1" })).session!;
    const codes: number[] = [];
    for (let i = 0; i < 7; i++) codes.push((await api(b.app, s).get("/api/account/export")).statusCode);
    expect(codes.slice(0, 5)).toEqual([200, 200, 200, 200, 200]);
    expect(codes.slice(5)).toEqual([429, 429]);
    // Another account is not affected.
    const other = (await passwordSignup(b, { acceptTerms: "1" })).session!;
    expect((await api(b.app, other).get("/api/account/export")).statusCode).toBe(200);
  });
});
