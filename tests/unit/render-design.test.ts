import { afterEach, describe, expect, it, vi } from "vitest";
import { renderDesign } from "../../src/client/studio/design/renderDesign.js";
import { createDesignDocument } from "../../src/core/creative/index.js";
import { PHOTO_LIMITS } from "../../src/core/media/photo.js";

/** A structurally valid PNG header for the given size, padded with one ancillary chunk to reach `bytes`. */
function png(width: number, height: number, bytes: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(bytes);
  const view = new DataView(out.buffer);
  const tag = (text: string, at: number) => out.set([...text].map((c) => c.charCodeAt(0)), at);
  out.set([137, 80, 78, 71, 13, 10, 26, 10]);
  view.setUint32(8, 13);
  tag("IHDR", 12);
  view.setUint32(16, width);
  view.setUint32(20, height);
  view.setUint32(33, bytes - 33 - 12 - 12);
  tag("tEXt", 37);
  tag("IEND", bytes - 8);
  return out;
}

/** Stand in for the browser canvas: whatever is drawn, the encoder hands back these bytes. */
function encoderReturns(bytes: Uint8Array<ArrayBuffer>, type = "image/png") {
  vi.stubGlobal("document", {
    createElement: () => ({ width: 0, height: 0, getContext: () => ({ fillRect() {} }), toBlob: (done: (b: Blob) => void) => done(new Blob([bytes], { type })) }),
  });
}
const render = () => renderDesign(createDesignDocument(800, 600), "image/png", 1, () => Promise.reject(new Error("no images")));
const LARGE = PHOTO_LIMITS.inputBytes + 1024;

describe("design export verification", () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([["small", 200], ["over 8 MiB", LARGE]])("returns a correct %s export", async (_label, size) => {
    encoderReturns(png(800, 600, size));
    expect((await render()).size).toBe(size);
  });

  it.each([["small", 200], ["over 8 MiB", LARGE]])("refuses a %s export with the wrong dimensions", async (_label, size) => {
    encoderReturns(png(801, 600, size));
    await expect(render()).rejects.toThrow("Export verification failed");
  });

  it("refuses an export over 8 MiB that is cut short or is not the format it claims", async () => {
    encoderReturns(png(800, 600, LARGE).slice(0, LARGE - 100));
    await expect(render()).rejects.toThrow("truncated");
    encoderReturns(new Uint8Array(LARGE));
    await expect(render()).rejects.toThrow("Unsupported or invalid image");
  });
});
