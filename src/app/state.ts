import { sheetSizeMm } from "../core/counts.ts";
// App state: the user's design and Claude's draft (each with undo history), the solved layouts, and change listeners.
import { pickLayout, type E41Layout } from "../core/e41-solver.ts";
import type { MirrorMode } from "../core/edit.ts";
import { commit, createHistory, redo, undo, type History } from "../core/history.ts";
import { newPattern, type Pattern } from "../core/pattern.ts";
import { findRingSize } from "../core/ring-sizes.ts";
import { getLayouts } from "./layouts.ts";

export type DraftName = "mine" | "claude";
export type Tool = "brush" | "eraser" | "fill" | "pick" | "replace" | "pan" | "image";
export type ViewMode = "3d" | "2d";
export type BackdropMode = "dark" | "slate" | "light";

export const state = {
  docs: { mine: createHistory(newPattern({ cols: 20, rows: 20, ringSize: '16 SWG 1/4"' })), claude: null } as Record<DraftName, History<Pattern> | null>,
  view: "mine" as DraftName,
  layouts: null as E41Layout[] | null,
  layoutsFor: "",
  tool: "brush" as Tool,
  brushSize: 1,
  mirror: "off" as MirrorMode,
  color: 1,
  viewMode: "3d" as ViewMode,
  backdrop: "dark" as BackdropMode,
  highlightedRow: null as number | null,
  ringsPerHour: undefined as number | undefined,
};

const listeners: (() => void)[] = [];
export function onRefresh(fn: () => void): void {
  listeners.push(fn);
}

export function current(draft: DraftName = state.view): Pattern {
  return (state.docs[draft] ?? state.docs.mine)!.present;
}

export function layout(): E41Layout | null {
  return state.layouts ? pickLayout(state.layouts, current().relax) : null;
}

let toastTimer = 0;
export function setStatus(text: string, isError = false): void {
  const el = document.getElementById("status");
  if (el) el.textContent = text;
  const toast = document.getElementById("toast");
  if (!toast) return;
  clearTimeout(toastTimer);
  if (!text) {
    toast.hidden = true;
    return;
  }
  toast.textContent = text;
  toast.classList.toggle("error", isError);
  toast.hidden = false;
  toastTimer = window.setTimeout(() => {
    toast.hidden = true;
  }, isError ? 4500 : 2400);
}

export async function ensureLayouts(sizeId: string): Promise<E41Layout[]> {
  if (state.layoutsFor !== sizeId || !state.layouts) {
    const busy = document.getElementById("busy")!;
    busy.hidden = false;
    try {
      state.layouts = await getLayouts(findRingSize(sizeId));
      state.layoutsFor = sizeId;
    } finally {
      busy.hidden = true;
    }
  }
  return state.layouts!;
}

export async function refresh(): Promise<void> {
  try {
    await ensureLayouts(current().ringSizes[0]);
  } catch (e) {
    setStatus(e instanceof Error ? e.message : String(e), true);
    return;
  }
  if (state.color >= current().palette.length) state.color = 0;
  for (const fn of listeners) fn();
}

/** Replace a draft's pattern (one undo step) and redraw. Writing to Claude's draft switches the view to it. */
export async function setPattern(next: Pattern, draft: DraftName = state.view, allowLarger = false): Promise<void> {
  const before = current(draft);
  const shapeChanged = next.cols !== before.cols || next.rows !== before.rows || next.rowMode !== before.rowMode ||
    next.ringSizes[0] !== before.ringSizes[0] || next.relax !== before.relax;
  if (shapeChanged && !allowLarger && !(document.getElementById("allow-larger") as HTMLInputElement).checked) {
    const layouts = await getLayouts(findRingSize(next.ringSizes[0]));
    if (!layouts.length) throw new Error("No modelled layout for this ring size.");
    const bounds = sheetSizeMm(next, pickLayout(layouts, next.relax));
    if (bounds.widthMm > 381 || bounds.heightMm > 381) {
      throw new Error("Estimated sheet exceeds 15 × 15 in. Enable larger sheets in the Sheet tab to use this size.");
    }
  }

  state.docs[draft] = commit(state.docs[draft] ?? createHistory(next), next);
  if (draft === "claude") state.view = "claude";
  await refresh();
}

export function showDraft(d: DraftName): Promise<void> {
  state.view = d === "claude" && !state.docs.claude ? "mine" : d;
  return refresh();
}

/** Claude's draft starts as a copy of the user's design. */
export function ensureClaudeDraft(): void {
  if (!state.docs.claude) state.docs.claude = createHistory(current("mine"));
}

export function adoptClaude(): Promise<void> {
  if (state.docs.claude) state.docs.mine = commit(state.docs.mine!, state.docs.claude.present);
  state.docs.claude = null;
  return showDraft("mine");
}

export function discardClaude(): Promise<void> {
  state.docs.claude = null;
  return showDraft("mine");
}

export function undoRedo(isRedo: boolean): Promise<void> {
  const h = state.docs[state.view];
  if (h) state.docs[state.view] = isRedo ? redo(h) : undo(h);
  return refresh();
}

export function resetDocs(p: Pattern): Promise<void> {
  state.docs = { mine: createHistory(p), claude: null };
  state.view = "mine";
  state.highlightedRow = null;
  return refresh();
}
