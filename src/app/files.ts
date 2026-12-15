import { findRingSize } from "../core/ring-sizes.ts";
// New / open / save project files, and exports (preview PNG, printable chart, row list).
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
  Object.assign(document.createElement("a"), { href, download: name }).click();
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
        // image too large for browser storage: keep the design, drop the image
        try {
          localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(toProjectFile(current("mine"), { ringsPerHour: state.ringsPerHour })));
        } catch {
          setStatus("Autosave failed: browser storage is full. Use Save.");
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
    setStatus("Restored your last session");
    return true;
  } catch {
    return false;
  }
}

export function initFiles(preview: Preview): void {
  const $ = (id: string) => document.getElementById(id)!;
  $("btn-new").onclick = () => {
    imageHooks.clear();
    const p = current("mine");
    resetDocs(newPattern({ cols: p.cols, rows: p.rows, rowMode: p.rowMode, ringSize: p.ringSizes[0], palette: p.palette, relax: p.relax }));
  };
  $("btn-save").onclick = () => downloadText("maille-project.json", projectJson("mine"), "application/json");
  $("btn-open").onclick = () => $("file-open").click();
  ($("file-open") as HTMLInputElement).onchange = async (e) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    try {
      await loadProject(await file.text());
      setStatus(`Opened ${file.name}`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    }
  };
  $("btn-export-png").onclick = () => download("maille-preview.png", preview.toPNG());
  $("btn-export-chart").onclick = () => download("maille-chart.png", chartPng());
  $("btn-export-rows").onclick = () => downloadText("maille-rows.txt", rowChartText(current()));
}
