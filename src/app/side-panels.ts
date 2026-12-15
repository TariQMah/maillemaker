// Palette editor, ring counts/stats, row list, and the draft switcher.
import { patternStats, rowChartText } from "../core/counts.ts";
import { EMPTY, type PaletteColor } from "../core/pattern.ts";
import { adoptClaude, current, discardClaude, layout, onRefresh, setPattern, setStatus, showDraft, state } from "./state.ts";

const $ = (id: string) => document.getElementById(id)!;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}): HTMLElementTagNameMap[K] {
  return Object.assign(document.createElement(tag), props);
}

function updateColor(i: number, change: Partial<PaletteColor>): void {
  setPattern({ ...current(), palette: current().palette.map((x, j) => (j === i ? { ...x, ...change, ...((change.hex || change.name !== undefined) ? {material:undefined, stock:undefined, stockBySize:undefined} : {}) } : x)) });
}

export function selectColor(i: number): void {
  state.color = i;
  renderPalette();
  renderBrush();
}

function renderBrush(): void {
  const c = current().palette[state.color];
  const name = state.color === EMPTY ? "no ring" : c?.name ?? "";
  const chip = $("brush-color");
  chip.style.background = c?.hex ?? "transparent";
  chip.title = `Painting with ${name}`;
  $("brush-name").textContent = name;
}

function renderPalette(): void {
  const p = current(), box = $("palette");
  box.replaceChildren();
  p.palette.forEach((c, i) => {
    const row = el("div", { className: "swatch-row" + (i === state.color ? " active" : ""), title: "Click to paint with this color" });
    const color = el("input", { type: "color", value: c.hex });
    color.onchange = () => updateColor(i, { hex: color.value });
    const name = el("input", { type: "text", value: c.name });
    name.onchange = () => updateColor(i, { name: name.value });
    const stock = el("input", { type: "number", min: "0", placeholder: "stock", title: "Rings on hand", value: c.stock === undefined ? "" : String(c.stock) });
    stock.onchange = () => updateColor(i, { stock: stock.value === "" ? undefined : Math.max(0, Math.round(Number(stock.value))) });
    const del = el("button", { className: "del", textContent: "×", title: `Remove ${c.name} (its rings become ${p.palette[i === 0 ? 1 : 0]?.name})`, disabled: p.palette.length <= 1 });
    del.onclick = (e) => {
      e.stopPropagation();
      const palette = p.palette.filter((_, j) => j !== i);
      const rings = p.rings.map((r) => (r === EMPTY ? r : r === i ? 0 : r > i ? r - 1 : r));
      state.color = Math.min(state.color, palette.length - 1);
      setPattern({ ...p, palette, rings });
    };
    // clicking anywhere on the row (swatch, name, stock) picks the brush color
    row.addEventListener("pointerdown", () => {
      if (state.color !== i) selectColor(i);
    });
    row.append(color, name, stock, del);
    box.append(row);
  });
  const gap = el("div", { className: "swatch-row gap-row" + (state.color === EMPTY ? " active" : ""), title: "Paint with this to remove rings: for non-rectangular shapes and cut-outs" });
  gap.append(el("span", { className: "gap-chip" }), el("span", { textContent: "No ring (gap)" }));
  gap.addEventListener("pointerdown", () => selectColor(EMPTY));
  box.append(gap);
}

function renderStats(): void {
  const p = current(), s = patternStats(p, layout()!, state.ringsPerHour);
  const table = $("counts") as HTMLTableElement;
  table.replaceChildren();
  const head = table.insertRow();
  for (const t of ["color", "rings", "stock", "short"]) head.append(el("th", { textContent: t }));
  for (const c of s.colors) {
    const tr = table.insertRow();
    const dot = el("span", { className: "dot" });
    dot.style.background = c.hex;
    const finish = tr.insertCell();
    finish.append(dot, c.name);
    const material = p.palette[c.index].material;
    if (material?.ringSize === p.ringSizes[0]) {
      finish.append(el("a", { className:"sku", href:material.url, target:"_blank", rel:"noopener noreferrer", textContent:material.sku, title:material.supplier }));
    }
    tr.insertCell().textContent = c.count.toLocaleString();
    tr.insertCell().textContent = c.stock === undefined ? "–" : (c.estimatedStock ? "≈" : "") + c.stock.toLocaleString();
    const short = tr.insertCell();
    short.textContent = c.stock === undefined ? "" : c.shortfall ? c.shortfall.toLocaleString() : "ok";
    if (c.shortfall) short.className = "short";
  }
  const dl = $("stats");
  dl.replaceChildren();
  const add = (k: string, v: string) => dl.append(el("dt", { textContent: k }), el("dd", { textContent: v }));
  add("total rings", s.total.toLocaleString());
  add("grid", `${p.cols} × ${p.rows} rows`);
  add("estimated size", `${(s.widthMm / 25.4).toFixed(1)} × ${(s.heightMm / 25.4).toFixed(1)} in (${(s.widthMm / 10).toFixed(1)} × ${(s.heightMm / 10).toFixed(1)} cm)`);
  add("weight", `${Math.round(s.weightGrams)} g (${(s.weightGrams / 28.35).toFixed(1)} oz)`);
  add("time", s.hours === undefined ? "set your speed below" : `${s.hours.toFixed(1)} h`);
  const limit = $("size-warning");
  limit.hidden = s.widthMm <= 381 && s.heightMm <= 381;
  $("rows").textContent = rowChartText(p);
}

function renderDrafts(): void {
  $("drafts").hidden = !state.docs.claude;
  $("view-mine").classList.toggle("active", state.view === "mine");
  $("view-claude").classList.toggle("active", state.view === "claude");
  ($("btn-undo") as HTMLButtonElement).disabled = !state.docs[state.view]?.past.length;
  ($("btn-redo") as HTMLButtonElement).disabled = !state.docs[state.view]?.future.length;
}

export function initSidePanels(): void {
  $("btn-add-color").onclick = () => {
    const p = current();
    state.color = p.palette.length;
    setPattern({ ...p, palette: [...p.palette, { name: "new color", hex: "#888888" }] });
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
    setStatus("Kept the suggestion (Undo to go back)");
  };
  $("btn-discard").onclick = async () => {
    await discardClaude();
    setStatus("Discarded agent draft");
  };
  onRefresh(renderPalette);
  onRefresh(renderBrush);
  onRefresh(renderStats);
  onRefresh(renderDrafts);
}
