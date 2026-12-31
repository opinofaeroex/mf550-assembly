import { clock, workflowSteps, stepTimerState, productionElapsed, sessionsOf, DEFAULT_WARN_SHARE } from '../runs/analytics.js';
import { newVerification, awaitingVerification } from '../runs/verification.js';
import { PAUSE_REASONS, PAUSE_QUESTION, openPause, closePause, pausedWithin, completedNames, prepareResume, resumeCheck, newId } from '../runs/unitRecord.js';

/**
 * ProductionSession (v4.0) — Unit Installation Production: an operator assembles a real unit against the 45-minute target.
 *
 *   Start    a new production run (RunRecorder.start, mode 'production' — the same record, store and dashboard as every unit)
 *            and step 1 plays at once.
 *   Steps    each step plays its existing animation for exactly its PLANNED time (assets/unit/step-targets.json — the dashboard's
 *            cycle plan, the only source of planned times): the animation is repeated a whole number of times at the speed that
 *            fills the planned time (one pass when the plan is shorter than the animation: then it plays faster), then the
 *            session moves on to the next step by itself through the central navigation (App.next — one advance per step, never
 *            twice). A step without a valid planned time is reported and never timed automatically: NEXT moves on.
 *   v4.5     STEP TIMER — continuous: it starts when the step is entered and counts on the wall clock (timestamps), through a
 *            pause, a hidden page or a reload; it never goes back to zero on Resume and restarts only when another step begins
 *            or a new session starts. It is the recorder's open step visit (RunRecorder `continuous`): one timer, and the time
 *            it shows is the step's recorded actual time. Colour: GREEN below `warnShare` of the planned time, ORANGE from there
 *            to the planned time, RED beyond it, NEUTRAL without a planned time (stepTimerState; `step_warning_share` in the
 *            targets file). A pause never changes the colour by itself. The planned-time playback (automatic advance) counts the
 *            step's time minus its pauses, so a paused step never advances.
 *            SESSION TIMER — continuous too (pauses included, since v4.5): the production time of the unit = its earlier sessions
 *            (a resumed unit) + this session's wall clock. Paused time is still summed and shown apart.
 *            PAUSE REASON — every RESUME of an operator pause (Resume button, Space, ✋, AR, and a navigation or Finish that ends
 *            the pause) first asks "Why was the assembly process paused?" (exactly three reasons, required); the pause event —
 *            unit, session, step, paused / resumed timestamps, reason, duration — is stored in the unit record (pause_events).
 *            The step, its timer and the animation frame stay as they were until the reason is confirmed.
 *            RESUME UNIT (dashboard, ?resume=<id>): an INCOMPLETE production unit is reopened — the SAME record — in a new
 *            session, at its first genuinely pending step (steps completed in the app or confirmed outside it stay completed).
 *   Finish   stops the sequence, the animation and the timer and saves the run through RunRecorder.completeRun — 'completed'
 *            when every step before the last was completed and the last step is on screen, otherwise 'incomplete' (finished
 *            early: never shown as completed). The record keeps the session: start, finish, wall-clock time, target, exceeded.
 *   v4.3     START is mandatory: before it the position never changes (App: NEXT, keys, gestures, AR, step list are locked);
 *            one Start per session. Finish opens the unit's VERIFICATION (run.verification, verification.js — required): the
 *            next unit can start only once that unit is verified and confirmed on the Dashboard (BACK TO ASSEMBLY / CONFIRM),
 *            also after a reload (the store is checked for a production unit awaiting verification).
 *   Refresh  the run in progress is resumed by the recorder (its own mode only): the timers continue from their recorded
 *            starts (the time the page was closed counts — it is production time), the first step not completed plays again
 *            and a pause that was open stays open (its reason is asked on Resume).
 */
export const AUTO_SOURCES = new Set(['ar-hidden', 'ar-visible', 'workarea']);   // v4.5: pauses made for the operator, not by them (no reason)
const r1 = (x) => Math.round(x * 10) / 10;

export class ProductionSession {
  constructor({ app, seq, recorder, steps, targets, els, toast = () => {}, now = () => Date.now(), version = null, dashboardHref = () => 'dashboard.html',
    resumeId = null, remote = null, clearResumeParam = () => {}, overlayRoot = () => null }) {
    Object.assign(this, { app, seq, recorder, steps, targets, els, toast, now, version, dashboardHref, remote, clearResumeParam, overlayRoot });
    this.flow = workflowSteps(steps);
    this.awaiting = null;            // v4.3: { id, serial } of a saved production unit awaiting its verification (or null)
    this.gateReady = false;
    this.target = targets && targets.cycle ? targets.cycle : null;       // 2700 s (45:00) — cycle_target_sec
    this.warnShare = targets && targets.warnShare ? targets.warnShare : DEFAULT_WARN_SHARE;   // v4.5: ORANGE from this share of the plan
    this.state = 'ready';            // ready | running | done (last step's planned time over) | confirm | saving | finished | error
    this.advancedFor = -1;           // the step position already advanced from (one automatic advance per step)
    this.summary = null;
    this.message = '';
    this.planned = null;
    this.selfPause = false;          // pauses made by the session itself (last step held, saving) — not operator pauses
    this.auto = { since: null, total: 0 };   // v4.5: non-operator pauses of the current step (AR hidden, work area): no playback
    this.reasonReq = null;           // v4.5: the open pause-reason request { endedBy, proceed }
    this.resumeCandidate = null;     // v4.5: { record, check } — a unit to resume (dashboard RESUME UNIT), waiting for its click
    this.sessionId = null;
    els.root.hidden = false;
    els.root.addEventListener('click', (e) => this.#onClick(e));
    seq.addEventListener('change', () => this.#onStep());
    seq.addEventListener('pausestate', () => this.#onPause());
    this.#bindReason();
    this.timer = setInterval(() => this.tick(), 200);
    if (!this.target) { this.state = 'error'; this.message = 'The production target (cycle_target_sec in step-targets.json) is not available: the session cannot start.'; }
    else if (recorder.run) this.#resume();
    this.render();
    this.refreshGate().then(() => { if (resumeId && this.state === 'ready') this.loadResume(resumeId); });
    try { this.channel = new BroadcastChannel('mf550-runs'); this.channel.addEventListener('message', (e) => { if (e.data && ['verified', 'deleted', 'updated'].includes(e.data.type)) this.refreshGate(); }); } catch { this.channel = null; }
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.refreshGate(); });
  }

  /** v4.3: is a saved production unit still waiting for its verification (this device's records)? */
  async refreshGate() {
    try {
      const all = this.recorder.store && this.recorder.store.all ? await this.recorder.store.all() : [];
      const wait = all.filter((r) => (r.mode || 'training') === 'production' && awaitingVerification(r))
        .sort((a, b) => String(b.finished_at || b.completed_at || '').localeCompare(String(a.finished_at || a.completed_at || '')));
      this.awaiting = wait.length ? { id: wait[0].id, serial: wait[0].unit_serial_number || null } : null;
      this.awaitingIds = wait.map((r) => r.id);
    } catch (err) { console.warn('[production] verification check:', err && err.message); this.awaiting = null; this.awaitingIds = []; }
    this.gateReady = true;
    if (!this.awaiting && /Verify the saved unit|is not verified yet/.test(this.message)) this.message = '';
    this.key = null; this.render();
    return this.awaiting;
  }

  get startedAt() { const r = this.recorder.run; return r ? Date.parse(r.production_started_at || r.started_at) : null; }
  /** v4.5: the operator pause in progress (stored in the run: it survives a reload) — null when none. */
  get pauseOpen() { const r = this.recorder.run; return r && r.production_pause_open ? r.production_pause_open : null; }
  get paused() { return !!this.pauseOpen; }
  /** Paused seconds of the unit: every pause event (all sessions) + the open one. */
  get pausedSec() {
    const r = this.recorder.run; if (!r) return 0;
    const t = this.now(), o = this.pauseOpen;
    return (r.pause_events || []).reduce((s, e) => s + (e.duration_sec || 0), 0) + (o ? Math.max(0, (t - Date.parse(o.paused_at)) / 1000) : 0);
  }
  /** v4.3: the position may change (NEXT, keys, gestures, AR) only while a session runs — START is mandatory. */
  get navigable() { return ['running', 'done', 'confirm'].includes(this.state); }
  /** v4.5: production time of the unit (continuous, pauses included): earlier sessions + this session's wall clock. */
  get elapsed() { const r = this.recorder.run; return r ? productionElapsed(r, this.now()).total : 0; }
  get elapsedParts() { const r = this.recorder.run; return r ? productionElapsed(r, this.now()) : { total: 0, previous: 0, current: 0, sessions: 0 }; }

  /** v4.5 STEP TIMER: seconds since the current step was entered (the recorder's open visit, wall clock) — null off a step. */
  get stepStartedMs() { const v = this.recorder.visit; return v && this.seq.isStep && v.idx === this.seq.pos ? v.t0 : null; }
  get stepElapsed() { const t0 = this.stepStartedMs; return t0 === null ? null : Math.max(0, (this.now() - t0) / 1000); }
  /** The step's playback time (planned-time playback): its time minus the operator's pauses and the automatic pauses. */
  get stepClock() {
    const t0 = this.stepStartedMs; if (t0 === null) return 0;
    const t = this.now(), r = this.recorder.run;
    const auto = this.auto.total + (this.auto.since !== null ? Math.max(0, t - this.auto.since) / 1000 : 0);
    return Math.max(0, (t - t0) / 1000 - (r ? pausedWithin(r, t0, t) : 0) - auto);
  }
  /** GREEN / ORANGE / RED / NEUTRAL of the step timer. */
  get timerState() { return stepTimerState(this.stepElapsed, this.planned, this.warnShare); }

  /** Planned seconds of a step (0-based) from the targets file; null when it has none (never invented). */
  plannedOf(pos) {
    if (!(pos >= 0 && pos < this.steps.length)) return null;
    const v = this.targets && this.targets.byName ? this.targets.byName.get(this.steps[pos].title) : undefined;
    return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
  }

  // ------------------------------------------------------------------ pauses and their reasons (v4.5)
  /** The sequencer paused / resumed (any source). An operator pause opens a pause event; automatic pauses only hold playback. */
  #onPause() {
    const live = ['running', 'done', 'confirm'].includes(this.state);
    const run = this.recorder.run, t = this.now();
    if (this.seq.paused) {
      if (!live || !run) { this.render(); return; }
      if (this.selfPause || this.autoSource) { if (this.auto.since === null) this.auto.since = t; }
      else if (!run.production_pause_open) {
        const pos = this.seq.isStep ? this.seq.pos : null;
        const step = pos !== null ? this.flow[pos] : null;
        this.recorder.update({ production_pause_open: openPause(run, { nowMs: t, sessionId: this.sessionId, step }) });
      }
    } else {
      if (this.auto.since !== null) { this.auto.total += Math.max(0, t - this.auto.since) / 1000; this.auto.since = null; }
      // a pause ended without the reason dialog (not through the App — e.g. a direct sequencer call): stored, reason not given
      if (run && run.production_pause_open && !this.selfPause && !this.autoSource) this.#closePause(null, 'unknown', true);
    }
    this.render();
  }

  /** v4.5: does ending the current pause need a reason? (an operator pause is open and the source is the operator's) */
  needsReason(source = null) { return !!this.pauseOpen && !AUTO_SOURCES.has(source); }

  /**
   * v4.5: before an operator pause ends (Resume from any source, a navigation, Finish) the reason is asked. `proceed` runs once the
   * reason is confirmed (the pause event closed first); "Stay paused" keeps everything as it is. Returns true when it ran at once.
   */
  askReason({ endedBy = 'resume', proceed = () => {} } = {}) {
    if (!this.pauseOpen) { proceed(); return true; }
    if (this.reasonReq) { this.reasonReq = { endedBy, proceed }; this.#focusReason(); return false; }   // already asked: the latest action wins
    this.reasonReq = { endedBy, proceed };
    this.#openReason();
    return false;
  }

  #closePause(reason, endedBy, allowNoReason = false) {
    const run = this.recorder.run, open = run && run.production_pause_open;
    if (!open) return null;
    const ev = closePause(open, { nowMs: this.now(), reason, endedBy, allowNoReason });
    const events = [...(run.pause_events || []), ev];
    this.recorder.update({ pause_events: events, production_pause_open: null,
      production_paused_sec: r1(events.reduce((s, e) => s + (e.duration_sec || 0), 0)), production_paused_since: null });
    return ev;
  }

  #bindReason() {
    const d = this.els.reason; if (!d) return;
    this.reasonEls = { form: d.querySelector('form'), list: d.querySelector('[data-r="list"]'), ok: d.querySelector('[data-r="ok"]'), stay: d.querySelector('[data-r="stay"]'),
      step: d.querySelector('[data-r="step"]'), since: d.querySelector('[data-r="since"]'), err: d.querySelector('[data-r="err"]'), q: d.querySelector('[data-r="q"]') };
    const E = this.reasonEls;
    E.q.textContent = PAUSE_QUESTION;
    E.list.replaceChildren(...PAUSE_REASONS.map((r, i) => {
      const lab = document.createElement('label'); lab.className = 'pr-opt';
      const inp = document.createElement('input'); inp.type = 'radio'; inp.name = 'pause-reason'; inp.value = r.id; inp.id = `pr-${r.id}`;
      const sp = document.createElement('span'); sp.textContent = r.label;
      lab.append(inp, sp); lab.dataset.k = String(i + 1); return lab;
    }));
    E.list.addEventListener('change', () => { E.ok.disabled = !this.#reasonValue(); E.err.hidden = true; });
    E.form.addEventListener('submit', (e) => { e.preventDefault(); this.#confirmReason(); });
    E.stay.addEventListener('click', () => this.#cancelReason());
    d.addEventListener('cancel', (e) => { e.preventDefault(); this.#cancelReason(); });    // Escape = stay paused
    d.addEventListener('keydown', (e) => { if (/^[1-3]$/.test(e.key)) { const i = E.list.querySelector(`.pr-opt[data-k="${e.key}"] input`); if (i) { i.checked = true; i.dispatchEvent(new Event('change', { bubbles: true })); } } });
  }

  #reasonValue() { const c = this.reasonEls && this.reasonEls.list.querySelector('input:checked'); return c ? c.value : null; }

  #openReason() {
    const d = this.els.reason; if (!d) { this.reasonReq = null; return; }
    const E = this.reasonEls, o = this.pauseOpen;
    for (const i of E.list.querySelectorAll('input')) i.checked = false;
    E.ok.disabled = true; E.err.hidden = true;
    E.step.textContent = o && o.step_number ? `Step ${o.step_number} · ${o.step_name}` : 'Production session';
    this.#reasonClock();
    // in WebXR AR only the overlay is shown: the dialog moves into it (non-modal); otherwise a modal dialog in the page
    const ar = this.overlayRoot();
    if (ar) { if (d.parentElement !== ar) ar.appendChild(d); d.classList.add('in-ar'); if (!d.open) d.show(); }
    else { if (d.parentElement !== document.body) document.body.appendChild(d); d.classList.remove('in-ar'); if (!d.open) d.showModal(); }
    clearInterval(this.reasonTimer); this.reasonTimer = setInterval(() => this.#reasonClock(), 500);
    this.#focusReason();
  }

  /** v4.5: AR started or ended while the reason is asked — the dialog moves with the view (selection kept). */
  relocateReason() {
    const d = this.els.reason; if (!d || !d.open || !this.reasonReq) return;
    const v = this.#reasonValue();
    d.close(); this.#openReason();
    if (v) { const i = this.reasonEls.list.querySelector(`input[value="${v}"]`); if (i) { i.checked = true; this.reasonEls.ok.disabled = false; } }
  }

  #reasonClock() {
    const o = this.pauseOpen, E = this.reasonEls; if (!o || !E) return;
    const a = Date.parse(o.paused_at), d = new Date(a);
    E.since.textContent = `Paused at ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} · ${clock(Math.max(0, (this.now() - a) / 1000))} so far — the step timer keeps counting`;
  }

  #focusReason() { const E = this.reasonEls; if (!E) return; const c = E.list.querySelector('input:checked') || E.list.querySelector('input'); if (c) c.focus(); }

  #confirmReason() {
    const req = this.reasonReq, reason = this.#reasonValue(), E = this.reasonEls;
    if (!req) { this.#hideReason(); return; }
    if (!reason) { E.err.textContent = 'Select why the assembly process was paused before you resume.'; E.err.hidden = false; return; }
    const ev = this.#closePause(reason, req.endedBy);
    this.reasonReq = null;
    this.#hideReason();
    if (ev) this.toast(`Pause recorded: ${ev.reason_label} · ${clock(ev.duration_sec)}`);
    req.proceed();
    this.render();
  }

  #cancelReason() { this.reasonReq = null; this.#hideReason(); this.render(); }
  #hideReason() { const d = this.els.reason; clearInterval(this.reasonTimer); if (d && d.open) d.close(); }

  // ------------------------------------------------------------------ session
  start() {
    if (this.state !== 'ready' && this.state !== 'finished') return false;       // v4.3: one Start per session (no duplicate init)
    if (!this.gateReady) { this.refreshGate().then(() => { if (!this.awaiting) this.start(); }); return false; }
    if (this.awaiting) {                                                          // v4.3: the saved unit is verified first
      this.message = `Unit ${this.awaiting.serial || '(no serial)'} is not verified yet: open the Dashboard, check its steps and confirm the verification. Then start the next unit.`;
      this.key = null; this.render(); return false;
    }
    const missing = this.steps.map((s, i) => (this.plannedOf(i) === null ? i + 1 : null)).filter((x) => x !== null);
    const t = this.now(), sid = newId('session', t);
    const run = this.recorder.start({ production_started_at: new Date(t).toISOString(), production_target_sec: this.target,
      production_missing_plan: missing, production_timing: 'continuous', production_warn_share: this.warnShare,
      production_sessions: [{ session_id: sid, kind: 'start', started_at: new Date(t).toISOString(), ended_at: null, elapsed_sec: null, paused_sec: null, app_version: this.version }],
      pause_events: [], production_pause_open: null, step_events: [] });
    if (!run) { this.message = 'A production session is already in progress.'; this.render(); return false; }
    this.#setSession(sid);
    this.summary = null; this.resumeCandidate = null;
    this.state = 'running';
    this.message = missing.length ? `No planned time for step${missing.length > 1 ? 's' : ''} ${missing.join(', ')} in the cycle plan: those steps are not timed automatically — press NEXT when done.` : '';
    this.seq.autoRestart = false;
    this.seq.goTo(0);
    this.toast('Production session started: the 45:00 timer runs and the steps follow their planned times.');
    this.render();
    return true;
  }

  #setSession(sid) { this.sessionId = sid; this.recorder.sessionId = sid; }

  // ------------------------------------------------------------------ RESUME UNIT (v4.5)
  /** Load the unit to resume (?resume=<id> from the dashboard): checked, then offered with one explicit click. */
  async loadResume(id) {
    let rec = null, err = null;
    try { rec = this.recorder.store && this.recorder.store.get ? await this.recorder.store.get(id) : null; } catch (e) { err = e; }
    if (!rec && this.remote) { try { rec = await this.remote.record(id); } catch (e) { err = e; } }
    const chk = resumeCheck(rec, this.flow, { inProgressId: this.recorder.run ? this.recorder.run.id : null, awaitingIds: this.awaitingIds || [] });
    if (!chk.ok) {
      this.resumeCandidate = null;
      this.message = `This unit cannot be resumed: ${err && !rec ? `its record could not be read (${err.message || err})` : chk.reason}`;
      this.clearResumeParam(); this.key = null; this.render();
      return false;
    }
    this.resumeCandidate = { record: rec, check: chk };
    const done = completedNames(rec).size, ext = (rec.steps || []).filter((s) => !s.completed_at && s.external && s.external.completed_at).length;
    const prev = productionElapsed({ ...rec, production_sessions: sessionsOf(rec).map((s) => ({ ...s, ended_at: s.ended_at || rec.finished_at })) }, this.now()).previous;
    this.message = `Unit ${rec.unit_serial_number || '(no serial)'} — finished early with ${done} of ${this.flow.length} steps completed${ext ? ` (${ext} outside the app)` : ''}. `
      + `It resumes at step ${chk.next + 1} · ${this.flow[chk.next].step_name}. Its earlier production time (${clock(prev)}) is kept; this session's time is recorded separately.`
      + (chk.reopen.length ? ` ${chk.reopen.length} step${chk.reopen.length > 1 ? 's' : ''} not verified at the last verification ${chk.reopen.length > 1 ? 'are' : 'is'} reopened.` : '');
    this.key = null; this.render();
    return true;
  }

  async resumeUnit() {
    const c = this.resumeCandidate;
    if (!c || this.state !== 'ready') return false;
    const t = this.now(), sid = newId('session', t);
    let prepared;
    try {
      await this.refreshGate();
      let fresh = null; try { fresh = await this.recorder.store.get(c.record.id); } catch { fresh = null; }
      prepared = prepareResume(fresh || c.record, this.flow, { nowMs: t, sessionId: sid, appVersion: this.version,
        inProgressId: this.recorder.run ? this.recorder.run.id : null, awaitingIds: this.awaitingIds || [] });
    } catch (err) {
      this.resumeCandidate = null; this.message = `This unit cannot be resumed: ${err.message || err}`; this.clearResumeParam(); this.key = null; this.render(); return false;
    }
    const run = await this.recorder.resumeRecord(prepared.run);
    if (!run) { this.message = 'This unit cannot be resumed: another production session is in progress on this device.'; this.key = null; this.render(); return false; }
    this.#setSession(sid);
    this.resumeCandidate = null; this.summary = null; this.awaiting = null;
    this.clearResumeParam();
    this.state = 'running';
    this.message = '';
    this.seq.autoRestart = false;
    this.seq.goTo(prepared.next);
    this.toast(`Unit ${run.unit_serial_number || '(no serial)'} resumed at step ${prepared.next + 1}: the same record continues in a new session.`);
    try { if (this.channel) this.channel.postMessage({ type: 'updated', id: run.id }); } catch { /* closed */ }
    this.render();
    return true;
  }

  /** Finish (button). Before the last step a confirmation is asked first: the session is then saved as incomplete. */
  requestFinish() {
    if (!['running', 'done', 'confirm'].includes(this.state)) return;
    if (this.needsReason()) { this.askReason({ endedBy: 'finish', proceed: () => this.requestFinish() }); return; }   // v4.5
    if (this.state !== 'confirm' && !this.#complete()) { this.state = 'confirm'; this.render(); return; }
    this.#finish();
  }

  #complete() {
    const st = this.recorder.stats();
    if (!st || !this.seq.isStep || this.seq.pos !== this.seq.last) return false;
    const done = completedNames(this.recorder.run);                    // v4.5: completed in the app or confirmed outside it
    return this.flow.slice(0, -1).every((s) => done.has(s.step_name));
  }

  async #finish() {
    const complete = this.#complete();
    if (this.pauseOpen) this.#closePause(null, 'finish', true);         // (the reason was asked before; never left open)
    this.state = 'saving'; this.render();
    this.selfPause = true; this.seq.pause(); this.selfPause = false;
    if (this.app.narrator) this.app.narrator.stop();
    const finishedAt = this.now(), finIso = new Date(finishedAt).toISOString();
    const pos = this.seq.isStep ? this.seq.pos : null;
    try {
      const snap = await this.recorder.completeRun({ status: complete ? 'completed' : 'incomplete', fields: (run) => {
        // v4.5: the open session ends here (continuous wall clock, its pauses summed apart); earlier sessions are kept as they are
        const pausesOf = (sid) => (run.pause_events || []).filter((e) => e.session_id === sid).reduce((s, e) => s + (e.duration_sec || 0), 0);
        const sessions = sessionsOf(run).map((s) => (s.ended_at ? s : { ...s, ended_at: finIso, elapsed_sec: r1(Math.max(0, (finishedAt - Date.parse(s.started_at)) / 1000)), paused_sec: r1(pausesOf(s.session_id)) }));
        const el = productionElapsed({ ...run, production_sessions: sessions }, finishedAt);
        const cur = sessions[sessions.length - 1] || null;
        const done = completedNames(run), ext = (run.steps || []).filter((x) => !x.completed_at && x.external && x.external.completed_at).length;
        const elapsed = r1(el.total);
        const production = { target_sec: this.target, started_at: (sessions[0] && sessions[0].started_at) || run.production_started_at || run.started_at, finished_at: finIso,
          elapsed_sec: elapsed, paused_sec: r1((run.pause_events || []).reduce((s, e) => s + (e.duration_sec || 0), 0)),
          session_sec: cur ? cur.elapsed_sec : elapsed, previous_sec: r1(elapsed - (cur ? cur.elapsed_sec || 0 : 0)), sessions: sessions.length, resumed: sessions.length > 1,
          timing: 'continuous', exceeded: elapsed > this.target, completion: complete ? 'completed' : 'finished_early',
          steps_completed: done.size, steps_completed_tracked: run.steps.filter((x) => x.completed_at).length, steps_completed_external: ext, steps_total: this.steps.length,
          last_step: pos !== null ? pos + 1 : null, missing_plan: run.production_missing_plan || [] };
        // v4.3: the unit's verification is opened (required before the next unit): the Dashboard checks it step by step
        const verification = newVerification({ ...run, production }, this.flow, { required: true, now: finIso, appVersion: this.version });
        return { production, production_sessions: sessions, verification };
      } });
      this.awaiting = { id: snap.id, serial: snap.unit_serial_number || null }; this.gateReady = true;
      this.summary = snap;
      this.state = 'finished';
      this.message = '';
      this.#setSession(null);
      this.toast((complete ? 'Production session saved: completed.' : 'Production session saved as incomplete (finished early).') + ' Verify the unit on the Dashboard before the next one.');
    } catch (err) {
      this.state = complete ? 'done' : 'running';
      this.message = `The session could not be saved (${err.message}). It is still in progress — try Finish again.`;
      this.seq.resume();
    }
    this.render();
  }

  /** After a reload: the run in progress continues (same session); a pause that was open stays open. */
  #resume() {
    const r = this.recorder.run;
    this.state = 'running';
    const ss = sessionsOf(r), open = ss.filter((s) => !s.ended_at).pop();
    this.#setSession(open ? open.session_id : (ss.length ? ss[ss.length - 1].session_id : null));
    if (!r.production_pause_open && r.production_paused_since) {        // a v4.2 record paused when the page was closed
      const step = r.open_visit ? this.flow.find((s) => s.step_name === r.open_visit.step_name) || null : null;
      this.recorder.update({ production_pause_open: { ...openPause(r, { nowMs: Date.parse(r.production_paused_since), sessionId: this.sessionId, step }) }, production_paused_since: null });
    }
    const done = completedNames(r);
    let next = this.flow.findIndex((s) => !done.has(s.step_name));
    if (next < 0) next = this.steps.length - 1;
    const wasPaused = !!this.recorder.run.production_pause_open;
    this.message = `Production session resumed after a reload: step ${next + 1} plays again; the timers continue from where they started.${wasPaused ? ' It is still paused: press Resume and give the reason.' : ''}`;
    this.seq.autoRestart = false;
    setTimeout(() => {
      this.seq.goTo(next);
      if (wasPaused && this.app.togglePlayback) setTimeout(() => { if (!this.seq.paused) this.app.togglePlayback('restore'); this.render(); }, 0);
    }, 0);
  }

  // ------------------------------------------------------------------ steps and timing
  /** A step was shown: fit its animation to its planned time (whole passes at the speed that fills it). */
  #onStep() {
    this.auto = { since: null, total: 0 };
    this.passes = 1;
    const pos = this.seq.pos;
    this.planned = this.plannedOf(pos);
    if (!['running', 'done', 'confirm'].includes(this.state)) return;
    if (this.state === 'done' && pos !== this.seq.last) this.state = 'running';
    const seq = this.seq;
    seq.loop = true;
    if (!seq.isStep || this.planned === null) { seq.speed = 1; this.render(); return; }
    const pass = (seq.duration + seq.hold) / seq.rate;                 // real seconds of one pass (animation + its hold) at speed 1
    const n = Math.max(1, Math.round(this.planned / pass));
    seq.speed = (n * pass) / this.planned;
    this.passes = n;
    this.render();
  }

  tick() {
    if (!['running', 'done', 'confirm'].includes(this.state)) return this.render();
    this.recorder.input();                                             // the operator is working at the unit: no idle time
    const seq = this.seq;
    // the planned-time playback: the step's time minus its pauses (timestamps) — one automatic advance per step, never while paused
    if (seq.isStep && !seq.paused && this.planned !== null && this.stepClock >= this.planned && this.advancedFor !== seq.pos) {
      this.advancedFor = seq.pos;
      if (seq.pos < seq.last) { this.app.next('production'); return this.render(); }
      if (this.state === 'running') { this.state = 'done'; this.selfPause = true; seq.pause(); this.selfPause = false; }   // the last step: hold it until Finish
    }
    if (this.advancedFor !== seq.pos && this.advancedFor !== -1 && seq.pos !== this.advancedFor) this.advancedFor = -1;
    this.render();
  }

  // ------------------------------------------------------------------ view
  /** The bar is rebuilt only when its structure changes (state, step, message); the clock values are updated in place, so a
   *  button is never replaced under the operator's click. */
  render() {
    const { els } = this;
    const run = this.recorder.run;
    const live = ['running', 'done', 'confirm', 'saving'].includes(this.state);
    const el = live ? this.elapsed : this.summary && this.summary.production ? this.summary.production.elapsed_sec : 0;
    const rem = this.target !== null ? this.target - el : null;
    const over = rem !== null && rem < 0;
    const pos = this.seq.isStep ? this.seq.pos : null;
    const planned = pos !== null ? this.planned : null;
    const doneCount = run ? completedNames(run).size : 0;
    const cand = this.resumeCandidate;
    const key = [this.state, pos, planned, this.message, this.summary ? this.summary.id : '', this.passes, this.state === 'confirm' ? doneCount : '', this.paused, this.awaiting ? this.awaiting.id : '', cand ? cand.record.id : ''].join('|');
    els.root.dataset.state = this.state;
    if (this.state !== this.lastState) { this.lastState = this.state; if (this.app.refreshNavigation) this.app.refreshNavigation(); }   // v4.3: lock / unlock
    els.root.classList.toggle('is-over', over);
    els.root.classList.toggle('is-paused', this.paused);
    if (key !== this.key) {
      this.key = key;
      const btn = (id, label, cls, dis = false) => `<button type="button" class="btn ${cls}" data-act="${id}"${dis ? ' disabled' : ''}>${label}</button>`;
      let actions = '';
      if ((this.state === 'ready' || this.state === 'error') && cand) actions = btn('resume', `Resume unit ${esc(cand.record.unit_serial_number || '')}`.trim(), 'btn-accent prod-resume') + btn('cancel-resume', 'Cancel', 'btn-ghost');
      else if (this.state === 'ready' || this.state === 'error') actions = btn('start', 'Start', 'btn-accent prod-start', this.state === 'error');
      else if (this.state === 'finished' || (this.state === 'ready' && this.awaiting)) {
        // v4.3: the saved unit is verified on the Dashboard first (its step checklist, CONFIRM) — then the next unit starts
        const id = this.awaiting ? this.awaiting.id : this.summary ? this.summary.id : null;
        actions = (this.awaiting ? `<a class="btn btn-accent prod-verify" data-act="verify" href="${esc(this.dashboardHref(id))}">Verify unit in Dashboard</a>` : '')
          + btn('start', this.state === 'finished' ? 'Start next unit' : 'Start', 'btn-ghost prod-start', !!this.awaiting);
      }
      else if (this.state === 'confirm') actions = `<span class="prod-confirm">Finish now? ${doneCount} of ${this.steps.length} steps completed — it is saved as incomplete.</span>`
        + btn('finish', 'Finish (incomplete)', 'btn-danger') + btn('cancel', 'Continue', 'btn-ghost');
      else actions = btn('finish', 'Finish', this.state === 'done' ? 'btn-accent prod-finish' : 'btn-ghost prod-finish', this.state === 'saving');
      const stepTxt = pos !== null && this.navigable ? `Step ${pos + 1} / ${this.steps.length} · ${esc(this.steps[pos].title)}`
        : this.state === 'finished' ? 'Session saved' : cand ? `Resume unit ${esc(cand.record.unit_serial_number || '(no serial)')}` : this.awaiting ? 'Waiting for the verification of the last unit' : 'Not started';
      const sessions = run ? sessionsOf(run).length : 0;
      const plannedTxt = pos === null || !this.navigable ? '' : planned === null ? '<span class="prod-warn">No planned time — press NEXT when done</span>'
        : `Planned <b>${clock(planned)}</b>${this.passes > 1 ? ` · animation ×${this.passes}` : ''}${sessions > 1 ? ` · resumed unit (session ${sessions})` : ''}`;
      let result = '';
      if (this.state === 'finished' && this.summary) {
        const P = this.summary.production || {};
        result = this.summary.status === 'completed'
          ? `<span class="prod-result ${P.exceeded ? 'warn' : 'ok'}">Completed in ${clock(P.elapsed_sec)} · target ${clock(P.target_sec)} · ${P.exceeded ? `exceeded by ${clock(P.elapsed_sec - P.target_sec)}` : 'within target'} · saved</span>`
          : `<span class="prod-result warn">Finished early (incomplete) after ${clock(P.elapsed_sec)} · ${P.steps_completed} of ${P.steps_total} steps · saved</span>`;
      }
      const showStep = pos !== null && this.navigable;
      els.root.innerHTML = `<div class="prod-title"><span class="prod-kicker">Unit Installation Production</span><span class="prod-step">${stepTxt}</span><span class="prod-plan">${plannedTxt}</span></div>`
        + '<div class="prod-clock" role="timer" aria-live="off">'
        + (showStep ? `<div class="prod-steptimer" data-v="steptimer" title="Step time: from the moment the step was entered, pauses included"><span class="prod-l">Step time</span><b class="prod-v" data-v="steptime"></b></div>` : '')
        + `<div><span class="prod-l">${this.paused ? '<span class="prod-paused">Paused</span> · timers running' : 'Elapsed'}</span><b class="prod-v" data-v="elapsed"></b></div>`
        + '<div><span class="prod-l" data-v="remlabel"></span><b class="prod-v" data-v="remaining"></b></div>'
        + `<div><span class="prod-l">Target</span><b class="prod-v" data-v="target">${this.target ? clock(this.target) : '—'}</b></div></div>`
        + `<div class="prod-actions">${result}${actions}</div>`
        + (this.message ? `<p class="prod-msg">${esc(this.message)}</p>` : '');
    }
    const set = (k, v) => { const n = els.root.querySelector(`[data-v="${k}"]`); if (n && n.textContent !== v) n.textContent = v; };
    set('elapsed', clock(el));
    set('remlabel', over ? 'Over target' : 'Remaining');
    set('remaining', rem === null ? '—' : clock(Math.abs(rem)));
    const rv = els.root.querySelector('[data-v="remaining"]'); if (rv) rv.classList.toggle('over', over);
    const st = els.root.querySelector('[data-v="steptimer"]');
    if (st) {
      const se = this.stepElapsed, state = this.timerState;
      set('steptime', se === null ? '—' : clock(se));
      if (st.dataset.timer !== state) { st.dataset.timer = state; els.root.dataset.timer = state; }
      const lab = state === 'red' ? `over the planned ${clock(planned)}` : state === 'orange' ? `near the planned ${clock(planned)}` : state === 'green' ? `within the planned ${clock(planned)}` : 'no planned time';
      if (st.getAttribute('aria-label') !== lab) st.setAttribute('aria-label', `Step time, ${lab}`);
    } else delete els.root.dataset.timer;
  }

  #onClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    const a = b.dataset.act;
    if (a === 'verify') return;                                         // a link: the Dashboard opens on that unit
    if (a === 'start') this.start();
    else if (a === 'resume') this.resumeUnit();
    else if (a === 'cancel-resume') { this.resumeCandidate = null; this.message = ''; this.clearResumeParam(); this.key = null; this.render(); }
    else if (a === 'finish') this.requestFinish();
    else if (a === 'cancel') { this.state = this.seq.pos === this.seq.last && this.stepClock >= (this.planned || Infinity) ? 'done' : 'running'; this.render(); }
  }
}

function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]); }
