import * as THREE from 'three';
import { KIT_TURN, KIT_LABELS } from './standards.js';

/**
 * v4.3 — the parts kit (sequencer position −1, "Parts kit · 0 / N"): the exploded kit TURNS and its main components are LABELLED.
 *
 *  Turntable: the whole exploded layout (every part at its kit position, unchanged) turns about a vertical axis through the centre
 *  of its bounding box — a constant, fast speed (KIT_TURN.period per 360°, eased in when the kit opens), looping for as long as the
 *  kit is shown. It drives `viewer.turn`, the group between the stage and the model root: in the 3D view the stage is fixed; in
 *  WebXR AR the stage is the anchored placement (WebXRSession: anchor correction × the user's move / turn / scale), so the kit
 *  turns about its own centre while the placement stays where it was anchored (no drift, no vertical displacement — a rotation
 *  about the vertical keeps every height). It pauses while the user orbits the view and goes on KIT_TURN.holdAfterOrbit later.
 *  Leaving the kit puts the turntable back to identity (the steps never turn).
 *
 *  Labels: one leader + label per main component (KIT_LABELS.items — the four components of the BOM_partSection reference);
 *  display only (the BOM and its names are unchanged). Each label stays on the outer side of its component (it changes side only
 *  once the component has clearly crossed the kit's centre), glides to its place (no jumps while the kit turns), is kept inside the
 *  free part of the view, and never overlaps another label (pushed apart vertically). Same balloons in the 3D view and in the
 *  WebXR DOM overlay (the callout layer moves there in AR).
 */
export class KitView {
  constructor({ viewer, model, loaded, layer }) {
    Object.assign(this, { viewer, model, loaded, layer });
    this.turn = viewer.turn;
    this.active = false;
    this.angle = 0; this.speed = 0; this.held = 0; this.holding = false;
    this.pivot = new THREE.Vector3();
    this._q = new THREE.Quaternion(); this._v = new THREE.Vector3(); this._box = new THREE.Box3(); this._up = new THREE.Vector3(0, 1, 0);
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
        label: el.querySelector('.callout-label'), side: 0, x: NaN, y: NaN, w: 0, h: 0, shown: false });
    }
    this.last = 0;
  }

  /** The kit is shown (true) or left (false). */
  setActive(on) {
    if (on === this.active) return;
    this.active = on;
    if (on) {
      this.angle = 0; this.speed = 0; this.holding = false; this.held = 0; this.lastT = undefined;
      this.#resetTurn();
      this.#measurePivot();
      for (const l of this.labels) { l.side = 0; l.x = NaN; l.y = NaN; }
    } else {
      this.#resetTurn();
      for (const l of this.labels) { l.el.style.opacity = '0'; l.shown = false; }
    }
    this.viewer.requestRender();
  }

  /** v4.3: the turn waits while the user drags the view (orbit start / end). */
  hold(on) { this.holding = on; if (!on) this.held = KIT_TURN.holdAfterOrbit; }

  /** Turntable angle (rad) — for tests and the Quick Look file. */
  get turning() { return this.active && this.speed > 0; }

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

  /** Per frame (viewer.onUpdate). */
  update(dtFrame) {
    if (!this.active) return;
    // wall-clock time (the viewer caps a frame's dt at 0.1 s): the turn keeps its speed on a slow device, at most 0.25 s a frame
    const now = performance.now(), dt = this.lastT === undefined ? Math.min(0.1, dtFrame) : Math.min(0.25, Math.max(0, (now - this.lastT) / 1000));
    this.lastT = now;
    const w = (2 * Math.PI) / KIT_TURN.period;
    if (this.holding) return;
    if (this.held > 0) { this.held -= dt; return; }
    this.speed = Math.min(w, this.speed + (w / Math.max(1e-3, KIT_TURN.ramp)) * dt);
    this.angle = (this.angle + this.speed * dt) % (2 * Math.PI);
    this.#applyTurn(this.angle);
    this.viewer.requestRender();
  }

  #applyTurn(a) {
    const q = this._q.setFromAxisAngle(this._up, a), p = this.pivot;
    this.turn.quaternion.copy(q);
    this.turn.position.copy(p).sub(this._v.copy(p).applyQuaternion(q));     // T(p) · R · T(−p)
    this.turn.updateMatrix(); this.turn.updateMatrixWorld(true);
  }

  /** Labels: project, keep outside, glide, de-overlap (viewer.onRender / every frame in AR). */
  updateLabels(camera, width, height, insets = null) {
    if (!this.active || !this.labels.length) return;
    const L = KIT_LABELS, now = performance.now(), dt = Math.min(0.1, Math.max(0, (now - (this.last || now)) / 1000)); this.last = now;
    const k = 1 - Math.exp(-L.smoothing * dt);
    const left = (insets && insets.left) || 0, right = (insets && insets.right) || 0, top = (insets && insets.top) || 0;
    const c = this._v.copy(this.pivot); this.viewer.stage.localToWorld(c);
    c.project(camera);
    const cx = (c.x * 0.5 + 0.5) * width;
    const items = [];
    for (const l of this.labels) {
      const box = this._box.makeEmpty();
      for (const o of l.objects) box.expandByObject(o);
      if (box.isEmpty()) continue;
      const p = box.getCenter(this._v).project(camera);
      if (p.z > 1 || p.z < -1) { l.el.style.opacity = '0'; l.shown = false; continue; }
      const x = (p.x * 0.5 + 0.5) * width, y = (-p.y * 0.5 + 0.5) * height;
      if (!l.w) { l.w = l.label.offsetWidth || 120; l.h = l.label.offsetHeight || 24; }
      const sw = L.switchShare * width;
      if (!l.side) l.side = x < cx ? -1 : 1;
      else if (l.side < 0 && x > cx + sw) l.side = 1;
      else if (l.side > 0 && x < cx - sw) l.side = -1;
      let tx = x + l.side * (L.dx + l.w / 2), ty = y + L.dy;
      tx = Math.min(width - right - L.margin - l.w / 2, Math.max(left + L.margin + l.w / 2, tx));
      ty = Math.min(height - L.margin - l.h / 2, Math.max(top + L.margin + l.h / 2, ty));
      items.push({ l, x, y, tx, ty });
    }
    // never overlapping: top to bottom, a label that would overlap one above it is pushed down below it — first on the targets,
    // then again on the positions actually drawn (gliding labels never cross over each other)
    const sep = (list, X, Y) => {
      list.sort((a, b) => a[Y] - b[Y]);
      for (let i = 0; i < list.length; i++) {
        const a = list[i];
        for (let pass = 0; pass < 2; pass++) {
          for (let j = 0; j < i; j++) {
            const b = list[j];
            if (Math.abs(a[X] - b[X]) < (a.l.w + b.l.w) / 2 + L.gap && Math.abs(a[Y] - b[Y]) < (a.l.h + b.l.h) / 2 + L.gap) a[Y] = b[Y] + (a.l.h + b.l.h) / 2 + L.gap;
          }
        }
      }
    };
    sep(items, 'tx', 'ty');
    for (const it of items) {
      const l = it.l;
      if (Number.isNaN(l.x)) { l.x = it.tx; l.y = it.ty; } else { l.x += (it.tx - l.x) * k; l.y += (it.ty - l.y) * k; }
      it.dx_ = l.x; it.dy_ = l.y;
    }
    sep(items, 'dx_', 'dy_');
    for (const it of items) {
      const l = it.l;
      l.x = it.dx_; l.y = it.dy_;
      l.el.style.opacity = '1'; l.shown = true;
      l.dot.style.transform = `translate(${it.x}px, ${it.y}px)`; l.dot.style.left = '0'; l.dot.style.top = '0';
      l.label.style.left = `${l.x}px`; l.label.style.top = `${l.y}px`;
      const len = Math.hypot(l.x - it.x, l.y - it.y), ang = Math.atan2(l.y - it.y, l.x - it.x);
      l.line.style.width = `${len}px`;
      l.line.style.transform = `translate(${it.x}px, ${it.y - 1}px) rotate(${ang}rad)`;
    }
  }

  /** Screen rectangles of the shown labels (tests: never overlapping). */
  rects() {
    return this.labels.filter((l) => l.shown).map((l) => ({ text: l.text, x: l.x - l.w / 2, y: l.y - l.h / 2, w: l.w, h: l.h }));
  }

  // ------------------------------------------------------------------------------------------- Quick Look
  /**
   * v4.3 Quick Look: the parts needed to write the kit's turntable into the USDZ file — a pivot group put between the model root
   * and its children, its looping clip (KIT_TURN.qlSamples per turn), and label boards (both faces readable) with leaders,
   * attached to the pivot so they turn with their components. Returns { group, clip, restore } — call restore() right after the
   * exporter has read the scene.
   */
  quickLookRig(root) {
    root.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const kitBox = new THREE.Box3(), mb = new THREE.Box3(), m = new THREE.Matrix4();
    const boxOf = (objs) => {
      const b = new THREE.Box3();
      for (const o of objs) o.traverseVisible((x) => {
        if (!x.isMesh || !x.geometry || x.userData.isXray) return;
        if (!x.geometry.boundingBox) x.geometry.computeBoundingBox();
        b.union(mb.copy(x.geometry.boundingBox).applyMatrix4(m.multiplyMatrices(inv, x.matrixWorld)));
      });
      return b;
    };
    kitBox.copy(boxOf(root.children));
    const P = kitBox.getCenter(new THREE.Vector3()); P.y = 0;
    const spin = new THREE.Group(); spin.name = 'kitTurntable';
    const kids = [...root.children];
    for (const o of kids) spin.add(o);                        // local matrices unchanged (spin is identity at t = 0)
    root.add(spin);
    const boards = [];
    const Q = KIT_LABELS.ql;
    for (const l of this.labels) {
      const b = boxOf(l.objects); if (b.isEmpty()) continue;
      const top = new THREE.Vector3((b.min.x + b.max.x) / 2, b.max.y, (b.min.z + b.max.z) / 2);
      const at = top.clone().add(new THREE.Vector3(0, Q.lift + Q.h / 2, 0));
      const g = new THREE.Group(); g.name = `kitLabel_${l.group}`;
      const tex = labelTexture(l.text);
      const mat = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, roughness: 1, metalness: 0, transparent: true });
      const front = new THREE.Mesh(new THREE.PlaneGeometry(Q.w, Q.h), mat);
      const back = new THREE.Mesh(new THREE.PlaneGeometry(Q.w, Q.h), mat); back.rotation.y = Math.PI;   // readable from both sides
      const lead = new THREE.Mesh(new THREE.CylinderGeometry(Q.lead, Q.lead, Q.lift, 8).translate(0, -Q.lift / 2 - Q.h / 2, 0),
        new THREE.MeshStandardMaterial({ color: 0xff7a1a, roughness: 0.6, metalness: 0 }));
      g.add(front, back, lead);
      g.position.copy(at);
      g.rotation.y = Math.atan2(at.x - P.x, at.z - P.z);    // facing outward from the axis
      spin.add(g); boards.push(g);
    }
    const n = KIT_TURN.qlSamples, times = [], Pa = new Float32Array(3 * n), Qa = new Float32Array(4 * n);
    const q = new THREE.Quaternion(), v = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < n; i++) {
      const t = (KIT_TURN.period * i) / (n - 1), a = (2 * Math.PI * i) / (n - 1);
      times.push(+t.toFixed(4));
      q.setFromAxisAngle(up, a); v.copy(P).applyQuaternion(q).negate().add(P);   // P − R·P
      v.toArray(Pa, 3 * i); q.toArray(Qa, 4 * i);
      if (i && new THREE.Quaternion().fromArray(Qa, 4 * i - 4).dot(q) < 0) { q.set(-q.x, -q.y, -q.z, -q.w); q.toArray(Qa, 4 * i); }
    }
    const clip = new THREE.AnimationClip('kit-turn', KIT_TURN.period, [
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
