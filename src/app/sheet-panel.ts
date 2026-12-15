import { changeRingSize, kitRings } from "../core/inventory.ts";
// Sheet controls: ring size, grid size (rings / in / cm), row mode, tight ↔ stretched.
import { gridForSize, patternStats } from "../core/counts.ts";
import { pickLayout } from "../core/e41-solver.ts";
import { resized, type RowMode } from "../core/pattern.ts";
import { aspectRatio, findRingSize, RING_SIZES, ringSizeId } from "../core/ring-sizes.ts";
import { current, ensureLayouts, layout, onRefresh, setPattern, setStatus } from "./state.ts";

const MM_PER = { in: 25.4, cm: 10, rings: 1 };
type SizeMode = keyof typeof MM_PER;
let sizeMode: SizeMode = "rings";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function render(): void {
  const p = current(), l = layout()!, s = findRingSize(p.ringSizes[0]);
  $<HTMLSelectElement>("ring-size").value = p.ringSizes[0];
  $("ring-info").textContent = `wire ${s.wireMm} mm · ID ${s.idMm} mm · AR ${aspectRatio(s).toFixed(1)}`;
  $<HTMLSelectElement>("row-mode").value = p.rowMode;
  $<HTMLInputElement>("relax").value = String(p.relax);
  $("relax-val").textContent = p.relax <= 0.15 ? "tight" : p.relax >= 0.85 ? "stretched" : "relaxed";
  $<HTMLSelectElement>("size-mode").value = sizeMode;
  const w = $<HTMLInputElement>("size-w"), h = $<HTMLInputElement>("size-h");
  if (sizeMode === "rings") {
    w.value = String(p.cols);
    h.value = String(p.rows);
  } else {
    const { widthMm, heightMm } = patternStats(p, l);
    w.value = (widthMm / MM_PER[sizeMode]).toFixed(1);
    h.value = (heightMm / MM_PER[sizeMode]).toFixed(1);
  }
}

async function apply(change: { ringSize?: string; relax?: number; rowMode?: RowMode; w?: number; h?: number }): Promise<void> {
  let p = current();
  const prevL = layout();
  const prev = prevL ? patternStats(p, prevL) : null;
  if (change.ringSize) p = changeRingSize(p,change.ringSize);
  if (change.relax !== undefined) p = { ...p, relax: change.relax };
  if (change.rowMode) p = resized(p, p.cols, p.rows, 0, change.rowMode);
  const l = pickLayout(await ensureLayouts(p.ringSizes[0]), p.relax);
  if (change.w !== undefined && change.h !== undefined) {
    if (sizeMode === "rings") {
      p = resized(p, Math.round(change.w), Math.round(change.h));
    } else {
      const g = gridForSize(change.w * MM_PER[sizeMode], change.h * MM_PER[sizeMode], p, l);
      p = resized(p, g.cols, g.rows);
    }
  } else if (sizeMode !== "rings" && prev && (change.ringSize || change.relax !== undefined)) {
    // in physical-size mode, keep the finished size when ring size or tightness changes
    const g = gridForSize(prev.widthMm, prev.heightMm, p, l);
    p = resized(p, g.cols, g.rows);
  }
  try { await setPattern(p); setStatus(""); } catch (error) { await ensureLayouts(current().ringSizes[0]); render(); setStatus(String(error)); }
}

export function initSheetPanel(): void {
  const sel = $<HTMLSelectElement>("ring-size");
  for (const s of RING_SIZES) {
    const o = document.createElement("option");
    o.value = ringSizeId(s);
    o.textContent = `${ringSizeId(s)}  (AR ${aspectRatio(s).toFixed(1)})${kitRings[o.value] !== undefined ? " · kit" : ""}`;
    sel.append(o);
  }
  sel.onchange = () => apply({ ringSize: sel.value });
  $<HTMLInputElement>("relax").onchange = (e) => apply({ relax: Number((e.target as HTMLInputElement).value) });
  $<HTMLSelectElement>("row-mode").onchange = (e) => apply({ rowMode: (e.target as HTMLSelectElement).value as RowMode });
  $<HTMLSelectElement>("size-mode").onchange = (e) => {
    sizeMode = (e.target as HTMLSelectElement).value as SizeMode;
    render();
  };
  const onSize = () => {
    const w = Number($<HTMLInputElement>("size-w").value), h = Number($<HTMLInputElement>("size-h").value);
    if (w > 0 && h > 0) apply({ w, h });
  };
  $<HTMLInputElement>("size-w").onchange = onSize;
  $<HTMLInputElement>("size-h").onchange = onSize;
  onRefresh(render);
}
