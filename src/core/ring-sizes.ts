import data from "../../data/ring-sizes.json" with { type: "json" };

export interface RingSize {
  gauge: string;
  wireMm: number;
  idInch: string;
  idMm: number;
}

export const RING_SIZES: RingSize[] = data.sizes;

export function ringSizeId(s: RingSize): string {
  return `${s.gauge} ${s.idInch}"`;
}

export function aspectRatio(s: RingSize): number {
  return s.idMm / s.wireMm;
}

export function e41FitLabel(s: RingSize): "very tight" | "tight" | "ideal" | "loose" | "very loose" {
  const ar = aspectRatio(s);
  if (ar < 3.35) return "very tight";
  if (ar < 3.55) return "tight";
  if (ar <= 5.05) return "ideal";
  if (ar <= 5.85) return "loose";
  return "very loose";
}

export function findRingSize(id: string): RingSize {
  const s = RING_SIZES.find((r) => ringSizeId(r) === id);
  if (!s) throw new Error(`unknown ring size "${id}"`);
  return s;
}

/** Aluminum ring mass in grams: volume = π²/4 × WD² × (ID + WD). */
export function ringMassGrams(s: RingSize, densityGcm3 = 2.7): number {
  const volMm3 = (Math.PI ** 2 / 4) * s.wireMm ** 2 * (s.idMm + s.wireMm);
  return (volMm3 / 1000) * densityGcm3;
}
