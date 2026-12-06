/**
 * BINHI-ONBOARD-001: how the other web suites get past the tutorial's Welcome.
 * They press the real "Skip for Now" control, exactly as a person would; no
 * assertion in any suite was loosened and the kill switch is not used.
 *
 * The Welcome appears once per account, on Today ("/"). An account that already
 * decided (skipped, in progress or completed) shows nothing, and the helper
 * returns as soon as it can see that decision in localStorage.
 */
import type { Page } from "playwright";

export const WELCOME_NAME = "Welcome to BINHI.";

export async function dismissWelcome(page: Page, timeoutMs = 10_000): Promise<"skipped" | "not-shown"> {
  const dialog = page.getByRole("dialog", { name: WELCOME_NAME });
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await dialog.isVisible().catch(() => false)) {
      await dialog.getByRole("button", { name: "Skip for Now" }).click();
      await dialog.waitFor({ state: "hidden" });
      return "skipped";
    }
    const decided = await page
      .evaluate(() => Object.keys(localStorage).some((k) => k.startsWith("binhi.onboarding.v1:") && /"status":"(SKIPPED|COMPLETED|IN_PROGRESS)"/.test(localStorage.getItem(k) ?? "")))
      .catch(() => false);
    if (decided) return "not-shown";
    await page.waitForTimeout(100);
  }
  return "not-shown";
}
