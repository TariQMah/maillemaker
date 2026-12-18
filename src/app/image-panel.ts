// Image → pattern studio with 1:1 Pixel Grid mode, pixel-art auto-detection, palette extraction,
// and iPad-friendly move/resize controls (corner handles, pinch, and scale slider).
import {
  DEFAULT_IMAGE_SETTINGS,
  detectPixelArt,
  extractPaletteFromPixels,
  fitPlacement,
  gridForImage,
  imagePlacement,
  imageToPattern,
  type ImageSettings,
  type PixelArtInfo,
  type Pixels,
} from "../core/image-to-pattern.ts";
import { contentCrop } from "../core/image-labels.ts";
import { EMPTY, resized, rowLength, type Pattern } from "../core/pattern.ts";
import { imageHooks } from "./files.ts";
import type { Preview } from "./preview.ts";
import { current, layout, onRefresh, setPattern, setStatus, state, type DraftName } from "./state.ts";

export type StudioPreset = "grid" | "artwork" | "photo";

const MAX_SIDE = 1200;
let settings: ImageSettings = structuredClone(DEFAULT_IMAGE_SETTINGS);
let studioMode: StudioPreset = "artwork";
let source: { dataUrl: string; img: HTMLImageElement; pixels: Pixels; hasAlpha: boolean; pixelArt: PixelArtInfo } | null = null;
let converted = false;
const overlay = { show: false, opacity: 0.45 };
let section: HTMLElement | null = null;
let preview: Preview | null = null;
let onActivateMoveTool: (() => void) | null = null;
let onOpenImageTab: (() => void) | null = null;

export function registerImagePanelHooks(opts: {
  onActivateMoveTool: () => void;
  onOpenImageTab: () => void;
}): void {
  onActivateMoveTool = opts.onActivateMoveTool;
  onOpenImageTab = opts.onOpenImageTab;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...kids: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const e = Object.assign(document.createElement(tag), props);
  if (kids.length) e.append(...kids);
  return e;
}

function detectAlpha(px: Pixels): boolean {
  const step = Math.max(1, Math.floor((px.width * px.height) / 4000));
  for (let i = 3; i < px.data.length; i += 4 * step) {
    if (px.data[i] < 245) return true;
  }
  return false;
}

export async function loadImage(dataUrl: string, keepSettings = false): Promise<void> {
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const k = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
  const c = el("canvas", { width: Math.max(1, Math.round(img.width * k)), height: Math.max(1, Math.round(img.height * k)) });
  const g = c.getContext("2d")!;
  g.imageSmoothingEnabled = k >= 1;
  g.drawImage(img, 0, 0, c.width, c.height);
  if (k < 1) dataUrl = c.toDataURL("image/png");
  const pixels = g.getImageData(0, 0, c.width, c.height);
  const hasAlpha = detectAlpha(pixels);
  const pixelArt = detectPixelArt(pixels);
  source = { dataUrl, img, pixels, hasAlpha, pixelArt };

  if (!keepSettings) {
    // Fresh image always resets stale crop & placement!
    if (pixelArt.isPixelArt) {
      studioMode = "grid";
      settings = {
        ...structuredClone(DEFAULT_IMAGE_SETTINGS),
        mapping: "grid",
        fit: "stretch",
        place: null,
        knockout: false,
        knockoutMode: "edge",
        transparent: hasAlpha ? "empty" : "white",
        sampling: "mode",
        detail: 1,
        removeLone: false,
      };
    } else {
      studioMode = "artwork";
      settings = {
        ...structuredClone(DEFAULT_IMAGE_SETTINGS),
        mapping: "physical",
        fit: "contain",
        place: null,
        knockout: true,
        knockoutMode: "edge",
        transparent: hasAlpha ? "background" : "white",
        sampling: "mode",
        detail: 2,
        removeLone: true,
      };
    }
  } else {
    studioMode = settings.mapping === "grid" ? "grid" : settings.sampling === "average" ? "photo" : "artwork";
  }

  converted = false;
  overlay.show = true;
  render();
  updateOverlay();
}

export async function loadImageFile(file: File): Promise<void> {
  const reader = new FileReader();
  const dataUrl = await new Promise<string>((resolve, reject) => {
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read image file"));
    reader.readAsDataURL(file);
  });
  await loadImage(dataUrl);
  onOpenImageTab?.();
  if (source?.pixelArt.isPixelArt) {
    setStatus(`Loaded ${source.pixelArt.suggestedCols}×${source.pixelArt.suggestedRows} pixel art — tap Convert or Match Canvas!`);
  } else {
    setStatus(`Loaded ${file.name}`);
  }
}

/** World rectangle (top-left x0,y0; size w×h mm) of the cropped image on the sheet. */
export function getOverlayWorldRect(): { x0: number; y0: number; w: number; h: number } | null {
  const l = layout();
  if (!source || !l) return null;
  const pl = imagePlacement(source.pixels, current(), l, settings);
  return {
    x0: pl.ox - l.sx / 2,
    y0: -(pl.oy - l.sy / 2),
    w: pl.crop.w * pl.kx,
    h: pl.crop.h * pl.ky,
  };
}

/** Sync the 4 touch-friendly corner resize handles over the 3D viewport when Move Image tool is active. */
export function syncTransformOverlay(): void {
  const wrap = document.getElementById("transform-overlay");
  const box = document.getElementById("transform-box");
  const bar = document.getElementById("image-transform-bar");
  if (!wrap || !box || !bar || !preview) return;

  const active = state.tool === "image" && !!source && !!layout();
  wrap.hidden = !active;
  bar.hidden = !active;
  if (!active) return;

  const rect = getOverlayWorldRect();
  if (!rect) {
    wrap.hidden = true;
    return;
  }
  const tl = preview.worldToLocal(rect.x0, rect.y0);
  const br = preview.worldToLocal(rect.x0 + rect.w, rect.y0 - rect.h);
  const left = Math.min(tl.x, br.x);
  const top = Math.min(tl.y, br.y);
  const width = Math.max(12, Math.abs(br.x - tl.x));
  const height = Math.max(12, Math.abs(br.y - tl.y));
  box.style.left = `${left}px`;
  box.style.top = `${top}px`;
  box.style.width = `${width}px`;
  box.style.height = `${height}px`;
}

/** Tracing overlay: the cropped image placed exactly where the converter maps it. */
export function updateOverlay(): void {
  if (!preview) return;
  const l = layout();
  if (!source || !l) {
    preview.setOverlay(null);
    syncTransformOverlay();
    return;
  }
  // Always show overlay while actively using the Move/Resize Image tool
  const shouldShow = overlay.show || state.tool === "image";
  if (!shouldShow) {
    preview.setOverlay(null);
    syncTransformOverlay();
    return;
  }
  const pl = imagePlacement(source.pixels, current(), l, settings);
  const k = source.img.width / source.pixels.width;
  const c = el("canvas", { width: Math.max(1, Math.round(pl.crop.w * k)), height: Math.max(1, Math.round(pl.crop.h * k)) });
  c.getContext("2d")!.drawImage(source.img, pl.crop.x0 * k, pl.crop.y0 * k, pl.crop.w * k, pl.crop.h * k, 0, 0, c.width, c.height);
  const x0 = pl.ox - l.sx / 2, y0 = -(pl.oy - l.sy / 2);
  const crisp = settings.mapping === "grid" || source.pixelArt.isPixelArt;
  preview.setOverlay(c, { x0, y0, w: pl.crop.w * pl.kx, h: pl.crop.h * pl.ky }, overlay.opacity, crisp);
  syncTransformOverlay();
}

/** Move (mm) and/or scale the placed image, keeping its center fixed when scaling. Live preview only; call commitImageMove after. */
export function nudgeImage(dxMm: number, dyMm: number, scaleBy = 1): void {
  if (!source || !layout()) return;
  const l = layout()!;
  if (settings.mapping === "grid") settings = { ...settings, mapping: "physical" };
  const pl = imagePlacement(source.pixels, current(), l, settings);
  const kx = Math.max(0.01, pl.kx * scaleBy), ky = Math.max(0.01, pl.ky * scaleBy);
  const cx = pl.ox + (pl.crop.w * pl.kx) / 2 + dxMm, cy = pl.oy + (pl.crop.h * pl.ky) / 2 + dyMm;
  const ox = cx - (pl.crop.w * kx) / 2, oy = cy - (pl.crop.h * ky) / 2;
  settings = { ...settings, place: { x: ox - pl.crop.x0 * kx, y: oy - pl.crop.y0 * ky, kx, ky } };
  overlay.show = true;
  updateOverlay();
  syncScaleSlider();
}

/** Resize the placed image by dragging one of its 4 corner handles (aspect-ratio locked, opposite corner anchored). */
export function resizeImageByCorner(handle: "nw" | "ne" | "sw" | "se", worldX: number, worldY: number): void {
  if (!source || !layout()) return;
  const l = layout()!;
  if (settings.mapping === "grid") settings = { ...settings, mapping: "physical" };
  const pl = imagePlacement(source.pixels, current(), l, settings);
  const x0 = pl.ox - l.sx / 2;
  const y0 = -(pl.oy - l.sy / 2); // top edge in world Y (positive up)
  const w = pl.crop.w * pl.kx;
  const h = pl.crop.h * pl.ky;
  const x1 = x0 + w;
  const y1 = y0 - h; // bottom edge in world Y

  // Anchor is the opposite corner
  const ax = handle.includes("w") ? x1 : x0;
  const ay = handle.includes("n") ? y1 : y0;
  const dx = handle.includes("w") ? ax - worldX : worldX - ax;
  const dy = handle.includes("n") ? worldY - ay : ay - worldY;

  const minSize = Math.max(l.sx * 2, 6);
  const aspect = w / Math.max(0.001, h);
  let newW = Math.max(minSize, dx);
  let newH = Math.max(minSize, dy);
  // Preserve aspect ratio cleanly (diagonal projection)
  if (newW / aspect > newH) newH = newW / aspect;
  else newW = newH * aspect;

  const newX0 = handle.includes("w") ? ax - newW : ax;
  const newY0 = handle.includes("n") ? ay + newH : ay;
  const kx = newW / pl.crop.w;
  const ky = newH / pl.crop.h;
  const ox = newX0 + l.sx / 2;
  const oy = -(newY0) + l.sy / 2;

  settings = { ...settings, place: { x: ox - pl.crop.x0 * kx, y: oy - pl.crop.y0 * ky, kx, ky } };
  overlay.show = true;
  updateOverlay();
  syncScaleSlider();
}

/** Current scale percentage relative to "contain" fit (100% = fits neatly inside sheet). */
function getRelativeScalePercent(): number {
  if (!source || !layout()) return 100;
  const l = layout()!;
  const base = imagePlacement(source.pixels, current(), l, { ...settings, place: null, fit: "contain", mapping: "physical" });
  const now = imagePlacement(source.pixels, current(), l, settings);
  return Math.round((now.kx / Math.max(1e-6, base.kx)) * 100);
}

function setRelativeScalePercent(percent: number): void {
  if (!source || !layout()) return;
  const cur = getRelativeScalePercent();
  if (cur <= 0) return;
  nudgeImage(0, 0, Math.max(10, Math.min(500, percent)) / cur);
}

function syncScaleSlider(): void {
  const slider = section?.querySelector<HTMLInputElement>("#img-scale-slider");
  const readout = section?.querySelector<HTMLElement>("#img-scale-val");
  if (!slider || !readout || !source) return;
  const pct = getRelativeScalePercent();
  slider.value = String(Math.min(300, Math.max(20, pct)));
  readout.textContent = `${pct}%`;
}

export function commitImageMove(): void {
  if (studioMode === "grid" && settings.mapping !== "grid") {
    studioMode = "artwork";
    render();
  }
  if (converted) applyToSheet(undefined, true);
  else previewAfter();
}

export function hasImage(): boolean {
  return !!source;
}

export function getSource(): Pixels | null {
  return source?.pixels ?? null;
}

export function getSourceImage(): HTMLImageElement | null {
  return source?.img ?? null;
}

export function getSettings(): ImageSettings {
  return structuredClone(settings);
}

export function updateSettings(change: Partial<ImageSettings>): void {
  settings = {
    ...settings,
    ...change,
    adjust: { ...settings.adjust, ...change.adjust },
    crop: { ...settings.crop, ...change.crop },
  };
  render();
}

/** Convert the loaded image onto `base`, where the image is pinned. The sheet size is not changed. */
export function convert(base: Pattern = current()): Pattern {
  if (!source) throw new Error("no image loaded");
  return imageToPattern(source.pixels, base, layout()!, settings);
}

/** Snap the image to the sheet ("contain" = whole image, "cover" = fill, "stretch"). */
export function placeImage(fit: ImageSettings["fit"]): void {
  if (!source || !layout()) return;
  settings = {
    ...settings,
    mapping: "physical",
    fit,
    place: fitPlacement(source.pixels, current(), layout()!, { ...settings, mapping: "physical" }, fit),
  };
  updateOverlay();
  syncScaleSlider();
  commitImageMove();
}

/** Resize the sheet so it just covers the image as placed. */
export function fitSheetToImage(): void {
  if (!source || !layout()) return;
  const g = gridForImage(source.pixels, current(), layout()!, settings);
  const p = resized(current(), g.cols, g.rows);
  setPattern(converted ? imageToPattern(source.pixels, p, layout()!, settings) : p);
}

/** Match canvas dimensions directly to the pixel grid (e.g. 20×20 pixel art → 20×20 rings) and convert! */
export async function matchCanvasToPixels(andConvert = true): Promise<void> {
  if (!source || !layout()) return;
  const targetCols = Math.max(2, Math.min(200, source.pixelArt.suggestedCols));
  const targetRows = Math.max(2, Math.min(200, source.pixelArt.suggestedRows));
  studioMode = "grid";
  settings = {
    ...settings,
    mapping: "grid",
    fit: "stretch",
    place: null,
    crop: { left: 0, top: 0, right: 0, bottom: 0 },
    knockout: false,
    removeLone: false,
    sampling: "mode",
    detail: 1,
  };
  const nextBase = resized(current(), targetCols, targetRows);
  try {
    if (andConvert) {
      converted = true;
      overlay.show = false;
      await setPattern(imageToPattern(source.pixels, nextBase, layout()!, settings));
      setStatus(`Matched canvas to ${targetCols}×${targetRows} rings & converted 1:1`);
    } else {
      await setPattern(nextBase);
      setStatus(`Resized canvas to ${targetCols}×${targetRows} rings`);
    }
    updateOverlay();
    render();
  } catch (e) {
    setStatus(e instanceof Error ? e.message : String(e), true);
  }
}

export async function applyToSheet(draft?: DraftName, keepOverlay = false): Promise<void> {
  if (!source) return;
  converted = true;
  if (!keepOverlay && state.tool !== "image") {
    overlay.show = false;
  }
  try {
    await setPattern(convert(current(draft)), draft);
    updateOverlay();
    const toggle = section?.querySelector<HTMLInputElement>("#img-show-overlay");
    if (toggle) toggle.checked = overlay.show;
    setStatus(settings.mapping === "grid" ? "Converted 1:1 to ring grid" : "Converted image to rings");
  } catch (e) {
    setStatus(e instanceof Error ? e.message : String(e), true);
  }
}

function drawBefore(canvas: HTMLCanvasElement): void {
  if (!source) return;
  const { img } = source, cr = settings.crop, a = settings.adjust;
  const sx = cr.left * img.width, sy = cr.top * img.height;
  const sw = Math.max(1, img.width * (1 - cr.left - cr.right)), sh = Math.max(1, img.height * (1 - cr.top - cr.bottom));
  canvas.width = 220;
  canvas.height = Math.max(1, Math.round((220 * sh) / sw));
  const g = canvas.getContext("2d")!;
  g.imageSmoothingEnabled = !source.pixelArt.isPixelArt;
  g.fillStyle = "#0e1015";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.filter = `brightness(${100 + a.brightness}%) contrast(${100 + a.contrast}%) saturate(${100 + a.saturation}%)`;
  g.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
}

function drawAfter(canvas: HTMLCanvasElement, p: Pattern): void {
  const l = layout();
  const ratio = l ? l.sy / l.sx : 1;
  const cellX = Math.max(2, Math.floor(220 / (p.cols + 0.5)));
  const cellY = Math.max(2, Math.round(cellX * ratio));
  canvas.width = Math.ceil((p.cols + 0.5) * cellX);
  canvas.height = Math.max(1, p.rows * cellY);
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#0e1015";
  g.fillRect(0, 0, canvas.width, canvas.height);
  for (let r = 0; r < p.rows; r++) {
    for (let c = 0; c < rowLength(p, r); c++) {
      const v = p.rings[r * p.cols + c];
      if (v === EMPTY) continue;
      g.fillStyle = p.palette[v]?.hex ?? "#f0f";
      const x = c * cellX + (r % 2) * (cellX / 2);
      const y = r * cellY;
      g.fillRect(x, y, Math.max(1, cellX - 0.4), Math.max(1, cellY - 0.4));
    }
  }
}

let afterTimer = 0;
function previewAfter(): void {
  clearTimeout(afterTimer);
  afterTimer = window.setTimeout(() => {
    const afterCanvas = section?.querySelector<HTMLCanvasElement>("#img-after");
    const beforeCanvas = section?.querySelector<HTMLCanvasElement>("#img-before");
    if (!afterCanvas || !beforeCanvas || !source || !layout()) return;
    drawBefore(beforeCanvas);
    drawAfter(afterCanvas, convert());
  }, 45);
}

// ---------- Form helpers ----------
type Getter = () => string | number | boolean;
function control(
  label: string,
  input: HTMLInputElement | HTMLSelectElement,
  get: Getter,
  set: (v: string, input: HTMLInputElement | HTMLSelectElement) => void,
  live = true,
  readoutFormatter?: (v: string) => string,
): HTMLLabelElement {
  const v = get();
  const isBox = input instanceof HTMLInputElement && input.type === "checkbox";
  if (isBox) input.checked = Boolean(v);
  else input.value = String(v);
  const readout = readoutFormatter ? el("span", { className: "mono-val", textContent: readoutFormatter(String(v)) }) : null;
  const read = () => (isBox ? String((input as HTMLInputElement).checked) : input.value);

  input.oninput = () => {
    const val = read();
    if (readout && readoutFormatter) readout.textContent = readoutFormatter(val);
    set(val, input);
    if (live) previewAfter();
  };
  input.onchange = () => {
    const val = read();
    if (readout && readoutFormatter) readout.textContent = readoutFormatter(val);
    set(val, input);
    if (converted) applyToSheet(undefined, overlay.show);
    else {
      updateOverlay();
      previewAfter();
    }
  };
  if (isBox) {
    return el("label", { className: "checkbox-field" }, input, el("span", { textContent: label }));
  }
  if (readout) {
    return el("label", { className: "field" }, el("span", { className: "field-row" }, el("span", { textContent: label }), readout), input);
  }
  return el("label", { className: "field" }, label, input);
}

const range = (min: number, max: number, step = 1) => el("input", { type: "range", min: String(min), max: String(max), step: String(step) });
const num = (min: number, max: number, step = 1) => el("input", { type: "number", min: String(min), max: String(max), step: String(step) });
const check = () => el("input", { type: "checkbox" });
function select(options: [string, string][]): HTMLSelectElement {
  const s = el("select");
  for (const [value, text] of options) s.append(el("option", { value, textContent: text }));
  return s;
}

function applyPresetMode(mode: StudioPreset): void {
  studioMode = mode;
  if (mode === "grid") {
    settings = {
      ...settings,
      mapping: "grid",
      fit: "stretch",
      place: null,
      knockout: false,
      sampling: "mode",
      detail: 1,
      dither: "none",
      removeLone: false,
      minRegion: 0,
      thinLines: 0,
      outlines: [],
      transparent: source?.hasAlpha ? "empty" : settings.transparent ?? "white",
    };
  } else if (mode === "artwork") {
    settings = {
      ...settings,
      mapping: "physical",
      fit: "contain",
      place: null,
      knockout: true,
      knockoutMode: "edge",
      sampling: "mode",
      detail: 2,
      dither: "none",
      removeLone: true,
      transparent: source?.hasAlpha ? "background" : "white",
    };
  } else {
    settings = {
      ...settings,
      mapping: "physical",
      fit: "contain",
      place: null,
      knockout: false,
      sampling: "average",
      dither: "diffusion",
      removeLone: false,
      minRegion: 0,
      thinLines: 0,
      outlines: [],
    };
  }
  updateOverlay();
  render();
  if (converted) applyToSheet(undefined, overlay.show);
}

function allowedList(p: Pattern): HTMLElement {
  const box = el("div", { className: "allowed-grid" });
  const activeSet = new Set(settings.allowed.length ? settings.allowed : p.palette.map((_, i) => i));
  p.palette.forEach((c, i) => {
    const isChecked = activeSet.has(i);
    const cb = check();
    cb.checked = isChecked;
    const dot = el("span", { className: "dot" });
    dot.style.background = c.hex;
    const pill = el("label", { className: "allowed-pill" + (isChecked ? " checked" : "") }, cb, dot, el("span", { textContent: c.name }));
    cb.onchange = () => {
      const now = new Set(settings.allowed.length ? settings.allowed : p.palette.map((_, j) => j));
      if (cb.checked) now.add(i);
      else if (now.size > 1) now.delete(i);
      else {
        cb.checked = true; // Never allow 0 checked colors (fixes reset-all bug!)
        return;
      }
      settings.allowed = p.palette.map((_, j) => j).filter((j) => now.has(j));
      pill.classList.toggle("checked", cb.checked);
      previewAfter();
      if (converted) applyToSheet(undefined, overlay.show);
    };
    box.append(pill);
  });
  return box;
}

function render(): void {
  if (!section) return;
  const p = current();
  const palOpts = p.palette.map((c, i): [string, string] => [String(i), c.name]);
  section.replaceChildren();

  const fileInput = el("input", { type: "file", accept: "image/*", hidden: true });
  fileInput.onchange = async () => {
    const f = fileInput.files?.[0];
    fileInput.value = "";
    if (f) await loadImageFile(f);
  };
  section.append(fileInput);

  if (!source) {
    const dz = el("div", { className: "dropzone", role: "button", tabIndex: 0 },
      el("strong", { textContent: "Upload or Drop Image" }),
      el("span", { textContent: "PNG, JPG, WebP · or paste with ⌘V" }),
      el("span", { textContent: "Pixel art auto-aligns 1:1 with rings" }),
    );
    dz.onclick = () => fileInput.click();
    dz.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fileInput.click(); } };
    dz.ondragover = (e) => { e.preventDefault(); dz.classList.add("dragover"); };
    dz.ondragleave = () => dz.classList.remove("dragover");
    dz.ondrop = async (e) => {
      e.preventDefault();
      dz.classList.remove("dragover");
      const f = e.dataTransfer?.files?.[0];
      if (f && f.type.startsWith("image/")) await loadImageFile(f);
    };
    section.append(dz);
    return;
  }

  const S = settings;
  const info = source.pixelArt;

  // 1. Compact Loaded Image Header
  const thumb = el("img", { className: "img-thumb", src: source.dataUrl, alt: "Loaded image" });
  const dimText = info.isPixelArt && info.blockSize > 1
    ? `${info.suggestedCols}×${info.suggestedRows} grid (${source.pixels.width}×${source.pixels.height}px)`
    : `${source.pixels.width} × ${source.pixels.height} px`;
  const headerCard = el("div", { className: "img-header-card" },
    thumb,
    el("div", { className: "img-meta" },
      el("strong", { textContent: dimText }),
      el("span", { textContent: `Canvas: ${p.cols} × ${p.rows} rings` }),
    ),
    el("button", { type: "button", className: "ghost-btn small", textContent: "Change", onclick: () => fileInput.click() }),
    el("button", {
      type: "button",
      className: "icon-btn",
      textContent: "×",
      title: "Clear loaded image",
      onclick: () => {
        source = null;
        converted = false;
        overlay.show = false;
        render();
        updateOverlay();
      },
    }),
  );
  section.append(headerCard);

  // 2. Smart Pixel Art Auto-Alignment Banner
  if (info.isPixelArt && (p.cols !== info.suggestedCols || p.rows !== info.suggestedRows || S.mapping !== "grid")) {
    const banner = el("div", { className: "detect-banner" },
      el("p", {
        textContent:
          info.blockSize > 1
            ? `Detected ${info.suggestedCols}×${info.suggestedRows} pixel art (${info.blockSize}× upscaled). Snap canvas for exact 1:1 alignment:`
            : `Detected ${info.suggestedCols}×${info.suggestedRows} pixel art. Snap canvas to match 1 ring per pixel:`,
      }),
      el("button", {
        type: "button",
        className: "primary-btn small full",
        textContent: `Match ${info.suggestedCols}×${info.suggestedRows} canvas & convert`,
        onclick: () => matchCanvasToPixels(true),
      }),
    );
    section.append(banner);
  }

  // 3. Mode Segmented Control: Pixel Grid (1:1) | Artwork | Photo
  const modeSeg = el("div", { className: "segmented full" });
  for (const [id, label] of [["grid", "Pixel Grid"], ["artwork", "Artwork"], ["photo", "Photo"]] as [StudioPreset, string][]) {
    modeSeg.append(el("button", {
      type: "button",
      className: "seg" + (studioMode === id ? " active" : ""),
      textContent: label,
      onclick: () => applyPresetMode(id),
    }));
  }
  section.append(modeSeg);

  // 4. Primary Action Buttons
  const actionsRow = el("div", { className: "row2 spaced-sm" },
    el("button", {
      type: "button",
      className: "primary-btn",
      textContent: converted ? "Re-convert" : "Convert to rings",
      onclick: () => applyToSheet(undefined, false),
    }),
    el("button", {
      type: "button",
      className: "subtle-btn",
      textContent: "Use image colors",
      title: "Extract the image's actual colors into your ring palette",
      onclick: async () => {
        const extracted = extractPaletteFromPixels(source!.pixels, studioMode === "grid" ? 16 : 8);
        S.background = 0;
        S.allowed = [];
        const base = { ...current(), palette: extracted, rings: current().rings.map((r) => (r === EMPTY ? EMPTY : Math.min(r, extracted.length - 1))) };
        converted = true;
        overlay.show = false;
        await setPattern(imageToPattern(source!.pixels, base, layout()!, S));
        updateOverlay();
        render();
        setStatus(`Extracted ${extracted.length} colors from image & converted`);
      },
    }),
  );
  section.append(actionsRow);

  // 5. Before / After Live Preview
  section.append(
    el("div", { className: "compare" },
      el("figure", {}, el("figcaption", { textContent: "Source" }), el("canvas", { id: "img-before" })),
      el("figure", {}, el("figcaption", { textContent: "Rings preview" }), el("canvas", { id: "img-after" })),
    ),
  );

  // 6. Tracing Overlay Toggle & Opacity
  const showCb = check();
  showCb.id = "img-show-overlay";
  showCb.checked = overlay.show;
  showCb.onchange = () => {
    overlay.show = showCb.checked;
    updateOverlay();
  };
  const opacityInput = range(0.05, 1, 0.05);
  opacityInput.value = String(overlay.opacity);
  const opacityReadout = el("span", { className: "mono-val", textContent: `${Math.round(overlay.opacity * 100)}%` });
  opacityInput.oninput = () => {
    overlay.opacity = Number(opacityInput.value);
    opacityReadout.textContent = `${Math.round(overlay.opacity * 100)}%`;
    updateOverlay();
  };
  section.append(
    el("label", { className: "checkbox-field" }, showCb, el("span", { textContent: "Show tracing overlay over rings" })),
    el("label", { className: "field" }, el("span", { className: "field-row" }, el("span", { textContent: "Overlay opacity" }), opacityReadout), opacityInput),
  );

  // 7. Mode-Specific Controls
  if (studioMode === "grid") {
    const gridCard = el("div", { className: "card-details" });
    const gridHint = el("p", {
      className: "hint",
      textContent: `1:1 Grid maps image columns directly to ${p.cols}×${p.rows} rings with zero row-shift drift.`,
    });
    gridHint.style.marginTop = "0";
    gridHint.style.marginBottom = "8px";
    gridCard.append(gridHint);
    if (source.pixels.width <= 200 && source.pixels.height <= 200 && (p.cols !== info.suggestedCols || p.rows !== info.suggestedRows)) {
      const snapBtn = el("button", {
        type: "button",
        className: "subtle-btn small full",
        textContent: `Resize canvas to ${info.suggestedCols} × ${info.suggestedRows} rings`,
        onclick: () => matchCanvasToPixels(true),
      });
      snapBtn.style.marginBottom = "8px";
      gridCard.append(snapBtn);
    }
    gridCard.append(
      control(
        "Transparent pixels",
        select([["empty", "No ring (cut-out gap)"], ["background", "Base metal"], ["white", "White"]]),
        () => S.transparent ?? "white",
        (v) => (S.transparent = v as ImageSettings["transparent"]),
      ),
      control("Base metal", select(palOpts), () => S.background, (v) => (S.background = Number(v))),
      control("Remove lone single rings", check(), () => S.removeLone, (v) => (S.removeLone = v === "true")),
    );
    section.append(gridCard);
  } else {
    // Placement & iPad-Friendly Scale Card
    const placeDetails = el("details", { className: "card-details", open: true },
      el("summary", { textContent: "Position & size (touch friendly)" }),
    );
    const scaleVal = el("span", { className: "mono-val", id: "img-scale-val", textContent: `${getRelativeScalePercent()}%` });
    const scaleSlider = range(20, 300, 1);
    scaleSlider.id = "img-scale-slider";
    scaleSlider.value = String(Math.min(300, Math.max(20, getRelativeScalePercent())));
    scaleSlider.oninput = () => setRelativeScalePercent(Number(scaleSlider.value));
    scaleSlider.onchange = () => commitImageMove();

    const minusBtn = el("button", { type: "button", className: "subtle-btn", textContent: "−", title: "Shrink image 10%" });
    minusBtn.onclick = () => { nudgeImage(0, 0, 0.9); commitImageMove(); };
    const plusBtn = el("button", { type: "button", className: "subtle-btn", textContent: "+", title: "Enlarge image 10%" });
    plusBtn.onclick = () => { nudgeImage(0, 0, 1.11); commitImageMove(); };

    const scaleLabel = el("span", { className: "field", textContent: "Image scale" });
    scaleLabel.style.margin = "0";
    const moveCanvasBtn = el("button", {
      type: "button",
      className: "subtle-btn small full",
      textContent: "Move & resize directly on canvas",
      onclick: () => {
        overlay.show = true;
        onActivateMoveTool?.();
        updateOverlay();
      },
    });
    moveCanvasBtn.style.marginBottom = "8px";

    placeDetails.append(
      el("div", { className: "field-row" }, scaleLabel, scaleVal),
      el("div", { className: "scale-row" }, minusBtn, scaleSlider, plusBtn),
      moveCanvasBtn,
      el("div", { className: "btns" },
        el("button", { type: "button", className: "subtle-btn small", textContent: "Fit inside", onclick: () => placeImage("contain") }),
        el("button", { type: "button", className: "subtle-btn small", textContent: "Fill sheet", onclick: () => placeImage("cover") }),
        el("button", { type: "button", className: "subtle-btn small", textContent: "Stretch", onclick: () => placeImage("stretch") }),
        el("button", { type: "button", className: "subtle-btn small", textContent: "Fit sheet", title: "Resize sheet to match placed image", onclick: fitSheetToImage }),
        el("button", {
          type: "button",
          className: "subtle-btn small",
          textContent: "Trim edges",
          title: "Auto-crop plain margins around artwork",
          onclick: () => {
            const px = source!.pixels;
            S.crop = contentCrop({ width: px.width, height: px.height, data: px.data, crop: { x0: 0, y0: 0, w: px.width, h: px.height }, adjust: S.adjust });
            S.place = null;
            updateOverlay();
            render();
            if (converted) applyToSheet(undefined, overlay.show);
          },
        }),
      ),
    );
    section.append(placeDetails);
  }

  // 8. Colors & Background Card
  const colorDetails = el("details", { className: "card-details", open: studioMode !== "grid" },
    el("summary", { textContent: "Colors & background" }),
  );
  if (studioMode !== "grid") {
    colorDetails.append(
      control("Base metal (background)", select(palOpts), () => S.background, (v) => (S.background = Number(v))),
      control(
        "Remove image background",
        select([["off", "Off"], ["edge", "Outer edge only (keeps interior white)"], ["global", "Every matching pixel"]]),
        () => (!S.knockout ? "off" : S.knockoutMode ?? "edge"),
        (v) => {
          if (v === "off") S.knockout = false;
          else { S.knockout = true; S.knockoutMode = v as "edge" | "global"; }
        },
      ),
      control(
        "Transparent pixels",
        select([["background", "Base metal"], ["empty", "No ring (cut-out gap)"], ["white", "White"]]),
        () => S.transparent ?? "white",
        (v) => (S.transparent = v as ImageSettings["transparent"]),
      ),
    );
  }
  const colorModeCtrl = control(
    "Color selection",
    select([["palette", "All checked colors"], ["auto", "Best N checked colors"]]),
    () => S.colorMode,
    (v) => {
      S.colorMode = v as ImageSettings["colorMode"];
      const nRow = colorDetails.querySelector<HTMLElement>(".auto-n-wrap");
      if (nRow) nRow.hidden = S.colorMode !== "auto";
    },
  );
  const nWrap = el("div", { className: "auto-n-wrap", hidden: S.colorMode !== "auto" },
    control("Max colors (N)", num(2, 32), () => S.colorCount, (v) => (S.colorCount = Math.max(2, Number(v)))),
  );
  colorDetails.append(
    colorModeCtrl,
    nWrap,
    el("span", { className: "micro-label", textContent: "Allowed palette colors" }),
    allowedList(p),
  );
  section.append(colorDetails);

  // 9. Adjustments & Crop Card
  const adjDetails = el("details", { className: "card-details", open: studioMode === "photo" },
    el("summary", { textContent: "Tone & crop" }),
  );
  if (studioMode === "photo") {
    adjDetails.append(
      control(
        "Dithering",
        select([["none", "None"], ["checker", "Checkered"], ["diffusion", "Error diffusion (Floyd-Steinberg)"]]),
        () => S.dither,
        (v) => (S.dither = v as ImageSettings["dither"]),
      ),
    );
  }
  adjDetails.append(
    control("Brightness", range(-100, 100), () => S.adjust.brightness, (v) => (S.adjust.brightness = Number(v)), true, (v) => `${Number(v) > 0 ? "+" : ""}${v}`),
    control("Contrast", range(-100, 100), () => S.adjust.contrast, (v) => (S.adjust.contrast = Number(v)), true, (v) => `${Number(v) > 0 ? "+" : ""}${v}`),
    control("Saturation", range(-100, 100), () => S.adjust.saturation, (v) => (S.adjust.saturation = Number(v)), true, (v) => `${Number(v) > 0 ? "+" : ""}${v}`),
    el("div", { className: "row2" },
      control("Crop left %", num(0, 90), () => Math.round(S.crop.left * 100), (v) => (S.crop.left = Number(v) / 100)),
      control("Crop right %", num(0, 90), () => Math.round(S.crop.right * 100), (v) => (S.crop.right = Number(v) / 100)),
      control("Crop top %", num(0, 90), () => Math.round(S.crop.top * 100), (v) => (S.crop.top = Number(v) / 100)),
      control("Crop bottom %", num(0, 90), () => Math.round(S.crop.bottom * 100), (v) => (S.crop.bottom = Number(v) / 100)),
    ),
    el("button", {
      type: "button",
      className: "ghost-btn small",
      textContent: "Reset tone & crop",
      onclick: () => {
        S.adjust = { brightness: 0, contrast: 0, saturation: 0 };
        S.crop = { left: 0, top: 0, right: 0, bottom: 0 };
        render();
        updateOverlay();
        if (converted) applyToSheet(undefined, overlay.show);
      },
    }),
  );
  section.append(adjDetails);

  // 10. Detail, Cleanup & Outlines (for Artwork / Advanced)
  if (studioMode !== "grid") {
    const cleanDetails = el("details", { className: "card-details" },
      el("summary", { textContent: "Detail, cleanup & outlines" }),
    );
    if (S.sampling === "mode") {
      cleanDetails.append(
        control("Thin-line boost", range(1, 20), () => S.detail, (v) => (S.detail = Number(v)), true, (v) => `${v}×`),
      );
    }
    cleanDetails.append(
      control("Remove lone rings", check(), () => S.removeLone, (v) => (S.removeLone = v === "true")),
      control("Merge regions smaller than (rings)", num(0, 200), () => S.minRegion, (v) => (S.minRegion = Math.max(0, Number(v)))),
      control("Clean lines thinner than (rings)", num(0, 4, 0.5), () => S.thinLines, (v) => (S.thinLines = Math.max(0, Number(v)))),
      control(
        "Outlines grow into",
        select([["-1", "Base metal only"], ...palOpts.filter(([v]) => Number(v) !== S.background).map(([v, t]): [string, string] => [v, `Base metal + ${t}`])]),
        () => S.outlineInto,
        (v) => (S.outlineInto = Number(v)),
      ),
      el("div", { className: "row3" }, ...[0, 1, 2].map((k) =>
        control(["Outline 1", "Outline 2", "Outline 3"][k], select([["-1", "None"], ...palOpts]), () => S.outlines[k] ?? -1, (v) => {
          const next = [0, 1, 2].map((j) => (j === k ? Number(v) : S.outlines[j] ?? -1));
          const cut = next.indexOf(-1);
          S.outlines = cut === -1 ? next : next.slice(0, cut);
        }),
      )),
    );
    section.append(cleanDetails);
  }

  previewAfter();
}

export function initImagePanel(container: HTMLElement, view: Preview): void {
  section = container;
  preview = view;
  preview.onCameraChange(syncTransformOverlay);

  const snapshot = () => ({ source, settings, studioMode, converted, overlay: { ...overlay } });
  const sessions = new Map<string, ReturnType<typeof snapshot>>();
  let key = current().referenceImage ?? "";
  let lastPalAndShape = "";

  const clear = () => {
    source = null;
    settings = structuredClone(DEFAULT_IMAGE_SETTINGS);
    studioMode = "artwork";
    converted = false;
    overlay.show = false;
    clearTimeout(afterTimer);
  };

  imageHooks.clear = () => {
    clear();
    sessions.clear();
    render();
    updateOverlay();
  };
  imageHooks.saved = (draft) => {
    const target = current(draft).referenceImage ?? "";
    const session = key === target ? snapshot() : sessions.get(target);
    return session?.source ? { dataUrl: session.source.dataUrl, settings: { ...session.settings } } : undefined;
  };
  imageHooks.restore = async (img) => {
    const rest = img.settings as Partial<ImageSettings>;
    settings = { ...structuredClone(DEFAULT_IMAGE_SETTINGS), ...rest };
    await loadImage(img.dataUrl, true);
  };

  onRefresh(() => {
    const p = current();
    const target = p.referenceImage ?? "";
    const sig = `${p.cols}x${p.rows}|${p.palette.map((c) => c.name + c.hex).join(",")}`;
    if (target !== key) {
      sessions.set(key, snapshot());
      key = target;
      clear();
      const saved = sessions.get(target);
      if (saved) {
        source = saved.source;
        settings = saved.settings;
        studioMode = saved.studioMode;
        converted = saved.converted;
        Object.assign(overlay, saved.overlay);
      }
      for (const id of sessions.keys()) {
        if (id !== "" && id !== key && id !== current("mine").referenceImage && id !== current("claude").referenceImage) sessions.delete(id);
      }
      lastPalAndShape = sig;
      render();
    } else if (sig !== lastPalAndShape && (!section || !section.contains(document.activeElement))) {
      lastPalAndShape = sig;
      render();
    } else {
      previewAfter();
    }
    updateOverlay();
  });

  render();
}
