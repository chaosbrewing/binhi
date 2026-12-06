import { and, count, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { aiUsage } from "../db/schema.js";
import { newId } from "../../core/ids.js";

/** Which shared daily cap a draft counts against: Free and grandfathered accounts, or Plus and Pro. */
export type AiGroup = "free" | "paid";

/**
 * The longest a reservation waits for the two advisory locks before it gives up and the person is told AI drafting
 * is busy (429 AI_BUSY), instead of the request hanging or ending in a 500. Each reservation holds the locks only
 * for a few short queries, so a wait this long means the database is in trouble.
 */
export const RESERVE_LOCK_TIMEOUT_MS = 5_000;

/** PostgreSQL's code for a lock wait that ran past lock_timeout. */
const LOCK_NOT_AVAILABLE = "55P03";
const isLockTimeout = (e: unknown): boolean => {
  const err = e as { code?: unknown; cause?: { code?: unknown } } | null;
  return err?.code === LOCK_NOT_AVAILABLE || err?.cause?.code === LOCK_NOT_AVAILABLE;
};

/** The UTC calendar day of an instant, as YYYY-MM-DD. Days are always UTC. */
export const utcDay = (now: Date) => now.toISOString().slice(0, 10);

/**
 * The AI draft allowance (Task 5). Holds counts and ids only: the sentence, the
 * answers and the drafted document are never passed in, so they cannot be stored.
 *
 * `reserve` is the only place a draft is admitted. It runs in one transaction
 * that first takes a transaction-scoped advisory lock on the group-and-day key,
 * then one on the user-and-day key (always in that order, so two reservations
 * cannot deadlock), counts the day's rows, and inserts only if both counts are
 * under their limits. Every server process uses the same database locks, so two
 * processes cannot both pass at the limit. A row counts from the moment it is
 * inserted, whatever happens to the draft afterwards, unless `release` removes it
 * because OpenAI was never called.
 *
 * The transaction is pinned to READ COMMITTED: each count then sees every row committed before the lock was granted.
 * (Under REPEATABLE READ the counts would read a snapshot taken before the wait and admit too many.) The lock wait is
 * bounded by lock_timeout (RESERVE_LOCK_TIMEOUT_MS, set for this transaction only); past it the answer is "busy".
 */
export class AiUsageService {
  constructor(
    private readonly db: Db,
    private readonly lockTimeoutMs: number = RESERVE_LOCK_TIMEOUT_MS,
  ) {}

  async reserve(i: { userId: string; group: AiGroup; accountLimit: number; groupCap: number; now: Date }): Promise<{ ok: true; usageId: string } | { ok: false; reason: "account" | "cap" | "busy" }> {
    const day = utcDay(i.now);
    const timeout = `${Math.max(1, Math.floor(this.lockTimeoutMs))}ms`;
    try {
      return await this.db.transaction(async (tx) => {
        await tx.execute(sql`select set_config('lock_timeout', ${timeout}, true)`);
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext('binhi_ai_group'), hashtext(${`${i.group}:${day}`}))`);
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext('binhi_ai_user'), hashtext(${`${i.userId}:${day}`}))`);
        const [mine] = await tx.select({ n: count() }).from(aiUsage).where(and(eq(aiUsage.userId, i.userId), eq(aiUsage.day, day)));
        if ((mine?.n ?? 0) >= i.accountLimit) return { ok: false as const, reason: "account" as const };
        const [group] = await tx.select({ n: count() }).from(aiUsage).where(and(eq(aiUsage.aiGroup, i.group), eq(aiUsage.day, day)));
        if ((group?.n ?? 0) >= i.groupCap) return { ok: false as const, reason: "cap" as const };
        const usageId = newId("aiu", 16);
        await tx.insert(aiUsage).values({ id: usageId, userId: i.userId, aiGroup: i.group, day, createdAt: i.now, outcome: "reserved" });
        return { ok: true as const, usageId };
      }, { isolationLevel: "read committed" });
    } catch (e) {
      if (isLockTimeout(e)) return { ok: false, reason: "busy" };
      throw e;
    }
  }

  /** Records how a reserved draft ended. The row keeps counting against the day. */
  async finish(usageId: string, o: { outcome: "ok" | "failed" | "cancelled"; inputTokens: number; outputTokens: number; projectId?: string }): Promise<void> {
    await this.db
      .update(aiUsage)
      .set({ outcome: o.outcome, inputTokens: Math.max(0, Math.floor(o.inputTokens)), outputTokens: Math.max(0, Math.floor(o.outputTokens)), projectId: o.projectId ?? null })
      .where(eq(aiUsage.id, usageId));
  }

  /** Gives the slot back. Only for a draft that never reached OpenAI; a finished row is never removed. */
  async release(usageId: string): Promise<void> {
    await this.db.delete(aiUsage).where(and(eq(aiUsage.id, usageId), eq(aiUsage.outcome, "reserved")));
  }

  /** Drafts this account has used on the UTC day of `now`, in any outcome. */
  async usedToday(userId: string, now: Date): Promise<number> {
    const [row] = await this.db.select({ n: count() }).from(aiUsage).where(and(eq(aiUsage.userId, userId), eq(aiUsage.day, utcDay(now))));
    return row?.n ?? 0;
  }
}
