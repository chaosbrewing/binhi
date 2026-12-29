import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { BinhiApp } from "../../src/server/app.js";
import { api, createSite, signup, testApp, TINY_PNG, type Session } from "../helpers.js";
import { createDesignDocument, makeLayer, type DesignDocument } from "../../src/core/creative/index.js";
import { MAX_PROJECT_REVISIONS } from "../../src/server/creative/projectRevisions.js";

let b: BinhiApp;
let s: Session;
beforeAll(async () => {
  b = await testApp();
  s = await signup(b.app);
});
afterAll(async () => b.close());

type Rev = { revision: number; kind: string; restoredFrom: number | null; document?: DesignDocument };
const withText = (text: string): DesignDocument => {
  const doc = createDesignDocument(800, 600);
  return { ...doc, layers: [{ ...makeLayer("text", doc, { text }), id: "lyr_fixed00001" }] };
};
const create = async (document: DesignDocument) => (await api(b.app, s).post("/api/projects", { kind: "design", name: "History", document })).json().project as { id: string };
const save = (id: string, document: DesignDocument, baseRevision: number) => api(b.app, s).patch(`/api/projects/${id}`, { document, baseRevision });
const list = async (id: string) => (await api(b.app, s).get(`/api/projects/${id}/revisions`)).json().revisions as Rev[];
const docAt = async (id: string, revision: number) => (await api(b.app, s).get(`/api/projects/${id}/revisions/${revision}`)).json().revision.document as DesignDocument;
/** Make every saved version older than the shared-save window. */
const age = (id: string) => b.sql`update binhi_project_revisions set created_at = created_at - interval '10 minutes' where project_id = ${id}`;

describe("version history for designs and photos", () => {
  it("keeps the created version and shares one row between rapid saves", async () => {
    const { id } = await create(withText("one"));
    expect((await save(id, withText("two"), 0)).statusCode).toBe(200);
    expect((await save(id, withText("three"), 1)).statusCode).toBe(200);
    expect((await list(id)).map((r) => [r.revision, r.kind])).toEqual([[2, "save"], [0, "create"]]);
    expect(await docAt(id, 2)).toEqual(withText("three"));
    await age(id);
    expect((await save(id, withText("four"), 2)).statusCode).toBe(200);
    expect((await list(id)).map((r) => r.revision)).toEqual([3, 2, 0]);
    expect(await docAt(id, 2)).toEqual(withText("three"));
  });

  it("restores an earlier version as a new revision and keeps the replaced one", async () => {
    const { id } = await create(withText("before"));
    await save(id, withText("after"), 0);
    const res = await api(b.app, s).post(`/api/projects/${id}/revisions/0/restore`, { baseRevision: 1 });
    expect(res.statusCode).toBe(200);
    expect(res.json().project).toMatchObject({ revision: 2, document: withText("before") });
    expect(await list(id)).toMatchObject([{ revision: 2, kind: "restore", restoredFrom: 0 }, { revision: 1, kind: "save" }, { revision: 0, kind: "create" }]);
    // A save right after a restore must not overwrite the restore's own row.
    await save(id, withText("later"), 2);
    expect((await list(id)).map((r) => r.revision)).toEqual([3, 2, 1, 0]);
  });

  it("refuses a restore from a stale copy and writes nothing", async () => {
    const { id } = await create(withText("a"));
    await save(id, withText("b"), 0);
    const res = await api(b.app, s).post(`/api/projects/${id}/revisions/0/restore`, { baseRevision: 0 });
    expect(res.statusCode).toBe(409);
    expect((await api(b.app, s).get(`/api/projects/${id}`)).json().project).toMatchObject({ revision: 1, document: withText("b") });
    expect(await list(id)).toHaveLength(2);
  });

  it("refuses a version whose image has been deleted, before anything is written", async () => {
    const asset = (await api(b.app, s).post("/api/library", TINY_PNG, { headers: { "content-type": "image/png", "x-binhi-filename": "logo.png" } })).json().asset;
    const doc = createDesignDocument(800, 600);
    const { id } = await create({ ...doc, layers: [makeLayer("image", doc, { assetId: asset.id })] });
    await save(id, withText("no image"), 0);
    expect((await api(b.app, s).del(`/api/library/${asset.id}`)).statusCode).toBe(200);
    expect((await api(b.app, s).post(`/api/projects/${id}/revisions/0/restore`, { baseRevision: 1 })).statusCode).toBe(400);
    expect((await api(b.app, s).get(`/api/projects/${id}`)).json().project).toMatchObject({ revision: 1, document: withText("no image") });
  });

  it("keeps the state from before history existed, even after a rename", async () => {
    const { id } = await create(withText("old work"));
    await b.sql`delete from binhi_project_revisions where project_id = ${id}`;
    expect((await api(b.app, s).patch(`/api/projects/${id}`, { name: "Renamed", baseRevision: 0 })).statusCode).toBe(200);
    expect(await list(id)).toEqual([]);
    await save(id, withText("new work"), 1);
    expect((await list(id)).map((r) => [r.revision, r.kind])).toEqual([[2, "save"], [1, "baseline"]]);
    expect(await docAt(id, 1)).toEqual(withText("old work"));
  });

  it("shares a row across a rename, because the document did not change", async () => {
    const { id } = await create(withText("x"));
    await save(id, withText("y"), 0);
    await api(b.app, s).patch(`/api/projects/${id}`, { name: "Renamed", baseRevision: 1 });
    await save(id, withText("z"), 2);
    expect((await list(id)).map((r) => [r.revision, r.kind])).toEqual([[3, "save"], [0, "create"]]);
  });

  it("lets only one of two simultaneous saves through", async () => {
    const { id } = await create(withText("start"));
    const codes = (await Promise.all([save(id, withText("left"), 0), save(id, withText("right"), 0)])).map((r) => r.statusCode).sort();
    expect(codes).toEqual([200, 409]);
    const project = (await api(b.app, s).get(`/api/projects/${id}`)).json().project;
    expect(await docAt(id, 1)).toEqual(project.document);
  });

  it("removes the oldest versions past the limit", async () => {
    const { id } = await create(withText("0"));
    for (let i = 0; i < MAX_PROJECT_REVISIONS + 2; i++) {
      await age(id);
      expect((await save(id, withText(String(i + 1)), i)).statusCode).toBe(200);
    }
    const kept = await list(id);
    expect(kept).toHaveLength(MAX_PROJECT_REVISIONS);
    expect(kept[0]!.revision).toBe(MAX_PROJECT_REVISIONS + 2);
  });

  it("hides versions from everyone but the owner, and when the project is deleted", async () => {
    const { id } = await create(withText("mine"));
    const other = await signup(b.app);
    for (const session of [other, null]) {
      const code = session ? 404 : 401;
      expect((await api(b.app, session).get(`/api/projects/${id}/revisions`)).statusCode).toBe(code);
      expect((await api(b.app, session).get(`/api/projects/${id}/revisions/0`)).statusCode).toBe(code);
      expect((await api(b.app, session).post(`/api/projects/${id}/revisions/0/restore`, { baseRevision: 0 })).statusCode).toBe(code);
    }
    expect((await api(b.app, s).get(`/api/projects/${id}/revisions/99`)).statusCode).toBe(404);
    await api(b.app, s).del(`/api/projects/${id}`);
    expect((await api(b.app, s).get(`/api/projects/${id}/revisions`)).statusCode).toBe(404);
  });

  it("goes with the project row, as the account purge relies on", async () => {
    const { id } = await create(withText("gone"));
    await b.sql`delete from binhi_projects where id = ${id}`;
    const [left] = await b.sql<{ n: number }[]>`select count(*)::int as n from binhi_project_revisions where project_id = ${id}`;
    expect(left!.n).toBe(0);
  });
});

describe("saves that commit together", () => {
  it("lets only one of two saves made from the same version through", async () => {
    const { id } = await create(withText("start"));
    const results = await Promise.all([save(id, withText("left"), 0), save(id, withText("right"), 0)]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const winner = results[0]!.statusCode === 200 ? "left" : "right";
    expect((await api(b.app, s).get(`/api/projects/${id}`)).json().project).toMatchObject({ revision: 1, document: withText(winner) });
    expect(await docAt(id, 1)).toEqual(withText(winner));
  });

  it("saves a website and a design together, or neither", async () => {
    const { id } = await create(withText("old"));
    const site = await createSite(b.app, s);
    const { sites, projects } = b.services;
    const both = (batchId: string, baseRevision: number) =>
      b.db.transaction(async (tx) => {
        await sites.applyBatchIn(tx, s.user.id, site.id, { baseRevision: site.revision, batchId, ops: [{ type: "renameSite", name: "Harvest" }] });
        await projects.writeIn(tx, s.user.id, id, { document: withText("new"), baseRevision });
      });
    const state = async () => ({
      site: (await sites.getOwned(s.user.id, site.id)).revision,
      design: (await projects.get(s.user.id, id)).revision,
      siteHistory: (await sites.listRevisions(s.user.id, site.id)).length,
      designHistory: (await list(id)).length,
    });
    const before = await state();

    await expect(both("together-stale", 7)).rejects.toThrow("out of date");
    expect(await state()).toEqual(before);

    await both("together-ok", 0);
    expect(await state()).toEqual({ site: before.site + 1, design: 1, siteHistory: before.siteHistory + 1, designHistory: 2 });
  });
});
