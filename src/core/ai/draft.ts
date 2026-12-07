/**
 * The rules for drafting a design from one typed sentence (BINHI-AI-001).
 * Pure: no network, no key, no storage. Whatever a model answers is untrusted;
 * these rules decide what of it may reach a copy of a built-in design.
 */
import { z } from "zod";
import { BrandKitDocument } from "../creative/brandKit.js";
import { DESIGN_LIMITS, DesignDocument } from "../creative/design.js";
import { applyBrandKitToDesign, backgroundBehind, contrastRatio } from "../templates/library/brand.js";
import { parseDesignContent, type ParsedDesignContent } from "../templates/library/catalog/designs/content.js";
import { DESIGN_CONTENT, DESIGN_SPECS } from "../templates/library/catalog/designs/index.js";

export const MAX_SENTENCE = 500;
const MAX_TITLE = 80;

/** Their sums and colour labels could easily come out wrong. */
export const INELIGIBLE_DESIGNS: ReadonlySet<string> = new Set(["invoice-a4", "price-list", "menu-restaurant", "contact-sheet", "brand-board", "brand-colors-sheet"]);

export interface DesignChoice {
  key: string;
  name: string;
  description: string;
  width: number;
  height: number;
}

export interface TextSlot {
  /** Position of the layer in the design's layer list. */
  index: number;
  role: string;
  sample: string;
  maxLength: number;
}

const Answer = z.object({
  title: z.string(),
  texts: z.array(z.object({ index: z.number().int(), text: z.string() })),
  colors: z.object({ primary: z.string(), accent: z.string(), ink: z.string(), paper: z.string() }),
});
export type WriteAnswer = z.infer<typeof Answer>;

export interface DraftModel {
  choose(sentence: string, choices: DesignChoice[], signal: AbortSignal): Promise<string>;
  write(sentence: string, slots: TextSlot[], signal: AbortSignal): Promise<WriteAnswer>;
}

export type DraftErrorCode = "offline" | "bad-key" | "no-credit" | "rate-limit" | "busy" | "rejected" | "declined" | "truncated" | "invalid" | "timeout" | "cancelled";

export class DraftError extends Error {
  constructor(
    readonly code: DraftErrorCode,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "DraftError";
  }
}

export interface Draft {
  designKey: string;
  title: string;
  document: DesignDocument;
  aiColors: boolean;
  gaps: number;
}

export function eligibleDesigns(): DesignChoice[] {
  return DESIGN_SPECS.filter((s) => !INELIGIBLE_DESIGNS.has(s.key)).map((s) => ({ key: s.key, name: s.name, description: s.description, width: s.width, height: s.height }));
}

/** A step counter such as "1" or "01" is part of the layout, not a fact about anything. */
const isStepCounter = (role: string, text: string) => /^number( \d+)?$/i.test(role) && /^\d{1,2}$/.test(text);

export function textSlots(content: ParsedDesignContent): TextSlot[] {
  return content.document.layers.flatMap((layer, index) => {
    if (layer.type !== "text" || !/[\p{L}\p{Nd}]/u.test(layer.text) || isStepCounter(layer.name, layer.text)) return [];
    const maxLength = Math.min(DESIGN_LIMITS.maxTextLength, Math.max(Math.ceil(layer.text.length * 1.3), layer.text.length + 20));
    return [{ index, role: layer.name, sample: layer.text, maxLength }];
  });
}

const numbersIn = (s: string) => (s.match(/\p{Nd}(?:[\p{Nd},.:]*\p{Nd})?/gu) ?? []).map((n) => n.replaceAll(",", ""));

const clean = (s: string) => s.replace(/\r\n?/g, "\n").replace(/[^\P{Cc}\n]/gu, "").trim();

/** Letters and digits only, so case, spacing and punctuation do not disguise a repeat. */
const words = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const linesOf = (s: string) => s.split("\n").map(words).filter(Boolean);

/** The designs' sample names, places and contacts are made up. A line of them stays only if the person typed it. */
function repeatsSample(text: string, sample: string, sentence: string): boolean {
  const samples = new Set(linesOf(sample));
  const typed = ` ${words(sentence)} `;
  return linesOf(text).some((line) => samples.has(line) && !typed.includes(` ${line} `));
}

const gapFor = (role: string) => `[${role ? role.toLowerCase() : "add text"}]`;

const HEX = /^#[0-9a-fA-F]{6}$/;

/** The design with the answer's colours, or null when they are unusable or leave any text hard to read. */
function recolour(content: ParsedDesignContent, document: DesignDocument, colors: WriteAnswer["colors"]): DesignDocument | null {
  if (![colors.primary, colors.accent, colors.ink, colors.paper].every((c) => HEX.test(c))) return null;
  const kit = BrandKitDocument.parse({
    schemaVersion: 1,
    colors: [
      { name: "Primary", value: colors.primary },
      { name: "Accent", value: colors.accent },
      { name: "Ink", value: colors.ink },
      { name: "Paper", value: colors.paper },
    ],
    fonts: { heading: "Inter", body: "Inter" },
  });
  const colorsOnly = { document, brand: { ...content.brand, fonts: [], logoSlot: undefined } };
  const result = applyBrandKitToDesign(colorsOnly, kit).document;
  const readable = result.layers.every((layer, i) => layer.type !== "text" || layer.hidden || (contrastRatio(layer.color, backgroundBehind(result, i)) ?? 0) >= 3);
  return readable ? result : null;
}

export function applyDraft(content: ParsedDesignContent, answer: WriteAnswer, sentence: string, fallbackTitle: string): Omit<Draft, "designKey"> {
  const typed = new Set(numbersIn(sentence));
  const invents = (s: string) => numbersIn(s).some((n) => !typed.has(n));
  const document = DesignDocument.parse(structuredClone(content.document));
  let gaps = 0;
  for (const slot of textSlots(content)) {
    const layer = document.layers[slot.index]!;
    if (layer.type !== "text") continue;
    const text = clean(answer.texts.find((t) => t.index === slot.index)?.text ?? "");
    const usable = text !== "" && text.length <= slot.maxLength && !invents(text) && !repeatsSample(text, slot.sample, sentence);
    if (!usable) gaps += 1;
    layer.text = usable ? text : gapFor(slot.role);
  }
  const recoloured = recolour(content, document, answer.colors);
  const title = clean(answer.title).replaceAll("\n", " ").slice(0, MAX_TITLE).trim();
  return { title: title && !invents(title) ? title : fallbackTitle, document: recoloured ?? document, aiColors: recoloured !== null, gaps };
}

export async function runDraft(sentence: string, model: DraftModel, signal: AbortSignal): Promise<Draft> {
  const stop = () => {
    if (signal.aborted) throw new DraftError("cancelled", "The draft was cancelled");
  };
  const typed = sentence.trim();
  if (!typed || typed.length > MAX_SENTENCE) throw new DraftError("invalid", "The sentence has the wrong length");
  stop();
  const choices = eligibleDesigns();
  const key = await model.choose(typed, choices, signal);
  stop();
  const chosen = choices.find((c) => c.key === key);
  if (!chosen) throw new DraftError("invalid", "The answer named a design that was not offered");
  const content = parseDesignContent(DESIGN_CONTENT[chosen.key]);
  const answer = Answer.safeParse(await model.write(typed, textSlots(content), signal));
  stop();
  if (!answer.success) throw new DraftError("invalid", "The answer did not have the expected shape");
  return { designKey: chosen.key, ...applyDraft(content, answer.data, typed, chosen.name) };
}
