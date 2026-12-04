/**
 * RunControls (v2.8) — the assembly-run indicator in the header of the unit installation and the Assembly Run
 * window (its panel). Everything it shows comes from the RunRecorder; it never edits times.
 *
 *   indicator   a dot only — grey: no run timed · green: a run is being timed · green ring with a tick: the run was
 *               completed and saved (until the next run starts). The operator never sees elapsed time: no clock, no
 *               minutes or seconds anywhere in the assembly view (the times are in the dashboard).
 *   window      in progress: unit serial number, steps completed, Complete run / Abandon run.
 *               finish mode (opened by NEXT / FINISH RUN / thumbs up on the final step): review + explicit
 *               "Confirm completion" (a click — a gesture can never confirm), then the saved record and the
 *               next unit. A failed save keeps the run in progress and offers a retry; nothing restarts before the
 *               completed record is stored.
 */
export class RunControls {
  constructor({ recorder, els, dashboardHref, toast, afterComplete = () => {}, startNext = () => {} }) {
    Object.assign(this, { recorder, els, dashboardHref, toast, afterComplete, startNext });
    this.confirm = null;            // 'complete' | 'abandon' | null
    this.mode = null;               // null | 'finish'
    this.saving = false;
    this.error = null;
    els.root.hidden = false;
    els.chip.addEventListener('click', () => this.toggle());
    document.addEventListener('pointerdown', (e) => { if (!els.pop.hidden && !els.root.contains(e.target) && !this.saving) this.toggle(false); });
    els.pop.addEventListener('keydown', (e) => { if (e.key === 'Escape') { this.toggle(false); els.chip.focus(); } });
    els.pop.addEventListener('click', (e) => this.#onClick(e));
    els.pop.addEventListener('change', (e) => { if (e.target.id === 'run-serial') recorder.setSerial(e.target.value); });
    els.pop.addEventListener('keydown', (e) => { if (e.target.id === 'run-serial' && e.key === 'Enter') { recorder.setSerial(e.target.value); e.target.blur(); } });
    recorder.addEventListener('change', () => {
      // finish mode belongs to the final step: leaving it (PREVIOUS, a gesture) closes the review
      const st = recorder.stats();
      if (this.mode === 'finish' && !this.saving && st && st.step !== st.total) { this.mode = null; this.confirm = null; this.toggle(false); return; }
      this.render();
    });
    recorder.addEventListener('start', () => { this.mode = null; this.error = null; toast('Assembly run started: each step is recorded in the background. Add the unit serial number in the run window.'); });
    recorder.addEventListener('resume', () => toast('Assembly run in progress resumed.'));
    recorder.addEventListener('abandon', () => toast('Assembly run abandoned: it is not counted.'));
    recorder.addEventListener('discard', () => { this.mode = null; this.confirm = null; this.error = null; if (!els.pop.hidden) this.toggle(false); else this.render(); });   // v2.9: deleted in the dashboard
    this.render();
  }

  /** 'idle' | 'active' | 'done' — what the dot shows. */
  get state() { return this.recorder.active ? 'active' : this.recorder.lastCompleted ? 'done' : 'idle'; }
  get isOpen() { return !this.els.pop.hidden; }

  toggle(open = this.els.pop.hidden) {
    this.els.pop.hidden = !open;
    this.els.chip.setAttribute('aria-expanded', String(open));
    if (!open) { this.confirm = null; if (this.mode === 'finish' && !this.saving) this.mode = null; }
    this.render();
    if (open) { const f = this.els.pop.querySelector('[data-focus]') || this.els.pop.querySelector('input, button'); if (f) f.focus({ preventScroll: true }); }
  }

  /** The final step was finished (NEXT, FINISH RUN, thumbs up): open the window to review and confirm. Idempotent. */
  openFinish() {
    if (!this.recorder.active) return false;
    if (this.mode === 'finish' && this.isOpen) return true;
    this.mode = 'finish';
    this.confirm = null;
    this.error = null;
    this.toggle(true);
    return true;
  }

  async #onClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b || this.saving) return;
    const act = b.dataset.act, st = this.recorder.stats();
    if (act === 'complete') {
      if (this.mode !== 'finish' && st && st.completed < st.total && this.confirm !== 'complete') { this.confirm = 'complete'; this.render(); return; }
      await this.#complete();
    } else if (act === 'abandon') {
      if (this.confirm !== 'abandon') { this.confirm = 'abandon'; this.render(); return; }
      this.confirm = null; this.mode = null; this.recorder.abandonRun().then(() => this.toggle(false));
    } else if (act === 'cancel') { this.confirm = null; this.render(); }
    else if (act === 'back') { this.toggle(false); }
    else if (act === 'next-unit') { this.toggle(false); this.startNext(); }
  }

  async #complete() {
    this.confirm = null;
    this.saving = true; this.error = null;
    this.render();
    try {
      const done = await this.recorder.completeRun();             // resolves only once the record is stored
      this.saving = false;
      if (done) {
        this.mode = 'saved';
        this.toast('Assembly run saved: it is in the dashboard. Ready for the next unit.');
        this.afterComplete(done);                                  // back to the starting position (overview)
      }
    } catch (err) {
      this.saving = false;
      this.error = err && err.message ? err.message : String(err);
      console.warn('[runs]', this.error);
    }
    this.render();
  }

  render() {
    const { els } = this;
    const st = this.recorder.stats();
    const state = this.state;
    els.root.dataset.state = state;
    els.root.classList.toggle('is-active', state === 'active');
    const label = { active: 'Assembly timing active', done: 'Assembly run completed and saved', idle: 'Assembly timing off: a run starts at step 1' }[state];
    els.chipText.textContent = label;                               // read by screen readers only (the indicator is the dot)
    els.chip.title = `${label} · open the Assembly Run window`;
    els.chip.setAttribute('aria-label', `${label}. Open the Assembly Run window`);
    if (els.pop.hidden) return;
    els.pop.classList.toggle('is-finish', this.mode === 'finish' || this.mode === 'saved');
    const keep = this.recorder.persistent ? 'Records are kept on this device.' : 'This browser does not keep data: the record is lost when the page closes.';
    const last = this.recorder.lastCompleted;
    let html;
    if (this.mode === 'saved' || (!st && last)) {
      const n = last ? last.steps.filter((x) => x.completed_at).length : 0;
      html = `<h3>Assembly run <span class="run-state is-done">saved</span></h3>
        <p class="run-done"><b>Unit ${esc(last && last.unit_serial_number ? last.unit_serial_number : 'without serial number')}</b> is recorded as completed
          (${n} of ${last ? last.steps_total : '—'} steps). The record is kept in the history and shown in the dashboard.</p>
        <p class="run-note">The workflow is back at its starting position. The next run starts by itself, with a new record, when step 1 is shown.</p>
        <div class="run-actions"><button class="btn btn-accent btn-small" data-act="next-unit" data-focus>Start next unit (step 1)</button><button class="btn btn-small" data-act="back">Close</button></div>`;
    } else if (!st) {
      html = `<h3>Assembly run</h3><p class="run-note">A run starts automatically when step 1 is shown and is recorded in the background
        (the green dot). After the final step, this window opens to confirm the completed unit.</p>`;
    } else if (this.mode === 'finish') {
      // the final step is completed together with the run (when its minimum time is reached)
      const after = Math.min(st.total, st.completed + (st.current_done && st.step === st.total ? 1 : 0));
      const pend = st.total - after;
      html = `<h3>Finish the assembly <span class="run-state">step ${st.total} of ${st.total}</span></h3>
        <p class="run-done">The final step is done. Check the unit serial number, then confirm the completion to save the record.</p>
        <label class="run-field"><span>Unit serial number</span><input id="run-serial" type="text" maxlength="40" autocomplete="off" spellcheck="false" placeholder="Not set" data-focus></label>
        <dl class="run-stats"><div><dt>Steps completed</dt><dd>${after} / ${st.total}</dd></div>
          <div><dt>Status</dt><dd>${pend > 0 ? `${pend} pending` : 'All steps done'}</dd></div></dl>
        ${pend > 0 ? `<p class="run-warn">${pend} step${pend > 1 ? 's were' : ' was'} passed without a completed time; ${pend > 1 ? 'they stay' : 'it stays'} pending in the record.</p>` : ''}
        ${this.error ? `<p class="run-warn" role="alert">${esc(this.error)} The run is still in progress: try again.</p>` : ''}
        <div class="run-actions"><button class="btn btn-accent" data-act="complete" ${this.saving ? 'disabled' : ''}>${this.saving ? 'Saving…' : this.error ? 'Retry: confirm completion' : 'Confirm completion'}</button>
          <button class="btn btn-small" data-act="back" ${this.saving ? 'disabled' : ''}>Back to step ${st.total}</button></div>`;
    } else {
      const pend = st.total - st.completed;
      const confirm = this.confirm === 'complete'
        ? `<div class="run-confirm" role="alert"><p>${pend} of ${st.total} steps have no completed time. Complete the run anyway? Those steps stay pending.</p>
           <div class="run-actions"><button class="btn btn-accent btn-small" data-act="complete">Complete anyway</button><button class="btn btn-small" data-act="cancel">Cancel</button></div></div>`
        : this.confirm === 'abandon'
          ? `<div class="run-confirm" role="alert"><p>Abandon this run? It is kept but never counted in the dashboard.</p>
           <div class="run-actions"><button class="btn btn-small" data-act="abandon">Abandon run</button><button class="btn btn-small" data-act="cancel">Cancel</button></div></div>`
          : `<div class="run-actions"><button class="btn btn-accent btn-small" data-act="complete" ${this.saving ? 'disabled' : ''}>${this.saving ? 'Saving…' : 'Complete run'}</button><button class="btn btn-ghost btn-small" data-act="abandon">Abandon run</button></div>`;
      html = `<h3>Assembly run <span class="run-state">in progress</span></h3>
        <label class="run-field"><span>Unit serial number</span><input id="run-serial" type="text" maxlength="40" autocomplete="off" spellcheck="false" placeholder="Not set"></label>
        <dl class="run-stats"><div><dt>Steps completed</dt><dd>${st.completed} / ${st.total}</dd></div>
          <div><dt>Current step</dt><dd>${st.step ? st.step : '—'}</dd></div></dl>
        ${this.error ? `<p class="run-warn" role="alert">${esc(this.error)}</p>` : ''}
        ${confirm}`;
    }
    els.pop.innerHTML = `${html}<p class="run-note">${keep}</p><a class="run-link" href="${this.dashboardHref()}">Open the Assembly &amp; Performance Dashboard →</a>`;
    const inp = els.pop.querySelector('#run-serial');
    if (inp && st) inp.value = st.serial || '';
  }
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
