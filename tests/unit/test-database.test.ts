import { describe, expect, it } from "vitest";
import { getTestDatabaseUrl } from "../test-database.js";

describe("test database safety", () => {
  it("never falls back to a default address: a missing variable is refused with a plain message", () => {
    // A default of 127.0.0.1:5432 used to be filled in here, which sent the tests to whatever PostgreSQL service the
    // developer machine runs. Nothing is connected to unless BINHI_TEST_DATABASE_URL is set on purpose.
    for (const env of [{}, { BINHI_TEST_DATABASE_URL: "" }, { BINHI_TEST_DATABASE_URL: "   " }]) {
      expect(() => getTestDatabaseUrl(env)).toThrow(/BINHI_TEST_DATABASE_URL is not set/);
    }
    expect(() => getTestDatabaseUrl({})).toThrow(/No default is used/);
  });

  it("does not name any port in the message, so it never points at the machine's own PostgreSQL service", () => {
    let message = "";
    try {
      getTestDatabaseUrl({});
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).not.toBe("");
    expect(message).not.toMatch(/5432/);
  });

  it("accepts a separately named disposable database", () => {
    const url = "postgres://test-user:pw@db.example:5432/binhi_e2e";
    expect(getTestDatabaseUrl({ BINHI_TEST_DATABASE_URL: url })).toBe(url);
  });

  it("rejects a target that is not clearly a test database", () => {
    expect(() => getTestDatabaseUrl({
      BINHI_TEST_DATABASE_URL: "postgres://test-user:pw@db.example:5432/binhi",
    })).toThrow(/database name must clearly identify a test\/e2e database/);
  });

  it("refuses to run destructive tests in a production runtime", () => {
    expect(() => getTestDatabaseUrl({ NODE_ENV: "production" })).toThrow(/production runtime/);
    expect(() => getTestDatabaseUrl({ REPLIT_DEPLOYMENT: "true" })).toThrow(/production runtime/);
  });

  it("rejects the workspace/app database even when its name looks like a test database", () => {
    const url = "postgres://app-user:pw@db.example:5432/binhi_test";
    expect(() => getTestDatabaseUrl({
      BINHI_TEST_DATABASE_URL: url,
      DATABASE_URL: "postgres://other-user:other-pw@db.example:5432/binhi_test",
    })).toThrow(/points to the app database configured by DATABASE_URL/);
  });

  it("treats localhost and 127.0.0.1 as the same database host", () => {
    expect(() => getTestDatabaseUrl({
      BINHI_TEST_DATABASE_URL: "postgres://tester:pw@127.0.0.1:5432/binhi_test",
      BINHI_DATABASE_URL: "postgres://app:pw@localhost/binhi_test",
    })).toThrow(/points to the app database configured by BINHI_DATABASE_URL/);
  });
});
