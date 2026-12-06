import { describe, expect, it } from "vitest";
import { loadConfig, resolveHostDefaults } from "../../src/server/config.js";

describe("Replit host defaults", () => {
  it("accepts the host database and session secret without changing the input", () => {
    const env = {
      DATABASE_URL: "postgres://example.invalid/binhi",
      SESSION_SECRET: "host-session-secret-for-test-only",
      REPLIT_DEV_DOMAIN: "example.replit.dev",
      PORT: "5000",
    };
    const config = loadConfig(env);
    expect(config.databaseUrl).toBe(env.DATABASE_URL);
    expect(config.sessionSecret).toBe(env.SESSION_SECRET);
    expect(config.publicUrl).toBe("https://example.replit.dev");
    expect(config.port).toBe(5000);
    expect(env).not.toHaveProperty("BINHI_SESSION_SECRET");
  });

  it("uses the published domain in production and never falls back to a development domain", () => {
    const defaults = resolveHostDefaults({
      NODE_ENV: "production",
      REPLIT_DOMAINS: "binhi.replit.app,binhi.example.com",
      REPLIT_DEV_DOMAIN: "workspace.replit.dev",
    });
    expect(defaults.BINHI_PUBLIC_URL).toBe("https://binhi.replit.app");

    expect(() =>
      loadConfig({
        DATABASE_URL: "postgres://example.invalid/binhi",
        SESSION_SECRET: "host-session-secret-for-test-only",
        NODE_ENV: "production",
        REPLIT_DEV_DOMAIN: "workspace.replit.dev",
      }),
    ).toThrow("BINHI_PUBLIC_URL");
  });

  it("treats Replit deployments as production even when NODE_ENV is set to development", () => {
    const defaults = resolveHostDefaults({
      NODE_ENV: "development",
      REPLIT_DEPLOYMENT: "1",
      REPLIT_DOMAINS: "binhi.replit.app",
    });
    expect(defaults.NODE_ENV).toBe("production");
    expect(defaults.BINHI_PUBLIC_URL).toBe("https://binhi.replit.app");
  });

  it("can serve the built editor in the development workspace without enabling production mode", () => {
    const config = loadConfig({
      DATABASE_URL: "postgres://example.invalid/binhi",
      SESSION_SECRET: "host-session-secret-for-test-only",
      BINHI_SERVE_BUILT_CLIENT: "true",
      REPLIT_DEV_DOMAIN: "workspace.replit.dev",
    });
    expect(config.env).toBe("development");
    expect(config.serveBuiltClient).toBe(true);
  });

  it("prefers an explicit BINHI session secret", () => {
    const env = resolveHostDefaults({
      SESSION_SECRET: "host-session-secret-for-test-only",
      BINHI_SESSION_SECRET: "explicit-session-secret-for-test-only",
    });
    expect(env.BINHI_SESSION_SECRET).toBe("explicit-session-secret-for-test-only");
  });

  it("fails explicitly if neither session secret is configured", () => {
    expect(() => loadConfig({ DATABASE_URL: "postgres://example.invalid/binhi" }))
      .toThrow("BINHI_SESSION_SECRET");
  });
});

describe("plan enforcement settings", () => {
  const base = {
    BINHI_DATABASE_URL: "postgres://example.invalid/binhi",
    BINHI_SESSION_SECRET: "test-secret-test-secret-test-secret",
    BINHI_PUBLIC_URL: "https://binhi.test",
    NODE_ENV: "test",
  };

  it("ships off: not enforced and no cutoff by default", () => {
    const config = loadConfig(base);
    expect(config.plansEnforced).toBe(false);
    expect(config.plansCutoff).toBeNull();
  });

  it("refuses to start with enforcement on and no cutoff", () => {
    expect(() => loadConfig({ ...base, BINHI_PLANS_ENFORCED: "true" })).toThrow(/BINHI configuration error.*BINHI_PLANS_CUTOFF/);
    expect(() => loadConfig({ ...base, BINHI_PLANS_ENFORCED: "true", BINHI_PLANS_CUTOFF: "" })).toThrow(/BINHI_PLANS_CUTOFF/);
    expect(() => loadConfig({ ...base, BINHI_PLANS_ENFORCED: "1" })).toThrow(/BINHI_PLANS_CUTOFF/);
  });

  it("refuses a cutoff that is not a valid ISO date, whether or not enforcement is on", () => {
    for (const bad of ["tomorrow", "2027-13-01", "2027-02-30", "01/01/2027", "2027-01-01T00:00:00", "1799999999"]) {
      expect(() => loadConfig({ ...base, BINHI_PLANS_ENFORCED: "true", BINHI_PLANS_CUTOFF: bad }), bad).toThrow(/BINHI configuration error.*BINHI_PLANS_CUTOFF/);
      expect(() => loadConfig({ ...base, BINHI_PLANS_CUTOFF: bad }), bad).toThrow(/BINHI_PLANS_CUTOFF/);
    }
  });

  it("refuses a flag value it does not understand instead of silently leaving enforcement off", () => {
    for (const bad of ["yes", "on", "enabled", "2"]) {
      expect(() => loadConfig({ ...base, BINHI_PLANS_ENFORCED: bad }), bad).toThrow(/BINHI configuration error.*BINHI_PLANS_ENFORCED/);
    }
  });

  it("returns enforcement on and the cutoff as a Date when both are valid", () => {
    const config = loadConfig({ ...base, BINHI_PLANS_ENFORCED: "true", BINHI_PLANS_CUTOFF: "2027-01-01T00:00:00Z" });
    expect(config.plansEnforced).toBe(true);
    expect(config.plansCutoff).toBeInstanceOf(Date);
    expect(config.plansCutoff!.toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });

  it("reads a date-only cutoff as midnight UTC and accepts an offset", () => {
    expect(loadConfig({ ...base, BINHI_PLANS_ENFORCED: "true", BINHI_PLANS_CUTOFF: "2027-01-01" }).plansCutoff!.toISOString()).toBe("2027-01-01T00:00:00.000Z");
    expect(loadConfig({ ...base, BINHI_PLANS_ENFORCED: "1", BINHI_PLANS_CUTOFF: "2027-01-01T02:00:00+02:00" }).plansCutoff!.toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });

  it("keeps a cutoff when enforcement is explicitly off", () => {
    const config = loadConfig({ ...base, BINHI_PLANS_ENFORCED: "false", BINHI_PLANS_CUTOFF: "2027-01-01" });
    expect(config.plansEnforced).toBe(false);
    expect(config.plansCutoff).toBeInstanceOf(Date);
  });

  it("accepts a cutoff in the past or the future", () => {
    expect(loadConfig({ ...base, BINHI_PLANS_ENFORCED: "true", BINHI_PLANS_CUTOFF: "2001-01-01" }).plansEnforced).toBe(true);
    expect(loadConfig({ ...base, BINHI_PLANS_ENFORCED: "true", BINHI_PLANS_CUTOFF: "2999-01-01" }).plansEnforced).toBe(true);
  });
});
