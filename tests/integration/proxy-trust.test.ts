/**
 * Which address the server treats as the client's, and the liveness answer. Disposable test database only.
 * The sign-in limiter (20 attempts per address per ten minutes) is the observable: an address that can be forged
 * through X-Forwarded-For escapes it.
 */
import { afterEach, describe, expect, it } from "vitest";
import { buildApp, type BinhiApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { testApp } from "../helpers.js";

let open: BinhiApp[] = [];
afterEach(async () => {
  await Promise.all(open.map((a) => a.close()));
  open = [];
});
async function start(env: Record<string, string> = {}): Promise<BinhiApp> {
  const app = await testApp(env);
  open.push(app);
  return app;
}

/** 21 failed sign-ins; the proxy appends the real client address after whatever the client forged. Returns the last status. */
async function attempts(app: BinhiApp, forwardedFor: (n: number) => string): Promise<number> {
  let last = 0;
  for (let n = 0; n < 21; n++) {
    const res = await app.app.inject({
      method: "POST",
      url: "/api/auth/login",
      headers: { "x-binhi-request": "editor", "x-forwarded-for": forwardedFor(n) },
      payload: { email: "nobody@example.com", password: "whatever-whatever" },
    });
    last = res.statusCode;
  }
  return last;
}

describe("trusted proxy hops", () => {
  it("with one trusted hop, a forged first address does not escape the sign-in limit", async () => {
    const app = await start({ BINHI_TRUSTED_PROXY_HOPS: "1" });
    expect(await attempts(app, (n) => `198.51.100.${n}, 203.0.113.50`)).toBe(429);
  });

  it("with no trusted hop, X-Forwarded-For is ignored altogether", async () => {
    const app = await start({ BINHI_TRUSTED_PROXY_HOPS: "0" });
    expect(await attempts(app, (n) => `198.51.100.${n}`)).toBe(429);
  });

  it("unset keeps the earlier behaviour (every forwarded address trusted), which is only safe behind a proxy that overwrites the header", async () => {
    const app = await start();
    expect(await attempts(app, (n) => `198.51.100.${n}, 203.0.113.50`)).toBe(401);
  });
});

describe("GET /api/live", () => {
  it("answers without the editor header and reports nothing about configuration", async () => {
    const app = await start();
    const res = await app.app.inject({ method: "GET", url: "/api/live" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true, service: "binhi" });
  });

  it("still answers when the database cannot be reached, while /api/health does not", async () => {
    // Built directly, on a database address nothing listens on. No table is touched.
    const config = loadConfig({ NODE_ENV: "test", BINHI_SESSION_SECRET: "test-secret-test-secret-test-secret", BINHI_PUBLIC_URL: "https://binhi.test", BINHI_DATABASE_URL: "postgres://nobody:nothing@127.0.0.1:1/unreachable" });
    const app = await buildApp({ config });
    open.push(app);
    expect((await app.app.inject({ method: "GET", url: "/api/live" })).statusCode).toBe(200);
    expect((await app.app.inject({ method: "GET", url: "/api/health" })).statusCode).toBeGreaterThanOrEqual(500);
  }, 30_000);
});
