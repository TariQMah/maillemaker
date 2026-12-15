// Ring-grid cleanup: remove lone rings, merge small regions, grow outlines around shapes.
import { neighbors } from "./edit.ts";
import { EMPTY, rowLength, type Pattern } from "./pattern.ts";

function mostCommon(values: number[]): number {
  const counts = new Map<number, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
}

/** A ring with no same-colored neighbor takes its neighbors' most common color. */
export function cleanupLone(p: Pattern): Pattern {
  const rings = p.rings.slice();
  for (let r = 0; r < p.rows; r++) {
    for (let c = 0; c < rowLength(p, r); c++) {
      const me = p.rings[r * p.cols + c];
      const ns = neighbors(p, r, c).map(([rr, cc]) => p.rings[rr * p.cols + cc]);
      if (ns.length && !ns.includes(me)) rings[r * p.cols + c] = mostCommon(ns);
    }
  }
  return { ...p, rings };
}

/** Connected same-color regions smaller than `minSize` take the most common color around them. */
export function cleanupSmallRegions(p: Pattern, minSize: number): Pattern {
  const rings = p.rings.slice();
  const seen = new Uint8Array(rings.length);
  for (let r = 0; r < p.rows; r++) {
    for (let c = 0; c < rowLength(p, r); c++) {
      const start = r * p.cols + c;
      if (seen[start] || rings[start] === EMPTY) continue;
      const color = p.rings[start];
      const region: number[] = [], border: number[] = [];
      const stack: [number, number][] = [[r, c]];
      seen[start] = 1;
      while (stack.length) {
        const [rr, cc] = stack.pop()!;
        region.push(rr * p.cols + cc);
        for (const [nr, nc] of neighbors(p, rr, cc)) {
          const ni = nr * p.cols + nc;
          if (p.rings[ni] !== color) border.push(p.rings[ni]);
          else if (!seen[ni]) {
            seen[ni] = 1;
            stack.push([nr, nc]);
          }
        }
      }
      if (region.length < minSize && border.length) {
        const fill = mostCommon(border);
        for (const i of region) rings[i] = fill;
      }
    }
  }
  return { ...p, rings };
}

/**
 * Grow outline layers around shapes, one ring per layer (inside → out). Shapes are rings whose color is not in
 * `into`; each layer claims the not-yet-claimed `into`-colored rings that touch a shape or an earlier layer.
 */
export function growOutlines(p: Pattern, into: number[], layers: number[]): Pattern {
  const rings = p.rings.slice();
  const claimed = new Uint8Array(rings.length);
  for (let i = 0; i < rings.length; i++) claimed[i] = rings[i] !== EMPTY && !into.includes(rings[i]) ? 1 : 0;
  for (const color of layers) {
    const take: number[] = [];
    for (let r = 0; r < p.rows; r++) {
      for (let c = 0; c < rowLength(p, r); c++) {
        const i = r * p.cols + c;
        if (claimed[i] || rings[i] === EMPTY) continue;
        if (neighbors(p, r, c).some(([rr, cc]) => claimed[rr * p.cols + cc])) take.push(i);
      }
    }
    for (const i of take) {
      rings[i] = color;
      claimed[i] = 1;
    }
  }
  return { ...p, rings };
}
