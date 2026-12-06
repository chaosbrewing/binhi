/**
 * A loopback stand-in for the OpenAI Responses endpoint (Task 5), shared by the
 * integration test and e2e/ai.ts. Pattern and response shapes from the desktop
 * fake in e2e/desktop-ai.ts at 4334cc6. It records what it receives so tests can
 * check what left BINHI; it never forwards anything anywhere.
 */
import { createServer, type IncomingHttpHeaders, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export const MARKER_KEY = "sk-test-MARKER-0000000000000000";

export type FakeMode =
  | { kind: "ok" }
  | { kind: "status"; status: number; body: unknown }
  | { kind: "refusal" }
  | { kind: "hang" };

export interface FakeRequest {
  headers: IncomingHttpHeaders;
  raw: string;
  body: { model?: string; store?: boolean; text?: { format?: { name?: string } }; input?: { role: string; content: string }[] } | null;
}

export const DRAFT_TITLE = "Patience for Rosa";
export const DRAFT_TEXT = "Patience wins, Rosa.";

/** The Responses API envelope around one JSON answer, with token counts. */
export const says = (value: unknown, usage = { input_tokens: 100, output_tokens: 50 }) => ({
  status: "completed",
  usage,
  output: [{ type: "reasoning" }, { type: "message", content: [{ type: "output_text", text: typeof value === "string" ? value : JSON.stringify(value) }] }],
});
export const choiceAnswer = { design: "quote-card" };
export const writeAnswer = { title: DRAFT_TITLE, texts: [{ index: 2, text: DRAFT_TEXT }], colors: { primary: "#0b3d2e", accent: "#7c2d12", ink: "#111111", paper: "#ffffff" } };

export async function startFakeOpenAi() {
  let mode: FakeMode = { kind: "ok" };
  const received: FakeRequest[] = [];
  const held: ServerResponse[] = [];
  /** Requests whose connection closed before the fake answered (the caller gave up). */
  let abandoned = 0;
  let openConnections = 0;
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      let body: FakeRequest["body"] = null;
      try {
        body = JSON.parse(raw);
      } catch {
        body = null;
      }
      received.push({ headers: req.headers, raw, body });
      const m = mode;
      if (m.kind === "hang") {
        held.push(res);
        res.on("close", () => {
          if (!res.writableEnded) abandoned++;
        });
        return;
      }
      if (m.kind === "status") {
        res.writeHead(m.status, { "content-type": "application/json" }).end(typeof m.body === "string" ? m.body : JSON.stringify(m.body));
        return;
      }
      if (m.kind === "refusal") {
        res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ status: "completed", usage: { input_tokens: 40, output_tokens: 2 }, output: [{ type: "message", content: [{ type: "refusal", refusal: "no" }] }] }));
        return;
      }
      const answer = body?.text?.format?.name === "design_choice" ? choiceAnswer : writeAnswer;
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(says(answer)));
    });
  });
  server.on("connection", (socket) => {
    openConnections++;
    socket.on("close", () => openConnections--);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/responses`;
  return {
    endpoint,
    received,
    setMode(m: FakeMode) {
      mode = m;
    },
    get abandoned() {
      return abandoned;
    },
    get openConnections() {
      return openConnections;
    },
    get held() {
      return held.length;
    },
    reset() {
      received.length = 0;
      abandoned = 0;
      mode = { kind: "ok" };
    },
    async close() {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
export type FakeOpenAi = Awaited<ReturnType<typeof startFakeOpenAi>>;
