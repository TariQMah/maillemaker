// Zero-glitch palette editor, toolbar color popover, quick-swatch dock, materials breakdown, interactive weave guide, and draft switcher.
import { patternStats, rowChart, rowChartText } from "../core/counts.ts";
import { fillSheet } from "../core/edit.ts";
import { kitRings } from "../core/inventory.ts";
import { EMPTY, type PaletteColor } from "../core/pattern.ts";
import { findRingSize } from "../core/ring-sizes.ts";
import type { Preview } from "./preview.ts";
import { adoptClaude, current, discardClaude, layout, onRefresh, setPattern, setStatus, showDraft, state } from "./state.ts";

const $ = (id: string) => document.getElementById(id)!;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  if (kids.length) node.append(...kids);
  return node;
}

const NEW_COLOR_CYCLE = ["#1f5fd1", "#1f9a3a", "#8a3fc2", "#e05892", "#149094", "#55595f", "#c79e54", "#8e1120"];

let previewRef: Preview | null = null;
let onSelectToolCallback: ((tool: "brush" | "eraser") => void) | null = null;
let onOpenColorsTabCallback: (() => void) | null = null;
const completedRows = new Set<number>();
let lastRowCount = 0;
let lastPaletteSig = "";
let lastPaletteLen = 0;

export function registerSidePanelHooks(opts: {
  preview: Preview;
  onSelectTool: (tool: "brush" | "eraser") => void;
  onOpenColorsTab: () => void;
}): void {
  previewRef = opts.preview;
  onSelectToolCallback = opts.onSelectTool;
  onOpenColorsTabCallback = opts.onOpenColorsTab;
}

function updateColor(i: number, change: Partial<PaletteColor>): void {
  const isIdentityChange = change.hex !== undefined || change.name !== undefined;
  setPattern({
    ...current(),
    palette: current().palette.map((x, j) =>
      j === i
        ? {
            ...x,
            ...change,
            ...(isIdentityChange ? { material: undefined, stock: undefined, stockBySize: undefined } : {}),
          }
        : x,
    ),
  });
}

/** Smooth in-place active color update — NEVER rebuilds DOM so native color pickers and inputs never glitch! */
export function selectColor(i: number, switchTool = false): void {
  state.color = i;
  if (switchTool) {
    if (i === EMPTY) onSelectToolCallback?.("eraser");
    else if (state.tool === "eraser" || state.tool === "pick") onSelectToolCallback?.("brush");
  }
  syncActiveSwatchClasses();
  renderBrush();
}

function syncActiveSwatchClasses(): void {
  document.querySelectorAll<HTMLElement>("#palette .swatch-row").forEach((row) => {
    const idx = Number(row.dataset.colorIndex);
    row.classList.toggle("active", idx === state.color);
  });
  document.querySelectorAll<HTMLElement>("#quick-palette .quick-swatch, #toolbar-popover-swatches .quick-swatch").forEach((btn) => {
    const idx = Number(btn.dataset.colorIndex);
    btn.classList.toggle("active", idx === state.color);
  });
}

function renderBrush(): void {
  const c = current().palette[state.color];
  const isGap = state.color === EMPTY;
  const name = isGap ? "No ring (gap)" : c?.name || "Unnamed";
  for (const id of ["brush-color", "toolbar-color-dot"]) {
    const chip = document.getElementById(id);
    if (!chip) continue;
    chip.classList.toggle("is-gap", isGap);
    chip.style.background = isGap ? "" : c?.hex ?? "transparent";
    chip.title = `Painting with ${name}`;
  }
  $("brush-name").textContent = name;
  const tbName = document.getElementById("toolbar-color-name");
  if (tbName) tbName.textContent = isGap ? "Gap" : name;
}

function paletteSignature(palette: PaletteColor[]): string {
  return palette.map((c) => `${c.name}|${c.hex}|${c.stock ?? ""}`).join(";");
}

function closeToolbarColorPopover(): void {
  const pop = document.getElementById("toolbar-palette-popover");
  const btn = document.getElementById("toolbar-color-btn");
  if (pop) pop.hidden = true;
  if (btn) btn.classList.remove("open");
}

function renderQuickPalette(): void {
  const p = current();
  const buildSwatches = (container: HTMLElement, closePopoverOnPick: boolean) => {
    container.replaceChildren();
    p.palette.forEach((c, i) => {
      const shortcut = i < 9 ? ` (${i + 1})` : "";
      const btn = el("button", {
        type: "button",
        className: "quick-swatch" + (i === state.color ? " active" : ""),
        title: `${c.name}${shortcut}`,
      });
      btn.dataset.colorIndex = String(i);
      btn.style.background = c.hex;
      btn.setAttribute("aria-label", `Select ${c.name}`);
      btn.onclick = () => {
        selectColor(i, true);
        if (closePopoverOnPick) closeToolbarColorPopover();
      };
      container.append(btn);
    });

    container.append(el("span", { className: "quick-swatch-sep" }));

    const gapBtn = el("button", {
      type: "button",
      className: "quick-swatch gap" + (state.color === EMPTY ? " active" : ""),
      title: "No ring / Gap (E)",
    });
    gapBtn.dataset.colorIndex = String(EMPTY);
    gapBtn.setAttribute("aria-label", "No ring gap eraser");
    gapBtn.onclick = () => {
      selectColor(EMPTY, true);
      if (closePopoverOnPick) closeToolbarColorPopover();
    };
    container.append(gapBtn);
  };

  const dock = $("quick-palette");
  buildSwatches(dock, false);
  const addBtn = el("button", {
    type: "button",
    className: "quick-swatch-add",
    textContent: "+",
    title: "Edit or add colors",
  });
  addBtn.onclick = () => onOpenColorsTabCallback?.();
  dock.append(addBtn);

  const popSwatches = document.getElementById("toolbar-popover-swatches");
  if (popSwatches) buildSwatches(popSwatches, true);
}

function renderPalette(force = false): void {
  const p = current();
  const sig = paletteSignature(p.palette);
  renderQuickPalette();

  const box = $("palette");
  const activeEl = document.activeElement;
  const editingInput = activeEl instanceof HTMLInputElement && box.contains(activeEl);
  // Only skip DOM rebuild if palette structure didn't change (prevents delete button from being blocked!)
  if (!force && sig === lastPaletteSig && box.children.length > 0) {
    syncActiveSwatchClasses();
    return;
  }
  if (!force && editingInput && p.palette.length === lastPaletteLen) {
    syncActiveSwatchClasses();
    return;
  }

  lastPaletteSig = sig;
  lastPaletteLen = p.palette.length;
  box.replaceChildren();

  p.palette.forEach((c, i) => {
    const row = el("div", { className: "swatch-row" + (i === state.color ? " active" : "") });
    row.dataset.colorIndex = String(i);

    const selectBtn = el("button", {
      type: "button",
      className: "swatch-select-btn",
      title: `Paint with ${c.name}${i < 9 ? ` (key ${i + 1})` : ""}`,
    });
    selectBtn.style.background = c.hex;
    selectBtn.setAttribute("aria-label", `Paint with ${c.name}`);
    selectBtn.onclick = () => selectColor(i, true);

    const name = el("input", { type: "text", value: c.name, title: "Color name", placeholder: "Name" });
    name.onfocus = () => { if (state.color !== i) selectColor(i); };
    name.onchange = () => {
      const trimmed = name.value.trim() || `color ${i + 1}`;
      lastPaletteSig = "";
      updateColor(i, { name: trimmed });
    };

    const stock = el("input", {
      type: "number",
      min: "0",
      placeholder: "—",
      title: "Rings on hand for this ring size",
      value: c.stock === undefined ? "" : String(c.stock),
    });
    stock.onfocus = () => { if (state.color !== i) selectColor(i); };
    stock.onchange = () => {
      lastPaletteSig = "";
      updateColor(i, { stock: stock.value === "" ? undefined : Math.max(0, Math.round(Number(stock.value))) });
    };

    const colorInput = el("input", {
      type: "color",
      className: "swatch-color-input",
      value: c.hex,
      title: `Pick color for ${c.name}`,
    });
    colorInput.setAttribute("aria-label", `Pick color for ${c.name}`);
    // Live GPU preview while dragging color picker — NO DOM destruction!
    colorInput.oninput = () => {
      const hex = colorInput.value;
      selectBtn.style.background = hex;
      document.querySelectorAll<HTMLElement>(`#quick-palette .quick-swatch[data-color-index="${i}"], #toolbar-popover-swatches .quick-swatch[data-color-index="${i}"]`)
        .forEach((q) => (q.style.background = hex));
      if (state.color === i) {
        $("brush-color").style.background = hex;
        const tbDot = document.getElementById("toolbar-color-dot");
        if (tbDot) tbDot.style.background = hex;
      }
      if (previewRef && layout()) {
        const live = { ...current(), palette: current().palette.map((x, j) => (j === i ? { ...x, hex } : x)) };
        previewRef.setPattern(live, layout()!, findRingSize(live.ringSizes[0]));
      }
    };
    colorInput.onchange = () => {
      lastPaletteSig = "";
      updateColor(i, { hex: colorInput.value });
    };

    const del = el("button", {
      type: "button",
      className: "del",
      textContent: "×",
      title: p.palette.length <= 1 ? "At least one color is required" : `Remove ${c.name}`,
      disabled: p.palette.length <= 1,
    });
    del.onclick = (e) => {
      e.stopPropagation();
      const cur = current();
      if (cur.palette.length <= 1) return;
      const palette = cur.palette.filter((_, j) => j !== i);
      const rings = cur.rings.map((r) => (r === EMPTY ? r : r === i ? 0 : r > i ? r - 1 : r));
      if (state.color === i) state.color = 0;
      else if (state.color > i) state.color--;
      lastPaletteSig = "";
      lastPaletteLen = 0;
      setPattern({ ...cur, palette, rings });
    };

    row.append(selectBtn, name, stock, colorInput, del);
    box.append(row);
  });

  const gap = el("div", {
    className: "swatch-row gap-row" + (state.color === EMPTY ? " active" : ""),
    title: "Paint with this (or press E) to remove rings for cut-outs and shaped edges",
  });
  gap.dataset.colorIndex = String(EMPTY);
  gap.append(el("span", { className: "gap-chip" }), el("span", { textContent: "No ring (cut-out gap)" }));
  gap.onclick = () => selectColor(EMPTY, true);
  box.append(gap);
}

function renderStats(): void {
  const p = current(), l = layout();
  if (!l) return;
  const s = patternStats(p, l, state.ringsPerHour);

  const cards = $("stats-cards");
  cards.replaceChildren();
  const addCard = (label: string, val: string, sub?: string) => {
    const card = el("div", { className: "metric-card" },
      el("span", { className: "m-label", textContent: label }),
      el("span", { className: "m-val", textContent: val }),
    );
    if (sub) card.append(el("span", { className: "m-sub", textContent: sub }));
    cards.append(card);
  };
  addCard("Total Rings", s.total.toLocaleString(), `${p.cols} × ${p.rows} grid`);
  addCard("Finished Size", `${(s.widthMm / 25.4).toFixed(1)} × ${(s.heightMm / 25.4).toFixed(1)} in`, `${(s.widthMm / 10).toFixed(1)} × ${(s.heightMm / 10).toFixed(1)} cm`);
  addCard("Weight", `${Math.round(s.weightGrams)} g`, `${(s.weightGrams / 28.35).toFixed(1)} oz`);
  addCard("Est. Time", s.hours === undefined ? "—" : `${s.hours.toFixed(1)} hrs`, s.hours === undefined ? "set speed below" : `@ ${state.ringsPerHour}/hr`);

  const table = $("counts") as HTMLTableElement;
  table.replaceChildren();
  const head = table.insertRow();
  for (const t of ["Color", "Rings", "Stock", "Status"]) head.append(el("th", { textContent: t }));
  for (const c of s.colors) {
    const tr = table.insertRow();
    const dot = el("span", { className: "dot" });
    dot.style.background = c.hex;
    const finish = tr.insertCell();
    finish.append(dot, c.name);
    const material = p.palette[c.index]?.material;
    if (material?.ringSize === p.ringSizes[0]) {
      finish.append(el("a", { className: "sku", href: material.url, target: "_blank", rel: "noopener noreferrer", textContent: material.sku, title: material.supplier }));
    }
    tr.insertCell().textContent = c.count.toLocaleString();
    tr.insertCell().textContent = c.stock === undefined ? "–" : (c.estimatedStock ? "≈" : "") + c.stock.toLocaleString();
    const short = tr.insertCell();
    if (c.stock === undefined) {
      short.textContent = "—";
    } else if (c.shortfall > 0) {
      short.textContent = `−${c.shortfall.toLocaleString()}`;
      short.className = "short";
    } else {
      short.textContent = "OK";
      short.className = "ok-cell";
    }
  }

  $("rows").textContent = rowChartText(p);
  renderWeaveGuide(p);
}

function renderWeaveGuide(p: ReturnType<typeof current>): void {
  if (p.rows !== lastRowCount) {
    completedRows.clear();
    lastRowCount = p.rows;
    if (state.highlightedRow !== null && state.highlightedRow >= p.rows) {
      state.highlightedRow = null;
      previewRef?.setHighlightedRow(null);
    }
  }
  const container = $("weave-rows");
  container.replaceChildren();
  const rows = rowChart(p);
  const doneCount = [...completedRows].filter((r) => r < rows.length).length;
  $("weave-progress-text").textContent = `${doneCount} / ${rows.length} rows woven`;
  $("weave-progress-fill").style.width = `${rows.length ? Math.round((doneCount / rows.length) * 100) : 0}%`;

  rows.forEach((runs, r) => {
    const isDone = completedRows.has(r);
    const isActive = state.highlightedRow === r;
    const item = el("div", { className: "weave-row-item" + (isDone ? " done" : "") + (isActive ? " active" : "") });
    const cb = el("input", { type: "checkbox", checked: isDone, title: `Mark row ${r + 1} woven` });
    cb.onclick = (e) => {
      e.stopPropagation();
      if (cb.checked) completedRows.add(r);
      else completedRows.delete(r);
      renderWeaveGuide(current());
    };
    const num = el("span", { className: "weave-row-num", textContent: `R${r + 1}` });
    const runsBox = el("div", { className: "weave-runs" });
    for (const run of runs) {
      const dot = el("span", { className: "dot" + (run.color === EMPTY ? " is-gap" : "") });
      if (run.color !== EMPTY) dot.style.background = p.palette[run.color]?.hex ?? "#f0f";
      const label = run.color === EMPTY ? "gap" : p.palette[run.color]?.name ?? String(run.color);
      runsBox.append(el("span", { className: "run-chip" }, dot, `${run.length} ${label}`));
    }
    item.onclick = () => {
      state.highlightedRow = state.highlightedRow === r ? null : r;
      previewRef?.setHighlightedRow(state.highlightedRow);
      renderWeaveGuide(current());
    };
    item.append(cb, num, runsBox);
    container.append(item);
  });
}

function renderDrafts(): void {
  $("drafts").hidden = !state.docs.claude;
  $("view-mine").classList.toggle("active", state.view === "mine");
  $("view-claude").classList.toggle("active", state.view === "claude");
  ($("btn-undo") as HTMLButtonElement).disabled = !state.docs[state.view]?.past.length;
  ($("btn-redo") as HTMLButtonElement).disabled = !state.docs[state.view]?.future.length;
}

function renderKitStock(): void {
  const kit = $("kit-stock-list");
  if (!kit || kit.children.length > 0) return;
  for (const [size, count] of Object.entries(kitRings)) {
    const tr = document.createElement("tr");
    tr.insertCell().textContent = size;
    tr.insertCell().textContent = "≈" + count.toLocaleString();
    kit.append(tr);
  }
}

export function initSidePanels(): void {
  renderKitStock();

  const tbColorBtn = document.getElementById("toolbar-color-btn");
  const tbPop = document.getElementById("toolbar-palette-popover");
  if (tbColorBtn && tbPop) {
    tbColorBtn.onclick = (e) => {
      e.stopPropagation();
      const willOpen = Boolean(tbPop.hidden);
      tbPop.hidden = !willOpen;
      tbColorBtn.classList.toggle("open", willOpen);
    };
    document.addEventListener("pointerdown", (e) => {
      if (!tbPop.hidden && !tbPop.contains(e.target as Node) && !tbColorBtn.contains(e.target as Node)) {
        closeToolbarColorPopover();
      }
    });
  }
  const manageBtn = document.getElementById("toolbar-popover-manage");
  if (manageBtn) {
    manageBtn.onclick = () => {
      closeToolbarColorPopover();
      onOpenColorsTabCallback?.();
    };
  }

  $("btn-add-color").onclick = () => {
    const p = current();
    const hex = NEW_COLOR_CYCLE[p.palette.length % NEW_COLOR_CYCLE.length];
    state.color = p.palette.length;
    lastPaletteSig = "";
    lastPaletteLen = 0;
    setPattern({ ...p, palette: [...p.palette, { name: `color ${p.palette.length + 1}`, hex }] });
  };

  $("btn-fill-sheet").onclick = () => {
    const p = current();
    setPattern(fillSheet(p, state.color, state.color !== EMPTY));
    const label = state.color === EMPTY ? "gaps" : p.palette[state.color]?.name ?? "active color";
    setStatus(`Filled sheet with ${label}`);
  };

  $("btn-reset-weave").onclick = () => {
    completedRows.clear();
    state.highlightedRow = null;
    previewRef?.setHighlightedRow(null);
    renderWeaveGuide(current());
  };

  ($("rph") as HTMLInputElement).onchange = (e) => {
    const v = Number((e.target as HTMLInputElement).value);
    state.ringsPerHour = v > 0 ? v : undefined;
    renderStats();
  };

  $("view-mine").onclick = () => showDraft("mine");
  $("view-claude").onclick = () => showDraft("claude");
  $("btn-adopt").onclick = async () => {
    await adoptClaude();
    setStatus("Kept suggestion (Undo to go back)");
  };
  $("btn-discard").onclick = async () => {
    await discardClaude();
    setStatus("Discarded suggestion");
  };

  onRefresh(() => renderPalette());
  onRefresh(renderBrush);
  onRefresh(renderStats);
  onRefresh(renderDrafts);
  renderPalette(true);
  renderBrush();
}
