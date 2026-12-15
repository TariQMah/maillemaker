// Image → pattern controls with live before/after. Slider drags redraw the "after" thumbnail; releasing applies to the sheet.
import { DEFAULT_IMAGE_SETTINGS, fitPlacement, gridForImage, imagePlacement, imageToPattern, type ImageSettings, type Pixels } from "../core/image-to-pattern.ts";
import { EMPTY, resized, rowLength, type Pattern } from "../core/pattern.ts";
import { contentCrop } from "../core/image-labels.ts";
import { imageHooks } from "./files.ts";
import type { Preview } from "./preview.ts";
import { current, layout, onRefresh, setPattern, setStatus, type DraftName } from "./state.ts";

const MAX_SIDE = 1200;
let settings: ImageSettings = structuredClone(DEFAULT_IMAGE_SETTINGS);
let source: { dataUrl: string; img: HTMLImageElement; pixels: Pixels } | null = null;
let converted = false; // once the user converts, setting changes re-apply to the sheet
const overlay = { show: false, opacity: 0.45 };
let section: HTMLElement;
let preview: Preview;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
}

export async function loadImage(dataUrl: string): Promise<void> {
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const k = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
  const c = el("canvas", { width: Math.round(img.width * k), height: Math.round(img.height * k) });
  const g = c.getContext("2d")!;
  g.drawImage(img, 0, 0, c.width, c.height);
  // phone photos are many MB; keep the downscaled copy so the autosave can hold it
  if (k < 1) dataUrl = c.toDataURL("image/png");
  source = { dataUrl, img, pixels: g.getImageData(0, 0, c.width, c.height) };
  if (!settings.place && layout()) settings = { ...settings, place: fitPlacement(source.pixels, current(), layout()!, settings, "contain") };
  converted = false;
  overlay.show = true;
  render();
  updateOverlay();
}

/** Tracing overlay: the cropped image placed exactly where the converter maps it. */
export function updateOverlay(): void {
  const l = layout();
  if (!source || !overlay.show || !l) return preview.setOverlay(null);
  const pl = imagePlacement(source.pixels, current(), l, settings);
  const k = source.img.width / source.pixels.width;
  const c = el("canvas", { width: Math.round(pl.crop.w * k), height: Math.round(pl.crop.h * k) });
  c.getContext("2d")!.drawImage(source.img, pl.crop.x0 * k, pl.crop.y0 * k, pl.crop.w * k, pl.crop.h * k, 0, 0, c.width, c.height);
  const x0 = pl.ox - l.sx / 2, y0 = -(pl.oy - l.sy / 2);
  preview.setOverlay(c, { x0, y0, w: pl.crop.w * pl.kx, h: pl.crop.h * pl.ky }, overlay.opacity);
}

/** Move (mm) and/or scale the placed image, keeping its center fixed when scaling. Live preview only; call commitImageMove after. */
export function nudgeImage(dxMm: number, dyMm: number, scaleBy = 1): void {
  if (!source) return;
  const l = layout()!;
  const pl = imagePlacement(source.pixels, current(), l, settings);
  // scale about the visible image's center, then move
  const kx = pl.kx * scaleBy, ky = pl.ky * scaleBy;
  const cx = pl.ox + (pl.crop.w * pl.kx) / 2 + dxMm, cy = pl.oy + (pl.crop.h * pl.ky) / 2 + dyMm;
  const ox = cx - (pl.crop.w * kx) / 2, oy = cy - (pl.crop.h * ky) / 2;
  settings = { ...settings, place: { x: ox - pl.crop.x0 * kx, y: oy - pl.crop.y0 * ky, kx, ky } };
  overlay.show = true;
  updateOverlay();
}

export function commitImageMove(): void {
  if (converted) applyToSheet();
  else render();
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
  settings = { ...settings, ...change, adjust: { ...settings.adjust, ...change.adjust }, crop: { ...settings.crop, ...change.crop } };
  render();
}

/** Convert the loaded image onto `base`, where the image is pinned. The sheet size is not changed. */
export function convert(base: Pattern = current()): Pattern {
  if (!source) throw new Error("no image loaded");
  return imageToPattern(source.pixels, base, layout()!, settings);
}

/** Snap the image to the sheet ("contain" = whole image, "cover" = fill, "stretch"). */
export function placeImage(fit: ImageSettings["fit"]): void {
  if (!source) return;
  settings = { ...settings, fit, place: fitPlacement(source.pixels, current(), layout()!, settings, fit) };
  updateOverlay();
  commitImageMove();
}

/** Resize the sheet so it just covers the image as placed. */
export function fitSheetToImage(): void {
  if (!source) return;
  const g = gridForImage(source.pixels, current(), layout()!, settings);
  const p = resized(current(), g.cols, g.rows);
  setPattern(converted ? imageToPattern(source.pixels, p, layout()!, settings) : p);
}

export async function applyToSheet(draft?: DraftName): Promise<void> {
  converted = true;
  try {
    await setPattern(convert(current(draft)), draft);
  } catch (e) {
    setStatus(e instanceof Error ? e.message : String(e));
  }
}

function drawBefore(canvas: HTMLCanvasElement): void {
  if (!source) return;
  const { img } = source, cr = settings.crop, a = settings.adjust;
  const sx = cr.left * img.width, sy = cr.top * img.height;
  const sw = img.width * (1 - cr.left - cr.right), sh = img.height * (1 - cr.top - cr.bottom);
  canvas.width = 240;
  canvas.height = Math.max(1, Math.round((240 * sh) / sw));
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.filter = `brightness(${100 + a.brightness}%) contrast(${100 + a.contrast}%) saturate(${100 + a.saturation}%)`;
  g.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
}

function drawAfter(canvas: HTMLCanvasElement, p: Pattern): void {
  const cell = Math.max(1, Math.floor(240 / (p.cols + 0.5)));
  canvas.width = Math.ceil((p.cols + 0.5) * cell);
  canvas.height = p.rows * cell;
  const g = canvas.getContext("2d")!;
  for (let r = 0; r < p.rows; r++) {
    for (let c = 0; c < rowLength(p, r); c++) {
      const v = p.rings[r * p.cols + c];
      if (v === EMPTY) continue;
      g.fillStyle = p.palette[v]?.hex ?? "#f0f";
      g.fillRect(c * cell + (r % 2) * (cell / 2), r * cell, cell, cell);
    }
  }
}

let afterTimer = 0;
function previewAfter(): void {
  clearTimeout(afterTimer);
  afterTimer = window.setTimeout(() => {
    const canvas = section.querySelector<HTMLCanvasElement>("#img-after");
    if (!canvas || !source) return;
    drawBefore(section.querySelector<HTMLCanvasElement>("#img-before")!);
    drawAfter(canvas, convert());
  }, 60);
}

// ---------- form ----------
type Getter = () => string | number | boolean;
function control(label: string, input: HTMLInputElement | HTMLSelectElement, get: Getter, set: (v: string, input: HTMLInputElement | HTMLSelectElement) => void, live = true): HTMLLabelElement {
  const v = get();
  if (input instanceof HTMLInputElement && input.type === "checkbox") input.checked = Boolean(v);
  else input.value = String(v);
  const read = () => (input instanceof HTMLInputElement && input.type === "checkbox" ? String(input.checked) : input.value);
  input.oninput = () => {
    set(read(), input);
    if (live) previewAfter();
  };
  input.onchange = () => {
    set(read(), input);
    if (converted) applyToSheet();
    else updateOverlay();
  };
  const isBox = input instanceof HTMLInputElement && input.type === "checkbox";
  return el("label", { className: isBox ? "inline" : "" }, ...(isBox ? [input, label] : [label, input]));
}

const range = (min: number, max: number, step = 1) => el("input", { type: "range", min: String(min), max: String(max), step: String(step) });
const num = (min: number, max: number) => el("input", { type: "number", min: String(min), max: String(max) });
const check = () => el("input", { type: "checkbox" });
function select(options: [string, string][]): HTMLSelectElement {
  const s = el("select");
  for (const [value, text] of options) s.append(el("option", { value, textContent: text }));
  return s;
}

function render(): void {
  const p = current();
  const palOpts = p.palette.map((c, i): [string, string] => [String(i), c.name]);
  section.replaceChildren();
  const file = el("input", { type: "file", accept: "image/*", hidden: true });
  file.onchange = async () => {
    const f = file.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => loadImage(String(reader.result));
    reader.readAsDataURL(f);
  };
  section.append(file, el("button", { textContent: source ? "Change image…" : "Load image…", onclick: () => file.click() }));
  if (!source) return;

  const S = settings;
  const opacity = range(0.05, 1, 0.05);
  opacity.value = String(overlay.opacity);
  opacity.oninput = () => {
    overlay.opacity = Number(opacity.value);
    updateOverlay();
  };
  const show = check();
  show.checked = overlay.show;
  show.onchange = () => {
    overlay.show = show.checked;
    updateOverlay();
  };
  section.append(
    el("button", { className: "accent", textContent: converted ? "Re-convert" : "Convert to rings", onclick: () => applyToSheet() }),
    el("label", { className: "inline" }, show, "Show image over rings (for tracing)"),
    el("button", { textContent: "Trim to content", title: "Crop away the image's plain background border", onclick: () => {
      const px = source!.pixels;
      updateSettings({ crop: contentCrop({ width: px.width, height: px.height, data: px.data, crop: { x0: 0, y0: 0, w: px.width, h: px.height }, adjust: settings.adjust }) });
      if (converted) applyToSheet();
      else updateOverlay();
    } }),
    el("label", {}, "Overlay opacity", opacity),
    el("div", { className: "hint", textContent: "Move image tool (M): drag to move it, Shift-drag up/down to resize." }),
    el("div", { className: "btns" },
      el("button", { className: "small", textContent: "Whole image", title: "Fit the whole image inside the sheet", onclick: () => placeImage("contain") }),
      el("button", { className: "small", textContent: "Fill sheet", title: "Cover the sheet, cropping image edges", onclick: () => placeImage("cover") }),
      el("button", { className: "small", textContent: "Stretch", title: "Stretch the image to the sheet", onclick: () => placeImage("stretch") }),
      el("button", { className: "small", textContent: "Fit sheet to image", title: "Resize the sheet to just cover the image where it is", onclick: fitSheetToImage })),
    el("div", { className: "compare" },
      el("figure", {}, el("figcaption", { textContent: "before" }), el("canvas", { id: "img-before" })),
      el("figure", {}, el("figcaption", { textContent: "after" }), el("canvas", { id: "img-after" }))),
    el("div", { className: "row2" },
      control("Crop left %", num(0, 90), () => Math.round(S.crop.left * 100), (v) => (S.crop.left = Number(v) / 100)),
      control("Crop right %", num(0, 90), () => Math.round(S.crop.right * 100), (v) => (S.crop.right = Number(v) / 100)),
      control("Crop top %", num(0, 90), () => Math.round(S.crop.top * 100), (v) => (S.crop.top = Number(v) / 100)),
      control("Crop bottom %", num(0, 90), () => Math.round(S.crop.bottom * 100), (v) => (S.crop.bottom = Number(v) / 100))),
    control("Brightness", range(-100, 100), () => S.adjust.brightness, (v) => (S.adjust.brightness = Number(v))),
    control("Contrast", range(-100, 100), () => S.adjust.contrast, (v) => (S.adjust.contrast = Number(v))),
    control("Saturation", range(-100, 100), () => S.adjust.saturation, (v) => (S.adjust.saturation = Number(v))),
    control("Base metal (background)", select(palOpts), () => S.background, (v) => (S.background = Number(v))),
    control("Image background → base metal", check(), () => S.knockout, (v) => (S.knockout = v === "true")),
    control("Colors", select([["palette", "every checked color"], ["auto", "best N of the checked colors"]]), () => S.colorMode, (v) => (S.colorMode = v as ImageSettings["colorMode"])),
    control("N (auto)", num(2, 32), () => S.colorCount, (v) => (S.colorCount = Math.max(2, Number(v)))),
    allowedList(p),
    control("Sampling", select([["mode", "most common color"], ["average", "average color"]]), () => S.sampling, (v) => (S.sampling = v as ImageSettings["sampling"])),
    control("Line detail (most common)", range(1, 30), () => S.detail, (v) => (S.detail = Number(v))),
    control("Dithering (average)", select([["none", "none"], ["checker", "checkered"], ["diffusion", "error diffusion"]]), () => S.dither, (v) => (S.dither = v as ImageSettings["dither"])),
    control("Remove lone rings", check(), () => S.removeLone, (v) => (S.removeLone = v === "true")),
    control("Merge regions smaller than (rings)", num(0, 200), () => S.minRegion, (v) => (S.minRegion = Math.max(0, Number(v)))),
    control("Remove lines thinner than (rings, 0 = off)", el("input", { type: "number", min: "0", max: "4", step: "0.5" }), () => S.thinLines, (v) => (S.thinLines = Math.max(0, Number(v)))),
    control("Outlines grow into", select([["-1", "base metal only"], ...palOpts.filter(([v]) => Number(v) !== S.background).map(([v, t]): [string, string] => [v, `base metal + ${t}`])]), () => S.outlineInto, (v) => (S.outlineInto = Number(v))),
    el("div", { className: "row2" }, ...[0, 1, 2].map((k) =>
      control(["Outline inner", "Outline 2", "Outline 3"][k], select([["-1", "none"], ...palOpts]), () => S.outlines[k] ?? -1, (v) => {
        const next = [0, 1, 2].map((j) => (j === k ? Number(v) : S.outlines[j] ?? -1));
        const cut = next.indexOf(-1);
        S.outlines = cut === -1 ? next : next.slice(0, cut);
      }))),
  );
  previewAfter();
}

function allowedList(p: Pattern): HTMLElement {
  const box = el("div", { className: "allowed" });
  const all = settings.allowed.length ? settings.allowed : p.palette.map((_, i) => i);
  p.palette.forEach((c, i) => {
    const cb = check();
    const dot = el("span", { className: "dot" });
    dot.style.background = c.hex;
    box.append(control(c.name, cb, () => all.includes(i), () => {
      const now = settings.allowed.length ? settings.allowed : p.palette.map((_, j) => j);
      const next = p.palette.map((_, j) => j).filter((j) => (j === i ? cb.checked : now.includes(j)));
      settings.allowed = next;
    }));
    cb.after(dot);
  });
  return box;
}

export function initImagePanel(el: HTMLElement, view: Preview): void {
  section = el;
  preview = view;
  // Generated projects carry an independent reference. Keep the user's tracing
  // session intact while reviewing or discarding an agent draft.
  const snapshot = () => ({source,settings,converted,overlay:{...overlay}});
  const sessions = new Map<string, ReturnType<typeof snapshot>>();
  let key = current().referenceImage ?? "";
  const clear = () => {
    source = null; settings = structuredClone(DEFAULT_IMAGE_SETTINGS);
    converted = false; overlay.show = false; clearTimeout(afterTimer);
  };
  // New and Open start fresh: drop the image and any tracing sessions saved for other projects
  imageHooks.clear = () => { clear(); sessions.clear(); render(); updateOverlay(); };
  imageHooks.saved = draft => {
    const target = current(draft).referenceImage ?? "";
    const session = key === target ? snapshot() : sessions.get(target);
    return session?.source ? {dataUrl:session.source.dataUrl,settings:{...session.settings}} : undefined;
  };
  imageHooks.restore = async (img) => {
    const rest = img.settings as Partial<ImageSettings>;
    settings = { ...structuredClone(DEFAULT_IMAGE_SETTINGS), ...rest };
    await loadImage(img.dataUrl);
  };
  // palette names/colors can change; rebuild the form when nothing in it has focus
  onRefresh(() => {
    const target = current().referenceImage ?? "";
    if (target !== key) {
      sessions.set(key,snapshot());
      key = target;
      clear();
      const saved = sessions.get(target);
      if (saved) {
        source = saved.source; settings = saved.settings; converted = saved.converted;
        Object.assign(overlay,saved.overlay);
      }
      for (const id of sessions.keys()) {
        if (id !== "" && id !== key && id !== current("mine").referenceImage && id !== current("claude").referenceImage) sessions.delete(id);
      }
      render();
    } else if (!section.contains(document.activeElement)) render();
    updateOverlay();
  });
  render();
}
