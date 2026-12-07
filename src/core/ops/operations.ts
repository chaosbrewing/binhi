import { z } from "zod";
import {
  Accessibility,
  ComponentType,
  Identifier,
  Interactions,
  Layout,
  Navigation,
  NodeSchema,
  Page,
  PageSeo,
  Placement,
  ShortText,
  SiteDocument,
  SiteSettings,
  StyleSet,
  Theme,
  TextStyle,
  TextStyleKey,
  Visibility,
  BREAKPOINTS,
  SLUG_PATTERN,
} from "../schema/document.js";

/**
 * Every change to a website is one of these operations. The editor builds
 * them, the server validates and applies them against a known revision
 * using the same pure `applyOperation` (see apply.ts). Nothing else mutates
 * a document.
 */
const Breakpoint = z.enum(BREAKPOINTS);

export const InsertTarget = z.object({
  /** Parent node id, or a page id when inserting a root section. */
  parentId: Identifier,
  /** Insertion index; appended when omitted. */
  index: z.number().int().min(0).optional(),
  /** Freeform placement when the parent uses the free layout mode. */
  placement: Placement.optional(),
});

/**
 * The ids an operation minted when the editor applied it, in the order they were minted. The editor sends them
 * so the server mints the same ids (BINHI-WEB-001 launch blocker h: an edit to a just-inserted element was sent
 * with the editor's id, which the server had never created). Optional: an operation without it mints random ids.
 */
export const MintedIds = z.array(Identifier).max(10000);
const op = <S extends z.ZodRawShape>(shape: S) => z.object({ ...shape, mintedIds: MintedIds.optional() });

export const Operation = z.discriminatedUnion("type", [
  // --- nodes ---
  op({ type: z.literal("insertNode"), target: InsertTarget, node: NodeSchema }),
  op({ type: z.literal("insertComponent"), target: InsertTarget, componentType: ComponentType, props: z.record(z.unknown()).optional(), nodeId: Identifier.optional() }),
  op({ type: z.literal("updateProps"), nodeId: Identifier, props: z.record(z.unknown()) }),
  op({ type: z.literal("updateStyle"), nodeId: Identifier, breakpoint: Breakpoint.default("desktop"), style: StyleSet, /** keys to remove from the breakpoint style */ unset: z.array(z.string().max(40)).max(64).optional() }),
  op({ type: z.literal("updatePlacement"), nodeId: Identifier, breakpoint: Breakpoint.default("desktop"), placement: Placement.partial() }),
  op({ type: z.literal("clearPlacementOverride"), nodeId: Identifier, breakpoint: z.enum(["tablet", "mobile"]) }),
  op({ type: z.literal("setLayout"), nodeId: Identifier, layout: Layout.partial() }),
  op({ type: z.literal("moveNode"), nodeId: Identifier, target: InsertTarget }),
  op({ type: z.literal("reorderLayer"), nodeId: Identifier, direction: z.enum(["forward", "backward", "front", "back"]) }),
  op({ type: z.literal("groupNodes"), nodeIds: z.array(Identifier).min(2).max(100), groupId: Identifier.optional() }),
  op({ type: z.literal("ungroupNode"), nodeId: Identifier }),
  op({ type: z.literal("setLocked"), nodeId: Identifier, locked: z.boolean() }),
  op({ type: z.literal("setHidden"), nodeId: Identifier, hidden: z.boolean() }),
  op({ type: z.literal("setVisibility"), nodeId: Identifier, visibility: Visibility.partial() }),
  op({ type: z.literal("duplicateNode"), nodeId: Identifier, newId: Identifier.optional() }),
  op({ type: z.literal("deleteNode"), nodeId: Identifier }),
  op({ type: z.literal("pasteNodes"), target: InsertTarget, nodes: z.array(NodeSchema).min(1).max(100), offset: z.number().min(0).max(200).default(16) }),
  op({ type: z.literal("renameNode"), nodeId: Identifier, name: ShortText }),
  op({ type: z.literal("setTextStyle"), nodeId: Identifier, textStyle: TextStyleKey.nullable() }),
  op({ type: z.literal("updateInteractions"), nodeId: Identifier, interactions: Interactions.partial() }),
  op({ type: z.literal("updateA11y"), nodeId: Identifier, a11y: Accessibility.partial() }),
  op({ type: z.literal("setAnchor"), nodeId: Identifier, anchorId: z.string().max(80).regex(/^[A-Za-z][A-Za-z0-9_-]*$/).nullable() }),
  op({ type: z.literal("alignNodes"), nodeIds: z.array(Identifier).min(1).max(100), alignment: z.enum(["left", "centerX", "right", "top", "centerY", "bottom"]), breakpoint: Breakpoint.default("desktop") }),
  op({ type: z.literal("distributeNodes"), nodeIds: z.array(Identifier).min(3).max(100), axis: z.enum(["horizontal", "vertical"]), breakpoint: Breakpoint.default("desktop") }),
  // --- pages ---
  op({ type: z.literal("addPage"), page: Page.partial().extend({ name: ShortText.min(1) }), index: z.number().int().min(0).optional(), fromPageId: Identifier.optional() }),
  op({ type: z.literal("updatePage"), pageId: Identifier, patch: z.object({ name: ShortText.min(1).optional(), slug: z.string().regex(SLUG_PATTERN).optional(), hiddenFromNav: z.boolean().optional(), seo: PageSeo.partial().optional() }) }),
  op({ type: z.literal("reorderPages"), pageIds: z.array(Identifier).min(1).max(100) }),
  op({ type: z.literal("setHomePage"), pageId: Identifier }),
  op({ type: z.literal("deletePage"), pageId: Identifier }),
  // --- site ---
  op({ type: z.literal("updateTheme"), patch: Theme.deepPartial() }),
  op({ type: z.literal("updateTextStyle"), key: TextStyleKey, style: TextStyle.partial() }),
  op({ type: z.literal("updateNavigation"), navigation: Navigation.partial() }),
  op({ type: z.literal("updateSettings"), patch: SiteSettings.partial() }),
  op({ type: z.literal("renameSite"), name: ShortText.min(1) }),
  op({ type: z.literal("setHeader"), node: NodeSchema.nullable() }),
  op({ type: z.literal("setFooter"), node: NodeSchema.nullable() }),
  // --- reusable sections ---
  op({ type: z.literal("saveReusableSection"), nodeId: Identifier, name: ShortText.min(1), reusableId: Identifier.optional() }),
  op({ type: z.literal("insertReusableSection"), reusableId: Identifier, target: InsertTarget }),
  op({ type: z.literal("updateReusableSection"), reusableId: Identifier, fromNodeId: Identifier }),
  op({ type: z.literal("deleteReusableSection"), reusableId: Identifier }),
  op({ type: z.literal("detachReusable"), nodeId: Identifier }),
  // --- whole-document (undo/redo, revision restore). Fully validated. ---
  op({ type: z.literal("replaceDocument"), document: SiteDocument, reason: z.enum(["undo", "redo", "restore", "template"]) }),
]);
export type Operation = z.infer<typeof Operation>;
export type OperationType = Operation["type"];

export const OperationBatch = z.object({
  baseRevision: z.number().int().min(0),
  ops: z.array(Operation).min(1).max(200),
  /** Idempotency key so a retried autosave never applies twice. */
  batchId: z.string().min(8).max(64),
});
export type OperationBatch = z.infer<typeof OperationBatch>;
