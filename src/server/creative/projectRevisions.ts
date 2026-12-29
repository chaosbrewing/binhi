import { and, desc, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { projectRevisions, type ProjectRevisionKind } from "../db/schema.js";
import { newId } from "../../core/ids.js";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** Versions kept per project; the oldest go first. */
export const MAX_PROJECT_REVISIONS = 50;

/**
 * The editors save within a second of every change, so one row per save would fill the history with a minute of
 * work. Saves share a row until it is this old, counted from the row's first save, so long sessions still leave a trail.
 */
export const SAVE_WINDOW_MS = 5 * 60 * 1000;

export interface ProjectRevisionSummary {
  revision: number;
  kind: ProjectRevisionKind;
  restoredFrom: number | null;
  createdAt: string;
}

export interface ProjectRevisionDetail extends ProjectRevisionSummary {
  document: unknown;
  schemaVersion: number;
}

interface Snapshot {
  revision: number;
  document: unknown;
  schemaVersion: number;
  at: Date;
}

/**
 * Record the document a project has just been given, inside the transaction that wrote it. The caller holds the
 * project row lock, so writes for one project never interleave. `previous` is the state being replaced: a project
 * saved before history existed (or by an older build) has no row for it, and it is kept as the baseline.
 */
export async function recordRevision(tx: Tx, input: Snapshot & { projectId: string; kind: ProjectRevisionKind; restoredFrom?: number; previous?: Snapshot }): Promise<void> {
  const { projectId, previous } = input;
  const [latest] = await tx
    .select({ id: projectRevisions.id, revision: projectRevisions.revision, kind: projectRevisions.kind, document: projectRevisions.document, createdAt: projectRevisions.createdAt })
    .from(projectRevisions)
    .where(eq(projectRevisions.projectId, projectId))
    .orderBy(desc(projectRevisions.revision))
    .limit(1);

  // A rename moves the revision without changing the document, so compare content, not numbers.
  const historyIsCurrent = !previous || (!!latest && JSON.stringify(latest.document) === JSON.stringify(previous.document));
  const values = { revision: input.revision, document: input.document, schemaVersion: input.schemaVersion };

  if (historyIsCurrent && latest?.kind === "save" && input.kind === "save" && input.at.getTime() - latest.createdAt.getTime() < SAVE_WINDOW_MS) {
    await tx.update(projectRevisions).set(values).where(eq(projectRevisions.id, latest.id));
    return;
  }
  if (previous && !historyIsCurrent) {
    await tx.insert(projectRevisions).values({ id: newId("prv"), projectId, revision: previous.revision, document: previous.document, schemaVersion: previous.schemaVersion, kind: "baseline", createdAt: previous.at });
  }
  await tx.insert(projectRevisions).values({ id: newId("prv"), projectId, ...values, kind: input.kind, restoredFrom: input.restoredFrom ?? null, createdAt: input.at });

  const surplus = await tx.select({ id: projectRevisions.id }).from(projectRevisions).where(eq(projectRevisions.projectId, projectId)).orderBy(desc(projectRevisions.revision)).offset(MAX_PROJECT_REVISIONS);
  if (surplus.length) await tx.delete(projectRevisions).where(inArray(projectRevisions.id, surplus.map((r) => r.id)));
}

export async function listRevisions(db: Db, projectId: string): Promise<ProjectRevisionSummary[]> {
  const rows = await db
    .select({ revision: projectRevisions.revision, kind: projectRevisions.kind, restoredFrom: projectRevisions.restoredFrom, createdAt: projectRevisions.createdAt })
    .from(projectRevisions)
    .where(eq(projectRevisions.projectId, projectId))
    .orderBy(desc(projectRevisions.revision));
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
}

export async function getRevision(db: Db, projectId: string, revision: number): Promise<ProjectRevisionDetail | null> {
  const [row] = await db.select().from(projectRevisions).where(and(eq(projectRevisions.projectId, projectId), eq(projectRevisions.revision, revision))).limit(1);
  if (!row) return null;
  return { revision: row.revision, kind: row.kind, restoredFrom: row.restoredFrom, createdAt: row.createdAt.toISOString(), document: row.document, schemaVersion: row.schemaVersion };
}
