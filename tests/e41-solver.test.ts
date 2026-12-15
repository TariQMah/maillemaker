import { describe, expect, it } from "vitest";
import { solveE41 } from "../src/core/e41-solver.ts";

describe("solveE41", () => {
  // reference values from ~/Dev/chainmail/scripts/ring_geometry.py for ID 6.35, WD 1.63
  it.each([
    [0, 3.99, 4.99, 50],
    [0.5, 5.19, 4.99, 38],
    [1, 6.18, 4.99, 32],
  ])("relax %s matches the Python solver", (relax, sx, sy, tiltDeg) => {
    const l = solveE41(6.35, 1.63, relax);
    expect(l.sx).toBeCloseTo(sx, 2);
    expect(l.sy).toBeCloseTo(sy, 2);
    expect(Math.round((l.tilt * 180) / Math.PI)).toBe(tiltDeg);
  });

  it("rejects rings far too tight for E4-1", () => {
    expect(() => solveE41(2.6 * 1.6, 1.6)).toThrow(/no valid E4-1 layout/);
  });
});
