#!/usr/bin/env node
/**
 * Purge for deleted accounts (Task 7). Removes the content of accounts deleted more than BINHI_PURGE_AFTER_DAYS days ago
 * (see src/server/account/purge.ts for what is removed and what is kept). Does nothing while BINHI_PURGE_AFTER_DAYS is unset.
 *
 * Run it only on purpose: `npm run purge:deleted` with the same environment as the server (BINHI_DATABASE_URL and the rest).
 * It uses the built server in dist/ when it exists, otherwise the sources through tsx (`node --import tsx`).
 * Not scheduled anywhere. The privacy draft keeps saying "marked deleted, not erased" until the founder has run this and a
 * person has checked a real deletion.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const built = path.join(root, "dist", "server", "account", "purge.js");
const base = existsSync(built) ? path.join(root, "dist", "server") : path.join(root, "src", "server");
const load = (rel) => import(pathToFileURL(path.join(base, rel)).href);

const { loadConfig } = await load("config.js");
const config = loadConfig(process.env);
if (config.purgeAfterDays == null) {
  console.log("BINHI_PURGE_AFTER_DAYS is not set; nothing was purged.");
  process.exit(0);
}

const { createDb } = await load("db/client.js");
const { DiskStorage, PostgresBlobStorage } = await load("assets/storage.js");
const { purgeDeletedAccounts } = await load("account/purge.js");

const { db, sql } = createDb(config.databaseUrl);
try {
  const storage = config.mediaStorage === "disk" ? new DiskStorage(config.mediaDir) : new PostgresBlobStorage(db);
  const { accounts } = await purgeDeletedAccounts(db, { olderThanDays: config.purgeAfterDays, storage });
  console.log(`Purged ${accounts} deleted account${accounts === 1 ? "" : "s"} older than ${config.purgeAfterDays} days.`);
} finally {
  await sql.end();
}
