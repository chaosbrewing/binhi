import { z } from "zod";
import { loadOAuthConfig, type OAuthConfig } from "./auth/oidc.js";
import { resolveEndpoint } from "./ai/openai.js";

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
  /** Drafts per UTC day shared by every Free and grandfathered account. */
  BINHI_AI_FREE_DAILY: dailyCap(100),
  /** Drafts per UTC day shared by every Plus and Pro account. */
  BINHI_AI_PAID_DAILY: dailyCap(300),
  /** Checkout, the billing portal and the webhook. Ships off. */
  BINHI_BILLING_ENABLED: strictFlag,
  BINHI_BILLING_PROVIDER: billingProvider,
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
  };
}
