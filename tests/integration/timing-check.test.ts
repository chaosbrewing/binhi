import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { BinhiApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { MAX_CONCURRENT_WAITS } from "../../src/server/diag/timing.js";
import { testApp } from "../helpers.js";

const TOKEN = "t".repeat(16) + "-timing_check-" + "0123456789";

describe("proxy timing check (launch blocker d)", () => {
  describe("off (the shipped default)", () => {
    let off: BinhiApp;
    beforeAll(async () => { off = await testApp(); });
    afterAll(async () => off.close());
    it("does not exist: 404 even with a token", async () => {
      const res = await off.app.inject({ method: "GET", url: "/api/diag/wait?seconds=1", headers: { authorization: `Bearer ${TOKEN}` } });
      expect(res.statusCode).toBe(404);
    });
  });

  describe("on", () => {
    let on: BinhiApp;
    beforeAll(async () => { on = await testApp({ BINHI_TIMING_CHECK_TOKEN: TOKEN }, { truncate: false }); });
    afterAll(async () => on.close());
    const wait = (seconds: string, token: string | null = TOKEN, xff?: string) => on.app.inject({
      method: "GET", url: `/api/diag/wait?seconds=${seconds}`,
      headers: { ...(token === null ? {} : { authorization: `Bearer ${token}` }), ...(xff ? { "x-forwarded-for": xff } : {}) },
    });

    it("answers 404 without the exact token, so the route stays hidden", async () => {
      expect((await wait("1", null)).statusCode).toBe(404);
      expect((await wait("1", TOKEN + "x")).statusCode).toBe(404);
      expect((await wait("1", TOKEN.slice(1))).statusCode).toBe(404);
      const basic = await on.app.inject({ method: "GET", url: "/api/diag/wait?seconds=1", headers: { authorization: `Basic ${TOKEN}` } });
      expect(basic.statusCode).toBe(404);
    });

    it("refuses a wait outside 1 to 120 whole seconds", async () => {
      for (const s of ["0", "121", "1.5", "-1", "abc", ""]) {
        const res = await wait(s);
        expect(res.statusCode, s).toBe(400);
        expect(res.json().error.code).toBe("BAD_SECONDS");
      }
    });

    it("waits the time asked, sends nothing meanwhile, and reports the X-Forwarded-For count, never the addresses", async () => {
      const started = Date.now();
      const res = await wait("1", TOKEN, "203.0.113.9, 10.0.0.1");
      expect(Date.now() - started).toBeGreaterThanOrEqual(990);
      expect(res.statusCode).toBe(200);
      expect(res.headers["cache-control"]).toBe("no-store");
      const body = res.json();
      expect(body.askedSeconds).toBe(1);
      expect(body.waitedMs).toBeGreaterThanOrEqual(990);
      expect(body.forwardedHops).toBe(2);
      expect(res.body).not.toContain("203.0.113.9");
    });

    it(`allows ${MAX_CONCURRENT_WAITS} waits at a time and refuses more with 429`, async () => {
      const running = Array.from({ length: MAX_CONCURRENT_WAITS }, () => wait("1"));
      await new Promise((r) => setTimeout(r, 100));
      const extra = await wait("1");
      expect(extra.statusCode).toBe(429);
      expect(extra.json().error.code).toBe("BUSY");
      expect((await Promise.all(running)).map((r) => r.statusCode)).toEqual(Array(MAX_CONCURRENT_WAITS).fill(200));
      // The slots are free again once the waits end.
      expect((await wait("1")).statusCode).toBe(200);
    });
  });

  it("stops waiting and frees its slot when the client hangs up", async () => {
    const live = await testApp({ BINHI_TIMING_CHECK_TOKEN: TOKEN }, { truncate: false });
    try {
      const address = await live.app.listen({ port: 0, host: "127.0.0.1" });
      const hangUps = Array.from({ length: MAX_CONCURRENT_WAITS }, () => {
        const ctl = new AbortController();
        const done = fetch(`${address}/api/diag/wait?seconds=60`, { headers: { authorization: `Bearer ${TOKEN}` }, signal: ctl.signal }).catch(() => "aborted");
        return { ctl, done };
      });
      await new Promise((r) => setTimeout(r, 200));
      for (const h of hangUps) h.ctl.abort();
      expect(await Promise.all(hangUps.map((h) => h.done))).toEqual(Array(MAX_CONCURRENT_WAITS).fill("aborted"));
      await new Promise((r) => setTimeout(r, 200));
      // Both 60-second waits gave up their slots, so a new wait runs at once.
      const res = await fetch(`${address}/api/diag/wait?seconds=1`, { headers: { authorization: `Bearer ${TOKEN}` } });
      expect(res.status).toBe(200);
    } finally {
      await live.close();
    }
  });

  it("refuses a short or odd token in the configuration", () => {
    const base = { BINHI_DATABASE_URL: "postgres://x@127.0.0.1/x", BINHI_SESSION_SECRET: "test-secret-test-secret-test-secret", BINHI_PUBLIC_URL: "https://binhi.test", NODE_ENV: "test" };
    expect(() => loadConfig({ ...base, BINHI_TIMING_CHECK_TOKEN: "short" })).toThrow(/BINHI_TIMING_CHECK_TOKEN/);
    expect(() => loadConfig({ ...base, BINHI_TIMING_CHECK_TOKEN: "a".repeat(31) + " b" })).toThrow(/BINHI_TIMING_CHECK_TOKEN/);
    expect(loadConfig({ ...base }).timingCheckToken).toBeNull();
    expect(loadConfig({ ...base, BINHI_TIMING_CHECK_TOKEN: TOKEN }).timingCheckToken).toBe(TOKEN);
  });
});
