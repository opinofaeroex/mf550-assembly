import { RUN_SCHEMA, WORKFLOW } from './analytics.js';

/**
 * RunRecorder (v2.7) — times the unit installation as it is carried out, from the central navigation.
 *
 * Rules (README § Assembly & Performance Dashboard → Assembly timing):
 *  - A run STARTS automatically when step 1 is shown and no run is in progress. It ENDS only with completeRun()
 *    (the operator's "Complete run") or abandonRun(); reaching the final step completes nothing.
 *  - Time is recorded per step VISIT: from the moment the step is shown until another position is shown. A visit
 *    counts only while the page is visible, and only while the operator is active: after `idleMs` without input
 *    (pointer, key, wheel, touch, gesture, navigation) the rest of the gap is left out and recorded as idle.
 *  - Animation loops, narration and the camera never create, end or extend a visit (they are not navigation).
 *  - A step is COMPLETED when it is left forward to the next step (NEXT, keyboard, gesture), or — the final step —
 *    when the run is completed on it. Leaving backwards or jumping elsewhere ends the visit without completing it.
 *    Rapid navigation: a step passed through with less than `minStepMs` of active time in total is not completed
 *    (its few seconds are kept as recorded time; it stays pending until it is really carried out).
 *    Re-entering a step adds a visit; its time adds to the same step (one record per step per run).
 *  - The open visit is saved every `heartbeatMs`; after a refresh or crash the run in progress is resumed and that
 *    visit is closed at its last heartbeat (counted, marked interrupted). Time while the page was closed is not counted.
 *  - v2.8: the same step shown again (Replay, P, ☝) continues its visit. completeRun() is idempotent and stores the
 *    completed record BEFORE the run is closed (a failed save keeps the run in progress). Nothing here is shown to the
 *    operator as a time: the interface shows only that a run is being timed (the green dot).
 */
export class RunRecorder extends EventTarget {
  /**
   * v4.0: `mode` — 'training' (Unit Installation Training: a run starts by itself when step 1 is shown) or 'production' (Unit
   * Installation Production: `autoStart` false — a run starts only with start(), the Start button). Each mode resumes only its own
   * run in progress after a refresh; the record carries `mode` (and the production session fields set at the finish).
   *
   * v4.5: `continuous` (production) — a step visit is timed on the wall clock from the moment the step is entered (timestamps,
   * not ticks): pauses, a hidden page and inactivity all count, so the recorded step time IS the production step timer (one
   * timer: ProductionSession reads it from here). After a reload the open visit continues from its original entry time when the
   * same step is shown again. Each visit's time is also kept per production session (`by_session`, set by `sessionId`).
   */
  constructor({ store, steps, version, idleMs = 5 * 60 * 1000, minStepMs = 1500, tickMs = 1000, heartbeatMs = 5000, maxTickGap = 5000,
    now = () => Date.now(), tz = Intl.DateTimeFormat().resolvedOptions().timeZone, sync = null, mode = 'training', autoStart = true, continuous = false } = {}) {
    super();
    Object.assign(this, { store, steps, version, idleMs, minStepMs, tickMs, heartbeatMs, maxTickGap, now, tz, sync, mode, autoStart, continuous });
    this.sessionId = null;           // v4.5: the production session the visits belong to (ProductionSession sets it)
    this.carried = null;             // v4.5 (continuous): the visit open when the page was closed — continued if its step is shown again
    this.run = null;                 // the run in progress (or null)
    this.lastCompleted = null;       // v2.8: the run completed last in this session, until the next run starts
    this.completing = null;          // v2.8: the completion being saved (idempotent completeRun)
    this.visit = null;               // { idx, step_number, step_name, started_at, active_ms, idle_ms }
    this.visible = typeof document === 'undefined' ? true : !document.hidden;
    this.lastInput = now();
    this.lastTick = now();
    this.lastBeat = 0;
    this.timer = null;
    this.ready = this.#init();
  }

  get active() { return !!this.run; }
  get persistent() { return this.store.persistent; }

  async #init() {
    await this.store.open();
    const mine = (await this.store.all()).filter((r) => r.workflow === WORKFLOW && r.status === 'in_progress' && (r.mode || 'training') === this.mode)
      .sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
    // only one run can be in progress on a device: older leftovers (should not exist) are closed as abandoned
    for (const old of mine.slice(1)) { old.status = 'abandoned'; old.abandon_reason = 'superseded'; old.open_visit = null; await this.store.put(old); }
    if (mine[0]) {
      this.run = mine[0];
      this.#foldOpenVisit();
      await this.#persist(true);
      this.#emit('resume');
    }
    this.timer = setInterval(() => this.#tick(), this.tickMs);
  }

  // ------------------------------------------------------------------ inputs from the app
  /** Operator activity (pointer, key, wheel, touch, gesture). */
  input() {
    const t = this.now();
    this.#tick(t);                   // close the interval before the input with the old activity state
    this.lastInput = t;
  }

  setVisible(v) {
    const t = this.now();
    this.#tick(t);
    this.visible = v;
    this.lastTick = t;
    if (!v) this.#persist(true);
  }

  /** A navigation position was shown: pos = step index (0-based), or a negative position (overview, parts kit). */
  onPosition(pos) {
    const t = this.now();
    const prev = this.visit;
    // v2.8: the same step shown again (Replay button, P key, ☝ replay gesture) is not a new visit
    if (prev && pos === prev.idx) { this.#tick(t); this.lastInput = t; this.#emit('change'); return; }
    if (prev) this.#closeVisit(pos === prev.idx + 1, t);
    this.lastInput = t;                                   // navigating is operator activity
    if (!(pos >= 0 && pos < this.steps.length)) { this.#persist(); this.#emit('change'); return; }
    if (!this.run) {
      if (pos !== 0 || !this.autoStart) { this.#emit('change'); return; }  // timing starts at step 1 only (production: start())
      this.#startRun(t);
    }
    const c = this.carried; this.carried = null;
    if (c && c.step_name === this.steps[pos].step_name) {                // v4.5: the same step again after a reload — the timer goes on
      this.visit = { idx: pos, step_number: c.step_number, step_name: c.step_name, started_at: c.started_at, t0: Date.parse(c.started_at), active_ms: 0, idle_ms: 0, session_id: c.session_id || this.sessionId };
      this.lastTick = t; this.#tick(t); this.#persist(true); this.#emit('change'); return;
    }
    if (c) this.#foldCarried(c);
    this.#openVisit(pos, t);
    this.#persist(true);
    this.#emit('change');
  }

  /**
   * v4.0 (production): start a run now — the Start button. `extra` fields are stored on the record (e.g. production target).
   * Returns the run, or null when a run of this mode is already in progress (it is never replaced silently).
   */
  start(extra = {}) {
    if (this.run) return null;
    const t = this.now();
    this.carried = null;
    this.#startRun(t, extra);
    this.lastInput = t;
    this.#persist(true);
    this.#emit('change');
    return this.run;
  }

  /** v4.2: merge extra fields into the run in progress and save it at once (e.g. the production pause total). */
  update(fields) {
    if (!this.run || !fields) return;
    Object.assign(this.run, fields);
    this.#persist(true);
  }

  /**
   * v4.5 RESUME UNIT: continue an existing unit record (prepared by unitRecord.prepareResume: status in_progress, a new session) —
   * the SAME record and id, never a copy. Refused (null) while another run of this mode is in progress.
   */
  async resumeRecord(record) {
    if (this.run || !record || record.status !== 'in_progress') return null;
    const t = this.now();
    this.run = JSON.parse(JSON.stringify(record));
    this.visit = null; this.carried = null; this.lastCompleted = null; this.lastInput = t; this.lastTick = t;
    await this.#persist(true);
    this.#emit('start', this.run);
    this.#emit('change');
    return this.run;
  }

  setSerial(serial) {
    if (!this.run) return;
    const s = String(serial || '').trim().slice(0, 40);
    this.run.unit_serial_number = s || null;
    this.#persist(true);
    this.#emit('change');
  }

  /**
   * Explicit completion (the only way a run becomes 'completed'). v2.8: idempotent — a second call while the first is
   * saving returns the same promise, and a call without a run returns null — and safe: the completed record must be
   * SAVED before the run is closed. If the store refuses it, the run stays in progress (nothing is lost) and the
   * promise rejects, so the interface can offer a retry instead of restarting.
   */
  completeRun({ status = 'completed', fields = null } = {}) {
    if (this.completing) return this.completing;
    if (!this.run) return Promise.resolve(null);
    this.completing = (async () => {
      const t = this.now();
      this.#tick(t);
      const before = JSON.parse(JSON.stringify(this.run)), visitBefore = this.visit ? { ...this.visit } : null;
      if (this.visit) this.#closeVisit(this.visit.idx === this.steps.length - 1 && status === 'completed', t);
      const run = this.run;
      // v4.0: a production session finished before its last step is saved as 'incomplete' (finished_at), never as completed
      run.status = status === 'incomplete' ? 'incomplete' : 'completed';
      if (run.status === 'completed') run.completed_at = new Date(t).toISOString(); else run.finished_at = new Date(t).toISOString();
      if (fields) Object.assign(run, typeof fields === 'function' ? fields(run) : fields);
      run.updated_at = run.completed_at || run.finished_at;
      run.open_visit = null;
      const snap = JSON.parse(JSON.stringify(run));
      try {
        await this.store.put(snap);
      } catch (err) {
        this.run = before; this.visit = visitBefore; this.lastTick = this.now();   // exactly as before: timing goes on
        throw Object.assign(new Error(`The completed run could not be saved: ${err && err.message ? err.message : err}`), { cause: err });
      }
      if (this.sync) this.sync(snap, true);
      this.run = null;
      this.lastCompleted = snap;
      this.#emit('complete', snap);
      this.#emit('change');
      return snap;
    })().finally(() => { this.completing = null; });
    return this.completing;
  }

  async abandonRun() {
    if (!this.run) return null;
    const t = this.now();
    if (this.visit) this.#closeVisit(false, t);
    this.run.status = 'abandoned';
    this.run.abandoned_at = new Date(t).toISOString();
    const done = this.run;
    await this.#persist(true);
    this.run = null;
    this.#emit('abandon', done);
    this.#emit('change');
    return done;
  }

  /**
   * v2.9: the run was DELETED (dashboard, Delete unit): stop timing it without saving anything, and remove the record
   * once more in case a heartbeat was already on its way (it must stay deleted). Resolves true when it was the run in
   * progress. The next run starts, with a new id, when step 1 is shown.
   */
  async discard(id) {
    if (this.lastCompleted && this.lastCompleted.id === id) this.lastCompleted = null;
    if (this.sync && this.sync.forget) this.sync.forget(id);
    if (!this.run || this.run.id !== id) return false;
    this.run = null; this.visit = null; this.carried = null;
    try { await this.store.delete(id); } catch (err) { console.warn('[runs] could not remove the deleted run:', err && err.message); }
    this.#emit('discard', { id });
    this.#emit('change');
    return true;
  }

  /** Save now (page hide / unload). */
  flush() { this.#tick(); return this.#persist(true); }

  /** Live figures of the run in progress for the interface. */
  stats() {
    if (!this.run) return null;
    this.#tick();
    const st = this.run.steps;
    const vis = this.visit ? this.visit.active_ms : 0;
    const cur = this.visit ? st.find((x) => x.step_name === this.visit.step_name) : null;
    return {
      // v2.8: the step on screen is not completed yet but would be if it were finished now (minimum time reached)
      current_done: !!this.visit && !(cur && cur.completed_at) && (cur ? cur.active_ms : 0) + vis >= this.minStepMs,
      id: this.run.id, serial: this.run.unit_serial_number, started_at: this.run.started_at,
      active_ms: st.reduce((s, x) => s + x.active_ms, 0) + vis,
      idle_ms: st.reduce((s, x) => s + x.idle_ms, 0) + (this.visit ? this.visit.idle_ms : 0),
      completed: st.filter((x) => x.completed_at).length, total: this.steps.length,
      step: this.visit ? this.visit.step_number : null, persistent: this.store.persistent,
      step_started_ms: this.visit ? this.visit.t0 : null,                  // v4.5: the production step timer's origin
    };
  }

  // ------------------------------------------------------------------ internals
  #startRun(t, extra = {}) {
    const d = new Date(t);
    const stamp = d.toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-');
    const rnd = (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(16).slice(2)).replace(/-/g, '').slice(0, 6);
    this.run = {
      id: `run-${stamp}-${rnd}`, schema: RUN_SCHEMA, workflow: WORKFLOW, workflow_version: this.version, steps_total: this.steps.length,
      unit_serial_number: null, status: 'in_progress', started_at: d.toISOString(), completed_at: null, updated_at: d.toISOString(),
      time_zone: this.tz, idle_limit_sec: this.idleMs / 1000, min_step_sec: this.minStepMs / 1000, steps: [], open_visit: null,
      mode: this.mode, ...extra,
    };
    this.lastCompleted = null;
    this.#emit('start', this.run);
  }

  #openVisit(idx, t) {
    const s = this.steps[idx];
    this.visit = { idx, step_number: s.step_number, step_name: s.step_name, started_at: new Date(t).toISOString(), t0: t, active_ms: 0, idle_ms: 0, session_id: this.sessionId };
    this.lastTick = t;
  }

  #record(name, number) {
    let r = this.run.steps.find((x) => x.step_name === name);
    if (!r) {
      r = { step_number: number, step_name: name, active_ms: 0, idle_ms: 0, visits: 0, first_started_at: null, last_ended_at: null, completed_at: null, interrupted: 0 };
      this.run.steps.push(r);
      this.run.steps.sort((a, b) => a.step_number - b.step_number);
    }
    return r;
  }

  #closeVisit(completed, t) {
    const v = this.visit;
    this.#tick(t);
    this.visit = null;
    if (!v || !this.run) return;
    const r = this.#record(v.step_name, v.step_number);
    r.active_ms += Math.round(v.active_ms); r.idle_ms += Math.round(v.idle_ms); r.visits += 1;
    if (v.session_id) { r.by_session = r.by_session || {}; r.by_session[v.session_id] = (r.by_session[v.session_id] || 0) + Math.round(v.active_ms); }   // v4.5
    r.first_started_at = r.first_started_at || v.started_at;
    r.last_ended_at = new Date(t).toISOString();
    if (completed && r.active_ms >= this.minStepMs) r.completed_at = r.last_ended_at;
    else if (completed) r.passed_through = (r.passed_through || 0) + 1;           // rapid navigation: not a completion
    this.run.open_visit = null;
  }

  /** After a refresh: the visit saved by the last heartbeat ends there (counted, interrupted). */
  #foldOpenVisit() {
    const v = this.run.open_visit;
    if (!v) return;
    if (this.continuous) { this.carried = { ...v }; this.run.open_visit = null; return; }   // v4.5: decided when a step is shown
    this.#fold(v);
  }

  /** v4.5: a carried visit whose step is not shown again ends at its last heartbeat (as before v4.5). */
  #foldCarried(v) { this.#fold(v); }

  #fold(v) {
    const r = this.#record(v.step_name, v.step_number);
    r.active_ms += Math.round(v.active_ms || 0); r.idle_ms += Math.round(v.idle_ms || 0); r.visits += 1; r.interrupted += 1;
    if (v.session_id) { r.by_session = r.by_session || {}; r.by_session[v.session_id] = (r.by_session[v.session_id] || 0) + Math.round(v.active_ms || 0); }
    r.first_started_at = r.first_started_at || v.started_at;
    r.last_ended_at = v.heartbeat_at || v.started_at;
    this.run.open_visit = null;
  }

  #tick(t = this.now()) {
    const dt = Math.max(0, Math.min(t - this.lastTick, this.maxTickGap));   // a suspended timer never adds a jump
    this.lastTick = t;
    if (this.visit && this.continuous) {                                     // v4.5: wall clock from the step's entry (timestamps)
      this.visit.active_ms = Math.max(0, t - this.visit.t0); this.visit.idle_ms = 0;
      if (t - this.lastBeat >= this.heartbeatMs) this.#persist();
      return;
    }
    if (!this.visit || !this.visible || !dt) return;
    const activeUntil = this.lastInput + this.idleMs;                        // still active up to here
    const a = Math.max(0, Math.min(t, activeUntil) - (t - dt));
    this.visit.active_ms += a;
    this.visit.idle_ms += dt - a;
    if (t - this.lastBeat >= this.heartbeatMs) this.#persist();
  }

  #persist(force = false) {
    if (!this.run) return Promise.resolve();
    const t = this.now();
    if (!force && t - this.lastBeat < this.heartbeatMs) return Promise.resolve();
    this.lastBeat = t;
    this.run.updated_at = new Date(t).toISOString();
    this.run.open_visit = this.visit ? { step_number: this.visit.step_number, step_name: this.visit.step_name, started_at: this.visit.started_at,
      active_ms: Math.round(this.visit.active_ms), idle_ms: Math.round(this.visit.idle_ms), heartbeat_at: this.run.updated_at,
      session_id: this.visit.session_id || null } : this.carried ? { ...this.carried } : null;
    const snap = JSON.parse(JSON.stringify(this.run));
    const p = this.store.put(snap).catch((err) => console.warn('[runs] could not save the run:', err && err.message));
    if (this.sync) this.sync(snap, force);
    return p;
  }

  #emit(type, detail = null) { this.dispatchEvent(new CustomEvent(type, { detail })); }
}
