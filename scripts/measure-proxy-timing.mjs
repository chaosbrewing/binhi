#!/usr/bin/env node
/**
 * Launch blocker (d): find how long one request may take on the published site before the host's proxy cuts it.
 *   BINHI_TIMING_CHECK_TOKEN=... node scripts/measure-proxy-timing.mjs https://your-binhi.replit.app [--seconds 5,30,60,75,90]
 * The site must have the same BINHI_TIMING_CHECK_TOKEN set as a secret, or every wait answers 404.
 * Each wait asks the server to send nothing for N seconds, the way an AI draft does, then answer. One wait at a time.
 * A wait counts as passed only if it answered 200 after about N seconds. Exit code 1 if any wait up to 70 seconds
 * failed (BINHI's own AI request limit is 70 seconds), 2 on a usage or setup error.
 * The token is read from the environment only, never from the command line, and is never printed.
 */
const args = process.argv.slice(2);
const usage = "Usage: BINHI_TIMING_CHECK_TOKEN=... node scripts/measure-proxy-timing.mjs <https url> [--seconds 5,30,60,75,90]";
const base = args.find((a) => !a.startsWith("--"))?.replace(/\/$/, "");
const token = (process.env.BINHI_TIMING_CHECK_TOKEN ?? "").trim();
const listAt = args.indexOf("--seconds");
const seconds = (listAt >= 0 ? args[listAt + 1] ?? "" : "5,15,30,45,60,70,80,100").split(",").map((s) => Number(s.trim()));
if (!base || !token || seconds.some((s) => !Number.isInteger(s) || s < 1 || s > 120)) {
  console.error(usage);
  process.exit(2);
}
const AI_LIMIT_SECONDS = 70;
const rows = [];
for (const s of seconds) {
  const started = Date.now();
  let status = "no answer";
  let note = "";
  try {
    // Node's fetch waits up to 300 seconds for the answer's headers, longer than any wait asked here.
    const res = await fetch(`${base}/api/diag/wait?seconds=${s}`, { headers: { authorization: `Bearer ${token}` } });
    status = String(res.status);
    const text = await res.text();
    if (res.status === 200) {
      const body = JSON.parse(text);
      note = `server waited ${(body.waitedMs / 1000).toFixed(1)}s; X-Forwarded-For entries: ${body.forwardedHops}`;
    } else if (res.status === 404) {
      note = "the check is off on this site, or the token does not match";
    } else {
      note = text.slice(0, 120).replace(/\s+/g, " ");
    }
  } catch (e) {
    note = `connection failed: ${e instanceof Error ? (e.cause?.code ?? e.message) : String(e)}`;
  }
  const took = (Date.now() - started) / 1000;
  const passed = status === "200" && took >= s - 1;
  rows.push({ s, took, status, passed, note });
  console.log(`${passed ? "PASS" : "FAIL"}  asked ${String(s).padStart(3)}s  took ${took.toFixed(1).padStart(6)}s  status ${status}  ${note}`);
  if (status === "404") break;
}
const failedWithinLimit = rows.filter((r) => !r.passed && r.s <= AI_LIMIT_SECONDS);
const longestPassed = Math.max(0, ...rows.filter((r) => r.passed).map((r) => r.s));
console.log(`\nLongest wait that passed: ${longestPassed}s. BINHI's AI request limit: ${AI_LIMIT_SECONDS}s.`);
if (rows.some((r) => r.status === "404")) {
  console.log("\nNothing measured: set the same BINHI_TIMING_CHECK_TOKEN on the site and here, then run again.");
  process.exit(1);
}
console.log(failedWithinLimit.length ? `Blocker (d) NOT cleared: a wait of ${AI_LIMIT_SECONDS}s or less failed.` : longestPassed >= AI_LIMIT_SECONDS ? `Blocker (d) cleared for this run: waits up to ${AI_LIMIT_SECONDS}s passed.` : `Not enough waits to decide: include ${AI_LIMIT_SECONDS} in --seconds.`);
process.exit(failedWithinLimit.length ? 1 : 0);
