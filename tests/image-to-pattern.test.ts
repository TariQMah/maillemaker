import { describe, expect, it } from "vitest";
import {
  DEFAULT_IMAGE_SETTINGS,
  detectPixelArt,
  extractPaletteFromPixels,
  fitPlacement,
  imageToPattern,
  JUMP_RING_COLORS,
  recommendGridSizes,
  type Pixels,
} from "../src/core/image-to-pattern.ts";
import { pickLayout2D, validE41Layouts } from "../src/core/e41-solver.ts";
import { RING_SIZES, ringSizeId } from "../src/core/ring-sizes.ts";
import { brushDisk, fillSheet } from "../src/core/edit.ts";
import { EMPTY, newPattern, resized, rowLength, getRing } from "../src/core/pattern.ts";

const layout = { sx: 5.2, sy: 5.0, tilt: 0.66 };
const SILVER = 0, BLACK = 1, RED = 2, WHITE = 9;

function image(w: number, h: number, color: (x: number, y: number) => [number, number, number, number]): Pixels {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(color(x, y), (y * w + x) * 4);
  return { width: w, height: h, data };
}

describe("imageToPattern", () => {
  const base = newPattern({ cols: 20, rows: 20, ringSize: '16 SWG 1/4"' });
  const settings = { ...DEFAULT_IMAGE_SETTINGS, fit: "stretch" as const, allowed: [SILVER, BLACK, RED, WHITE], removeLone: false };

  it("maps left red / right white halves to the right rings", () => {
    const img = image(200, 200, (x) => (x < 100 ? [200, 20, 25, 255] : [250, 250, 250, 255]));
    const p = imageToPattern(img, base, layout, { ...settings, knockout: false });
    expect(getRing(p, 10, 2)).toBe(RED);
    expect(getRing(p, 10, 17)).toBe(WHITE);
  });

  it("works with class instances whose fields are getters (like ImageData)", () => {
    class Img { #d: Pixels; constructor(d: Pixels) { this.#d = d; } get width() { return this.#d.width; } get height() { return this.#d.height; } get data() { return this.#d.data; } }
    const img = new Img(image(100, 100, (x, y) => (x > 40 && x < 60 && y > 40 && y < 60 ? [200, 20, 25, 255] : [250, 250, 250, 255])));
    expect(getRing(imageToPattern(img, base, layout, settings), 10, 10)).toBe(RED);
  });

  it("a pinned image stays put when the sheet is resized", () => {
    const img = image(100, 100, (x, y) => (x > 40 && x < 60 && y > 40 && y < 60 ? [200, 20, 25, 255] : [250, 250, 250, 255]));
    const place = fitPlacement(img, base, layout, settings, "contain");
    const pinned = { ...settings, place };
    const small = imageToPattern(img, base, layout, pinned);
    const big = imageToPattern(img, resized(base, 35, 30), layout, pinned);
    for (let r = 0; r < 20; r++) for (let c = 0; c < 20; c++) expect(getRing(big, r, c)).toBe(getRing(small, r, c));
  });

  it("flattens transparency onto white instead of black", () => {
    const img = image(50, 50, () => [0, 0, 0, 0]);
    const p = imageToPattern(img, base, layout, { ...settings, knockout: false });
    expect(getRing(p, 5, 5)).toBe(WHITE);
  });

  it("keeps a thin dark line continuous with mode sampling + detail", () => {
    // 1 px line in a 400 px image: ~5% of each ring cell
    const img = image(400, 400, (_x, y) => (y >= 200 && y < 203 ? [10, 10, 10, 255] : [250, 250, 250, 255]));
    const p = imageToPattern(img, base, layout, { ...settings, detail: 30 });
    let rowWithLine = -1;
    for (let r = 0; r < p.rows; r++) if (getRing(p, r, 10) === BLACK) rowWithLine = r;
    expect(rowWithLine).toBeGreaterThan(0);
    const len = rowLength(p, rowWithLine);
    for (let c = 1; c < len - 1; c++) expect(getRing(p, rowWithLine, c)).toBe(BLACK);
  });

  it("knocks the image's background out to base metal", () => {
    const img = image(100, 100, (x, y) => (x > 40 && x < 60 && y > 40 && y < 60 ? [200, 20, 25, 255] : [250, 250, 250, 255]));
    const p = imageToPattern(img, base, layout, settings);
    expect(getRing(p, 1, 1)).toBe(SILVER);
    expect(getRing(p, 10, 10)).toBe(RED);
  });

  it("removes thin lines but keeps fill shapes", () => {
    // big red square plus a 2 px red hairline across the image
    const img = image(400, 400, (x, y) => ((x > 100 && x < 300 && y > 100 && y < 300) || (y >= 50 && y < 52) ? [200, 20, 25, 255] : [250, 250, 250, 255]));
    const p = imageToPattern(img, base, layout, { ...settings, detail: 30, thinLines: 1 });
    expect(getRing(p, 10, 10)).toBe(RED);
    for (let c = 0; c < 20; c++) expect([getRing(p, 2, c), getRing(p, 3, c)]).not.toContain(RED);
  });

  it("regrows outlines between shapes that only a thin line separates", () => {
    // two red blocks split by a 4 px black line (well under a ring), like touching letters
    const img = image(200, 200, (x, y) => (y < 40 || y >= 160 || x < 40 || x >= 160 ? [250, 250, 250, 255] : x >= 98 && x < 102 ? [10, 10, 10, 255] : [200, 20, 25, 255]));
    const p = imageToPattern(img, base, layout, { ...settings, thinLines: 1, outlines: [BLACK] });
    const middle = [7, 8, 9, 10, 11, 12].map((c) => getRing(p, 10, c));
    expect(middle).toContain(BLACK);
    expect(getRing(p, 10, 6)).toBe(RED);
  });

  it("grows an outline one ring per layer", () => {
    const img = image(200, 200, (x, y) => (Math.hypot(x - 100, y - 100) < 30 ? [200, 20, 25, 255] : [201, 204, 209, 255]));
    const p1 = imageToPattern(img, base, layout, { ...settings, outlines: [BLACK] });
    const p2 = imageToPattern(img, base, layout, { ...settings, outlines: [BLACK, BLACK] });
    const count = (p: typeof p1, c: number) => p.rings.filter((v) => v === c).length;
    expect(count(p1, RED)).toBe(count(p2, RED));
    expect(count(p2, BLACK)).toBeGreaterThan(count(p1, BLACK));
    expect(count(p1, BLACK)).toBeGreaterThan(0);
  });

  it("maps a 20x20 pixel image 1:1 onto a 20x20 ring grid with zero drift", () => {
    const img = image(20, 20, (x, y) => {
      if (x === y) return [200, 20, 25, 255]; // red diagonal
      if ((x + y) % 2 === 0) return [15, 15, 18, 255]; // black checker
      return [250, 250, 250, 255]; // white checker
    });
    const p = imageToPattern(img, base, layout, {
      ...settings,
      mapping: "grid",
      knockout: false,
      removeLone: false,
    });
    for (let r = 0; r < 20; r++) {
      for (let c = 0; c < 20; c++) {
        const expected = r === c ? RED : (r + c) % 2 === 0 ? BLACK : WHITE;
        expect(getRing(p, r, c)).toBe(expected);
      }
    }
  });

  it("detects upscaled 20x20 pixel art (200x200) and maps every square 1:1", () => {
    const img = image(200, 200, (x, y) => {
      const gx = Math.floor(x / 10), gy = Math.floor(y / 10);
      if (gx === 10 || gy === 10) return [200, 20, 25, 255];
      return (gx + gy) % 2 === 0 ? [15, 15, 18, 255] : [250, 250, 250, 255];
    });
    const info = detectPixelArt(img);
    expect(info.isPixelArt).toBe(true);
    expect(info.suggestedCols).toBe(20);
    expect(info.suggestedRows).toBe(20);
    expect(info.blockSize).toBe(10);

    const p = imageToPattern(img, base, layout, {
      ...settings,
      mapping: "grid",
      knockout: false,
      removeLone: false,
    });
    for (let r = 0; r < 20; r++) {
      for (let c = 0; c < 20; c++) {
        const expected = c === 10 || r === 10 ? RED : (r + c) % 2 === 0 ? BLACK : WHITE;
        expect(getRing(p, r, c)).toBe(expected);
      }
    }
  });

  it("edge knockout removes outer white background while preserving interior white", () => {
    // White outer background, black ring frame, white interior square
    const img = image(20, 20, (x, y) => {
      if (x < 3 || x > 16 || y < 3 || y > 16) return [250, 250, 250, 255];
      if (x < 6 || x > 13 || y < 6 || y > 13) return [15, 15, 18, 255];
      return [250, 250, 250, 255];
    });
    const p = imageToPattern(img, base, layout, {
      ...settings,
      mapping: "grid",
      knockout: true,
      knockoutMode: "edge",
      removeLone: false,
    });
    expect(getRing(p, 0, 0)).toBe(SILVER); // outer white knocked out to base metal
    expect(getRing(p, 4, 10)).toBe(BLACK); // black border preserved
    expect(getRing(p, 10, 10)).toBe(WHITE); // interior white preserved!
  });

  it("maps transparent pixels to EMPTY gaps when transparent='empty'", () => {
    const img = image(20, 20, (x, y) => (x >= 5 && x < 15 && y >= 5 && y < 15 ? [200, 20, 25, 255] : [0, 0, 0, 0]));
    const p = imageToPattern(img, base, layout, {
      ...settings,
      mapping: "grid",
      knockout: false,
      transparent: "empty",
      removeLone: false,
    });
    expect(getRing(p, 0, 0)).toBe(EMPTY);
    expect(getRing(p, 10, 10)).toBe(RED);
  });

  it("extractPaletteFromPixels snaps to real jump-ring colors and respects N-color limit", () => {
    const img = image(20, 20, (x) =>
      x < 8 ? [24, 22, 28, 255] : x < 14 ? [190, 28, 36, 255] : x < 17 ? [175, 22, 30, 255] : [235, 195, 28, 255],
    );
    const pal = extractPaletteFromPixels(img, 3, undefined, true);
    expect(pal.length).toBeLessThanOrEqual(3);
    const realHexes = new Set(JUMP_RING_COLORS.map((c) => c.hex));
    for (const c of pal) expect(realHexes.has(c.hex)).toBe(true);
  });

  it("every ring size in RING_SIZES has workable E4-1 layouts", () => {
    for (const s of RING_SIZES) {
      const ar = s.idMm / s.wireMm;
      expect(ar, ringSizeId(s)).toBeGreaterThanOrEqual(3.15);
      expect(ar, ringSizeId(s)).toBeLessThanOrEqual(6.8);
    }
    // Spot-check the tightest entry in RING_SIZES with the full geometric solver
    const tightest = [...RING_SIZES].sort((a, b) => a.idMm / a.wireMm - b.idMm / b.wireMm)[0];
    expect(validE41Layouts(tightest.idMm, tightest.wireMm).length).toBeGreaterThan(0);
  });

  it("brushDisk and fillSheet work cleanly on E4-1 grid", () => {
    expect(brushDisk(base, { row: 10, col: 10 }, 1)).toHaveLength(1);
    expect(brushDisk(base, { row: 10, col: 10 }, 2)).toHaveLength(7);
    expect(brushDisk(base, { row: 10, col: 10 }, 3)).toHaveLength(19);
    const filled = fillSheet(base, RED);
    expect(filled.rings.every((c) => c === RED)).toBe(true);
  });

  it("recommendGridSizes returns current, recommended, and exact pixel art options", () => {
    const img = image(20, 20, (x, y) => ((x + y) % 2 === 0 ? [20, 20, 24, 255] : [245, 245, 245, 255]));
    const recs = recommendGridSizes(img, { x0: 0, y0: 0, w: 20, h: 20 }, layout, 40, 30, detectPixelArt(img));
    expect(recs.some((r) => r.id === "current" && r.cols === 40 && r.rows === 30)).toBe(true);
    expect(recs.some((r) => r.id === "pixel" && r.cols === 20 && r.rows === 20 && r.recommended)).toBe(true);
  });

  it("pickLayout2D separates horizontal stretch from vertical drape monotonically", () => {
    const all = validE41Layouts(6.35, 1.63);
    const narrow = pickLayout2D(all, 0, 0.5);
    const wide = pickLayout2D(all, 1, 0.5);
    expect(wide.sx).toBeGreaterThan(narrow.sx);
    const compact = pickLayout2D(all, 0.5, 0);
    const hanging = pickLayout2D(all, 0.5, 1);
    expect(hanging.sy).toBeGreaterThan(compact.sy);
  });
});
