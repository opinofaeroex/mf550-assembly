import { clock } from '../runs/analytics.js';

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
 *   Timer    wall clock from Start: elapsed, remaining of the target, exceeded (it keeps counting past the target — the session
 *            never stops by itself). v4.2: a PAUSE by the operator (Pause button, Space, ✋ open palm) stops the session timer too:
 *            elapsed and remaining freeze, the step keeps its remaining planned time (its clock counts only while it plays) and
 *            everything continues from there on Resume. Paused time is summed in the run (production_paused_sec) and left out of
 *            the elapsed production time; a pause still open when the page is reloaded ends when the session resumes.
 *   Finish   stops the sequence, the animation and the timer and saves the run through RunRecorder.completeRun — 'completed'
 *            when every step before the last was completed and the last step is on screen, otherwise 'incomplete' (finished
 *            early: never shown as completed). The record keeps the session: start, finish, wall-clock time, target, exceeded.
 *   Refresh  the run in progress is resumed by the recorder (its own mode only): the timer continues from the recorded start
 *            (the time the page was closed counts — it is production time) and the first step not completed plays again.
 */
export class ProductionSession {
  constructor({ app, seq, recorder, steps, targets, els, toast = () => {}, now = () => Date.now() }) {
    Object.assign(this, { app, seq, recorder, steps, targets, els, toast, now });
    this.target = targets && targets.cycle ? targets.cycle : null;       // 2700 s (45:00) — cycle_target_sec
    this.state = 'ready';            // ready | running | done (last step's planned time over) | confirm | saving | finished | error
    this.stepClock = 0;              // real seconds the current step has played (pauses excluded)
    this.advancedFor = -1;           // the step position already advanced from (one automatic advance per step)
    this.lastTick = null;
    this.summary = null;
    this.message = '';
    this.planned = null;
    this.pausedSince = null;         // v4.2: wall-clock ms when the operator paused (null = not paused)
    this.selfPause = false;          // pauses made by the session itself (last step held, saving) never stop the timer
    els.root.hidden = false;
    els.root.addEventListener('click', (e) => this.#onClick(e));
    seq.addEventListener('change', () => this.#onStep());
    seq.addEventListener('pausestate', () => this.#onPause());
    this.timer = setInterval(() => this.tick(), 200);
    if (!this.target) { this.state = 'error'; this.message = 'The production target (cycle_target_sec in step-targets.json) is not available: the session cannot start.'; }
    else if (recorder.run) this.#resume();
    this.render();
  }

  get startedAt() { const r = this.recorder.run; return r ? Date.parse(r.production_started_at || r.started_at) : null; }
  /** v4.2: production time — wall clock since Start minus every operator pause (the open one included). */
  get pausedSec() {
    const r = this.recorder.run, done = r && Number.isFinite(r.production_paused_sec) ? r.production_paused_sec : 0;
    return done + (this.pausedSince !== null ? Math.max(0, (this.now() - this.pausedSince) / 1000) : 0);
  }
  get paused() { return this.pausedSince !== null; }
  get elapsed() { const s = this.startedAt; return s === null ? 0 : Math.max(0, (this.now() - s) / 1000 - this.pausedSec); }

  /** v4.2: the operator paused / resumed the step (any source): the session timer stops / continues with it. */
  #onPause() {
    const live = ['running', 'confirm'].includes(this.state);
    if (this.seq.paused) {
      if (live && !this.selfPause && this.pausedSince === null) {
        this.pausedSince = this.now();
        this.recorder.update({ production_paused_since: new Date(this.pausedSince).toISOString() });
      }
    } else this.#endPause();
    this.render();
  }

  #endPause() {
    if (this.pausedSince === null) return;
    const r = this.recorder.run, prev = r && Number.isFinite(r.production_paused_sec) ? r.production_paused_sec : 0;
    const add = Math.max(0, (this.now() - this.pausedSince) / 1000);
    this.pausedSince = null;
    this.recorder.update({ production_paused_sec: Math.round((prev + add) * 10) / 10, production_paused_since: null });
  }

  /** Planned seconds of a step (0-based) from the targets file; null when it has none (never invented). */
  plannedOf(pos) {
    if (!(pos >= 0 && pos < this.steps.length)) return null;
    const v = this.targets && this.targets.byName ? this.targets.byName.get(this.steps[pos].title) : undefined;
    return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
  }

  // ------------------------------------------------------------------ session
  start() {
    if (this.state !== 'ready' && this.state !== 'finished') return false;
    const missing = this.steps.map((s, i) => (this.plannedOf(i) === null ? i + 1 : null)).filter((x) => x !== null);
    const run = this.recorder.start({ production_started_at: new Date(this.now()).toISOString(), production_target_sec: this.target,
      production_missing_plan: missing });
    if (!run) { this.message = 'A production session is already in progress.'; this.render(); return false; }
    this.summary = null;
    this.state = 'running';
    this.message = missing.length ? `No planned time for step${missing.length > 1 ? 's' : ''} ${missing.join(', ')} in the cycle plan: those steps are not timed automatically — press NEXT when done.` : '';
    this.seq.autoRestart = false;
    this.seq.goTo(0);
    this.toast('Production session started: the 45:00 timer runs and the steps follow their planned times.');
    this.render();
    return true;
  }

  /** Finish (button). Before the last step a confirmation is asked first: the session is then saved as incomplete. */
  requestFinish() {
    if (!['running', 'done', 'confirm'].includes(this.state)) return;
    if (this.state !== 'confirm' && !this.#complete()) { this.state = 'confirm'; this.render(); return; }
    this.#finish();
  }

  #complete() {
    const st = this.recorder.stats();
    if (!st || !this.seq.isStep || this.seq.pos !== this.seq.last) return false;
    const r = this.recorder.run;
    const done = new Set(r.steps.filter((x) => x.completed_at).map((x) => x.step_number));
    return this.steps.slice(0, -1).every((_, i) => done.has(i + 1));
  }

  async #finish() {
    const complete = this.#complete();
    this.#endPause();                                                   // v4.2: an open pause ends at Finish
    this.state = 'saving'; this.render();
    this.selfPause = true; this.seq.pause(); this.selfPause = false;
    if (this.app.narrator) this.app.narrator.stop();
    const finishedAt = this.now(), elapsed = Math.round(this.elapsed * 10) / 10;
    const pos = this.seq.isStep ? this.seq.pos : null;
    try {
      const snap = await this.recorder.completeRun({ status: complete ? 'completed' : 'incomplete', fields: (run) => ({
        production: { target_sec: this.target, started_at: run.production_started_at || run.started_at, finished_at: new Date(finishedAt).toISOString(),
          elapsed_sec: elapsed, paused_sec: Math.round((run.production_paused_sec || 0) * 10) / 10,
          exceeded: elapsed > this.target, completion: complete ? 'completed' : 'finished_early',
          steps_completed: run.steps.filter((x) => x.completed_at).length, steps_total: this.steps.length,
          last_step: pos !== null ? pos + 1 : null, missing_plan: run.production_missing_plan || [] },
      }) });
      this.summary = snap;
      this.state = 'finished';
      this.message = '';
      this.toast(complete ? 'Production session saved: completed.' : 'Production session saved as incomplete (finished early).');
    } catch (err) {
      this.state = complete ? 'done' : 'running';
      this.message = `The session could not be saved (${err.message}). It is still in progress — try Finish again.`;
      this.seq.resume();
    }
    this.render();
  }

  #resume() {
    const r = this.recorder.run;
    this.state = 'running';
    if (r.production_paused_since) {                                    // v4.2: paused when the page was closed: ends now
      this.pausedSince = Date.parse(r.production_paused_since);
      this.#endPause();
    }
    const done = new Set(r.steps.filter((x) => x.completed_at).map((x) => x.step_number));
    let next = this.steps.findIndex((_, i) => !done.has(i + 1));
    if (next < 0) next = this.steps.length - 1;
    this.message = `Production session resumed after a reload: step ${next + 1} plays again; the timer continues from the start of the session.`;
    this.seq.autoRestart = false;
    setTimeout(() => this.seq.goTo(next), 0);
  }

  // ------------------------------------------------------------------ steps and timing
  /** A step was shown: fit its animation to its planned time (whole passes at the speed that fills it). */
  #onStep() {
    this.stepClock = 0;
    this.lastTick = null;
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
    const t = this.now();
    if (!['running', 'done', 'confirm'].includes(this.state)) { this.lastTick = t; return; }
    // real seconds since the last tick (timers of a hidden page run late); a long gap (device asleep) counts at most 60 s — and
    // never more than one automatic advance per tick
    const dt = this.lastTick === null ? 0 : Math.min(60, Math.max(0, (t - this.lastTick) / 1000));
    this.lastTick = t;
    this.recorder.input();                                             // the operator is working at the unit: no idle time
    const seq = this.seq;
    if (seq.isStep && !seq.paused) this.stepClock += dt;
    if (seq.isStep && this.planned !== null && this.stepClock >= this.planned && this.advancedFor !== seq.pos) {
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
    const stepLeft = planned !== null ? Math.max(0, planned - this.stepClock) : null;
    const doneCount = run ? run.steps.filter((x) => x.completed_at).length : 0;
    const key = [this.state, pos, planned, this.message, this.summary ? this.summary.id : '', this.passes, this.state === 'confirm' ? doneCount : '', this.paused].join('|');
    els.root.dataset.state = this.state;
    els.root.classList.toggle('is-over', over);
    els.root.classList.toggle('is-paused', this.paused);
    if (key !== this.key) {
      this.key = key;
      const btn = (id, label, cls, dis = false) => `<button type="button" class="btn ${cls}" data-act="${id}"${dis ? ' disabled' : ''}>${label}</button>`;
      let actions = '';
      if (this.state === 'ready' || this.state === 'error') actions = btn('start', 'Start', 'btn-accent prod-start', this.state === 'error');
      else if (this.state === 'finished') actions = btn('start', 'Start next unit', 'btn-accent prod-start');
      else if (this.state === 'confirm') actions = `<span class="prod-confirm">Finish now? ${doneCount} of ${this.steps.length} steps completed — it is saved as incomplete.</span>`
        + btn('finish', 'Finish (incomplete)', 'btn-danger') + btn('cancel', 'Continue', 'btn-ghost');
      else actions = btn('finish', 'Finish', this.state === 'done' ? 'btn-accent prod-finish' : 'btn-ghost prod-finish', this.state === 'saving');
      const stepTxt = pos !== null ? `Step ${pos + 1} / ${this.steps.length} · ${esc(this.steps[pos].title)}` : (this.state === 'finished' ? 'Session saved' : 'Not started');
      const plannedTxt = pos === null ? '' : planned === null ? '<span class="prod-warn">No planned time — press NEXT when done</span>'
        : `Planned <b>${clock(planned)}</b> · <span data-v="left"></span> left${this.passes > 1 ? ` · animation ×${this.passes}` : ''}`;
      let result = '';
      if (this.state === 'finished' && this.summary) {
        const P = this.summary.production || {};
        result = this.summary.status === 'completed'
          ? `<span class="prod-result ${P.exceeded ? 'warn' : 'ok'}">Completed in ${clock(P.elapsed_sec)} · target ${clock(P.target_sec)} · ${P.exceeded ? `exceeded by ${clock(P.elapsed_sec - P.target_sec)}` : 'within target'} · saved</span>`
          : `<span class="prod-result warn">Finished early (incomplete) after ${clock(P.elapsed_sec)} · ${P.steps_completed} of ${P.steps_total} steps · saved</span>`;
      }
      els.root.innerHTML = `<div class="prod-title"><span class="prod-kicker">Unit Installation Production</span><span class="prod-step">${stepTxt}</span><span class="prod-plan">${plannedTxt}</span></div>`
        + `<div class="prod-clock" role="timer" aria-live="off"><div><span class="prod-l">${this.paused ? '<span class="prod-paused">Paused</span> · timer stopped' : 'Elapsed'}</span><b class="prod-v" data-v="elapsed"></b></div>`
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
    if (stepLeft !== null) set('left', clock(stepLeft));
  }

  #onClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    const a = b.dataset.act;
    if (a === 'start') this.start();
    else if (a === 'finish') this.requestFinish();
    else if (a === 'cancel') { this.state = this.seq.pos === this.seq.last && this.stepClock >= (this.planned || Infinity) ? 'done' : 'running'; this.render(); }
  }
}

function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]); }
