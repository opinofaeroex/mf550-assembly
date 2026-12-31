/**
 * MF-550 WebAR assembly instructions — application bootstrap.
 *
 * Data flow (single direction, so 3D, BOM, step card and voice always agree):
 *
 *   buttons · keys · AR overlay · right-hand gestures
 *        └─► App.next() / App.prev()  (one navigation path for every input)
 *              └─► Sequencer.pos ──► ExplodeController (positions, ×CONFIG.explodeScale)
 *                        │        ──► Appearance (active / ghost / selected materials)
 *                        │        ──► BomPanel, step card, progress bar, callout, AR overlay
 *                        │        ──► Narrator (stop previous, speak this step once)
 *                        └── step loop: the current step's motion repeats until the user moves on
 *   Selection ──────────────────────► Appearance, BomPanel, Details, callout
 *   AppState mirrors position / animating / narration / muted / voice / selection / gesture.
 *
 * Navigation is manual only — nothing (animation loop, narration end) advances a step.
 */
import * as THREE from 'three';
import { loadAssembly } from './data/AssemblyModel.js';
import { Viewer } from './scene/Viewer.js';
import { loadModel } from './scene/ModelLoader.js';
import { Appearance, STATE } from './scene/Appearance.js';
import { ExplodeController } from './scene/Explode.js';
import { CameraController } from './scene/CameraController.js';
import { Sequencer, ASSEMBLED, EXPLODED } from './scene/Sequencer.js';
import { Picker } from './scene/Picker.js';
import { Callout } from './scene/Callout.js';
import { BomPanel } from './ui/BomPanel.js';
import { Details } from './ui/Details.js';
import { NarrationControls } from './ui/NarrationControls.js';
import { positionText, esc, displayName } from './ui/text.js';
import { detectAR, arErrorText } from './ar/ARSupport.js';
import { CameraOverlay } from './ar/CameraOverlay.js';
import { WebXRSession } from './ar/WebXRSession.js';
import { QuickLook } from './ar/QuickLook.js';
import { UnitQuickLook } from './ar/UnitQuickLook.js';
import { Narrator } from './audio/Narrator.js';
import { narrationText, narrationKeys } from './audio/narrationScript.js';
import { AppState } from './state/AppState.js';
import { GestureController } from './gesture/GestureController.js';
import { GesturePanel } from './ui/GesturePanel.js';
import { CONFIG } from './config.js';
import { chooseProfile, saveProfile, PROFILES, SELECTABLE } from './perf/Profiles.js';
import { PerfMonitor } from './perf/PerfMonitor.js';
import { UnitRig } from './unit/UnitRig.js';
import { UnitSequencer } from './unit/UnitSequencer.js';
import { UnitCamera } from './unit/UnitCamera.js';
import { KitView } from './unit/KitView.js';
import { XRAY } from './unit/standards.js';
import { RunRecorder } from './runs/RunRecorder.js';
import { RunStore } from './runs/RunStore.js';
import { DataService } from './runs/DataService.js';
import { workflowSteps, readTargets, planWindows, clock } from './runs/analytics.js';
import { RunControls } from './ui/RunControls.js';
import { ProductionSession, AUTO_SOURCES as AUTO_PAUSE_SOURCES } from './production/ProductionSession.js';
import { HardwareCatalog } from './unit/Hardware.js';
import { HardwareTray } from './ui/HardwareTray.js';

/** v2.0: which tutorial to show — URL ?tutorial=unit|parts > saved choice > CONFIG default. */
function chooseTutorial() {
  const T = CONFIG.tutorials;
  const q = new URLSearchParams(location.search).get('tutorial');
  if (q && T[q]) return q;
  // v4.0: the Parts Assembly process is no longer offered — a saved choice never opens it (developer / regression tests only:
  // ?tutorial=parts in the URL)
  try {
    const v = localStorage.getItem('mf550.tutorial'), dev = localStorage.getItem('mf550.dev') === '1';   // dev: regression tests only
    if (v && T[v] && (!T[v].hidden || dev)) return v;
  } catch { /* storage unavailable */ }
  return T.default;
}

/** v4.0: Unit Installation Training (default) or Unit Installation Production — URL ?mode= > saved choice > training. */
function chooseMode() {
  const q = new URLSearchParams(location.search).get('mode');
  if (q === 'production' || q === 'training') return q;
  try { const v = localStorage.getItem('mf550.mode'); if (v === 'production' || v === 'training') return v; } catch { /* storage unavailable */ }
  return 'training';
}

const $ = (id) => document.getElementById(id);

/** v2.3: operator-check icons for the step card (inline SVG, current colour). */
const CHECK_ICONS = {
  listen: '<svg class="check-icon" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'
    + '<path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6"/><path d="M18.2 6.3a8 8 0 0 1 0 11.4"/></svg>',
  // v2.4: visual check (gauge)
  look: '<svg class="check-icon" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'
    + '<path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12s-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/></svg>',
};

/** v4.2: what AR Quick Look does for placement (ARKit), said plainly in the AR dialog. */
const QL_PLACEMENT = 'Placement: Quick Look looks for a level surface by itself (ARKit plane detection) and anchors the model on it (horizontal plane anchoring in the file). Move the phone slowly until it appears; drag to move it, two fingers to turn it, pinch to scale; tap it to put it back at 100 %.';
/** v4.2: a feature of the last WebXR session — enabled, not enabled, or not reported by the browser. */
const arFeat = (v) => (v === true ? 'enabled' : v === false ? 'not offered by this browser (hit-test only)' : 'not reported by this browser');

class App {
  constructor() {
    // v1.5 performance profile (perf/Profiles.js): URL ?profile= > saved choice > automatic
    this.perf = chooseProfile();
    document.documentElement.dataset.perf = this.perf.id;
    this.tutorial = chooseTutorial();
    this.unit = this.tutorial === 'unit';
    this.tut = CONFIG.tutorials[this.tutorial];
    document.documentElement.dataset.tutorial = this.tutorial;
    this.mode = this.unit ? chooseMode() : null;                  // v4.0: 'training' | 'production' (unit installation)
    this.production = this.mode === 'production';
    if (this.mode) document.documentElement.dataset.mode = this.mode;
    this.metrics = { t0: performance.now(), modelLoadMs: null, readyMs: null };
    this.opts = { ghost: true, edges: this.perf.settings.edges !== 'none', focus: true, isolate: false };
    this.selection = null;
    this.inAR = false;
    this.state = new AppState({
      position: ASSEMBLED, animating: false, narration: 'idle', muted: false, voice: null, selection: null,
      gesture: 'off', lastNavigation: null, playback: 'playing', lastPlayback: null,
    });
  }

  // ------------------------------------------------------------------ boot
  async init() {
    this.viewer = new Viewer($('viewport'), this.perf.settings);
    try {
      this.#loader('Loading assembly data…', 0.05);
      this.model = await loadAssembly(this.tut.assemblyUrl);
      this.#loader('Loading 3D model…', 0.1);
      const S = this.perf.settings;
      // camera plans are fetched in parallel with the model (small JSON, optional)
      this.cameraPlans = !this.unit && S.cameraPlans === 'precomputed'
        ? fetch(CONFIG.modelDir + 'camera-plans.json').then((r) => (r.ok ? r.json() : null)).catch(() => null) : Promise.resolve(null);
      const { url, tier } = await this.#modelFile(S.model);
      const t = performance.now();
      this.loaded = await loadModel(url, this.model, (p) => this.#loader('Loading 3D model…', 0.1 + p * 0.8));
      this.metrics.modelLoadMs = Math.round(performance.now() - t);
      this.modelTier = tier;
    } catch (err) {
      this.#loaderError(err);
      return;
    }
    this.#loader('Preparing scene…', 0.95);

    const { model, loaded, viewer } = this;
    const S = this.perf.settings;
    viewer.setModel(loaded.root);
    const isHardware = this.unit
      ? (id) => /Rivet|Nut\b|Nut \(|Screw|Bolt|Washer|Clip Nut|Strain Relief/i.test(model.node(id).name)
      : (id) => { const n = model.node(id); const s = model.steps[n.effectiveStep ?? n.step]; return !!s && s.kind === 'fasten'; };
    this.appearance = new Appearance(loaded, { onChange: () => viewer.requestRender(), freeze: (o) => viewer.freeze(o), isHardware });
    this.explode = new ExplodeController(model, loaded.objects, this.unit ? 0 : CONFIG.explodeScale, this.unit ? null : CONFIG.explodeSoftCap);
    this.explode.onChange = () => viewer.requestRender();
    if (this.unit) {
      // v2.0 unit tutorial: data-driven timeline (unit/), the main body stays on the floor
      viewer.fixedLift = 0;
      this.rig = new UnitRig({ viewer, model, loaded, base: this.tut.modelDir });
      try { await this.rig.ready; } catch (err) { console.warn('[unit] tool models not loaded:', err); }
      this.seq = new UnitSequencer(model, this.rig, { loop: CONFIG.animation.loop, autoRestart: CONFIG.animation.autoRestart !== false,
        // v2.4: wait for the narration; v2.7: never while an assembly run is being timed (the run ends with Complete run)
        canRestart: () => (!this.narrator || !['speaking', 'loading', 'paused'].includes(this.narrator.status)) && !(this.runs && this.runs.active) });
    } else {
      if (S.analyticLift) {
        this.explode.prepareBounds(viewer.modelRoot, [...loaded.meshesByPart.values()].flat());
        viewer.liftProvider = () => this.explode.lowestPoint();
      }
      this.seq = new Sequencer(model, this.explode, { loop: CONFIG.animation.loop, timing: CONFIG.animation.timing });
    }
    model.meta.displayName = CONFIG.productName;          // visible product name (internal id stays meta.product)
    model.root.label = CONFIG.productName;
    this.picker = new Picker(viewer, this.appearance);
    this.stepCallout = new Callout($('callout-layer'), 'step');
    this.selCallout = new Callout($('callout-layer'), 'sel');
    this.stepCallout.onChange = this.selCallout.onChange = () => viewer.requestRender();
    // v4.3: parts kit — turntable + component labels (3D view, WebXR AR; Quick Look file through UnitQuickLook)
    this.kitView = this.unit ? new KitView({ viewer, model, loaded, layer: $('callout-layer') }) : null;
    this.activeParts = model.steps.map((s) => new Set([...s.nodes.flatMap((id) => model.partsUnder(id)),
      ...(s.tracks ? s.tracks.parts.filter((tr) => !tr.hold && model.node(tr.node).step !== null && model.node(tr.node).step <= model.steps.indexOf(s)).map((tr) => tr.node) : [])]));
    // parts of the (sub-)assembly being worked on; null = whole product
    this.stepContext = model.steps.map((s) => (this.unit || s.assembly === model.rootId ? null
      : new Set(s.assemblyInstances.flatMap((id) => model.partsUnder(id)))));

    viewer.onUpdate.push((dt) => {
      this.seq.update(dt);
      if (this.kitView) this.kitView.update(dt);
      if (this.unit) { this.#xrayPhase(); this.#inspectPhase(); }
      if (!S.calloutsOnRender) this.#updateCallouts();
    });
    if (S.calloutsOnRender) viewer.onRender.push(() => this.#updateCallouts());   // callouts follow drawn frames
    // automatic close-up of each step's components (scene/CameraController.js; unit/UnitCamera.js in v2.0)
    this.cameraCtl = this.unit ? new UnitCamera({ viewer, model, loaded, rig: this.rig, clock: () => this.seq.t }) : new CameraController({
      viewer, model, loaded, explode: this.explode, cfg: { ...CONFIG.camera, frameBudgetMs: S.planningBudgetMs },
      isSolid: (id, pos) => this.#isSolid(id, pos),
      variant: () => (this.opts.ghost ? 'ghost' : 'solid'),
      paused: () => !!(this.seq && this.seq.paused),
    });
    // v2.1: the unit camera follows the per-operation shots of the step clock (after seq.update)
    // v2.9: a paused step freezes the camera too (the shots follow the stopped step clock; no smoothing drift)
    if (this.unit) viewer.onCamera.push((dt) => this.cameraCtl.update(this.seq.paused ? 0 : dt));
    if (this.kitView) this.kitView.cameraCtl = this.cameraCtl;   // v4.4: the kit's 3D tour moves the camera only while it is automatic
    const plans = await this.cameraPlans;
    if (!this.unit) this.cameraCtl.usePrecomputed(plans, CameraController.planKey(model, this.cameraCtl.cfg, viewer.camera.fov, [CONFIG.explodeScale, CONFIG.explodeSoftCap]));
    viewer.controls.addEventListener('start', () => {   // user orbit / zoom / pan
      viewer.cancelCameraTween();
      this.cameraCtl.pauseByUser();
      if (this.kitView) this.kitView.hold(true);          // v4.3: the kit's turn waits while the user moves the view
    });
    viewer.controls.addEventListener('end', () => { if (this.kitView) this.kitView.hold(false); });

    this.#initHeader();
    this.#initPanels();
    this.#initStepCard();
    if (this.unit) await this.#initHardware();       // v3.0: central hardware + purchasing data, hardware tray
    this.#initWorkArea();                             // v3.0: WORK AREA (top bar, "Before you start")
    if (this.unit) await this.#loadStepTargets();
    this.#initTransport();
    this.#initViewportInput();
    this.#initKeyboard();
    this.#initNarration();
    this.#initGestures();
    if (this.unit) await this.#initRuns();

    this.seq.addEventListener('change', () => this.#onPosition());
    this.seq.addEventListener('animstate', () => this.state.set({ animating: this.seq.animating }));
    this.seq.addEventListener('pausestate', () => { this.state.set({ playback: this.seq.paused ? 'paused' : 'playing' }); this.#updateAROverlay(); this.#pauseBadge(); });
    this.state.addEventListener('change', () => this.#renderNavigation());
    this.#trackInsets();

    this.#initCameraUI();
    const startStep = this.#deepLinkStep();
    this.seq.goTo(ASSEMBLED, { animate: false });
    if (startStep !== null && !this.#prodLocked()) this.seq.goTo(startStep);     // v4.3: production opens on the overview until START

    // CAD edges are built after the first frame so the model appears quickly
    // (v1.5: in idle slices, and only for the profile's scope; 'none' builds them when switched on)
    this.appearance.setEdgesVisible(this.opts.edges);
    setTimeout(() => { if (this.opts.edges) this.#buildEdges(); }, 60);

    this.#initTutorialSwitch();
    this.#loader('Ready', 1);
    setTimeout(() => {
      $('loader').classList.add('is-done');
      // once faded out, remove the loader from rendering: its spinner would otherwise keep animating
      setTimeout(() => { $('loader').style.display = 'none'; }, 450);
    }, 150);
    this.#initAR();
    this.#initPerf();
    this.metrics.readyMs = Math.round(performance.now() - this.metrics.t0);
    window.app = this; // handy for debugging / automation
    if (new URLSearchParams(location.search).has('bench')) {
      import('./perf/Bench.js').then(({ runBench }) => runBench(this));
    }
  }

  /** Model file of the profile's tier (tools/optimize-model.mjs); the full model if it is missing. */
  async #modelFile(tier) {
    const dir = this.tut.modelDir;
    const full = { url: dir + this.model.meta.glb, tier: 'high' };
    if (!tier || tier === 'high') return full;
    try {
      const r = await fetch(dir + 'model-tiers.json');
      const tiers = r.ok ? (await r.json()).tiers : null;
      const t = tiers && tiers[tier];
      if (t && t.file) return { url: dir + t.file, tier };
    } catch { /* no tiers: full model */ }
    console.warn(`[perf] model tier "${tier}" not found, loading the full model`);
    return full;
  }

  #buildEdges() {
    const S = this.perf.settings;
    const scope = S.edges === 'none' ? 'parts' : S.edges;
    return this.appearance.buildEdges(28, { scope, mode: S.edgeBuild === 'sync' ? 'sync' : 'idle' });
  }

  // ---------------------------------------------------------- performance
  #initPerf() {
    const p = this.perf;
    this.perfMonitor = new PerfMonitor(this);
    // Display quality (help dialog): choice is remembered; the page reloads to load the matching model
    const sel = $('perf-profile');
    if (sel) {
      sel.innerHTML = SELECTABLE.map((id) => {
        const label = id === 'auto' ? `Automatic — ${PROFILES[p.detected.id].label}` : `${PROFILES[id].label} (${PROFILES[id].hint})`;
        return `<option value="${id}">${label}</option>`;
      }).join('');
      sel.value = p.source === 'saved' ? p.saved : p.source === 'url' && SELECTABLE.includes(p.id) ? p.id : 'auto';
      sel.addEventListener('change', () => {
        saveProfile(sel.value);
        const u = new URL(location.href);
        u.searchParams.delete('profile');
        location.replace(u.toString());
      });
      $('perf-info').textContent = `In use: ${PROFILES[p.id].label}${p.source === 'url' ? ' (set by the page address)' : ''}. `
        + `Detected: ${p.detected.reason}. Graphics: ${p.gpu.renderer}${p.gpu.software ? ' — software rendering' : ''}.`;
    }
    if (p.gpu.software) {
      this.#toast('Graphics acceleration is off: the 3D view is drawn by the CPU and will be slow. See "Display quality" in Help.');
      document.documentElement.dataset.softwareGl = 'true';
    }
  }

  /** Public option setter (tools, tests, benchmark): same as the view-tool buttons. */
  setOption(name, value) { this.#setOpt(name, value); }

  #loader(text, p) {
    $('loader-text').textContent = text;
    $('loader-bar').style.width = `${Math.round(p * 100)}%`;
  }

  #loaderError(err) {
    console.error(err);
    const l = $('loader');
    l.classList.add('is-error');
    const hint = location.protocol === 'file:'
      ? 'Browsers block loading model files from file://. Start a local web server (see README: <code>npm start</code>).'
      : 'Check that public/assets/model/ contains the GLB and assembly.json produced by the pipeline.';
    $('loader-text').innerHTML = `Could not load the assembly.<code>${esc(err.message)}</code><br>${hint}`;
  }

  #deepLinkStep() {
    const m = /step=(\d+)/.exec(location.hash + location.search);
    if (!m) return null;
    const k = parseInt(m[1], 10) - 1;
    return k >= 0 && k < this.model.stepCount ? k : null;
  }

  // ---------------------------------------------------------------- header
  #initHeader() {
    const m = this.model.meta;
    $('product-title').textContent = CONFIG.productName;
    document.title = `${CONFIG.productName} · Interactive Assembly Instructions`;
    // v4.1: the unit sections show no component counts, labels or numbers in the header (v4.0: no steps / phases indicators) —
    // the component data stays in the BOM, the hardware panel, the step card and the details panel
    $('meta-chips').innerHTML = this.unit ? '' : [
      `<span class="chip"><b>${m.partInstances}</b> part instances</span>`,
      `<span class="chip"><b>${this.model.bom.length}</b> BOM lines</span>`,
      `<span class="chip"><b>${this.model.stepCount}</b> steps</span>`,
    ].join('');
    $('meta-chips').hidden = this.unit;
    $('btn-help').addEventListener('click', () => $('help-dialog').showModal());
    const note = `Data source: the product's STEP CAD model, converted with ${m.converter}. The STEP file contains geometry, colours, component names and the hierarchy (encoded in body names). `
      + `It does not contain ${m.unavailable.join(', ')}; these are shown as "Not in STEP file"${m.bomSource ? ` unless supplied by the BOM export ${m.bomSource}` : ''}. The assembly order is ${m.sequenceSource}.`;
    $('help-data-note').textContent = this.unit
      ? `Data source: the grouped CAD assembly MF-550-210-B_GROUPED_ASSEMBLY (STEP AP242), converted with ${m.converter}. `
        + 'The installation sequence, the tool operations and the paths are authored in pipeline/unit/ and checked against the CAD geometry '
        + '(collision checks); hardware sizes are measured from the CAD and marked where they require engineering confirmation (docs/unit-engineering-report.md).'
      : note;
    $('sidebar-foot').textContent = this.unit
      ? `${m.partInstances} components · ${this.model.stepCount} installation steps · sizes measured from CAD`
      : `${m.partInstances} instances · ${m.uniqueMeshes} unique meshes · order derived from geometry (STEP has no assembly sequence)`;
  }

  // ---------------------------------------------------------------- panels
  /** v2.9: the step card collapses to one compact row (badge, title, toggle) — more room for the 3D view. */
  #initStepCard() {
    const card = $('step-card'), btn = $('step-card-toggle');
    const set = (c) => {
      card.classList.toggle('is-collapsed', c);
      $('step-card-body').inert = c;                   // hidden text is out of the tab order / reading order
      btn.setAttribute('aria-expanded', String(!c));
      btn.setAttribute('aria-label', c ? 'Expand the step card' : 'Collapse the step card');
      btn.title = c ? 'Expand the step card (title, instructions, components)' : 'Collapse the step card (more room for the 3D view; the voice controls stay)';
      if (c) $('nar-pop').hidden = true;
      try { localStorage.setItem('mf550.stepcard.collapsed', JSON.stringify(c)); } catch { /* storage unavailable */ }
    };
    let c = false;
    try { c = JSON.parse(localStorage.getItem('mf550.stepcard.collapsed') || 'false') === true; } catch { /* default */ }
    set(c);
    btn.addEventListener('click', () => set(!card.classList.contains('is-collapsed')));
    this.toggleStepCard = () => set(!card.classList.contains('is-collapsed'));
  }

  /**
   * v2.9: the planned time of each step (production cycle target, assets/unit/step-targets.json) is shown in the step
   * card — the plan only; the operator view never shows elapsed time.
   */
  async #loadStepTargets() {
    try {
      const r = await fetch(CONFIG.dashboard.targetsUrl, { cache: 'no-cache' });
      const steps = workflowSteps(this.model.steps);
      this.stepTargets = r.ok ? readTargets(await r.json(), steps) : null;
      this.stepPlan = this.stepTargets ? planWindows(steps, this.stepTargets) : null;     // v2.9: each step's window in the cycle
    } catch { this.stepTargets = null; this.stepPlan = null; }
  }

  #renderStepTarget(pos) {
    const el = $('step-target');
    const T = this.stepTargets;
    if (!this.unit || !T) { el.hidden = true; return; }
    // v2.9: the step's planned time and its window in the 45:00 cycle plan (planned values only: the operator view shows
    // no elapsed time — the dashboard compares the actual times)
    const cyc = T.cycle ? clock(T.cycle) : null;
    if (this.seq.isStep) {
      const v = T.byName.get(this.model.steps[pos].title);
      const w = this.stepPlan ? this.stepPlan[pos] : null;
      el.hidden = v === undefined;
      if (v !== undefined) {
        el.innerHTML = `Planned time <b>${clock(v)}</b>${w && cyc ? ` · plan ${clock(w.start_sec)} → ${clock(w.end_sec)} of the <b>${cyc}</b> cycle` : cyc ? ` · cycle target ${cyc} per unit` : ''}`;
        el.title = `Planned time ${clock(v)} (minutes:seconds) — from ${clock(w ? w.start_sec : 0)} to ${clock(w ? w.end_sec : v)} into the cycle plan${cyc ? ` of ${cyc} per unit` : ''}`;
      }
    } else {
      el.hidden = !cyc;
      if (cyc) {
        el.innerHTML = `Cycle target <b>${cyc}</b> per unit · ${T.set} steps with a planned time${T.stepsTotal !== null ? ` (total ${clock(T.stepsTotal)})` : ''}`;
        el.title = 'Planned production time of one unit (minutes:seconds)';
      }
    }
  }

  #initPanels() {
    this.bom = new BomPanel(this.model, {
      bomBody: document.querySelector('#bom-table tbody'),
      partsBody: document.querySelector('#parts-table tbody'),
      stepsList: $('steps-list'),
      scroll: $('panel-scroll'),
      search: $('search'),
      searchBox: document.querySelector('.search'),
      tabs: [...document.querySelectorAll('.tab')],
      panels: [...document.querySelectorAll('[data-panel]')],
    });
    this.bom.showTab(this.unit ? 'steps' : 'bom');   // v2.0: the installation tutorial opens on its steps
    this.bom.addEventListener('select-row', (e) => this.select({ row: e.detail.row }));
    this.bom.addEventListener('select-part-group', (e) => {
      const entry = e.detail.entry;
      this.select({ row: this.model.rowByNode.get(entry.nodes[0]), nodeIds: entry.nodes });
    });
    this.bom.addEventListener('goto-step', (e) => this.#goToUser(e.detail.index, 'step-list'));

    this.details = new Details(this.model, {
      root: $('details'), item: $('details-item'), title: $('details-title'), grid: $('details-grid'), goto: $('details-goto'),
    });
    $('details-close').addEventListener('click', () => this.select(null));
    $('details-goto').addEventListener('click', () => {
      if (this.selection && this.selection.row.steps.length) this.#goToUser(this.selection.row.steps[0], 'details');
    });
    $('details-zoom').addEventListener('click', () => this.#zoomToSelection());
    $('details-isolate').addEventListener('click', () => this.#setOpt('isolate', !this.opts.isolate));

    $('sheet-handle').addEventListener('click', () => $('sidebar').classList.toggle('is-open'));
    // v2.0: collapsible side panel (desktop) — the 3D view takes the freed width; remembered
    const layout = document.querySelector('.layout');
    const setCollapsed = (c) => {
      layout.classList.toggle('panel-collapsed', c);
      const b = $('panel-toggle');
      b.setAttribute('aria-expanded', String(!c));
      b.title = c ? 'Show the side panel ( [ )' : 'Collapse the side panel ( [ )';
      b.setAttribute('aria-label', b.title);
      try { localStorage.setItem('mf550.panel.collapsed', JSON.stringify(c)); } catch { /* storage unavailable */ }
    };
    let collapsed = false;
    try { collapsed = JSON.parse(localStorage.getItem('mf550.panel.collapsed') || 'false') === true; } catch { /* default */ }
    setCollapsed(collapsed);
    $('panel-toggle').addEventListener('click', () => setCollapsed(!layout.classList.contains('panel-collapsed')));
    this.togglePanel = () => setCollapsed(!layout.classList.contains('panel-collapsed'));

    const tool = (id, opt, after) => {
      const b = $(id);
      b.addEventListener('click', () => { this.#setOpt(opt, !this.opts[opt]); after && after(); });
    };
    tool('tool-ghost', 'ghost');
    tool('tool-edges', 'edges');
    tool('tool-focus', 'focus');
    tool('tool-isolate', 'isolate');
    $('tool-frame').addEventListener('click', () => { this.cameraCtl.pauseByUser(); this.viewer.frame(); });
  }

  #setOpt(name, value) {
    this.opts[name] = value;
    const map = { ghost: 'tool-ghost', edges: 'tool-edges', focus: 'tool-focus', isolate: 'tool-isolate' };
    const b = $(map[name]);
    b.classList.toggle('is-on', value);
    b.setAttribute('aria-pressed', value);
    if (name === 'edges') {
      this.appearance.setEdgesVisible(value);
      if (value) this.#buildEdges();
    }
    if (name === 'focus' && this.cameraCtl) {
      this.cameraCtl.setEnabled(value);
      try { localStorage.setItem('mf550.camera.auto', JSON.stringify(value)); } catch { /* storage unavailable */ }
    }
    if (name === 'ghost' && this.cameraCtl) this.cameraCtl.invalidate();   // sight lines depend on ghosting
    if (name === 'isolate') $('details-isolate').textContent = value ? 'Show all' : 'Isolate';
    this.#refreshAppearance();
  }

  // ------------------------------------------------------------- transport
  #initTransport() {
    const N = this.model.stepCount;
    const ticks = [];
    for (let k = 0; k < N; k++) {
      const s = this.model.steps[k];
      const left = ((k + 2) / (N + 1)) * 100;
      ticks.push(`<i data-k="${k}" class="${s.kind === 'base' || s.assembly === this.model.rootId ? '' : 'sub'}" style="left:${left}%"></i>`);
    }
    $('progress-ticks').innerHTML = ticks.join('');
    this.tickEls = [...$('progress-ticks').children];

    $('btn-next').addEventListener('click', () => this.next('button'));
    $('btn-prev').addEventListener('click', () => this.prev('button'));
    $('btn-restart').addEventListener('click', () => { this.restart('button'); });
    $('btn-explode').addEventListener('click', () => this.#toggleExplode());
    $('speed').addEventListener('change', (e) => { this.seq.speed = parseFloat(e.target.value); });

    const prog = $('progress');
    const seek = (clientX) => {
      const r = prog.getBoundingClientRect();
      const frac = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
      this.#goToUser(Math.round(frac * (N + 1)) - 2, 'progress');
    };
    prog.addEventListener('click', (e) => seek(e.clientX));
    prog.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') { this.next('key'); e.preventDefault(); }
      if (e.key === 'ArrowLeft') { this.prev('key'); e.preventDefault(); }
    });
  }

  // ----------------------------------------------------- central navigation
  /**
   * The one NEXT / PREVIOUS used by the buttons, the keyboard, the AR overlay and the
   * hand gestures. Sequencer.goTo() replaces the running animation; the resulting
   * 'change' stops the previous narration, updates card / BOM / progress and starts
   * the new narration and the new step loop (#onPosition).
   */
  next(source = 'button') { return this.#navigate(1, source); }
  /** v4.3: the production session changed state (Start, Finish): NEXT / PREVIOUS are locked or unlocked. */
  refreshNavigation() { if (this.seq && this.model) this.#renderNavigation(); }
  prev(source = 'button') { return this.#navigate(-1, source); }

  /**
   * v2.9 — pause / resume the step playback from every input (Pause button, Space, AR voice button, ✋ palm-up gesture):
   * the step animation, its camera shots and the narration stop together at the exact current time and continue from
   * there. Production timing is NOT paused (the operator usually works while the demonstration is paused; absence is
   * handled by the idle rule). On the overview / parts kit (no step animation) it plays / pauses the narration only.
   * Returns 'pause' | 'resume' | 'narration'.
   */
  /** v4.2: subtle PAUSED badge while a step is paused (any source); a brief RESUMED when it plays on. */
  #pauseBadge() {
    const el = document.getElementById('pause-badge'), txt = document.getElementById('pause-badge-text');
    if (!el || !txt) return;
    clearTimeout(this._pbTimer);
    const paused = this.seq.paused && this.seq.isStep;
    if (paused) { txt.textContent = 'Paused'; el.classList.remove('is-resumed', 'fade'); el.hidden = false; return; }
    if (el.hidden) return;                                   // was not shown (e.g. a step change ended a pause off-screen)
    txt.textContent = 'Resumed'; el.classList.add('is-resumed'); el.classList.remove('fade');
    this._pbTimer = setTimeout(() => { el.classList.add('fade'); this._pbTimer = setTimeout(() => { el.hidden = true; el.classList.remove('fade'); }, 400); }, 900);
  }

  togglePlayback(source = 'button') {
    const { seq, narrator } = this;
    const ps = this.production ? this.productionSession : null;
    // v4.5 production: resuming an operator pause first asks why it was paused (the step, its timer and the frame stay as they are)
    if (seq.paused && ps && ps.needsReason(source)) {
      ps.askReason({ endedBy: 'resume', proceed: () => this.togglePlayback(source) });
      this.state.set({ lastPlayback: { source, action: 'reason', pos: seq.pos, t: Date.now() } });
      return 'reason';
    }
    if (ps) ps.autoSource = AUTO_PAUSE_SOURCES.has(source);         // AR hidden / visible, work area: not an operator pause
    try { return this.#playback(source); } finally { if (ps) ps.autoSource = false; }
  }

  #playback(source) {
    const { seq, narrator } = this;
    let action;
    if (seq.paused) {
      seq.resume();
      if (this.narrationPausedByPlayback) {
        if (narrator.status === 'paused') narrator.resume(); else if (narrator.status === 'idle') narrator.play();
      }
      this.narrationPausedByPlayback = false;
      action = 'resume';
    } else if (narrator.status === 'blocked') {
      narrator.play();                               // the browser blocked autoplay: this click starts the voice
      action = 'narration';
    } else if (seq.isStep) {
      seq.pause();
      this.narrationPausedByPlayback = narrator.status === 'speaking' || narrator.status === 'loading';
      if (this.narrationPausedByPlayback) narrator.pause();
      action = 'pause';
    } else {
      narrator.toggle();
      action = 'narration';
    }
    this.state.set({ lastPlayback: { source, action, pos: seq.pos, t: Date.now() } });
    this.viewer.requestRender();
    return action;
  }

  /**
   * v4.3 Unit Installation Production: START is mandatory — before it (and after a session is saved, until the next START) no
   * input moves the position: NEXT / PREVIOUS buttons, arrow keys, hand gestures, the AR buttons, the progress bar, the step list,
   * the parts-kit toggle and deep links are refused with one hint. The session's own moves (Start → step 1, the planned-time
   * advance, the resume after a reload) are made while it runs. Training is never locked.
   */
  #prodLocked(source = null) {
    const ps = this.productionSession;
    if (!(this.production && ps) || ps.navigable) return false;
    if (source) {
      const t = Date.now();
      if (!this._lockHintAt || t - this._lockHintAt > 2500) { this._lockHintAt = t; this.#toast('Press START to begin the production session — navigation is locked until then.'); }
      this.state.set({ lastNavigation: { dir: 0, source, ok: false, locked: true, pos: this.seq.pos, t } });
    }
    return true;
  }

  /** v4.3: every position change from the user interface goes through here (production lock). */
  #goToUser(index, source) {
    if (this.#prodLocked(source)) return false;
    if (this.#pauseGate(source, () => this.#goToUser(index, source))) return false;    // v4.5: the pause's reason first
    this.seq.goTo(index);
    return true;
  }

  /**
   * v4.5 production: a navigation (NEXT / PREVIOUS, step list, replay, restart) ends an operator pause — its reason is asked first
   * and the action runs once it is confirmed. Returns true when the action waits for the reason.
   */
  #pauseGate(source, proceed) {
    const ps = this.production ? this.productionSession : null;
    if (!ps || source === 'production' || !this.seq.paused || !ps.needsReason(source)) return false;
    ps.askReason({ endedBy: 'navigation', proceed });
    this.state.set({ lastNavigation: { dir: 0, source, ok: false, reason: true, pos: this.seq.pos, t: Date.now() } });
    return true;
  }

  /** Restart from the overview (button, R) — v4.5: through the pause gate. */
  restart(source = 'button') {
    if (this.#pauseGate(source, () => this.restart(source))) return false;
    this.seq.restart();
    return true;
  }

  /** Replay the step animation (Replay button, P, ☝, AR Replay) — v4.5: through the pause gate. */
  replay(source = 'button') {
    if (!this.seq || !this.seq.isStep) return false;
    if (this.#pauseGate(source, () => this.replay(source))) return false;
    this.seq.replay();
    return true;
  }

  #navigate(dir, source) {
    if (this.#prodLocked(source)) return false;     // v4.3: production — START first
    if (this.#pauseGate(source, () => this.#navigate(dir, source))) return 'reason';     // v4.5
    // v2.8: NEXT on the final step of a timed run finishes it — the Assembly Run window opens to review and confirm
    // (it never confirms by itself: a click does). Same for every input (button, key, AR button, either hand).
    if (dir > 0 && this.#canFinish()) {
      this.runControls.openFinish();
      this.state.set({ lastNavigation: { dir, source, ok: true, finish: true, pos: this.seq.pos, t: Date.now() } });
      return 'finish';
    }
    const ok = dir > 0 ? this.seq.canNext : this.seq.canPrev;
    if (ok) {
      if (dir > 0) this.seq.next(); else this.seq.prev();
    }
    this.state.set({ lastNavigation: { dir, source, ok, pos: this.seq.pos, t: Date.now() } });
    return ok;
  }

  // ------------------------------------------------- v2.7 assembly run timing
  /**
   * Unit installation only: the RunRecorder times every step visit from the central navigation (Sequencer
   * 'change'), the header chip shows the run and completes it. Runs are kept on this device (IndexedDB) and, when
   * CONFIG.dashboard.apiBaseUrl is set, sent to the assembly API as well (README § Assembly & Performance Dashboard).
   */
  async #initRuns() {
    const D = CONFIG.dashboard;
    const api = window.__MF550_API_BASE__ !== undefined ? window.__MF550_API_BASE__ : D.apiBaseUrl;   // tests only override
    const remote = api ? new DataService({ apiBaseUrl: api, stepsJson: this.model.steps, targetsJson: null }) : null;
    this.runs = new RunRecorder({
      store: new RunStore(), steps: workflowSteps(this.model.steps), version: CONFIG.version,
      idleMs: D.idleMinutes * 60000, minStepMs: D.minStepSeconds * 1000, tickMs: D.tickMs, heartbeatMs: D.heartbeatMs, sync: remote && remote.pusher(),
      now: window.__MF550_RUN_CLOCK__ || (() => Date.now()),
      mode: this.production ? 'production' : 'training', autoStart: !this.production,      // v4.0: production runs start with Start
      continuous: this.production,                       // v4.5: production steps are timed on the wall clock (the step timer)
    });
    try { await this.runs.ready; } catch (err) { console.warn('[runs] timing unavailable:', err); }
    this.seq.addEventListener('change', () => this.runs.onPosition(this.seq.pos));
    const activity = () => this.runs.input();
    for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchstart']) window.addEventListener(ev, activity, { passive: true, capture: true });
    document.addEventListener('visibilitychange', () => this.runs.setVisible(!document.hidden));
    window.addEventListener('pagehide', () => this.runs.flush());
    if (this.production) {
      // v4.0 Unit Installation Production: Start / timer / planned-time playback / Finish (js/production/ProductionSession.js);
      // the training run chip is not used — the session is the run
      this.productionSession = new ProductionSession({ app: this, seq: this.seq, recorder: this.runs, steps: this.model.steps,
        targets: this.stepTargets, toast: (m) => this.#toast(m), now: window.__MF550_RUN_CLOCK__ || (() => Date.now()),
        version: CONFIG.version, dashboardHref: (id) => `dashboard.html${id ? `?run=${encodeURIComponent(id)}` : ''}`,   // v4.3: verification
        // v4.5: the pause-reason dialog (moved into the AR overlay while in AR), RESUME UNIT from the dashboard (?resume=<id>)
        els: { root: $('prod-bar'), reason: $('pause-reason') }, overlayRoot: () => (this.inAR ? $('ar-overlay') : null),
        resumeId: new URLSearchParams(location.search).get('resume'), remote,
        clearResumeParam: () => { const q = new URLSearchParams(location.search); if (q.has('resume')) { q.delete('resume'); history.replaceState(null, '', `${location.pathname}?${q}${location.hash}`); } } });
      this.#renderNavigation();                           // v4.3: locked until START
      this.runs.addEventListener('complete', (e) => { try { this.runChannel && this.runChannel.postMessage({ type: 'complete', id: e.detail && e.detail.id }); } catch { /* closed */ } });
      try { this.runChannel = new BroadcastChannel('mf550-runs'); } catch { this.runChannel = null; }
      const link = $('btn-dashboard');
      if (link) link.addEventListener('click', () => { link.href = this.#dashboardHref(); });
      return;
    }
    this.runControls = new RunControls({
      recorder: this.runs, toast: (m) => this.#toast(m),
      els: { root: $('run-ctl'), chip: $('run-chip'), chipText: $('run-chip-text'), pop: $('run-pop') },
      dashboardHref: () => this.#dashboardHref(),
      afterComplete: () => this.#resetForNextUnit(),
      startNext: () => { if (this.seq.pos !== 0) this.seq.goTo(0); },      // step 1: the next run starts with a new record
    });
    this.runs.addEventListener('change', () => this.#renderNavigation());   // FINISH RUN on the final step while a run is timed
    this.#renderNavigation();
    const link = $('btn-dashboard');
    if (link) link.addEventListener('click', () => { link.href = this.#dashboardHref(); });
    // v2.8: the dashboard (another tab) refreshes as soon as a run is completed
    try { this.runChannel = new BroadcastChannel('mf550-runs'); } catch { this.runChannel = null; }
    this.runs.addEventListener('complete', (e) => { try { this.runChannel && this.runChannel.postMessage({ type: 'complete', id: e.detail && e.detail.id }); } catch { /* closed */ } });
    // v2.9: a unit deleted in the dashboard (another tab) — if it is the run being timed here, timing stops at once and
    // nothing of it is saved again; the next run starts at step 1
    if (this.runChannel) this.runChannel.onmessage = (e) => {
      const m = e.data || {};
      if (m.type !== 'deleted' || !m.id) return;
      this.runs.discard(m.id).then((was) => { if (was) this.#toast('This unit was deleted in the dashboard: its timing stopped. A new run starts at step 1.'); });
    };
  }

  /** The final step can be finished: unit installation, a run being timed, the final step on screen. */
  #canFinish() {
    return !!(this.runs && this.runs.active && this.runControls && this.seq && this.seq.isStep && this.seq.pos === this.seq.last);
  }

  /**
   * v2.8, after a run was completed AND saved: the workflow goes back to its starting position (overview, same reset as
   * Restart: positions, animation, camera, progress), transient gesture state is cleared; the history is untouched.
   * The next run starts — with a new id — when step 1 is shown.
   */
  #resetForNextUnit() {
    if (this.gestures) this.gestures.trigger.reset();
    this.seq.restart();
  }

  /** The dashboard, with the way back to the current step. */
  #dashboardHref() {
    const pos = this.seq ? this.seq.pos : null;
    return `dashboard.html${this.seq && this.seq.isStep ? `?return=${pos + 1}` : ''}`;
  }

  // ------------------------------------------------------------- gestures
  #initGestures() {
    const store = 'mf550.gestures.';
    const prefs = {
      get: (k, d) => { try { const v = localStorage.getItem(store + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
      set: (k, v) => { try { localStorage.setItem(store + k, JSON.stringify(v)); } catch { /* storage unavailable */ } },
    };
    // window.__MF550_TEST_TRACKER__ (set before load) replaces MediaPipe in automated tests only
    const G = this.perf.settings.gestures;
    const gcfg = { ...CONFIG.gestures, fps: G.fps, worker: G.worker, analysisWidth: G.analysisWidth, delegate: G.delegate,
      camera: { ...CONFIG.gestures.camera, width: G.width, height: G.height } };
    this.gestures = new GestureController(gcfg, {
      video: $('gesture-video'),
      createTracker: window.__MF550_TEST_TRACKER__,
    });
    this.gesturePanel = new GesturePanel({
      controller: this.gestures,
      prefs,
      els: {
        panel: $('gesture-panel'), open: $('btn-gestures'), close: $('gp-close'), toggle: $('gp-toggle'),
        preview: $('gp-preview'), canvas: $('gp-canvas'), video: $('gesture-video'), home: $('viewport'),
        camera: $('gp-camera'), hand: $('gp-hand'), gesture: $('gp-gesture'),
        meter: $('gp-meter'), meterFill: $('gp-meter-fill'), msg: $('gp-msg'),
        showPreview: $('gp-show-preview'), swap: $('gp-swap'),
        chip: $('gesture-chip'), chipText: $('gesture-chip-text'), toast: $('gesture-toast'),
        overlayCanvas: $('overlay-hands'), overlayVideo: $('overlay-video'),
      },
    });
    // v2.8: either hand; 👍 / 👎 go through the same App.next() / App.prev() as the buttons (👍 on the final step of a
    // timed run opens the run window to finish it); ☝ replays the step animation like the Replay button / P key;
    // v2.9: ✋ palm up pauses / resumes the step like the Pause button / Space (v4.2: ✋ open palm shown to the camera; in
    // production the session timer stops with it — ProductionSession listens to the same pause state)
    this.gestures.addEventListener('trigger', (e) => {
      const { gesture, hand } = e.detail;
      let ok;
      if (gesture === 'point') { ok = !!(this.seq && this.seq.isStep); if (ok) this.replay('gesture'); }
      else if (gesture === 'palm') ok = this.seq && (this.seq.isStep || this.seq.paused) ? this.togglePlayback('gesture') : false;
      else ok = gesture === 'up' ? this.next('gesture') : this.prev('gesture');
      this.gesturePanel.feedback(gesture, ok, hand);
    });
    // a hand in front of the camera is operator activity for the run timing (hands-free work is not idle)
    let seen = 0;
    this.gestures.addEventListener('frame', (e) => {
      if (!this.runs || !e.detail.hands.length) return;
      const t = performance.now();
      if (t - seen >= 1000) { seen = t; this.runs.input(); }
    });
    this.gestures.addEventListener('status', (e) => this.state.set({ gesture: e.detail.phase }));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.gestures.suspend('hidden'); else this.gestures.resume('hidden');
    });
    window.addEventListener('pagehide', () => this.gestures.dispose());
  }

  #toggleExplode() {
    this.#goToUser(this.seq.pos === EXPLODED ? ASSEMBLED : EXPLODED, 'explode');
  }

  /** Keep the model framed beside (desktop) or below (phone) the step card. */
  #trackInsets() {
    let raf = 0;
    const update = () => {
      raf = 0;
      if (this.inAR) return;
      const vp = $('viewport').getBoundingClientRect();
      const c = $('step-card').getBoundingClientRect();
      if (!vp.width || !c.width) return;
      // v2.9: a collapsed card is a short bar along the top: the view keeps its full width below it
      const card = $('step-card');
      const collapsed = card.classList.contains('is-collapsed');
      // v3.1: the hardware panel floats on the left, directly below the step card (desktop / landscape tablet; the CSS
      // turns it into a strip along the bottom of the view at ≤ 860 px). Its top follows the card; its height is what is
      // left down to the view's bottom edge (it scrolls inside), so it never covers the card or the transport bar.
      const tray = $('hw-tray');
      const stacked = !!tray && !window.matchMedia('(max-width: 860px)').matches;
      let cr = c;
      if (tray) {
        // a tall step card scrolls inside so the panel keeps the room it needs (up to 42 % of the view) — nothing runs off the view
        const inner = card.querySelector('.step-card-inner');
        const shown = stacked && !tray.hidden && !collapsed;
        let cap = 0;
        if (shown && inner) {
          const want = Math.min(tray.querySelector('.hw-tray-head').offsetHeight + $('hw-cards').scrollHeight + 4, Math.round(vp.height * 0.42));
          const chrome = card.offsetHeight - inner.clientHeight;
          const room = vp.height - 16 - 8 - 16 - Math.max(150, want);
          if (chrome + inner.scrollHeight > room) cap = Math.max(96, Math.round(room - chrome));
        }
        card.classList.toggle('is-capped', cap > 0);
        card.style.setProperty('--card-inner-max', cap > 0 ? `${cap}px` : '');
        if (cap > 0) cr = card.getBoundingClientRect();
        const top = Math.round(cr.bottom - vp.top + 8);
        tray.style.setProperty('--hw-top', stacked ? `${top}px` : '');
        tray.style.setProperty('--hw-max', stacked ? `${Math.max(120, Math.round(vp.height - top - 16))}px` : '');
      }
      const tr = tray && !tray.hidden ? tray.getBoundingClientRect() : null;
      const beside = c.width < vp.width * 0.6 && (!collapsed || (stacked && !!tr && tr.width > 0));
      // the model is framed right of the left column (card and hardware panel)
      const leftEdge = Math.max(collapsed ? 0 : cr.right, stacked && tr && tr.width ? tr.right : 0);
      this.viewer.setInsets(beside
        ? { left: leftEdge - vp.left + 8, top: 0, right: 0 }
        : { left: 0, top: Math.round((c.bottom - vp.top + 8) / 24) * 24 });   // quantised: no jitter per step
    };
    const ro = new ResizeObserver(() => { if (!raf) raf = requestAnimationFrame(update); });
    ro.observe($('viewport'));
    ro.observe($('step-card'));
    ro.observe($('hw-tray'));
    this.updateInsets = () => { if (!raf) raf = requestAnimationFrame(update); };
    update();
  }

  /** Enable/disable PREVIOUS / NEXT (step card, transport and AR overlay) from the state. */
  #renderNavigation() {
    const { seq } = this;
    const finish = this.#canFinish();
    const lock = this.#prodLocked();                      // v4.3: production — no navigation before START
    for (const id of ['btn-prev', 'ar-prev']) $(id).disabled = lock || !seq.canPrev;
    $('btn-next').disabled = lock || (!seq.canNext && !finish);
    $('ar-next').disabled = lock || !seq.canNext;         // in WebXR AR the run window is not shown: finish after leaving AR
    $('btn-explode').disabled = lock; $('ar-explode').disabled = lock;
    document.body.classList.toggle('prod-locked', lock);
    $('ar-replay').disabled = !seq.isStep;
    const N = this.model.stepCount;
    const nb = $('btn-next');
    if (nb.classList.contains('is-finish') !== finish) {
      nb.classList.toggle('is-finish', finish);
      nb.querySelector('span').innerHTML = finish ? 'Finish<b> run</b>' : 'Next<b> step</b>';
      nb.title = finish ? 'Finish the assembly run: review and confirm (→)' : 'Next step (→)';
    }
    if (lock) { nb.title = 'Press START first: the production session has not started'; nb.setAttribute('aria-label', 'Next step (locked until START)'); return; }
    nb.setAttribute('aria-label', finish ? `Finish the assembly run (step ${N} of ${N} done): open the Assembly Run window to confirm`
      : seq.canNext ? `Next step (${seq.isStep ? `step ${seq.pos + 2} of ${N}` : seq.pos === ASSEMBLED ? 'parts kit' : `step 1 of ${N}`})`
        : 'Next step (final step reached)');
    $('btn-prev').setAttribute('aria-label', seq.canPrev ? 'Previous step' : 'Previous step (first position)');
  }

  // -------------------------------------------------------------- narration
  #initNarration() {
    this.narrator = new Narrator(CONFIG.narration);
    this.narrator.addEventListener('notice', (e) => this.#toast(e.detail.message));
    let lastVoice = null;
    const sync = (d) => {
      const v = d.voice;
      if (!v) lastVoice = null;
      else if (!lastVoice || lastVoice.name !== v.name) lastVoice = v;
      this.state.set({ narration: d.status, muted: d.muted, voice: lastVoice, narrationEngine: d.engine });
    };
    this.narrator.addEventListener('state', (e) => sync(e.detail));
    sync({ status: this.narrator.status, muted: this.narrator.muted, voice: null });
    this.narrationControls = new NarrationControls({
      narrator: this.narrator,
      state: this.state,
      rates: CONFIG.narration.rates,
      isLastStep: () => this.seq.pos === this.seq.last,
      onReplay: () => this.replay('button'),
      onPlay: () => this.togglePlayback('button'),
      els: {
        root: $('narration'), play: $('nar-play'), playLabel: $('nar-play-label'), replay: $('nar-replay'),
        mute: $('nar-mute'), muteLabel: $('nar-mute-label'), status: $('nar-status'), settings: $('nar-settings'),
        pop: $('nar-pop'), voiceSel: $('nar-voice'), rateSel: $('nar-rate'), voiceKind: $('nar-voice-kind'),
        volume: $('nar-volume'), volumeOut: $('nar-volume-out'), volumeRow: $('nar-volume-row'),
        arVoice: $('ar-voice'), arMute: $('ar-mute'),
      },
    });
  }

  /** Stop the previous narration at once; start this position's script after a short debounce. */
  #narrate(pos) {
    clearTimeout(this.narrationTimer);
    this.narrator.stop();
    this.narrationTimer = setTimeout(() => {
      if (this.seq.pos !== pos) return;            // user moved on in the meantime
      // v2.9: paused before the voice started (within the short debounce): load it, play it on resume
      const paused = this.seq.paused;
      if (paused) this.narrationPausedByPlayback = true;
      this.narrator.load(pos, narrationText(this.model, pos), { ...narrationKeys(this.model, pos), autoplay: !paused });
    }, CONFIG.narration.startDelayMs);
  }

  // ------------------------------------------------------- v3.0 hardware and work area
  async #initHardware() {
    try { this.hardware = await HardwareCatalog.load(this.tut.modelDir); } catch (err) { console.warn('[hardware]', err); this.hardware = null; return; }
    this.hwTray = new HardwareTray({
      root: $('hw-tray'), list: $('hw-cards'), toggle: $('hw-tray-toggle'), count: $('hw-tray-count'), catalog: this.hardware,
      onSelect: (item) => {                      // a card selects its parts in 3D (and the BOM row)
        const ids = item.nodes.filter((id) => this.model.node(id) && this.model.rowByNode.get(id));
        if (ids.length) this.select({ row: this.model.rowByNode.get(ids[0]), nodeIds: ids });
      },
    });
    this.details.hardwareOf = (id) => this.hardware.byNode.get(id) || null;
  }

  #initWorkArea() {
    const open = (start, opts) => this.openWorkArea(start, opts);
    $('btn-workarea').addEventListener('click', () => open('overview'));
    $('prep-workarea').addEventListener('click', () => open('overview'));
    $('prep-clipnuts').addEventListener('click', () => open('prep', { play: false }));
    this.bom.addEventListener('open-prep', () => open('prep', { play: false }));
  }

  /** v3.0: open the work area ('overview' | 'prep' | station id), the assembly viewer suspended meanwhile. */
  async openWorkArea(start = 'overview', { play = true, step = null } = {}) {
    if (!this.workArea) {
      const { WorkArea } = await import('./workarea/WorkArea.js');
      const el = (id) => $(id);
      this.workArea = new WorkArea({
        root: el('work-area'), base: 'assets/', catalog: this.unit ? this.hardware : null,
        els: { canvas: el('wa-canvas'), tags: el('wa-tags'), info: el('wa-info'), stations: el('wa-stations'), progress: el('wa-progress'),
          play: el('wa-play'), playLabel: el('wa-play-label'), prev: el('wa-prev'), next: el('wa-next'), replay: el('wa-replay'),
          overview: el('wa-overview'), close: el('wa-close'), stepSel: el('wa-step'),
          voice: el('wa-voice'), voicePlay: el('wa-voice-play'), voiceLabel: el('wa-voice-label'), voiceReplay: el('wa-voice-replay'),
          voiceMute: el('wa-voice-mute'), voiceMuteLabel: el('wa-voice-mute-label'), voiceVol: el('wa-voice-vol') },
        // v3.1: its own narrator (same natural voice and settings): the assembly narration stays paused underneath and resumes on exit
        narrator: new Narrator(CONFIG.narration),
        perf: this.perf.settings,                         // v3.2: resolution, MSAA and shadows follow the performance profile
        onGoToStep: (k) => this.#workAreaGoTo(k - 1),
        onStart: () => this.#workAreaGoTo(this.unit ? 0 : -1),
        onClose: () => {
          // v3.1: one mute for both voices (the setting is stored once) — the assembly narration follows a change made in the work area
          if (this.narrator && this.workArea.narrator && this.narrator.muted !== this.workArea.narrator.muted) this.narrator.setMuted(this.workArea.narrator.muted);
          this.viewer.suspended = false; this.viewer.requestRender();
          if (this.waPaused && this.seq.paused) this.togglePlayback('workarea');
          this.waPaused = false;
          $('btn-workarea').setAttribute('aria-expanded', 'false');
          $('btn-workarea').focus();
        },
      });
    }
    this.waPaused = false;
    if (!this.seq.paused && this.seq.isStep) { this.togglePlayback('workarea'); this.waPaused = true; }   // the step waits (animation, voice)
    else if (!this.seq.isStep && this.narrator) this.narrator.stop();
    // v3.1: never two voices — any assembly narration still sounding is paused while the work area narrates
    if (this.narrator && ['speaking', 'loading'].includes(this.narrator.status)) { this.narrator.pause(); this.narrationPausedByPlayback = true; }
    if (this.narrator && this.workArea.narrator && this.workArea.narrator.muted !== this.narrator.muted) this.workArea.narrator.setMuted(this.narrator.muted);
    this.viewer.suspended = true;
    $('btn-workarea').setAttribute('aria-expanded', 'true');
    await this.workArea.open(start, { play, step: step ?? (this.unit && this.seq.isStep ? this.seq.pos + 1 : null) });
  }

  /** From the work area to a step of the unit installation (the parts tutorial switches to it). */
  #workAreaGoTo(index) {
    this.waPaused = false;
    if (this.unit) { if (index >= 0) this.#goToUser(index, 'workarea'); return; }
    try { localStorage.setItem('mf550.tutorial', 'unit'); } catch { /* storage unavailable */ }
    const q = new URLSearchParams(location.search); q.set('tutorial', 'unit');
    location.href = `${location.pathname}?${q}${index >= 0 ? `#step=${index + 1}` : ''}`;
  }

  // ------------------------------------------------------- position change
  #onPosition() {
    const { seq, model } = this;
    this.narrationPausedByPlayback = false;      // v2.9: a new position plays (goTo ends a pause)
    const pos = seq.pos;
    const N = model.stepCount;
    if (this.kitView) this.kitView.setActive(pos === EXPLODED);   // v4.3: the kit turns and is labelled (identity elsewhere)
    this.cameraCtl.onPosition(pos);            // close-up of this step's components (smooth move)
    if (this.unit) {
      // v2.1: operations seen from below (base clip nuts, impeller lift, bellmouth) and the components
      // view (parts staged below the base) hide the floor shadow, which would cover the view
      const st = seq.isStep ? model.steps[pos] : null;
      this.viewer.contactShadow.visible = !((st && st.camera && (st.camera.underside || st.camera.noShadow)) || pos === EXPLODED);   // v2.5: noShadow (storage)
      this.viewer.requestRender();
    }
    const t = positionText(model, pos);

    $('step-badge').textContent = t.badge;
    $('step-kind').textContent = t.kind;
    $('step-title').innerHTML = t.title;
    $('step-mini').textContent = $('step-title').textContent;          // v2.9: title of the collapsed card
    this.#renderStepTarget(pos);
    $('step-desc').textContent = t.desc;
    const comps = $('step-components');
    if (this.unit && this.hardware && seq.isStep) {
      // v3.0: one line per hardware item of the step with its supplier and vendor P/N (assets/unit/hardware.json), then the tools
      t.components = this.hardware.cardHtml(pos, (model.steps[pos].tools || []).map((x) => x.label));
    }
    comps.hidden = !t.components;
    comps.innerHTML = t.components || '';
    if (this.hwTray) { this.hwTray.setPosition(seq.isStep ? pos : -1); if (this.updateInsets) this.updateInsets(); }
    const prep = $('step-prep');                 // v3.0: before the numbered steps: work area tour and clip-nut preparation
    prep.hidden = !(this.unit && this.hardware && !seq.isStep);
    if (!prep.hidden) {
      const p = this.hardware.prep;
      // v4.0: all clip nuts are one item, counted out together in one position for step 2 (where they are all installed)
      $('step-prep-text').textContent = `Review the work area and its tools, then count out the ${p.total} clip nuts of the unit together for step `
        + `${[...new Set(p.groups.map((g) => g.step))].join(', ')}.`;
    }
    const chk = $('step-check');            // v2.3: operator check with an icon (e.g. listen to the impeller)
    const st2 = seq.isStep ? model.steps[pos] : null;
    chk.hidden = !(st2 && st2.check);
    if (st2 && st2.check) chk.innerHTML = `${CHECK_ICONS[st2.check.icon] || ''}<span>${esc(st2.check.text)}</span>`;
    const note = $('step-note');
    note.hidden = !t.note;
    if (t.note) note.innerHTML = `<span>${esc(t.note)}</span>`;     // v2.1: neutral note, no warning icon

    this.bom.setPosition(pos);
    this.#refreshAppearance();

    // progress
    $('progress-fill').style.width = `${seq.progress() * 100}%`;
    this.tickEls.forEach((el, k) => {
      el.classList.toggle('done', k < pos);
      el.classList.toggle('cur', k === pos);
    });
    const installed = model.partsInstalledBefore(pos >= N ? N : Math.max(0, pos) + (seq.isStep ? 1 : 0));
    $('progress-label').textContent = seq.isStep ? `Step ${pos + 1} / ${N}` : pos === ASSEMBLED ? `Overview · 0 / ${N}` : `Parts kit · 0 / ${N}`;
    const where = !seq.isStep ? '' : this.unit ? ` · phase ${model.steps[pos].phase}` : ` · in ${displayName(model.node(model.steps[pos].assembly))}`;
    $('progress-sub').textContent = `${pos === ASSEMBLED ? model.meta.partInstances : installed} / ${model.meta.partInstances} parts placed${where}`;
    $('progress').setAttribute('aria-valuenow', String(pos + 2));
    $('progress').setAttribute('aria-valuetext', $('progress-label').textContent);
    const exploded = pos === EXPLODED;
    $('btn-explode').setAttribute('aria-pressed', exploded);
    $('ar-explode').classList.toggle('is-on', exploded);

    this.#syncStepCallout();

    const hash = seq.isStep ? `#step=${pos + 1}` : '';
    if (location.hash !== hash) history.replaceState(null, '', location.pathname + location.search + hash);
    this.state.set({ position: pos });
    this.#renderNavigation();
    this.#updateAROverlay();
    this.#narrate(pos);
  }

  /** Step balloon; hidden when the selection balloon already points at the same BOM item. */
  #syncStepCallout() {
    const { seq, model } = this;
    if (!seq.isStep) { this.stepCallout.hide(); return; }
    const s = model.steps[seq.pos];
    if (this.unit) {
      const ids = s.nodes.length ? s.nodes : s.focus;
      if (!ids.length || ids.length > 40) { this.stepCallout.hide(); return; }
      const at = s.camera && s.camera.calloutAt;              // v4.1: keyed installation location (model frame) instead of the moving parts
      this.stepCallout.set(ids.map((id) => this.loaded.objects.get(id)), null, s.title, s.camera && s.camera.callout,
        at ? () => this.#calloutAnchor(at) : null);
      return;
    }
    if (this.selection && this.selection.row.item === s.item) { this.stepCallout.hide(); return; }
    this.stepCallout.set(s.nodes.map((id) => this.loaded.objects.get(id)), null, `${s.qty > 1 ? s.qty + '× ' : ''}${displayName(model.node(s.nodes[0]).kind === 'assembly' ? model.node(s.nodes[0]) : s)}`);
  }

  /** v4.1: world position of a step's keyed callout anchor ([t, x, y, z], model frame, eased between keys) at the step clock. */
  #calloutAnchor(keys) {
    const t = this.seq.t, v = this._calloutV || (this._calloutV = new THREE.Vector3());
    let i = 0; while (i < keys.length - 1 && keys[i + 1][0] <= t) i++;
    const a = keys[i], b = keys[Math.min(i + 1, keys.length - 1)];
    const u0 = b[0] > a[0] ? Math.max(0, Math.min(1, (t - a[0]) / (b[0] - a[0]))) : 0, u = u0 * u0 * (3 - 2 * u0);
    v.set(a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u, a[3] + (b[3] - a[3]) * u);
    if (this.rig && this.rig.carrier) v.applyMatrix4(this.rig.carrier);
    return this.loaded.root.localToWorld(v);
  }

  #refreshAppearance() {
    if (!this.appearance) return;
    if (this.unit) { this.#refreshUnitAppearance(); return; }
    const { seq, model } = this;
    const pos = seq.pos;
    const active = seq.isStep ? this.activeParts[pos] : null;
    const context = seq.isStep ? this.stepContext[pos] : null;
    const sel = this.selection ? this.selection.partSet : null;
    for (const id of model.partIds) {
      let st = STATE.NORMAL;
      if (active) {
        if (active.has(id)) st = STATE.ACTIVE;
        else if (this.opts.ghost) {
          // outside the sub-assembly being built, or not installed yet → ghost
          const s = model.node(id).effectiveStep;
          if ((context && !context.has(id)) || (s !== null && s > pos)) st = STATE.GHOST;
        }
      }
      if (sel) {
        if (sel.has(id)) st = STATE.SELECTED;
        else if (this.opts.isolate) st = STATE.GHOST;
      }
      this.appearance.set(id, st);
    }
  }

  /**
   * v2.0 unit tutorial: parts of later steps are not installed yet (hidden); the parts of the
   * current step are highlighted; in steps inside the unit (camera.xray) the rest is ghosted.
   */
  #refreshUnitAppearance() {
    const { seq, model } = this;
    const pos = seq.pos;
    const cam = seq.isStep ? model.steps[pos].camera : null;
    // v2.5: camera.xrayUntil — the step's x-ray view (and its highlight) ends at that time: the unit is seen closed again
    // (e.g. the gauge is read from the front after the impeller animation)
    const after = !!(cam && cam.xrayUntil !== undefined && seq.t >= cam.xrayUntil);
    const before = !!(cam && cam.xrayFrom !== undefined && seq.t < cam.xrayFrom);     // v3.0: x-ray starts later (unit turned over first)
    const xray = !!(cam && cam.xray && !after && !before);
    this.xrayOn = xray;
    let active = seq.isStep ? (after ? new Set() : this.activeParts[pos]) : null;
    // v2.6: inspection step — only the rivets of the face in view are highlighted (camera.inspect windows), the body stays plain
    this.inspectWin = -1;
    let keep = null;                                  // v4.0: caulking inspection — the walls and joined parts stay solid in x-ray
    if (cam && cam.inspect) {
      this.inspectWin = cam.inspect.findIndex((w) => seq.t >= w.t[0] && seq.t <= w.t[1]);
      active = new Set(this.inspectWin >= 0 ? cam.inspect[this.inspectWin].parts : []);
      if (this.inspectWin >= 0 && cam.inspect[this.inspectWin].keep) keep = new Set(cam.inspect[this.inspectWin].keep);
      else if (xray && cam.inspect.some((w) => w.keep)) keep = new Set(cam.inspect.find((w) => w.keep).keep);   // between two points
    }
    const soft = seq.isStep && model.steps[pos].camera && model.steps[pos].camera.highlight === 'soft';   // v2.3
    const sel = this.selection ? this.selection.partSet : null;
    if (this.rig) this.rig.setDecalAlpha(xray && this.opts.ghost ? XRAY.decalAlpha : 1);
    for (const id of model.partIds) {
      const n = model.node(id), s = n.step;
      let st = STATE.NORMAL;
      // v2.5: parts packed separately (never fitted) show only in the components view; parts removed again (Fibre Bed
      // Filter after the electrical test) are gone after their removal step and from the overview of the finished unit
      if (n.loose && pos !== EXPLODED) st = STATE.HIDDEN;
      else if (n.removed !== undefined && n.removed !== null && (pos === ASSEMBLED || (seq.isStep && pos > n.removed))) st = STATE.HIDDEN;
      else if (seq.isStep) {
        if (s !== null && s > pos) st = STATE.HIDDEN;
        else if (active.has(id)) st = soft ? STATE.SOFT : STATE.ACTIVE;
        else if (xray && this.opts.ghost && !(keep && keep.has(id))) st = STATE.GHOST;
      }
      if (sel && st !== STATE.HIDDEN) {
        if (sel.has(id)) st = STATE.SELECTED;
        else if (this.opts.isolate) st = STATE.GHOST;
      }
      this.appearance.set(id, st);
    }
  }

  /** v2.6: re-apply the appearance when the inspection moves on to the next face (camera.inspect). */
  #inspectPhase() {
    const { seq, model } = this;
    if (!seq.isStep) return;
    const cam = model.steps[seq.pos].camera;
    if (!cam || !cam.inspect) return;
    const w = cam.inspect.findIndex((x) => seq.t >= x.t[0] && seq.t <= x.t[1]);
    if (w !== this.inspectWin) { this.#refreshUnitAppearance(); this.viewer.requestRender(); }
  }

  /** v2.5: re-apply the appearance when a step's timed x-ray phase starts or ends (camera.xrayUntil). */
  #xrayPhase() {
    const { seq, model } = this;
    if (!seq.isStep) return;
    const cam = model.steps[seq.pos].camera;
    if (!cam || (cam.xrayUntil === undefined && cam.xrayFrom === undefined)) return;
    const want = !!(cam.xray && (cam.xrayUntil === undefined || seq.t < cam.xrayUntil) && (cam.xrayFrom === undefined || seq.t >= cam.xrayFrom));
    if (want !== this.xrayOn) { this.#refreshUnitAppearance(); this.viewer.requestRender(); }
  }

  // ---------------------------------------------------------- tutorial switch (v2.0)
  #initTutorialSwitch() {
    // v4.0: the switch offers the two unit-installation sections — Training and Production (Parts Assembly is no longer offered)
    const box = $('tutorial-switch');
    if (!box) return;
    const cur = this.unit ? this.mode : null;
    box.setAttribute('aria-label', 'Section');
    box.innerHTML = Object.entries(CONFIG.modes).map(([k, t]) => `<button type="button" role="radio" data-mode="${k}" aria-checked="${k === cur}" class="${k === cur ? 'is-on' : ''}">${t.label}</button>`).join('');
    box.addEventListener('click', (e) => {
      const b = e.target.closest('[data-mode]');
      if (!b || b.dataset.mode === cur) return;
      try { localStorage.setItem('mf550.mode', b.dataset.mode); localStorage.setItem('mf550.tutorial', 'unit'); } catch { /* storage unavailable */ }
      const q = new URLSearchParams(location.search); q.set('mode', b.dataset.mode); q.delete('tutorial');
      location.href = `${location.pathname}?${q}`;
    });
  }

  /** Is a part drawn opaque at a position? (mirrors #refreshAppearance; used for camera sight lines) */
  #isSolid(id, pos) {
    if (!this.opts.ghost || pos < 0 || pos >= this.model.stepCount) return true;
    if (this.activeParts[pos].has(id)) return true;
    const context = this.stepContext[pos];
    const s = this.model.node(id).effectiveStep;
    return !((context && !context.has(id)) || (s !== null && s > pos));
  }

  /** Auto camera toggle (tool-focus), the "paused" chip with Refocus, and the C key. */
  #initCameraUI() {
    let auto = true;
    try { const v = localStorage.getItem('mf550.camera.auto'); if (v !== null) auto = JSON.parse(v) !== false; } catch { /* default */ }
    if (!auto) this.#setOpt('focus', false);
    const chip = $('cam-chip');
    const render = () => {
      const mode = this.cameraCtl.mode;
      chip.hidden = mode !== 'paused';
      $('tool-focus').classList.toggle('is-paused', mode === 'paused');
      $('tool-focus').title = mode === 'off' ? 'Automatic camera: off (click to turn on)'
        : mode === 'paused' ? 'Automatic camera: paused because you moved the view'
          : 'Automatic camera: follows each step (click to turn off)';
      this.state.set({ camera: mode });
    };
    this.cameraCtl.addEventListener('state', render);
    $('cam-refocus').addEventListener('click', () => this.cameraCtl.refocus());
    render();
  }

  // -------------------------------------------------------------- selection
  /**
   * @param {{row: object, partId?: string, nodeIds?: string[]}|null} sel
   */
  select(sel) {
    const m = this.model;
    if (!sel || !sel.row) {
      this.selection = null;
      this.bom.setSelected(null);
      this.details.show(null);
      this.selCallout.hide();
      this.state.set({ selection: null });
      if (this.opts.isolate) this.#setOpt('isolate', false);
      this.#syncStepCallout();
      this.#refreshAppearance();
      this.#updateAROverlay();
      return;
    }
    const nodeIds = sel.nodeIds ?? (sel.partId ? [sel.partId] : sel.row.nodes);
    const partSet = new Set(nodeIds.flatMap((id) => m.partsUnder(id)));
    this.selection = { ...sel, nodeIds, partSet };
    this.state.set({ selection: sel.row.item });
    this.details.show(this.selection);          // first: it changes the BOM panel height
    this.bom.setSelected(sel.row.item);
    this.selCallout.set(nodeIds.map((id) => this.loaded.objects.get(id)), null, displayName(sel.row));
    this.#syncStepCallout();
    this.#refreshAppearance();
    this.#updateAROverlay();
    if (window.matchMedia('(max-width: 860px)').matches && !this.inAR) $('sidebar').classList.add('is-open');
  }

  #zoomToSelection() {
    if (!this.selection) return;
    this.cameraCtl.pauseByUser();
    const box = new THREE.Box3();
    for (const id of this.selection.nodeIds) box.union(this.viewer.boxOf(this.loaded.objects.get(id)));
    const size = box.getSize(new THREE.Vector3()).length();
    box.expandByScalar(Math.max(size * 0.8, 0.08));
    this.viewer.frame(box, true, 1.1);
  }

  #onPick(partId) {
    if (!partId) { this.select(null); return; }
    this.select({ row: this.model.rowByNode.get(partId), partId });
  }

  #initViewportInput() {
    const canvas = this.viewer.renderer.domElement;
    let down = null;
    canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
    canvas.addEventListener('pointerup', (e) => {
      if (!down) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      const dt = performance.now() - down.t;
      down = null;
      if (moved > 6 || dt > 500) return;
      this.#onPick(this.picker.pick(e.clientX, e.clientY, canvas.getBoundingClientRect()));
    });
  }

  #initKeyboard() {
    window.addEventListener('keydown', (e) => {
      if (e.target.closest && e.target.closest('input, select, textarea, dialog')) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (this.workArea && this.workArea.isOpen) {           // v3.0: the work area has its own keys (Esc, Space, arrows)
        if (!e.target.closest || !e.target.closest('#work-area')) this.workArea.root.dispatchEvent(new KeyboardEvent('keydown', { key: e.key, bubbles: false }));
        return;
      }
      const k = e.key;
      if (k === ' ') { this.togglePlayback('key'); e.preventDefault(); }
      else if (k === 'ArrowRight' || k === 'PageDown') { this.next('key'); e.preventDefault(); }
      else if (k === 'ArrowLeft' || k === 'PageUp') { this.prev('key'); e.preventDefault(); }
      else if (k === 'm' || k === 'M') this.narrator.setMuted(!this.narrator.muted);
      else if (k === 'p' || k === 'P') this.replay('key');
      else if (k === 'e' || k === 'E') this.#toggleExplode();
      else if (k === 'r' || k === 'R') this.restart('key');
      else if (k === 'f' || k === 'F') { this.cameraCtl.pauseByUser(); this.viewer.frame(); }
      else if (k === 'c' || k === 'C') this.cameraCtl.refocus();
      else if (k === 'g' || k === 'G') this.#setOpt('ghost', !this.opts.ghost);
      else if (k === 'i' || k === 'I') this.#setOpt('isolate', !this.opts.isolate);
      else if (k === '[') this.togglePanel && this.togglePanel();
      else if (k === 'Escape') this.select(null);
    });
  }

  #updateCallouts() {
    const cam = this.viewer.activeCamera();
    let w, h;
    if (this.inAR) { w = window.innerWidth; h = window.innerHeight; }
    else if (this.perf.settings.calloutsOnRender) { w = this.viewer.width; h = this.viewer.height; }   // cached on resize (no layout read)
    else { const r = this.viewer.container; w = r.clientWidth; h = r.clientHeight; }
    this.stepCallout.update(cam, w, h);
    this.selCallout.update(cam, w, h);
    if (this.kitView) this.kitView.updateLabels(cam, w, h, this.inAR ? null : this.viewer.insets);
  }

  // --------------------------------------------------------------------- AR
  async #initAR() {
    this.arCaps = await detectAR();
    const btn = $('btn-ar');
    btn.disabled = false;
    btn.addEventListener('click', () => this.#onARButton());
    const slug = CONFIG.productName.replace(/\s+/g, '-');
    // v2.9: the unit tutorial bakes its own step motion (UnitRig tracks) into one USDZ per position
    this.quickLook = this.unit
      ? new UnitQuickLook({ viewer: this.viewer, appearance: this.appearance, model: this.model, rig: this.rig, seq: this.seq, kitView: this.kitView })
      : new QuickLook({
        viewer: this.viewer, appearance: this.appearance, model: this.model, explode: this.explode,
        fileName: `${slug}-assembly.usdz`,
        staticUrl: `${CONFIG.modelDir}${this.model.meta.product}-assembly.usdz`,   // optional pre-built file (internal name)
      });
    // fallback without immersive AR: the camera picture behind the 3D view (not AR)
    this.cameraView = new CameraOverlay({ container: $('viewport'), video: $('overlay-video'), constraints: this.perf.settings.overlayCamera });
    this.cameraView.addEventListener('state', (e) => {
      const on = e.detail.active;
      $('overlay-banner').hidden = !on;
      // v2.8: gestures analyse the overlay's own picture (one camera, one stream) and return to their camera after
      this.gestures.useSource(on ? $('overlay-video') : null);
      if (e.detail.error) this.#toast(e.detail.error.name === 'NotAllowedError'
        ? 'Camera permission denied: the camera overlay needs the camera. The 3D viewer keeps working.'
        : `Camera overlay unavailable: ${e.detail.error.message || e.detail.error.name}`);
      this.#renderARButton();
    });
    $('overlay-exit').addEventListener('click', () => this.cameraView.stop());
    window.addEventListener('pagehide', () => this.cameraView.stop());
    this.#renderARButton();
    this.#bindAROverlay();
  }

  /** AR button: state dot + label + tooltip from the capability check (never claims AR it cannot start). */
  #renderARButton() {
    const btn = $('btn-ar');
    const caps = this.arCaps;
    if (!caps) return;
    const state = this.inAR ? 'active' : this.cameraView && this.cameraView.active ? 'overlay' : caps.state;
    btn.dataset.ar = state;
    const label = {
      active: 'AR active', overlay: 'Exit camera view', supported: 'View in AR',
      'needs-permission': 'AR: allow camera', unavailable: 'AR options',
    }[state] || 'View in AR';
    $('btn-ar-label').textContent = label;
    btn.title = state === 'overlay' ? 'Close the camera overlay (not AR)' : caps.reason;
    btn.setAttribute('aria-label', `${label}. ${caps.reason}`);
    this.state.set({ ar: state });
  }

  async #onARButton() {
    if (this.cameraView.active) { this.cameraView.stop(); return; }
    // start at once while the click still counts as a user gesture (required by requestSession)
    if (this.arCaps.mode === 'webxr' && this.arCaps.state === 'supported') { this.#startWebXR(); return; }
    this.arCaps = await detectAR();            // permissions may have changed since the page loaded
    this.#renderARButton();
    this.#openARDialog();
  }

  async #startCameraView() {
    $('ar-dialog').close();
    // v2.8: one camera user at a time — the gesture camera is released first; once the overlay runs, gestures
    // analyse its picture (useSource in the 'state' listener). A failed start leaves gestures on their own camera.
    this.gestures.suspend('overlay');
    try { await this.cameraView.start(); } catch { /* reported through the 'state' event */ }
    this.gestures.resume('overlay');
  }

  async #startWebXR() {
    if (!this.xr) {
      this.xr = new WebXRSession({
        viewer: this.viewer,
        overlay: $('ar-overlay'),
        picker: this.picker,
        onSelect: (id) => this.#onPick(id),
        onStart: () => {
          this.inAR = true;
          if (this.productionSession) this.productionSession.relocateReason();   // v4.5: the pause-reason dialog into the AR overlay
          this.cameraCtl.setAR(true);
          this.#renderARButton();
          this.gestures.suspend('ar');        // WebXR owns the camera during the session
          this.edgesBeforeAR = this.opts.edges;
          if (this.opts.edges) this.#setOpt('edges', false);
          $('ar-overlay').prepend($('callout-layer'));
          $('ar-hint').hidden = false;
          $('ar-hint').textContent = 'Move your phone slowly to detect the floor';
          $('ar-controls').hidden = true;
          $('ar-info').hidden = true;
          this.#setARDetails(this.unit && this.arDetails !== false);     // v2.9: unit tutorial: instructions shown
          this.#updateAROverlay();
        },
        onEnd: ({ requested } = {}) => {
          this.inAR = false;
          if (this.productionSession) this.productionSession.relocateReason();   // v4.5: back into the page
          // v2.9: an end the user did not ask for (system, tracking, browser) is explained — nothing is lost
          if (!requested) this.#toast('The AR session was ended by the browser or the device. Your step is kept: press View in AR to continue.');
          this.cameraCtl.setAR(false);
          this.#renderARButton();
          this.gestures.resume('ar');
          $('viewport').prepend($('callout-layer'));
          if (this.edgesBeforeAR) this.#setOpt('edges', true);
          setTimeout(() => {
            if (this.cameraCtl.mode === 'auto') this.cameraCtl.focus(this.seq.pos, { instant: true });
            else this.viewer.frame(undefined, false);
          }, 50);
        },
        onScale: (s) => {
          const r = Math.abs(s - 1) < 0.01 ? '1:1' : s < 1 ? `1:${(1 / s).toFixed(1)}` : `${s.toFixed(1)}:1`;
          $('ar-scale').textContent = `Scale ${r}`;
          $('ar-scale-toggle').textContent = r;
        },
      });
    }
    // release the gesture camera / camera overlay before ARCore opens the camera (one camera user at a time);
    // gestures are suspended FIRST so that closing the overlay does not reopen the gesture camera
    this.gestures.suspend('ar');
    if (this.cameraView && this.cameraView.active) this.cameraView.stop();
    try {
      await this.xr.start();
      this.xr.onScale(this.xr.scale);
    } catch (err) {
      this.gestures.resume('ar');
      console.error(err);
      if (err && (err.name === 'NotAllowedError' || err.name === 'SecurityError')) this.arCaps.state = 'needs-permission';
      this.arCaps.reason = arErrorText(err, this.arCaps.browser.name);
      this.#renderARButton();
      this.#toast(this.arCaps.reason);
    }
  }

  #bindAROverlay() {
    const ov = $('ar-overlay');
    $('ar-exit').addEventListener('click', () => this.xr && this.xr.end());
    $('ar-reposition').addEventListener('click', () => {
      this.xr && this.xr.reposition();
      $('ar-hint').hidden = false;
    });
    // v4.2: confirm the previewed placement, turn 45°, reset (confirmed spot, real size, facing the user)
    $('ar-place').addEventListener('click', () => { if (this.xr) this.xr.confirm(); });
    $('ar-rotate').addEventListener('click', () => this.xr && this.xr.rotateBy(45));
    $('ar-reset').addEventListener('click', () => this.xr && this.xr.reset());
    ov.addEventListener('ar-status', (e) => this.#arStatus(e.detail));
    $('ar-prev').addEventListener('click', () => this.prev('ar'));
    $('ar-next').addEventListener('click', () => this.next('ar'));
    $('ar-replay').addEventListener('click', () => { if (this.seq.isStep) this.replay('ar'); });     // v2.9: same as Replay / P / ☝
    $('ar-details').addEventListener('click', () => { this.arDetails = $('ar-step-body').hidden; this.#setARDetails(this.arDetails); });
    ov.addEventListener('ar-tracking-state', (e) => {                                    // v2.9: tracking lost after placing
      if (!this.xr || this.xr.placing) return;
      $('ar-hint').textContent = 'Tracking lost: move your phone slowly over the floor';
      $('ar-hint').hidden = !e.detail.lost;
    });
    ov.addEventListener('ar-visibility', (e) => {
      if (e.detail.state !== 'visible' && this.seq.isStep && !this.seq.paused) { this.togglePlayback('ar-hidden'); this.arAutoPaused = true; }
      else if (e.detail.state === 'visible' && this.arAutoPaused) { this.arAutoPaused = false; if (this.seq.paused) this.togglePlayback('ar-visible'); }
    });
    $('ar-explode').addEventListener('click', () => this.#toggleExplode());
    $('ar-scale-toggle').addEventListener('click', () => {
      const steps = [1, 0.5, 0.25];
      const cur = this.xr.scale;
      const i = steps.findIndex((s) => Math.abs(s - cur) < 0.01);
      this.xr.setScale(steps[(i + 1) % steps.length]);
    });
    ov.addEventListener('ar-tracking', (e) => {
      if (!this.xr || !this.xr.placing) return;
      $('ar-hint').textContent = !e.detail.found ? 'Move your phone slowly over the floor or a table to find a surface'
        : e.detail.level === false ? 'This surface is not level (a wall?) — aim at the floor or a table'
          : 'Surface found — the outline shows the assembly at real size: tap or press Place here';
    });
    ov.addEventListener('ar-placed', () => {
      $('ar-hint').hidden = true;
      $('ar-controls').hidden = false;
      $('ar-info').hidden = false;
      const g = $('ar-gesture-hint');
      g.hidden = false;
      clearTimeout(this.gestureTimer);
      this.gestureTimer = setTimeout(() => { g.hidden = true; }, 5000);
    });
  }

  /** v4.2: AR placement status — searching, a level surface found (preview, Place here), an unsuitable surface, placed. */
  #arStatus(d) {
    const hint = $('ar-hint'), place = $('ar-place'), st = $('ar-status');
    hint.dataset.phase = d.phase;
    place.hidden = d.phase !== 'surface';
    const placed = d.phase === 'placed';
    $('ar-rotate').hidden = !placed; $('ar-reset').hidden = !placed;
    if (placed) {
      const f = (this.xr && this.xr.features) || {};
      this.arSession = { ...f, anchored: !!d.anchored };            // honest report of what this session really has
      st.textContent = d.anchored ? 'Placed at real size · anchored to the surface' : f.anchors === false || d.anchorFailed
        ? 'Placed at real size · this browser offers no anchors: the model may drift a little' : 'Placed at real size';
      st.hidden = false;
      clearTimeout(this.arStatusTimer);
      this.arStatusTimer = setTimeout(() => { st.hidden = true; }, 3500);
    } else st.hidden = true;
  }

  #setARDetails(open) {
    $('ar-step-body').hidden = !open;
    $('ar-details').setAttribute('aria-expanded', String(!!open));
    $('ar-details').textContent = open ? 'Hide' : 'Instructions';
  }

  #updateAROverlay() {
    if (!this.inAR) return;
    const pos = this.seq.pos;
    const t = positionText(this.model, pos);
    $('ar-step-badge').textContent = t.badge;
    const tmp = document.createElement('div');
    tmp.innerHTML = t.title;
    $('ar-step-title').textContent = tmp.textContent;
    // v2.9: the same instruction, components / tools and planned time as the step card, and the playback state
    $('ar-step-text').textContent = t.desc || '';
    const specs = $('ar-step-specs');
    specs.hidden = !t.components;
    specs.innerHTML = t.components || '';
    const plan = $('ar-step-plan');
    const v = this.seq.isStep && this.stepTargets ? this.stepTargets.byName.get(this.model.steps[pos].title) : undefined;
    plan.hidden = v === undefined;
    if (v !== undefined) plan.innerHTML = `Planned time <b>${clock(v)}</b>${this.stepTargets.cycle ? ` of the ${clock(this.stepTargets.cycle)} cycle` : ''}`;
    $('ar-play-state').hidden = !this.seq.paused;
    const selEl = $('ar-selection');
    if (this.selection) {
      const r = this.selection.row;
      const inst = this.selection.partId ? this.model.node(this.selection.partId) : null;
      selEl.innerHTML = `<b>${esc(displayName(r))}</b>${r.partNumber && r.label ? ` (${esc(r.partNumber)})` : ''} · qty ${r.qty}${r.steps.length ? ' · step ' + r.steps.map((s) => s + 1).join(', ') : ''}${inst ? `<br>Instance ${esc(inst.cad)}` : ''}`;
      selEl.hidden = false;
    } else {
      selEl.hidden = true;
    }
  }

  #openARDialog() {
    const caps = this.arCaps;
    const body = $('ar-dialog-body');
    const li = (ok, text) => `<li class="${ok ? 'yes' : 'no'}"><span class="dot"></span><span>${text}</span></li>`;
    const pos = this.seq.pos;
    const posName = this.seq.isStep ? `step ${pos + 1}` : pos === ASSEMBLED ? (this.unit ? 'the finished unit' : 'the overview') : 'the parts kit';
    const slug = CONFIG.productName.replace(/\s+/g, '-');
    const stepFile = `${slug}-${this.unit ? 'unit-' : ''}${this.seq.isStep ? `step-${pos + 1}` : pos === ASSEMBLED ? (this.unit ? 'finished' : 'overview') : 'kit'}.usdz`;
    const status = (t) => { $('ql-status').textContent = t; };
    const stateText = {
      supported: 'AR available', 'needs-permission': 'AR needs permission', unavailable: 'Immersive AR not available here',
    }[caps.state];
    const head = `<p class="ar-state" data-ar="${caps.state}"><b>${stateText}.</b>${esc(caps.reason)}</p>`;
    const overlayBtn = caps.overlay
      ? '<button type="button" class="btn" id="ar-overlay-start" title="Camera picture behind the 3D model — no tracking">Camera overlay (not AR)</button>' : '';
    /** Two-tap flow: Safari only opens Quick Look from a tap, so generate first, then open. */
    const wire = (btnId, opts, openLabel, fileName, download) => {
      const b = $(btnId);
      b.onclick = async () => {
        if (b.dataset.url) {
          if (download) { const a = document.createElement('a'); a.href = b.dataset.url; a.download = fileName; a.click(); }
          else this.quickLook.open(b.dataset.url, fileName);
          return;
        }
        b.disabled = true;
        try {
          const url = await this.quickLook.prepare(status, opts);
          b.dataset.url = url;
          status(`Ready (${(this.quickLook.size / 1e6).toFixed(1)} MB USDZ). Tap "${openLabel}".`);
          b.textContent = openLabel;
        } catch (err) { status(`The AR file could not be generated (${err.message}). The 3D viewer keeps working; try again, or use a device with more memory.`); }
        b.disabled = false;
      };
    };
    const bindOverlay = () => { const o = $('ar-overlay-start'); if (o) o.onclick = () => this.#startCameraView(); };

    if (caps.mode === 'quicklook' && this.unit) {
      // v2.9: unit installation on iPhone / iPad — one AR file per position, with the step's own motion
      body.innerHTML = `${head}
        <p>Safari on iOS/iPadOS has no WebXR. AR Quick Look shows <b>${posName}</b> at real size on your floor${this.seq.isStep ? ', with the step\'s parts and tools moving exactly as in this viewer, in a loop' : ''}. The file is generated on this device.</p>
        <p>${QL_PLACEMENT}</p>
        <p>Quick Look is a separate viewer: the instructions, narration and buttons stay on this page. To go on, close Quick Look, press <b>NEXT STEP</b> here and open the next step in AR.</p>
        <p class="muted" id="ql-status">Prepare the file, then open it.</p>
        <div class="ar-dialog-actions">
          <button type="button" class="btn btn-accent" id="ql-step">Prepare ${posName}</button>
        </div>`;
      $('ar-dialog').showModal();
      wire('ql-step', { kind: 'step', pos }, `Open ${posName} in AR`, stepFile);
      return;
    }
    if (caps.mode === 'quicklook') {
      body.innerHTML = `${head}
        <p>Safari on iOS/iPadOS has no WebXR, so the model is exported to a USDZ file in your browser, with the same ${CONFIG.explodeScale}× exploded view as this page.</p>
        <p>Quick Look is a separate viewer: it cannot show the BOM, the narration or the step buttons. Use <b>${posName}</b> to stay in step-by-step mode, then come back here and press NEXT STEP.</p>
        <p>${QL_PLACEMENT}</p>
        <p class="muted" id="ql-status">Choose what to place in your room.</p>
        <div class="ar-dialog-actions">
          <button type="button" class="btn btn-accent" id="ql-step">Prepare ${posName}</button>
          <button type="button" class="btn" id="ql-full">Prepare full sequence</button>
        </div>`;
      $('ar-dialog').showModal();
      wire('ql-step', { kind: 'step', pos }, `Open ${posName} in AR`, stepFile);
      wire('ql-full', { kind: 'full' }, 'Open full sequence in AR', `${slug}-assembly.usdz`);
      return;
    }
    if (caps.mode === 'webxr') {     // supported but blocked: explain, let the user retry after allowing the camera
      body.innerHTML = `${head}
        <p>AR in ${esc(caps.browser.name)} uses the camera to find the floor. When ${esc(caps.browser.name)} asks, choose <b>Allow</b>. If you blocked it before, open the site settings (lock icon next to the address) › Camera › Allow, then try again.</p>
        <div class="ar-dialog-actions">
          <button type="button" class="btn btn-accent" id="ar-retry">Try AR again</button>
          ${overlayBtn}
        </div>`;
      $('ar-dialog').showModal();
      $('ar-retry').onclick = () => { $('ar-dialog').close(); this.#startWebXR(); };
      bindOverlay();
      return;
    }
    body.innerHTML = `${head}
      <p>The 3D viewer, automatic camera, exploded view, steps, narration, gestures and BOM all work here. For real AR open this page on:</p>
      <ul class="ar-support">
        ${li(true, 'Android phone / tablet with ARCore — <b>Chrome</b> (WebXR: the floor or a table is found automatically, the outline previews the assembly at 1:1, Place here confirms; anchored where the browser offers anchors)')}
        ${li(true, 'iPhone / iPad — Safari (AR Quick Look: ARKit finds a level surface and anchors the model on it)')}
      </ul>
      ${caps.overlay ? '<p><b>Camera overlay (not AR):</b> shows the 3D model over this device\'s camera picture. It is not anchored to the room and does not track movement.</p>' : ''}
      <p>Checks for this browser:</p>
      <ul class="ar-support">
        ${li(caps.secureContext, 'Secure context (HTTPS)')}
        ${li(caps.webxrApi, 'WebXR Device API')}
        ${li(caps.immersiveAR, 'immersive-ar sessions (AR tracking)')}
        ${li(caps.quickLook, 'AR Quick Look')}
        ${li(caps.overlay, 'Camera access API (for the camera overlay)')}
        ${this.arSession ? li(this.arSession.planeDetection === true, `Plane detection in the last AR session: ${arFeat(this.arSession.planeDetection)}`)
          + li(this.arSession.anchors === true, `Anchors in the last AR session: ${arFeat(this.arSession.anchors)}`) : ''}
      </ul>
      <div class="url-box">${esc(location.href)}</div>
      <div class="ar-dialog-actions">
        ${overlayBtn}
        <button type="button" class="btn" id="ar-copy">Copy link</button>
        <button type="button" class="btn" id="ar-usdz-step">USDZ of ${posName}</button>
        ${this.unit ? '' : '<button type="button" class="btn" id="ar-usdz">USDZ full sequence</button>'}
      </div>
      <p class="muted" id="ql-status"></p>`;
    $('ar-dialog').showModal();
    bindOverlay();
    $('ar-copy').onclick = () => navigator.clipboard?.writeText(location.href).then(() => this.#toast('Link copied'));
    wire('ar-usdz-step', { kind: 'step', pos }, 'Download', stepFile, true);
    if (!this.unit) wire('ar-usdz', { kind: 'full' }, 'Download', `${slug}-assembly.usdz`, true);
  }

  #toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => { t.hidden = true; }, 3500);
  }
}

new App().init();
