import * as THREE from 'three';
import { USDZExporter } from 'three/addons/exporters/USDZExporter.js';
import { STATE } from '../scene/Appearance.js';

/**
 * v2.9 — AR Quick Look (iPhone / iPad: Safari has no WebXR) for the UNIT installation tutorial: one USDZ file per
 * navigation position, generated in the browser from the scene the web app shows.
 *
 *  - a step: everything that moves during the step — its parts, the tools and their moving components, effects that
 *    appear — is sampled from the same tracks the web app plays (UnitRig.apply, `fps` samples per second) and written
 *    as USD time samples; Quick Look plays it in a loop at real size (1:1) on the detected floor. Work completed in
 *    earlier steps is static; parts of later steps are left out (as in the web app).
 *  - the overview: the finished unit (static); the components view: the installation kit — v4.3: turning about its central
 *    vertical axis in a loop (the web app's turntable, KitView.quickLookRig) with a label board above each main component;
 *    v4.4: the loop is the turn then the four isometric sides presented in turn (KitView.presentAngle), boards on top of
 *    each component (under it where another labelled component stands right above).
 *
 * Limits (README § AR): Quick Look is a separate system viewer — the instructions, narration, buttons and run timing
 * stay in the web page (back in Safari, NEXT STEP continues). Effects that change shape over time (a silicone bead
 * that grows, the coiling motor cable) are shown in their final shape for the whole loop; decal fading is not shown.
 */
const HIDDEN_SCALE = 1e-4;            // USD has no animated visibility here: a hidden object is scaled to (almost) nothing

export class UnitQuickLook {
  constructor({ viewer, appearance, model, rig, seq, kitView = null, fps = 10, maxCached = 3 }) {
    Object.assign(this, { viewer, appearance, model, rig, seq, kitView, fps, maxCached });
    this.cache = new Map();          // position key -> { url, size, info }
    this.url = null; this.size = 0; this.info = null;
  }

  /**
   * USDZ URL of the CURRENT position (the scene must show it: the operator opens the step first, as in the web app).
   * @param {(s: string) => void} [onStatus]
   * @param {{pos?: number}} [opts]
   */
  async prepare(onStatus, { pos = this.seq.pos } = {}) {
    if (pos !== this.seq.pos) throw new Error('open that position in the viewer first');
    const key = `pos:${pos}`;
    const hit = this.cache.get(key);
    if (hit) { Object.assign(this, hit); return hit.url; }
    onStatus && onStatus('Generating the USDZ file for AR Quick Look…');
    await new Promise((r) => setTimeout(r, 30));
    const { blob, info } = await this.#export(pos);
    const url = URL.createObjectURL(blob);
    const entry = { url, size: blob.size, info };
    this.cache.set(key, entry);
    while (this.cache.size > this.maxCached) {                 // keep memory bounded: the oldest files are released
      const [k, v] = this.cache.entries().next().value;
      URL.revokeObjectURL(v.url); this.cache.delete(k);
    }
    Object.assign(this, entry);
    return url;
  }

  /** Must be called from a user gesture (tap). Opens the URL returned by prepare() in AR Quick Look. */
  open(url = this.url, fileName = 'Mist-Fit-550-unit.usdz') {
    if (!url) throw new Error('USDZ not prepared');
    const a = document.createElement('a');
    a.rel = 'ar';
    a.href = url;
    a.download = fileName;
    a.appendChild(document.createElement('img'));             // required by Safari for rel="ar"
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  // ---------------------------------------------------------------------------------------------- export
  /** Objects of the scene that can be exported (not the x-ray copies, CAD edge lines or helpers). */
  #objects(root) {
    const out = [];
    root.traverse((o) => {
      if (o === root || o.userData.isXray || o.isLine || o.isLineSegments || o.isPoints || o.isSprite) return;
      out.push(o);
    });
    return out;
  }

  #local(o, out) {
    if (o.matrixAutoUpdate) o.updateMatrix();
    return out.copy(o.matrix);
  }

  async #export(pos) {
    const { viewer, rig, model, appearance } = this;
    const root = viewer.modelRoot;
    const objs = this.#objects(root);
    const savedVis = objs.map((o) => o.visible);
    const isStep = pos >= 0 && pos < model.stepCount;
    const rate = isStep ? model.steps[pos].rate || 1 : 1;       // v4.0: a faster step (rate) plays in real time in Quick Look too
    const stepDur = isStep ? model.steps[pos].duration || 0 : 0;
    const dur = isStep ? Math.max(0.5, stepDur / rate) : 0;
    const fps = this.fps;
    const times = [];
    if (isStep) { for (let i = 0; i * (1 / fps) < dur - 1e-6; i++) times.push(+(i / fps).toFixed(4)); times.push(+dur.toFixed(4)); }

    // ---- 1. sample every object's local transform and own visibility over the step
    const m = new THREE.Matrix4();
    const samples = new Map();                                 // object -> { mats: Float32Array(16·n), vis: Uint8Array(n) }
    const box = new THREE.Box3(), mb = new THREE.Box3();
    let minY = Infinity;
    const partVisible = this.#partVisibility();
    const measure = () => {                                    // lowest point of what is shown (keeps it on the floor)
      root.updateMatrixWorld(true);
      box.makeEmpty();
      root.traverseVisible((o) => {
        if (!o.isMesh || o.userData.isXray || !o.geometry) return;
        if (o.userData.partId !== undefined && partVisible.get(o) === false) return;
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        mb.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld);
        box.union(mb);
      });
      if (!box.isEmpty()) minY = Math.min(minY, box.min.y - root.position.y);
    };
    if (isStep) {
      const n = times.length;
      for (const o of objs) samples.set(o, { mats: new Float32Array(16 * n), vis: new Uint8Array(n) });
      times.forEach((t, i) => {
        rig.apply(pos, Math.min(stepDur, t * rate));
        for (const o of objs) {
          const s = samples.get(o);
          this.#local(o, m).toArray(s.mats, 16 * i);
          s.vis[i] = o.visible ? 1 : 0;
        }
        if (i % Math.max(1, Math.round(fps)) === 0 || i === n - 1) measure();
      });
    } else measure();

    // ---- 2. animation tracks for the objects that move or appear / disappear
    const tracks = [];
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    let animated = 0;
    const showForExport = new Set();
    for (const [o, s] of samples) {
      const n = times.length;
      let moves = false, toggles = false;
      for (let i = 1; i < n && !(moves && toggles); i++) {
        if (s.vis[i] !== s.vis[0]) toggles = true;
        if (!moves) for (let k = 0; k < 16; k++) if (Math.abs(s.mats[16 * i + k] - s.mats[k]) > 1e-7) { moves = true; break; }
      }
      if (!moves && !toggles) continue;
      if (!s.vis.some((v) => v)) continue;                     // never shown in this step
      const P = new Float32Array(3 * n), Q = new Float32Array(4 * n), S = new Float32Array(3 * n);
      for (let i = 0; i < n; i++) {
        m.fromArray(s.mats, 16 * i).decompose(p, q, sc);
        if (i && q.dot(new THREE.Quaternion(Q[4 * i - 4], Q[4 * i - 3], Q[4 * i - 2], Q[4 * i - 1])) < 0) q.set(-q.x, -q.y, -q.z, -q.w);   // shortest path
        const k = s.vis[i] ? 1 : HIDDEN_SCALE;
        p.toArray(P, 3 * i); q.toArray(Q, 4 * i); S.set([sc.x * k, sc.y * k, sc.z * k], 3 * i);
      }
      tracks.push(new THREE.VectorKeyframeTrack(`${o.uuid}.position`, times, P),
        new THREE.QuaternionKeyframeTrack(`${o.uuid}.quaternion`, times, Q),
        new THREE.VectorKeyframeTrack(`${o.uuid}.scale`, times, S));
      if (toggles) showForExport.add(o);
      animated++;
    }
    let clip = isStep && tracks.length ? new THREE.AnimationClip('step', dur, tracks) : null;
    const kit = pos === -1 && this.kitView ? this.kitView : null;   // v4.3: the parts kit turns (looping clip) and is labelled
    // check: every part that moves in the step ends at its installed CAD pose — its geometry centre at the last sample
    // equals the CAD position (a fastener may end turned about its own axis: the same shape, the same place)
    const cad = new Map([...rig.parts.values()].map((x) => [x.obj, x.L0]));
    let parts = 0, atCad = 0;
    const c = new THREE.Vector3(), c0 = new THREE.Vector3(), rel = new THREE.Matrix4();
    root.updateMatrixWorld(true);
    for (const [o, s] of samples) {
      const L0 = cad.get(o); if (!L0 || !tracks.some((tr) => tr.name === `${o.uuid}.position`)) continue;
      const mesh = o.isMesh ? o : o.getObjectByProperty('isMesh', true);
      if (!mesh || !mesh.geometry) continue;
      parts++;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      mesh.geometry.boundingBox.getCenter(c);
      if (mesh !== o) c.applyMatrix4(rel.copy(o.matrixWorld).invert().multiply(mesh.matrixWorld));
      c0.copy(c).applyMatrix4(L0);
      c.applyMatrix4(m.fromArray(s.mats, 16 * (times.length - 1)));
      if (c.distanceTo(c0) < 1e-4) atCad++;                    // 0.1 mm
    }

    // ---- 3. export: the step's final state for everything static; parts of later steps (ghost / hidden) left out
    if (isStep) rig.apply(pos, stepDur);
    const lift = Number.isFinite(minY) ? Math.max(0, -minY) : 0;
    const savedY = root.position.y;
    const exporter = new USDZExporter();
    let parsing, kitInfo = null;
    try {
      const buf = await appearance.withBaseMaterials(() => {
        for (const [o, vis] of partVisible) o.visible = vis;
        for (const o of showForExport) o.visible = true;
        root.position.y = lift;
        root.updateMatrixWorld(true);
        const kr = kit ? kit.quickLookRig(root) : null;
        if (kr) { clip = kr.clip; kitInfo = { period: clip.duration, samples: clip.tracks[0].times.length, labels: kr.boards }; }
        // the scene is read synchronously when parseAsync starts (before its first await): restore right after
        try {
          parsing = exporter.parseAsync(root, { quickLookCompatible: true, includeAnchoringProperties: true, ar: { anchoring: { type: 'plane' }, planeAnchoring: { alignment: 'horizontal' } },   // v4.2: ARKit plane anchoring (explicit)
            animations: clip ? [clip] : [], animationFrameRate: 30, onlyVisible: true });
        } finally { if (kr) kr.restore(); }
        root.position.y = savedY;
        objs.forEach((o, i) => { o.visible = savedVis[i]; });
        return parsing;
      });
      const blob = new Blob([buf], { type: 'model/vnd.usdz+zip' });
      return { blob, info: { pos, duration: kitInfo ? kitInfo.period : dur, samples: times.length, animated, tracks: tracks.length, lift, parts, partsAtCad: atCad, kit: kitInfo } };
    } finally {
      root.position.y = savedY;
      objs.forEach((o, i) => { o.visible = savedVis[i]; });
      if (isStep) rig.apply(pos, Math.min(this.seq.t, stepDur));    // back to what the viewer shows
      root.updateMatrixWorld(true);
      viewer.requestRender();
    }
  }

  /**
   * Part meshes → shown in the file? A part the viewer hides (a later step, packed separately, removed again) is left
   * out; x-ray or isolate ghosting is a viewing aid only, so those parts are exported solid.
   */
  #partVisibility() {
    const out = new Map();
    for (const [id, meshes] of this.appearance.meshesByPart) {
      const show = this.appearance.state.get(id) !== STATE.HIDDEN;
      for (const mesh of meshes) { mesh.userData.partId = id; out.set(mesh, show); }
    }
    return out;
  }
}
