import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { BinhiApp } from "../../src/server/app.js";
import { api, batch, createSite, signup as realSignup, testApp, TINY_PNG, type Session } from "../helpers.js";
import { assets, projects, sites, users } from "../../src/server/db/schema.js";
import { SESSION_COOKIE } from "../../src/server/auth/session.js";
import { createSiteDocument } from "../../src/core/index.js";
import { createDesignDocument } from "../../src/core/creative/index.js";
import { newId } from "../../src/core/ids.js";
import { PLANS, PAST_DUE_GRACE_MS, type PaidPlanId } from "../../src/core/plans.js";
import { EntitlementService } from "../../src/server/billing/entitlements.js";

const CUTOFF = "2020-01-01T00:00:00Z"; // every account made during a test is created after this, so it is free by default
const LONG_AGO = new Date("2019-06-01T00:00:00Z"); // created before the cutoff: legacy
const MB = 1024 * 1024;

let b: BinhiApp;
const enforced = { BINHI_PLANS_ENFORCED: "true", BINHI_PLANS_CUTOFF: CUTOFF };

/**
 * A signed-in account made straight through the database and the session service. The sign-up route allows
 * 20 attempts per ten minutes per app, and these tests need more accounts than that; one test uses the real route.
 */
async function signup(_app: BinhiApp["app"]): Promise<Session> {
  const id = newId("usr");
  const email = `${id}@example.com`;
  await b.db.insert(users).values({ id, email, passwordHash: "not-a-real-hash", displayName: "Tester" });
  const session = await b.services.sessions.create(id, "plans-test");
  return { cookie: `${SESSION_COOKIE}=${session.token}`, user: { id, email, displayName: "Tester" } };
}
const setCreatedAt = (userId: string, at: Date) => b.sql`update binhi_users set created_at = ${at.toISOString()}::timestamptz where id = ${userId}`;
async function setSubscription(userId: string, plan: string, status: string, pastDueSince: Date | null = null) {
  await b.sql`insert into binhi_subscriptions (id, user_id, plan, status, past_due_since) values (${newId("sub")}, ${userId}, ${plan}, ${status}, ${pastDueSince ? pastDueSince.toISOString() : null}::timestamptz)
    on conflict (user_id) do update set plan = excluded.plan, status = excluded.status, past_due_since = excluded.past_due_since, updated_at = now()`;
}
async function seedSites(ownerId: string, n: number) {
  const document = createSiteDocument("blank", "Seed");
  await b.db.insert(sites).values(Array.from({ length: n }, (_, i) => ({ id: newId("site"), ownerId, name: `Seed ${i}`, slug: `seed-${newId("s")}`, templateId: "blank", document, revision: 0 })));
}
async function seedProjects(ownerId: string, n: number) {
  const document = createDesignDocument(100, 100);
  await b.db.insert(projects).values(Array.from({ length: n }, (_, i) => ({ id: newId("prj"), ownerId, kind: "design" as const, name: `Seed ${i}`, document, schemaVersion: document.schemaVersion, revision: 0 })));
}
async function seedAsset(ownerId: string, siteId: string, byteSize: number) {
  const id = newId("ast");
  await b.db.insert(assets).values({ id, ownerId, siteId, filename: "seed.png", mimeType: "image/png", byteSize, storage: "postgres", storageKey: `${siteId}/${id}/seed.png`, sha256: "0".repeat(64) });
  return id;
}
const upload = (session: Session, siteId: string, body: Buffer = TINY_PNG) =>
  api(b.app, session).post(`/api/sites/${siteId}/assets`, body, { headers: { "content-type": "image/png", "x-binhi-filename": "photo.png" } });
const newSite = (session: Session, name = "Another site") => api(b.app, session).post("/api/sites", { name, templateId: "blank" });
const newProject = (session: Session, name = "Another project") => api(b.app, session).post("/api/projects", { kind: "design", name, document: createDesignDocument(100, 100) });

describe("plan limits with enforcement on", () => {
  beforeAll(async () => {
    b = await testApp(enforced);
  });
  afterAll(async () => b.close());

  it("refuses a free account's fourth website with status 400, keeping the old wording and putting the plan's number in it", async () => {
    const s = await signup(b.app);
    for (let i = 1; i <= PLANS.free.maxSites; i++) expect((await newSite(s, `Site ${i}`)).statusCode).toBe(200);
    const res = await newSite(s, "Site 4");
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toMatchObject({ code: "BAD_REQUEST", message: "You can have up to 3 websites" });
    expect((await api(b.app, s).get("/api/sites")).json().sites).toHaveLength(3);
  });

  it("lets a grandfathered account still make its 50th website, and refuses the 51st", async () => {
    const s = await signup(b.app);
    await setCreatedAt(s.user.id, LONG_AGO);
    await seedSites(s.user.id, 49);
    expect((await newSite(s, "Fiftieth")).statusCode).toBe(200);
    const res = await newSite(s, "Fifty first");
    expect(res.statusCode).toBe(400);
    expect(res.json().error.message).toBe("You can have up to 50 websites");
  });

  it("refuses a free account's 51st project and a grandfathered account's 501st, with the plan's number in the message", async () => {
    const free = await signup(b.app);
    await seedProjects(free.user.id, PLANS.free.maxProjects - 1);
    expect((await newProject(free, "Fiftieth")).statusCode).toBe(200);
    const refused = await newProject(free, "Fifty first");
    expect(refused.statusCode).toBe(400);
    expect(refused.json().error).toMatchObject({ code: "BAD_REQUEST", message: "You can have up to 50 projects" });

    const legacy = await signup(b.app);
    await setCreatedAt(legacy.user.id, LONG_AGO);
    await seedProjects(legacy.user.id, 499);
    expect((await newProject(legacy, "Five hundredth")).statusCode).toBe(200);
    expect((await newProject(legacy, "Over")).json().error.message).toBe("You can have up to 500 projects");
  });

  it("gives each paid plan its own limits, and an upgrade takes effect on the next request", async () => {
    const s = await signup(b.app);
    await seedSites(s.user.id, 3);
    expect((await newSite(s)).statusCode).toBe(400);
    await setSubscription(s.user.id, "plus", "active");
    await seedSites(s.user.id, 6); // 9 in total
    expect((await newSite(s, "Tenth")).statusCode).toBe(200);
    const plusRefused = await newSite(s, "Eleventh");
    expect(plusRefused.statusCode).toBe(400);
    expect(plusRefused.json().error.message).toBe("You can have up to 10 websites");
    await setSubscription(s.user.id, "pro", "active");
    expect((await newSite(s, "Eleventh")).statusCode).toBe(200);
  });

  describe("an account from before the cutoff that pays for a plan (final review finding 2)", () => {
    const keepsLegacy = (plan: PaidPlanId) => ({
      aiDraftsPerDay: Math.max(PLANS[plan].aiDraftsPerDay, PLANS.legacy.aiDraftsPerDay),
      maxSites: Math.max(PLANS[plan].maxSites, PLANS.legacy.maxSites),
      maxProjects: Math.max(PLANS[plan].maxProjects, PLANS.legacy.maxProjects),
      maxMediaBytesPerSite: Math.max(PLANS[plan].maxMediaBytesPerSite, PLANS.legacy.maxMediaBytesPerSite),
      maxMediaFilesPerSite: Math.max(PLANS[plan].maxMediaFilesPerSite, PLANS.legacy.maxMediaFilesPerSite),
    });

    it("keeps legacy's 50 websites and 500 projects while on active Plus, and still gets Plus's AI allowance", async () => {
      const s = await signup(b.app);
      await setCreatedAt(s.user.id, LONG_AGO);
      await setSubscription(s.user.id, "plus", "active");
      const res = (await api(b.app, s).get("/api/account/plan")).json();
      expect(res.plan).toBe("plus");
      expect(res.limits).toEqual(keepsLegacy("plus"));
      expect(res.limits).toMatchObject({ maxSites: 50, maxProjects: 500, aiDraftsPerDay: PLANS.plus.aiDraftsPerDay });
      // Past Plus's own 10 websites: the 11th is allowed, the 51st is refused with legacy's number.
      await seedSites(s.user.id, 10);
      expect((await newSite(s, "Eleventh")).statusCode).toBe(200);
      await seedSites(s.user.id, 39); // 50 in total
      const refused = await newSite(s, "Fifty-first");
      expect(refused.statusCode).toBe(400);
      expect(refused.json().error.message).toBe("You can have up to 50 websites");
    });

    it("keeps at least legacy while past due inside the grace period, and has legacy after it or after a cancel", async () => {
      const day = 24 * 60 * 60 * 1000;
      const inside = await signup(b.app);
      await setCreatedAt(inside.user.id, LONG_AGO);
      await setSubscription(inside.user.id, "plus", "past_due", new Date(Date.now() - day));
      expect((await api(b.app, inside).get("/api/account/plan")).json()).toMatchObject({ plan: "plus", limits: keepsLegacy("plus") });
      const lapsed = await signup(b.app);
      await setCreatedAt(lapsed.user.id, LONG_AGO);
      await setSubscription(lapsed.user.id, "plus", "past_due", new Date(Date.now() - PAST_DUE_GRACE_MS - day));
      expect((await api(b.app, lapsed).get("/api/account/plan")).json()).toMatchObject({ plan: "legacy", limits: PLANS.legacy });
      const canceled = await signup(b.app);
      await setCreatedAt(canceled.user.id, LONG_AGO);
      await setSubscription(canceled.user.id, "plus", "canceled");
      expect((await api(b.app, canceled).get("/api/account/plan")).json()).toMatchObject({ plan: "legacy", limits: PLANS.legacy });
    });

    it("leaves an account created after the cutoff on Plus's own numbers", async () => {
      const s = await signup(b.app);
      await setSubscription(s.user.id, "plus", "active");
      expect((await api(b.app, s).get("/api/account/plan")).json()).toMatchObject({ plan: "plus", limits: PLANS.plus });
    });
  });

  it("does not let one account's plan change another's", async () => {
    const paid = await signup(b.app);
    const other = await signup(b.app);
    await setSubscription(paid.user.id, "pro", "active");
    expect((await api(b.app, paid).get("/api/account/plan")).json().plan).toBe("pro");
    expect((await api(b.app, other).get("/api/account/plan")).json().plan).toBe("free");
  });

  describe("an account whose paid plan lapsed and who now holds more than the free plan allows (Review Focus 3)", () => {
    let s: Session;
    let published: { id: string; slug: string };
    let projectId: string;
    let projectRevision: number;
    beforeAll(async () => {
      s = await signup(b.app);
      await setSubscription(s.user.id, "plus", "active");
      // ten websites made while the plan was paid; the first is a real, publishable one
      const first = await api(b.app, s).post("/api/sites", { name: "Live Portfolio", templateId: "portfolio" });
      published = first.json().site;
      for (let i = 2; i <= 10; i++) expect((await newSite(s, `Site ${i}`)).statusCode).toBe(200);
      const created = await newProject(s, "Launch post");
      projectId = created.json().project.id;
      projectRevision = created.json().project.revision;
      await seedProjects(s.user.id, PLANS.free.maxProjects + 10); // 61 projects against a free limit of 50
      expect((await upload(s, published.id)).statusCode).toBe(200);
      await setSubscription(s.user.id, "plus", "canceled"); // the plan ends: back to free, nothing removed
    });

    it("is on the free plan and still holds everything", async () => {
      const res = await api(b.app, s).get("/api/account/plan");
      expect(res.json()).toEqual({ plan: "free", limits: PLANS.free, usage: { sites: 10, projects: PLANS.free.maxProjects + 11 } });
      expect((await api(b.app, s).get("/api/sites")).json().sites).toHaveLength(10);
    });

    it("can open, edit, save and publish a website it already has", async () => {
      const opened = await api(b.app, s).get(`/api/sites/${published.id}`);
      expect(opened.statusCode).toBe(200);
      const doc = opened.json().site.document;
      const sectionId = doc.pages[0].sections[0].id;
      const edited = await api(b.app, s).post(`/api/sites/${published.id}/ops`, batch(0, [{ type: "insertComponent", target: { parentId: sectionId }, componentType: "button", props: { label: "Still editable" } }]));
      expect(edited.statusCode).toBe(200);
      expect(edited.json().revision).toBe(1);
      const renamed = await api(b.app, s).patch(`/api/sites/${published.id}`, { name: "Renamed while over the limit" });
      expect(renamed.statusCode).toBe(200);
      expect((await api(b.app, s).get(`/api/sites/${published.id}/revisions`)).statusCode).toBe(200);
      const preview = await api(b.app, s).get(`/api/sites/${published.id}/preview/`);
      expect(preview.statusCode).toBe(200);
      expect(preview.body).toContain("Still editable");
      const live = await api(b.app, s).post(`/api/sites/${published.id}/publish`);
      expect(live.statusCode).toBe(200);
      expect(live.json().publication.state).toBe("live");
      const page = await b.app.inject({ method: "GET", url: `/s/${published.slug}/` });
      expect(page.statusCode).toBe(200);
      expect(page.body).toContain("Still editable");
    });

    it("can open, edit, save and read back a design project it already has", async () => {
      expect((await api(b.app, s).get(`/api/projects/${projectId}`)).statusCode).toBe(200);
      const saved = await api(b.app, s).patch(`/api/projects/${projectId}`, { name: "Saved while over the limit", document: createDesignDocument(200, 200), baseRevision: projectRevision });
      expect(saved.statusCode).toBe(200);
      expect(saved.json().project).toMatchObject({ name: "Saved while over the limit", revision: projectRevision + 1 });
      const reread = await api(b.app, s).get(`/api/projects/${projectId}`);
      expect(reread.json().project.document).toMatchObject({ width: 200, height: 200 }); // what an export renders from
      expect((await api(b.app, s).get("/api/projects")).json().projects.length).toBeGreaterThan(PLANS.free.maxProjects);
    });

    it("is refused only when it tries to create something new, with the free plan's numbers in the messages", async () => {
      const site = await newSite(s);
      expect(site.statusCode).toBe(400);
      expect(site.json().error.message).toBe("You can have up to 3 websites");
      const project = await newProject(s);
      expect(project.statusCode).toBe(400);
      expect(project.json().error.message).toBe("You can have up to 50 projects");
      const copy = await api(b.app, s).post(`/api/projects/${projectId}/duplicate`, {});
      expect(copy.statusCode).toBe(400);
      expect(copy.json().error.message).toBe("You can have up to 50 projects");
      expect((await api(b.app, s).get("/api/sites")).json().sites).toHaveLength(10);
    });

    it("can still upload within the free media limit, and delete sites and projects", async () => {
      expect((await upload(s, published.id)).statusCode).toBe(200);
      const list = (await api(b.app, s).get("/api/sites")).json().sites as { id: string }[];
      const toDelete = list.find((x) => x.id !== published.id)!;
      expect((await api(b.app, s).del(`/api/sites/${toDelete.id}`)).statusCode).toBe(200);
      expect((await api(b.app, s).get("/api/sites")).json().sites).toHaveLength(9);
      // still over the limit of 3, so still refused
      expect((await newSite(s)).statusCode).toBe(400);
    });

    it("can create again once it is back on a plan that allows it", async () => {
      await setSubscription(s.user.id, "pro", "active");
      expect((await newSite(s, "Allowed again")).statusCode).toBe(200);
    });
  });

  describe("media limits", () => {
    it("refuses an upload past the free 50 MB while editing and deleting existing media still work", async () => {
      const s = await signup(b.app);
      const site = await createSite(b.app, s);
      const nearlyFull = await seedAsset(s.user.id, site.id, PLANS.free.maxMediaBytesPerSite - TINY_PNG.length);
      const fits = await upload(s, site.id); // exactly at the limit is allowed
      expect(fits.statusCode).toBe(200);
      const refused = await upload(s, site.id);
      expect(refused.statusCode).toBe(400);
      expect(refused.json().error.message).toBe("This website has reached its storage limit (50 MB)");
      // existing media: list, edit its description, read it
      expect((await api(b.app, s).get(`/api/sites/${site.id}/assets`)).json().assets).toHaveLength(2);
      const edited = await api(b.app, s).patch(`/api/sites/${site.id}/assets/${nearlyFull}`, { alt: "Edited while full", folder: "kept" });
      expect(edited.statusCode).toBe(200);
      expect(edited.json().asset).toMatchObject({ alt: "Edited while full", folder: "kept" });
      expect((await api(b.app, s).get(`/api/sites/${site.id}`)).statusCode).toBe(200);
      // deleting frees room
      expect((await api(b.app, s).del(`/api/sites/${site.id}/assets/${nearlyFull}`)).statusCode).toBe(200);
      expect((await upload(s, site.id)).statusCode).toBe(200);
    });

    it("lets a grandfathered account and a Plus account store more than the free 50 MB", async () => {
      const legacy = await signup(b.app);
      await setCreatedAt(legacy.user.id, LONG_AGO);
      const legacySite = await createSite(b.app, legacy);
      await seedAsset(legacy.user.id, legacySite.id, 150 * MB);
      expect((await upload(legacy, legacySite.id)).statusCode).toBe(200);
      await seedAsset(legacy.user.id, legacySite.id, 50 * MB - TINY_PNG.length);
      const full = await upload(legacy, legacySite.id);
      expect(full.statusCode).toBe(400);
      expect(full.json().error.message).toBe("This website has reached its storage limit (200 MB)");

      const plus = await signup(b.app);
      await setSubscription(plus.user.id, "plus", "active");
      const plusSite = await createSite(b.app, plus);
      await seedAsset(plus.user.id, plusSite.id, 120 * MB);
      expect((await upload(plus, plusSite.id)).statusCode).toBe(200);
    });

    it("keeps the file count limit at 500 for the free plan too, with the number in the message", async () => {
      const s = await signup(b.app);
      const site = await createSite(b.app, s);
      await b.db.insert(assets).values(Array.from({ length: PLANS.free.maxMediaFilesPerSite }, () => {
        const id = newId("ast");
        return { id, ownerId: s.user.id, siteId: site.id, filename: "s.png", mimeType: "image/png", byteSize: 1, storage: "postgres", storageKey: `${site.id}/${id}/s.png`, sha256: "0".repeat(64) };
      }));
      const res = await upload(s, site.id);
      expect(res.statusCode).toBe(400);
      expect(res.json().error.message).toBe("This website has reached its media limit (500 files)");
    });
  });

  describe("the account plan endpoint", () => {
    it("requires sign-in", async () => {
      const res = await api(b.app, null).get("/api/account/plan");
      expect(res.statusCode).toBe(401);
    });

    it("returns exactly the plan, its limits and the usage, and does not count deleted items", async () => {
      const s = await signup(b.app);
      const a = await createSite(b.app, s, "blank", "One");
      await createSite(b.app, s, "blank", "Two");
      await api(b.app, s).del(`/api/sites/${a.id}`);
      await newProject(s, "Design");
      const res = await api(b.app, s).get("/api/account/plan");
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ plan: "free", limits: PLANS.free, usage: { sites: 1, projects: 1 } });
      expect(Object.keys(res.json()).sort()).toEqual(["limits", "plan", "usage"]);
      expect(res.headers["cache-control"]).toBe("no-store");
    });

    it("treats an account made through the real sign-up route as free, because it is created after the cutoff", async () => {
      const s = await realSignup(b.app);
      expect((await api(b.app, s).get("/api/account/plan")).json()).toEqual({ plan: "free", limits: PLANS.free, usage: { sites: 0, projects: 0 } });
    });

    it("reports legacy for an account created before the cutoff and the paid plan for an active subscription", async () => {
      const old = await signup(b.app);
      await setCreatedAt(old.user.id, LONG_AGO);
      expect((await api(b.app, old).get("/api/account/plan")).json()).toEqual({ plan: "legacy", limits: PLANS.legacy, usage: { sites: 0, projects: 0 } });
      for (const plan of ["plus", "pro"] as PaidPlanId[]) {
        const paid = await signup(b.app);
        await setSubscription(paid.user.id, plan, "active");
        const res = (await api(b.app, paid).get("/api/account/plan")).json();
        expect(res.plan).toBe(plan);
        expect(res.limits).toEqual(PLANS[plan]);
      }
    });

    it("keeps a past due plan for seven days and then falls back by account age", async () => {
      const day = 24 * 60 * 60 * 1000;
      const inside = await signup(b.app);
      await setSubscription(inside.user.id, "pro", "past_due", new Date(Date.now() - 3 * day));
      expect((await api(b.app, inside).get("/api/account/plan")).json().plan).toBe("pro");
      const outside = await signup(b.app);
      await setSubscription(outside.user.id, "pro", "past_due", new Date(Date.now() - PAST_DUE_GRACE_MS - day));
      expect((await api(b.app, outside).get("/api/account/plan")).json().plan).toBe("free");
      const oldOutside = await signup(b.app);
      await setCreatedAt(oldOutside.user.id, LONG_AGO);
      await setSubscription(oldOutside.user.id, "pro", "past_due", new Date(Date.now() - PAST_DUE_GRACE_MS - day));
      expect((await api(b.app, oldOutside).get("/api/account/plan")).json().plan).toBe("legacy");
    });

    it("ignores a row with a plan or status it does not know and treats the account by its age", async () => {
      const s = await signup(b.app);
      await setSubscription(s.user.id, "gold", "active");
      expect((await api(b.app, s).get("/api/account/plan")).json().plan).toBe("free");
      const t = await signup(b.app);
      await setSubscription(t.user.id, "pro", "trialing");
      expect((await api(b.app, t).get("/api/account/plan")).json().plan).toBe("free");
    });
  });
});

describe("cutoff edge cases with enforcement on (Review Focus 5)", () => {
  it("treats an account created before a cutoff that is still in the future as legacy, end to end", async () => {
    b = await testApp({ BINHI_PLANS_ENFORCED: "true", BINHI_PLANS_CUTOFF: "2999-01-01T00:00:00Z" });
    try {
      const s = await signup(b.app); // created now, which is before the cutoff
      expect((await api(b.app, s).get("/api/account/plan")).json().plan).toBe("legacy");
      await seedSites(s.user.id, PLANS.free.maxSites);
      expect((await newSite(s, "Fourth")).statusCode).toBe(200); // a free account would be refused here
    } finally {
      await b.close();
    }
  });

  it("makes an account created exactly at the cutoff free, and one a millisecond earlier legacy", async () => {
    const cutoff = new Date("2030-05-05T10:00:00.000Z");
    b = await testApp({ BINHI_PLANS_ENFORCED: "true", BINHI_PLANS_CUTOFF: cutoff.toISOString() });
    try {
      const atCutoff = await signup(b.app);
      const before = await signup(b.app);
      await setCreatedAt(atCutoff.user.id, cutoff);
      await setCreatedAt(before.user.id, new Date(cutoff.getTime() - 1));
      expect((await api(b.app, atCutoff).get("/api/account/plan")).json().plan).toBe("free");
      expect((await api(b.app, before).get("/api/account/plan")).json().plan).toBe("legacy");
      await seedSites(atCutoff.user.id, 3);
      expect((await newSite(atCutoff)).statusCode).toBe(400);
    } finally {
      await b.close();
    }
  });
});

describe("with enforcement off (the shipped default)", () => {
  beforeAll(async () => {
    b = await testApp();
  });
  afterAll(async () => b.close());

  it("gives every account the legacy limits, whatever its age or subscription row", async () => {
    const s = await signup(b.app); // created now: would be free if enforced
    await setSubscription(s.user.id, "plus", "canceled");
    const res = await api(b.app, s).get("/api/account/plan");
    expect(res.json()).toEqual({ plan: "legacy", limits: PLANS.legacy, usage: { sites: 0, projects: 0 } });
    const paid = await signup(b.app);
    await setSubscription(paid.user.id, "pro", "active");
    expect((await api(b.app, paid).get("/api/account/plan")).json().plan).toBe("legacy"); // a plan row changes nothing until enforcement is on
    for (let i = 1; i <= 4; i++) expect((await newSite(s, `Site ${i}`)).statusCode).toBe(200);
  });

  it("keeps today's numbers and wording: 50 websites, 500 projects, 200 MB and 500 files per website", async () => {
    const s = await signup(b.app);
    await seedSites(s.user.id, 50);
    expect((await newSite(s)).json().error.message).toBe("You can have up to 50 websites");
    await seedProjects(s.user.id, 500);
    expect((await newProject(s)).json().error.message).toBe("You can have up to 500 projects");
    const t = await signup(b.app);
    const site = await createSite(b.app, t);
    await seedAsset(t.user.id, site.id, 200 * MB);
    expect((await upload(t, site.id)).json().error.message).toBe("This website has reached its storage limit (200 MB)");
  });

  it("does not need the subscriptions table to answer when enforcement is off", async () => {
    // The entitlement service must not read the database at all in this mode, so a database without
    // the table (an older schema, or the desktop's) behaves exactly as before.
    const noDb = new EntitlementService({ select: () => { throw new Error("database must not be read"); } } as never, { plansEnforced: false } as never);
    expect(await noDb.limitsFor("anyone")).toEqual({ plan: "legacy", limits: PLANS.legacy });
    const unset = new EntitlementService({ select: () => { throw new Error("database must not be read"); } } as never, {} as never);
    expect((await unset.limitsFor("anyone")).plan).toBe("legacy");
  });
});
