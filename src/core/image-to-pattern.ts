// Image → E4-1 inlay. Samples the image at each ring's real position (sx/sy spacing), maps to palette colors,
// then optional dithering, cleanup and outline growth on the ring grid.
import { hexToRgb, labDist2, nearest, rgbToLab, type Adjust, type Lab, type RGB } from "./color.ts";
import { labelPixels, readRgb, removeThin, type LabelInput } from "./image-labels.ts";
import type { E41Layout } from "./e41-solver.ts";
import { EMPTY, rowLength, type Pattern } from "./pattern.ts";
import { cleanupLone, cleanupSmallRegions, growOutlines } from "./pattern-cleanup.ts";

export interface Pixels {
  width: number;
  height: number;
  data: Uint8ClampedArray | number[]; // RGBA
}

export interface ImageSettings {
  fit: "contain" | "cover" | "stretch";
  crop: { left: number; top: number; right: number; bottom: number }; // fraction trimmed from each side
  place: Placement | null; // pinned image position on the sheet; null = place by `fit` (relative to the sheet)
  adjust: Adjust;
  colorMode: "auto" | "palette"; // auto: use the best `colorCount` palette colors; palette: every allowed color
  colorCount: number;
  allowed: number[]; // usable palette indices (empty = all)
  background: number; // palette index for empty areas and base metal
  knockout: boolean; // pixels matching the image's corner color become background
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
  fit: "contain",
  crop: { left: 0, top: 0, right: 0, bottom: 0 },
  place: null,
  adjust: { brightness: 0, contrast: 0, saturation: 0 },
  colorMode: "palette",
  colorCount: 5,
  allowed: [],
  background: 0,
  knockout: true,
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

function cropBox(img: Pixels, s: ImageSettings): CropBox {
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

export function imageToPattern(img: Pixels, base: Pattern, l: E41Layout, s: ImageSettings): Pattern {
  const allowed = (s.allowed.length ? s.allowed : base.palette.map((_, i) => i)).filter((i) => i < base.palette.length);
  if (!allowed.includes(s.background)) allowed.unshift(s.background);
  const { crop, kx, ky, ox, oy } = imagePlacement(img, base, l, s);
  // explicit fields: ImageData exposes width/height/data as getters, which object spread drops
  const input: LabelInput = { width: img.width, height: img.height, data: img.data, crop, adjust: s.adjust };

  // 1. label every pixel with a palette color; auto mode keeps the N most used
  let use = allowed;
  let map = labelPixels(input, base.palette, use, s.background, s.knockout);
  if (s.colorMode === "auto") {
    const usage = new Map<number, number>();
    for (const v of map.labels) usage.set(v, (usage.get(v) ?? 0) + 1);
    const ranked = [...usage.entries()].sort((a, b) => b[1] - a[1]).map(([i]) => i).filter((i) => i !== s.background);
    use = [s.background, ...ranked.slice(0, Math.max(0, s.colorCount - 1))];
    map = labelPixels(input, base.palette, use, s.background, s.knockout);
  }
  // 2. drop lines thinner than `thinLines` rings (they break into dashes at ring scale)
  //    with outlines set, the lines become base metal so the outlines regrow around every shape, not just the silhouette
  if (s.thinLines > 0) map = removeThin(map, 0.5 * s.thinLines * (l.sx / kx), s.background, s.outlines);

  const palLab = base.palette.map((c) => rgbToLab(hexToRgb(c.hex)));
  const useLab = use.map((i) => palLab[i]);
  const bgRgb = hexToRgb(base.palette[s.background].hex);
  const labelAt = (sheetX: number, sheetY: number): number => {
    const x = Math.floor((sheetX - ox) / kx), y = Math.floor((sheetY - oy) / ky);
    return x < 0 || y < 0 || x >= map.w || y >= map.h ? -1 : map.labels[y * map.w + x];
  };
  const rgbAt = (sheetX: number, sheetY: number): RGB => {
    const x = Math.floor((sheetX - ox) / kx), y = Math.floor((sheetY - oy) / ky);
    const label = x < 0 || y < 0 || x >= map.w || y >= map.h ? -1 : map.labels[y * map.w + x];
    if (label === -1 || label === s.background) return bgRgb;
    return readRgb(input, Math.min(img.width - 1, Math.floor(crop.x0 + x)), Math.min(img.height - 1, Math.floor(crop.y0 + y)));
  };

  // 3. sample each ring's cell at its real position
  const n = Math.min(8, Math.max(2, Math.ceil(l.sx / kx)));
  const points = (r: number, col: number): [number, number][] => {
    const cx = col * l.sx + (r % 2) * (l.sx / 2) + l.sx / 2, cy = r * l.sy + l.sy / 2;
    const out: [number, number][] = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) out.push([cx + ((i + 0.5) / n - 0.5) * l.sx, cy + ((j + 0.5) / n - 0.5) * l.sy]);
    return out;
  };
  const rings = base.rings.slice();
  const idx = (r: number, col: number) => r * base.cols + col;

  if (s.sampling === "mode") {
    for (let r = 0; r < base.rows; r++) for (let col = 0; col < rowLength(base, r); col++) {
      const score = new Map<number, number>();
      for (const [x, y] of points(r, col)) {
        const v = labelAt(x, y), label = v === -1 ? s.background : v;
        score.set(label, (score.get(label) ?? 0) + (label === s.background ? 1 : s.detail));
      }
      rings[idx(r, col)] = [...score.entries()].sort((a, b) => b[1] - a[1])[0][0];
    }
  } else {
    const avg = new Map<number, Lab>();
    for (let r = 0; r < base.rows; r++) for (let col = 0; col < rowLength(base, r); col++) {
      const pts = points(r, col);
      const sum = pts.reduce((a, [x, y]) => { const p = rgbAt(x, y); return [a[0] + p[0], a[1] + p[1], a[2] + p[2]]; }, [0, 0, 0]);
      avg.set(idx(r, col), rgbToLab(sum.map((v) => v / pts.length) as RGB));
    }
    for (let r = 0; r < base.rows; r++) for (let col = 0; col < rowLength(base, r); col++) {
      const i = idx(r, col), v = avg.get(i)!;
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
  return { ...out, rings: out.rings.map((v, i) => (base.rings[i] === EMPTY ? EMPTY : v)) };
}
