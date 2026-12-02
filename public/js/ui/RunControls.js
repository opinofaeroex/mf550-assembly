/**
 * RunControls (v2.7) — the assembly-run chip in the header of the unit installation and its small panel:
 * unit serial number, live active time, Complete run / Abandon run, link to the dashboard. Everything it shows
 * comes from the RunRecorder; it never edits times.
 */
const fmt = (ms) => {
  const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${m}:${String(ss).padStart(2, '0')}`;
};

export class RunControls {
  constructor({ recorder, els, dashboardHref, toast }) {
    Object.assign(this, { recorder, els, dashboardHref, toast });
    this.confirm = null;            // 'complete' | 'abandon' | null
    els.root.hidden = false;
    els.chip.addEventListener('click', () => this.toggle());
    document.addEventListener('pointerdown', (e) => { if (!els.pop.hidden && !els.root.contains(e.target)) this.toggle(false); });
    els.pop.addEventListener('keydown', (e) => { if (e.key === 'Escape') { this.toggle(false); els.chip.focus(); } });
    els.pop.addEventListener('click', (e) => this.#onClick(e));
    els.pop.addEventListener('change', (e) => { if (e.target.id === 'run-serial') recorder.setSerial(e.target.value); });
    els.pop.addEventListener('keydown', (e) => { if (e.target.id === 'run-serial' && e.key === 'Enter') { recorder.setSerial(e.target.value); e.target.blur(); } });
    recorder.addEventListener('change', () => this.render());
    recorder.addEventListener('start', () => toast('Assembly run started — the time of each step is recorded. Add the unit serial number in the run panel.'));
    recorder.addEventListener('resume', () => toast('Assembly run in progress resumed.'));
    recorder.addEventListener('complete', () => toast('Assembly run completed — see it in the dashboard.'));
    recorder.addEventListener('abandon', () => toast('Assembly run abandoned — it is not counted.'));
    this.timer = setInterval(() => this.#live(), 1000);
    this.render();
  }

  toggle(open = this.els.pop.hidden) {
    this.els.pop.hidden = !open;
    this.els.chip.setAttribute('aria-expanded', String(open));
    if (!open) this.confirm = null;
    this.render();
    if (open) { const f = this.els.pop.querySelector('input, button'); if (f) f.focus(); }
  }

  #onClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act, st = this.recorder.stats();
    if (act === 'complete') {
      if (st && st.completed < st.total && this.confirm !== 'complete') { this.confirm = 'complete'; this.render(); return; }
      this.confirm = null; this.recorder.completeRun().then(() => this.toggle(false));
    } else if (act === 'abandon') {
      if (this.confirm !== 'abandon') { this.confirm = 'abandon'; this.render(); return; }
      this.confirm = null; this.recorder.abandonRun().then(() => this.toggle(false));
    } else if (act === 'cancel') { this.confirm = null; this.render(); }
  }

  #live() {
    const st = this.recorder.stats();
    if (!st) return;
    this.els.chipText.textContent = `${fmt(st.active_ms)}${st.serial ? ' · ' + st.serial : ''}`;
    const t = this.els.pop.querySelector('[data-live="time"]');
    if (t) t.textContent = fmt(st.active_ms);
    const i = this.els.pop.querySelector('[data-live="idle"]');
    if (i) { i.textContent = fmt(st.idle_ms); i.parentElement.hidden = st.idle_ms < 1000; }
  }

  render() {
    const { els } = this;
    const st = this.recorder.stats();
    els.root.classList.toggle('is-active', !!st);
    els.chipText.textContent = st ? `${fmt(st.active_ms)}${st.serial ? ' · ' + st.serial : ''}` : 'Run: starts at step 1';
    els.chip.title = st ? 'Assembly run in progress — serial number, Complete run' : 'Assembly timing: a run starts when step 1 is shown';
    if (els.pop.hidden) return;
    const keep = st && st.persistent ? 'Times are kept on this device.' : 'This browser does not keep data: the times are lost when the page closes.';
    let html;
    if (!st) {
      html = `<h3>Assembly run</h3><p class="run-note">A run starts automatically when step 1 is shown. Time is recorded per step while
        the page is visible; it ends only with <b>Complete run</b>.</p>`;
    } else {
      const pend = st.total - st.completed;
      const confirm = this.confirm === 'complete'
        ? `<div class="run-confirm" role="alert"><p>${pend} of ${st.total} steps have no completed time. Complete the run anyway? Those steps stay pending.</p>
           <div class="run-actions"><button class="btn btn-accent btn-small" data-act="complete">Complete anyway</button><button class="btn btn-small" data-act="cancel">Cancel</button></div></div>`
        : this.confirm === 'abandon'
          ? `<div class="run-confirm" role="alert"><p>Abandon this run? It is kept but never counted in the dashboard.</p>
           <div class="run-actions"><button class="btn btn-small" data-act="abandon">Abandon run</button><button class="btn btn-small" data-act="cancel">Cancel</button></div></div>`
          : `<div class="run-actions"><button class="btn btn-accent btn-small" data-act="complete">Complete run</button><button class="btn btn-ghost btn-small" data-act="abandon">Abandon run</button></div>`;
      html = `<h3>Assembly run <span class="run-state">in progress</span></h3>
        <label class="run-field"><span>Unit serial number</span><input id="run-serial" type="text" maxlength="40" autocomplete="off" spellcheck="false" placeholder="Not set"></label>
        <dl class="run-stats"><div><dt>Active time</dt><dd data-live="time">${fmt(st.active_ms)}</dd></div>
          <div><dt>Steps completed</dt><dd>${st.completed} / ${st.total}</dd></div>
          <div><dt>Current step</dt><dd>${st.step ? st.step : '—'}</dd></div>
          <div ${st.idle_ms < 1000 ? 'hidden' : ''}><dt>Idle, not counted</dt><dd data-live="idle">${fmt(st.idle_ms)}</dd></div></dl>
        ${confirm}`;
    }
    els.pop.innerHTML = `${html}<p class="run-note">${keep}</p><a class="run-link" href="${this.dashboardHref()}">Open the Assembly &amp; Performance Dashboard →</a>`;
    const inp = els.pop.querySelector('#run-serial');
    if (inp) inp.value = st.serial || '';
  }
}
