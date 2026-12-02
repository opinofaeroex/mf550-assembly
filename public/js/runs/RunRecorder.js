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
 */
export class RunRecorder extends EventTarget {
  constructor({ store, steps, version, idleMs = 5 * 60 * 1000, minStepMs = 1500, tickMs = 1000, heartbeatMs = 5000, maxTickGap = 5000,
    now = () => Date.now(), tz = Intl.DateTimeFormat().resolvedOptions().timeZone, sync = null } = {}) {
    super();
    Object.assign(this, { store, steps, version, idleMs, minStepMs, tickMs, heartbeatMs, maxTickGap, now, tz, sync });
    this.run = null;                 // the run in progress (or null)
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
    const mine = (await this.store.all()).filter((r) => r.workflow === WORKFLOW && r.status === 'in_progress')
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
    if (prev) this.#closeVisit(pos === prev.idx + 1, t);
    this.lastInput = t;                                   // navigating is operator activity
    if (!(pos >= 0 && pos < this.steps.length)) { this.#persist(); this.#emit('change'); return; }
    if (!this.run) {
      if (pos !== 0) { this.#emit('change'); return; }  // timing starts at step 1 only
      this.#startRun(t);
    }
    this.#openVisit(pos, t);
    this.#persist(true);
    this.#emit('change');
  }

  setSerial(serial) {
    if (!this.run) return;
    const s = String(serial || '').trim().slice(0, 40);
    this.run.unit_serial_number = s || null;
    this.#persist(true);
    this.#emit('change');
  }

  /** Explicit completion (the only way a run becomes 'completed'). */
  async completeRun() {
    if (!this.run) return null;
    const t = this.now();
    if (this.visit) this.#closeVisit(this.visit.idx === this.steps.length - 1, t);
    this.run.status = 'completed';
    this.run.completed_at = new Date(t).toISOString();
    const done = this.run;
    await this.#persist(true);
    this.run = null;
    this.#emit('complete', done);
    this.#emit('change');
    return done;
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

  /** Save now (page hide / unload). */
  flush() { this.#tick(); return this.#persist(true); }

  /** Live figures of the run in progress for the interface. */
  stats() {
    if (!this.run) return null;
    this.#tick();
    const st = this.run.steps;
    const vis = this.visit ? this.visit.active_ms : 0;
    return {
      id: this.run.id, serial: this.run.unit_serial_number, started_at: this.run.started_at,
      active_ms: st.reduce((s, x) => s + x.active_ms, 0) + vis,
      idle_ms: st.reduce((s, x) => s + x.idle_ms, 0) + (this.visit ? this.visit.idle_ms : 0),
      completed: st.filter((x) => x.completed_at).length, total: this.steps.length,
      step: this.visit ? this.visit.step_number : null, persistent: this.store.persistent,
    };
  }

  // ------------------------------------------------------------------ internals
  #startRun(t) {
    const d = new Date(t);
    const stamp = d.toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-');
    const rnd = (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(16).slice(2)).replace(/-/g, '').slice(0, 6);
    this.run = {
      id: `run-${stamp}-${rnd}`, schema: RUN_SCHEMA, workflow: WORKFLOW, workflow_version: this.version, steps_total: this.steps.length,
      unit_serial_number: null, status: 'in_progress', started_at: d.toISOString(), completed_at: null, updated_at: d.toISOString(),
      time_zone: this.tz, idle_limit_sec: this.idleMs / 1000, min_step_sec: this.minStepMs / 1000, steps: [], open_visit: null,
    };
    this.#emit('start', this.run);
  }

  #openVisit(idx, t) {
    const s = this.steps[idx];
    this.visit = { idx, step_number: s.step_number, step_name: s.step_name, started_at: new Date(t).toISOString(), active_ms: 0, idle_ms: 0 };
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
    const r = this.#record(v.step_name, v.step_number);
    r.active_ms += Math.round(v.active_ms || 0); r.idle_ms += Math.round(v.idle_ms || 0); r.visits += 1; r.interrupted += 1;
    r.first_started_at = r.first_started_at || v.started_at;
    r.last_ended_at = v.heartbeat_at || v.started_at;
    this.run.open_visit = null;
  }

  #tick(t = this.now()) {
    const dt = Math.max(0, Math.min(t - this.lastTick, this.maxTickGap));   // a suspended timer never adds a jump
    this.lastTick = t;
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
      active_ms: Math.round(this.visit.active_ms), idle_ms: Math.round(this.visit.idle_ms), heartbeat_at: this.run.updated_at } : null;
    const snap = JSON.parse(JSON.stringify(this.run));
    const p = this.store.put(snap).catch((err) => console.warn('[runs] could not save the run:', err && err.message));
    if (this.sync) this.sync(snap, force);
    return p;
  }

  #emit(type, detail = null) { this.dispatchEvent(new CustomEvent(type, { detail })); }
}
