import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ShapeKit, flatten } from './Shapes.js';
import { applyToolColourFixes } from '../unit/toolFixes.js';   // v4.4
import { esc } from '../ui/text.js';
import { HardwareCatalog, NOT_PROVIDED } from '../unit/Hardware.js';
import { sectionOf, workAreaNarration } from './narration.js';

/**
 * WorkArea — v3.0 digital work area of the Mist-Fit 550 assembly bench (WORK AREA in the top bar; "Before you start" of the
 * unit installation).
 *
 * A 3D scene built from assets/workarea/workarea.json (pipeline/workarea/build_workarea.py, modelled from the six bench
 * photographs): the bench, the pegboard, the hardware bins, the tools at their places (the tutorial's own tool models where
 * they exist, simple shapes otherwise), labels, documents, storage — and the clip-nut preparation tray with the unit's real
 * clip-nut geometry, separated by the step that installs them. Its own renderer and canvas: the assembly viewer is suspended
 * while it is open and nothing of the assembly state changes.
 *
 * Guided tour: overview → each station (its tools and hardware highlighted one by one, with name, location, purpose,
 * steps and purchasing data) → clip-nut preparation → review. Play / pause / resume / replay, previous / next station,
 * overview, exit; the user can orbit, zoom and click any object at any time (that pauses the tour). "Highlight a step"
 * marks the tools and hardware of one installation step; a step chip in the info panel opens that step.
 */
const ACCENT = new THREE.Color('#ff7a1a');
const ease = (u) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);
const DEG = Math.PI / 180;

export class WorkArea {
  constructor({ root, els, base = 'assets/', catalog = null, onGoToStep = null, onStart = null, onClose = null, narrator = null, perf = null }) {
    Object.assign(this, { root, els, base, catalog, onGoToStep, onStart, onClose, narrator });
    // v3.2: the performance profile of the app (perf/Profiles.js): resolution, MSAA, and shadows on the 'high' profile only
    this.perf = perf || {};
    this.quality = this.perf.model || 'high';
    this.narrSection = null;          // v3.1: section whose narration was started (one narration per section, never per loop)
    this.isOpen = false;
    this.ready = null;
    this.stage = 0;
    this.playing = false;
    this.stageT = 0;
    this.highlighted = new Set();
    this.stepFilter = null;
  }

  // ------------------------------------------------------------------ lifecycle
  /** Open the work area: 'overview' (default), 'prep' (clip-nut preparation), a station id, or { step: k } (highlight). */
  async open(start = 'overview', { play = true, step = null } = {}) {
    this.root.hidden = false;
    document.documentElement.classList.add('workarea-open');
    this.isOpen = true;
    if (!this.ready) this.ready = this.#init();
    try { await this.ready; } catch (err) { this.els.info.innerHTML = `<p class="wa-err">The work area could not be loaded: ${esc(err.message)}</p>`; throw err; }
    this.#resize();
    this.clock.getDelta();
    this.renderer.setAnimationLoop(() => this.#tick());
    const k = start === 'prep' ? this.stages.findIndex((s) => s.type === 'prep')
      : start === 'review' ? this.stages.length - 1
        : this.stages.findIndex((s) => s.type === 'station' && s.station.id === start);
    // v3.1: every entry glides into its first view from the wider entry pose (the WorkAreaPerspective reference for the overview)
    const ent = this.data.overview.enter;
    if (ent) { this.camera.position.fromArray(ent.position); this.controls.target.fromArray(this.data.overview.target); this.controls.update(); }
    this.narrSection = null;
    this.#go(k >= 0 ? k : 0, { instant: false, dur: ent ? ent.dur : 1.4 });
    this.setPlaying(play);
    // v3.1: a step filter only when one is asked for — clearing it re-places the camera at once, which would cut the entry glide
    if (step) this.#setStepFilter(step); else { this.stepFilter = null; this.#renderInfo(); }
    this.els.stepSel.value = step ? String(step) : '';
    setTimeout(() => this.els.play.focus(), 50);
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.setPlaying(false);
    if (this.narrator) this.narrator.stop();          // v3.1: the section narration ends with the work area
    this.narrSection = null;
    if (this.renderer) this.renderer.setAnimationLoop(null);
    this.root.hidden = true;
    document.documentElement.classList.remove('workarea-open');
    if (this.onClose) this.onClose();
  }

  async #init() {
    const r = await fetch(this.base + 'workarea/workarea.json');
    if (!r.ok) throw new Error(`workarea.json: HTTP ${r.status}`);
    this.data = await r.json();
    if (!this.catalog) this.catalog = await HardwareCatalog.load(this.base + 'unit/');
    const canvas = this.els.canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: this.perf.antialias ?? true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(this.perf.pixelRatioMax ?? 2, window.devicePixelRatio || 1));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.0;
    this.shadows = this.quality === 'high';
    if (this.shadows) { this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap; }
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#1b2129');
    // v3.2: soft image-based reflections for the metal tools (chrome wrenches, sockets), generated once — not on the Raspberry Pi 4
    if (this.quality !== 'low') {
      const pm = new THREE.PMREMGenerator(this.renderer);
      this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose();
      this.scene.environmentIntensity = 0.32;
    }
    this.kit = new ShapeKit({ anisotropy: Math.min(this.quality === 'high' ? 8 : 2, this.renderer.capabilities.getMaxAnisotropy()),
      detail: this.quality === 'high' ? 1 : this.quality === 'balanced' ? 0.6 : 0.45 });
    this.camera = new THREE.PerspectiveCamera(this.data.overview.fov || 40, 1, 0.02, 60);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true; this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 0.25; this.controls.maxDistance = 9;
    this.controls.maxPolarAngle = Math.PI * 0.53;
    // v3.1: the camera stays in front of the wall behind the bench (it can never pass through the bench, the pegboard or the wall)
    this.controls.minAzimuthAngle = -Math.PI * 0.47; this.controls.maxAzimuthAngle = Math.PI * 0.47;
    this.controls.addEventListener('start', () => { this.tween = null; this.autoPose = false; if (this.playing) this.setPlaying(false); });
    this.clock = new THREE.Clock();
    this.#lights();
    await this.#build();
    this.#buildStages();
    this.#wireUI();
    const ro = new ResizeObserver(() => this.#resize()); ro.observe(this.root); ro.observe(this.els.canvas.parentElement);   // v3.1: the view itself too (info panel)
    const o = this.#overviewPose();
    this.camera.position.fromArray(o.position); this.controls.target.fromArray(o.target); this.controls.update();
    this.#wireVoice();
  }

  /**
   * v3.1: the overview camera = the WorkAreaPerspective reference (position / target recovered from the screenshot, 40° vertical
   * field of view). Narrower views than the reference (aspect < its 2.05) step back along the same line so the whole bench stays in.
   */
  #overviewPose() {
    const o = this.data.overview;
    const r = this.els.canvas.parentElement.getBoundingClientRect();
    const aspect = r.width && r.height ? r.width / r.height : (o.refAspect || 2);
    const k = Math.max(1, Math.min(1.8, 1.37 / aspect));
    const T = new THREE.Vector3().fromArray(o.target), P = new THREE.Vector3().fromArray(o.position);
    return { target: o.target, position: T.clone().addScaledVector(P.sub(T), k).toArray() };
  }

  #lights() {
    // v3.2: lit like the photographs — shop ceiling light from the front, the warm LED strip under the top shelf washing the
    // top of the backboard, soft reflections from the environment; the key light casts shadows on the 'high' profile
    const s = this.scene, L = this.data.lighting || {};
    s.add(new THREE.HemisphereLight(0xf4f6f8, 0x55585c, L.hemi ?? 0.75));
    const key = new THREE.DirectionalLight(0xfff6ea, L.key ?? 1.6); key.position.set(0.8, 4.2, 3.6); s.add(key); s.add(key.target);
    if (this.shadows) {
      key.castShadow = true; key.shadow.mapSize.set(2048, 2048);
      Object.assign(key.shadow.camera, { left: -2.4, right: 2.4, top: 2.0, bottom: -2.0, near: 1.5, far: 9 });
      key.target.position.set(0, 1.0, 0); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.015;
    }
    const fill = new THREE.DirectionalLight(0xdfe8ff, L.fill ?? 0.45); fill.position.set(-3, 2, 2.5); s.add(fill);
    for (const x of (L.ledX || [-1.25, 0, 1.25])) {                // LED strip under the shelf: warm, short reach
      const led = new THREE.PointLight(0xffd8a0, L.led ?? 1.5, 1.9, 1.7); led.position.set(x, (L.ledY ?? 2.0), (L.ledZ ?? -0.18)); s.add(led);
    }
    const env = this.data.room || {};
    const floor = this.kit.mesh({ shape: 'plane', size: [14, 10], pos: [0, 0, 0], rot: [-90, 0, 0], color: '#a3a5a4', rough: 0.92, tex: { k: 'concrete', tile: [2.5, 2.5] } });
    floor.raycast = () => {}; floor.receiveShadow = this.shadows; s.add(floor);
    const wall = this.kit.mesh({ shape: 'plane', size: [14, 4.5], pos: [0, 2.25, env.wallZ ?? -0.75], color: '#e4e6e5', rough: 0.95, tex: { k: 'block', tile: [0.8, 0.8] } });
    wall.raycast = () => {}; wall.receiveShadow = this.shadows; s.add(wall);
  }

  // ------------------------------------------------------------------ scene
  async #build() {
    const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
    const toolIds = new Set(); let needUnit = false;
    for (const o of this.data.objects) for (const p of o.prims) { if (p.shape === 'tool') toolIds.add(p.tool); if (p.shape === 'part') needUnit = true; }
    const tools = {};
    // v3.2: the work area's light copies of the tutorial tools (tools/workarea-models.mjs: simplified, bench drills without
    // socket and in the photographed colours); the tutorial's own model if a copy is missing
    await Promise.all([...toolIds].map(async (id) => {
      for (const dir of ['workarea/tools', 'unit/tools']) {
        try { tools[id] = (await loader.loadAsync(`${this.base}${dir}/${id}.glb`)).scene; applyToolColourFixes(tools[id], id); return; } catch { tools[id] = null; }
      }
    }));
    let unitNodes = null;
    if (needUnit) {
      try {
        const a = await (await fetch(`${this.base}unit/assembly.json`)).json();
        const g = await loader.loadAsync(`${this.base}unit/${a.meta.glb}`);
        g.scene.updateMatrixWorld(true);
        unitNodes = new Map(); g.scene.traverse((x) => { if (x.userData && x.userData.nid) unitNodes.set(x.userData.nid, x); });
      } catch { unitNodes = null; }
    }
    this.objects = new Map();
    this.pickables = [];
    for (const o of this.data.objects) {
      const g = new THREE.Group(); g.name = o.id; g.userData.wa = o;
      for (const p of o.prims) {
        let m = this.kit.mesh(p);                         // v3.2: boxes, cylinders, prisms, lathes, coils, tubes, bins, artwork
        if (m) { g.add(m); continue; }
        if (p.shape === 'plane') m = new THREE.Mesh(new THREE.PlaneGeometry(...p.size), this.#planeMat(p));
        else if (p.shape === 'helix') m = this.#helix(p, this.kit.material(p));
        else if (p.shape === 'tool') {
          const src = tools[p.tool]; if (!src) continue;
          if (!src.userData.flat) { tools[p.tool] = flatten(src); tools[p.tool].userData.flat = true; }   // v3.2: one mesh per material
          m = tools[p.tool].clone(true); m.scale.setScalar(p.scale || 1);
          if (p.fit) { const f = this.#fitTool(m, p); g.add(f); continue; }
        } else if (p.shape === 'part' && unitNodes) {
          m = new THREE.Group();
          const parts = p.nodes.map((n) => unitNodes.get(n)).filter(Boolean);
          const box = new THREE.Box3(); for (const x of parts) box.expandByObject(x);
          const c = box.getCenter(new THREE.Vector3());
          for (const x of parts) x.traverse((q) => { if (q.isMesh) { const k = new THREE.Mesh(q.geometry, q.material); k.matrixAutoUpdate = false; k.matrix.copy(q.matrixWorld).premultiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z)); m.add(k); } });
          m.scale.setScalar(p.scale || 1);
        }
        if (!m) continue;
        if (p.pos) m.position.fromArray(p.pos);
        if (p.rot) m.rotation.set(p.rot[0] * DEG, p.rot[1] * DEG, p.rot[2] * DEG, p.order || 'XYZ');
        g.add(m);
      }
      this.kit.merge(g);
      g.traverse((x) => {
        if (!x.isMesh) return;
        x.userData.waId = o.id; this.pickables.push(x);
        if (this.shadows) { x.receiveShadow = true; x.castShadow = !x.userData.decal; }
      });
      this.scene.add(g);
      this.objects.set(o.id, { o, g, mats: null });
    }
  }

  /**
   * Place a tool model by its own shape: 'board' = hung flat on the pegboard (thinnest axis along the board normal, longest axis
   * `angle` degrees from vertical), 'bench' = lying flat on the bench (longest axis `angle` degrees about the vertical); the
   * centre of its bounding box goes to `pos`.
   */
  #fitTool(m, p) {
    const box = new THREE.Box3().setFromObject(m); const c = box.getCenter(new THREE.Vector3()); const e = box.getSize(new THREE.Vector3());
    const ax = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
    const ord = [0, 1, 2].sort((a, b) => e.getComponent(b) - e.getComponent(a));        // long, mid, thin
    const a = (p.angle || 0) * DEG;
    let L, N;
    if (p.fit === 'board') { L = new THREE.Vector3(Math.sin(a), Math.cos(a), 0); N = new THREE.Vector3(0, 0, 1); }
    else { L = new THREE.Vector3(Math.cos(a), 0, -Math.sin(a)); N = new THREE.Vector3(0, 1, 0); }
    const Mw = N.clone().cross(L);                                                      // the remaining world axis
    // local basis (long, mid, thin) → world (L, Mw, N), kept right-handed
    const lb = new THREE.Matrix4().makeBasis(ax[ord[0]], ax[ord[1]], ax[ord[2]]);
    if (lb.determinant() < 0) Mw.negate();
    if (p.flip) { L.negate(); Mw.negate(); }
    const wb = new THREE.Matrix4().makeBasis(L, Mw, N);
    const R = wb.multiply(lb.clone().transpose());
    const holder = new THREE.Group();
    m.position.copy(c).negate();                       // the model centred in the holder
    const turn = new THREE.Group(); turn.quaternion.setFromRotationMatrix(R); turn.add(m);
    holder.add(turn); holder.position.fromArray(p.pos);
    return holder;
  }

  #planeMat(p) {
    if (!p.text) return new THREE.MeshStandardMaterial({ color: p.color, roughness: 0.85, side: THREE.DoubleSide });
    const W = 256, H = Math.max(32, Math.round(256 * p.size[1] / p.size[0]));
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const c = cv.getContext('2d');
    c.fillStyle = p.color; c.fillRect(0, 0, W, H);
    c.fillStyle = p.ink || '#22272e';
    const n = p.text.length, fs = Math.min(H / (n + 0.6), W / 7.5);
    c.font = `600 ${fs}px system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
    p.text.forEach((t, i) => c.fillText(t, W / 2, H / 2 + (i - (n - 1) / 2) * fs * 1.12));
    if (!p.ink) { c.fillStyle = 'rgba(40,46,54,.22)'; for (let y = H / 2 + n * fs * 0.62; y < H - 6; y += fs * 0.42) c.fillRect(W * 0.14, y, W * 0.72, Math.max(1, fs * 0.08)); }
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, side: THREE.DoubleSide });
  }

  #helix(p, material) {
    const a = new THREE.Vector3().fromArray(p.a), b = new THREE.Vector3().fromArray(p.b);
    const d = b.clone().sub(a), L = d.length(); d.normalize();
    const u = new THREE.Vector3(0, 1, 0).cross(d).normalize(); if (u.lengthSq() < 1e-6) u.set(1, 0, 0);
    const v = d.clone().cross(u);
    const pts = []; const N = p.turns * 16;
    for (let i = 0; i <= N; i++) { const t = i / N, ang = t * p.turns * 2 * Math.PI; pts.push(a.clone().addScaledVector(d, t * L).addScaledVector(u, Math.cos(ang) * p.radius).addScaledVector(v, Math.sin(ang) * p.radius)); }
    return new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), N * 2, p.tube, 6, false), material);
  }

  // ------------------------------------------------------------------ highlight
  #setHighlight(ids, focus = null) {
    const want = new Map();
    for (const id of ids) if (this.objects.get(id)?.o.kind === 'prep') want.set(id, 0.12);   // station: named by its labels, not tinted
    if (focus) for (const id of [].concat(focus)) want.set(id, 0.38);
    for (const [id, e] of this.objects) {
      const level = want.get(id) || 0;
      if (level === (e.level || 0)) continue;
      if (!e.mats) {                                     // own materials on first highlight (shared caches stay untouched)
        e.mats = [];
        e.g.traverse((x) => {
          if (!x.isMesh) return;
          const ms = Array.isArray(x.material) ? x.material : [x.material];
          const own = ms.map((m) => { const c = m.clone(); e.mats.push({ m: c, em: c.emissive ? c.emissive.clone() : null, ei: c.emissiveIntensity }); return c; });
          x.material = Array.isArray(x.material) ? own : own[0];
        });
      }
      for (const { m, em, ei } of e.mats) {
        if (!m.emissive) continue;
        if (level) { m.emissive.copy(ACCENT); m.emissiveIntensity = level; } else { m.emissive.copy(em); m.emissiveIntensity = ei; }
      }
      e.level = level;
    }
    this.highlighted = new Set(want.keys());
    this.focusIds = focus ? [].concat(focus) : [];
  }

  // ------------------------------------------------------------------ tour
  #buildStages() {
    const D = this.data;
    const st = [{ type: 'overview', dur: 6 }];
    for (const s of D.stations) {
      st.push({ type: 'station', station: s, dur: 4.5 });
      const items = s.objects.map((id) => this.objects.get(id).o).filter((o) => ['tool', 'hardware', 'label', 'consumable', 'prep'].includes(o.kind) && o.id !== 'clip-nut-prep');
      for (const o of items) st.push({ type: 'item', station: s, object: o, dur: 3.6 });
      if (s.id === D.prep.station) st.push({ type: 'prep', station: s, dur: 8 });
    }
    st.push({ type: 'review', dur: 6 });
    this.stages = st;
  }

  #camFor(stage) {
    const D = this.data;
    if (stage.type === 'overview' || stage.type === 'review') return this.#overviewPose();
    if (stage.type === 'station') return stage.station.camera;
    const id = stage.type === 'prep' ? D.prep.object : stage.object.id;
    const g = this.objects.get(id).g;
    const box = new THREE.Box3().setFromObject(g); const c = box.getCenter(new THREE.Vector3()); const size = box.getSize(new THREE.Vector3()).length();
    const r = stage.type === 'prep' ? 0.62 : Math.max(0.35, Math.min(1.6, size * 1.25 + 0.25));
    const sc = stage.station.camera;
    const dir = new THREE.Vector3().fromArray(sc.position).sub(new THREE.Vector3().fromArray(sc.target)).normalize();
    if (stage.type === 'prep') dir.set(0.05, 1.1, 0.75).normalize();
    return { target: c.toArray(), position: c.clone().addScaledVector(dir, r).toArray() };
  }

  #go(k, { instant = false, dur = 1.4 } = {}) {
    k = Math.max(0, Math.min(this.stages.length - 1, k));
    this.stage = k; this.stageT = 0;
    const s = this.stages[k];
    const cam = this.#camFor(s);
    const to = { p: new THREE.Vector3().fromArray(cam.position), t: new THREE.Vector3().fromArray(cam.target) };
    if (instant) { this.camera.position.copy(to.p); this.controls.target.copy(to.t); this.tween = null; }
    else this.tween = { fromP: this.camera.position.clone(), fromT: this.controls.target.clone(), toP: to.p, toT: to.t, u: 0, dur };
    this.autoPose = true;                    // the camera is ours until the user orbits / zooms (see #resize)
    this.#narrate(s);
    if (s.type === 'station') this.#setHighlight(s.station.objects, null);
    else if (s.type === 'item') this.#setHighlight(s.station.objects, s.object.id);
    else if (s.type === 'prep') { this.#setHighlight([], null); this.focusIds = [this.data.prep.object]; }   // the clip nuts in their own colour
    else this.#setHighlight(this.stepFilter ? this.#stepObjects(this.stepFilter) : [], null);
    this.#renderInfo();
    this.#renderNav();
  }

  // ------------------------------------------------------------------ v3.1 narration (one per section)
  /** Start the narration of the stage's section when the section changes (items keep their station's narration). */
  #narrate(stage, { force = false } = {}) {
    if (!this.narrator || !this.isOpen) return;
    const sec = sectionOf(stage);
    if (!force && sec === this.narrSection) return;
    this.narrSection = sec;
    const n = this.narrScript && this.narrScript.find((x) => x.section === sec);
    if (!n) { this.narrator.stop(); return; }
    this.narrator.load(`wa:${n.key}`, n.text, { key: n.key, autoplay: true });     // load() stops the previous narration first
  }

  get narrationBusy() { return !!this.narrator && ['speaking', 'loading'].includes(this.narrator.status); }

  #wireVoice() {
    this.narrScript = workAreaNarration(this.data);
    const E = this.els, N = this.narrator;
    if (!E.voice || !N) { if (E.voice) E.voice.hidden = true; return; }
    const sync = () => {
      const st = N.status;
      E.voice.dataset.status = st;
      const paused = st === 'paused' || st === 'idle' || st === 'ended' || st === 'blocked';
      E.voicePlay.querySelector('use').setAttribute('href', paused ? '#i-play' : '#i-pause');
      E.voiceLabel.textContent = st === 'ended' ? 'Play' : paused ? (st === 'paused' ? 'Resume' : 'Play') : 'Pause';
      E.voicePlay.disabled = N.muted || st === 'unsupported';
      E.voiceMute.setAttribute('aria-pressed', String(N.muted));
      E.voiceMute.querySelector('use').setAttribute('href', N.muted ? '#i-volume-off' : '#i-volume');
      E.voiceMuteLabel.textContent = N.muted ? 'Unmute' : 'Mute';
      E.voiceVol.value = String(Math.round(N.volume * 100));
    };
    N.addEventListener('state', sync); sync();
    E.voicePlay.addEventListener('click', () => {
      const st = N.status;
      if (st === 'speaking' || st === 'loading') N.pause();
      else if (st === 'paused') N.resume();
      else N.replay();
    });
    E.voiceReplay.addEventListener('click', () => { if (N.muted) N.setMuted(false); N.replay(); });
    E.voiceMute.addEventListener('click', () => N.setMuted(!N.muted));
    E.voiceVol.addEventListener('input', () => N.setVolume(Number(E.voiceVol.value) / 100));
  }

  setPlaying(on) {
    // v3.1: pausing the tour pauses its voice too; resuming the tour resumes it (the voice controls work on their own as well)
    if (this.narrator && this.isOpen && !!on !== this.playing) {
      if (!on && this.narrationBusy) { this.narrator.pause(); this.voicePausedByTour = true; }
      else if (on && this.voicePausedByTour && this.narrator.status === 'paused') this.narrator.resume();
      if (on) this.voicePausedByTour = false;
    }
    this.playing = !!on;
    this.els.play.setAttribute('aria-pressed', String(this.playing));
    this.els.playLabel.textContent = this.playing ? 'Pause' : (this.stage > 0 || this.stageT > 0 ? 'Resume' : 'Play');
    this.els.play.querySelector('use').setAttribute('href', this.playing ? '#i-pause' : '#i-play');
    this.root.dataset.playing = String(this.playing);
  }

  #stationIndex(dir) {
    const cur = this.stage;
    if (dir > 0) { for (let k = cur + 1; k < this.stages.length; k++) if (['station', 'review', 'prep'].includes(this.stages[k].type)) return k; return this.stages.length - 1; }
    for (let k = cur - 1; k >= 0; k--) if (['station', 'overview', 'prep'].includes(this.stages[k].type) && k < cur) {
      // from an item of a station, "previous" goes to the start of that station first
      return k;
    }
    return 0;
  }

  #tick() {
    const dt = Math.min(0.1, this.clock.getDelta());
    if (this.tween) {
      const tw = this.tween; tw.u = Math.min(1, tw.u + dt / tw.dur); const e = ease(tw.u);
      this.camera.position.lerpVectors(tw.fromP, tw.toP, e); this.controls.target.lerpVectors(tw.fromT, tw.toT, e);
      if (tw.u >= 1) this.tween = null;
    }
    if (this.playing && !this.tween) {
      this.stageT += dt;
      if (this.stageT >= this.stages[this.stage].dur) {
        const next = this.stages[this.stage + 1];
        // v3.1: the tour waits for the section's narration before it moves to another section (no voice is cut off)
        const wait = next && sectionOf(next) !== this.narrSection && this.narrationBusy;
        if (!wait) { if (this.stage < this.stages.length - 1) this.#go(this.stage + 1); else this.setPlaying(false); }
      }
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.#updateTags();
  }

  #resize() {
    if (!this.renderer) return;
    const r = this.els.canvas.parentElement.getBoundingClientRect();
    if (!r.width || !r.height) return;
    this.renderer.setSize(r.width, r.height, false);
    this.camera.aspect = r.width / r.height; this.camera.updateProjectionMatrix();
    // v3.1: the overview distance depends on the view's shape — when the layout settles (info panel, rotation, window), re-aim the
    // overview / review pose, unless the user has taken the camera
    const s = this.stages && this.stages[this.stage];
    if (this.autoPose && s && (s.type === 'overview' || s.type === 'review')) {
      const p = new THREE.Vector3().fromArray(this.#overviewPose().position);
      if (this.tween) this.tween.toP = p; else { this.camera.position.copy(p); this.controls.update(); }
    }
  }

  // ------------------------------------------------------------------ labels over the 3D view
  #updateTags() {
    const ids = this.focusIds && this.focusIds.length ? this.focusIds : (this.stages[this.stage].type === 'station' ? this.stages[this.stage].station.objects.filter((id) => this.objects.get(id).o.kind !== 'fixture') : []);
    const layer = this.els.tags;
    if (layer.dataset.ids !== ids.join(',')) {
      layer.dataset.ids = ids.join(',');
      layer.innerHTML = ids.map((id) => `<span class="wa-tag${this.focusIds.includes(id) ? ' is-focus' : ''}" data-id="${esc(id)}">${esc(this.#short(this.objects.get(id).o))}</span>`).join('');
    }
    const r = this.els.canvas.getBoundingClientRect();
    const v = new THREE.Vector3();
    for (const el of layer.children) {
      const e = this.objects.get(el.dataset.id); if (!e) continue;
      if (!e.anchor) { const b = new THREE.Box3().setFromObject(e.g); e.anchor = new THREE.Vector3((b.min.x + b.max.x) / 2, b.max.y, (b.min.z + b.max.z) / 2); }
      v.copy(e.anchor).project(this.camera);
      const vis = v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05;
      el.style.display = vis ? '' : 'none';
      if (vis) el.style.transform = `translate(${((v.x + 1) / 2) * r.width}px, ${((1 - v.y) / 2) * r.height}px) translate(-50%, -115%)`;
    }
  }

  #short(o) { return o.name.replace(/\s*\(.*?\)\s*$/, ''); }

  // ------------------------------------------------------------------ info panel
  #hwLine(id, qty = null) {
    const it = this.catalog.items.get(id); if (!it) return '';
    const b = HardwareCatalog.buy(it);
    return `<li class="wa-hw"><img src="${esc(this.base.replace(/assets\/$/, '') + it.image)}" alt=""><span><b>${esc(it.name)}</b>`
      + `<em>${qty != null ? `${qty} for this step · ` : `${it.quantityPerUnit} per unit · `}steps ${it.relatedSteps.join(', ') || '—'}</em>`
      + `<em>Supplier: ${b.provided ? `${esc(b.supplier)}${b.number != null ? ` #${esc(b.number)}` : ''}` : NOT_PROVIDED} · Vendor P/N: ${b.provided ? `<span class="mono">${esc(b.pn)}</span>` : NOT_PROVIDED}</em></span></li>`;
  }

  #stepChips(steps) {
    return steps.length ? steps.map((k) => `<button type="button" class="wa-step" data-step="${k}" title="${esc(this.data.steps[k - 1].title)}">${k}</button>`).join('') : '<span class="muted">none</span>';
  }

  #renderInfo() {
    const s = this.stages[this.stage], D = this.data, el = this.els.info;
    let h = '';
    if (s.type === 'overview' || s.type === 'review') {
      h = `<p class="wa-kicker">${s.type === 'overview' ? 'Work area overview' : 'Review'}</p><h3>${s.type === 'overview' ? 'MF-550 assembly bench' : 'Ready to assemble'}</h3>`
        + `<p>${s.type === 'overview' ? 'The bench as photographed, from left to right: power tools, hardware bins, hand tools on the pegboard, labels and documents, sealing and finishing; packaging above and motor stock below.' : `Tools at their places, the hardware within reach and the ${D.prep.total} clip nuts counted out together for step ${[...new Set(D.prep.groups.map((g) => g.step))].join(', ')}. Start the unit installation when you are ready.`}</p>`
        + `<ul class="wa-stations">${D.stations.map((x) => `<li><button type="button" class="wa-link" data-station="${esc(x.id)}">${esc(x.name)}</button></li>`).join('')}</ul>`
        + (s.type === 'review' ? '<button type="button" class="btn btn-accent wa-start" id="wa-start">Start the unit installation</button>' : '');
    } else if (s.type === 'station') {
      const st = s.station;
      const tl = st.tools.map((id) => D.tools.find((t) => t.id === id)).filter(Boolean);
      h = `<p class="wa-kicker">Station ${D.stations.indexOf(st) + 1} of ${D.stations.length}</p><h3>${esc(st.name)}</h3><p>${esc(st.summary)}</p>`
        + (tl.length ? `<h4>Tools</h4><ul class="wa-list">${tl.map((t) => `<li><b>${esc(t.name)}</b> <span class="wa-steps">${this.#stepChips(t.steps)}</span></li>`).join('')}</ul>` : '')
        + (st.hardware.length ? `<h4>Hardware kept here</h4><ul class="wa-hwlist">${st.hardware.slice(0, 40).map((id) => this.#hwLine(id)).join('')}</ul>` : '');
    } else if (s.type === 'item') {
      const o = s.object, i = o.info || {};
      const t = i.tool ? D.tools.find((x) => x.id === i.tool) : null;
      const kind = { tool: 'Tool', hardware: 'Hardware', label: 'Labels', consumable: 'Consumable', prep: 'Preparation', fixture: 'Fixture', document: 'Documents', storage: 'Storage', ppe: 'Protective equipment' }[o.kind] || o.kind;
      h = `<p class="wa-kicker">${esc(s.station.name)} · ${esc(kind)}</p><h3>${esc(o.name)}</h3>`
        + (t ? `<dl class="wa-dl"><dt>Purpose</dt><dd>${esc(t.purpose)}</dd><dt>Location</dt><dd>${esc(s.station.name)}</dd><dt>Steps</dt><dd class="wa-steps">${this.#stepChips(t.steps)}</dd></dl>` : `<dl class="wa-dl"><dt>Location</dt><dd>${esc(s.station.name)}</dd></dl>`)
        + (i.hardware && i.hardware.length ? `<h4>Related hardware</h4><ul class="wa-hwlist">${i.hardware.map((id) => this.#hwLine(id)).join('')}</ul>` : '')
        + (i.note ? `<p class="wa-note">${i.identify === false ? '<b>To confirm:</b> ' : ''}${esc(i.note)}</p>` : '');
    } else if (s.type === 'prep') {
      const p = D.prep, it = this.catalog.items.get(p.item), b = HardwareCatalog.buy(it);
      h = `<p class="wa-kicker">Before you start · preparation</p><h3>Clip nuts: ${p.total} per unit</h3>`
        + `<p>Count out the ${p.total} clip nuts of one unit and keep them together in one place. This only prepares them — all of them are installed together in step ${[...new Set(p.groups.map((g) => g.step))].join(', ')}, before the rest of the assembly.</p>`
        + `<ol class="wa-prep">${p.groups.map((g) => `<li><span class="wa-prep-n">${g.qty}</span><span><b>${esc(g.location || `Step ${g.step}`)}</b> — step ${g.step}: ${esc(g.title)}</span><button type="button" class="wa-step" data-step="${g.step}">Go</button></li>`).join('')}</ol>`
        + `<ul class="wa-hwlist">${this.#hwLine('clip-nut')}</ul>`
        + `<p class="wa-note">Supplier ${b.provided ? `${esc(b.supplier)} #${esc(b.number)} · vendor P/N <span class="mono">${esc(b.pn)}</span>` : NOT_PROVIDED}. The tray is a preparation layout shown for this bench; it is not in the photographs.</p>`;
    }
    if (this.stepFilter) {
      const st = D.steps[this.stepFilter - 1];
      h += `<div class="wa-filter"><h4>Step ${st.step}: ${esc(st.title)}</h4>`
        + (st.tools.length ? `<p><b>Tools:</b> ${st.tools.map((id) => esc(D.tools.find((t) => t.id === id)?.name || id)).join(' · ')}</p>` : '<p><b>Tools:</b> none</p>')
        + (st.hardware.length ? `<ul class="wa-hwlist">${[...new Set(st.hardware)].map((id) => this.#hwLine(id, this.catalog.steps[st.step - 1].items.filter((x) => x.id === id).reduce((n, x) => n + x.qty, 0))).join('')}</ul>` : '<p><b>Hardware:</b> none</p>')
        + '</div>';
    }
    el.innerHTML = h;
  }

  #renderNav() {
    const s = this.stages[this.stage];
    const sid = s.station ? s.station.id : s.type;
    for (const b of this.els.stations.querySelectorAll('[data-station]')) b.classList.toggle('is-on', b.dataset.station === sid);
    this.els.progress.style.width = `${(this.stage / (this.stages.length - 1)) * 100}%`;
    this.els.prev.disabled = this.stage === 0;
    this.els.next.disabled = this.stage === this.stages.length - 1;
  }

  #stepObjects(k) {
    const st = this.data.steps[k - 1]; if (!st) return [];
    const ids = new Set();
    for (const t of st.tools) { const tool = this.data.tools.find((x) => x.id === t); if (tool) ids.add(tool.object); }
    for (const hid of st.hardware) {
      for (const o of this.data.objects) if ((o.info.hardware || []).includes(hid)) ids.add(o.id);
      const loc = this.data.hardwareLocations.find((x) => x.id === hid);
      if (loc && loc.station === 'hardware') ids.add(hid === 'clip-nut' ? 'clip-nut-prep' : 'bins');
    }
    return [...ids];
  }

  #setStepFilter(k) {
    this.stepFilter = k ? Number(k) : null;
    const s = this.stages[this.stage];
    if (this.stepFilter) { const ids = this.#stepObjects(this.stepFilter); this.#setHighlight(ids, ids); }
    else if (s) this.#go(this.stage, { instant: true });
    this.#renderInfo();
  }

  // ------------------------------------------------------------------ UI
  #wireUI() {
    const E = this.els;
    E.stations.innerHTML = '<button type="button" data-station="overview">Overview</button>'
      + this.data.stations.map((s, i) => `<button type="button" data-station="${esc(s.id)}" title="${esc(s.name)}">${i + 1}. ${esc(s.short || s.name)}</button>`).join('')
      + '<button type="button" data-station="prep">Clip nuts</button>';
    E.stepSel.innerHTML = '<option value="">Highlight a step…</option>' + this.data.steps.map((s) => `<option value="${s.step}">${s.step}. ${esc(s.title)}</option>`).join('');
    E.play.addEventListener('click', () => {
      if (!this.playing && this.stage === this.stages.length - 1) this.#go(0);
      this.setPlaying(!this.playing);
    });
    E.replay.addEventListener('click', () => { this.#setStepFilter(null); E.stepSel.value = ''; this.narrSection = null; this.#go(0); this.setPlaying(true); });
    E.prev.addEventListener('click', () => { this.setPlaying(false); this.#go(this.#stationIndex(-1)); });
    E.next.addEventListener('click', () => { this.setPlaying(false); this.#go(this.#stationIndex(1)); });
    E.overview.addEventListener('click', () => { this.setPlaying(false); this.#go(0); });
    E.close.addEventListener('click', () => this.close());
    E.stepSel.addEventListener('change', () => { this.setPlaying(false); this.#setStepFilter(E.stepSel.value || null); });
    const jump = (id) => {
      this.setPlaying(false);
      const k = id === 'overview' ? 0 : id === 'prep' ? this.stages.findIndex((s) => s.type === 'prep') : this.stages.findIndex((s) => s.type === 'station' && s.station.id === id);
      if (k >= 0) this.#go(k);
    };
    E.stations.addEventListener('click', (e) => { const b = e.target.closest('[data-station]'); if (b) jump(b.dataset.station); });
    E.info.addEventListener('click', (e) => {
      const st = e.target.closest('[data-step]'); if (st && this.onGoToStep) { this.close(); this.onGoToStep(Number(st.dataset.step)); return; }
      const sb = e.target.closest('[data-station]'); if (sb) { jump(sb.dataset.station); return; }
      if (e.target.closest('#wa-start')) { this.close(); if (this.onStart) this.onStart(); }
    });
    // click an object in 3D: its information (pauses the tour)
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
    let down = null;
    E.canvas.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
    E.canvas.addEventListener('pointerup', (e) => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
      const r = E.canvas.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, this.camera);
      const hit = ray.intersectObjects(this.pickables, false)[0];
      const o = hit && this.objects.get(hit.object.userData.waId)?.o;
      if (!o || !o.station) return;
      this.setPlaying(false);
      const k = o.id === 'clip-nut-prep' ? this.stages.findIndex((s) => s.type === 'prep') : this.stages.findIndex((s) => s.type === 'item' && s.object.id === o.id);
      this.#go(k >= 0 ? k : this.stages.findIndex((s) => s.type === 'station' && s.station.id === o.station));
    });
    this.root.addEventListener('keydown', (e) => {
      if (e.target.closest('select')) return;
      if (e.key === 'Escape') { e.preventDefault(); this.close(); }
      else if (e.key === ' ') { e.preventDefault(); E.play.click(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); E.next.click(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); E.prev.click(); }
      else if ((e.key === 'm' || e.key === 'M') && this.narrator) { e.preventDefault(); this.narrator.setMuted(!this.narrator.muted); }
    });
  }

  /** Test / automation hooks. */
  get stageInfo() { const s = this.stages && this.stages[this.stage]; return s ? { index: this.stage, count: this.stages.length, type: s.type, station: s.station?.id || null, object: s.object?.id || null, playing: this.playing, section: this.narrSection, narration: this.narrator ? this.narrator.key : null } : null; }
  get cameraPose() { return { position: this.camera.position.toArray(), target: this.controls.target.toArray(), fov: this.camera.fov, tween: !!this.tween }; }
  goToStage(k) { this.#go(k, { instant: true }); }
}
