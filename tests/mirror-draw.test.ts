import { describe, expect, it } from "vitest";
import { mirror, mirrorPoints } from "../src/core/edit.ts";
import { newPattern, withRings } from "../src/core/pattern.ts";

const size = '16 SWG 1/4"';
const sheet = newPattern({ cols: 9, rows: 7, ringSize: size, rowMode: "alternating" });
const key = (pts: { row: number; col: number }[]) => pts.map((q) => `${q.row},${q.col}`).sort();

describe("mirrorPoints", () => {
  it("returns only the ring itself when mirroring is off", () => {
    expect(mirrorPoints(sheet, { row: 2, col: 1 }, "off")).toEqual([{ row: 2, col: 1 }]);
  });

  it("adds the left-right twin", () => {
    expect(key(mirrorPoints(sheet, { row: 2, col: 1 }, "x"))).toEqual(key([{ row: 2, col: 1 }, { row: 2, col: 7 }]));
    // odd rows are one ring shorter in alternating mode
    expect(key(mirrorPoints(sheet, { row: 1, col: 0 }, "x"))).toEqual(key([{ row: 1, col: 0 }, { row: 1, col: 7 }]));
  });

  it("adds the top-bottom twin", () => {
    expect(key(mirrorPoints(sheet, { row: 0, col: 3 }, "y"))).toEqual(key([{ row: 0, col: 3 }, { row: 6, col: 3 }]));
  });

  it("fills all four quadrants", () => {
    expect(key(mirrorPoints(sheet, { row: 0, col: 1 }, "xy"))).toEqual(
      key([{ row: 0, col: 1 }, { row: 0, col: 7 }, { row: 6, col: 1 }, { row: 6, col: 7 }]),
    );
  });

  it("does not repeat a ring that sits on the mirror line", () => {
    expect(mirrorPoints(sheet, { row: 3, col: 4 }, "xy").length).toBeLessThan(4);
    expect(key(mirrorPoints(sheet, { row: 3, col: 4 }, "xy"))).toEqual(key([{ row: 3, col: 3 }, { row: 3, col: 4 }]));
  });

  it("agrees with the Flip buttons: a painted ring lands where flipping the sheet would put it", () => {
    for (const axis of ["x", "y"] as const) {
      const painted = withRings(sheet, [{ row: 1, col: 2, color: 1 }]);
      const twin = mirrorPoints(sheet, { row: 1, col: 2 }, axis).find((q) => q.row !== 1 || q.col !== 2)!;
      expect(mirror(painted, axis).rings[twin.row * sheet.cols + twin.col]).toBe(1);
    }
  });
});
