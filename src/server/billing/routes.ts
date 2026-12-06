import type { FastifyInstance, FastifyRequest } from "fastify";
import type { AuthUser } from "../auth/session.js";
import type { EntitlementService } from "./entitlements.js";

interface Deps {
  requireUser: (req: FastifyRequest) => AuthUser;
  entitlements: EntitlementService;
}

/** Plan and usage for the signed-in account. No payment routes exist yet; later changes add them here. */
export function registerBillingRoutes(app: FastifyInstance, deps: Deps): void {
  app.get("/api/account/plan", async (req, reply) => {
    const user = deps.requireUser(req);
    const [{ plan, limits }, usage] = await Promise.all([deps.entitlements.limitsFor(user.id), deps.entitlements.usageFor(user.id)]);
    reply.header("Cache-Control", "no-store");
    return { plan, limits, usage };
  });
}
