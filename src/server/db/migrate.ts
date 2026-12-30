import path from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadDotenv } from "dotenv";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { resolveHostDefaults } from "../config.js";

const here = path.dirname(fileURLToPath(import.meta.url));
export const MIGRATIONS_FOLDER = path.resolve(here, "..", "..", "..", "migrations");

export interface MigrationRunOptions {
  /** True only when the operator passed --confirm-production to the migration command. */
  confirmProduction?: boolean;
}

/** The exact flag an operator passes to migrate a production database on purpose. */
export const CONFIRM_PRODUCTION_FLAG = "--confirm-production";

export function productionConfirmed(argv: readonly string[]): boolean {
  return argv.slice(2).includes(CONFIRM_PRODUCTION_FLAG);
}

/**
 * Production schema changes are a deliberate, separate step, never a side effect of starting the app.
 * - On a Replit deployment, Replit Publish manages the production schema, so migrations are always refused there.
 * - Anywhere else, a production run is allowed only through the migration command with --confirm-production.
 */
export function assertMigrationsAllowed(env: NodeJS.ProcessEnv = process.env, options: MigrationRunOptions = {}): void {
  if (env.REPLIT_DEPLOYMENT) {
    throw new Error("Refusing to run BINHI migrations on a Replit deployment; Replit Publish manages the production schema.");
  }
  if (env.NODE_ENV === "production" && options.confirmProduction !== true) {
    throw new Error(`Refusing to run BINHI migrations in production without ${CONFIRM_PRODUCTION_FLAG}; production schema changes are a deliberate, separate step.`);
  }
}

export async function runMigrations(connectionString: string, options: MigrationRunOptions = {}): Promise<void> {
  assertMigrationsAllowed(process.env, options);
  const sql = postgres(connectionString, { max: 1, onnotice: () => {} });
  try {
    await migrate(drizzle(sql), { migrationsFolder: MIGRATIONS_FOLDER, migrationsTable: "binhi_migrations" });
  } finally {
    await sql.end();
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  loadDotenv({ path: path.resolve(here, "..", "..", "..", ".env") });
  const env = resolveHostDefaults(process.env);
  const url = env.BINHI_DATABASE_URL;
  if (!url) {
    console.error("BINHI_DATABASE_URL (or DATABASE_URL) is required");
    process.exit(1);
  }
  runMigrations(url, { confirmProduction: productionConfirmed(process.argv) }).then(
    () => console.log("BINHI migrations applied."),
    (e) => {
      console.error(e);
      process.exit(1);
    },
  );
}
