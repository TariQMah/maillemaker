import kit from "../../data/kit-stock.json";
import type { PaletteColor, Pattern } from "./pattern.ts";

export const kitRings: Record<string, number> = kit.rings;

export function inventoryFor(size: string, color: PaletteColor) {
  if (color.stock !== undefined) return { count: color.stock, estimated: false };
  const bareSilver = ["silver", "bright aluminum"].includes(color.name.trim().toLowerCase());
  const isBareMetal = !color.metal || color.metal === "bright-aluminum";
  const isBareCatalog = !color.catalogColor || color.catalogColor === "Bright Aluminum";
  if (!color.material && bareSilver && isBareMetal && isBareCatalog && kitRings[size] !== undefined) {
    return { count: kitRings[size], estimated: true };
  }
  return undefined;
}

export function changeRingSize(p: Pattern, size: string): Pattern {
  if (p.ringSizes[0] === size) return p;
  const palette = p.palette.map(color => {
    const stockBySize = {...color.stockBySize};
    if (color.stock !== undefined) stockBySize[p.ringSizes[0]] = color.stock;
    else delete stockBySize[p.ringSizes[0]];
    return {...color, stockBySize, stock:stockBySize[size]};
  });
  return { ...p, ringSizes: [size], palette };
}
