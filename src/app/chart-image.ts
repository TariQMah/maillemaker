// Printable build chart: one circle per ring, odd rows offset half a ring, row/column numbers, color legend.
import { countRings } from "../core/counts.ts";
import { EMPTY, rowLength, type Pattern } from "../core/pattern.ts";

export function drawChart(p: Pattern, title: string): HTMLCanvasElement {
  const cell = 16, margin = 40, legendRow = 22;
  const used = [...countRings(p).entries()].sort((a, b) => b[1] - a[1]);
  const gridW = (p.cols + 0.5) * cell, gridH = p.rows * cell;
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(gridW + margin * 2);
  canvas.height = Math.ceil(gridH + margin * 2 + 30 + used.length * legendRow);
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = "#222";
  g.font = "bold 14px sans-serif";
  g.fillText(title, margin, 22);

  g.font = "9px sans-serif";
  g.textAlign = "center";
  for (let c = 0; c < p.cols; c += 5) g.fillText(String(c + 1), margin + c * cell + cell / 2, margin - 6);
  g.textAlign = "right";
  for (let r = 0; r < p.rows; r++) {
    g.fillText(String(r + 1), margin - 6, margin + r * cell + cell / 2 + 3);
    if (r % 5 === 4) {
      g.strokeStyle = "#ccc";
      g.beginPath();
      g.moveTo(margin, margin + (r + 1) * cell);
      g.lineTo(margin + gridW, margin + (r + 1) * cell);
      g.stroke();
    }
    for (let c = 0; c < rowLength(p, r); c++) {
      const idx = p.rings[r * p.cols + c];
      if (idx === EMPTY) continue;
      const x = margin + c * cell + (r % 2) * (cell / 2) + cell / 2, y = margin + r * cell + cell / 2;
      g.beginPath();
      g.arc(x, y, cell * 0.42, 0, Math.PI * 2);
      g.fillStyle = p.palette[idx]?.hex ?? "#f0f";
      g.fill();
      g.strokeStyle = "rgba(0,0,0,0.35)";
      g.stroke();
    }
  }

  g.textAlign = "left";
  g.font = "13px sans-serif";
  let y = margin + gridH + 30;
  for (const [idx, n] of used) {
    g.fillStyle = p.palette[idx]?.hex ?? "#f0f";
    g.fillRect(margin, y - 11, 14, 14);
    g.strokeStyle = "#999";
    g.strokeRect(margin, y - 11, 14, 14);
    g.fillStyle = "#222";
    g.fillText(`${p.palette[idx]?.name ?? idx}: ${n.toLocaleString()}`, margin + 22, y);
    y += legendRow;
  }
  return canvas;
}
