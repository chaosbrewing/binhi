/**
 * AI drafting on the server (Task 5): the daily allowance, the route, odd sentences.
 * Disposable test database only. OpenAI is a loopback fake that records what it
 * receives; the key is a marker that must never come back out.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { BinhiApp } from "../../src/server/app.js";
import { createDb } from "../../src/server/db/client.js";
import { aiUsage, users } from "../../src/server/db/schema.js";
import { newId } from "../../src/core/ids.js";
import { AiUsageService, utcDay, type AiGroup } from "../../src/server/ai/usage.js";
import { TEST_DATABASE_URL, testApp } from "../helpers.js";

let b: BinhiApp;
const NOW = new Date("2026-12-07T10:00:00Z");

async function makeUser(): Promise<string> {
  const id = newId("usr");
  await b.db.insert(users).values({ id, email: `${id}@example.com`, passwordHash: "not-a-real-hash", displayName: "Tester" });
  return id;
}

/**
 * `n` database clients, each with exactly one connection of its own, already connected, so the calls
 * below really run at the same time in separate sessions, as two server processes would.
 */
async function separateConnections(n: number) {
  const clients = Array.from({ length: n }, () => {
    const c = createDb(TEST_DATABASE_URL);
    return { ...c, usage: new AiUsageService(c.db) };
  });
  await Promise.all(clients.map((c) => c.sql`select 1`));
  return { clients, close: () => Promise.all(clients.map((c) => c.sql.end())) };
}

/** Starts every call in the same tick, after all of them are ready. */
async function together<T>(calls: (() => Promise<T>)[]): Promise<T[]> {
  let go!: () => void;
  const gate = new Promise<void>((r) => (go = r));
  const running = calls.map(async (call) => {
    await gate;
    return call();
  });
  go();
  return Promise.all(running);
}

describe("daily allowance reservations (review focus 1)", () => {
  beforeAll(async () => {
    b = await testApp();
  });
  afterAll(async () => {
    await b.close();
  });
  beforeEach(async () => {
    await b.sql`truncate binhi_ai_usage`;
  });

  it("admits exactly the account limit when 20 sessions reserve for one user at once", async () => {
    const userId = await makeUser();
    const { clients, close } = await separateConnections(20);
    try {
      const results = await together(clients.map((c) => () => c.usage.reserve({ userId, group: "free", accountLimit: 5, groupCap: 1000, now: NOW })));
      expect(results.filter((r) => r.ok)).toHaveLength(5);
      expect(results.filter((r) => !r.ok && r.reason === "account")).toHaveLength(15);
    } finally {
      await close();
    }
    const rows = await b.db.select().from(aiUsage);
    expect(rows).toHaveLength(5);
    expect(new Set(rows.map((r) => r.id)).size).toBe(5);
  });

  it("admits exactly the group cap in total when 10 accounts of one group reserve at once", async () => {
    const ids = await Promise.all(Array.from({ length: 10 }, makeUser));
    const { clients, close } = await separateConnections(10);
    try {
      const results = await together(clients.map((c, i) => () => c.usage.reserve({ userId: ids[i]!, group: "free", accountLimit: 5, groupCap: 3, now: NOW })));
      expect(results.filter((r) => r.ok)).toHaveLength(3);
      expect(results.filter((r) => !r.ok && r.reason === "cap")).toHaveLength(7);
    } finally {
      await close();
    }
    expect(await b.db.select().from(aiUsage)).toHaveLength(3);
  });

  it("holds both limits together under load: 3 accounts, 8 sessions each, limit 2 each, cap 5", async () => {
    const ids = await Promise.all(Array.from({ length: 3 }, makeUser));
    const { clients, close } = await separateConnections(24);
    try {
      const results = await together(clients.map((c, i) => () => c.usage.reserve({ userId: ids[i % 3]!, group: "free", accountLimit: 2, groupCap: 5, now: NOW })));
      expect(results.filter((r) => r.ok)).toHaveLength(5);
    } finally {
      await close();
    }
    const rows = await b.db.select().from(aiUsage);
    for (const id of ids) expect(rows.filter((r) => r.userId === id).length).toBeLessThanOrEqual(2);
  });

  it("holds one account's limit even when its reservations arrive under both groups at once (plan changed mid-day)", async () => {
    const userId = await makeUser();
    const { clients, close } = await separateConnections(20);
    try {
      const results = await together(clients.map((c, i) => () => c.usage.reserve({ userId, group: i % 2 ? "paid" : "free", accountLimit: 5, groupCap: 1000, now: NOW })));
      expect(results.filter((r) => r.ok)).toHaveLength(5);
    } finally {
      await close();
    }
    expect(await b.db.select().from(aiUsage)).toHaveLength(5);
  });

  it("does not let a full free group block a paid account", async () => {
    const usage = new AiUsageService(b.db);
    const free = await makeUser();
    const paid = await makeUser();
    expect((await usage.reserve({ userId: free, group: "free", accountLimit: 5, groupCap: 1, now: NOW })).ok).toBe(true);
    expect(await usage.reserve({ userId: free, group: "free", accountLimit: 5, groupCap: 1, now: NOW })).toEqual({ ok: false, reason: "cap" });
    expect((await usage.reserve({ userId: paid, group: "paid", accountLimit: 30, groupCap: 1, now: NOW })).ok).toBe(true);
  });

  it("checks the account's own allowance before the group cap", async () => {
    const usage = new AiUsageService(b.db);
    const userId = await makeUser();
    await usage.reserve({ userId, group: "free", accountLimit: 1, groupCap: 1, now: NOW });
    expect(await usage.reserve({ userId, group: "free", accountLimit: 1, groupCap: 1, now: NOW })).toEqual({ ok: false, reason: "account" });
  });

  it("frees one slot on release, and release never removes a finished draft", async () => {
    const usage = new AiUsageService(b.db);
    const userId = await makeUser();
    const r1 = await usage.reserve({ userId, group: "free", accountLimit: 2, groupCap: 10, now: NOW });
    const r2 = await usage.reserve({ userId, group: "free", accountLimit: 2, groupCap: 10, now: NOW });
    expect(await usage.reserve({ userId, group: "free", accountLimit: 2, groupCap: 10, now: NOW })).toEqual({ ok: false, reason: "account" });
    if (!r1.ok || !r2.ok) throw new Error("expected two reservations");
    await usage.release(r1.usageId);
    expect(await usage.usedToday(userId, NOW)).toBe(1);
    expect((await usage.reserve({ userId, group: "free", accountLimit: 2, groupCap: 10, now: NOW })).ok).toBe(true);
    await usage.finish(r2.usageId, { outcome: "failed", inputTokens: 10, outputTokens: 0 });
    await usage.release(r2.usageId);
    expect(await usage.usedToday(userId, NOW)).toBe(2);
  });

  it("counts by UTC day: yesterday's drafts do not count today", async () => {
    const usage = new AiUsageService(b.db);
    const userId = await makeUser();
    const lateYesterday = new Date("2026-12-06T23:59:59.999Z");
    const earlyToday = new Date("2026-12-07T00:00:00.000Z");
    expect(utcDay(lateYesterday)).toBe("2026-12-06");
    await usage.reserve({ userId, group: "free", accountLimit: 1, groupCap: 10, now: lateYesterday });
    expect(await usage.reserve({ userId, group: "free", accountLimit: 1, groupCap: 10, now: lateYesterday })).toEqual({ ok: false, reason: "account" });
    expect((await usage.reserve({ userId, group: "free", accountLimit: 1, groupCap: 10, now: earlyToday })).ok).toBe(true);
    expect(await usage.usedToday(userId, earlyToday)).toBe(1);
  });

  it("stores outcome, tokens and project id, and the table has no column that could hold a sentence or answer", async () => {
    const usage = new AiUsageService(b.db);
    const userId = await makeUser();
    const r = await usage.reserve({ userId, group: "paid" as AiGroup, accountLimit: 1, groupCap: 1, now: NOW });
    if (!r.ok) throw new Error("expected a reservation");
    await usage.finish(r.usageId, { outcome: "ok", inputTokens: 2770, outputTokens: 190, projectId: "prj_x" });
    const [row] = await b.db.select().from(aiUsage);
    expect(row).toMatchObject({ userId, aiGroup: "paid", day: "2026-12-07", outcome: "ok", inputTokens: 2770, outputTokens: 190, projectId: "prj_x" });
    const columns = await b.sql<{ column_name: string }[]>`select column_name from information_schema.columns where table_name = 'binhi_ai_usage' order by column_name`;
    expect(columns.map((c) => c.column_name)).toEqual(["ai_group", "created_at", "day", "id", "input_tokens", "outcome", "output_tokens", "project_id", "user_id"]);
  });
});
