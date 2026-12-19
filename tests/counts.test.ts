import { describe, expect, it } from "vitest";
import { countRings, patternStats, rowChart, sheetSizeMm, sizeRangeMm, sizeRangeText } from "../src/core/counts.ts";
import { validE41Layouts } from "../src/core/e41-solver.ts";
import { EMPTY, newPattern, rowLength, withRings } from "../src/core/pattern.ts";
import { findRingSize, ringMassGrams } from "../src/core/ring-sizes.ts";

const layout = { sx: 5.2, sy: 5.0, tilt: (38 * Math.PI) / 180 };
const size = '16 SWG 1/4"';

describe("counts", () => {
  it("total equals the number of real slots in both row modes", () => {
    expect(patternStats(newPattern({ cols: 10, rows: 5, ringSize: size }), layout).total).toBe(50);
    expect(patternStats(newPattern({ cols: 10, rows: 5, ringSize: size, rowMode: "alternating" }), layout).total).toBe(48);
  });

  it("per-color counts match the grid exactly", () => {
    let p = newPattern({ cols: 6, rows: 4, ringSize: size });
    p = withRings(p, [
      { row: 0, col: 0, color: 1 },
      { row: 1, col: 2, color: 1 },
      { row: 3, col: 5, color: 2 },
    ]);
    const counts = countRings(p);
    expect(counts.get(0)).toBe(21);
    expect(counts.get(1)).toBe(2);
    expect(counts.get(2)).toBe(1);
    let manual = 0;
    for (const c of p.rings) if (c !== EMPTY) manual++;
    expect([...counts.values()].reduce((a, b) => a + b)).toBe(manual);
  });

  it("16 SWG 1/4 ring weighs about 0.14 g", () => {
    expect(ringMassGrams(findRingSize(size))).toBeCloseTo(0.14, 1);
  });

  it("finished size range spans every valid weave spacing", () => {
    const s = findRingSize(size);
    const layouts = validE41Layouts(s.idMm, s.wireMm);
    const p = newPattern({ cols: 20, rows: 20, ringSize: size });
    const range = sizeRangeMm(p, layouts);
    expect(range.width[0]).toBeLessThan(range.width[1]);
    for (const l of layouts) {
      const { widthMm, heightMm } = sheetSizeMm(p, l);
      expect(widthMm).toBeGreaterThanOrEqual(range.width[0]);
      expect(widthMm).toBeLessThanOrEqual(range.width[1]);
      expect(heightMm).toBeGreaterThanOrEqual(range.height[0]);
      expect(heightMm).toBeLessThanOrEqual(range.height[1]);
    }
  });

  it("size range text rounds outward, so it never reads as one exact number", () => {
    const p = newPattern({ cols: 20, rows: 20, ringSize: size });
    expect(sizeRangeText(p, [layout], "in")).toMatch(/^(\d+\.\d)–(?!\1)\d+\.\d × (\d+\.\d)–(?!\2)\d+\.\d in$/);
    expect(sizeRangeText(p, [layout], "cm")).toMatch(/ cm$/);
  });

  it("row chart runs add up to each row's length", () => {
    const p = withRings(newPattern({ cols: 7, rows: 3, ringSize: size, rowMode: "alternating" }), [{ row: 1, col: 3, color: 2 }]);
    rowChart(p).forEach((runs, r) => expect(runs.reduce((n, x) => n + x.length, 0)).toBe(rowLength(p, r)));
    expect(rowChart(p)[1]).toEqual([
      { color: 0, length: 3 },
      { color: 2, length: 1 },
      { color: 0, length: 2 },
    ]);
  });
});
