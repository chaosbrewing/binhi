import { and, eq, isNull } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { users } from "../db/schema.js";
import type { Config } from "../config.js";
import { HttpError } from "../security/errors.js";

/** Plain sentence for the 403 the AI and checkout routes send while the current terms are not accepted. */
export const TERMS_REQUIRED_MESSAGE = "Accept the current terms before continuing.";

export function termsRequiredError(): HttpError {
  return new HttpError(403, "TERMS_REQUIRED", TERMS_REQUIRED_MESSAGE);
}

/**
 * Terms acceptance (Task 7). While BINHI_LEGAL_PUBLISHED is false nothing here reads or writes the database and every
 * account counts as not required. While it is true, an account is required to accept whenever its stored version
 * differs from BINHI_TERMS_VERSION, which covers Google and Apple accounts and accounts created before the pages.
 *
 * Accepting writes two columns on the account row and nothing else: it never creates a subscription or calls billing.
 */
export class TermsService {
  constructor(
    private readonly db: Db,
    private readonly config: Pick<Config, "legalPublished" | "termsVersion">,
  ) {}

  get published(): boolean {
    return this.config.legalPublished === true;
  }

  get currentVersion(): string {
    return this.config.termsVersion ?? "1";
  }

  async required(userId: string): Promise<boolean> {
    if (!this.published) return false;
    const rows = await this.db.select({ v: users.termsVersion }).from(users).where(eq(users.id, userId)).limit(1);
    return (rows[0]?.v ?? null) !== this.currentVersion;
  }

  /** Records acceptance of `version`, which must be the current one. Returns false when nothing was recorded (wrong version, or no live account row). */
  async accept(userId: string, version: string): Promise<boolean> {
    if (!this.published || version !== this.currentVersion) return false;
    const updated = await this.db.update(users).set({ termsVersion: version, termsAcceptedAt: new Date() }).where(and(eq(users.id, userId), isNull(users.deletedAt))).returning({ id: users.id });
    return updated.length > 0;
  }
}
