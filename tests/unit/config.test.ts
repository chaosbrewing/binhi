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

describe("AI drafting settings (Task 5)", () => {
  const base = {
    BINHI_DATABASE_URL: "postgres://example.invalid/binhi",
    BINHI_SESSION_SECRET: "test-secret-test-secret-test-secret",
    BINHI_PUBLIC_URL: "https://binhi.test",
    NODE_ENV: "test",
  };
  const KEY = "sk-test-MARKER-0000000000000000";

  it("ships off, with the default daily caps and the OpenAI address", () => {
    const config = loadConfig(base);
    expect(config.aiEnabled).toBe(false);
    expect(config.openAiKey).toBeNull();
    expect(config.aiFreeDaily).toBe(100);
    expect(config.aiPaidDaily).toBe(300);
    expect(config.aiEndpoint).toBe("https://api.openai.com/v1/responses");
  });

  it("refuses to start with AI on and no key, or a key under 20 characters, without printing the key", () => {
    expect(() => loadConfig({ ...base, BINHI_AI_ENABLED: "true" })).toThrow(/BINHI configuration error.*BINHI_OPENAI_API_KEY/);
    expect(() => loadConfig({ ...base, BINHI_AI_ENABLED: "1", BINHI_OPENAI_API_KEY: "   " })).toThrow(/BINHI_OPENAI_API_KEY/);
    const short = "sk-short-MARKER-123";
    expect(short.length).toBe(19);
    let message = "";
    try {
      loadConfig({ ...base, BINHI_AI_ENABLED: "true", BINHI_OPENAI_API_KEY: short });
    } catch (e) {
      message = String((e as Error).message);
    }
    expect(message).toMatch(/BINHI_OPENAI_API_KEY/);
    expect(message).not.toContain("MARKER");
  });

  it("accepts AI on with a key of 20 characters or more and keeps the key out of the error path", () => {
    const config = loadConfig({ ...base, BINHI_AI_ENABLED: "true", BINHI_OPENAI_API_KEY: KEY });
    expect(config.aiEnabled).toBe(true);
    expect(config.openAiKey).toBe(KEY);
    expect(loadConfig({ ...base, BINHI_AI_ENABLED: "true", BINHI_OPENAI_API_KEY: "x".repeat(20) }).aiEnabled).toBe(true);
  });

  it("refuses a flag value it does not understand", () => {
    for (const bad of ["yes", "on", "enabled", "2"]) {
      expect(() => loadConfig({ ...base, BINHI_AI_ENABLED: bad, BINHI_OPENAI_API_KEY: KEY }), bad).toThrow(/BINHI configuration error.*BINHI_AI_ENABLED/);
    }
  });

  it("reads the two daily caps as whole numbers and refuses anything else", () => {
    const config = loadConfig({ ...base, BINHI_AI_FREE_DAILY: "7", BINHI_AI_PAID_DAILY: "0" });
    expect(config.aiFreeDaily).toBe(7);
    expect(config.aiPaidDaily).toBe(0);
    for (const bad of ["-1", "1.5", "ten", "1e3", " 5x"]) {
      expect(() => loadConfig({ ...base, BINHI_AI_FREE_DAILY: bad }), bad).toThrow(/BINHI_AI_FREE_DAILY/);
      expect(() => loadConfig({ ...base, BINHI_AI_PAID_DAILY: bad }), bad).toThrow(/BINHI_AI_PAID_DAILY/);
    }
    expect(loadConfig({ ...base, BINHI_AI_FREE_DAILY: "" }).aiFreeDaily).toBe(100);
  });

  it("honours BINHI_AI_ENDPOINT only outside production and only for a loopback http address", () => {
    expect(loadConfig({ ...base, BINHI_AI_ENDPOINT: "http://127.0.0.1:5999/v1/responses" }).aiEndpoint).toBe("http://127.0.0.1:5999/v1/responses");
    expect(loadConfig({ ...base, BINHI_AI_ENDPOINT: "http://evil.example/v1/responses" }).aiEndpoint).toBe("https://api.openai.com/v1/responses");
    const production = loadConfig({ ...base, NODE_ENV: "production", BINHI_AI_ENDPOINT: "http://127.0.0.1:5999/v1/responses" });
    expect(production.aiEndpoint).toBe("https://api.openai.com/v1/responses");
  });
});

describe("billing settings (Task 6)", () => {
  const base = {
    BINHI_DATABASE_URL: "postgres://example.invalid/binhi",
    BINHI_SESSION_SECRET: "test-secret-test-secret-test-secret",
    BINHI_PUBLIC_URL: "https://binhi.test",
    NODE_ENV: "test",
  };

  it("ships off, with no provider", () => {
    const config = loadConfig(base);
    expect(config.billingEnabled).toBe(false);
    expect(config.billingProvider).toBeNull();
  });

  it("accepts only a clear yes or no for the switch", () => {
    for (const bad of ["yes", "on", "enabled", "2", "TRUE!"]) {
      expect(() => loadConfig({ ...base, BINHI_BILLING_ENABLED: bad, BINHI_BILLING_PROVIDER: "fake" }), bad).toThrow(/BINHI configuration error.*BINHI_BILLING_ENABLED/);
    }
    for (const off of ["", "false", "0", " FALSE "]) expect(loadConfig({ ...base, BINHI_BILLING_ENABLED: off }).billingEnabled, off).toBe(false);
    for (const on of ["true", "1", " True "]) expect(loadConfig({ ...base, BINHI_BILLING_ENABLED: on, BINHI_BILLING_PROVIDER: "fake" }).billingEnabled, on).toBe(true);
  });

  it("accepts the fake provider outside production and nothing else", () => {
    expect(loadConfig({ ...base, BINHI_BILLING_PROVIDER: "fake" }).billingProvider).toBe("fake");
    expect(loadConfig({ ...base, BINHI_BILLING_PROVIDER: " Fake " }).billingProvider).toBe("fake");
    expect(loadConfig({ ...base, BINHI_BILLING_PROVIDER: "" }).billingProvider).toBeNull();
    for (const bad of ["stripe", "paddle", "fake2", "real", "none"]) {
      expect(() => loadConfig({ ...base, BINHI_BILLING_PROVIDER: bad }), bad).toThrow(/BINHI configuration error.*BINHI_BILLING_PROVIDER/);
    }
  });

  it("refuses to start with billing on and no usable provider", () => {
    expect(() => loadConfig({ ...base, BINHI_BILLING_ENABLED: "true" })).toThrow(/BINHI configuration error.*BINHI_BILLING_PROVIDER/);
    expect(() => loadConfig({ ...base, BINHI_BILLING_ENABLED: "1", BINHI_BILLING_PROVIDER: "  " })).toThrow(/BINHI_BILLING_PROVIDER/);
  });

  it("refuses the fake provider in production, however production is detected, with billing on or off", () => {
    const production = { ...base, NODE_ENV: "production", BINHI_BILLING_PROVIDER: "fake" };
    expect(() => loadConfig(production)).toThrow(/BINHI configuration error.*BINHI_BILLING_PROVIDER.*production/);
    expect(() => loadConfig({ ...production, BINHI_BILLING_ENABLED: "true" })).toThrow(/BINHI_BILLING_PROVIDER.*production/);
    // A Replit deployment counts as production even when NODE_ENV says otherwise.
    expect(() => loadConfig({ ...base, REPLIT_DEPLOYMENT: "1", BINHI_BILLING_PROVIDER: "fake" })).toThrow(/BINHI_BILLING_PROVIDER.*production/);
    expect(() => loadConfig({ ...base, NODE_ENV: "development", REPLIT_DEPLOYMENT: "1", BINHI_BILLING_PROVIDER: "fake", BINHI_BILLING_ENABLED: "true" })).toThrow(/production/);
  });

  it("therefore cannot be turned on in production at all until a real provider exists", () => {
    // No provider name other than fake is accepted, and fake is refused in production, so every way of enabling billing there is a startup error.
    for (const provider of ["", "fake", "stripe"]) {
      expect(() => loadConfig({ ...base, NODE_ENV: "production", BINHI_BILLING_ENABLED: "true", BINHI_BILLING_PROVIDER: provider }), provider).toThrow(/BINHI configuration error/);
    }
    expect(loadConfig({ ...base, NODE_ENV: "production" }).billingEnabled).toBe(false);
  });
});
