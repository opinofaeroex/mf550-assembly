import { CameraManager } from './CameraManager.js';
import { HandTracker, physicalHand } from './HandTracker.js';
import { WorkerHandTracker } from './WorkerHandTracker.js';
import { classifyGesture } from './GestureClassifier.js';
import { GestureTrigger } from './GestureTrigger.js';

/**
 * GestureController — thumbs up / thumbs down / ☝ / ✋ palm up with EITHER hand → 'trigger' events (v2.8: bilateral;
 * v2.9: ✋ palm up = pause / resume the step animation).
 *
 *   camera frame ─► HandTracker (MediaPipe, up to 2 hands) ─► physicalHand() (label for the display only)
 *                ─► classifyGesture() for every hand (symmetric rules: a left and a right hand are equal)
 *                ─► one observation per frame: the gesture shown (both hands showing the SAME gesture = one
 *                   observation; two DIFFERENT gestures at once = neutral, nothing fires)
 *                ─► GestureTrigger (stable, once, cooldown, neutral) — ONE trigger for both hands
 *                ─► 'trigger' {gesture: 'up' | 'down' | 'point' | 'palm', hand} → App.next() / prev() / replay / pause-resume
 *
 * The controller never navigates by itself: the app maps triggers onto the same NEXT / PREVIOUS / Replay functions
 * as the buttons. Lifecycle:
 *   enable()  — explicit user action: camera permission → model download → tracking
 *   disable() — releases the camera and stops processing
 *   suspend(reason) / resume(reason) — e.g. 'ar' (WebXR owns the camera), 'hidden' (tab hidden)
 *   useSource(video|null) — v2.8: analyse another feature's live <video> (the camera overlay) instead of opening a
 *               second camera; null returns to the controller's own camera. One camera, one stream, no conflict.
 *
 * Events: 'status' (detail: snapshot), 'trigger' (detail: {gesture, hand}), 'frame' (detail: {hands, active, frame, source})
 */
export class GestureController extends EventTarget {
  constructor(cfg, { video, createTracker } = {}) {
    super();
    this.cfg = cfg;
    this.camera = new CameraManager(video);
    // v1.5: inference in a Web Worker where possible (cfg.worker), main thread otherwise
    this.createTracker = createTracker || ((c) => (c.worker && WorkerHandTracker.supported() ? new WorkerHandTracker(c) : new HandTracker(c)));
    this.gen = 0;
    this.inflight = false;
    this.tracker = null;
    this.trigger = new GestureTrigger(cfg.trigger);
    this.swap = false;
    this.enabled = false;
    this.running = false;
    this.suspended = new Set();
    this.source = null;              // v2.8: a <video> owned by another feature (camera overlay), or null = own camera
    this.lastActive = null;          // the hand that showed the last gesture ('Left' | 'Right')
    this.lastRun = 0;
    this.lastTs = 0;
    this.status = { phase: 'off', reason: null, hand: 'none', active: null, gesture: null, state: 'ready', progress: 0, delegate: null, source: 'camera', conflict: false };
    this.loop = this.loop.bind(this);
  }

  static supported() {
    return CameraManager.supported() && typeof WebAssembly === 'object';
  }

  /** Explicit user action only: asks for the camera, loads the model, starts tracking. */
  async enable() {
    if (this.enabled) return true;
    this.enabled = true;
    this.trigger.reset();
    if (this.suspended.size) { this.#set({ phase: 'paused', reason: [...this.suspended][0] }); return true; }
    return this.#start();
  }

  disable() {
    this.enabled = false;
    this.#stopLoop();
    this.camera.stop();
    this.trigger.reset();
    this.#set({ phase: 'off', reason: null, hand: 'none', gesture: null, state: 'ready', progress: 0 });
  }

  /** Release the camera while another feature needs it (AR) or the page is hidden. */
  suspend(reason) {
    const was = this.suspended.size;
    this.suspended.add(reason);
    if (!was && this.enabled) {
      this.#stopLoop();
      this.camera.stop();
      this.trigger.reset();
      this.#set({ phase: 'paused', reason, hand: 'none', gesture: null, state: 'ready', progress: 0 });
    }
  }

  resume(reason) {
    if (!this.suspended.delete(reason) || this.suspended.size || !this.enabled) return;
    this.#start();
  }

  setSwap(v) {
    this.swap = !!v;
    this.trigger.reset();
  }

  /**
   * v2.8: analyse frames from `video` (a live <video> another feature owns — the camera overlay) instead of the own
   * camera, or go back to the own camera (null). The own stream is released while a shared source is used, so the
   * device camera is opened once; the shared stream is never stopped here (its owner does that).
   */
  useSource(video) {
    const v = video || null;
    if (v === this.source) return;
    this.source = v;
    this.trigger.reset();
    this.#set({ source: v ? 'overlay' : 'camera' });
    if (!this.enabled || this.suspended.size) return;
    this.#stopLoop();
    this.#start();
  }

  async #start() {
    const token = (this.startToken = (this.startToken || 0) + 1);
    const stale = () => token !== this.startToken || !this.enabled || this.suspended.size > 0;
    try {
      this.#set({ phase: 'starting', reason: null });
      if (this.source) {
        this.camera.stop();                          // v2.8: the camera overlay's stream is analysed — no second camera
      } else {
        await this.camera.start(this.cfg.camera);
        if (stale()) { if (!this.enabled || this.suspended.size) this.camera.stop(); return false; }
        const track = this.camera.stream.getVideoTracks()[0];
        if (track) track.addEventListener('ended', () => { if (this.enabled && !this.suspended.size && !this.source) this.#fail('busy'); }, { once: true });
      }
      if (!this.tracker || !this.tracker.landmarker) {
        this.#set({ phase: 'loading' });
        this.tracker = this.tracker || this.createTracker(this.cfg);
        try {
          await this.tracker.init();
        } catch (e) {
          console.warn('[gestures] hand model could not be loaded:', e);
          this.tracker = null;
          this.#fail('model');
          return false;
        }
        if (stale()) { if (!this.enabled || this.suspended.size) this.camera.stop(); return false; }
      }
      this.#set({ phase: 'on', reason: null, delegate: this.tracker.delegate || null });
      this.running = true;
      this.lastRun = 0;
      this.#schedule();
      return true;
    } catch (e) {
      if (stale()) return false;
      console.warn('[gestures] camera unavailable:', e);
      this.#fail(e.reason || 'error');
      return false;
    }
  }

  #fail(reason) {
    this.enabled = false;
    this.#stopLoop();
    this.camera.stop();
    this.#set({ phase: 'error', reason, hand: 'none', gesture: null, state: 'ready', progress: 0 });
  }

  #schedule() {
    if (this.running) this.raf = requestAnimationFrame(this.loop);   // pauses by itself in background tabs
  }

  #stopLoop() {
    this.running = false;
    this.inflight = false;
    this.gen = (this.gen || 0) + 1;      // results of frames sent before this are dropped
    cancelAnimationFrame(this.raf);
  }

  /**
   * One camera frame: throttled to cfg.fps so the 3D view keeps its frame rate.
   * v1.5: trackers with detectAsync (WorkerHandTracker) run inference off the main thread;
   * at most one frame is in flight, so a slow device analyses fewer frames instead of queueing.
   */
  loop() {
    if (!this.running) return;
    const now = performance.now();
    const v = this.source || this.camera.video;
    if (!this.inflight && now - this.lastRun >= 1000 / this.cfg.fps && v.readyState >= 2 && v.videoWidth > 0) {
      this.lastRun = now;
      const ts = Math.max(Math.round(now), this.lastTs + 1);   // MediaPipe needs increasing timestamps
      this.lastTs = ts;
      const frame = { width: v.videoWidth, height: v.videoHeight };
      if (this.tracker.async && this.tracker.detectAsync) {
        this.inflight = true;
        const gen = this.gen;
        this.tracker.detectAsync(v, ts).then((res) => {
          if (gen !== this.gen) return;
          this.inflight = false;
          if (!this.running) return;
          this.#count();
          this.process(res, performance.now(), frame);
        }, (e) => {
          if (gen !== this.gen) return;
          this.inflight = false;
          console.warn('[gestures] tracking error:', e);
        });
      } else {
        let res = null;
        const t0 = performance.now();
        try {
          res = this.tracker.detect(v, ts);
        } catch (e) {
          console.warn('[gestures] tracking error:', e);
        }
        this.mainMs = performance.now() - t0;
        if (res) { this.#count(); this.process(res, now, frame); }
      }
    }
    this.#schedule();
  }

  /** Analysed frames per second and per-frame costs (performance dashboard). */
  #count() {
    const now = performance.now();
    this.rateWin = this.rateWin || { t: now, n: 0, hz: 0 };
    const w = this.rateWin;
    w.n++;
    if (now - w.t >= 1000) { w.hz = (w.n * 1000) / (now - w.t); w.t = now; w.n = 0; }
  }

  get perfStats() {
    const t = this.tracker;
    const s = (t && t.stats) || {};
    return {
      running: !!this.running, hz: this.rateWin ? this.rateWin.hz : 0,
      mode: s.mode || 'main', delegate: (t && t.delegate) || null,
      inferMs: s.inferMs ?? this.mainMs ?? 0, mainMs: s.mode === 'worker' ? s.mainMs : (this.mainMs ?? s.mainMs ?? 0),
      fps: this.cfg.fps, analysisWidth: this.cfg.analysisWidth || this.cfg.camera.width,
    };
  }

  /**
   * v2.8: classify EVERY hand in view and feed the one trigger. Exposed for tests.
   *  - left and right hands are equal (the label is shown, never used to accept or reject a gesture);
   *  - both hands showing the same gesture → one observation (the more confident hand) → at most one event;
   *  - two different gestures at once (e.g. 👍 + 👎) → neutral: nothing fires until the intent is clear;
   *  - no hand → null: the trigger decays to neutral (a hand leaving the picture re-arms like a neutral pose).
   */
  process(res, now, frame) {
    const c = this.cfg;
    const hands = (res.hands || []).map((h) => ({
      ...h, hand: physicalHand(h.label, { inputMirrored: c.inputMirrored, swap: this.swap }),
    })).filter((h) => h.hand && h.score >= c.minHandScore);
    const maxTilt = (c.classifier && c.classifier.maxTiltDeg) || 65;
    for (const h of hands) {
      // the ✋ rule needs the hand label that matches the landmark geometry: the tracker's own label for this picture
      // (h.label), not the physical hand shown to the user (the mirror / swap options change that label, not the landmarks)
      const cls = classifyGesture(h.landmarks, h.world, { aspect: frame.width / frame.height, hand: h.label }, c.classifier);
      h.gesture = cls.gesture;
      // confidence = handedness score × verticality of the thumb / index finger (feeds the smoothed trigger)
      const tilt = cls.metrics && Number.isFinite(cls.metrics.tiltDeg) ? cls.metrics.tiltDeg : 0;
      h.conf = h.gesture === 'none' ? 0 : Math.max(0, Math.min(1, (h.score ?? 1) * (1 - 0.4 * Math.min(1, tilt / maxTilt))));
    }
    const shown = hands.filter((h) => h.gesture !== 'none');
    const kinds = new Set(shown.map((h) => h.gesture));
    let obs = hands.length ? 'none' : null, conf = 0, active = null;
    const conflict = kinds.size > 1;
    if (kinds.size === 1) {
      active = shown.reduce((a, h) => (h.conf > a.conf ? h : a), shown[0]);
      obs = active.gesture; conf = active.conf;
    }
    if (active) this.lastActive = active.hand;
    const r = this.trigger.update(obs, now, conf);
    const L = hands.some((h) => h.hand === 'Left'), R = hands.some((h) => h.hand === 'Right');
    this.dispatchEvent(new CustomEvent('frame', { detail: { hands, active, frame, source: this.source ? 'overlay' : 'camera' } }));
    this.#set({
      hand: L && R ? 'both' : R ? 'right' : L ? 'left' : 'none',
      active: active ? active.hand.toLowerCase() : null,
      gesture: hands.length ? (active ? active.gesture : 'none') : null,
      conflict,
      reason: null,
      state: r.state,
      candidate: r.candidate,
      progress: r.progress,
    });
    if (r.fire) this.dispatchEvent(new CustomEvent('trigger', { detail: { gesture: r.fire, hand: (this.lastActive || '').toLowerCase() || null } }));
    return r;
  }

  #set(patch) {
    let changed = false;
    for (const [k, v] of Object.entries(patch)) {
      if (this.status[k] !== v) { this.status[k] = v; changed = true; }
    }
    if (changed) this.dispatchEvent(new CustomEvent('status', { detail: { ...this.status } }));
  }

  dispose() {
    this.disable();
    if (this.tracker && this.tracker.close) this.tracker.close();
    this.tracker = null;
  }
}
