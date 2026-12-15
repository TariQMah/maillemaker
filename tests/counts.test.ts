import { describe, expect, it } from "vitest";
import { countRings, patternStats, rowChart } from "../src/core/counts.ts";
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

  it("reports shortfall only when stock is set", () => {
    const p = newPattern({ cols: 4, rows: 4, ringSize: size });
    p.palette[0].stock = 10;
    const s = patternStats(p, layout);
    expect(s.colors[0].shortfall).toBe(6);
  });

  it("16 SWG 1/4 ring weighs about 0.14 g", () => {
    expect(ringMassGrams(findRingSize(size))).toBeCloseTo(0.14, 1);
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
