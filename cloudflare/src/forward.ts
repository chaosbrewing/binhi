// The parts of the Cloudflare front door that need no Cloudflare runtime, so the ordinary test
// suite can check them.

export const APP_PORT = 4100;

// Settings the container receives. Names only; values come from Worker vars and secrets.
const PASSED_THROUGH = [
  "BINHI_DATABASE_URL",
  "BINHI_SESSION_SECRET",
  "BINHI_PUBLIC_URL",
  "BINHI_ALLOW_SIGNUP",
  "BINHI_AI_ENABLED",
  "BINHI_BILLING_ENABLED",
  "BINHI_PLANS_ENFORCED",
  "BINHI_LEGAL_PUBLISHED",
] as const;

export type Settings = Record<(typeof PASSED_THROUGH)[number], string | undefined> & {
  BINHI_INSTANCE?: string;
  BINHI_IDLE_MINUTES?: string;
};

export function containerEnv(settings: Settings): Record<string, string> {
  const env: Record<string, string> = {
    NODE_ENV: "production",
    PORT: String(APP_PORT),
    // Exactly one proxy (this Worker) is trusted to report the visitor's address.
    BINHI_TRUSTED_PROXY_HOPS: "1",
    // The server checks its own published pages through loopback, not the public address.
    BINHI_VERIFY_BASE_URL: `http://127.0.0.1:${APP_PORT}`,
  };
  for (const name of PASSED_THROUGH) {
    const value = settings[name];
    if (typeof value === "string" && value !== "") env[name] = value;
  }
  for (const required of ["BINHI_DATABASE_URL", "BINHI_SESSION_SECRET", "BINHI_PUBLIC_URL"] as const) {
    if (!env[required]) throw new Error(`BINHI cannot start: ${required} is not set on the Worker.`);
  }
  return env;
}

export function idleTimeoutMs(raw: string | undefined): number | null {
  const minutes = Number(raw ?? "");
  if (!Number.isFinite(minutes) || minutes <= 0) return null;
  return Math.round(minutes * 60_000);
}

/**
 * The request BINHI receives. The visitor's address is whatever Cloudflare measured
 * (CF-Connecting-IP); anything the visitor typed into X-Forwarded-For is discarded, so the
 * sign-in rate limit cannot be dodged with a forged header.
 */
export function forwardedRequest(request: Request): Request {
  const original = new URL(request.url);
  const target = new URL(request.url);
  target.protocol = "http:";
  target.host = "container";
  const forwarded = new Request(target, request);
  const headers = forwarded.headers;
  const visitor = request.headers.get("cf-connecting-ip");
  headers.delete("x-forwarded-for");
  headers.delete("x-real-ip");
  headers.delete("forwarded");
  if (visitor) headers.set("x-forwarded-for", visitor);
  headers.set("x-forwarded-proto", original.protocol.replace(":", ""));
  headers.set("x-forwarded-host", original.host);
  headers.set("host", original.host);
  return forwarded;
}
