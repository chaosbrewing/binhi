import { createHash, timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { HttpError } from "../security/errors.js";

/** The longest wait the check will do. Long enough to see past BINHI's own 70-second AI request limit. */
export const MAX_WAIT_SECONDS = 120;
/** Waits allowed at the same time, across the whole app, so the check cannot be used to hold many connections open. */
export const MAX_CONCURRENT_WAITS = 2;

interface Deps {
  /** The secret from BINHI_TIMING_CHECK_TOKEN. Null: the route is not registered at all. */
  token: string | null;
  /** Counts only: never the token, an address or a header. */
  log: (message: string) => void;
}

const digest = (v: string) => createHash("sha256").update(v).digest();

/** True only for `Authorization: Bearer <token>` with exactly the configured token, compared in constant time. */
function authorised(req: FastifyRequest, expected: Buffer): boolean {
  const header = req.headers.authorization;
  if (typeof header !== "string" || !header.startsWith("Bearer ")) return false;
  return timingSafeEqual(digest(header.slice("Bearer ".length)), expected);
}

/**
 * Launch blocker (d): how long can one request take on the host (Replit Autoscale) before its proxy cuts it?
 * An AI draft can take up to 70 seconds and sends nothing while it waits, so this route does the same: it waits
 * the number of seconds asked, sends nothing meanwhile, then answers with how long it waited. A request cut by the
 * proxy shows up as a 502, 503 or 504, or a dropped connection, at the client (scripts/measure-proxy-timing.mjs).
 *
 * Off unless BINHI_TIMING_CHECK_TOKEN is set: without it the route does not exist (404). With it, a request without
 * the exact token also gets 404, so the route's existence is not revealed. It reads and writes nothing, and it also
 * reports how many addresses arrived in X-Forwarded-For (a count, never the addresses) for the trustProxy question.
 * Remove the secret after measuring.
 */
export function registerTimingCheck(app: FastifyInstance, deps: Deps): void {
  if (!deps.token) return;
  const expected = digest(deps.token);
  let running = 0;
  app.get("/api/diag/wait", async (req, reply) => {
    if (!authorised(req, expected)) throw new HttpError(404, "NOT_FOUND", "Not found");
    const raw = (req.query as Record<string, unknown>).seconds;
    const seconds = typeof raw === "string" && /^\d{1,3}$/.test(raw) ? Number(raw) : NaN;
    if (!(seconds >= 1 && seconds <= MAX_WAIT_SECONDS)) {
      throw new HttpError(400, "BAD_SECONDS", `seconds must be a whole number from 1 to ${MAX_WAIT_SECONDS}`);
    }
    if (running >= MAX_CONCURRENT_WAITS) throw new HttpError(429, "BUSY", "Another timing check is running. Try again when it ends.");
    running += 1;
    const started = Date.now();
    try {
      const completed = await new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => { reply.raw.off("close", onClose); resolve(true); }, seconds * 1000);
        // The response closed before anything was written: the client or the proxy gave up. Stop and free the slot.
        const onClose = () => { if (!reply.raw.writableEnded) { clearTimeout(timer); resolve(false); } };
        reply.raw.on("close", onClose);
      });
      const waitedMs = Date.now() - started;
      deps.log(`timing check: asked ${seconds}s, ${completed ? "answered" : "connection closed"} after ${Math.round(waitedMs / 1000)}s`);
      const xff = req.headers["x-forwarded-for"];
      const forwardedHops = (Array.isArray(xff) ? xff.join(",") : xff ?? "").split(",").filter((p) => p.trim() !== "").length;
      reply.header("Cache-Control", "no-store");
      return { askedSeconds: seconds, waitedMs, forwardedHops };
    } finally {
      running -= 1;
    }
  });
}
