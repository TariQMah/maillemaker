import { validE41Layouts } from "../core/e41-solver.ts";

self.onmessage = (e: MessageEvent<{ idMm: number; wdMm: number }>) => {
  const { idMm, wdMm } = e.data;
  self.postMessage(validE41Layouts(idMm, wdMm));
};
