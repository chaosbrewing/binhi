import { describe, expect, it } from "vitest";
import { assertMigrationsAllowed, productionConfirmed } from "../../src/server/db/migrate.js";
import { checkMigrationFiles, inspectMigrationSql } from "../../scripts/check-migration-compat.mjs";

describe("migration environment guard", () => {
  it("allows local and development migration runs", () => {
    expect(() => assertMigrationsAllowed({ NODE_ENV: "development" })).not.toThrow();
    expect(() => assertMigrationsAllowed({ NODE_ENV: "test" })).not.toThrow();
  });

  it("rejects production migration runs that were not deliberately confirmed", () => {
    expect(() => assertMigrationsAllowed({ NODE_ENV: "production" })).toThrow(/--confirm-production/);
    expect(() => assertMigrationsAllowed({ NODE_ENV: "production" }, { confirmProduction: false })).toThrow(/--confirm-production/);
  });

  it("allows a production migration run only when it is deliberately confirmed", () => {
    expect(() => assertMigrationsAllowed({ NODE_ENV: "production" }, { confirmProduction: true })).not.toThrow();
  });

  it("always refuses on a Replit deployment, where Replit Publish manages the production schema", () => {
    expect(() => assertMigrationsAllowed({ REPLIT_DEPLOYMENT: "1" })).toThrow("Replit Publish manages the production schema");
    expect(() => assertMigrationsAllowed({ NODE_ENV: "production", REPLIT_DEPLOYMENT: "1" }, { confirmProduction: true })).toThrow(
      "Replit Publish manages the production schema",
    );
  });

  it("reads the confirmation only from the exact command-line flag", () => {
    expect(productionConfirmed(["node", "migrate.js", "--confirm-production"])).toBe(true);
    expect(productionConfirmed(["node", "migrate.js"])).toBe(false);
    expect(productionConfirmed(["node", "migrate.js", "--confirm-prod"])).toBe(false);
  });
});

describe("migration compatibility check", () => {
  it("scans only incremental migrations and requires a reviewed annotation for flagged SQL", async () => {
    const results = await checkMigrationFiles();
    expect(results.map((r) => r.file)).toEqual(["0001_binhi_creative_studio.sql", "0002_nervous_carlie_cooper.sql", "0003_awesome_the_enforcers.sql", "0004_binhi_template_library.sql", "0005_binhi_plans.sql", "0006_binhi_ai_usage.sql", "0007_binhi_billing_events.sql", "0008_binhi_terms.sql", "0009_binhi_email_verified.sql", "0010_binhi_project_revisions.sql"]);
    for (const result of results) {
      // Foreign keys on brand-new tables are flagged by the generic rule; the migration carries a reasoned review marker.
      expect(result.findings.length === 0 || result.reviewed).toBe(true);
    }
  });

  it.each([
    ["ALTER TABLE binhi_sites DROP COLUMN slug;", "drop"],
    ["ALTER TABLE binhi_sites RENAME COLUMN slug TO handle;", "rename"],
    ["ALTER TABLE binhi_sites ALTER COLUMN slug SET NOT NULL;", "alter-column"],
    ["ALTER TABLE binhi_sites ADD COLUMN handle text NOT NULL;", "required-column-without-default"],
    ["CREATE UNIQUE INDEX binhi_sites_handle_idx ON binhi_sites (handle);", "unique"],
    ["ALTER TABLE binhi_sites ADD CONSTRAINT valid_slug CHECK (length(slug) > 0);", "new-constraint"],
    ["DELETE FROM binhi_sites;", "data-removal"],
  ])("flags risky SQL: %s", (sql, rule) => {
    expect(inspectMigrationSql(sql).map((finding) => finding.name)).toContain(rule);
  });

  it("ignores risky-looking text in SQL comments", () => {
    expect(inspectMigrationSql("-- DROP TABLE binhi_sites;\nCREATE INDEX binhi_sites_name_idx ON binhi_sites (name);"))
      .toEqual([]);
  });

  it("does not flag a required added column that has a database default", () => {
    expect(inspectMigrationSql(
      "ALTER TABLE binhi_sites ADD COLUMN handle text NOT NULL DEFAULT '';",
    )).toEqual([]);
    expect(inspectMigrationSql(
      "ALTER TABLE binhi_sites ADD COLUMN handle text DEFAULT '' NOT NULL;",
    )).toEqual([]);
  });
});
