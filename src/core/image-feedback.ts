// Feedback for iterating on a design: how well the rings match the image, and which outline layers the image has.
import type { E41Layout } from "./e41-solver.ts";
import { labelPixels, removeThin, type LabelMap } from "./image-labels.ts";
import { imagePlacement, type ImageSettings, type Pixels } from "./image-to-pattern.ts";
import { rowLength, type Pattern } from "./pattern.ts";

/**
 * Outline colors around the fill shapes, inside → out: walk outward from the thick shapes and record which color
 * dominates each 1-px distance band until the background is reached; collapse runs into layers.
 */
export function detectOutlines(original: LabelMap, fills: LabelMap, background: number, maxPx: number): number[] {
  const { w, h } = original;
  // breadth-first distance (px) from fill pixels (non-background survivors of thin removal)
  const dist = new Int32Array(w * h).fill(-1);
  let frontier: number[] = [];
  for (let i = 0; i < w * h; i++) if (fills.labels[i] !== background && fills.labels[i] === original.labels[i]) { dist[i] = 0; frontier.push(i); }
  const bands: Map<number, number>[] = [];
  for (let d = 1; d <= maxPx && frontier.length; d++) {
    const next: number[] = [];
    const band = new Map<number, number>();
    for (const i of frontier) {
      const x = i % w, y = (i - x) / w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
        if (j < 0 || dist[j] !== -1) continue;
        dist[j] = d;
        const c = original.labels[j];
        band.set(c, (band.get(c) ?? 0) + 1);
        if (c !== background) next.push(j); // stop growing once we reach background
      }
    }
    bands.push(band);
    frontier = next;
  }
  // dominant non-background color per band, ignoring bands that are mostly background
  const seq: number[] = [];
  for (const band of bands) {
    const total = [...band.values()].reduce((a, b) => a + b, 0);
    const [top, n] = [...band.entries()].filter(([c]) => c !== background).sort((a, b) => b[1] - a[1])[0] ?? [-1, 0];
    if (top < 0 || n < total * 0.3) break;
    seq.push(top);
  }
  // collapse runs; drop 1-px runs (anti-aliasing between colors)
  const runs: { color: number; len: number }[] = [];
  for (const c of seq) {
    const last = runs[runs.length - 1];
    if (last && last.color === c) last.len++;
    else runs.push({ color: c, len: 1 });
  }
  const layers: number[] = [];
  for (const r of runs.filter((r) => r.len > 1)) if (layers[layers.length - 1] !== r.color) layers.push(r.color);
  return layers;
}

/** Share of colored image area the pattern reproduces (intersection over union of non-background, per color). */
export function scorePattern(p: Pattern, map: LabelMap, img: Pixels, l: E41Layout, s: ImageSettings, background: number): number {
  const pl = imagePlacement(img, p, l, s);
  let match = 0, union = 0;
  for (let y = 0; y < map.h; y += 2) {
    for (let x = 0; x < map.w; x += 2) {
      const want = map.labels[y * map.w + x];
      const sx = pl.ox + (x + 0.5) * pl.kx, sy = pl.oy + (y + 0.5) * pl.ky;
      const r = Math.floor(sy / l.sy);
      const c = Math.floor((sx - (r % 2) * (l.sx / 2)) / l.sx);
      const got = r >= 0 && r < p.rows && c >= 0 && c < rowLength(p, r) ? p.rings[r * p.cols + c] : background;
      if (want === background && got === background) continue;
      union++;
      if (want === got) match++;
    }
  }
  return union ? match / union : 0;
}

/** Palette labels for the image as currently cropped/adjusted, using the settings' allowed colors. */
export function imageLabels(img: Pixels, p: Pattern, l: E41Layout, s: ImageSettings): LabelMap {
  const pl = imagePlacement(img, p, l, s);
  const allowed = s.allowed.length ? s.allowed : p.palette.map((_, i) => i);
  return labelPixels({ width: img.width, height: img.height, data: img.data, crop: pl.crop, adjust: s.adjust }, p.palette, [s.background, ...allowed.filter((i) => i !== s.background)], s.background, s.knockout);
}

/** Outline layers (inside → out) detected in the image, for a given thin-line threshold in image px. */
export function outlinesInImage(map: LabelMap, background: number, thinRadiusPx: number): number[] {
  return detectOutlines(map, removeThin(map, thinRadiusPx, background), background, Math.ceil(thinRadiusPx * 12));
}
