// Mouse/keyboard on the 3D view: painting tools, pan, zoom, shortcuts.
import { floodFill, lineBetween, lockToStraightLine, mirror, mirrorPoints, replaceColor, type MirrorMode } from "../core/edit.ts";
import { getRing, withRings, type Pattern } from "../core/pattern.ts";
import { findRingSize } from "../core/ring-sizes.ts";
import type { Preview, RingHit } from "./preview.ts";
import { selectColor } from "./side-panels.ts";
import { commitImageMove, hasImage, nudgeImage } from "./image-panel.ts";
import { current, layout, setPattern, state, undoRedo, type Tool } from "./state.ts";

function setTool(t: Tool): void {
  state.tool = t;
  document.querySelectorAll<HTMLButtonElement>("#toolbar [data-tool]").forEach((b) => b.classList.toggle("active", b.dataset.tool === t));
  document.getElementById("viewport")!.style.cursor = t === "pan" ? "grab" : t === "image" ? "move" : "crosshair";
}

export function initViewportInput(preview: Preview): void {
  const vp = document.getElementById("viewport")!;
  let spaceDown = false;
  let drag: { mode: "pan" | "brush" | "image"; x: number; y: number; start?: RingHit; last?: RingHit; working?: Pattern } | null = null;
  const show = (p: Pattern) => preview.setPattern(p, layout()!, findRingSize(p.ringSizes[0]));
  // every ring the brush touches, plus its mirror twins
  const paint = (p: Pattern, hits: { row: number; col: number }[]) =>
    withRings(p, hits.flatMap((h) => mirrorPoints(p, h, state.mirror)).map((h) => ({ ...h, color: state.color })));

  vp.addEventListener("contextmenu", (e) => e.preventDefault());
  // touch: one finger uses the tool, two fingers pan and pinch-zoom (cancelling any stroke the first finger started)
  const touches = new Map<number, { x: number; y: number }>();
  let pinch: { x: number; y: number; dist: number } | null = null;
  const pinchState = () => {
    const [a, b] = [...touches.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, dist: Math.hypot(a.x - b.x, a.y - b.y) };
  };
  const endTouch = (e: PointerEvent) => {
    touches.delete(e.pointerId);
    if (touches.size < 2) pinch = null;
  };
  vp.addEventListener("pointercancel", (e) => {
    endTouch(e);
    if (drag?.mode === "brush") show(current());
    drag = null;
  });
  vp.addEventListener("pointerdown", (e) => {
    vp.setPointerCapture(e.pointerId);
    if (e.pointerType === "touch") {
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 2) {
        if (drag?.mode === "brush") show(current());
        drag = null;
        pinch = pinchState();
        return;
      }
      if (touches.size > 2) return;
    }
    if (state.tool === "pan" || spaceDown || e.button !== 0) {
      drag = { mode: "pan", x: e.clientX, y: e.clientY };
      return;
    }
    if (state.tool === "image") {
      if (hasImage()) drag = { mode: "image", x: e.clientX, y: e.clientY };
      return;
    }
    const hit = preview.pick(e.clientX, e.clientY);
    if (!hit) return;
    const p = current();
    if (state.tool === "pick") return selectColor(Math.max(0, getRing(p, hit.row, hit.col)));
    if (state.tool === "fill") return void setPattern(mirrorPoints(p, hit, state.mirror).reduce((q, h) => floodFill(q, h.row, h.col, state.color), p));
    if (state.tool === "replace") return void setPattern(replaceColor(p, getRing(p, hit.row, hit.col), state.color));
    drag = { mode: "brush", x: e.clientX, y: e.clientY, start: hit, last: hit, working: paint(p, [hit]) };
    show(drag.working!);
  });
  vp.addEventListener("pointermove", (e) => {
    if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && touches.size === 2) {
      const now = pinchState();
      preview.panPixels(now.x - pinch.x, now.y - pinch.y);
      if (pinch.dist > 0) preview.zoomAt(now.dist / pinch.dist, now.x, now.y);
      pinch = now;
      return;
    }
    if (!drag) return;
    if (drag.mode === "image") {
      const a = preview.toWorld(drag.x, drag.y), b = preview.toWorld(e.clientX, e.clientY);
      if (e.shiftKey) nudgeImage(0, 0, Math.exp((drag.y - e.clientY) * 0.005));
      else nudgeImage(b.x - a.x, -(b.y - a.y));
      drag.x = e.clientX;
      drag.y = e.clientY;
      return;
    }
    if (drag.mode === "pan") {
      preview.panPixels(e.clientX - drag.x, e.clientY - drag.y);
      drag.x = e.clientX;
      drag.y = e.clientY;
      return;
    }
    const picked = preview.pick(e.clientX, e.clientY);
    const hit = picked && e.shiftKey && drag.start ? lockToStraightLine(drag.start, picked) : picked;
    if (!hit || !drag.working || (drag.last && hit.row === drag.last.row && hit.col === drag.last.col)) return;
    const path = drag.last ? lineBetween(drag.last, hit) : [hit];
    drag.working = paint(drag.working, path);
    drag.last = hit;
    show(drag.working);
  });
  vp.addEventListener("pointerup", (e) => {
    endTouch(e);
    if (drag?.mode === "brush" && drag.working) setPattern(drag.working);
    if (drag?.mode === "image") commitImageMove();
    drag = null;
  });
  vp.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) preview.zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY);
      else preview.panPixels(-e.deltaX, -e.deltaY);
    },
    { passive: false },
  );

  document.querySelectorAll<HTMLButtonElement>("#toolbar [data-tool]").forEach((b) => (b.onclick = () => setTool(b.dataset.tool as Tool)));
  document.getElementById("btn-undo")!.onclick = () => undoRedo(false);
  document.getElementById("btn-redo")!.onclick = () => undoRedo(true);
  document.getElementById("btn-mirror-x")!.onclick = () => setPattern(mirror(current(), "x"));
  document.getElementById("btn-mirror-y")!.onclick = () => setPattern(mirror(current(), "y"));
  document.getElementById("btn-fit")!.onclick = () => preview.fit();
  const guides = document.getElementById("btn-guides")!;
  const toggleGuides = () => guides.classList.toggle("active", preview.toggleGuides());
  guides.onclick = toggleGuides;
  const mirrorMode = document.getElementById("mirror-mode") as HTMLSelectElement;
  mirrorMode.value = state.mirror;
  mirrorMode.onchange = () => (state.mirror = mirrorMode.value as MirrorMode);

  const keys: Record<string, Tool> = { b: "brush", f: "fill", i: "pick", r: "replace", h: "pan", m: "image" };
  window.addEventListener("keydown", (e) => {
    if ((e.target as HTMLElement).closest("input, select, textarea")) return;
    if (e.code === "Space") {
      spaceDown = true;
      e.preventDefault();
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
      e.preventDefault();
      undoRedo(e.shiftKey);
      return;
    }
    if (!e.metaKey && !e.ctrlKey && keys[e.key]) setTool(keys[e.key]);
    if (e.key === "0") preview.fit();
    if (e.key === "g" && !e.metaKey && !e.ctrlKey) toggleGuides();
  });
  window.addEventListener("keyup", (e) => {
    if (e.code === "Space") spaceDown = false;
  });
  setTool("brush");
}
