// Valid E4-1 layouts per ring size, solved in a worker and cached in memory + localStorage.
import type { E41Layout } from "../core/e41-solver.ts";
import type { RingSize } from "../core/ring-sizes.ts";

const memory = new Map<string, Promise<E41Layout[]>>();
const STORAGE_PREFIX = "maillemaker:e41:v1:";

export function getLayouts(size: RingSize): Promise<E41Layout[]> {
  const key = `${size.idMm}|${size.wireMm}`;
  const hit = memory.get(key);
  if (hit) return hit;
  let stored: string | null = null;
  try { stored = localStorage.getItem(STORAGE_PREFIX + key); } catch {}
  const job = stored
    ? Promise.resolve(JSON.parse(stored) as E41Layout[])
    : new Promise<E41Layout[]>((resolve, reject) => {
        const worker = new Worker(new URL("./solver-worker.ts", import.meta.url), { type: "module" });
        worker.onmessage = (e: MessageEvent<E41Layout[]>) => {
          worker.terminate();
          try { localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(e.data)); } catch {}
          resolve(e.data);
        };
        worker.onerror = (e) => {
          worker.terminate();
          reject(new Error(e.message));
        };
        worker.postMessage({ idMm: size.idMm, wdMm: size.wireMm });
      });
  memory.set(key, job);
  return job;
}
