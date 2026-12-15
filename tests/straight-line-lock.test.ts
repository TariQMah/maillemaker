import { describe, expect, it } from "vitest";
import { lockToStraightLine } from "../src/core/edit.ts";

describe("lockToStraightLine", () => {
  const start = { row: 4, col: 3 };
  it("keeps a mostly sideways stroke on the starting row", () => {
    expect(lockToStraightLine(start, { row: 5, col: 9 })).toEqual({ row: 4, col: 9 });
  });
  it("keeps a mostly up-down stroke on the starting column", () => {
    expect(lockToStraightLine(start, { row: 10, col: 4 })).toEqual({ row: 10, col: 3 });
  });
});
