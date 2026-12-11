import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DISABLED, webAiClient } from "../../src/client/ai/aiClient.js";
import { ConsentLine } from "../../src/client/ai/ConsentLine.js";
import { AI_CONSENT } from "../../src/core/ai/notice.js";

afterEach(() => vi.unstubAllGlobals());
const answer = (status: number, body: unknown) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })));

describe("web AI client status (Task 5)", () => {
  it("passes the server's answer through when the feature is on", async () => {
    answer(200, { enabled: true, plan: "free", used: 2, limit: 5 });
    expect(await webAiClient.status()).toEqual({ enabled: true, plan: "free", used: 2, limit: 5 });
  });

  it.each([
    ["signed out (401)", 401, { error: { code: "UNAUTHORIZED", message: "Please sign in" } }],
    ["an older server without the route (404)", 404, { error: { code: "NOT_FOUND", message: "Not found" } }],
    ["a server error (500)", 500, { error: { code: "INTERNAL", message: "x" } }],
    ["an answer of the wrong shape", 200, { something: "else" }],
  ])("treats %s as not offered, without throwing", async (_n, status, body) => {
    answer(status, body);
    expect(await webAiClient.status()).toEqual(DISABLED);
  });

  it("treats no connection as not offered", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); }));
    expect(await webAiClient.status()).toEqual(DISABLED);
  });

  it("sends the draft with the CSRF header and the caller's abort signal", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ projectId: "prj_1", remaining: 3 }), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    const abort = new AbortController();
    expect(await webAiClient.draft("a poster", abort.signal)).toEqual({ projectId: "prj_1", remaining: 3 });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/ai/drafts");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>)["x-binhi-request"]).toBe("editor");
    expect(init.signal).toBe(abort.signal);
    expect(JSON.parse(String(init.body))).toEqual({ sentence: "a poster" });
  });
});

describe("consent line", () => {
  it("shows only the approved consent text", () => {
    const escaped = AI_CONSENT.replace(/'/g, "&#x27;");
    expect(renderToStaticMarkup(createElement(ConsentLine, { id: "x" }))).toBe(`<p id="x" class="small ai-consent-line">${escaped}</p>`);
  });
});
