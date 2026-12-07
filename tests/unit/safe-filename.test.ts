/** Finding S7: stored upload names always carry the extension of the detected type. */
import { describe, expect, it } from "vitest";
import { EXT_BY_TYPE, safeFilename } from "../../src/server/assets/images.js";

describe("safeFilename", () => {
  it.each([
    ["photo.png", ".png", "photo.png"],
    ["photo.PNG", ".png", "photo.png"],
    ["photo.jpeg", ".jpg", "photo.jpg"],
    ["photo", ".webp", "photo.webp"],
    ["evil.exe", ".png", "evil.png"],
    ["a.png.exe", ".png", "a.png"],
    ["evil.png.exe", ".png", "evil.png"],
    ["evil.jpg.exe", ".png", "evil.jpg.png"],
    ["page.html", ".png", "page.png"],
    ["vector.svg", ".png", "vector.png"],
    ["script.js", ".jpg", "script.jpg"],
    [".htaccess", ".png", "htaccess.png"],
    [".", ".png", "upload.png"],
    ["..", ".png", "upload.png"],
    ["", ".png", "upload.png"],
    ["../../etc/passwd", ".png", "passwd.png"],
    ["C:\\Windows\\system32\\evil.dll", ".png", "evil.png"],
    ["CON", ".png", "_CON.png"],
    ["con.png", ".png", "_con.png"],
    ["LPT1", ".jpg", "_LPT1.jpg"],
    ["my holiday (1).png", ".png", "my-holiday-1.png"],
    ["café.png", ".png", "caf.png"],
    ["trailing.dots...", ".png", "trailing.png"],
    ["report.v2.png", ".png", "report.v2.png"],
  ])("%s with %s -> %s", (name, ext, expected) => {
    expect(safeFilename(name, ext)).toBe(expected);
  });

  it("always ends with exactly one extension of the detected type and stays short", () => {
    for (const ext of Object.values(EXT_BY_TYPE)) {
      for (const name of ["x.exe", "a".repeat(300) + ".exe", "...", "x.y.z.exe", "-", "x."]) {
        const out = safeFilename(name, ext);
        expect(out.endsWith(ext)).toBe(true);
        expect(out.slice(0, -ext.length).endsWith(ext)).toBe(false);
        expect(out.length).toBeLessThanOrEqual(80 + ext.length);
        expect(/^[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(out)).toBe(true);
      }
    }
  });
});
