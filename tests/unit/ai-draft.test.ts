import { describe, expect, it } from "vitest";
import { DraftError, INELIGIBLE_DESIGNS, applyDraft, eligibleDesigns, runDraft, textSlots, type DraftModel, type WriteAnswer } from "../../src/core/ai/draft.js";
import { DesignDocument } from "../../src/core/creative/design.js";
import { backgroundBehind, contrastRatio } from "../../src/core/templates/library/brand.js";
import { Design } from "../../src/core/templates/library/catalog/designs/dsl.js";
import { DESIGN_CONTENT, parseDesignContent } from "../../src/core/templates/library/index.js";

const design = (key: string) => parseDesignContent(DESIGN_CONTENT[key]);
const textOf = (doc: DesignDocument, index: number) => {
  const l = doc.layers[index]!;
  if (l.type !== "text") throw new Error(`layer ${index} is not text`);
  return l.text;
};
const colorsOf = (doc: DesignDocument) => [doc.background, ...doc.layers.map((l) => (l.type === "text" ? l.color : l.type === "image" ? "" : l.fill))];
/** Colours the model might send; "no colours" keeps the template's own. */
const noColors = { primary: "", accent: "", ink: "", paper: "" };
const answer = (over: Partial<WriteAnswer> = {}): WriteAnswer => ({ title: "My draft", texts: [], colors: noColors, ...over });

describe("which designs and which words a draft may use", () => {
  it("offers 46 built-in designs and none of the data-heavy ones", () => {
    const choices = eligibleDesigns();
    expect(choices).toHaveLength(46);
    expect(choices.filter((c) => INELIGIBLE_DESIGNS.has(c.key))).toEqual([]);
    expect([...INELIGIBLE_DESIGNS].sort()).toEqual(["brand-board", "brand-colors-sheet", "contact-sheet", "invoice-a4", "menu-restaurant", "price-list"]);
    expect(choices.find((c) => c.key === "quote-card")).toMatchObject({ name: expect.any(String), description: expect.any(String), width: expect.any(Number), height: expect.any(Number) });
  });

  it("sends the words of a design and leaves the decorative quote mark alone", () => {
    expect(textSlots(design("quote-card")).map((s) => [s.index, s.role, s.sample, s.maxLength])).toEqual([
      [2, "Quote", "Say the simple thing, and say it like you mean it.", 70],
      [4, "Author", "Your name, your role", 40],
      [5, "Handle", "@yourhandle", 31],
    ]);
  });

  it("treats a small step counter as decoration but a sample date or count as a fact", () => {
    const roles = (key: string) => textSlots(design(key)).map((s) => s.role);
    expect(roles("layout-three-cards").filter((r) => r.startsWith("Number"))).toEqual([]);
    expect(roles("tip-of-the-day")).not.toContain("Number");
    expect(roles("event-story")).toContain("Day");
    expect(roles("flyer-property-listing")).toEqual(expect.arrayContaining(["Fact 1", "Fact 2"]));
  });
});

describe("applying an answer", () => {
  it("puts a named gap where the answer is missing, empty or too long, so no sample fact survives", () => {
    const r = applyDraft(design("quote-card"), answer({ texts: [{ index: 4, text: "   " }, { index: 5, text: "x".repeat(32) }] }), "a quote about patience", "Quote card");
    expect([textOf(r.document, 2), textOf(r.document, 4), textOf(r.document, 5)]).toEqual(["[quote]", "[author]", "[handle]"]);
    expect(r.gaps).toBe(3);
    for (const sample of ["Say the simple thing", "Your name", "@yourhandle"]) expect(JSON.stringify(r.document)).not.toContain(sample);
  });

  it("keeps no sample line that the answer merely repeats, in any eligible design", () => {
    const kept: string[] = [];
    for (const { key, name } of eligibleDesigns()) {
      const content = design(key);
      const slots = textSlots(content);
      const r = applyDraft(content, answer({ texts: slots.map((s) => ({ index: s.index, text: s.sample })) }), "zzz", name);
      kept.push(...slots.filter((s) => !textOf(r.document, s.index).startsWith("[")).map((s) => `${key}: ${s.sample}`));
      expect(r.gaps, key).toBe(slots.length);
    }
    expect(kept).toEqual([]);
  });

  it("notices a repeated sample line through case, punctuation and added lines", () => {
    const r = applyDraft(
      design("quote-card"),
      answer({ texts: [{ index: 2, text: "Wait.\nSay the simple thing, and say it like you mean it." }, { index: 4, text: "YOUR NAME - YOUR ROLE." }, { index: 5, text: "@yourhandle " }] }),
      "a quote about patience",
      "Quote card",
    );
    expect([textOf(r.document, 2), textOf(r.document, 4), textOf(r.document, 5)]).toEqual(["[quote]", "[author]", "[handle]"]);
  });

  it("keeps sample words the person typed themselves, but not a mere part of a typed word", () => {
    const echo = answer({ texts: [{ index: 4, text: "Your name, your role" }] });
    expect(textOf(applyDraft(design("quote-card"), echo, "a card signed your name, your role", "Quote card").document, 4)).toBe("Your name, your role");
    expect(textOf(applyDraft(design("quote-card"), echo, "a card signed your name, your roles", "Quote card").document, 4)).toBe("[author]");
  });

  it("accepts text up to the length limit and leaves layers it never sent unchanged", () => {
    const r = applyDraft(design("quote-card"), answer({ texts: [{ index: 5, text: "y".repeat(31) }, { index: 1, text: "changed" }, { index: 99, text: "nowhere" }] }), "a quote", "Quote card");
    expect(textOf(r.document, 5)).toBe("y".repeat(31));
    expect(textOf(r.document, 1)).toBe("“");
    expect(r.gaps).toBe(2);
  });

  it("keeps numbers the person typed and replaces numbers they did not", () => {
    const r = applyDraft(design("quote-card"), answer({ texts: [{ index: 2, text: "1,500 off June 5" }, { index: 4, text: "June 7" }, { index: 5, text: "[date 2]" }] }), "sale on June 5, 1500 off", "Quote card");
    expect(textOf(r.document, 2)).toBe("1,500 off June 5");
    expect(textOf(r.document, 4)).toBe("[author]");
    expect(textOf(r.document, 5)).toBe("[handle]");
  });

  it("does not accept part of a typed number as that number", () => {
    const r = applyDraft(design("quote-card"), answer({ texts: [{ index: 2, text: "Save 15 today" }] }), "save 1500 today", "Quote card");
    expect(textOf(r.document, 2)).toBe("[quote]");
  });

  it("removes control characters and keeps line breaks", () => {
    const r = applyDraft(design("quote-card"), answer({ texts: [{ index: 2, text: " Hello\u0000\u0007 there\r\nfriend " }] }), "hello", "Quote card");
    expect(textOf(r.document, 2)).toBe("Hello there\nfriend");
  });

  it("trims and shortens the title, and falls back to the design name when it is empty or invents a number", () => {
    const title = (t: string) => applyDraft(design("quote-card"), answer({ title: t }), "open day on June 5", "Quote card").title;
    expect(title("  Open day June 5  ")).toBe("Open day June 5");
    expect(title("a".repeat(120))).toBe("a".repeat(80));
    expect(title("   ")).toBe("Quote card");
    expect(title("Open day June 9")).toBe("Quote card");
  });

  it("applies readable colours without changing the fonts or adding a logo", () => {
    const content = design("quote-card");
    const r = applyDraft(content, answer({ colors: { primary: "#0b3d2e", accent: "#7c2d12", ink: "#111111", paper: "#ffffff" } }), "a quote", "Quote card");
    expect(r.aiColors).toBe(true);
    expect(r.document.background).toBe("#ffffff");
    expect(r.document.layers.map((l) => (l.type === "text" ? l.font : null))).toEqual(content.document.layers.map((l) => (l.type === "text" ? l.font : null)));
    expect(r.document.layers).toHaveLength(content.document.layers.length);
  });

  it.each([
    ["not hex", { primary: "red", accent: "#7c2d12", ink: "#111111", paper: "#ffffff" }],
    ["short hex", { primary: "#000", accent: "#7c2d12", ink: "#111111", paper: "#ffffff" }],
  ])("keeps the design's own colours when the answer's colours are %s", (_name, colors) => {
    const content = design("quote-card");
    const r = applyDraft(content, answer({ colors }), "a quote", "Quote card");
    expect(r.aiColors).toBe(false);
    expect(colorsOf(r.document)).toEqual(colorsOf(content.document));
  });

  it("never leaves text hard to read, even when every colour sent is white", () => {
    const white = { primary: "#ffffff", accent: "#ffffff", ink: "#ffffff", paper: "#ffffff" };
    const r = applyDraft(design("quote-card"), answer({ colors: white }), "a quote", "Quote card");
    r.document.layers.forEach((l, i) => {
      if (l.type === "text") expect(contrastRatio(l.color, backgroundBehind(r.document, i)), l.name).toBeGreaterThanOrEqual(3);
    });
  });

  it("drops the new colours when any text would still be below 3:1", () => {
    const d = new Design(1000, 1000, "#ffffff", "faint", "paper");
    d.rect(0, 0, 1000, 100, "#1f4e79", { name: "Band", bind: { fill: "primary" } });
    d.text("Faint note", 40, 500, 600, 60, { size: 40, color: "#cccccc", name: "Note" });
    const content = parseDesignContent(d.toContent());
    const r = applyDraft(content, answer({ colors: { primary: "#0b3d2e", accent: "#7c2d12", ink: "#111111", paper: "#ffffff" } }), "a note", "Faint");
    expect(r.aiColors).toBe(false);
    expect(colorsOf(r.document)).toEqual(colorsOf(content.document));
  });

  it("never changes the shared built-in design", () => {
    const content = design("quote-card");
    const before = JSON.stringify(content);
    applyDraft(content, answer({ texts: [{ index: 2, text: "New words" }], colors: { primary: "#0b3d2e", accent: "#7c2d12", ink: "#111111", paper: "#ffffff" } }), "new words", "Quote card");
    expect(JSON.stringify(content)).toBe(before);
  });

  it("produces a valid document with a gap in every slot for every eligible design", () => {
    for (const c of eligibleDesigns()) {
      const content = design(c.key);
      const slots = textSlots(content);
      const r = applyDraft(content, answer(), "something", c.name);
      expect(() => DesignDocument.parse(r.document), c.key).not.toThrow();
      expect(r.gaps, c.key).toBe(slots.length);
      for (const s of slots) expect(textOf(r.document, s.index), `${c.key} ${s.role}`).toMatch(/^\[.+\]$/);
    }
  });
});

describe("running a draft", () => {
  const model = (over: Partial<DraftModel> = {}): DraftModel => ({ choose: async () => "quote-card", write: async () => answer({ texts: [{ index: 2, text: "Patience wins." }] }), ...over });
  const live = () => new AbortController().signal;
  const code = async (p: Promise<unknown>) => p.then(() => "resolved", (e: unknown) => (e instanceof DraftError ? e.code : `other: ${String(e)}`));

  it("chooses a design, writes its words and returns the new document", async () => {
    let sent: unknown;
    const r = await runDraft("  a quote about patience  ", model({ write: async (sentence, slots) => ((sent = [sentence, slots.map((s) => s.index)]), answer({ texts: [{ index: 2, text: "Patience wins." }] })) }), live());
    expect(sent).toEqual(["a quote about patience", [2, 4, 5]]);
    expect(r.designKey).toBe("quote-card");
    expect(textOf(r.document, 2)).toBe("Patience wins.");
  });

  it.each(["invoice-a4", "nope", "__proto__"])("refuses the design choice %s", async (key) => {
    let wrote = false;
    expect(await code(runDraft("x", model({ choose: async () => key, write: async () => ((wrote = true), answer()) }), live()))).toBe("invalid");
    expect(wrote).toBe(false);
  });

  it("refuses an answer of the wrong shape", async () => {
    expect(await code(runDraft("x", model({ write: async () => ({ title: 3, texts: "no" }) as unknown as WriteAnswer }), live()))).toBe("invalid");
  });

  it.each(["", "   ", "x".repeat(501)])("refuses a sentence of the wrong length without asking the model", async (sentence) => {
    let asked = false;
    expect(await code(runDraft(sentence, model({ choose: async () => ((asked = true), "quote-card") }), live()))).toBe("invalid");
    expect(asked).toBe(false);
  });

  it("stops when cancelled, before and between the requests", async () => {
    const early = new AbortController();
    early.abort();
    expect(await code(runDraft("x", model(), early.signal))).toBe("cancelled");
    const mid = new AbortController();
    let wrote = false;
    expect(await code(runDraft("x", model({ choose: async () => (mid.abort(), "quote-card"), write: async () => ((wrote = true), answer()) }), mid.signal))).toBe("cancelled");
    expect(wrote).toBe(false);
  });
});
