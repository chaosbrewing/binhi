import { describe, expect, it } from "vitest";
import { applyOperation, applyOperations, createSiteDocument, findNode, Operation, OperationError, type SiteDocument } from "../../src/core/index.js";

/**
 * Launch blocker (h): the editor applies an operation locally and queues it for the server. Operations that create
 * elements minted new random ids on each side, so an edit to a just-inserted element reached the server with an id
 * it had never created (422 NOT_FOUND, then a reload that dropped the edit). An operation now reports the ids it
 * minted (mintedIds) and, when it carries them, mints exactly those again.
 */
function blank(): SiteDocument {
  return createSiteDocument("blank", "Minted ids");
}
const sectionOf = (doc: SiteDocument) => doc.pages[0]!.sections[0]!;

/** Applies op as the editor does, then replays it with its mintedIds as the server does. */
function replay(doc: SiteDocument, op: Operation) {
  const local = applyOperation(doc, op);
  const server = applyOperation(doc, { ...op, mintedIds: local.mintedIds } as Operation);
  return { local, server };
}

describe("mintedIds: the server mints the ids the editor minted", () => {
  const cases: [string, (doc: SiteDocument) => Operation][] = [
    ["insertComponent (a single element)", (d) => ({ type: "insertComponent", target: { parentId: sectionOf(d).id }, componentType: "button" })],
    ["insertComponent (a container with default children)", (d) => ({ type: "insertComponent", target: { parentId: sectionOf(d).id }, componentType: "columns" })],
    ["insertNode", (d) => ({ type: "insertNode", target: { parentId: sectionOf(d).id }, node: sectionOf(d).children![0]! })],
    ["duplicateNode", (d) => ({ type: "duplicateNode", nodeId: sectionOf(d).id })],
    ["pasteNodes", (d) => ({ type: "pasteNodes", target: { parentId: sectionOf(d).id }, nodes: [sectionOf(d).children![0]!] })],
    ["addPage (copy of a page)", (d) => ({ type: "addPage", page: { name: "Copy" }, fromPageId: d.pages[0]!.id })],
    ["deleteNode of the last section (a fresh section is created)", (d) => ({ type: "deleteNode", nodeId: sectionOf(d).id })],
  ];
  it.each(cases)("%s: replaying with mintedIds gives the same document", (_name, make) => {
    const doc = blank();
    const { local, server } = replay(doc, make(doc));
    expect(local.mintedIds.length).toBeGreaterThan(0);
    expect(server.mintedIds).toEqual(local.mintedIds);
    expect(server.createdIds).toEqual(local.createdIds);
    expect(server.document).toEqual(local.document);
  });

  it("an edit to a just-inserted element applies on the server copy (the keyboard journey's sequence)", () => {
    const doc = blank();
    const insert: Operation = { type: "insertComponent", target: { parentId: sectionOf(doc).id }, componentType: "paragraph" };
    const local = applyOperation(doc, insert);
    const id = local.createdIds[0]!;
    const edit: Operation = { type: "updateProps", nodeId: id, props: { text: "Typed after insert" } };
    const queued: Operation[] = [{ ...insert, mintedIds: local.mintedIds } as Operation, edit];
    const server = applyOperations(doc, queued);
    expect(findNode(server.document, id)!.node.props.text).toBe("Typed after insert");
    // Without the minted ids the same batch fails on the server, which is the defect.
    expect(() => applyOperations(doc, [insert, edit])).toThrow(OperationError);
  });

  it("an operation that mints nothing reports no ids, and mintedIds on it must be empty", () => {
    const doc = blank();
    const heading = sectionOf(doc).children![0]!;
    const r = applyOperation(doc, { type: "updateProps", nodeId: heading.id, props: { text: "x" } });
    expect(r.mintedIds).toEqual([]);
    expect(() => applyOperation(doc, { type: "updateProps", nodeId: heading.id, props: { text: "x" }, mintedIds: ["butt_abcdefghij"] } as Operation)).toThrow(/more ids/);
  });

  it("refuses ids that are too few, have the wrong prefix, or are already in use", () => {
    const doc = blank();
    const sec = sectionOf(doc);
    const insert = (mintedIds: string[]) => ({ type: "insertComponent", target: { parentId: sec.id }, componentType: "button", mintedIds }) as Operation;
    expect(() => applyOperation(doc, insert([]))).toThrow(/fewer ids/);
    expect(() => applyOperation(doc, insert(["head_abcdefghij"]))).toThrow(/does not match/);
    expect(() => applyOperation(doc, insert([`butt_abcdefghij`, "butt_klmnopqrst"]))).toThrow(/more ids/);
    const existing = sec.children![0]!.id;
    const prefix = existing.split("_")[0]!;
    const same = { type: "insertComponent", target: { parentId: sec.id }, componentType: sec.children![0]!.type, mintedIds: [existing] } as Operation;
    expect(prefix.length).toBeGreaterThan(0);
    expect(() => applyOperation(doc, same)).toThrow(/already in use/);
    expect(() => applyOperation(doc, insert(["butt_abcdefghij"]))).not.toThrow();
  });

  it("mintedIds must be valid identifiers", () => {
    expect(Operation.safeParse({ type: "insertComponent", target: { parentId: "sect_abcdefgh" }, componentType: "button", mintedIds: ["not an id"] }).success).toBe(false);
  });
});
