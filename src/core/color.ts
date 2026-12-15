// Color helpers: hex/RGB, perceptual OKLab distance, and brightness/contrast/saturation adjustment.

export type RGB = [number, number, number]; // 0..255
export type Lab = [number, number, number];

export function hexToRgb(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex([r, g, b]: RGB): string {
  return "#" + [r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("");
}

function toLinear(v: number): number {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** sRGB → OKLab (perceptual; Euclidean distance ≈ visual difference). */
export function rgbToLab([r, g, b]: RGB): Lab {
  const lr = toLinear(r), lg = toLinear(g), lb = toLinear(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export function labDist2(a: Lab, b: Lab): number {
  return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
}

export interface Adjust {
  brightness: number; // -100..100
  contrast: number; // -100..100
  saturation: number; // -100..100
}

/** Apply brightness, contrast and saturation to one RGB color. */
export function adjustRgb([r, g, b]: RGB, a: Adjust): RGB {
  const br = a.brightness * 2.55;
  const k = (259 * (a.contrast * 2.55 + 255)) / (255 * (259 - a.contrast * 2.55));
  let out: RGB = [r, g, b].map((v) => k * (v + br - 128) + 128) as RGB;
  const gray = 0.299 * out[0] + 0.587 * out[1] + 0.114 * out[2];
  const s = 1 + a.saturation / 100;
  out = out.map((v) => Math.min(255, Math.max(0, gray + (v - gray) * s))) as RGB;
  return out;
}

/** Index into `candidates` of the nearest color. */
export function nearest(lab: Lab, candidates: Lab[]): number {
  let best = 0, bestD = Infinity;
  for (let i = 0; i < candidates.length; i++) {
    const d = labDist2(lab, candidates[i]);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}
