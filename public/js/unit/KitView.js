import * as THREE from 'three';
import { KIT_TURN, KIT_TOUR, KIT_LABELS } from './standards.js';

const D2R = Math.PI / 180;
const ease = (u) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);

/**
 * v4.4: the kit's looping sequence on one clock — the 360° turn (linear speed ramps at both ends, so it stops exactly at 360°),
 * then the tour of the four isometric views (glide, hold, … , glide back to the starting view). Times in seconds.
 */
export function kitTimeline() {
  const V = KIT_TURN.speedDeg * D2R, r = KIT_TURN.ramp, T = KIT_TOUR, n = T.views.length;
  const spin = (2 * Math.PI) / V + r;
  const segs = [];
  let t = spin;
  for (let k = 0; k < n; k++) {
    const g = k === 0 ? T.firstGlide : T.glide;
    segs.push({ kind: 'glide', t0: t, t1: t + g, from: k - 1, to: k }); t += g;
    segs.push({ kind: 'hold', t0: t, t1: t + T.hold, from: k, to: k }); t += T.hold;
  }
  segs.push({ kind: 'glide', t0: t, t1: t + T.returnGlide, from: n - 1, to: -1 }); t += T.returnGlide;
  return { spin, segs, total: t, V, r };
}

/** Turntable angle (rad) of the turn at time t ∈ [0, spin]: ramp up, constant speed, ramp down — exactly 2π at the end. */
export function spinAngle(t, tl = kitTimeline()) {
  const { V, r, spin: S } = tl;
  if (t <= 0) return 0;
  if (t >= S) return 2 * Math.PI;
  if (t < r) return (V * t * t) / (2 * r);
  if (t <= S - r) return (V * r) / 2 + V * (t - r);
  return 2 * Math.PI - (V * (S - t) ** 2) / (2 * r);
}

/**
 * Turntable angle (rad) of the whole loop for AR and Quick Look, where the viewer's position is not ours to move: the turn, then
 * the same four isometric views as the 3D camera tour — the side at each view's azimuth turned towards the viewer (angle = that
 * azimuth: Three's rotation about +Y takes a direction at azimuth a to a − θ), eased glides and holds, always in one direction.
 */
export function presentAngle(t, tl = kitTimeline()) {
  t = ((t % tl.total) + tl.total) % tl.total;
  if (t <= tl.spin) return spinAngle(t, tl);
  const s = tl.segs.find((x) => t >= x.t0 && t <= x.t1) || tl.segs[tl.segs.length - 1];
  const at = (k) => (k < 0 ? (s.kind === 'glide' && s.to === -1 ? 360 : 0) : KIT_TOUR.views[k].az) * D2R;
  if (s.kind === 'hold') return at(s.to);
  const a = s.from < 0 ? 0 : at(s.from), b = s.to < 0 ? 2 * Math.PI : at(s.to);
  return a + (b - a) * ease((t - s.t0) / (s.t1 - s.t0));
}

/**
 * Bounding box (in the frame `inv` maps world into) of a component's MAIN body: its parts' boxes grouped where they touch or
 * nearly touch (gap ≤ KIT_LABELS.cluster), the group with the largest volume kept — a part exploded far from the rest (the
 * impeller's inlet bellmouth, 0.7 m under the impeller) does not drag the label off the component. Computed from the geometry.
 */
export function mainBox(objects, inv) {
  const m = new THREE.Matrix4(), mb = new THREE.Box3(), boxes = [];
  for (const o of objects) {
    const b = new THREE.Box3();
    o.traverse((x) => {
      if (!x.isMesh || !x.geometry || x.userData.isXray) return;
      if (!x.geometry.boundingBox) x.geometry.computeBoundingBox();
      b.union(mb.copy(x.geometry.boundingBox).applyMatrix4(m.multiplyMatrices(inv, x.matrixWorld)));
    });
    if (!b.isEmpty()) boxes.push(b);
  }
  if (!boxes.length) return new THREE.Box3();
  const g = KIT_LABELS.cluster, near = (a, b) => a.min.x - g <= b.max.x && b.min.x - g <= a.max.x && a.min.y - g <= b.max.y && b.min.y - g <= a.max.y && a.min.z - g <= b.max.z && b.min.z - g <= a.max.z;
  const id = boxes.map((_, i) => i), find = (i) => (id[i] === i ? i : (id[i] = find(id[i])));
  for (let i = 0; i < boxes.length; i++) for (let j = 0; j < i; j++) if (near(boxes[i], boxes[j])) id[find(i)] = find(j);
  const groups = new Map();
  boxes.forEach((b, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, new THREE.Box3()); groups.get(r).union(b); });
  const vol = (b) => { const s = b.getSize(new THREE.Vector3()); return s.x * s.y * s.z; };
  return [...groups.values()].sort((a, b) => vol(b) - vol(a))[0];
}

/** Labelled components standing right above another one (footprints overlapping, at most KIT_LABELS.stackGap above its top). */
export function stackedUnder(boxes) {
  const G = KIT_LABELS.stackGap;
  return boxes.map((b, i) => !b.isEmpty() && boxes.some((o, j) => j !== i && !o.isEmpty() && o.min.x < b.max.x && o.max.x > b.min.x
    && o.min.z < b.max.z && o.max.z > b.min.z && o.min.y >= b.max.y - G / 4 && o.min.y <= b.max.y + G));
}

/**
 * v4.3 — the parts kit (sequencer position −1, "Parts kit · 0 / N"): the exploded kit TURNS and its main components are LABELLED.
 * v4.4 — one looping SEQUENCE and labels ON TOP of the components (Places_Labels_MainUnit_AR_Assembly):
 *
 *  Turn: the exploded layout (every part at its kit position, unchanged) turns 360° about a vertical axis through the centre of
 *  its bounding box (KIT_TURN.speedDeg — 15 % slower than v4.3 — with short speed ramps so it stops exactly where it started).
 *  It drives `viewer.turn`, the group between the stage and the model root: in WebXR AR the stage is the anchored placement, so
 *  the kit turns about its own centre while the anchor never moves; a rotation about the vertical keeps every height.
 *  Tour: then four isometric views (KIT_TOUR — front-right, rear-right, rear-left, front-left). In the 3D view the CAMERA glides
 *  round the still kit (orbit about the kit's centre at the starting view's distance: the kit stays centred and whole) and holds
 *  each view; after the fourth it glides back to the starting view and the turn starts again. The camera is moved only while the
 *  automatic camera is on: when the user takes the view (orbit), the turn waits while they drag and the tour is left out until
 *  they press Refocus. In AR (and in the Quick Look file) the viewer's position is not ours to move: the turntable presents the
 *  same four sides to the viewer instead (presentAngle). Leaving the kit puts the turntable back to identity (the steps never turn).
 *
 *  Labels: one leader + label per main component (KIT_LABELS.items); display only (the BOM is unchanged). The leader's dot sits on
 *  the TOP centre of the component's bounding box, computed once from its geometry in the model frame and carried by the turn
 *  (it never floats free of the part); the label stands straight above it at a constant offset. Where that place is taken by
 *  another label (stacked modules) the label goes under the component's bottom centre, else beside its top; a label keeps its
 *  place while it still fits. Labels glide to their place, stay inside the free part of the view and never overlap each other.
 *  Same balloons in the 3D view and in the WebXR DOM overlay (the callout layer moves there in AR).
 */
export class KitView {
  constructor({ viewer, model, loaded, layer }) {
    Object.assign(this, { viewer, model, loaded, layer });
    this.turn = viewer.turn;
    this.cameraCtl = null;                  // set by the app: the 3D tour moves the camera only while it is automatic
    this.active = false;
    this.tl = kitTimeline();
    this.seqT = 0; this.angle = 0; this.held = 0; this.holding = false;
    this.phase = 'spin'; this.view = -1;
    this.pivot = new THREE.Vector3();
    this.tourCam = null;                    // { C, az, el, dist } of the starting view (3D tour)
    this._q = new THREE.Quaternion(); this._v = new THREE.Vector3(); this._w = new THREE.Vector3(); this._box = new THREE.Box3(); this._up = new THREE.Vector3(0, 1, 0);
    this.labels = [];
    const byName = new Map([...model.nodes.values()].filter((n) => n.kind !== 'part').map((n) => [n.name, n]));
    for (const it of KIT_LABELS.items) {
      const node = byName.get(it.group);
      if (!node) { console.warn('[kit] no sub-assembly', it.group); continue; }
      const objects = model.partsUnder(node.id).map((id) => loaded.objects.get(id)).filter(Boolean);
      const el = document.createElement('div');
      el.className = 'callout kit-label';
      el.dataset.group = it.group;
      el.innerHTML = '<div class="callout-line"></div><div class="callout-dot"></div><div class="callout-label no-num"><span class="txt"></span></div>';
      el.querySelector('.txt').textContent = it.text;
      el.style.opacity = '0';
      layer.appendChild(el);
      this.labels.push({ ...it, node: node.id, objects, el, line: el.querySelector('.callout-line'), dot: el.querySelector('.callout-dot'),
        label: el.querySelector('.callout-label'), top: null, bottom: null, place: null, x: NaN, y: NaN, w: 0, h: 0, shown: false });
    }
    this.last = 0;
  }

  /** The kit is shown (true) or left (false). */
  setActive(on) {
    if (on === this.active) return;
    this.active = on;
    this.seqT = 0; this.angle = 0; this.holding = false; this.held = 0; this.lastT = undefined; this.phase = 'spin'; this.view = -1; this.tourCam = null;
    this.wasAR = this.inAR;
    this.#resetTurn();
    if (on) this.#measurePivot();
    this.measured = false;
    for (const l of this.labels) { l.place = null; l.x = NaN; l.y = NaN; if (!on) { l.el.style.opacity = '0'; l.shown = false; } }
    this.viewer.requestRender();
  }

  /** The turn waits while the user drags the view (orbit start / end). */
  hold(on) { this.holding = on; if (!on) this.held = KIT_TURN.holdAfterOrbit; }

  get turning() { return this.active && this.phase === 'spin' && this.seqT > 0; }
  get inAR() { return !!(this.viewer.renderer && this.viewer.renderer.xr && this.viewer.renderer.xr.isPresenting); }

  #resetTurn() {
    this.turn.position.set(0, 0, 0); this.turn.quaternion.identity(); this.turn.updateMatrix(); this.turn.updateMatrixWorld(true);
  }

  /** Centre of the kit's bounding box, in the turntable's parent (stage) frame — the vertical axis goes through it. */
  #measurePivot() {
    const root = this.loaded.root; root.updateMatrixWorld(true);
    const box = this._box.makeEmpty();
    root.traverseVisible((o) => { if (o.isMesh && !o.userData.isXray) box.expandByObject(o); });
    if (box.isEmpty()) return;
    box.getCenter(this.pivot);
    this.viewer.stage.updateMatrixWorld(true);
    this.viewer.stage.worldToLocal(this.pivot);
    this.pivot.y = 0;
  }

  /** May the 3D tour move the camera? Only while the automatic camera is on the kit (never in AR, never against the user). */
  #cameraFree() {
    const c = this.cameraCtl;
    return !this.inAR && !!c && c.mode === 'auto' && c.pos === -1;
  }

  /** Per frame (viewer.onUpdate). */
  update(dtFrame) {
    if (!this.active) return;
    // wall-clock time (the viewer caps a frame's dt at 0.1 s): the sequence keeps its pace on a slow device, at most 0.25 s a frame
    const now = performance.now(), dt = this.lastT === undefined ? Math.min(0.1, dtFrame) : Math.min(0.25, Math.max(0, (now - this.lastT) / 1000));
    this.lastT = now;
    if (this.holding) return;
    if (this.held > 0) { this.held -= dt; return; }
    const tl = this.tl, ar = this.inAR;
    if (ar !== this.wasAR) { this.wasAR = ar; this.seqT = 0; this.tourCam = null; }   // entering / leaving AR: the sequence starts again
    let t = this.seqT + dt;
    if (t >= tl.total) t -= tl.total;
    // 3D view: the tour needs the automatic camera — while the user has the view, the turn loops on its own
    if (!ar && t > tl.spin && !this.#cameraFree()) t = 0;
    this.seqT = t;
    if (t <= tl.spin) {
      this.phase = 'spin'; this.view = -1; this.tourCam = null;   // the tour starts from wherever the camera is when it begins
      this.angle = spinAngle(t, tl) % (2 * Math.PI);
    } else if (ar) {
      const s = tl.segs.find((x) => t >= x.t0 && t <= x.t1) || tl.segs[tl.segs.length - 1];
      this.phase = s.kind; this.view = s.kind === 'hold' ? s.to : -1;
      this.angle = presentAngle(t, tl) % (2 * Math.PI);
    } else {
      this.angle = 0;
      this.#tour(t);
    }
    this.#applyTurn(this.angle);
    this.viewer.requestRender();
  }

  /** v4.4 3D tour: the camera orbits the still kit through the four isometric views and back to the starting view. */
  #tour(t) {
    const v = this.viewer, tl = this.tl;
    v.cancelCameraTween();                                    // the tour drives the camera while it runs (no tween fights it)
    if (!this.tourCam) {                                      // the starting view: where the automatic camera framed the kit
      const C = v.controls.target.clone(), off = v.camera.position.clone().sub(C), dist = off.length() || 1;
      this.tourCam = { C, dist, az: Math.atan2(off.z, off.x), el: Math.asin(Math.max(-1, Math.min(1, off.y / dist))) };
    }
    const S = this.tourCam;
    const at = (k) => (k < 0 ? { az: S.az, el: S.el } : { az: KIT_TOUR.views[k].az * D2R, el: KIT_TOUR.views[k].el * D2R });
    const s = tl.segs.find((x) => t >= x.t0 && t <= x.t1) || tl.segs[tl.segs.length - 1];
    this.phase = s.kind; this.view = s.kind === 'hold' ? s.to : -1;
    let az, el;
    if (s.kind === 'hold') ({ az, el } = at(s.to));
    else {
      const a = at(s.from), b = at(s.to), u = ease((t - s.t0) / (s.t1 - s.t0));
      const d = (((b.az - a.az) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);   // always round the same way
      az = a.az + d * u; el = a.el + (b.el - a.el) * u;
    }
    const ce = Math.cos(el);
    v.controls.target.copy(S.C);
    v.camera.position.set(S.C.x + S.dist * ce * Math.cos(az), S.C.y + S.dist * Math.sin(el), S.C.z + S.dist * ce * Math.sin(az));
    v.camera.lookAt(S.C);
  }

  #applyTurn(a) {
    const q = this._q.setFromAxisAngle(this._up, a), p = this.pivot;
    this.turn.quaternion.copy(q);
    this.turn.position.copy(p).sub(this._v.copy(p).applyQuaternion(q));     // T(p) · R · T(−p)
    this.turn.updateMatrix(); this.turn.updateMatrixWorld(true);
  }

  /**
   * Top and bottom centre of each component's main body (mainBox) in the model frame — from its geometry, without the turn —
   * and its first-choice place: on top, or under it where another labelled component stands right above (stacked modules).
   */
  #measureLabels() {
    const root = this.loaded.root; root.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const boxes = this.labels.map((l) => mainBox(l.objects, inv)), stacked = stackedUnder(boxes);
    this.labels.forEach((l, i) => {
      const b = boxes[i]; if (b.isEmpty()) { l.top = null; return; }
      const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
      l.box = b; l.top = new THREE.Vector3(cx, b.max.y, cz); l.bottom = new THREE.Vector3(cx, b.min.y, cz);
      l.prefer = stacked[i] ? 'below' : 'above';
    });
    this.measured = true;
  }

  /** Labels: project, place on top (else under, else beside), glide, never overlap (viewer.onRender / every frame in AR). */
  updateLabels(camera, width, height, insets = null) {
    if (!this.active || !this.labels.length) return;
    const L = KIT_LABELS, now = performance.now(), dt = Math.min(0.25, Math.max(0, (now - (this.last || now)) / 1000)); this.last = now;   // wall clock (a slow device glides as fast)
    const k = 1 - Math.exp(-L.smoothing * dt);
    const left = ((insets && insets.left) || 0) + L.margin, right = width - ((insets && insets.right) || 0) - L.margin;
    const top = ((insets && insets.top) || 0) + L.margin, bottom = height - L.margin;
    const root = this.loaded.root; root.updateMatrixWorld(true);
    const proj = (p) => { const s = root.localToWorld(this._w.copy(p)).project(camera); return s.z > 1 || s.z < -1 ? null : [(s.x * 0.5 + 0.5) * width, (-s.y * 0.5 + 0.5) * height]; };
    const items = [];
    if (!this.measured) this.#measureLabels();
    for (const l of this.labels) {
      if (!l.top) continue;
      const a = proj(l.top), b = proj(l.bottom);
      if (!a || !b) { l.el.style.opacity = '0'; l.shown = false; continue; }
      if (!l.w) { l.w = l.label.offsetWidth || 120; l.h = l.label.offsetHeight || 24; }
      const clamp = (x, y) => [Math.min(right - l.w / 2, Math.max(left + l.w / 2, x)), Math.min(bottom - l.h / 2, Math.max(top + l.h / 2, y))];
      const cands = {
        above: { dot: a, at: clamp(a[0], a[1] - L.rise - l.h / 2) },
        below: { dot: b, at: clamp(b[0], b[1] + L.rise + l.h / 2) },
        right: { dot: a, at: clamp(a[0] + L.side + l.w / 2, a[1] - l.h / 2) },
        left: { dot: a, at: clamp(a[0] - L.side - l.w / 2, a[1] - l.h / 2) },
      };
      items.push({ l, a, cands });
    }
    // top of the screen first; each takes its previous place if it still fits, else above, under, right, left
    items.sort((p, q) => p.a[1] - q.a[1]);
    const placed = [];
    const hits = (it, at) => placed.some((o) => Math.abs(at[0] - o.at[0]) < (it.l.w + o.l.w) / 2 + L.gap && Math.abs(at[1] - o.at[1]) < (it.l.h + o.l.h) / 2 + L.gap);
    for (const it of items) {
      const order = [it.l.place, it.l.prefer, 'above', 'below', 'right', 'left'].filter((x, i, arr) => x && arr.indexOf(x) === i);
      const pick = order.find((nm) => !hits(it, it.cands[nm].at)) || it.l.prefer;
      const c = it.cands[pick];
      let at = c.at.slice();
      for (let g = 0; g < 8 && hits(it, at); g++) at = [at[0], at[1] - (it.l.h + L.gap)];   // last resort: pushed up
      it.l.place = pick; it.dot = c.dot; it.at = at;
      placed.push({ l: it.l, at });
    }
    for (const it of items) {
      const l = it.l;
      if (Number.isNaN(l.x)) { l.x = it.at[0]; l.y = it.at[1]; } else { l.x += (it.at[0] - l.x) * k; l.y += (it.at[1] - l.y) * k; }
    }
    // the positions actually drawn never overlap either (gliding labels never cross over each other)
    const drawn = items.slice().sort((p, q) => p.l.y - q.l.y);
    for (let i = 0; i < drawn.length; i++) for (let j = 0; j < i; j++) {
      const A = drawn[i].l, B = drawn[j].l;
      if (Math.abs(A.x - B.x) < (A.w + B.w) / 2 + L.gap && Math.abs(A.y - B.y) < (A.h + B.h) / 2 + L.gap) A.y = B.y + (A.h + B.h) / 2 + L.gap;
    }
    for (const it of items) {
      const l = it.l, [x, y] = it.dot;
      l.el.style.opacity = '1'; l.shown = true; l.dotAt = [x, y];
      l.dot.style.transform = `translate(${x}px, ${y}px)`; l.dot.style.left = '0'; l.dot.style.top = '0';
      l.label.style.left = `${l.x}px`; l.label.style.top = `${l.y}px`;
      const len = Math.hypot(l.x - x, l.y - y), ang = Math.atan2(l.y - y, l.x - x);
      l.line.style.width = `${len}px`;
      l.line.style.transform = `translate(${x}px, ${y - 1}px) rotate(${ang}rad)`;
    }
  }

  /** Screen rectangles of the shown labels, their place and leader dot (tests: never overlapping, on their component). */
  rects() {
    return this.labels.filter((l) => l.shown).map((l) => ({ text: l.text, x: l.x - l.w / 2, y: l.y - l.h / 2, w: l.w, h: l.h, place: l.place, dot: l.dotAt }));
  }

  // ------------------------------------------------------------------------------------------- Quick Look
  /**
   * v4.3 Quick Look: the parts needed to write the kit's sequence into the USDZ file — a pivot group put between the model root
   * and its children, its looping clip (v4.4: the turn and the four presented sides, presentAngle, KIT_TURN.qlFps samples per
   * second), and label boards (both faces readable) with leaders, attached to the pivot so they turn with their components —
   * on top of each component, or under it where another labelled component stands right above. Returns { group, clip, restore }
   * — call restore() right after the exporter has read the scene.
   */
  quickLookRig(root) {
    root.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const kitBox = new THREE.Box3(), mb = new THREE.Box3(), m = new THREE.Matrix4();
    root.traverseVisible((x) => {
      if (!x.isMesh || !x.geometry || x.userData.isXray) return;
      if (!x.geometry.boundingBox) x.geometry.computeBoundingBox();
      kitBox.union(mb.copy(x.geometry.boundingBox).applyMatrix4(m.multiplyMatrices(inv, x.matrixWorld)));
    });
    const P = kitBox.getCenter(new THREE.Vector3()); P.y = 0;
    const spin = new THREE.Group(); spin.name = 'kitTurntable';
    const kids = [...root.children];
    for (const o of kids) spin.add(o);                        // local matrices unchanged (spin is identity at t = 0)
    root.add(spin);
    const boards = [];
    const Q = KIT_LABELS.ql;
    const boxes = this.labels.map((l) => mainBox(l.objects, inv)), stacked = stackedUnder(boxes);
    this.labels.forEach((l, i) => {
      const b = boxes[i]; if (b.isEmpty()) return;
      const covered = stacked[i];
      const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
      const dir = covered ? -1 : 1, edge = covered ? b.min.y : b.max.y;
      const at = new THREE.Vector3(cx, edge + dir * (Q.lift + Q.h / 2), cz);
      const g = new THREE.Group(); g.name = `kitLabel_${l.group}`;
      const tex = labelTexture(l.text);
      const mat = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, roughness: 1, metalness: 0, transparent: true });
      const front = new THREE.Mesh(new THREE.PlaneGeometry(Q.w, Q.h), mat);
      const back = new THREE.Mesh(new THREE.PlaneGeometry(Q.w, Q.h), mat); back.rotation.y = Math.PI;   // readable from both sides
      const lead = new THREE.Mesh(new THREE.CylinderGeometry(Q.lead, Q.lead, Q.lift, 8).translate(0, -dir * (Q.lift / 2 + Q.h / 2), 0),
        new THREE.MeshStandardMaterial({ color: 0xff7a1a, roughness: 0.6, metalness: 0 }));
      g.add(front, back, lead);
      g.position.copy(at);
      g.rotation.y = Math.atan2(at.x - P.x, at.z - P.z);    // facing outward from the axis
      spin.add(g); boards.push(g);
    });
    const tl = this.tl, fps = KIT_TURN.qlFps, n = Math.round(tl.total * fps) + 1;
    const times = [], Pa = new Float32Array(3 * n), Qa = new Float32Array(4 * n);
    const q = new THREE.Quaternion(), v = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), prev = new THREE.Quaternion();
    for (let i = 0; i < n; i++) {
      const t = Math.min(tl.total, i / fps), a = i === n - 1 ? 2 * Math.PI : presentAngle(t, tl);
      times.push(+t.toFixed(4));
      q.setFromAxisAngle(up, a); v.copy(P).applyQuaternion(q).negate().add(P);   // P − R·P
      if (i && prev.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
      prev.copy(q);
      v.toArray(Pa, 3 * i); q.toArray(Qa, 4 * i);
    }
    const clip = new THREE.AnimationClip('kit-sequence', tl.total, [
      new THREE.VectorKeyframeTrack(`${spin.uuid}.position`, times, Pa),
      new THREE.QuaternionKeyframeTrack(`${spin.uuid}.quaternion`, times, Qa)]);
    const restore = () => {
      for (const o of kids) root.add(o);
      root.remove(spin);
      root.updateMatrixWorld(true);
    };
    return { group: spin, clip, boards: boards.length, pivot: P, restore };
  }
}

/** Canvas texture of a label board (dark pill, orange border, white text — the callout style). */
function labelTexture(text) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 220;
  const g = c.getContext('2d');
  const r = 100, x = 10, y = 10, w = c.width - 20, h = c.height - 20;
  g.fillStyle = '#11161c'; g.strokeStyle = '#ff7a1a'; g.lineWidth = 14;
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  g.fill(); g.stroke();
  g.fillStyle = '#ffffff'; g.font = '600 96px Inter, "Segoe UI", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, c.width / 2, c.height / 2 + 4, w - 80);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
