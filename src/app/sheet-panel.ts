import { changeRingSize, kitRings } from "../core/inventory.ts";
// Sheet controls: ring size, grid size (rings / in / cm), quick presets, row mode, horizontal stretch & vertical drape.
import { gridForSize, patternStats } from "../core/counts.ts";
import { layoutStretch2D } from "../core/e41-solver.ts";
import { resized, type RowMode } from "../core/pattern.ts";
import { aspectRatio, e41FitLabel, findRingSize, RING_SIZES, ringSizeId } from "../core/ring-sizes.ts";
import { current, ensureLayouts, layout, onRefresh, resolveLayout, setPattern, setStatus, state } from "./state.ts";

const MM_PER = { in: 25.4, cm: 10, rings: 1 };
type SizeMode = keyof typeof MM_PER;
let sizeMode: SizeMode = "rings";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function render(): void {
  const p = current(), l = layout();
  if (!l) return;
  const s = findRingSize(p.ringSizes[0]);
  $<HTMLSelectElement>("ring-size").value = p.ringSizes[0];

  const info = $("ring-info");
  info.replaceChildren();
  for (const txt of [`Wire ${s.wireMm} mm`, `ID ${s.idMm} mm`, `AR ${aspectRatio(s).toFixed(1)} · ${e41FitLabel(s)}`]) {
    const chip = document.createElement("span");
    chip.className = "spec-chip";
    chip.textContent = txt;
    info.append(chip);
  }

  $<HTMLSelectElement>("row-mode").value = p.rowMode;

  const stretch = state.layouts ? layoutStretch2D(state.layouts, l) : { stretchX: 0.5, stretchY: 0.5 };
  const sx = p.stretchX ?? stretch.stretchX;
  const sy = p.stretchY ?? stretch.stretchY;
  $<HTMLInputElement>("stretch-x").value = String(sx.toFixed(2));
  $<HTMLInputElement>("stretch-y").value = String(sy.toFixed(2));
  $("stretch-x-val").textContent = `${Math.round(sx * 100)}%`;
  $("stretch-y-val").textContent = `${Math.round(sy * 100)}%`;

  $<HTMLSelectElement>("size-mode").value = sizeMode;
  document.querySelectorAll<HTMLButtonElement>("#size-mode-seg [data-size-mode]").forEach((b) => {
    b.classList.toggle("active", b.dataset.sizeMode === sizeMode);
  });

  const w = $<HTMLInputElement>("size-w"), h = $<HTMLInputElement>("size-h");
  if (sizeMode === "rings") {
    w.value = String(p.cols);
    h.value = String(p.rows);
    w.step = "1";
    h.step = "1";
  } else {
    const { widthMm, heightMm } = patternStats(p, l);
    w.value = (widthMm / MM_PER[sizeMode]).toFixed(1);
    h.value = (heightMm / MM_PER[sizeMode]).toFixed(1);
    w.step = "0.1";
    h.step = "0.1";
  }
}

async function apply(change: {
  ringSize?: string;
  stretchX?: number;
  stretchY?: number;
  rowMode?: RowMode;
  w?: number;
  h?: number;
  forceRings?: boolean;
}): Promise<void> {
  let p = current();
  const prevL = layout();
  const prev = prevL ? patternStats(p, prevL) : null;
  if (change.ringSize) p = changeRingSize(p, change.ringSize);
  if (change.stretchX !== undefined || change.stretchY !== undefined) {
    const curStretch = state.layouts && prevL ? layoutStretch2D(state.layouts, prevL) : { stretchX: 0.5, stretchY: 0.5 };
    p = {
      ...p,
      stretchX: change.stretchX ?? p.stretchX ?? curStretch.stretchX,
      stretchY: change.stretchY ?? p.stretchY ?? curStretch.stretchY,
    };
  }
  if (change.rowMode) p = resized(p, p.cols, p.rows, 0, change.rowMode);
  const layouts = await ensureLayouts(p.ringSizes[0]);
  const l = resolveLayout(layouts, p);
  if (!l) return;

  if (change.w !== undefined && change.h !== undefined) {
    if (sizeMode === "rings" || change.forceRings) {
      p = resized(p, Math.max(2, Math.round(change.w)), Math.max(2, Math.round(change.h)));
    } else {
      const g = gridForSize(change.w * MM_PER[sizeMode], change.h * MM_PER[sizeMode], p, l);
      p = resized(p, g.cols, g.rows);
    }
  } else if (sizeMode !== "rings" && prev && (change.ringSize || change.stretchX !== undefined || change.stretchY !== undefined)) {
    const g = gridForSize(prev.widthMm, prev.heightMm, p, l);
    p = resized(p, g.cols, g.rows);
  }
  try {
    await setPattern(p);
    setStatus("");
  } catch (error) {
    await ensureLayouts(current().ringSizes[0]);
    render();
    setStatus(error instanceof Error ? error.message : String(error), true);
  }
}

export function initSheetPanel(): void {
  const sel = $<HTMLSelectElement>("ring-size");
  for (const s of RING_SIZES) {
    const o = document.createElement("option");
    o.value = ringSizeId(s);
    o.textContent = `${ringSizeId(s)} (AR ${aspectRatio(s).toFixed(1)} · ${e41FitLabel(s)})${kitRings[o.value] !== undefined ? " · kit" : ""}`;
    sel.append(o);
  }
  sel.onchange = () => apply({ ringSize: sel.value });

  const sxInput = $<HTMLInputElement>("stretch-x");
  const syInput = $<HTMLInputElement>("stretch-y");
  sxInput.oninput = () => { $("stretch-x-val").textContent = `${Math.round(Number(sxInput.value) * 100)}%`; };
  syInput.oninput = () => { $("stretch-y-val").textContent = `${Math.round(Number(syInput.value) * 100)}%`; };
  sxInput.onchange = () => apply({ stretchX: Number(sxInput.value) });
  syInput.onchange = () => apply({ stretchY: Number(syInput.value) });

  $<HTMLSelectElement>("row-mode").onchange = (e) => apply({ rowMode: (e.target as HTMLSelectElement).value as RowMode });

  const setSizeMode = (mode: SizeMode) => {
    sizeMode = mode;
    render();
  };
  $<HTMLSelectElement>("size-mode").onchange = (e) => setSizeMode((e.target as HTMLSelectElement).value as SizeMode);
  document.querySelectorAll<HTMLButtonElement>("#size-mode-seg [data-size-mode]").forEach((btn) => {
    btn.onclick = () => setSizeMode(btn.dataset.sizeMode as SizeMode);
  });

  const onSize = () => {
    const w = Number($<HTMLInputElement>("size-w").value), h = Number($<HTMLInputElement>("size-h").value);
    if (w >= 2 && h >= 2) apply({ w, h });
  };
  $<HTMLInputElement>("size-w").onchange = onSize;
  $<HTMLInputElement>("size-h").onchange = onSize;

  document.querySelectorAll<HTMLButtonElement>("#size-presets [data-cols]").forEach((btn) => {
    btn.onclick = () => {
      const cols = Number(btn.dataset.cols), rows = Number(btn.dataset.rows);
      sizeMode = "rings";
      apply({ w: cols, h: rows, forceRings: true });
    };
  });

  onRefresh(render);
}
