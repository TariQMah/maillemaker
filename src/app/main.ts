import { initInlayPanel } from "./inlay-panel.ts";
import { findRingSize } from "../core/ring-sizes.ts";
import { connectBridge } from "./bridge.ts";
import { initAutosave, initFiles, restoreAutosave } from "./files.ts";
import { initImagePanel } from "./image-panel.ts";
import { Preview } from "./preview.ts";
import { initSheetPanel } from "./sheet-panel.ts";
import { initSidePanels } from "./side-panels.ts";
import { current, layout, onRefresh, refresh } from "./state.ts";
import { initViewportInput } from "./viewport-input.ts";

const preview = new Preview(document.getElementById("viewport")!);

// redraw the 3D view; re-fit only when the sheet's shape changes
let lastShape = "";
onRefresh(() => {
  const p = current(), l = layout()!;
  const shape = `${p.cols}x${p.rows}|${p.rowMode}|${p.ringSizes[0]}|${p.relax}`;
  preview.setPattern(p, l, findRingSize(p.ringSizes[0]), shape !== lastShape);
  lastShape = shape;
});

// Generate and the Claude bridge need the local server; the hosted (static) build has neither
if (import.meta.env.DEV) initInlayPanel();
else document.getElementById("inlay-details")!.hidden = true;
initSheetPanel();
initSidePanels();
initViewportInput(preview);
initFiles(preview);
initImagePanel(document.getElementById("image-section")!, preview);
if (!(await restoreAutosave())) await refresh();
initAutosave();
if (import.meta.env.DEV) connectBridge(preview);

export { preview };
