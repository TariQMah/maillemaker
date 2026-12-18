import { inferColorMetal } from "./catalog.ts";
import type { E41Layout } from "./e41-solver.ts";
import { inventoryFor } from "./inventory.ts";
import { isPreciousMetal, metalDensity } from "./metals.ts";
import { EMPTY, rowLength, type Pattern } from "./pattern.ts";
import { findRingSize, ringMassGrams } from "./ring-sizes.ts";

export interface ColorCount {
  index: number;
  name: string;
  hex: string;
  count: number;
  stock?: number;
  estimatedStock?: boolean;
  shortfall: number; // 0 when stock is unknown or enough
}

export interface PatternStats {
  colors: ColorCount[]; // only colors used, most rings first
  total: number;
  widthMm: number;
  heightMm: number;
  weightGrams: number;
  hours?: number;
}

export function countRings(p: Pattern): Map<number, number> {
  const counts = new Map<number, number>();
  for (const c of p.rings) if (c !== EMPTY) counts.set(c, (counts.get(c) ?? 0) + 1);
  return counts;
}

/** Finished sheet size: outermost ring edges, with rings tilted per the layout. */
export function sheetSizeMm(p: Pattern, layout: E41Layout): { widthMm: number; heightMm: number } {
  const s = findRingSize(p.ringSizes[0]);
  const bigR = (s.idMm + s.wireMm) / 2;
  const halfX = bigR * Math.cos(layout.tilt) + s.wireMm / 2;
  const halfY = bigR + s.wireMm / 2;
  const shift = p.rows > 1 && p.rowMode === "equal" ? layout.sx / 2 : 0;
  return {
    widthMm: (p.cols - 1) * layout.sx + shift + 2 * halfX,
    heightMm: (p.rows - 1) * layout.sy + 2 * halfY,
  };
}

export function patternStats(p: Pattern, layout: E41Layout, ringsPerHour?: number): PatternStats {
  const counts = countRings(p);
  const colors: ColorCount[] = [...counts.entries()]
    .map(([index, count]) => {
      const c = p.palette[index];

      const inventory = inventoryFor(p.ringSizes[0],c);
      return {
        index,
        name: c?.name ?? `color ${index}`,
        hex: c?.hex ?? "#ff00ff",
        count,
        stock: inventory?.count,
        estimatedStock: inventory?.estimated,
        shortfall: inventory ? Math.max(0,count-inventory.count) : 0,
      };
    })
    .sort((a, b) => b.count - a.count);
  const total = colors.reduce((n, c) => n + c.count, 0);
  const ringSpec = findRingSize(p.ringSizes[0]);
  let weightGrams = 0;
  for (const c of colors) {
    const sw = p.palette[c.index];
    const density = sw ? metalDensity(inferColorMetal(sw, p.defaultMetal)) : 2.7;
    weightGrams += c.count * ringMassGrams(ringSpec, density);
  }
  return {
    colors,
    total,
    ...sheetSizeMm(p, layout),
    weightGrams,
    hours: ringsPerHour && ringsPerHour > 0 ? total / ringsPerHour : undefined,
  };
}

export interface RowRun {
  color: number;
  length: number;
}

/** Color runs per row, left to right, top row first. */
export function rowChart(p: Pattern): RowRun[][] {
  const out: RowRun[][] = [];
  for (let r = 0; r < p.rows; r++) {
    const runs: RowRun[] = [];
    for (let c = 0; c < rowLength(p, r); c++) {
      const color = p.rings[r * p.cols + c];
      const last = runs[runs.length - 1];
      if (last && last.color === color) last.length++;
      else runs.push({ color, length: 1 });
    }
    out.push(runs);
  }
  return out;
}

export function rowChartText(p: Pattern): string {
  return rowChart(p)
    .map((runs, r) => {
      const total = runs.reduce((n, x) => n + (x.color === EMPTY ? 0 : x.length), 0);
      const body = runs.map((x) => `${x.length} ${x.color === EMPTY ? "gap" : p.palette[x.color]?.name ?? x.color}`).join(", ");
      return `row ${String(r + 1).padStart(3)} (${total}): ${body}`;
    })
    .join("\n");
}

/** Standalone fabrication text export: header, estimated dimensions, BOM with optional spare %, and row-by-row runs. */
export function fabricationReportText(
  p: Pattern,
  layout: E41Layout,
  opts: { projectName?: string; ringsPerHour?: number; sparePct?: number } = {},
): string {
  const s = patternStats(p, layout, opts.ringsPerHour);
  const spare = Math.max(0, opts.sparePct ?? 0);
  const allPrecious = s.colors.length > 0 && s.colors.every((c) => isPreciousMetal(inferColorMetal(p.palette[c.index], p.defaultMetal)));
  const ozTxt = allPrecious ? `${(s.weightGrams / 31.1035).toFixed(2)} troy oz` : `${(s.weightGrams / 28.3495).toFixed(1)} oz`;
  const lines: string[] = [
    `${opts.projectName || "Untitled Maille Pattern"} — Maillemaker E4-1 Build Sheet`,
    `Ring size: ${p.ringSizes[0]} | Grid: ${p.cols} × ${p.rows} (${p.rowMode} rows) | Total rings: ${s.total.toLocaleString()}`,
    `Estimated finished size: ${(s.widthMm / 25.4).toFixed(1)} × ${(s.heightMm / 25.4).toFixed(1)} in (${(s.widthMm / 10).toFixed(1)} × ${(s.heightMm / 10).toFixed(1)} cm) — estimate only`,
    `Estimated weight: ${Math.round(s.weightGrams)} g (${ozTxt})${s.hours !== undefined ? ` | Est. time: ${s.hours.toFixed(1)} h` : ""}`,
    `Weave direction: Row 1 at top, left → right`,
    "",
    `MATERIALS${spare > 0 ? ` (includes +${spare}% spare)` : ""}:`,
  ];
  for (const c of s.colors) {
    const buy = spare > 0 ? Math.ceil(c.count * (1 + spare / 100)) : c.count;
    lines.push(`  [${c.index + 1}] ${c.name}: ${c.count.toLocaleString()} rings${spare > 0 ? ` (buy ${buy.toLocaleString()})` : ""}`);
  }
  lines.push("", "ROW-BY-ROW ASSEMBLY:", rowChartText(p));
  return lines.join("\n");
}

/** Grid size (cols × rows) whose finished sheet is closest to the given size. */
export function gridForSize(widthMm: number, heightMm: number, p: Pick<Pattern, "rowMode" | "ringSizes">, layout: E41Layout): { cols: number; rows: number } {
  const s = findRingSize(p.ringSizes[0]);
  const bigR = (s.idMm + s.wireMm) / 2;
  const halfX = bigR * Math.cos(layout.tilt) + s.wireMm / 2;
  const halfY = bigR + s.wireMm / 2;
  const shift = p.rowMode === "equal" ? layout.sx / 2 : 0;
  return {
    cols: Math.max(2, Math.round((widthMm - 2 * halfX - shift) / layout.sx) + 1),
    rows: Math.max(2, Math.round((heightMm - 2 * halfY) / layout.sy) + 1),
  };
}
