// Per-pixel palette labels for the cropped image, background knock-out, and thin-line removal.
import { adjustRgb, hexToRgb, labDist2, nearest, rgbToLab, type Adjust, type Lab, type RGB } from "./color.ts";
import { EMPTY } from "./pattern.ts";

export type KnockoutMode = "global" | "edge";
export type TransparentMode = "white" | "background" | "empty";

export interface LabelMap {
  labels: Int16Array; // palette index (or EMPTY = -1) per crop pixel
  w: number;
  h: number;
}

export interface LabelInput {
  width: number;
  height: number;
  data: Uint8ClampedArray | number[];
  crop: { x0: number; y0: number; w: number; h: number };
  adjust: Adjust;
}

export function readAlpha(img: LabelInput, ix: number, iy: number): number {
  return img.data[(iy * img.width + ix) * 4 + 3] ?? 255;
}

export function readRgb(img: LabelInput, ix: number, iy: number): RGB {
  const i = (iy * img.width + ix) * 4, a = (img.data[i + 3] ?? 255) / 255;
  // flatten transparency onto white
  const rgb: RGB = [img.data[i] * a + 255 * (1 - a), img.data[i + 1] * a + 255 * (1 - a), img.data[i + 2] * a + 255 * (1 - a)];
  return adjustRgb(rgb, img.adjust);
}

/** Most common (coarsely quantized) color along the crop's edge: the image's own background. */
export function edgeColor(img: LabelInput): RGB {
  const { x0, y0, w, h } = img.crop;
  const counts = new Map<number, { n: number; sum: RGB }>();
  const add = (x: number, y: number) => {
    const p = readRgb(img, Math.min(img.width - 1, Math.floor(x)), Math.min(img.height - 1, Math.floor(y)));
    const key = ((p[0] >> 5) << 6) | ((p[1] >> 5) << 3) | (p[2] >> 5);
    const e = counts.get(key) ?? { n: 0, sum: [0, 0, 0] as RGB };
    e.n++;
    e.sum = [e.sum[0] + p[0], e.sum[1] + p[1], e.sum[2] + p[2]];
    counts.set(key, e);
  };
  for (let x = x0; x < x0 + w; x++) { add(x, y0); add(x, y0 + h - 1); }
  for (let y = y0; y < y0 + h; y++) { add(x0, y); add(x0 + w - 1, y); }
  const top = [...counts.values()].sort((a, b) => b.n - a.n)[0];
  return top.sum.map((v) => v / top.n) as RGB;
}

/** Bounding box (fractions trimmed from each side) of pixels that differ from the image's edge color or are opaque. */
export function contentCrop(img: LabelInput): { left: number; top: number; right: number; bottom: number } {
  const bg = rgbToLab(edgeColor(img));
  const step = Math.max(img.width, img.height) <= 256 ? 1 : 2;
  let hasTransparentEdge = false;
  for (let x = 0; x < img.width; x += step) {
    if (readAlpha(img, x, 0) < 128 || readAlpha(img, x, img.height - 1) < 128) { hasTransparentEdge = true; break; }
  }
  let x0 = img.width, y0 = img.height, x1 = -1, y1 = -1;
  for (let y = 0; y < img.height; y += step) {
    for (let x = 0; x < img.width; x += step) {
      if (hasTransparentEdge) {
        if (readAlpha(img, x, y) < 128) continue;
      } else if (labDist2(rgbToLab(readRgb(img, x, y)), bg) < 0.08 ** 2) {
        continue;
      }
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
  }
  if (x1 < 0) return { left: 0, top: 0, right: 0, bottom: 0 };
  const pad = Math.max(img.width, img.height) <= 64 ? 0 : 2;
  return {
    left: Math.max(0, x0 - pad) / img.width,
    top: Math.max(0, y0 - pad) / img.height,
    right: Math.max(0, img.width - 1 - x1 - pad) / img.width,
    bottom: Math.max(0, img.height - 1 - y1 - pad) / img.height,
  };
}

/** Label every crop pixel with the nearest of `use` palette colors; knocked-out pixels get `background`. */
export function labelPixels(
  img: LabelInput,
  palette: { hex: string }[],
  use: number[],
  background: number,
  knockout: boolean,
  knockoutMode: KnockoutMode = "global",
  transparent: TransparentMode = "white",
): LabelMap {
  const { x0, y0, w, h } = img.crop;
  const W = Math.max(1, Math.floor(w)), H = Math.max(1, Math.floor(h));
  const useLab = use.map((i) => rgbToLab(hexToRgb(palette[i].hex)));
  const bgLab = knockout ? rgbToLab(edgeColor(img)) : null;
  const cache = new Map<number, number>();
  const labels = new Int16Array(W * H);
  const bgMatch = knockout && knockoutMode === "edge" ? new Uint8Array(W * H) : null;

  for (let y = 0; y < H; y++) {
    const sy = Math.min(img.height - 1, Math.floor(y0 + y));
    for (let x = 0; x < W; x++) {
      const sx = Math.min(img.width - 1, Math.floor(x0 + x));
      const idx = y * W + x;
      const alpha = readAlpha(img, sx, sy);
      if (alpha < 128 && transparent !== "white") {
        labels[idx] = transparent === "empty" ? EMPTY : background;
        if (bgMatch) bgMatch[idx] = 1;
        continue;
      }
      const p = readRgb(img, sx, sy);
      const key = ((p[0] >> 2) << 12) | ((p[1] >> 2) << 6) | (p[2] >> 2);
      if (bgMatch) {
        const lab = rgbToLab(p);
        if (bgLab && labDist2(lab, bgLab) < 0.08 ** 2) bgMatch[idx] = 1;
        let label = cache.get(key);
        if (label === undefined) {
          label = use[nearest(lab, useLab)];
          cache.set(key, label);
        }
        labels[idx] = label;
      } else {
        let label = cache.get(key);
        if (label === undefined) {
          const lab: Lab = rgbToLab(p);
          label = bgLab && labDist2(lab, bgLab) < 0.08 ** 2 ? background : use[nearest(lab, useLab)];
          cache.set(key, label);
        }
        labels[idx] = label;
      }
    }
  }

  // Edge flood-fill knockout: only knock out background pixels connected to the image border,
  // preserving matching colors (like white eyes/highlights) enclosed inside the artwork.
  if (bgMatch) {
    const visited = new Uint8Array(W * H);
    const queue = new Int32Array(W * H);
    let head = 0, tail = 0;
    const seed = (x: number, y: number) => {
      const i = y * W + x;
      if (!visited[i] && bgMatch[i]) {
        visited[i] = 1;
        queue[tail++] = i;
      }
    };
    for (let x = 0; x < W; x++) { seed(x, 0); seed(x, H - 1); }
    for (let y = 0; y < H; y++) { seed(0, y); seed(W - 1, y); }
    while (head < tail) {
      const i = queue[head++];
      if (labels[i] !== EMPTY) labels[i] = background;
      const x = i % W, y = (i - x) / W;
      if (x > 0 && !visited[i - 1] && bgMatch[i - 1]) { visited[i - 1] = 1; queue[tail++] = i - 1; }
      if (x < W - 1 && !visited[i + 1] && bgMatch[i + 1]) { visited[i + 1] = 1; queue[tail++] = i + 1; }
      if (y > 0 && !visited[i - W] && bgMatch[i - W]) { visited[i - W] = 1; queue[tail++] = i - W; }
      if (y < H - 1 && !visited[i + W] && bgMatch[i + W]) { visited[i + W] = 1; queue[tail++] = i + W; }
    }
  }

  return { labels, w: W, h: H };
}

/** Chamfer (3-4) distance, in pixels, from every pixel to the nearest pixel where `inside` is false. `edgeInside`: treat beyond the image as inside. */
function distanceTo(inside: Uint8Array, w: number, h: number, edgeInside = false): Float32Array {
  const INF = 1e9, d = new Float32Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = inside[i] ? INF : 0;
  const edge = edgeInside ? INF : 0;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? edge : d[y * w + x]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (d[i]) d[i] = Math.min(d[i], at(x - 1, y) + 3, at(x, y - 1) + 3, at(x - 1, y - 1) + 4, at(x + 1, y - 1) + 4);
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x;
    if (d[i]) d[i] = Math.min(d[i], at(x + 1, y) + 3, at(x, y + 1) + 3, at(x + 1, y + 1) + 4, at(x - 1, y + 1) + 4);
  }
  for (let i = 0; i < d.length; i++) d[i] /= 3;
  return d;
}

/**
 * Morphological opening per color: shapes narrower than 2 × radius (px) are removed, and their pixels take the
 * nearest surviving color (so a thin line inside a black border becomes black, not background).
 * With `regrown` (the outline colors that will be drawn back), the logo's line work is cleared for them instead:
 * pixels of those colors, and removed pixels joined to them, become background, so fills keep their true shape
 * (square corners, open notches); removed specks away from the lines still heal. Shapes that only a sub-ring line
 * kept apart (touching letters) get a background gap 2 × radius wide, so the outlines can be regrown between them.
 */
export function removeThin(map: LabelMap, radius: number, background: number, regrown: number[] = []): LabelMap {
  const separate = regrown.length > 0;
  const { w, h } = map;
  const labels = map.labels.slice();
  const colors = new Set(map.labels);
  colors.delete(background);
  const THIN = -2;
  for (const c of colors) {
    const mask = new Uint8Array(w * h);
    for (let i = 0; i < mask.length; i++) mask[i] = map.labels[i] === c ? 1 : 0;
    const depth = distanceTo(mask, w, h);
    const notCore = new Uint8Array(w * h);
    for (let i = 0; i < mask.length; i++) notCore[i] = depth[i] >= radius ? 0 : 1;
    const toCore = distanceTo(notCore, w, h, true);
    // separate mode keeps the square corners of thick fills (lines have no core at all, so they still go)
    const reach = separate ? 2 * radius : radius;
    for (let i = 0; i < mask.length; i++) if (mask[i] && toCore[i] > reach) labels[i] = THIN;
  }
  for (let i = 0; i < labels.length; i++) if (regrown.includes(map.labels[i])) labels[i] = THIN;
  // flood removed pixels from their surviving neighbors (breadth-first, so each takes the nearest color)
  const near = (i: number) => {
    const x = i % w, y = (i - x) / w;
    return [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1].filter((j) => j >= 0);
  };
  // connected shapes among the surviving non-background pixels (0 = background or removed)
  const shape = new Int32Array(w * h);
  if (separate) {
    let id = 0;
    for (let s = 0; s < labels.length; s++) {
      if (shape[s] || labels[s] === THIN || labels[s] === background) continue;
      shape[s] = ++id;
      const stack = [s];
      while (stack.length) for (const j of near(stack.pop()!)) {
        if (!shape[j] && labels[j] !== THIN && labels[j] !== background) {
          shape[j] = id;
          stack.push(j);
        }
      }
    }
  }
  // line work: removed pixels within radius of an outline-colored pixel (a line sandwiched between outlines);
  // removed specks deeper in a fill (gradient noise) are not line work and heal
  const line = new Uint8Array(w * h);
  if (separate) {
    const notOutline = new Uint8Array(w * h);
    for (let i = 0; i < labels.length; i++) notOutline[i] = regrown.includes(map.labels[i]) ? 0 : 1;
    const toOutline = distanceTo(notOutline, w, h, true);
    for (let i = 0; i < labels.length; i++) line[i] = labels[i] === THIN && toOutline[i] <= radius ? 1 : 0;
  }
  let frontier: number[] = [];
  for (let i = 0; i < labels.length; i++) if (labels[i] !== THIN) frontier.push(i);
  while (frontier.length) {
    const next: number[] = [];
    for (const i of frontier) {
      for (const j of near(i)) {
        if (labels[j] === THIN) {
          labels[j] = labels[i];
          shape[j] = shape[i];
          next.push(j);
        }
      }
    }
    frontier = next;
  }
  for (let i = 0; i < labels.length; i++) if (labels[i] === THIN) labels[i] = background;
  if (separate) {
    // where two shapes' floods meet, cut a gap (sub-ring lines would otherwise vanish when sampled)
    const notSeam = new Uint8Array(w * h).fill(1);
    for (let i = 0; i < labels.length; i++) if (shape[i] && near(i).some((j) => shape[j] && shape[j] !== shape[i])) notSeam[i] = 0;
    const toSeam = distanceTo(notSeam, w, h, true);
    for (let i = 0; i < labels.length; i++) if (line[i] || toSeam[i] <= radius) labels[i] = background;
  }
  return { labels, w, h };
}
