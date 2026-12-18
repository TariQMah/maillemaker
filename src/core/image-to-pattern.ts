// Image → E4-1 inlay. Supports both weave-accurate physical mapping (sx/sy spacing) and exact 1:1 pixel-grid mapping.
import { hexToRgb, labDist2, nearest, rgbToHex, rgbToLab, type Adjust, type Lab, type RGB } from "./color.ts";
import { labelPixels, readAlpha, readRgb, removeThin, type KnockoutMode, type LabelInput, type TransparentMode } from "./image-labels.ts";
import type { E41Layout } from "./e41-solver.ts";
import { EMPTY, rowLength, type PaletteColor, type Pattern } from "./pattern.ts";
import { cleanupLone, cleanupSmallRegions, growOutlines } from "./pattern-cleanup.ts";

export interface Pixels {
  width: number;
  height: number;
  data: Uint8ClampedArray | number[]; // RGBA
}

export type MappingMode = "physical" | "grid";

export interface ImageSettings {
  mapping?: MappingMode; // "physical" (default, real sx/sy aspect) or "grid" (exact 1:1 cell-to-ring mapping)
  fit: "contain" | "cover" | "stretch";
  crop: { left: number; top: number; right: number; bottom: number }; // fraction trimmed from each side
  place: Placement | null; // pinned image position on the sheet; null = place by `fit` (relative to the sheet)
  adjust: Adjust;
  colorMode: "auto" | "palette"; // auto: use the best `colorCount` palette colors; palette: every allowed color
  colorCount: number;
  allowed: number[]; // usable palette indices (empty = all)
  background: number; // palette index for empty areas and base metal
  knockout: boolean; // pixels matching the image's edge color become background
  knockoutMode?: KnockoutMode; // "global" (default) or "edge" (flood-fill from border only)
  transparent?: TransparentMode; // how transparent PNG pixels map ("white" default, "background", or "empty")
  sampling: "average" | "mode";
  detail: number; // mode sampling: weight of non-background colors (higher keeps thin lines)
  dither: "none" | "checker" | "diffusion"; // average sampling only
  removeLone: boolean;
  minRegion: number; // merge color regions smaller than this many rings (0 = off)
  thinLines: number; // remove lines thinner than this many rings before sampling (0 = off); regrow them with `outlines`
  outlines: number[]; // palette colors grown around shapes, one ring each, inside → out
  outlineInto: number; // outlines grow into base metal and this color (-1 = base metal only), e.g. a logo's black backing
}

export const DEFAULT_IMAGE_SETTINGS: ImageSettings = {
  mapping: "physical",
  fit: "contain",
  crop: { left: 0, top: 0, right: 0, bottom: 0 },
  place: null,
  adjust: { brightness: 0, contrast: 0, saturation: 0 },
  colorMode: "palette",
  colorCount: 5,
  allowed: [],
  background: 0,
  knockout: true,
  knockoutMode: "edge",
  transparent: "white",
  sampling: "mode",
  detail: 2,
  dither: "none",
  removeLone: true,
  minRegion: 0,
  thinLines: 0,
  outlines: [],
  outlineInto: -1,
};

/** Pinned placement: top-left of the whole (uncropped) image in sheet mm, and mm per image pixel on each axis. Cropping hides edges without moving the picture. */
export interface Placement {
  x: number;
  y: number;
  kx: number;
  ky: number;
}

export interface CropBox { x0: number; y0: number; w: number; h: number }

export function cropBox(img: Pixels, s: ImageSettings): CropBox {
  const x0 = s.crop.left * img.width, y0 = s.crop.top * img.height;
  return { x0, y0, w: Math.max(1, img.width * (1 - s.crop.left - s.crop.right)), h: Math.max(1, img.height * (1 - s.crop.top - s.crop.bottom)) };
}

/** Sheet extent in ring-center space: x from -sx/2, y from -sy/2. */
function sheetExtent(p: Pattern, l: E41Layout): { W: number; H: number } {
  const shift = p.rowMode === "equal" && p.rows > 1 ? l.sx / 2 : 0;
  return { W: (p.cols - 1) * l.sx + shift + l.sx, H: p.rows * l.sy };
}

/**
 * Where the cropped image sits on the sheet. Sheet coords are mm with (0,0) at the top-left of ring (0,0)'s cell,
 * i.e. world x = sheetX − sx/2, world y = −(sheetY − sy/2). kx/ky are mm per image pixel.
 */
export function imagePlacement(img: Pixels, p: Pattern, l: E41Layout, s: ImageSettings): { crop: CropBox; kx: number; ky: number; ox: number; oy: number; W: number; H: number } {
  const crop = cropBox(img, s);
  const { W, H } = sheetExtent(p, l);
  if (s.mapping === "grid" && !s.place) {
    // In 1:1 grid mode, map cropped image cleanly onto the exact cols × rows grid span
    const gridW = p.cols * l.sx, gridH = p.rows * l.sy;
    return { crop, kx: gridW / crop.w, ky: gridH / crop.h, ox: 0, oy: 0, W: gridW, H: gridH };
  }
  if (s.place) return { crop, kx: s.place.kx, ky: s.place.ky, ox: s.place.x + crop.x0 * s.place.kx, oy: s.place.y + crop.y0 * s.place.ky, W, H };
  let kx = W / crop.w, ky = H / crop.h;
  if (s.fit !== "stretch") kx = ky = s.fit === "contain" ? Math.min(kx, ky) : Math.max(kx, ky);
  return { crop, kx, ky, ox: (W - crop.w * kx) / 2, oy: (H - crop.h * ky) / 2, W, H };
}

/** Pin the image where `fit` would put it on the current sheet. */
export function fitPlacement(img: Pixels, p: Pattern, l: E41Layout, s: ImageSettings, fit: ImageSettings["fit"]): Placement {
  const pl = imagePlacement(img, p, l, { ...s, place: null, fit });
  return { x: pl.ox - pl.crop.x0 * pl.kx, y: pl.oy - pl.crop.y0 * pl.ky, kx: pl.kx, ky: pl.ky };
}

/** Grid size whose sheet just covers the pinned image. */
export function gridForImage(img: Pixels, p: Pattern, l: E41Layout, s: ImageSettings): { cols: number; rows: number } {
  const pl = imagePlacement(img, p, l, s);
  const right = pl.ox + pl.crop.w * pl.kx, bottom = pl.oy + pl.crop.h * pl.ky;
  const shift = p.rowMode === "equal" ? l.sx / 2 : 0;
  return { cols: Math.max(2, Math.ceil((right - shift) / l.sx)), rows: Math.max(2, Math.ceil(bottom / l.sy)) };
}

/** Rows that make the sheet match the (cropped) image's aspect ratio for a given width in rings. */
export function rowsForAspect(img: Pixels, s: ImageSettings, cols: number, l: E41Layout, rowMode: Pattern["rowMode"]): number {
  const c = cropBox(img, s);
  const shift = rowMode === "equal" ? l.sx / 2 : 0;
  const W = (cols - 1) * l.sx + shift + l.sx;
  return Math.max(2, Math.round((W * (c.h / c.w)) / l.sy));
}

export interface PixelArtInfo {
  isPixelArt: boolean;
  suggestedCols: number;
  suggestedRows: number;
  blockSize: number;
  uniqueColors: number;
}

function gcd(a: number, b: number): number {
  a = Math.abs(a); b = Math.abs(b);
  while (b) { const t = b; b = a % b; a = t; }
  return a;
}

/** Detect native pixel art (small dimensions) or integer-upscaled pixel art (uniform k×k squares). */
export function detectPixelArt(img: Pixels): PixelArtInfo {
  const { width: w, height: h, data } = img;
  // Count unique quantized colors (sampled for speed on large images)
  const step = Math.max(1, Math.floor(Math.max(w, h) / 160));
  const colorSet = new Set<number>();
  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const i = (y * w + x) * 4;
      if ((data[i + 3] ?? 255) < 128) continue;
      const key = ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3);
      colorSet.add(key);
      if (colorSet.size > 64) break;
    }
    if (colorSet.size > 64) break;
  }
  const uniqueColors = colorSet.size;

  // Case 1: Native pixel art (e.g., 16x16, 20x20, 32x32, 64x64, up to 128x128)
  if (w <= 128 && h <= 128) {
    return { isPixelArt: true, suggestedCols: w, suggestedRows: h, blockSize: 1, uniqueColors };
  }

  // Case 2: Integer-upscaled pixel art (e.g., 20x20 exported at 10x = 200x200 or 20x = 400x400)
  const common = gcd(w, h);
  if (common >= 2) {
    // Test candidate block sizes (largest clean grid first, giving cols/rows between 4 and 128)
    const candidates: number[] = [];
    for (let k = 2; k <= common; k++) {
      if (common % k === 0 && w / k <= 128 && h / k <= 128 && w / k >= 4 && h / k >= 4) {
        candidates.push(k);
      }
    }
    // Check from largest block size downwards
    candidates.sort((a, b) => b - a);
    for (const k of candidates) {
      const cols = w / k, rows = h / k;
      let checked = 0, uniform = 0;
      const rStep = Math.max(1, Math.floor(rows / 24));
      const cStep = Math.max(1, Math.floor(cols / 24));
      for (let r = 0; r < rows; r += rStep) {
        for (let c = 0; c < cols; c += cStep) {
          checked++;
          const cx = c * k + Math.floor(k / 2), cy = r * k + Math.floor(k / 2);
          const ci = (cy * w + cx) * 4;
          const cr = data[ci], cg = data[ci + 1], cb = data[ci + 2], ca = data[ci + 3] ?? 255;
          // Compare 4 inset corners of the k×k block against its center
          const pad = k >= 4 ? 1 : 0;
          const pts = [
            [c * k + pad, r * k + pad],
            [(c + 1) * k - 1 - pad, r * k + pad],
            [c * k + pad, (r + 1) * k - 1 - pad],
            [(c + 1) * k - 1 - pad, (r + 1) * k - 1 - pad],
          ];
          let ok = true;
          for (const [px, py] of pts) {
            const pi = (py * w + px) * 4;
            if (
              Math.abs(data[pi] - cr) > 14 ||
              Math.abs(data[pi + 1] - cg) > 14 ||
              Math.abs(data[pi + 2] - cb) > 14 ||
              Math.abs((data[pi + 3] ?? 255) - ca) > 30
            ) {
              ok = false;
              break;
            }
          }
          if (ok) uniform++;
        }
      }
      if (checked > 0 && uniform / checked >= 0.94) {
        return { isPixelArt: true, suggestedCols: cols, suggestedRows: rows, blockSize: k, uniqueColors };
      }
    }
  }

  return { isPixelArt: false, suggestedCols: w, suggestedRows: h, blockSize: 1, uniqueColors };
}

/** Realistic anodized aluminum & bare metal jump-ring colors widely stocked by chainmaille suppliers. */
export const JUMP_RING_COLORS: { name: string; hex: string }[] = [
  { name: "silver", hex: "#c9ccd1" },
  { name: "black", hex: "#141416" },
  { name: "gunmetal", hex: "#50545c" },
  { name: "white", hex: "#f0f0ee" },
  { name: "red", hex: "#b8181e" },
  { name: "burgundy", hex: "#6b151e" },
  { name: "orange", hex: "#df6214" },
  { name: "copper", hex: "#9e542a" },
  { name: "bronze", hex: "#7d5630" },
  { name: "gold", hex: "#c89b28" },
  { name: "yellow", hex: "#e8c41c" },
  { name: "champagne", hex: "#c9b998" },
  { name: "lime", hex: "#78b828" },
  { name: "green", hex: "#1c7a32" },
  { name: "teal", hex: "#147c7e" },
  { name: "sky blue", hex: "#4a9ed8" },
  { name: "blue", hex: "#1c4ec4" },
  { name: "navy", hex: "#1a2868" },
  { name: "purple", hex: "#6c2eb8" },
  { name: "lavender", hex: "#a67cd8" },
  { name: "pink", hex: "#d85a8c" },
  { name: "rose", hex: "#b83668" },
  { name: "brown", hex: "#54341e" },
];

const JUMP_RING_LAB = JUMP_RING_COLORS.map((s) => ({ ...s, lab: rgbToLab(hexToRgb(s.hex)) }));

function guessColorName(rgb: RGB, usedNames: Set<string>): string {
  const lab = rgbToLab(rgb);
  let best = JUMP_RING_LAB[0].name, bestD = Infinity;
  for (const s of JUMP_RING_LAB) {
    const d = labDist2(lab, s.lab);
    if (d < bestD) { bestD = d; best = s.name; }
  }
  if (!usedNames.has(best)) { usedNames.add(best); return best; }
  for (let n = 2; n < 64; n++) {
    const candidate = `${best} ${n}`;
    if (!usedNames.has(candidate)) { usedNames.add(candidate); return candidate; }
  }
  return rgbToHex(rgb);
}

/**
 * Extract up to `maxColors` well-separated main colors from an image.
 * Combines similar shades aggressively in OKLab and, when `snapToRingColors` is true,
 * snaps each extracted color to the nearest real anodized/metal jump-ring color (deduplicated).
 */
export function extractPaletteFromPixels(
  img: Pixels,
  maxColors = 5,
  crop?: CropBox,
  snapToRingColors = true,
): PaletteColor[] {
  const box = crop ?? { x0: 0, y0: 0, w: img.width, h: img.height };
  const step = Math.max(1, Math.floor(Math.max(box.w, box.h) / 160));
  const buckets = new Map<number, { count: number; r: number; g: number; b: number }>();
  for (let y = Math.floor(box.y0); y < Math.min(img.height, Math.ceil(box.y0 + box.h)); y += step) {
    for (let x = Math.floor(box.x0); x < Math.min(img.width, Math.ceil(box.x0 + box.w)); x += step) {
      const i = (y * img.width + x) * 4;
      if ((img.data[i + 3] ?? 255) < 128) continue;
      const r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      const entry = buckets.get(key) ?? { count: 0, r: 0, g: 0, b: 0 };
      entry.count++; entry.r += r; entry.g += g; entry.b += b;
      buckets.set(key, entry);
    }
  }
  if (!buckets.size) return [{ name: "silver", hex: "#c9ccd1" }];

  // When snapping to real jump-ring colors, vote directly into the real ring catalog so like shades merge cleanly!
  if (snapToRingColors) {
    const ringVotes = new Map<number, number>();
    const ringLabList = JUMP_RING_LAB.map((c) => c.lab);
    for (const e of buckets.values()) {
      const rgb: RGB = [e.r / e.count, e.g / e.count, e.b / e.count];
      const idx = nearest(rgbToLab(rgb), ringLabList);
      ringVotes.set(idx, (ringVotes.get(idx) ?? 0) + e.count);
    }
    const ranked = [...ringVotes.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([idx, count]) => ({ ...JUMP_RING_LAB[idx], count }));

    // Merge close jump-ring neighbors when user asks for fewer colors (e.g. red + burgundy -> red)
    const chosen: typeof ranked = [];
    const minSep = maxColors <= 3 ? 0.14 : maxColors <= 5 ? 0.105 : 0.075;
    for (const cand of ranked) {
      if (chosen.length >= maxColors) break;
      const tooClose = chosen.some((c) => Math.sqrt(labDist2(c.lab, cand.lab)) < minSep);
      if (!tooClose) chosen.push(cand);
    }
    // If aggressive separation left room and more distinct votes exist, fill remaining slots with farthest colors
    if (chosen.length < maxColors) {
      for (const cand of ranked) {
        if (chosen.length >= maxColors) break;
        if (chosen.some((c) => c.name === cand.name)) continue;
        chosen.push(cand);
      }
    }
    return chosen.map((c) => ({ name: c.name, hex: c.hex }));
  }

  // Exact image color mode: aggressively merge similar shades in OKLab (0.095 threshold), then k-means++
  const sorted = [...buckets.values()]
    .map((e) => {
      const rgb: RGB = [e.r / e.count, e.g / e.count, e.b / e.count];
      return { count: e.count, rgb, lab: rgbToLab(rgb) };
    })
    .sort((a, b) => b.count - a.count);

  const clusters: { count: number; rgb: RGB; lab: Lab }[] = [];
  const mergeThreshold = 0.095 ** 2;
  for (const item of sorted) {
    let merged = false;
    for (const c of clusters) {
      if (labDist2(item.lab, c.lab) < mergeThreshold) {
        const total = c.count + item.count;
        c.rgb = [
          (c.rgb[0] * c.count + item.rgb[0] * item.count) / total,
          (c.rgb[1] * c.count + item.rgb[1] * item.count) / total,
          (c.rgb[2] * c.count + item.rgb[2] * item.count) / total,
        ];
        c.lab = rgbToLab(c.rgb);
        c.count = total;
        merged = true;
        break;
      }
    }
    if (!merged) clusters.push({ ...item });
  }

  const picked: typeof clusters = [];
  if (clusters.length <= maxColors) {
    picked.push(...clusters);
  } else {
    picked.push(clusters[0]);
    const remaining = clusters.slice(1);
    while (picked.length < maxColors && remaining.length) {
      let bestIdx = 0, bestScore = -1;
      for (let i = 0; i < remaining.length; i++) {
        let minDist = Infinity;
        for (const p of picked) minDist = Math.min(minDist, Math.sqrt(labDist2(remaining[i].lab, p.lab)));
        const score = minDist * Math.pow(remaining[i].count, 0.42);
        if (score > bestScore) { bestScore = score; bestIdx = i; }
      }
      picked.push(remaining.splice(bestIdx, 1)[0]);
    }
    let centroids: Lab[] = picked.map((p) => [...p.lab] as Lab);
    for (let iter = 0; iter < 4; iter++) {
      const sums = centroids.map(() => ({ w: 0, r: 0, g: 0, b: 0 }));
      for (const item of clusters) {
        const k = nearest(item.lab, centroids);
        sums[k].w += item.count;
        sums[k].r += item.rgb[0] * item.count;
        sums[k].g += item.rgb[1] * item.count;
        sums[k].b += item.rgb[2] * item.count;
      }
      for (let k = 0; k < centroids.length; k++) {
        if (sums[k].w > 0) {
          const rgb: RGB = [sums[k].r / sums[k].w, sums[k].g / sums[k].w, sums[k].b / sums[k].w];
          picked[k].rgb = rgb;
          picked[k].count = sums[k].w;
          centroids[k] = rgbToLab(rgb);
        }
      }
    }
    picked.sort((a, b) => b.count - a.count);
  }

  const usedNames = new Set<string>();
  return picked.map((c) => ({
    name: guessColorName(c.rgb, usedNames),
    hex: rgbToHex(c.rgb),
  }));
}

export interface GridRecommendation {
  id: string;
  label: string;
  note: string;
  cols: number;
  rows: number;
  recommended?: boolean;
}

/** Analyze cropped image detail & aspect ratio to recommend crisp ring-grid dimensions. */
export function recommendGridSizes(
  img: Pixels,
  crop: CropBox,
  l: E41Layout,
  currentCols: number,
  currentRows: number,
  pixelArt?: PixelArtInfo,
): GridRecommendation[] {
  const aspect = crop.w / Math.max(1, crop.h);
  const ringRatio = l.sx / Math.max(0.01, l.sy);
  const gridAspect = aspect / ringRatio;

  const fitLong = (longSide: number): { cols: number; rows: number } => {
    if (gridAspect >= 1) {
      const cols = Math.max(6, Math.round(longSide));
      const rows = Math.max(6, Math.round(cols / gridAspect));
      return { cols, rows };
    }
    const rows = Math.max(6, Math.round(longSide));
    const cols = Math.max(6, Math.round(rows * gridAspect));
    return { cols, rows };
  };

  // Measure visual detail density on a 48×48 luminance sample of the crop
  const N = 48;
  const lum = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    const sy = Math.min(img.height - 1, Math.floor(crop.y0 + ((y + 0.5) / N) * crop.h));
    for (let x = 0; x < N; x++) {
      const sx = Math.min(img.width - 1, Math.floor(crop.x0 + ((x + 0.5) / N) * crop.w));
      const i = (sy * img.width + sx) * 4;
      const a = (img.data[i + 3] ?? 255) / 255;
      const r = img.data[i] * a + 255 * (1 - a);
      const g = img.data[i + 1] * a + 255 * (1 - a);
      const b = img.data[i + 2] * a + 255 * (1 - a);
      lum[y * N + x] = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    }
  }
  let edgePixels = 0;
  for (let y = 1; y < N - 1; y++) {
    for (let x = 1; x < N - 1; x++) {
      const gx = Math.abs(lum[y * N + (x + 1)] - lum[y * N + (x - 1)]);
      const gy = Math.abs(lum[(y + 1) * N + x] - lum[(y - 1) * N + x]);
      if (gx + gy > 0.18) edgePixels++;
    }
  }
  const edgeRatio = edgePixels / ((N - 2) * (N - 2));

  const out: GridRecommendation[] = [];
  const seen = new Set<string>();
  const add = (rec: GridRecommendation) => {
    const key = `${rec.cols}x${rec.rows}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(rec);
  };

  // 1. Current canvas size
  add({ id: "current", label: "Current canvas", note: "1:1 to your current sheet", cols: currentCols, rows: currentRows });

  // 2. Native / upscaled pixel art exact match (when crop is full image)
  const fullCrop = Math.abs(crop.w - img.width) <= 2 && Math.abs(crop.h - img.height) <= 2;
  if (pixelArt?.isPixelArt && fullCrop && pixelArt.suggestedCols <= 128 && pixelArt.suggestedRows <= 128) {
    add({
      id: "pixel",
      label: "Exact pixel art",
      note: "1 ring per pixel square",
      cols: pixelArt.suggestedCols,
      rows: pixelArt.suggestedRows,
      recommended: true,
    });
  }

  // 3. Complexity-based recommendations
  const recLong = edgeRatio < 0.14 ? 32 : edgeRatio < 0.28 ? 48 : 64;
  const compactSize = fitLong(Math.max(20, Math.round(recLong * 0.65)));
  const recSize = fitLong(recLong);
  const highSize = fitLong(Math.min(96, Math.round(recLong * 1.4)));

  add({ id: "compact", label: "Compact", note: "Faster weave, bold shapes", ...compactSize });
  add({
    id: "recommended",
    label: "Recommended",
    note: edgeRatio < 0.14 ? "Clean silhouette" : edgeRatio < 0.28 ? "Balanced detail" : "Preserves fine detail",
    ...recSize,
    recommended: !out.some((x) => x.recommended),
  });
  add({ id: "detail", label: "High detail", note: "Crisp fine lines", ...highSize });

  return out;
}

export function imageToPattern(img: Pixels, base: Pattern, l: E41Layout, s: ImageSettings): Pattern {
  const allowed = (s.allowed.length ? s.allowed : base.palette.map((_, i) => i)).filter((i) => i < base.palette.length);
  if (!allowed.includes(s.background)) allowed.unshift(s.background);
  const { crop, kx, ky, ox, oy } = imagePlacement(img, base, l, s);
  const knockoutMode = s.knockoutMode ?? "global";
  const transparent = s.transparent ?? "white";
  // explicit fields: ImageData exposes width/height/data as getters, which object spread drops
  const input: LabelInput = { width: img.width, height: img.height, data: img.data, crop, adjust: s.adjust };

  // 1. label every pixel with a palette color; auto mode keeps the N most used
  let use = allowed;
  let map = labelPixels(input, base.palette, use, s.background, s.knockout, knockoutMode, transparent);
  if (s.colorMode === "auto") {
    const usage = new Map<number, number>();
    for (const v of map.labels) if (v !== EMPTY) usage.set(v, (usage.get(v) ?? 0) + 1);
    const ranked = [...usage.entries()].sort((a, b) => b[1] - a[1]).map(([i]) => i).filter((i) => i !== s.background);
    use = [s.background, ...ranked.slice(0, Math.max(0, s.colorCount - 1))];
    map = labelPixels(input, base.palette, use, s.background, s.knockout, knockoutMode, transparent);
  }
  // 2. drop lines thinner than `thinLines` rings (they break into dashes at ring scale)
  //    with outlines set, the lines become base metal so the outlines regrow around every shape, not just the silhouette
  if (s.thinLines > 0) map = removeThin(map, 0.5 * s.thinLines * (l.sx / kx), s.background, s.outlines);

  const palLab = base.palette.map((c) => rgbToLab(hexToRgb(c.hex)));
  const useLab = use.map((i) => palLab[i]);
  const bgRgb = hexToRgb(base.palette[s.background].hex);

  const rings = base.rings.slice();
  const idx = (r: number, col: number) => r * base.cols + col;
  const isGrid = s.mapping === "grid";

  // Helper to read map label and RGB by crop pixel coords (px, py)
  const labelAtPx = (px: number, py: number): number => {
    const x = Math.floor(px), y = Math.floor(py);
    if (x < 0 || y < 0 || x >= map.w || y >= map.h) return -2; // out of bounds
    return map.labels[y * map.w + x];
  };
  const rgbAtPx = (px: number, py: number): { rgb: RGB; empty: boolean } => {
    const x = Math.floor(px), y = Math.floor(py);
    if (x < 0 || y < 0 || x >= map.w || y >= map.h) return { rgb: bgRgb, empty: false };
    const label = map.labels[y * map.w + x];
    if (label === EMPTY) return { rgb: bgRgb, empty: true };
    if (label === s.background && s.knockout) return { rgb: bgRgb, empty: false };
    const sx = Math.min(img.width - 1, Math.floor(crop.x0 + x));
    const sy = Math.min(img.height - 1, Math.floor(crop.y0 + y));
    if (transparent === "background" && readAlpha(input, sx, sy) < 128) return { rgb: bgRgb, empty: false };
    return { rgb: readRgb(input, sx, sy), empty: false };
  };

  // Sample coordinates in crop pixel space for ring (r, col)
  let cellSamples: (r: number, col: number) => [number, number][];
  if (isGrid) {
    // Direct 1:1 grid mapping: ring (r, col) maps strictly to cell [col/cols .. (col+1)/cols] × [r/rows .. (r+1)/rows]
    const cellW = map.w / base.cols, cellH = map.h / base.rows;
    const nx = cellW < 1.5 ? 1 : Math.min(5, Math.max(1, Math.floor(cellW)));
    const ny = cellH < 1.5 ? 1 : Math.min(5, Math.max(1, Math.floor(cellH)));
    cellSamples = (r: number, col: number) => {
      const xStart = (col / base.cols) * map.w;
      const yStart = (r / base.rows) * map.h;
      if (nx === 1 && ny === 1) {
        return [[xStart + cellW * 0.5, yStart + cellH * 0.5]];
      }
      // Sample strictly inside the cell (inset 15% from cell edges so upscaled pixel art never bleeds across grid lines)
      const out: [number, number][] = [];
      for (let i = 0; i < nx; i++) {
        const fx = 0.15 + ((i + 0.5) / nx) * 0.7;
        for (let j = 0; j < ny; j++) {
          const fy = 0.15 + ((j + 0.5) / ny) * 0.7;
          out.push([xStart + fx * cellW, yStart + fy * cellH]);
        }
      }
      return out;
    };
  } else {
    // Physical E4-1 weave mapping: sample each ring's cell at its real physical position (sx/sy + odd-row half shift)
    const n = Math.min(8, Math.max(2, Math.ceil(l.sx / kx)));
    cellSamples = (r: number, col: number) => {
      const cx = col * l.sx + (r % 2) * (l.sx / 2) + l.sx / 2, cy = r * l.sy + l.sy / 2;
      const out: [number, number][] = [];
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          const sheetX = cx + ((i + 0.5) / n - 0.5) * l.sx;
          const sheetY = cy + ((j + 0.5) / n - 0.5) * l.sy;
          out.push([(sheetX - ox) / kx, (sheetY - oy) / ky]);
        }
      }
      return out;
    };
  }

  // 3. sample each ring's cell
  if (s.sampling === "mode") {
    const detailWeight = isGrid ? 1 : s.detail;
    for (let r = 0; r < base.rows; r++) for (let col = 0; col < rowLength(base, r); col++) {
      const score = new Map<number, number>();
      for (const [px, py] of cellSamples(r, col)) {
        const v = labelAtPx(px, py);
        const label = v === -2 ? s.background : v;
        const w = label === s.background || label === EMPTY ? 1 : detailWeight;
        score.set(label, (score.get(label) ?? 0) + w);
      }
      rings[idx(r, col)] = [...score.entries()].sort((a, b) => b[1] - a[1])[0][0];
    }
  } else {
    const avg = new Map<number, Lab>();
    const isEmpty = new Set<number>();
    for (let r = 0; r < base.rows; r++) for (let col = 0; col < rowLength(base, r); col++) {
      const pts = cellSamples(r, col);
      let emptyCount = 0;
      const sum: RGB = [0, 0, 0];
      let opaqueCount = 0;
      for (const [px, py] of pts) {
        const res = rgbAtPx(px, py);
        if (res.empty) { emptyCount++; continue; }
        opaqueCount++;
        sum[0] += res.rgb[0]; sum[1] += res.rgb[1]; sum[2] += res.rgb[2];
      }
      if (emptyCount > pts.length / 2) {
        isEmpty.add(idx(r, col));
      } else {
        const denom = Math.max(1, opaqueCount);
        avg.set(idx(r, col), rgbToLab([sum[0] / denom, sum[1] / denom, sum[2] / denom]));
      }
    }
    for (let r = 0; r < base.rows; r++) for (let col = 0; col < rowLength(base, r); col++) {
      const i = idx(r, col);
      if (isEmpty.has(i)) { rings[i] = EMPTY; continue; }
      const v = avg.get(i)!;
      let k = nearest(v, useLab);
      if (s.dither === "checker" && useLab.length > 1) {
        const second = nearest(v, useLab.map((x, j) => (j === k ? ([1e9, 1e9, 1e9] as Lab) : x)));
        const da = Math.sqrt(labDist2(v, useLab[k])), db = Math.sqrt(labDist2(v, useLab[second]));
        if (da / (da + db) > 0.4 && (r + col) % 2 === 1) k = second;
      }
      if (s.dither === "diffusion") {
        const err = [0, 1, 2].map((j) => v[j] - useLab[k][j]);
        const off = r % 2 === 0 ? -1 : 0;
        for (const [rr, cc, w] of [[r, col + 1, 7 / 16], [r + 1, col + off, 4.5 / 16], [r + 1, col + off + 1, 4.5 / 16]]) {
          const t = rr < base.rows && cc >= 0 && cc < rowLength(base, rr) ? avg.get(idx(rr, cc)) : undefined;
          if (t) avg.set(idx(rr, cc), [t[0] + err[0] * w, t[1] + err[1] * w, t[2] + err[2] * w]);
        }
      }
      rings[i] = use[k];
    }
  }

  // 4. cleanup and outlines on the ring grid
  let out: Pattern = { ...base, rings };
  if (s.removeLone) out = cleanupLone(out);
  if (s.minRegion > 1) out = cleanupSmallRegions(out, s.minRegion);
  if (s.outlines.length) out = growOutlines(out, s.outlineInto >= 0 ? [s.background, s.outlineInto] : [s.background], s.outlines);
  // Preserve manually cut-out gaps in base pattern only when not explicitly creating gaps from transparent image pixels
  return {
    ...out,
    rings: out.rings.map((v, i) => (base.rings[i] === EMPTY && transparent !== "empty" ? EMPTY : v)),
  };
}
