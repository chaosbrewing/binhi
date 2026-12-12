import type { SiteDocument, Operation, ValidationReport } from "../core/index.js";
import type { TemplateCard } from "../core/templates/library/card.js";
import type { BrandBindings } from "../core/templates/library/catalog/designs/types.js";
import type { BrandKitDocument, DesignDocument, PhotoProjectDocument, ProjectKind } from "../core/creative/index.js";
import type { AuthMethods, OAuthIntent, ProviderStatus, SocialProvider } from "../core/auth.js";
import type { PaidPlanId, PlanId, PlanLimits } from "../core/plans.js";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T>(method: string, url: string, body?: unknown, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      method,
      credentials: "same-origin",
      headers: { "x-binhi-request": "editor", ...(body !== undefined && !(body instanceof Blob || body instanceof ArrayBuffer) ? { "content-type": "application/json" } : {}), ...(init.headers as Record<string, string> | undefined) },
      body: body === undefined ? undefined : body instanceof Blob || body instanceof ArrayBuffer ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "OFFLINE", "You appear to be offline. Changes are kept locally until the connection returns.");
  }
  const text = await res.text();
  const json = text ? safeJson(text) : null;
  if (!res.ok) {
    const err = (json as { error?: { code?: string; message?: string; details?: unknown } } | null)?.error;
    throw new ApiError(res.status, err?.code ?? "ERROR", err?.message ?? `Request failed (${res.status})`, err?.details);
  }
  return json as T;
}

function safeJson(t: string): unknown {
  try {
    return JSON.parse(t);
  } catch {
    return null;
  }
}

export interface User {
  id: string;
  email: string;
  displayName: string;
}
export interface PublicationSummary {
  id: string;
  siteId: string;
  revision: number;
  state: "pending" | "building" | "deploying" | "live" | "failed" | "unpublished" | "superseded";
  url: string | null;
  pageCount: number;
  error: string | null;
  createdAt: string;
  verifiedAt: string | null;
  isLive: boolean;
}
export interface SiteSummary {
  id: string;
  name: string;
  slug: string;
  templateId: string;
  revision: number;
  livePublicationId: string | null;
  createdAt: string;
  updatedAt: string;
  publication: PublicationSummary | null;
  liveUrl: string | null;
}
export interface SiteDetail extends SiteSummary {
  document: SiteDocument;
}
export interface TemplateSummary {
  id: string;
  name: string;
  category: string;
  description: string;
  swatch: [string, string, string];
}
export type { TemplateCard };
export type { BrandBindings } from "../core/templates/library/catalog/designs/types.js";
export interface TemplateUseResult {
  kind: "website" | "design";
  id: string;
  path: string;
  brand?: { kitName: string; changes: number; adjustments: string[]; logoPlaced: boolean };
}
export interface TemplateFormat { id: string; label: string; count: number; available: boolean; note: string | null }
export interface TemplateCategoryInfo { id: string; number: number; name: string; formats: string[]; count: number; subcategories: { name: string }[] }
export interface TemplateTaxonomy {
  formats: TemplateFormat[];
  categories: TemplateCategoryInfo[];
  styles: { id: string; label: string; count: number }[];
  orientations: string[];
  colors: { id: string; label: string; count: number }[];
  editors: { id: string; label: string; count: number }[];
  collections: { id: string; title: string; description: string; templateIds: string[] }[];
  total: number;
}
export interface TemplateFacets { formats: Record<string, number>; categories: Record<string, number>; styles: Record<string, number> }
export interface TemplateList { items: TemplateCard[]; total: number; page: number; pageSize: number; facets: TemplateFacets }
export interface TemplateDetail extends TemplateCard {
  keywords: string[];
  license: { id: string; attribution: string | null; notes: string };
  requiredFeatures: string[];
  dependencies: { fonts: string[]; icons: string[]; elements: string[]; bundledAssets: string[]; brandTokens: string[]; components: string[] };
  brandTokens: string[];
  availabilityNotes: string;
  hasDocument: boolean;
}
export interface TemplateQueryParams { q?: string; format?: string; category?: string; style?: string; orientation?: string; color?: string; editor?: string; sort?: string; page?: number; pageSize?: number }
export interface RevisionSummary {
  id: string;
  revision: number;
  kind: string;
  label: string | null;
  summary: string[];
  createdAt: string;
}
export interface AssetRecord {
  id: string;
  filename: string;
  mimeType: string;
  byteSize: number;
  width: number | null;
  height: number | null;
  alt: string;
  folder: string;
  url: string;
  createdAt: string;
}
export interface Submission {
  id: string;
  formNodeId: string;
  pagePath: string;
  fields: Record<string, string>;
  createdAt: string;
}

export interface LibraryAsset {
  id: string;
  filename: string;
  mimeType: string;
  byteSize: number;
  width: number;
  height: number;
  alt: string;
  tags: string;
  origin: string;
  sha256: string;
  url: string;
  createdAt: string;
  usedBy: { id: string; name: string; kind: string }[];
}
export interface LibraryBulkDeleteResult {
  deletedIds: string[];
  skippedUsed: { id: string; filename: string; usedBy: number }[];
  missingIds: string[];
}
export interface ProjectSummary {
  id: string;
  kind: ProjectKind;
  name: string;
  revision: number;
  schemaVersion: number;
  createdAt: string;
  updatedAt: string;
  meta: { width?: number; height?: number; sourceAssetId?: string; layers?: number };
  /** Personal-template details (empty for other kinds). */
  description: string | null;
  category: string | null;
  tags: string[];
  archived: boolean;
}
export interface PersonalTemplatePatch {
  description?: string | null;
  category?: string | null;
  tags?: string[] | null;
  archived?: boolean;
}
export interface ProjectDetail<D = DesignDocument | PhotoProjectDocument> extends ProjectSummary {
  document: D;
}
export interface BrandKit {
  id: string;
  name: string;
  document: BrandKitDocument;
  createdAt: string;
  updatedAt: string;
}

/** What the account may hold and what it holds now. The numbers come from the server. */
export interface PlanSummary {
  plan: PlanId;
  limits: PlanLimits;
  usage: { sites: number; projects: number };
}

/** AI drafting for the signed-in account (Task 5). `enabled` is false while the feature is off. */
export interface AiStatus {
  enabled: boolean;
  plan: PlanId;
  used: number;
  limit: number;
}

/** What the page needs while the legal pages are published (Task 7); null while they are not. */
export interface LegalSettings {
  termsVersion: string;
  reportAddress: string | null;
  complaintsAddress: string | null;
}

/** One legal page as the server sends it (GET /api/legal/:slug), only while the legal pages are published. */
export interface LegalDocumentText {
  slug: string;
  title: string;
  markdown: string;
}

/** "Export my data": the file the browser saves, with the name the server gave it. */
export interface DataExportFile {
  blob: Blob;
  filename: string;
}

export const api = {
  me: () => request<{ user: User | null; signupEnabled: boolean; plansEnforced?: boolean; termsRequired?: boolean; legal?: LegalSettings | null }>("GET", "/api/auth/me"),
  authProviders: () => request<{ providers: ProviderStatus[] }>("GET", "/api/auth/providers"),
  authMethods: () => request<AuthMethods>("GET", "/api/auth/methods"),
  startOAuth: (provider: SocialProvider, intent: OAuthIntent) =>
    request<{ redirectUrl: string }>("POST", `/api/auth/${provider}/start`, { intent }),
  reauthenticate: (password: string) => request<{ ok: true }>("POST", "/api/auth/reauth", { password }),
  unlinkIdentity: (id: string) => request<{ ok: true }>("DELETE", `/api/auth/identities/${encodeURIComponent(id)}`),
  /** `acceptTerms` is the terms version the person agreed to on the sign-up page; sent only when the box was ticked. */
  signup: (email: string, password: string, displayName: string, acceptTerms?: string) =>
    request<{ user: User; termsRequired?: boolean }>("POST", "/api/auth/signup", { email, password, displayName, ...(acceptTerms !== undefined ? { acceptTerms } : {}) }),
  login: (email: string, password: string) => request<{ user: User; termsRequired?: boolean }>("POST", "/api/auth/login", { email, password }),
  legalText: (slug: string) => request<LegalDocumentText>("GET", `/api/legal/${encodeURIComponent(slug)}`),
  acceptTerms: (version: string) => request<{ ok: true; termsRequired: false }>("POST", "/api/account/terms", { version }),
  exportData: async (): Promise<DataExportFile> => {
    let res: Response;
    try {
      res = await fetch("/api/account/export", { credentials: "same-origin", headers: { "x-binhi-request": "editor" } });
    } catch {
      throw new ApiError(0, "OFFLINE", "You appear to be offline. Try again when the connection returns.");
    }
    if (!res.ok) {
      const err = (safeJson(await res.text()) as { error?: { code?: string; message?: string } } | null)?.error;
      throw new ApiError(res.status, err?.code ?? "ERROR", err?.message ?? `Request failed (${res.status})`);
    }
    const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "binhi-export.json";
    return { blob: await res.blob(), filename: name };
  },
  logout: () => request<{ ok: true }>("POST", "/api/auth/logout"),
  plan: () => request<PlanSummary>("GET", "/api/account/plan"),
  aiStatus: () => request<AiStatus>("GET", "/api/ai/status"),
  /** Whether billing is on for this deployment (Task 6). Off by default; a failure counts as off. */
  billingStatus: () => request<{ enabled: boolean; subscribed?: boolean; emailVerified?: boolean }>("GET", "/api/billing/status"),
  checkout: (plan: PaidPlanId, renewalConfirmed: boolean) => request<{ url: string }>("POST", "/api/billing/checkout", { plan, renewalConfirmed }),
  portal: () => request<{ url: string }>("POST", "/api/billing/portal"),
  aiDraft: (sentence: string, signal?: AbortSignal) => request<{ projectId: string; remaining: number }>("POST", "/api/ai/drafts", { sentence }, { signal }),
  deleteAccount: (password?: string) => request<{ ok: true }>("DELETE", "/api/auth/account", password ? { password } : undefined),
  templates: () => request<{ templates: TemplateSummary[] }>("GET", "/api/templates"),
  templateTaxonomy: () => request<TemplateTaxonomy>("GET", "/api/template-library/taxonomy"),
  templateList: (params: TemplateQueryParams) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "" && v !== "all") qs.set(k, String(v));
    return request<TemplateList>("GET", `/api/template-library/templates${qs.size ? `?${qs}` : ""}`);
  },
  templateCards: (ids: string[]) => request<{ items: TemplateCard[] }>("POST", "/api/template-library/cards", { ids }),
  templateDetail: (id: string) => request<{ template: TemplateDetail }>("GET", `/api/template-library/templates/${encodeURIComponent(id)}`),
  templateDocument: (id: string) => request<{ document: DesignDocument; brand: BrandBindings }>("GET", `/api/template-library/templates/${encodeURIComponent(id)}/document`),
  templateFavorites: () => request<{ ids: string[] }>("GET", "/api/template-library/favorites"),
  addTemplateFavorite: (id: string) => request<{ ok: true }>("PUT", `/api/template-library/favorites/${encodeURIComponent(id)}`),
  removeTemplateFavorite: (id: string) => request<{ ok: true }>("DELETE", `/api/template-library/favorites/${encodeURIComponent(id)}`),
  updatePersonalTemplate: (projectId: string, patch: PersonalTemplatePatch) => request<{ project: ProjectSummary }>("PATCH", `/api/template-library/mine/${projectId}`, patch),
  usePersonalTemplate: (projectId: string, name?: string) => request<{ result: TemplateUseResult }>("POST", `/api/template-library/mine/${projectId}/use`, name ? { name } : {}),
  useTemplate: (id: string, input: { name?: string; brandKitId?: string } = {}) => request<{ result: TemplateUseResult }>("POST", `/api/template-library/templates/${encodeURIComponent(id)}/use`, input),
  sites: () => request<{ sites: SiteSummary[] }>("GET", "/api/sites"),
  createSite: (name: string, templateId: string) => request<{ site: SiteDetail }>("POST", "/api/sites", { name, templateId }),
  site: (id: string) => request<{ site: SiteDetail }>("GET", `/api/sites/${id}`),
  updateSite: (id: string, patch: { name?: string; slug?: string }) => request<{ site: SiteSummary }>("PATCH", `/api/sites/${id}`, patch),
  deleteSite: (id: string) => request<{ ok: true }>("DELETE", `/api/sites/${id}`),
  applyOps: (id: string, batch: { baseRevision: number; ops: Operation[]; batchId: string }) =>
    request<{ revision: number; createdIds: string[]; replayed: boolean; document?: SiteDocument }>("POST", `/api/sites/${id}/ops`, batch),
  revisions: (id: string) => request<{ revisions: RevisionSummary[] }>("GET", `/api/sites/${id}/revisions`),
  revision: (id: string, rev: number) => request<{ revision: number; document: SiteDocument }>("GET", `/api/sites/${id}/revisions/${rev}`),
  restore: (id: string, rev: number, baseRevision: number) => request<{ revision: number; document: SiteDocument }>("POST", `/api/sites/${id}/revisions/${rev}/restore`, { baseRevision }),
  assets: (id: string) => request<{ assets: AssetRecord[] }>("GET", `/api/sites/${id}/assets`),
  upload: (id: string, file: File, alt = "", folder = "") =>
    request<{ asset: AssetRecord }>("POST", `/api/sites/${id}/assets`, file, {
      headers: { "content-type": file.type || "application/octet-stream", "x-binhi-filename": encodeURIComponent(file.name), "x-binhi-alt": encodeURIComponent(alt), "x-binhi-folder": encodeURIComponent(folder) },
    }),
  updateAsset: (id: string, assetId: string, patch: { alt?: string; folder?: string }) => request<{ asset: AssetRecord }>("PATCH", `/api/sites/${id}/assets/${assetId}`, patch),
  deleteAsset: (id: string, assetId: string) => request<{ ok: true }>("DELETE", `/api/sites/${id}/assets/${assetId}`),
  validate: (id: string) => request<{ report: ValidationReport }>("GET", `/api/sites/${id}/validate`),
  publish: (id: string) => request<{ publication: PublicationSummary; warnings: ValidationReport["warnings"] }>("POST", `/api/sites/${id}/publish`),
  unpublish: (id: string) => request<{ publication: PublicationSummary | null }>("POST", `/api/sites/${id}/unpublish`),
  publications: (id: string) => request<{ publications: PublicationSummary[] }>("GET", `/api/sites/${id}/publications`),
  rollback: (id: string, publicationId: string) => request<{ publication: PublicationSummary }>("POST", `/api/sites/${id}/publications/${publicationId}/rollback`),
  submissions: (id: string) => request<{ submissions: Submission[] }>("GET", `/api/sites/${id}/submissions`),
  deleteSubmission: (id: string, subId: string) => request<{ ok: true }>("DELETE", `/api/sites/${id}/submissions/${subId}`),

  /* ---- creative studio: private library, projects, brand kits ---- */
  library: () => request<{ assets: LibraryAsset[] }>("GET", "/api/library"),
  libraryAsset: (assetId: string) => request<{ asset: LibraryAsset }>("GET", `/api/library/${assetId}`),
  uploadToLibrary: (file: Blob, opts: { filename: string; alt?: string; tags?: string; origin?: "upload" | "photo-original" }) =>
    request<{ asset: LibraryAsset }>("POST", "/api/library", file, {
      headers: {
        "content-type": file.type || "application/octet-stream",
        "x-binhi-filename": encodeURIComponent(opts.filename),
        "x-binhi-alt": encodeURIComponent(opts.alt ?? ""),
        "x-binhi-tags": encodeURIComponent(opts.tags ?? ""),
        ...(opts.origin ? { "x-binhi-origin": opts.origin } : {}),
      },
    }),
  updateLibraryAsset: (assetId: string, patch: { alt?: string; tags?: string; filename?: string }) => request<{ asset: LibraryAsset }>("PATCH", `/api/library/${assetId}`, patch),
  deleteLibraryAsset: (assetId: string, force = false) => request<{ ok: true }>("DELETE", `/api/library/${assetId}${force ? "?force=true" : ""}`),
  bulkDeleteLibraryAssets: (assetIds: string[], force = false) =>
    request<{ result: LibraryBulkDeleteResult }>("POST", "/api/library/batch", { action: "delete", assetIds, force }),
  copyLibraryAssetToSite: (assetId: string, siteId: string) => request<{ asset: AssetRecord }>("POST", `/api/library/${assetId}/copy-to-site`, { siteId }),
  projects: (kind?: ProjectKind) => request<{ projects: ProjectSummary[] }>("GET", `/api/projects${kind ? `?kind=${kind}` : ""}`),
  project: <D = DesignDocument | PhotoProjectDocument>(projectId: string) => request<{ project: ProjectDetail<D> }>("GET", `/api/projects/${projectId}`),
  createProject: <D = DesignDocument | PhotoProjectDocument>(kind: ProjectKind, name: string, document: D) => request<{ project: ProjectDetail<D> }>("POST", "/api/projects", { kind, name, document }),
  updateProject: <D = DesignDocument | PhotoProjectDocument>(projectId: string, patch: { name?: string; document?: D; baseRevision: number }) =>
    request<{ project: ProjectDetail<D> }>("PATCH", `/api/projects/${projectId}`, patch),
  duplicateProject: (projectId: string, input: { name?: string; kind?: ProjectKind } = {}) => request<{ project: ProjectDetail }>("POST", `/api/projects/${projectId}/duplicate`, input),
  deleteProject: (projectId: string) => request<{ ok: true }>("DELETE", `/api/projects/${projectId}`),
  brandKits: () => request<{ kits: BrandKit[] }>("GET", "/api/brand-kits"),
  createBrandKit: (name: string, document: BrandKitDocument) => request<{ kit: BrandKit }>("POST", "/api/brand-kits", { name, document }),
  updateBrandKit: (kitId: string, patch: { name?: string; document?: BrandKitDocument }) => request<{ kit: BrandKit }>("PATCH", `/api/brand-kits/${kitId}`, patch),
  deleteBrandKit: (kitId: string) => request<{ ok: true }>("DELETE", `/api/brand-kits/${kitId}`),
};
