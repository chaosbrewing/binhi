import { z } from "zod";
import { loadOAuthConfig, type OAuthConfig } from "./auth/oidc.js";
import { endpointProblem, resolveEndpoint } from "./ai/openai.js";
import { LEGAL_APPROVED_VERSION } from "./legal-approved.js";

/** A clear yes or no; anything else is a configuration error, so a typo cannot leave a switch in the wrong state. */
const strictFlag = z
  .string()
  .optional()
  .transform((v, ctx) => {
    const t = (v ?? "").trim().toLowerCase();
    if (t === "" || t === "false" || t === "0") return false;
    if (t === "true" || t === "1") return true;
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'must be "true" or "false"' });
    return z.NEVER;
  });

/** A whole number of drafts (0 or more); empty means the default. */
const dailyCap = (fallback: number) =>
  z
    .string()
    .optional()
    .transform((v, ctx) => {
      const t = (v ?? "").trim();
      if (t === "") return fallback;
      if (!/^\d{1,9}$/.test(t)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "must be a whole number of drafts, 0 or more" });
        return z.NEVER;
      }
      return Number(t);
    });

/**
 * The billing provider's name. Only "fake" exists (tests and local development), and it is refused in production
 * below. Empty means none. Anything else is an error, so a typo or an unbuilt provider cannot be picked by accident.
 */
const billingProvider = z
  .string()
  .optional()
  .transform((v, ctx) => {
    const t = (v ?? "").trim().toLowerCase();
    if (t === "") return null;
    if (t === "fake") return "fake" as const;
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'must be "fake" (no other provider exists yet) or empty' });
    return z.NEVER;
  });

/** A short plain label for the terms version; empty means the default "1". */
const termsVersion = z
  .string()
  .optional()
  .transform((v, ctx) => {
    const t = (v ?? "").trim();
    if (t === "") return "1";
    if (!/^[A-Za-z0-9._-]{1,40}$/.test(t)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "must be 1 to 40 letters, digits, dots, dashes or underscores" });
      return z.NEVER;
    }
    return t;
  });

/** Whole days, 1 or more; empty means no purge. */
const purgeDays = z
  .string()
  .optional()
  .transform((v, ctx) => {
    const t = (v ?? "").trim();
    if (t === "") return null;
    if (!/^\d{1,5}$/.test(t) || Number(t) < 1) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "must be a whole number of days, 1 or more (leave it unset for no purge)" });
      return z.NEVER;
    }
    return Number(t);
  });

/** Where reports or complaints go: an email address or an https address. Empty means unset. */
const contactAddress = z
  .string()
  .optional()
  .transform((v, ctx) => {
    const t = (v ?? "").trim();
    if (t === "") return null;
    if (isEmailAddress(t) || isHttpsAddress(t)) return t;
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "must be an email address or an https:// address" });
    return z.NEVER;
  });

/**
 * The secret that switches on the proxy timing check (src/server/diag/timing.ts). Unset: the check does not exist.
 * At least 32 characters of letters, digits, "-" or "_", so it cannot be guessed and fits in a header as it is.
 */
const timingToken = z
  .string()
  .optional()
  .transform((v, ctx) => {
    const t = (v ?? "").trim();
    if (t === "") return null;
    if (!/^[A-Za-z0-9_-]{32,200}$/.test(t)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'must be 32 to 200 letters, digits, "-" or "_" (leave it unset to keep the timing check off)' });
      return z.NEVER;
    }
    return t;
  });

/**
 * How many reverse proxies in front of the server are trusted to report the client's address. Unset keeps the earlier
 * behaviour (every X-Forwarded-For entry is trusted), which is only safe behind a proxy that overwrites the header.
 * 0 ignores the header; 1 trusts exactly the proxy that connects to the server.
 */
const trustedProxyHops = z
  .string()
  .optional()
  .transform((v, ctx) => {
    const t = (v ?? "").trim();
    if (t === "") return null;
    if (!/^\d{1,2}$/.test(t) || Number(t) > 10) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "must be a whole number from 0 to 10 (leave it unset to keep trusting every forwarded address)" });
      return z.NEVER;
    }
    return Number(t);
  });

function isEmailAddress(t: string): boolean {
  return t.length <= 254 && /^[^\s@<>()[\]"',;:]+@[^\s@<>()[\]"',;:]+\.[^\s@<>()[\]"',;:]+$/.test(t);
}

function isHttpsAddress(t: string): boolean {
  if (t.length > 500 || /\s/.test(t)) return false;
  try {
    return new URL(t).protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Why the legal pages may not be published with these settings; empty when they may. Startup refuses
 * BINHI_LEGAL_PUBLISHED=true unless the approved version (src/server/legal-approved.ts) equals the terms version, so
 * the text can only go live through a commit that follows the founder's approval. The test bypass skips only that
 * comparison, and loadConfig honours it only when NODE_ENV is test. Both addresses are needed in every case.
 */
export function legalPublicationProblems(i: { published: boolean; termsVersion: string; approvedVersion: string | null; bypass: boolean; reportAddress: string | null; complaintsAddress: string | null }): string[] {
  if (!i.published) return [];
  const problems: string[] = [];
  if (!i.bypass && i.approvedVersion !== i.termsVersion) {
    problems.push(`BINHI_LEGAL_PUBLISHED: the legal text for terms version "${i.termsVersion}" has not been approved (LEGAL_APPROVED_VERSION in src/server/legal-approved.ts is ${i.approvedVersion === null ? "null" : `"${i.approvedVersion}"`})`);
  }
  if (!i.reportAddress) problems.push("BINHI_REPORT_ADDRESS: is required when BINHI_LEGAL_PUBLISHED is true");
  if (!i.complaintsAddress) problems.push("BINHI_COMPLAINTS_ADDRESS: is required when BINHI_LEGAL_PUBLISHED is true");
  return problems;
}

/**
 * Why AI may not be on with these settings; null when it may. Spec section 9: AI is refused until the terms are
 * accepted, and the terms gate exists only while the legal pages are published. So in production (NODE_ENV, or a
 * Replit deployment, which resolveHostDefaults turns into production) AI on is refused while BINHI_LEGAL_PUBLISHED
 * is not true. Outside production nothing changes, so tests and local development can run AI against a fake.
 */
export function aiInProductionProblem(i: { production: boolean; aiEnabled: boolean; legalPublished: boolean }): string | null {
  if (!i.production || !i.aiEnabled || i.legalPublished) return null;
  return "is refused in production until BINHI_LEGAL_PUBLISHED is true (AI may be used only after the terms are published and accepted)";
}

const Env = z.object({
  BINHI_DATABASE_URL: z.string().min(1, "BINHI_DATABASE_URL (or DATABASE_URL) is required"),
  BINHI_SESSION_SECRET: z.string().min(16, "BINHI_SESSION_SECRET must be at least 16 characters"),
  BINHI_PUBLIC_URL: z.string().url(),
  BINHI_PORT: z.coerce.number().int().min(1).max(65535).default(4100),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  BINHI_SERVE_BUILT_CLIENT: z
    .string()
    .optional()
    .transform((v) => v === "true" || v === "1"),
  BINHI_MEDIA_STORAGE: z.enum(["postgres", "disk"]).default("postgres"),
  BINHI_MEDIA_DIR: z.string().optional(),
  BINHI_ALLOW_SIGNUP: z
    .string()
    .optional()
    .transform((v) => v === undefined || v === "true" || v === "1"),
  BINHI_MAX_UPLOAD_BYTES: z.coerce.number().int().positive().default(8 * 1024 * 1024),
  /** Plan limits apply only when this is on. Ships off. Anything but a clear yes or no is an error, so a typo cannot leave it quietly off. */
  BINHI_PLANS_ENFORCED: z
    .string()
    .optional()
    .transform((v, ctx) => {
      const t = (v ?? "").trim().toLowerCase();
      if (t === "" || t === "false" || t === "0") return false;
      if (t === "true" || t === "1") return true;
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'must be "true" or "false"' });
      return z.NEVER;
    }),
  /** Accounts created strictly before this time keep the legacy limits. ISO 8601 with a UTC offset, or a date alone (midnight UTC). */
  BINHI_PLANS_CUTOFF: z
    .string()
    .optional()
    .transform((v, ctx) => {
      const t = (v ?? "").trim();
      if (t === "") return null;
      const d = parseCutoff(t);
      if (!d) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "must be an ISO 8601 date such as 2027-01-01 or 2027-01-01T00:00:00Z" });
        return z.NEVER;
      }
      return d;
    }),
  /** AI drafting on the server. Ships off. */
  BINHI_AI_ENABLED: strictFlag,
  /** Read from the environment only. Never logged or returned; issues about it never quote it. */
  BINHI_OPENAI_API_KEY: z.string().optional(),
  /** A loopback test fake, outside production only. Anything else is refused at startup; issues never quote it. */
  BINHI_AI_ENDPOINT: z.string().optional(),
  /** Drafts per UTC day shared by every Free and grandfathered account. */
  BINHI_AI_FREE_DAILY: dailyCap(100),
  /** Drafts per UTC day shared by every Plus and Pro account. */
  BINHI_AI_PAID_DAILY: dailyCap(300),
  /** Checkout, the billing portal and the webhook. Ships off. */
  BINHI_BILLING_ENABLED: strictFlag,
  BINHI_BILLING_PROVIDER: billingProvider,
  /** The legal pages, the sign-up agreement and the terms gate (Task 7). Ships off. */
  BINHI_LEGAL_PUBLISHED: strictFlag,
  BINHI_TERMS_VERSION: termsVersion,
  /** Days after deletion before scripts/purge-deleted.mjs removes an account's content. Unset: no purge. */
  BINHI_PURGE_AFTER_DAYS: purgeDays,
  BINHI_REPORT_ADDRESS: contactAddress,
  BINHI_COMPLAINTS_ADDRESS: contactAddress,
  /** Switches on GET /api/diag/wait for measuring the host's request time limit (blocker d). Unset: off. */
  BINHI_TIMING_CHECK_TOKEN: timingToken,
  BINHI_TRUSTED_PROXY_HOPS: trustedProxyHops,
}).superRefine((e, ctx) => {
  // The same production test as the AI settings: resolveHostDefaults has already turned REPLIT_DEPLOYMENT into NODE_ENV=production.
  if (e.BINHI_BILLING_PROVIDER === "fake" && e.NODE_ENV === "production") {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["BINHI_BILLING_PROVIDER"], message: 'the "fake" provider is for tests and local development and is refused in production' });
  }
  if (e.BINHI_BILLING_ENABLED && !e.BINHI_BILLING_PROVIDER) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["BINHI_BILLING_PROVIDER"], message: 'is required when BINHI_BILLING_ENABLED is true (the only provider that exists is "fake", which is refused in production)' });
  }
  if (e.BINHI_AI_ENABLED && (e.BINHI_OPENAI_API_KEY ?? "").trim().length < 20) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["BINHI_OPENAI_API_KEY"], message: "is required when BINHI_AI_ENABLED is true (at least 20 characters)" });
  }
  const endpoint = endpointProblem(e.BINHI_AI_ENDPOINT, e.NODE_ENV === "production");
  if (endpoint) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["BINHI_AI_ENDPOINT"], message: endpoint });
  const aiProblem = aiInProductionProblem({ production: e.NODE_ENV === "production", aiEnabled: e.BINHI_AI_ENABLED, legalPublished: e.BINHI_LEGAL_PUBLISHED });
  if (aiProblem) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["BINHI_AI_ENABLED"], message: aiProblem });
  if (e.BINHI_PLANS_ENFORCED && !e.BINHI_PLANS_CUTOFF) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["BINHI_PLANS_CUTOFF"], message: "is required when BINHI_PLANS_ENFORCED is true (accounts created before it keep their current limits)" });
  }
});

const CUTOFF_FORMAT = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2}))?$/;

/** Strict ISO 8601: a real calendar date, and when a time is given it carries a zone, so the instant never depends on this machine's time zone. */
function parseCutoff(text: string): Date | null {
  const m = CUTOFF_FORMAT.exec(text);
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const calendar = new Date(Date.UTC(year, month - 1, day));
  if (calendar.getUTCFullYear() !== year || calendar.getUTCMonth() !== month - 1 || calendar.getUTCDate() !== day) return null;
  if (m[4] !== undefined && (Number(m[4]) > 23 || Number(m[5]) > 59 || Number(m[6] ?? 0) > 59)) return null;
  const d = new Date(text);
  return Number.isNaN(d.getTime()) ? null : d;
}

export type Config = {
  oauth: OAuthConfig;
  databaseUrl: string;
  sessionSecret: string;
  publicUrl: string;
  port: number;
  env: "development" | "test" | "production";
  serveBuiltClient: boolean;
  mediaStorage: "postgres" | "disk";
  mediaDir?: string;
  allowSignup: boolean;
  maxUploadBytes: number;
  /** Internal URL the server uses to verify its own published pages (defaults to publicUrl). */
  verifyBaseUrl: string;
  /**
   * Plan limits apply only when this is true; otherwise every account has the legacy limits.
   * Optional so a Config built by hand (the desktop's) keeps compiling; absent means off.
   */
  plansEnforced?: boolean;
  /** Accounts created strictly before this keep the legacy limits. Always set when plansEnforced is true. */
  plansCutoff?: Date | null;
  /** AI drafting (Task 5). Optional so a Config built by hand (the desktop's) keeps compiling; absent means off. */
  aiEnabled?: boolean;
  /** The deployment's OpenAI key, or null. Never logged, never sent to the page. */
  openAiKey?: string | null;
  aiFreeDaily?: number;
  aiPaidDaily?: number;
  /** Where drafts are sent: OpenAI, or a loopback test fake outside production. */
  aiEndpoint?: string;
  /** Checkout, portal and webhook (Task 6). Optional so a Config built by hand (the desktop's) keeps compiling; absent means off. */
  billingEnabled?: boolean;
  /** The configured provider, whether or not billing is on, so an account deletion can still cancel a subscription made while it was on. */
  billingProvider?: "fake" | null;
  /**
   * Legal pages, the sign-up agreement and the terms gate (Task 7). Optional so a Config built by hand (the desktop's)
   * keeps compiling; absent means off. True only when the approved version matches (or the test bypass is on in tests).
   */
  legalPublished?: boolean;
  /** The current terms version; accounts whose accepted version differs must accept again while legal is published. */
  termsVersion?: string;
  /** Days after deletion before the purge removes an account's content; null means no purge. */
  purgeAfterDays?: number | null;
  reportAddress?: string | null;
  complaintsAddress?: string | null;
  /** The secret for the proxy timing check, or null (off). Never logged, never sent to the page. */
  timingCheckToken?: string | null;
  /** Trusted reverse-proxy hops, or null to trust every forwarded address (the earlier behaviour). Absent means null. */
  trustedProxyHops?: number | null;
};

/**
 * Resolve host-provided defaults before validation so a Replit deployment needs
 * a session secret (BINHI_SESSION_SECRET or the host's SESSION_SECRET):
 * - database: BINHI_DATABASE_URL, else the host's DATABASE_URL (Replit's dev or
 *   production database — they are different values in each environment);
 * - port: BINHI_PORT, else the host's PORT;
 * - public URL: BINHI_PUBLIC_URL, else the first REPLIT_DOMAINS entry in a
 *   deployment, else REPLIT_DEV_DOMAIN in a workspace, else localhost. A
 *   deployment never falls back to a development-domain URL.
 */
export function resolveHostDefaults(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = { ...env };
  if (!out.BINHI_DATABASE_URL && out.DATABASE_URL) out.BINHI_DATABASE_URL = out.DATABASE_URL;
  if (!out.BINHI_SESSION_SECRET && out.SESSION_SECRET) out.BINHI_SESSION_SECRET = out.SESSION_SECRET;
  if (!out.BINHI_PORT && out.PORT) out.BINHI_PORT = out.PORT;
  if (out.REPLIT_DEPLOYMENT) out.NODE_ENV = "production";
  if (!out.BINHI_PUBLIC_URL) {
    const isProduction = out.NODE_ENV === "production";
    const domain = isProduction
      ? out.REPLIT_DOMAINS?.split(",")[0]?.trim()
      : out.REPLIT_DEV_DOMAIN?.trim();
    if (domain) out.BINHI_PUBLIC_URL = `https://${domain}`;
    else if (!isProduction) out.BINHI_PUBLIC_URL = `http://127.0.0.1:${out.BINHI_PORT ?? 4100}`;
  }
  return out;
}

export function loadConfig(rawEnv: NodeJS.ProcessEnv = process.env): Config {
  const env = resolveHostDefaults(rawEnv);
  const parsed = Env.safeParse(env);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`BINHI configuration error: ${msg}`);
  }
  const e = parsed.data;
  if (e.NODE_ENV === "production" && e.BINHI_SESSION_SECRET === "change-me") {
    throw new Error("BINHI_SESSION_SECRET must be changed from the example value in production");
  }
  if (e.BINHI_MEDIA_STORAGE === "disk" && !e.BINHI_MEDIA_DIR) {
    throw new Error("BINHI_MEDIA_DIR is required when BINHI_MEDIA_STORAGE=disk");
  }
  const legalProblems = legalPublicationProblems({
    published: e.BINHI_LEGAL_PUBLISHED,
    termsVersion: e.BINHI_TERMS_VERSION,
    approvedVersion: LEGAL_APPROVED_VERSION,
    // Exactly "1", and only for automated tests: never in development or production (a Replit deployment is production).
    bypass: e.NODE_ENV === "test" && (env.BINHI_LEGAL_TEST_BYPASS ?? "").trim() === "1",
    reportAddress: e.BINHI_REPORT_ADDRESS,
    complaintsAddress: e.BINHI_COMPLAINTS_ADDRESS,
  });
  if (legalProblems.length) throw new Error(`BINHI configuration error: ${legalProblems.join("; ")}`);
  return {
    oauth: loadOAuthConfig(env, e.BINHI_PUBLIC_URL, e.NODE_ENV),
    databaseUrl: e.BINHI_DATABASE_URL,
    sessionSecret: e.BINHI_SESSION_SECRET,
    publicUrl: e.BINHI_PUBLIC_URL.replace(/\/$/, ""),
    port: e.BINHI_PORT,
    env: e.NODE_ENV,
    serveBuiltClient: e.NODE_ENV === "production" || e.BINHI_SERVE_BUILT_CLIENT,
    mediaStorage: e.BINHI_MEDIA_STORAGE,
    mediaDir: e.BINHI_MEDIA_DIR,
    allowSignup: e.BINHI_ALLOW_SIGNUP,
    maxUploadBytes: e.BINHI_MAX_UPLOAD_BYTES,
    verifyBaseUrl: (env.BINHI_VERIFY_BASE_URL ?? e.BINHI_PUBLIC_URL).replace(/\/$/, ""),
    plansEnforced: e.BINHI_PLANS_ENFORCED,
    plansCutoff: e.BINHI_PLANS_CUTOFF,
    aiEnabled: e.BINHI_AI_ENABLED,
    openAiKey: e.BINHI_OPENAI_API_KEY?.trim() ? e.BINHI_OPENAI_API_KEY.trim() : null,
    aiFreeDaily: e.BINHI_AI_FREE_DAILY,
    aiPaidDaily: e.BINHI_AI_PAID_DAILY,
    aiEndpoint: resolveEndpoint(env, e.NODE_ENV === "production"),
    billingEnabled: e.BINHI_BILLING_ENABLED,
    billingProvider: e.BINHI_BILLING_PROVIDER,
    legalPublished: e.BINHI_LEGAL_PUBLISHED,
    termsVersion: e.BINHI_TERMS_VERSION,
    purgeAfterDays: e.BINHI_PURGE_AFTER_DAYS,
    reportAddress: e.BINHI_REPORT_ADDRESS,
    complaintsAddress: e.BINHI_COMPLAINTS_ADDRESS,
    timingCheckToken: e.BINHI_TIMING_CHECK_TOKEN,
    trustedProxyHops: e.BINHI_TRUSTED_PROXY_HOPS,
  };
}
