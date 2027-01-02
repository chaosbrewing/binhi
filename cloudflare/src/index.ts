// Cloudflare front door for BINHI.
//
// Every request reaches this Worker, which hands it to one Durable Object, which owns one BINHI
// container (the image built from ../Dockerfile, unchanged). BINHI itself does not know it is on
// Cloudflare: it sees an ordinary reverse proxy one hop away.
//
// One instance on purpose: BINHI's sign-in rate limiter lives in the process's memory.
import { DurableObject } from "cloudflare:workers";
import { APP_PORT, containerEnv, forwardedRequest, idleTimeoutMs, type Settings } from "./forward";

const INSTANCE_NAME = "binhi";
const READY_ATTEMPTS = 150; // x 200 ms = 30 s
const READY_WAIT_MS = 200;

export class BinhiApp extends DurableObject<Env> {
  private starting: Promise<void> | undefined;
  private monitoring: Promise<void> | undefined;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const container = ctx.container;
    if (container?.running) {
      // After the Durable Object restarts, restore the timeout and the exit watch.
      void ctx.blockConcurrencyWhile(() => this.applyIdleTimeout());
      this.observeExit();
    }
  }

  async fetch(request: Request): Promise<Response> {
    try {
      // Concurrent requests share one start; a failed start is retried by the next request.
      this.starting ??= this.startAndWait().finally(() => {
        this.starting = undefined;
      });
      await this.starting;
    } catch (error) {
      console.error("BINHI container did not become ready:", error instanceof Error ? error.message : error);
      return new Response("BINHI is starting. Please try again in a moment.", {
        status: 503,
        headers: { "content-type": "text/plain; charset=utf-8", "retry-after": "5", "cache-control": "no-store" },
      });
    }
    return this.ctx.container!.getTcpPort(APP_PORT).fetch(request);
  }

  private async applyIdleTimeout(): Promise<void> {
    const ms = idleTimeoutMs((this.env as Settings).BINHI_IDLE_MINUTES);
    if (ms !== null) await this.ctx.container!.setInactivityTimeout(ms);
  }

  private async startAndWait(): Promise<void> {
    const container = this.ctx.container;
    if (!container) throw new Error("No container is configured for this Durable Object.");
    if (!container.running) {
      const settings = this.env as Settings;
      container.start({
        image: container.images.app,
        instance: settings.BINHI_INSTANCE || "basic",
        // PostgreSQL is not HTTP, so it cannot go through an outbound intercept.
        enableInternet: true,
        env: containerEnv(settings),
      } as Parameters<typeof container.start>[0]);
    }
    this.observeExit();
    await this.applyIdleTimeout();

    const port = container.getTcpPort(APP_PORT);
    let lastError: unknown;
    for (let attempt = 0; attempt < READY_ATTEMPTS; attempt++) {
      try {
        // /api/live answers as soon as the process is up; /api/health also needs the database
        // and stays BINHI's own readiness signal for monitoring.
        const response = await port.fetch("http://container/api/live", { signal: AbortSignal.timeout(1000) });
        await response.body?.cancel();
        if (!response.ok) throw new Error(`Liveness check returned ${response.status}`);
        return;
      } catch (error) {
        lastError = error;
        await scheduler.wait(READY_WAIT_MS);
      }
    }
    throw new Error(`Container did not answer on port ${APP_PORT}`, { cause: lastError });
  }

  private observeExit(): void {
    if (this.monitoring) return;
    this.monitoring = this.ctx
      .container!.monitor()
      .then(() => console.log("BINHI container exited cleanly"))
      .catch((error: unknown) => console.error("BINHI container failed:", error instanceof Error ? error.message : error))
      .finally(() => {
        this.monitoring = undefined;
      });
    this.ctx.waitUntil(this.monitoring);
  }
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return env.BINHI_APP.getByName(INSTANCE_NAME).fetch(forwardedRequest(request));
  },
} satisfies ExportedHandler<Env>;
