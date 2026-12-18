// Chainmaille ring metals, physical densities (g/cm³), and material properties.
// Densities follow standard metallurgical handbooks (ASM / MatWeb):
// - Aluminum: 5356 ≈ 2.64, 5052 ≈ 2.68, 6061 ≈ 2.70 g/cm³ (nominal alloy average 2.70 used for general estimates)
// - Stainless Steel: 304 = 7.93 g/cm³, 316L = 7.99 g/cm³
// - C110 Copper: 8.96 g/cm³
// - Brass: C260 yellow/cartridge brass (70/30) = 8.53 g/cm³; C230 red brass / NuGold (85/15) = 8.75 g/cm³
// - Phosphor / Silicon Bronze: 8.80 g/cm³
// - .925 Sterling Silver: 10.36 g/cm³ (92.5% Ag 10.49 + 7.5% Cu 8.96)
// - .935 Argentium Silver: 10.36 g/cm³
// - Titanium: Grade 2 CP = 4.51 g/cm³ (Grade 5 Ti-6Al-4V = 4.43 g/cm³)
// - Pure Niobium: 8.57 g/cm³
// - 14/20 Gold Filled: 8.68 g/cm³ (5% by weight 14k gold 13.07 + 95% C260 brass core 8.53)

export type MetalId =
  | "anodized-aluminum"
  | "bright-aluminum"
  | "stainless-steel"
  | "copper"
  | "brass"
  | "bronze"
  | "sterling-silver"
  | "argentium-silver"
  | "titanium"
  | "niobium"
  | "gold-filled";

export interface MetalSpec {
  id: MetalId;
  label: string;
  shortLabel: string;
  densityGcm3: number;
  supportsColors: boolean;
  defaultHex: string;
  colorNote: string;
}

export const METALS: MetalSpec[] = [
  {
    id: "anodized-aluminum",
    label: "Anodized Aluminum",
    shortLabel: "AA",
    densityGcm3: 2.70,
    supportsColors: true,
    defaultHex: "#b8181e",
    colorNote: "Lightweight, wide range of dyed shiny & matte colors.",
  },
  {
    id: "bright-aluminum",
    label: "Bright Aluminum",
    shortLabel: "BA",
    densityGcm3: 2.70,
    supportsColors: false,
    defaultHex: "#c9ccd1",
    colorNote: "Bare natural silver aluminum (no dye colors).",
  },
  {
    id: "stainless-steel",
    label: "Stainless Steel",
    shortLabel: "SS",
    densityGcm3: 7.93,
    supportsColors: false,
    defaultHex: "#adb3bc",
    colorNote: "Strong & tarnish-proof (~2.9× heavier than aluminum); bare steel or blackened.",
  },
  {
    id: "copper",
    label: "Copper",
    shortLabel: "Cu",
    densityGcm3: 8.96,
    supportsColors: true,
    defaultHex: "#b86b3a",
    colorNote: "Bare warm copper, antiqued/oxidized, or enameled wire colors.",
  },
  {
    id: "brass",
    label: "Jeweler's Brass",
    shortLabel: "Br",
    densityGcm3: 8.53,
    supportsColors: false,
    defaultHex: "#c7a13b",
    colorNote: "Warm bare gold-toned brass.",
  },
  {
    id: "bronze",
    label: "Bronze",
    shortLabel: "Bz",
    densityGcm3: 8.80,
    supportsColors: false,
    defaultHex: "#9c7442",
    colorNote: "Rich earthy bare bronze.",
  },
  {
    id: "sterling-silver",
    label: "Sterling Silver (.925)",
    shortLabel: "Ag",
    densityGcm3: 10.36,
    supportsColors: false,
    defaultHex: "#dcdfe4",
    colorNote: "Precious metal (~3.8× heavier than aluminum); bare silver or oxidized black.",
  },
  {
    id: "argentium-silver",
    label: "Argentium Silver (.935)",
    shortLabel: "Arg",
    densityGcm3: 10.36,
    supportsColors: false,
    defaultHex: "#e2e5ea",
    colorNote: "Tarnish-resistant sterling silver.",
  },
  {
    id: "titanium",
    label: "Titanium",
    shortLabel: "Ti",
    densityGcm3: 4.51,
    supportsColors: true,
    defaultHex: "#8e949d",
    colorNote: "Strong & mid-weight; voltage-anodized colors (no true red or black).",
  },
  {
    id: "niobium",
    label: "Niobium",
    shortLabel: "Nb",
    densityGcm3: 8.57,
    supportsColors: true,
    defaultHex: "#7c828d",
    colorNote: "Hypoallergenic; heat-oxidized black & voltage-anodized colors (no true red).",
  },
  {
    id: "gold-filled",
    label: "Gold Filled (14/20)",
    shortLabel: "GF",
    densityGcm3: 8.68,
    supportsColors: false,
    defaultHex: "#d9b44a",
    colorNote: "14k yellow, rose, or white gold bonded over brass.",
  },
];

const BY_ID = new Map<MetalId, MetalSpec>(METALS.map((m) => [m.id, m]));

export function getMetal(id?: string): MetalSpec {
  return (id && BY_ID.get(id as MetalId)) || METALS[0];
}

export function metalDensity(id?: string): number {
  return getMetal(id).densityGcm3;
}

export function isPreciousMetal(id?: string): boolean {
  return id === "sterling-silver" || id === "argentium-silver" || id === "gold-filled";
}
