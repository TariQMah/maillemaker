import { findRingSize } from "../core/ring-sizes.ts";
// New / open / save project files, modals, examples, and exports (preview PNG, printable chart, row list).
import { patternStats, rowChartText } from "../core/counts.ts";
import { newPattern } from "../core/pattern.ts";
import { parseProjectFile, toProjectFile, type ProjectFile } from "../core/project-file.ts";
import { drawChart } from "./chart-image.ts";
import type { Preview } from "./preview.ts";
import { current, layout, onRefresh, resetDocs, setStatus, state, type DraftName } from "./state.ts";

/** Optional image-import state saved inside the project file. */
export const imageHooks = {
  saved: (_draft?: DraftName): ProjectFile["image"] => undefined,
  clear: () => {},
  restore: async (_img: NonNullable<ProjectFile["image"]>): Promise<void> => {},
};

function download(name: string, href: string): void {
  const a = Object.assign(document.createElement("a"), { href, download: name });
  document.body.append(a);
  a.click();
  a.remove();
}

function downloadText(name: string, text: string, type = "text/plain"): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  download(name, url);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function projectJson(draft: DraftName = state.view): string {
  return JSON.stringify(toProjectFile(current(draft), { ringsPerHour: state.ringsPerHour, image: imageHooks.saved(draft) }));
}

export function chartPng(draft: DraftName = state.view): string {
  const p = current(draft), s = patternStats(p, layout()!);
  return drawChart(p, `${p.ringSizes[0]} E4-1 · ${p.cols} × ${p.rows} · ${s.total.toLocaleString()} rings`).toDataURL("image/png");
}

export async function loadProject(json: string): Promise<void> {
  const f = parseProjectFile(json);
  findRingSize(f.pattern.ringSizes[0]);
  state.ringsPerHour = f.ringsPerHour;
  (document.getElementById("rph") as HTMLInputElement).value = f.ringsPerHour ? String(f.ringsPerHour) : "";
  await resetDocs(f.pattern);
  imageHooks.clear();
  if (f.image) await imageHooks.restore(f.image);
}

const AUTOSAVE_KEY = "maillemaker:autosave:v1";
let autosaveTimer = 0;

/** Save the user's design to this browser after every change, so a reload never loses work. */
export function initAutosave(): void {
  onRefresh(() => {
    clearTimeout(autosaveTimer);
    autosaveTimer = window.setTimeout(() => {
      try {
        localStorage.setItem(AUTOSAVE_KEY, projectJson("mine"));
      } catch {
        try {
          localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(toProjectFile(current("mine"), { ringsPerHour: state.ringsPerHour })));
        } catch {
          setStatus("Autosave skipped: browser storage full. Use Save.", true);
        }
      }
    }, 400);
  });
}

/** Restore the autosaved design, if any. Returns true when something was restored. */
export async function restoreAutosave(): Promise<boolean> {
  const saved = localStorage.getItem(AUTOSAVE_KEY);
  if (!saved) return false;
  try {
    await loadProject(saved);
    setStatus("Restored last session");
    return true;
  } catch {
    return false;
  }
}

export function saveProjectFile(): void {
  downloadText("maille-project.maillemaker.json", projectJson("mine"), "application/json");
  setStatus("Saved project file");
}

export function initFiles(preview: Preview, onCloseDrawers?: () => void): void {
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

  // Dialog close helpers
  document.querySelectorAll<HTMLDialogElement>("dialog.studio-dialog").forEach((dlg) => {
    dlg.addEventListener("click", (e) => {
      if (e.target === dlg) dlg.close();
    });
    dlg.querySelectorAll("[data-close-dialog]").forEach((btn) => {
      btn.addEventListener("click", () => dlg.close());
    });
  });

  // New Pattern Dialog
  const modalNew = $<HTMLDialogElement>("modal-new");
  const newCols = $<HTMLInputElement>("new-cols");
  const newRows = $<HTMLInputElement>("new-rows");

  $("btn-new").onclick = () => {
    onCloseDrawers?.();
    const p = current("mine");
    newCols.value = String(p.cols);
    newRows.value = String(p.rows);
    modalNew.showModal();
  };

  modalNew.querySelectorAll<HTMLButtonElement>("[data-tpl-cols]").forEach((btn) => {
    btn.onclick = () => {
      newCols.value = btn.dataset.tplCols!;
      newRows.value = btn.dataset.tplRows!;
    };
  });

  $<HTMLFormElement>("form-new").onsubmit = async (e) => {
    e.preventDefault();
    const cols = Math.max(2, Math.min(200, Math.round(Number(newCols.value) || 40)));
    const rows = Math.max(2, Math.min(200, Math.round(Number(newRows.value) || 30)));
    imageHooks.clear();
    const p = current("mine");
    await resetDocs(newPattern({ cols, rows, rowMode: p.rowMode, ringSize: p.ringSizes[0], palette: p.palette, relax: p.relax }));
    modalNew.close();
    setStatus(`Created ${cols}×${rows} sheet`);
  };

  $("btn-load-example").onclick = async () => {
    try {
      const resp = await fetch(`${import.meta.env.BASE_URL}examples/compact-lamb.maillemaker.json`);
      if (!resp.ok) throw new Error("Could not load example project");
      await loadProject(await resp.text());
      modalNew.close();
      setStatus("Loaded Compact Lamb example");
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err), true);
    }
  };

  // Save & Open
  $("btn-save").onclick = saveProjectFile;
  $("btn-open").onclick = () => $("file-open").click();
  $("btn-new-mobile").onclick = () => $("btn-new").click();
  $("btn-open-mobile").onclick = () => { onCloseDrawers?.(); $("file-open").click(); };
  $("btn-save-mobile").onclick = () => { onCloseDrawers?.(); saveProjectFile(); };
  $<HTMLInputElement>("file-open").onchange = async (e) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    try {
      await loadProject(await file.text());
      setStatus(`Opened ${file.name}`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err), true);
    }
  };

  // Export Actions + Export Dialog
  const exportPng = () => {
    const transparent = $<HTMLInputElement>("export-transparent")?.checked ?? false;
    download("maille-preview.png", preview.toPNG(transparent));
    setStatus("Exported preview PNG");
  };
  const exportChart = () => {
    download("maille-chart.png", chartPng());
    setStatus("Exported printable build chart");
  };
  const exportRows = () => {
    downloadText("maille-rows.txt", rowChartText(current()));
    setStatus("Exported row-by-row build list");
  };

  $("btn-export-png").onclick = exportPng;
  $("btn-export-chart").onclick = exportChart;
  $("btn-export-rows").onclick = exportRows;

  const modalExport = $<HTMLDialogElement>("modal-export");
  $("btn-open-export").onclick = () => modalExport.showModal();
  $("modal-btn-png").onclick = () => { exportPng(); modalExport.close(); };
  $("modal-btn-chart").onclick = () => { exportChart(); modalExport.close(); };
  $("modal-btn-rows").onclick = () => { exportRows(); modalExport.close(); };
  $("modal-btn-json").onclick = () => { saveProjectFile(); modalExport.close(); };

  // Help Modal
  const modalHelp = $<HTMLDialogElement>("modal-help");
  $("btn-help").onclick = () => modalHelp.showModal();
}
