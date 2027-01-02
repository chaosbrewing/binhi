import { describe, expect, it } from "vitest";
import { aiInProductionProblem, legalPublicationProblems, loadConfig, resolveHostDefaults } from "../../src/server/config.js";
import { LEGAL_APPROVED_VERSION } from "../../src/server/legal-approved.js";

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

  it("honours BINHI_AI_ENDPOINT outside production for a loopback http address, and an empty value means OpenAI", () => {
    for (const url of ["http://127.0.0.1:5999/v1/responses", "http://localhost:5999/v1/responses", "http://[::1]:5999/v1/responses"]) {
      expect(loadConfig({ ...base, BINHI_AI_ENDPOINT: url }).aiEndpoint, url).toBe(url);
    }
    for (const empty of ["", "   "]) expect(loadConfig({ ...base, BINHI_AI_ENDPOINT: empty }).aiEndpoint).toBe("https://api.openai.com/v1/responses");
  });

  // Final review minor: a refused address used to fall back silently to api.openai.com, so a typo in a test setup
  // could send drafts to the real service. It is now a startup refusal with a plain message that never quotes it.
  it.each(["http://evil.example/v1/responses", "https://127.0.0.1:5000/v1/responses", "http://127.0.0.1.evil.example/", "http://user:pw-MARKER@127.0.0.1:5000/", "http://10.0.0.5/v1/responses", "file:///c:/x", "not a url MARKER"])(
    "refuses to start with BINHI_AI_ENDPOINT=%s outside production instead of falling back to OpenAI, without quoting it",
    (url) => {
      let message = "";
      try {
        loadConfig({ ...base, BINHI_AI_ENDPOINT: url });
      } catch (e) {
        message = String((e as Error).message);
      }
      expect(message).toMatch(/BINHI configuration error.*BINHI_AI_ENDPOINT/);
      expect(message).toMatch(/loopback|this machine/);
      expect(message).not.toContain("MARKER");
      expect(message).not.toContain("evil");
    },
  );

  it("refuses any BINHI_AI_ENDPOINT in production, however production is detected", () => {
    const url = "http://127.0.0.1:5999/v1/responses";
    expect(() => loadConfig({ ...base, NODE_ENV: "production", BINHI_AI_ENDPOINT: url })).toThrow(/BINHI configuration error.*BINHI_AI_ENDPOINT.*production/);
    expect(() => loadConfig({ ...base, NODE_ENV: "development", REPLIT_DEPLOYMENT: "1", BINHI_AI_ENDPOINT: url })).toThrow(/BINHI_AI_ENDPOINT.*production/);
    expect(loadConfig({ ...base, NODE_ENV: "production", BINHI_AI_ENDPOINT: "" }).aiEndpoint).toBe("https://api.openai.com/v1/responses");
  });

  // Final review finding 3: spec section 9 says AI is refused until the terms are accepted, and the terms gate only
  // exists while the legal pages are published. So production refuses AI on while legal is not published, in the
  // same way and with the same production test (REPLIT_DEPLOYMENT included) as the fake billing provider.
  describe("AI in production needs the legal pages published (final review finding 3)", () => {
    const aiOn = { BINHI_AI_ENABLED: "true", BINHI_OPENAI_API_KEY: KEY };
    const addresses = { BINHI_REPORT_ADDRESS: "reports@binhi.test", BINHI_COMPLAINTS_ADDRESS: "complaints@binhi.test" };

    it("refuses AI on in production while BINHI_LEGAL_PUBLISHED is false or unset, however production is detected", () => {
      for (const legal of [{}, { BINHI_LEGAL_PUBLISHED: "false" }, { BINHI_LEGAL_PUBLISHED: "" }]) {
        expect(() => loadConfig({ ...base, ...aiOn, ...legal, NODE_ENV: "production" })).toThrow(/BINHI configuration error.*BINHI_AI_ENABLED.*BINHI_LEGAL_PUBLISHED/);
      }
      expect(() => loadConfig({ ...base, ...aiOn, NODE_ENV: "development", REPLIT_DEPLOYMENT: "1" })).toThrow(/BINHI_AI_ENABLED.*BINHI_LEGAL_PUBLISHED/);
      let message = "";
      try {
        loadConfig({ ...base, ...aiOn, NODE_ENV: "production" });
      } catch (e) {
        message = String((e as Error).message);
      }
      expect(message).not.toContain(KEY);
    });

    it("does not refuse AI in production once BINHI_LEGAL_PUBLISHED is true (only the legal approval rule then decides)", () => {
      expect(aiInProductionProblem({ production: true, aiEnabled: true, legalPublished: true })).toBeNull();
      // Through loadConfig the only refusal left is the legal approval check (LEGAL_APPROVED_VERSION is null), not AI.
      let message = "";
      try {
        loadConfig({ ...base, ...aiOn, ...addresses, BINHI_LEGAL_PUBLISHED: "true", NODE_ENV: "production" });
      } catch (e) {
        message = String((e as Error).message);
      }
      expect(message).toMatch(/BINHI_LEGAL_PUBLISHED: the legal text/);
      expect(message).not.toMatch(/BINHI_AI_ENABLED/);
    });

    it("leaves production with AI off unchanged, and changes nothing outside production", () => {
      expect(loadConfig({ ...base, NODE_ENV: "production" }).aiEnabled).toBe(false);
      for (const env of ["test", "development"]) {
        const config = loadConfig({ ...base, ...aiOn, NODE_ENV: env });
        expect(config.aiEnabled, env).toBe(true);
        expect(config.legalPublished, env).toBe(false);
      }
      expect(aiInProductionProblem({ production: false, aiEnabled: true, legalPublished: false })).toBeNull();
      expect(aiInProductionProblem({ production: true, aiEnabled: false, legalPublished: false })).toBeNull();
      expect(aiInProductionProblem({ production: true, aiEnabled: true, legalPublished: false })).toMatch(/BINHI_LEGAL_PUBLISHED/);
    });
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

describe("legal, terms and purge settings (Task 7)", () => {
  const base = {
    BINHI_DATABASE_URL: "postgres://example.invalid/binhi",
    BINHI_SESSION_SECRET: "test-secret-test-secret-test-secret",
    BINHI_PUBLIC_URL: "https://binhi.test",
    NODE_ENV: "test",
  };
  const addresses = { BINHI_REPORT_ADDRESS: "reports@binhi.test", BINHI_COMPLAINTS_ADDRESS: "complaints@binhi.test" };

  it("ships off: legal not published, terms version 1, no purge, no addresses", () => {
    const config = loadConfig(base);
    expect(config.legalPublished).toBe(false);
    expect(config.termsVersion).toBe("1");
    expect(config.purgeAfterDays).toBeNull();
    expect(config.reportAddress).toBeNull();
    expect(config.complaintsAddress).toBeNull();
  });

  it("refuses to publish the legal pages while LEGAL_APPROVED_VERSION is null, even with both addresses set", () => {
    expect(LEGAL_APPROVED_VERSION).toBeNull();
    expect(() => loadConfig({ ...base, ...addresses, BINHI_LEGAL_PUBLISHED: "true" })).toThrow(/BINHI configuration error.*BINHI_LEGAL_PUBLISHED.*approved/);
    expect(() => loadConfig({ ...base, ...addresses, NODE_ENV: "production", BINHI_LEGAL_PUBLISHED: "1" })).toThrow(/BINHI_LEGAL_PUBLISHED/);
  });

  it("honours the test bypass only when NODE_ENV is test", () => {
    const on = { ...base, ...addresses, BINHI_LEGAL_PUBLISHED: "true", BINHI_LEGAL_TEST_BYPASS: "1" };
    expect(loadConfig(on).legalPublished).toBe(true);
    for (const env of ["development", "production"]) expect(() => loadConfig({ ...on, NODE_ENV: env }), env).toThrow(/BINHI_LEGAL_PUBLISHED/);
    expect(() => loadConfig({ ...on, REPLIT_DEPLOYMENT: "1" })).toThrow(/BINHI_LEGAL_PUBLISHED/);
    for (const other of ["true", "yes", "0", ""]) expect(() => loadConfig({ ...on, BINHI_LEGAL_TEST_BYPASS: other }), other).toThrow(/BINHI_LEGAL_PUBLISHED/);
  });

  it("refuses to publish when either address is unset, bypass or not", () => {
    const on = { ...base, BINHI_LEGAL_PUBLISHED: "true", BINHI_LEGAL_TEST_BYPASS: "1" };
    expect(() => loadConfig(on)).toThrow(/BINHI_REPORT_ADDRESS/);
    expect(() => loadConfig({ ...on, BINHI_REPORT_ADDRESS: "reports@binhi.test" })).toThrow(/BINHI_COMPLAINTS_ADDRESS/);
    expect(() => loadConfig({ ...on, BINHI_COMPLAINTS_ADDRESS: "complaints@binhi.test", BINHI_REPORT_ADDRESS: "  " })).toThrow(/BINHI_REPORT_ADDRESS/);
  });

  it("checks publication against the approved version exactly (the startup rule)", () => {
    const ok = { published: true, termsVersion: "3", approvedVersion: "3", bypass: false, reportAddress: "a@b.test", complaintsAddress: "c@d.test" };
    expect(legalPublicationProblems(ok)).toEqual([]);
    expect(legalPublicationProblems({ ...ok, approvedVersion: "2" }).join(" ")).toMatch(/approved/);
    expect(legalPublicationProblems({ ...ok, approvedVersion: null }).join(" ")).toMatch(/approved/);
    expect(legalPublicationProblems({ ...ok, approvedVersion: null, bypass: true })).toEqual([]);
    expect(legalPublicationProblems({ ...ok, published: false, approvedVersion: null, reportAddress: null, complaintsAddress: null })).toEqual([]);
  });

  it("reads the terms version as a short plain label and refuses anything else", () => {
    expect(loadConfig({ ...base, BINHI_TERMS_VERSION: " 2026-12 " }).termsVersion).toBe("2026-12");
    expect(loadConfig({ ...base, BINHI_TERMS_VERSION: "" }).termsVersion).toBe("1");
    for (const bad of ["a b", "x".repeat(41), "<1>", "1;2"]) expect(() => loadConfig({ ...base, BINHI_TERMS_VERSION: bad }), bad).toThrow(/BINHI_TERMS_VERSION/);
  });

  it("reads the purge period as whole days of 1 or more; unset means no purge", () => {
    expect(loadConfig({ ...base, BINHI_PURGE_AFTER_DAYS: "30" }).purgeAfterDays).toBe(30);
    expect(loadConfig({ ...base, BINHI_PURGE_AFTER_DAYS: " " }).purgeAfterDays).toBeNull();
    for (const bad of ["0", "-1", "1.5", "thirty", "999999"]) expect(() => loadConfig({ ...base, BINHI_PURGE_AFTER_DAYS: bad }), bad).toThrow(/BINHI_PURGE_AFTER_DAYS/);
  });

  it("accepts an email address or an https address for reports and complaints, and nothing else", () => {
    const c = loadConfig({ ...base, BINHI_REPORT_ADDRESS: " reports@binhi.test ", BINHI_COMPLAINTS_ADDRESS: "https://binhi.test/complaints" });
    expect(c.reportAddress).toBe("reports@binhi.test");
    expect(c.complaintsAddress).toBe("https://binhi.test/complaints");
    for (const bad of ["not an address", "http://binhi.test/x", "javascript:alert(1)", "[REPORT ADDRESS]"]) {
      expect(() => loadConfig({ ...base, BINHI_REPORT_ADDRESS: bad }), bad).toThrow(/BINHI_REPORT_ADDRESS/);
    }
  });
});

describe("configuration without any host-provided variable (independent hosting)", () => {
  const explicit = {
    NODE_ENV: "production",
    BINHI_DATABASE_URL: "postgres://binhi:pw@db:5432/binhi",
    BINHI_SESSION_SECRET: "an-explicit-secret-of-enough-length",
    BINHI_PUBLIC_URL: "https://binhi.example.com/",
    BINHI_PORT: "4100",
  };

  it("loads from BINHI_* values alone, with no Replit, DATABASE_URL, SESSION_SECRET or PORT variable", () => {
    const config = loadConfig(explicit);
    expect(config.env).toBe("production");
    expect(config.publicUrl).toBe("https://binhi.example.com");
    expect(config.port).toBe(4100);
    expect(config.serveBuiltClient).toBe(true);
    expect(config.aiEnabled).toBe(false);
    expect(config.billingEnabled).toBe(false);
    expect(config.plansEnforced).toBe(false);
    expect(config.legalPublished).toBe(false);
  });

  it("refuses to start in production without a public address rather than guessing one", () => {
    const { BINHI_PUBLIC_URL: _omit, ...rest } = explicit;
    expect(() => loadConfig(rest)).toThrow(/BINHI_PUBLIC_URL/);
  });

  it("keeps today's proxy trust when BINHI_TRUSTED_PROXY_HOPS is unset", () => {
    expect(loadConfig(explicit).trustedProxyHops).toBeNull();
    expect(loadConfig({ ...explicit, BINHI_TRUSTED_PROXY_HOPS: "" }).trustedProxyHops).toBeNull();
  });

  it("reads a whole number of trusted proxy hops from 0 to 10", () => {
    expect(loadConfig({ ...explicit, BINHI_TRUSTED_PROXY_HOPS: "0" }).trustedProxyHops).toBe(0);
    expect(loadConfig({ ...explicit, BINHI_TRUSTED_PROXY_HOPS: "1" }).trustedProxyHops).toBe(1);
    expect(loadConfig({ ...explicit, BINHI_TRUSTED_PROXY_HOPS: " 2 " }).trustedProxyHops).toBe(2);
  });

  it.each(["-1", "11", "1.5", "true", "one"])("refuses BINHI_TRUSTED_PROXY_HOPS=%s", (value) => {
    expect(() => loadConfig({ ...explicit, BINHI_TRUSTED_PROXY_HOPS: value })).toThrow(/BINHI_TRUSTED_PROXY_HOPS/);
  });
});
