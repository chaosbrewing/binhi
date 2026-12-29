import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema.js";

export function createDb(connectionString: string) {
  const sql = postgres(connectionString, { max: 10, onnotice: () => {} });
  const db = drizzle(sql, { schema });
  return { db, sql };
}
export type Db = ReturnType<typeof createDb>["db"];
/** An open transaction, for work that several services must commit together. */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type Sql = ReturnType<typeof createDb>["sql"];

export { schema };
