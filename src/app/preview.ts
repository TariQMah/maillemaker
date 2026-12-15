// three.js E4-1 preview: one InstancedMesh of tori, orthographic top-down camera, PBR metal.
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { e41Ring, type E41Layout } from "../core/e41-solver.ts";
import { EMPTY, rowLength, type Pattern } from "../core/pattern.ts";
import type { RingSize } from "../core/ring-sizes.ts";

export interface RingHit {
  row: number;
  col: number;
}

export class Preview {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -100, 100);
  private mesh?: THREE.InstancedMesh;
  private slotOfInstance: number[] = [];
  private placeOfInstance: { pos: THREE.Vector3; q: THREE.Quaternion }[] = [];
  private instanceOfSlot = new Map<number, number>();
  private material: THREE.MeshStandardMaterial;
  private pattern?: Pattern;
  private layout?: E41Layout;
  private size?: RingSize;
  private dirty = true;
  private viewHeightMm = 100; // world height visible at zoom 1
  private guides?: THREE.Group;
  private guidesOn = false;
  private overlay?: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;

  constructor(private container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.background = new THREE.Color("#25262b");
    const key = new THREE.DirectionalLight(0xffffff, 1.2);
    key.position.set(-40, 60, 100);
    this.scene.add(key);

    this.material = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.34 });
    this.camera.position.set(0, 0, 50);

    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
    const loop = () => {
      if (this.dirty) {
        this.renderer.render(this.scene, this.camera);
        this.dirty = false;
      }
      requestAnimationFrame(loop);
    };
    loop();
  }

  /** Rebuild geometry and placement (ring size, layout or grid shape changed). */
  setPattern(p: Pattern, layout: E41Layout, size: RingSize, fit = false): void {
    const shapeChanged =
      !this.pattern || !this.size || this.size !== size || this.layout !== layout ||
      this.pattern.cols !== p.cols || this.pattern.rows !== p.rows || this.pattern.rowMode !== p.rowMode;
    this.pattern = p;
    if (shapeChanged) {
      this.layout = layout;
      this.size = size;
      this.build();
    }
    this.updateColors();
    if (fit) this.fit();
    this.dirty = true;
  }

  private build(): void {
    const p = this.pattern!, layout = this.layout!, size = this.size!;
    if (this.mesh) {
      this.scene.remove(this.mesh);
      this.mesh.geometry.dispose();
      this.mesh.dispose();
    }
    const bigR = (size.idMm + size.wireMm) / 2;
    const geom = new THREE.TorusGeometry(bigR, size.wireMm / 2, 8, 32);
    this.slotOfInstance = [];
    this.instanceOfSlot.clear();
    for (let r = 0; r < p.rows; r++) {
      for (let c = 0; c < rowLength(p, r); c++) {
        this.instanceOfSlot.set(r * p.cols + c, this.slotOfInstance.length);
        this.slotOfInstance.push(r * p.cols + c);
      }
    }
    const mesh = new THREE.InstancedMesh(geom, this.material, this.slotOfInstance.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    const zAxis = new THREE.Vector3(0, 0, 1);
    this.slotOfInstance.forEach((slot, i) => {
      const row = Math.floor(slot / p.cols), col = slot % p.cols;
      const { center, normal } = e41Ring(row, col, layout);
      pos.set(center[0], -center[1], center[2]);
      q.setFromUnitVectors(zAxis, new THREE.Vector3(normal[0], normal[1], normal[2]));
      this.placeOfInstance[i] = { pos: pos.clone(), q: q.clone() };
      mesh.setMatrixAt(i, m.compose(pos, q, one));
    });
    mesh.instanceMatrix.needsUpdate = true;
    this.mesh = mesh;
    this.scene.add(mesh);
    this.buildGuides();
  }

  /** Show or hide the grid (every 5 rings), center lines and quarter lines. */
  toggleGuides(): boolean {
    this.guidesOn = !this.guidesOn;
    if (this.guides) this.guides.visible = this.guidesOn;
    this.dirty = true;
    return this.guidesOn;
  }

  private buildGuides(): void {
    const p = this.pattern!, layout = this.layout!;
    if (this.guides) {
      this.scene.remove(this.guides);
      this.guides.traverse((o) => o instanceof THREE.LineSegments && (o.geometry.dispose(), (o.material as THREE.Material).dispose()));
    }
    const x = (c: number) => e41Ring(0, c, layout).center[0], y = (r: number) => -e41Ring(r, 0, layout).center[1];
    const pad = 4, x0 = x(0) - pad, x1 = x(p.cols - 1) + pad, y0 = y(0) + pad, y1 = y(p.rows - 1) - pad;
    const between = (f: (i: number) => number, i: number) => (f(i - 1) + f(i)) / 2;
    const lines = (xs: number[], ys: number[], color: string, opacity: number, dashed = false) => {
      const pts: number[] = [];
      for (const v of xs) pts.push(v, y0, 25, v, y1, 25);
      for (const v of ys) pts.push(x0, v, 25, x1, v, 25);
      const g = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
      const opts = { color, transparent: true, opacity, depthTest: false, toneMapped: false };
      const seg = new THREE.LineSegments(g, dashed ? new THREE.LineDashedMaterial({ ...opts, dashSize: 3, gapSize: 2 }) : new THREE.LineBasicMaterial(opts));
      if (dashed) seg.computeLineDistances();
      seg.renderOrder = 20;
      return seg;
    };
    const every5 = (n: number, f: (i: number) => number) => Array.from({ length: Math.floor((n - 1) / 5) }, (_, k) => between(f, (k + 1) * 5));
    const midX = (x(0) + x(p.cols - 1)) / 2, midY = (y(0) + y(p.rows - 1)) / 2;
    const q = (a: number, b: number) => [a + (b - a) / 4, a + (3 * (b - a)) / 4];
    this.guides = new THREE.Group();
    this.guides.add(
      lines(every5(p.cols, x), every5(p.rows, y), "#ffffff", 0.4),
      lines(q(x(0), x(p.cols - 1)), q(y(0), y(p.rows - 1)), "#3ad4ff", 1, true),
      lines([midX], [midY], "#ffffff", 1),
    );
    this.guides.visible = this.guidesOn;
    this.scene.add(this.guides);
  }

  updateColors(): void {
    const p = this.pattern, mesh = this.mesh;
    if (!p || !mesh) return;
    const color = new THREE.Color();
    const cache = p.palette.map((c) => new THREE.Color(c.hex));
    // a gap (no ring) shows as a small faint ring, so it is clearly empty but can still be painted back
    const m = new THREE.Matrix4(), full = new THREE.Vector3(1, 1, 1), small = new THREE.Vector3(0.3, 0.3, 0.3);
    this.slotOfInstance.forEach((slot, i) => {
      const idx = p.rings[slot], at = this.placeOfInstance[i];
      mesh.setColorAt(i, idx === EMPTY ? color.set("#55565c") : cache[idx] ?? color.set("#f0f"));
      mesh.setMatrixAt(i, m.compose(at.pos, at.q, idx === EMPTY ? small : full));
    });
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.instanceMatrix.needsUpdate = true;
    this.dirty = true;
  }

  /** Show a tracing image above the rings, covering the world rect (top-left x0,y0; size w×h mm), or hide it with null. */
  setOverlay(image: HTMLCanvasElement | null, rect?: { x0: number; y0: number; w: number; h: number }, opacity = 0.5): void {
    if (this.overlay) {
      this.scene.remove(this.overlay);
      this.overlay.material.map?.dispose();
      this.overlay.material.dispose();
      this.overlay.geometry.dispose();
      this.overlay = undefined;
    }
    if (image && rect) {
      const tex = new THREE.CanvasTexture(image);
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity, depthTest: false, toneMapped: false });
      this.overlay = new THREE.Mesh(new THREE.PlaneGeometry(rect.w, rect.h), mat);
      this.overlay.position.set(rect.x0 + rect.w / 2, rect.y0 - rect.h / 2, 20);
      this.overlay.renderOrder = 10;
      this.scene.add(this.overlay);
    }
    this.dirty = true;
  }

  /** Sheet bounds in world mm. */
  bounds(): THREE.Box2 {
    const p = this.pattern!, l = this.layout!, s = this.size!;
    const pad = (s.idMm + 2 * s.wireMm) / 2;
    const maxX = (p.cols - 1) * l.sx + (p.rowMode === "equal" && p.rows > 1 ? l.sx / 2 : 0);
    return new THREE.Box2(new THREE.Vector2(-pad, -(p.rows - 1) * l.sy - pad), new THREE.Vector2(maxX + pad, pad));
  }

  fit(): void {
    if (!this.pattern) return;
    const b = this.bounds();
    const { width, height } = this.viewSize();
    const aspect = width / height;
    const w = b.max.x - b.min.x, h = b.max.y - b.min.y;
    this.viewHeightMm = Math.max(h, w / aspect) * 1.06;
    this.camera.zoom = 1;
    this.camera.position.set((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, 50);
    this.updateCamera();
  }

  /** Zoom by factor, keeping the world point under (clientX, clientY) fixed. */
  zoomAt(factor: number, clientX: number, clientY: number): void {
    const before = this.toWorld(clientX, clientY);
    this.camera.zoom = THREE.MathUtils.clamp(this.camera.zoom * factor, 0.05, 80);
    this.updateCamera();
    const after = this.toWorld(clientX, clientY);
    this.camera.position.x += before.x - after.x;
    this.camera.position.y += before.y - after.y;
    this.updateCamera();
  }

  panPixels(dx: number, dy: number): void {
    const { height } = this.viewSize();
    const mmPerPx = this.viewHeightMm / this.camera.zoom / height;
    this.camera.position.x -= dx * mmPerPx;
    this.camera.position.y += dy * mmPerPx;
    this.updateCamera();
  }

  toWorld(clientX: number, clientY: number): THREE.Vector2 {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector3(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1, 0);
    ndc.unproject(this.camera);
    return new THREE.Vector2(ndc.x, ndc.y);
  }

  /** Nearest existing ring to the screen point, if the point is over a ring. */
  pick(clientX: number, clientY: number): RingHit | null {
    const p = this.pattern, l = this.layout, s = this.size;
    if (!p || !l || !s) return null;
    const w = this.toWorld(clientX, clientY);
    const x = w.x, y = -w.y;
    const r0 = Math.round(y / l.sy);
    let best: RingHit | null = null, bestD = Infinity;
    for (let r = r0 - 1; r <= r0 + 1; r++) {
      if (r < 0 || r >= p.rows) continue;
      const c = Math.round((x - (r % 2) * (l.sx / 2)) / l.sx);
      if (c < 0 || c >= rowLength(p, r)) continue;
      const cx = c * l.sx + (r % 2) * (l.sx / 2), cy = r * l.sy;
      const d = Math.hypot(x - cx, y - cy);
      if (d < bestD) { bestD = d; best = { row: r, col: c }; }
    }
    return bestD <= (s.idMm + s.wireMm) / 2 ? best : null;
  }

  /** PNG data URL of the current view. */
  toPNG(): string {
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL("image/png");
  }

  private viewSize(): { width: number; height: number } {
    return { width: Math.max(1, this.container.clientWidth), height: Math.max(1, this.container.clientHeight) };
  }

  private resize(): void {
    const { width, height } = this.viewSize();
    this.renderer.setSize(width, height);
    this.updateCamera();
  }

  private updateCamera(): void {
    const { width, height } = this.viewSize();
    const halfH = this.viewHeightMm / 2, halfW = halfH * (width / height);
    Object.assign(this.camera, { left: -halfW, right: halfW, top: halfH, bottom: -halfH });
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }
}
