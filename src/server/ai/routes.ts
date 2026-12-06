import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { AuthUser } from "../auth/session.js";
import type { Config } from "../config.js";
import type { EntitlementService } from "../billing/entitlements.js";
import type { ProjectService } from "../creative/projects.js";
import { HttpError, badRequest } from "../security/errors.js";
import { DraftError, MAX_SENTENCE, runDraft, type DraftErrorCode } from "../../core/ai/draft.js";
import { DESIGN_TEMPLATES } from "../../core/templates/library/catalog/designs/index.js";
import type { PlanId } from "../../core/plans.js";
import { serverOpenAiModel } from "./openai.js";
import { AiUsageService, type AiGroup } from "./usage.js";
import { termsRequiredError, type TermsService } from "../account/terms.js";

/** The whole request, both OpenAI calls included, is cut at this point. Each call has its own 30 s limit. */
export const REQUEST_TIMEOUT_MS = 70_000;

interface Deps {
  requireUser: (req: FastifyRequest) => AuthUser;
  config: Pick<Config, "aiEnabled" | "openAiKey" | "aiFreeDaily" | "aiPaidDaily" | "aiEndpoint">;
  entitlements: EntitlementService;
  projects: ProjectService;
  usage: AiUsageService;
  /** Terms acceptance (Task 7). Optional so the desktop, which has no terms, keeps compiling; absent means never required. */
  terms?: Pick<TermsService, "required">;
  /** Counts, ids and outcomes only: never the key, the sentence, the answers or an email. */
  log: (message: string) => void;
  /** Test seams. Production uses the global fetch and the fixed limit. */
  fetchImpl?: typeof fetch;
  requestTimeoutMs?: number;
}

// Plain sentences for people. These are product messages, not legal text.
const EMPTY = "Add what you want to create before drafting.";
const TOO_LONG = `Keep the description to ${MAX_SENTENCE} characters or fewer to draft with AI.`;
const ALLOWANCE = "You have used all of today's AI drafts. You can draft again after midnight UTC.";
const CAP_FREE = "AI drafting has reached its daily limit for free accounts. Try again after midnight UTC.";
const CAP_PAID = "AI drafting has reached a daily limit on our side. This is our limit, not your plan's. Try again after midnight UTC.";
const OUR_SIDE = "AI drafting is not working on our side right now. Try again later.";
const FAILURES: Record<DraftErrorCode, string> = {
  offline: "BINHI could not reach OpenAI. Try again later.",
  "bad-key": OUR_SIDE,
  "no-credit": OUR_SIDE,
  "rate-limit": "OpenAI is getting too many requests. Wait a minute and try again.",
  busy: "OpenAI is busy or having trouble. Try again later.",
  rejected: OUR_SIDE,
  declined: "OpenAI declined to write this one. Try describing it differently.",
  truncated: "The answer from OpenAI was cut off. Try a shorter description.",
  invalid: "BINHI could not use the answer from OpenAI. Try again.",
  timeout: "OpenAI took too long to answer. Try again.",
  cancelled: "The draft was cancelled.",
};
const failed = (message: string) => new HttpError(502, "AI_FAILED", `${message} Nothing was created.`);

const groupOf = (plan: PlanId): AiGroup => (plan === "plus" || plan === "pro" ? "paid" : "free");

const Body = z.object({ sentence: z.string({ required_error: EMPTY, invalid_type_error: EMPTY }) });

/** AI drafting on the server (Task 5). Off unless BINHI_AI_ENABLED is true. */
export function registerAiRoutes(app: FastifyInstance, deps: Deps): void {
  const { config } = deps;
  const enabled = () => config.aiEnabled === true && !!config.openAiKey && !!config.aiEndpoint;

  app.get("/api/ai/status", async (req, reply) => {
    const user = deps.requireUser(req);
    reply.header("Cache-Control", "no-store");
    const { plan, limits } = await deps.entitlements.limitsFor(user.id);
    // Off: the usage table is not read at all, so nothing changes for anyone while the feature ships off.
    if (!enabled()) return { enabled: false, plan, used: 0, limit: 0 };
    return { enabled: true, plan, used: await deps.usage.usedToday(user.id, new Date()), limit: limits.aiDraftsPerDay };
  });

  app.post("/api/ai/drafts", { bodyLimit: 16 * 1024 }, async (req, reply) => {
    if (!enabled()) throw new HttpError(403, "AI_DISABLED", "AI drafting is not available.");
    const user = deps.requireUser(req);
    // Before anything is read or reserved: with the legal pages published, the current terms must be accepted first.
    if (deps.terms && (await deps.terms.required(user.id))) throw termsRequiredError();
    const parsed = Body.safeParse(req.body ?? {});
    if (!parsed.success) throw badRequest(EMPTY);
    const sentence = parsed.data.sentence.trim();
    if (!sentence) throw badRequest(EMPTY);
    if (sentence.length > MAX_SENTENCE) throw badRequest(TOO_LONG);

    const { plan, limits } = await deps.entitlements.limitsFor(user.id);
    // A draft becomes a project; if the account cannot hold another, say so before anything is spent.
    if ((await deps.entitlements.usageFor(user.id)).projects >= limits.maxProjects) throw badRequest(`You can have up to ${limits.maxProjects} projects`);

    // Listen for the browser leaving from here on, so a disconnect while waiting for the reservation also counts.
    const browser = new AbortController();
    const onClose = () => {
      if (!reply.raw.writableFinished) browser.abort();
    };
    reply.raw.on("close", onClose);

    try {
      const group = groupOf(plan);
      const now = new Date();
      const reserved = await deps.usage.reserve({ userId: user.id, group, accountLimit: limits.aiDraftsPerDay, groupCap: group === "paid" ? config.aiPaidDaily ?? 300 : config.aiFreeDaily ?? 100, now });
      if (!reserved.ok) {
        deps.log(`ai draft refused: ${reserved.reason === "account" ? "allowance used" : `${group} cap reached`}`);
        if (reserved.reason === "account") throw new HttpError(429, "AI_ALLOWANCE", ALLOWANCE);
        throw new HttpError(429, "AI_CAP", group === "paid" ? CAP_PAID : CAP_FREE);
      }
      const usageId = reserved.usageId;

      const deadline = AbortSignal.timeout(deps.requestTimeoutMs ?? REQUEST_TIMEOUT_MS);
      const signal = AbortSignal.any([browser.signal, deadline]);
      let called = false;
      let inputTokens = 0;
      let outputTokens = 0;
      const fetchImpl = deps.fetchImpl ?? fetch;
      const model = serverOpenAiModel({
        key: config.openAiKey!,
        endpoint: config.aiEndpoint!,
        fetchImpl: ((input, init) => {
          called = true;
          return fetchImpl(input, init);
        }) as typeof fetch,
        onUsage: (u) => {
          inputTokens += u.inputTokens;
          outputTokens += u.outputTokens;
        },
      });

      let projectId: string;
      try {
        const draft = await runDraft(sentence, model, signal);
        if (signal.aborted) throw new DraftError("cancelled", "The draft was cancelled");
        const templateId = `tpl.design.${draft.designKey}`;
        const version = DESIGN_TEMPLATES.find((t) => t.id === templateId)?.version ?? null;
        projectId = (await deps.projects.create(user.id, { kind: "design", name: draft.title, document: draft.document, source: { templateId, version } }, req.ip)).id;
      } catch (e) {
        const code: DraftErrorCode | "error" = browser.signal.aborted ? "cancelled" : deadline.aborted ? "timeout" : e instanceof DraftError ? e.code : "error";
        if (!called) {
          await deps.usage.release(usageId);
          deps.log(`ai draft ${usageId}: ${code}, released (OpenAI not called)`);
        } else {
          await deps.usage.finish(usageId, { outcome: code === "cancelled" ? "cancelled" : "failed", inputTokens, outputTokens });
          // The error's own text could quote the draft, so only its code, status or kind is kept.
          const detail = e instanceof DraftError && e.status ? ` (HTTP ${e.status})` : e instanceof DraftError ? "" : ` (${e instanceof Error ? e.name : typeof e})`;
          deps.log(`ai draft ${usageId}: ${code}${detail}, ${inputTokens} input and ${outputTokens} output tokens`);
        }
        if (e instanceof HttpError && !browser.signal.aborted && !deadline.aborted) throw e;
        throw failed(code === "error" ? "BINHI could not create the draft." : FAILURES[code]);
      }

      await deps.usage.finish(usageId, { outcome: "ok", inputTokens, outputTokens, projectId });
      deps.log(`ai draft ${usageId}: ok, ${inputTokens} input and ${outputTokens} output tokens`);
      const used = await deps.usage.usedToday(user.id, now);
      reply.status(201);
      return { projectId, remaining: Math.max(0, limits.aiDraftsPerDay - used) };
    } finally {
      reply.raw.off("close", onClose);
    }
  });
}
