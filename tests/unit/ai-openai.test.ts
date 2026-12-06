/**
 * The server's OpenAI adapter (Task 5). Adapted from the desktop test at 4334cc6
 * (tests/unit/ai-openai.test.ts): the same request shape and error mapping, run
 * against the web adapter `serverOpenAiModel`. Most cases use a stub `fetchImpl`;
 * redirects, time limits and cancelling use a real loopback server so the
 * platform's own fetch behaviour is what is tested. No real key, no real call.
 */
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { DraftError, eligibleDesigns, runDraft, type DraftErrorCode } from "../../src/core/ai/draft.js";
import { OPENAI_MODEL, OPENAI_URL, resolveEndpoint, serverOpenAiModel } from "../../src/server/ai/openai.js";

const KEY = "sk-test-MARKER-0000000000000000";
const SENTENCE = "a quote about patience";

interface Reply {
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
  delayMs?: number;
}
interface StubCall {
  url: string;
  init: RequestInit;
  body: any;
}

/** A fetch that never touches the network: it records each call and answers from the list. */
function stub(replies: Reply[]) {
  const calls: StubCall[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {}, body: init?.body ? JSON.parse(String(init.body)) : null });
    const r = replies[calls.length - 1] ?? replies[replies.length - 1]!;
    return new Response(typeof r.body === "string" ? r.body : JSON.stringify(r.body ?? {}), { status: r.status ?? 200, headers: { "content-type": "application/json", ...r.headers } });
  }) as typeof fetch;
  return { fetchImpl, calls };
}

const servers: Server[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) {
    s.closeAllConnections();
    s.close();
  }
});

/** A local stand-in for the OpenAI Responses endpoint, for the cases that need real sockets. */
async function fake(replies: Reply[]) {
  const seen: { path: string; headers: IncomingHttpHeaders }[] = [];
  const server = createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      seen.push({ path: req.url!, headers: req.headers });
      const r = replies[seen.length - 1] ?? replies[replies.length - 1]!;
      setTimeout(() => {
        if (res.destroyed) return;
        res.writeHead(r.status ?? 200, { "content-type": "application/json", ...r.headers });
        res.end(typeof r.body === "string" ? r.body : JSON.stringify(r.body ?? {}));
      }, r.delayMs ?? 0);
    });
  });
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/responses`, seen };
}

const says = (value: unknown, usage = { input_tokens: 11, output_tokens: 7 }): Reply => ({
  body: { status: "completed", usage, output: [{ type: "reasoning" }, { type: "message", content: [{ type: "output_text", text: typeof value === "string" ? value : JSON.stringify(value) }] }] },
});
const choice = says({ design: "quote-card" });
const written = (over: object = {}) => says({ title: "Patience", texts: [{ index: 2, text: "Patience wins." }], colors: { primary: "#0b3d2e", accent: "#7c2d12", ink: "#111111", paper: "#ffffff" }, ...over });

const runStub = (fetchImpl: typeof fetch, signal = new AbortController().signal) => runDraft(SENTENCE, serverOpenAiModel({ key: KEY, endpoint: OPENAI_URL, fetchImpl }), signal);
const runReal = (url: string, extra: { callTimeoutMs?: number; signal?: AbortSignal } = {}) =>
  runDraft(SENTENCE, serverOpenAiModel({ key: KEY, endpoint: url, callTimeoutMs: extra.callTimeoutMs }), extra.signal ?? new AbortController().signal);

const failure = async (p: Promise<unknown>) => {
  const e = await p.then(
    () => null,
    (x: unknown) => x,
  );
  if (!(e instanceof DraftError)) throw new Error(`expected a DraftError, got ${String(e)}`);
  expect(`${e.message} ${e.stack} ${JSON.stringify(e)}`).not.toContain(KEY);
  expect(`${e.message} ${e.stack}`).not.toContain("MARKER");
  return e;
};

describe("what is sent to OpenAI", () => {
  it("sends two requests per draft: POST, bearer key, no redirects, the fixed model, nothing stored", async () => {
    const s = stub([choice, written()]);
    await runStub(s.fetchImpl);
    expect(s.calls).toHaveLength(2);
    for (const { url, init, body } of s.calls) {
      expect(url).toBe("https://api.openai.com/v1/responses");
      expect(init.method).toBe("POST");
      expect(init.redirect).toBe("error");
      expect(init.signal).toBeInstanceOf(AbortSignal);
      expect((init.headers as Record<string, string>).authorization).toBe(`Bearer ${KEY}`);
      expect(Object.keys(body).sort()).toEqual(["input", "max_output_tokens", "model", "reasoning", "store", "text"]);
      expect(body).toMatchObject({ model: "gpt-6-luna", store: false, reasoning: { effort: "low" }, max_output_tokens: 4000, text: { format: { type: "json_schema", strict: true } } });
      expect(JSON.stringify(body)).not.toContain(KEY);
    }
    expect(OPENAI_MODEL).toBe("gpt-6-luna");
  });

  it("asks for a choice among the offered designs only, then sends only the sentence and that design's words", async () => {
    const s = stub([choice, written()]);
    await runStub(s.fetchImpl);
    const [first, second] = s.calls.map((c) => c.body);
    expect(first.text.format.schema.properties.design.enum).toEqual(eligibleDesigns().map((d) => d.key));
    expect(JSON.parse(first.input[1].content)).toEqual({ description: SENTENCE, designs: eligibleDesigns() });
    const sent = JSON.parse(second.input[1].content);
    expect(Object.keys(sent).sort()).toEqual(["description", "layers"]);
    expect(sent.layers.map((l: { index: number }) => l.index)).toEqual([2, 4, 5]);
    for (const body of [first, second]) {
      expect(body.input.map((m: { role: string }) => m.role)).toEqual(["system", "user"]);
      expect(body.input[0].content).toMatch(/never invent/i);
      expect(body.input[0].content).toContain("[date]");
      expect(body.input[0].content).toMatch(/language of the description/i);
    }
  });

  it("closes every object in both schemas and requires all of its properties", async () => {
    const s = stub([choice, written()]);
    await runStub(s.fetchImpl);
    let objects = 0;
    const walk = (node: any) => {
      if (!node || typeof node !== "object") return;
      if (node.type === "object") {
        objects += 1;
        expect(node.additionalProperties).toBe(false);
        expect([...node.required].sort()).toEqual(Object.keys(node.properties).sort());
      }
      Object.values(node).forEach(walk);
    };
    s.calls.forEach((c) => walk(c.body.text.format.schema));
    expect(objects).toBe(4);
  });
});

describe("what comes back", () => {
  it("produces a draft from a good answer and reports token counts per step", async () => {
    const s = stub([choice, written()]);
    const usage: unknown[] = [];
    const r = await runDraft(SENTENCE, serverOpenAiModel({ key: KEY, endpoint: OPENAI_URL, fetchImpl: s.fetchImpl, onUsage: (u) => usage.push(u) }), new AbortController().signal);
    expect(r).toMatchObject({ designKey: "quote-card", title: "Patience", aiColors: true, gaps: 2 });
    expect(usage).toEqual([
      { step: "choose", inputTokens: 11, outputTokens: 7 },
      { step: "write", inputTokens: 11, outputTokens: 7 },
    ]);
  });

  it("reports the tokens of a refused answer too, since OpenAI may bill them", async () => {
    const usage: unknown[] = [];
    const s = stub([{ status: 400, body: { error: { code: "x" }, usage: { input_tokens: 3, output_tokens: 0 } } }]);
    await failure(runDraft(SENTENCE, serverOpenAiModel({ key: KEY, endpoint: OPENAI_URL, fetchImpl: s.fetchImpl, onUsage: (u) => usage.push(u) }), new AbortController().signal));
    expect(usage).toEqual([{ step: "choose", inputTokens: 3, outputTokens: 0 }]);
  });

  it("puts a gap for over-long text and drops unusable colours", async () => {
    const s = stub([choice, written({ texts: [{ index: 2, text: "z".repeat(400) }], colors: { primary: "red", accent: "blue", ink: "x", paper: "y" } })]);
    const r = await runStub(s.fetchImpl);
    expect(r.aiColors).toBe(false);
    expect(r.gaps).toBe(3);
    expect(JSON.stringify(r.document)).not.toContain("zzzz");
  });

  it("creates nothing from a design key that was not offered", async () => {
    const s = stub([says({ design: "invoice-a4" }), written()]);
    expect((await failure(runStub(s.fetchImpl))).code).toBe("invalid");
    expect(s.calls).toHaveLength(1);
  });

  // The error bodies quote the key, as a hostile or careless service might: it must never come back out.
  const refused = (status: number, error: object = {}): Reply => ({ status, body: { error: { message: `bad ${KEY}`, ...error } } });
  it.each<[string, Reply, DraftErrorCode]>([
    ["a refused key (401)", refused(401), "bad-key"],
    ["insufficient quota by code (429)", refused(429, { code: "insufficient_quota" }), "no-credit"],
    ["insufficient quota by type (429)", refused(429, { type: "insufficient_quota" }), "no-credit"],
    ["exhausted credit (429)", refused(429, { code: "credit_balance_exhausted" }), "no-credit"],
    ["an organisation spending limit (429)", refused(429, { code: "organization_spend_limit_exceeded" }), "no-credit"],
    ["a project spending limit (429)", refused(429, { code: "project_spend_limit_exceeded" }), "no-credit"],
    ["a rate limit (429)", refused(429, { code: "rate_limit_exceeded" }), "rate-limit"],
    ["a 429 without a readable body", { status: 429, body: "<html>" }, "rate-limit"],
    ["a server error (500)", refused(500), "busy"],
    ["a bad gateway (502)", refused(502), "busy"],
    ["an overloaded server (503)", refused(503, { code: "server_is_overloaded" }), "busy"],
    ["a gateway timeout (504)", refused(504), "busy"],
    ["a refused request (400)", refused(400, { code: "unsupported_parameter" }), "rejected"],
    ["a model the account may not use (403)", refused(403), "rejected"],
    ["a model that is not found (404)", refused(404, { code: "model_not_found" }), "rejected"],
    ["any other status (418)", refused(418), "invalid"],
    ["a refusal part", { body: { status: "completed", output: [{ type: "message", content: [{ type: "refusal", refusal: `no ${KEY}` }] }] } }, "declined"],
    ["an incomplete status", { body: { status: "incomplete", incomplete_details: { reason: "max_output_tokens" }, output: [] } }, "truncated"],
    ["an answer that is not JSON", says("not json {"), "invalid"],
    ["a body that is not JSON", { body: "<html>" }, "invalid"],
    ["no message at all", { body: { status: "completed", output: [] } }, "invalid"],
    ["an oversized body", { body: JSON.stringify({ status: "completed", pad: "p".repeat(200_001), output: [] }) }, "invalid"],
  ])("maps %s", async (_name, reply, code) => {
    const s = stub([reply]);
    const e = await failure(runStub(s.fetchImpl));
    expect(e.code).toBe(code);
    expect(s.calls).toHaveLength(1);
  });

  it("does not retry: one failed call is the end of the draft", async () => {
    const s = stub([refused(503), choice, written()]);
    expect((await failure(runStub(s.fetchImpl))).code).toBe("busy");
    expect(s.calls).toHaveLength(1);
  });

  it("reports a thrown fetch as no connection, without its text", async () => {
    const fetchImpl = (async () => {
      throw new TypeError(`connect failed for Bearer ${KEY}`);
    }) as typeof fetch;
    expect((await failure(runStub(fetchImpl))).code).toBe("offline");
  });

  it("does not follow a redirect", async () => {
    const elsewhere = await fake([choice]);
    const f = await fake([{ status: 307, headers: { location: elsewhere.url } }]);
    expect((await failure(runReal(f.url))).code).toBe("offline");
    expect(elsewhere.seen).toHaveLength(0);
  });

  it("reports no connection", async () => {
    const f = await fake([choice]);
    const server = servers.pop()!;
    await new Promise((done) => server.close(done));
    expect((await failure(runReal(f.url))).code).toBe("offline");
  });

  it("gives up on one call after its time limit", async () => {
    const f = await fake([{ ...choice, delayMs: 2000 }]);
    expect((await failure(runReal(f.url, { callTimeoutMs: 20 }))).code).toBe("timeout");
  });

  it("uses 30 seconds per call by default", async () => {
    let seenSignal: AbortSignal | undefined;
    const fetchImpl = (async (_i: RequestInfo | URL, init?: RequestInit) => {
      seenSignal = init?.signal ?? undefined;
      throw new TypeError("stop");
    }) as typeof fetch;
    await failure(runStub(fetchImpl));
    // The per-call signal is a combination, so its limit cannot be read directly; the source constant is checked instead.
    const { CALL_TIMEOUT_MS } = await import("../../src/server/ai/openai.js");
    expect(CALL_TIMEOUT_MS).toBe(30_000);
    expect(seenSignal).toBeInstanceOf(AbortSignal);
  });

  it("stops at once when cancelled during a request", async () => {
    const f = await fake([{ ...choice, delayMs: 5000 }]);
    const abort = new AbortController();
    const started = Date.now();
    setTimeout(() => abort.abort(), 50);
    expect((await failure(runReal(f.url, { signal: abort.signal }))).code).toBe("cancelled");
    expect(Date.now() - started).toBeLessThan(4000);
  });
});

describe("where requests may go", () => {
  it("is OpenAI, fixed in code", () => {
    expect(OPENAI_URL).toBe("https://api.openai.com/v1/responses");
    expect(resolveEndpoint({}, false)).toBe(OPENAI_URL);
    expect(resolveEndpoint({}, true)).toBe(OPENAI_URL);
  });

  it.each(["http://127.0.0.1:5000/v1/responses", "http://localhost:5000/v1/responses", "http://[::1]:5000/v1/responses"])("honours BINHI_AI_ENDPOINT=%s only when not in production", (url) => {
    expect(resolveEndpoint({ BINHI_AI_ENDPOINT: url }, false)).toBe(url);
    expect(resolveEndpoint({ BINHI_AI_ENDPOINT: url }, true)).toBe(OPENAI_URL);
  });

  it.each(["http://evil.example/v1/responses", "https://127.0.0.1:5000/v1/responses", "https://127.0.0.1.evil.example/", "http://127.0.0.1.evil.example/", "http://127.0.0.1@evil.example/", "http://10.0.0.5/v1/responses", "file:///c:/x", "not a url", ""])("ignores %s", (url) => {
    expect(resolveEndpoint({ BINHI_AI_ENDPOINT: url }, false)).toBe(OPENAI_URL);
  });
});
