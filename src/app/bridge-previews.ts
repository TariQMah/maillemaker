// Images for Claude: the image as placed on the sheet next to the flat ring pattern, at the same scale.
import type { E41Layout } from "../core/e41-solver.ts";
import { imagePlacement, type ImageSettings, type Pixels } from "../core/image-to-pattern.ts";
import { EMPTY, rowLength, type Pattern } from "../core/pattern.ts";

/** Canvas the size of the sheet at `pxPerMm`, with the source image drawn where it is placed. */
function drawPlacedImage(img: HTMLImageElement, px: Pixels, p: Pattern, l: E41Layout, s: ImageSettings, pxPerMm: number): HTMLCanvasElement {
  const pl = imagePlacement(px, p, l, s);
  const c = document.createElement("canvas");
  c.width = Math.ceil(pl.W * pxPerMm);
  c.height = Math.ceil(pl.H * pxPerMm);
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, c.width, c.height);
  const k = img.width / px.width; // source pixels per working pixel
  g.drawImage(img, pl.crop.x0 * k, pl.crop.y0 * k, pl.crop.w * k, pl.crop.h * k, pl.ox * pxPerMm, pl.oy * pxPerMm, pl.crop.w * pl.kx * pxPerMm, pl.crop.h * pl.ky * pxPerMm);
  return c;
}

/** Flat pattern: one filled circle per ring at its real position, same scale as drawPlacedImage. */
function drawFlat(p: Pattern, l: E41Layout, pxPerMm: number, width: number, height: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  const g = c.getContext("2d")!;
  g.fillStyle = "#26272c";
  g.fillRect(0, 0, width, height);
  const r = (Math.min(l.sx, l.sy) / 2) * pxPerMm * 0.95;
  for (let row = 0; row < p.rows; row++) {
    for (let col = 0; col < rowLength(p, row); col++) {
      const v = p.rings[row * p.cols + col];
      if (v === EMPTY) continue;
      g.beginPath();
      g.arc((col * l.sx + (row % 2) * (l.sx / 2) + l.sx / 2) * pxPerMm, (row * l.sy + l.sy / 2) * pxPerMm, r, 0, Math.PI * 2);
      g.fillStyle = p.palette[v]?.hex ?? "#f0f";
      g.fill();
    }
  }
  return c;
}

/** Source (top) and pattern (bottom), stacked, about `targetWidth` px wide. */
export function compareImage(img: HTMLImageElement | null, px: Pixels | null, p: Pattern, l: E41Layout, s: ImageSettings, targetWidth = 1000): string {
  // same frame as imagePlacement: ring cells, origin at the top-left cell corner
  const shift = p.rowMode === "equal" && p.rows > 1 ? l.sx / 2 : 0;
  const W = (p.cols - 1) * l.sx + shift + l.sx, H = p.rows * l.sy;
  const pxPerMm = targetWidth / W;
  const flat = drawFlat(p, l, pxPerMm, Math.ceil(W * pxPerMm), Math.ceil(H * pxPerMm));
  if (!img || !px) return flat.toDataURL("image/png");
  const top = drawPlacedImage(img, px, p, l, s, pxPerMm);
  const gap = 12;
  const out = document.createElement("canvas");
  out.width = flat.width;
  out.height = top.height + gap + flat.height;
  const g = out.getContext("2d")!;
  g.fillStyle = "#000";
  g.fillRect(0, 0, out.width, out.height);
  g.drawImage(top, 0, 0);
  g.drawImage(flat, 0, top.height + gap);
  return out.toDataURL("image/png");
}
