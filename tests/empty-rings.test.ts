import { describe, expect, it } from "vitest";
import { rowChartText } from "../src/core/counts.ts";
import { EMPTY, newPattern, withRings } from "../src/core/pattern.ts";

const base = newPattern({ cols: 5, rows: 3, ringSize: '16 SWG 1/4"', rowMode: "alternating" });
const holed = withRings(base, [{ row: 0, col: 1, color: EMPTY }, { row: 0, col: 2, color: EMPTY }]);

describe("empty (no ring) slots", () => {
  it("are listed as gaps in the row list and left out of the row's ring total", () => {
    expect(rowChartText(holed).split("\n")[0]).toBe(`row   1 (3): 1 ${base.palette[0].name}, 2 gap, 2 ${base.palette[0].name}`);
  });
});
