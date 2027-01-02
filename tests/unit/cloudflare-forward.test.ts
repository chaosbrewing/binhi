import { describe, expect, it } from "vitest";
import { containerEnv, forwardedRequest, idleTimeoutMs } from "../../cloudflare/src/forward";

const base = {
  BINHI_DATABASE_URL: "postgres://user:placeholder@db.example:5432/binhi",
  BINHI_SESSION_SECRET: "x".repeat(64),
  BINHI_PUBLIC_URL: "https://binhi.example",
  BINHI_ALLOW_SIGNUP: "true",
  BINHI_AI_ENABLED: "false",
  BINHI_BILLING_ENABLED: "false",
  BINHI_PLANS_ENFORCED: "false",
  BINHI_LEGAL_PUBLISHED: "false",
};

describe("Cloudflare front door: what the container is told", () => {
  it("runs in production on the app port and trusts exactly one proxy", () => {
    const env = containerEnv(base);
    expect(env.NODE_ENV).toBe("production");
    expect(env.PORT).toBe("4100");
    expect(env.BINHI_TRUSTED_PROXY_HOPS).toBe("1");
    expect(env.BINHI_VERIFY_BASE_URL).toBe("http://127.0.0.1:4100");
  });

  it("passes the four feature switches through unchanged", () => {
    const env = containerEnv(base);
    expect([env.BINHI_AI_ENABLED, env.BINHI_BILLING_ENABLED, env.BINHI_PLANS_ENFORCED, env.BINHI_LEGAL_PUBLISHED]).toEqual(["false", "false", "false", "false"]);
  });

  it("passes nothing it was not asked to pass", () => {
    const env = containerEnv({ ...base, SOMETHING_ELSE: "leak" } as typeof base);
    expect(Object.keys(env)).not.toContain("SOMETHING_ELSE");
    expect(Object.keys(env).some((k) => k.startsWith("REPL"))).toBe(false);
  });

  it.each(["BINHI_DATABASE_URL", "BINHI_SESSION_SECRET", "BINHI_PUBLIC_URL"] as const)("refuses to start without %s, and does not print any value", (name) => {
    const broken = { ...base, [name]: "" };
    expect(() => containerEnv(broken)).toThrow(name);
    try {
      containerEnv(broken);
    } catch (e) {
      expect(String(e)).not.toContain("placeholder");
      expect(String(e)).not.toContain("xxxx");
    }
  });
});

describe("Cloudflare front door: the request BINHI receives", () => {
  const make = (headers: Record<string, string>) => forwardedRequest(new Request("https://binhi.example/api/auth/login?x=1", { method: "POST", headers, body: "{}" }));

  it("reports the address Cloudflare measured and drops what the visitor typed", () => {
    const req = make({ "cf-connecting-ip": "203.0.113.9", "x-forwarded-for": "198.51.100.1, 198.51.100.2", "x-real-ip": "198.51.100.3", forwarded: "for=198.51.100.4" });
    expect(req.headers.get("x-forwarded-for")).toBe("203.0.113.9");
    expect(req.headers.get("x-real-ip")).toBeNull();
    expect(req.headers.get("forwarded")).toBeNull();
  });

  it("sends no forwarded address at all when Cloudflare gave none", () => {
    expect(make({ "x-forwarded-for": "198.51.100.1" }).headers.get("x-forwarded-for")).toBeNull();
  });

  it("keeps the method, path, query, public host and scheme", () => {
    const req = make({ "cf-connecting-ip": "203.0.113.9" });
    const url = new URL(req.url);
    expect(req.method).toBe("POST");
    expect(url.pathname + url.search).toBe("/api/auth/login?x=1");
    expect(url.protocol).toBe("http:");
    expect(req.headers.get("x-forwarded-proto")).toBe("https");
    expect(req.headers.get("x-forwarded-host")).toBe("binhi.example");
  });
});

describe("Cloudflare front door: idle timeout", () => {
  it("turns minutes into milliseconds", () => expect(idleTimeoutMs("120")).toBe(7_200_000));
  it.each([undefined, "", "0", "-5", "soon"])("leaves the platform default for %s", (raw) => expect(idleTimeoutMs(raw)).toBeNull());
});
