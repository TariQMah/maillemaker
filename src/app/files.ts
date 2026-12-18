import { aspectRatio, e41FitLabel, findRingSize, RING_SIZES, ringSizeId } from "../core/ring-sizes.ts";
// New / open / save project files, interactive spotlight walkthrough tour, and exports.
import { patternStats, rowChartText } from "../core/counts.ts";
import { kitRings } from "../core/inventory.ts";
import { newPattern } from "../core/pattern.ts";
import { parseProjectFile, toProjectFile, type ProjectFile } from "../core/project-file.ts";
import { drawChart } from "./chart-image.ts";
import type { Preview } from "./preview.ts";
import { current, layout, onRefresh, resetDocs, setStatus, STARTER_PALETTE, state, type DraftName } from "./state.ts";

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
const TUTORIAL_KEY = "maillemaker:tour:seen:v2";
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
  let saved: string | null = null;
  try { saved = localStorage.getItem(AUTOSAVE_KEY); } catch {}
  if (!saved) return false;
  try {
    await loadProject(saved);
    setStatus("Restored saved project");
    return true;
  } catch {
    return false;
  }
}

export function saveProjectFile(): void {
  downloadText("maille-project.maillemaker.json", projectJson("mine"), "application/json");
  setStatus("Saved project file");
}

let openNewModalFn: (() => void) | null = null;
export function openNewPatternDialog(): void {
  openNewModalFn?.();
}

interface TourStep {
  selector: string;
  title: string;
  body: string;
  beforeShow?: () => void;
}

/** Interactive spotlight walkthrough pointing at every real part of the interface. */
export function initSpotlightTour(opts: {
  hadAutosave: boolean;
  onFocusTab: (side: "left" | "right", tab: string) => void;
  onCloseDrawers: () => void;
}): void {
  const layer = document.getElementById("tour-layer")!;
  const spot = document.getElementById("tour-spotlight")!;
  const card = document.getElementById("tour-card")!;
  const tag = document.getElementById("tour-step-tag")!;
  const titleEl = document.getElementById("tour-title")!;
  const bodyEl = document.getElementById("tour-body")!;
  const prevBtn = document.getElementById("tour-prev") as HTMLButtonElement;
  const nextBtn = document.getElementById("tour-next") as HTMLButtonElement;
  const skipBtn = document.getElementById("tour-skip-top") as HTMLButtonElement;

  const steps: TourStep[] = [
    {
      selector: "#file-actions",
      title: "New, Open & Save",
      body: "Start a fresh sheet with any verified E4-1 ring size and grid size, open a saved .json design, or save your progress anytime.",
      beforeShow: () => opts.onCloseDrawers(),
    },
    {
      selector: "#toolbar",
      title: "Tools & Numbered Colors",
      body: "Pick colors with 1 tap or keys 1–9 (they stay open here). Use Brush to paint, Gap (E) for cut-outs, Fill for a connected area, Replace to swap a color across the whole sheet, and Hand to slide the view.",
      beforeShow: () => opts.onCloseDrawers(),
    },
    {
      selector: "#panel-left",
      title: "Colors, Image Studio & Sheet",
      body: "Edit your palette in Colors, drop any picture in Image to visually crop & convert it into N real jump-ring colors, or change ring size and Horizontal/Vertical drape in Sheet.",
      beforeShow: () => opts.onFocusTab("left", "image"),
    },
    {
      selector: "#panel-right",
      title: "Materials & Interactive Weave Guide",
      body: "See live ring counts, finished inches, and weight in Materials. Switch to Weave Guide to tap any row and highlight it on the 3D metal as you weave.",
      beforeShow: () => opts.onFocusTab("right", "materials"),
    },
    {
      selector: "#btn-open-export",
      title: "Export & iPad Ready",
      body: "Export transparent 3D PNGs, printable numbered build charts, or row lists. On iPad: pinch to zoom or resize images, 2-finger tap to Undo, 3-finger tap to Redo.",
      beforeShow: () => {
        opts.onCloseDrawers();
        opts.onFocusTab("left", "colors");
      },
    },
  ];

  let idx = 0;
  let promptNewAfter = false;

  const positionSpotlight = () => {
    if (layer.hidden) return;
    const step = steps[idx];
    const target = document.querySelector<HTMLElement>(step.selector);
    const rect = target?.getBoundingClientRect();
    const pad = 6;
    const vw = window.innerWidth, vh = window.innerHeight;

    if (rect && rect.width > 0 && rect.height > 0) {
      const left = Math.max(4, rect.left - pad);
      const top = Math.max(4, rect.top - pad);
      const width = Math.min(vw - left - 4, rect.width + pad * 2);
      const height = Math.min(vh - top - 4, rect.height + pad * 2);
      spot.style.left = `${left}px`;
      spot.style.top = `${top}px`;
      spot.style.width = `${width}px`;
      spot.style.height = `${height}px`;

      // Smart card positioning so it never clips off-screen or covers the highlighted element
      const cardW = Math.min(350, vw - 24);
      const cardH = card.offsetHeight || 190;
      let cx = left;
      let cy = top + height + 12;
      if (cy + cardH > vh - 12) {
        cy = top - cardH - 12;
      }
      if (cy < 12) {
        // Place beside the target if tall (e.g. sidebars)
        cy = Math.min(vh - cardH - 12, Math.max(58, top + 20));
        cx = left + width + 12 + cardW <= vw ? left + width + 12 : Math.max(12, left - cardW - 12);
      }
      cx = Math.min(vw - cardW - 12, Math.max(12, cx));
      card.style.left = `${cx}px`;
      card.style.top = `${cy}px`;
    } else {
      spot.style.left = `${vw / 2 - 20}px`;
      spot.style.top = `${vh / 2 - 20}px`;
      spot.style.width = "40px";
      spot.style.height = "40px";
      card.style.left = `${Math.max(12, (vw - 340) / 2)}px`;
      card.style.top = `${Math.max(60, (vh - 200) / 2)}px`;
    }
  };

  const renderStep = () => {
    const step = steps[idx];
    step.beforeShow?.();
    tag.textContent = `Step ${idx + 1} of ${steps.length}`;
    titleEl.textContent = step.title;
    bodyEl.textContent = step.body;
    prevBtn.hidden = idx === 0;
    nextBtn.textContent = idx === steps.length - 1 ? "Finish" : "Next";
    // Let drawers settle a frame before measuring bounding rect
    requestAnimationFrame(() => requestAnimationFrame(positionSpotlight));
  };

  const closeTour = () => {
    layer.hidden = true;
    opts.onCloseDrawers();
    opts.onFocusTab("left", "colors");
    try { localStorage.setItem(TUTORIAL_KEY, "1"); } catch {}
    if (promptNewAfter) {
      promptNewAfter = false;
      openNewPatternDialog();
    }
  };

  const startTour = (openNewWhenDone: boolean) => {
    idx = 0;
    promptNewAfter = openNewWhenDone;
    layer.hidden = false;
    renderStep();
  };

  prevBtn.onclick = () => { idx = Math.max(0, idx - 1); renderStep(); };
  nextBtn.onclick = () => {
    if (idx >= steps.length - 1) closeTour();
    else { idx++; renderStep(); }
  };
  skipBtn.onclick = closeTour;
  window.addEventListener("resize", positionSpotlight);

  const replayBtn = document.getElementById("btn-replay-tutorial");
  if (replayBtn) {
    replayBtn.onclick = () => {
      (document.getElementById("modal-help") as HTMLDialogElement).close();
      startTour(false);
    };
  }

  let seen = false;
  try { seen = localStorage.getItem(TUTORIAL_KEY) === "1"; } catch {}
  if (!seen) {
    // First-time visit: show interactive tour, then prompt New Pattern if no autosaved project
    window.setTimeout(() => startTour(!opts.hadAutosave), 320);
  } else if (!opts.hadAutosave) {
    // Returning visitor with no saved project: prompt New Pattern setup cleanly
    window.setTimeout(() => openNewPatternDialog(), 250);
  }
}

export function initFiles(preview: Preview, onCloseDrawers?: () => void): void {
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

  document.querySelectorAll<HTMLDialogElement>("dialog.studio-dialog").forEach((dlg) => {
    dlg.addEventListener("click", (e) => {
      if (e.target === dlg) dlg.close();
    });
    dlg.querySelectorAll("[data-close-dialog]").forEach((btn) => {
      btn.addEventListener("click", () => dlg.close());
    });
  });

  // New Pattern Dialog — includes verified E4-1 Ring Sizes & Base Color (Silver default)
  const modalNew = $<HTMLDialogElement>("modal-new");
  const newCols = $<HTMLInputElement>("new-cols");
  const newRows = $<HTMLInputElement>("new-rows");
  const newRingSize = $<HTMLSelectElement>("new-ring-size");
  const newBaseColor = $<HTMLSelectElement>("new-base-color");

  for (const s of RING_SIZES) {
    const o = document.createElement("option");
    o.value = ringSizeId(s);
    o.textContent = `${ringSizeId(s)} (AR ${aspectRatio(s).toFixed(1)} · ${e41FitLabel(s)})${kitRings[o.value] !== undefined ? " · kit" : ""}`;
    newRingSize.append(o);
  }

  newBaseColor.replaceChildren();
  STARTER_PALETTE.forEach((c, i) => {
    const o = document.createElement("option");
    o.value = String(i);
    o.textContent = c.name.charAt(0).toUpperCase() + c.name.slice(1) + (i === 0 ? " (default)" : "");
    newBaseColor.append(o);
  });
  newBaseColor.value = "0";

  const openNew = () => {
    onCloseDrawers?.();
    const p = current("mine");
    newCols.value = String(p.cols);
    newRows.value = String(p.rows);
    newRingSize.value = RING_SIZES.some((r) => ringSizeId(r) === p.ringSizes[0]) ? p.ringSizes[0] : '16 SWG 1/4"';
    newBaseColor.value = "0";
    if (!modalNew.open) modalNew.showModal();
  };
  openNewModalFn = openNew;
  $("btn-new").onclick = openNew;

  modalNew.querySelectorAll<HTMLButtonElement>("[data-tpl-cols]").forEach((btn) => {
    btn.onclick = () => {
      newCols.value = btn.dataset.tplCols!;
      newRows.value = btn.dataset.tplRows!;
    };
  });

  $<HTMLFormElement>("form-new").onsubmit = async (e) => {
    e.preventDefault();
    const cols = Math.max(2, Math.min(200, Math.round(Number(newCols.value) || 20)));
    const rows = Math.max(2, Math.min(200, Math.round(Number(newRows.value) || 20)));
    const ringSize = newRingSize.value || '16 SWG 1/4"';
    const background = Number(newBaseColor.value) || 0;
    imageHooks.clear();
    const p = current("mine");
    state.color = background === 0 ? 1 : 0;
    await resetDocs(
      newPattern({
        cols,
        rows,
        rowMode: p.rowMode,
        ringSize,
        palette: STARTER_PALETTE,
        background,
        relax: 0.5,
      }),
    );
    modalNew.close();
    setStatus(`Created ${cols}×${rows} ${ringSize} sheet`);
  };

  // Save & Open (always visible in topbar!)
  $("btn-save").onclick = saveProjectFile;
  $("btn-open").onclick = () => $("file-open").click();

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
