// Pattern model. Rings are stored row-major in a cols × rows grid.
// In "alternating" row mode, odd rows hold cols − 1 rings and their last slot is unused (EMPTY).

import paletteData from "../../data/palette.json";

export const EMPTY = -1;

export interface PaletteColor {
  stockBySize?: Record<string, number>;
  material?: { ringSize: string; supplier: string; sku: string; url: string };
  name: string;
  hex: string;
  stock?: number; // rings on hand, user-entered
}

export type RowMode = "equal" | "alternating";

export interface Pattern {
  referenceImage?: string; // Embedded thumbnail used for design review.
  cols: number;
  rows: number;
  rowMode: RowMode;
  palette: PaletteColor[];
  /** palette index per slot, EMPTY for unused slots */
  rings: number[];
  /** ring size table (v1 uses one entry) and per-slot index into it */
  ringSizes: string[];
  sizeIndex: number[];
  relax: number;
  stretchX?: number;
  stretchY?: number;
}

export const DEFAULT_PALETTE: PaletteColor[] = paletteData.colors;

export function rowLength(p: Pick<Pattern, "cols" | "rowMode">, row: number): number {
  return p.rowMode === "alternating" && row % 2 === 1 ? p.cols - 1 : p.cols;
}

export function slotExists(p: Pattern, row: number, col: number): boolean {
  return row >= 0 && row < p.rows && col >= 0 && col < rowLength(p, row);
}

export function newPattern(opts: {
  cols: number;
  rows: number;
  rowMode?: RowMode;
  ringSize: string;
  palette?: PaletteColor[];
  background?: number;
  relax?: number;
}): Pattern {
  const rowMode = opts.rowMode ?? "equal";
  const { cols, rows } = opts;
  const rings: number[] = new Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      rings[r * cols + c] = c < rowLength({ cols, rowMode }, r) ? (opts.background ?? 0) : EMPTY;
    }
  }
  return {
    cols,
    rows,
    rowMode,
    palette: (opts.palette ?? DEFAULT_PALETTE).map((c) => ({ ...c })),
    rings,
    ringSizes: [opts.ringSize],
    sizeIndex: new Array(cols * rows).fill(0),
    relax: opts.relax ?? 0.5,
  };
}

export function getRing(p: Pattern, row: number, col: number): number {
  return slotExists(p, row, col) ? p.rings[row * p.cols + col] : EMPTY;
}

/** Copy of the pattern with some rings recolored. */
export function withRings(p: Pattern, changes: { row: number; col: number; color: number }[]): Pattern {
  const rings = p.rings.slice();
  for (const { row, col, color } of changes) {
    if (slotExists(p, row, col)) rings[row * p.cols + col] = color;
  }
  return { ...p, rings };
}

/** Resize keeping existing rings anchored top-left; new slots get `fill`. */
export function resized(p: Pattern, cols: number, rows: number, fill = 0, rowMode = p.rowMode): Pattern {
  const next = newPattern({ cols, rows, rowMode, ringSize: p.ringSizes[0], palette: p.palette, background: fill, relax: p.relax });
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < rowLength(next, r); c++) {
      const old = getRing(p, r, c);
      if (old !== EMPTY) next.rings[r * cols + c] = old;
    }
  }
  return { ...next, referenceImage: p.referenceImage, stretchX: p.stretchX, stretchY: p.stretchY };
}
