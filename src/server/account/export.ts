import { eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { users } from "../db/schema.js";
import type { SiteService } from "../sites/service.js";
import type { ProjectService } from "../creative/projects.js";
import type { BrandKitService } from "../creative/brandKits.js";
import type { LibraryService } from "../creative/library.js";
import type { AssetService } from "../assets/service.js";
import type { TemplateLibraryService } from "../templates/library.js";
import { unauthorized } from "../security/errors.js";

export interface AccountExport {
  exportedAt: string;
  account: { id: string; email: string; displayName: string; createdAt: string };
  sites: { id: string; name: string; slug: string; document: unknown; revision: number }[];
  projects: { id: string; kind: string; name: string; document: unknown }[];
  brandKits: { id: string; name: string; document: unknown }[];
  templateFavorites: string[];
  /** Media files are listed, not bundled: name, size and the address the file is served from. */
  mediaIndex: { id: string; filename: string; byteSize: number; url: string }[];
}

export interface ExportDeps {
  db: Db;
  sites: SiteService;
  projects: ProjectService;
  brandKits: BrandKitService;
  library: LibraryService;
  assets: AssetService;
  templateLibrary: TemplateLibraryService;
  publicUrl: string;
}

/**
 * "Export my data" (Task 7): everything the account holds that it can see in BINHI, read through the same owner-scoped
 * list and get methods the app uses, so nothing of another account can appear. Deleted items are left out, as they are
 * everywhere else. It holds no password hash, session, sign-in identity or billing record: only the fields listed above.
 */
export async function buildAccountExport(deps: ExportDeps, userId: string, now = new Date()): Promise<AccountExport> {
  const [row] = await deps.db
    .select({ id: users.id, email: users.email, displayName: users.displayName, createdAt: users.createdAt, deletedAt: users.deletedAt })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!row || row.deletedAt) throw unauthorized();

  const siteList = await deps.sites.list(userId);
  const sites: AccountExport["sites"] = [];
  const mediaIndex: AccountExport["mediaIndex"] = [];
  const absolute = (url: string) => `${deps.publicUrl}${url}`;
  for (const s of siteList) {
    const detail = await deps.sites.get(userId, s.id);
    sites.push({ id: detail.id, name: detail.name, slug: detail.slug, document: detail.document, revision: detail.revision });
    for (const a of await deps.assets.list(s.id)) mediaIndex.push({ id: a.id, filename: a.filename, byteSize: a.byteSize, url: absolute(a.url) });
  }

  const projects: AccountExport["projects"] = [];
  for (const p of await deps.projects.list(userId)) {
    const detail = await deps.projects.get(userId, p.id);
    projects.push({ id: detail.id, kind: detail.kind, name: detail.name, document: detail.document });
  }

  const brandKits = (await deps.brandKits.list(userId)).map((k) => ({ id: k.id, name: k.name, document: k.document }));
  const templateFavorites = await deps.templateLibrary.favorites(userId);
  for (const a of await deps.library.list(userId)) mediaIndex.push({ id: a.id, filename: a.filename, byteSize: a.byteSize, url: absolute(a.url) });

  return {
    exportedAt: now.toISOString(),
    account: { id: row.id, email: row.email, displayName: row.displayName, createdAt: row.createdAt.toISOString() },
    sites,
    projects,
    brandKits,
    templateFavorites,
    mediaIndex,
  };
}
