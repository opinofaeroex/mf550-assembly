import { CONFIG } from '../config.js';
import { DataService } from '../runs/DataService.js';
import { clock, completedOn, localDate, localTime } from '../runs/analytics.js';
import { stepUnitBars, unitsVsTime, planTimeline, makeTip, UNIT_COLOURS, MAX_UNITS, DUR_COLOUR, COUNT_COLOUR, TARGET_COLOUR, PLAN_COLOURS } from './charts.js';
import { verificationOf, validate, confirmVerification, resultOf, stepRequired } from '../runs/verification.js';
import { externalAllowed, externalComplete, correctExternal, resumeCheck, PAUSE_REASONS, EXTERNAL_METHOD } from '../runs/unitRecord.js';

/**
 * Assembly & Performance Dashboard (v2.7, v2.8) — dashboard.html. Reads the recorded runs of the unit installation
 * through DataService (this device, or the assembly API when CONFIG.dashboard.apiBaseUrl is set). Nothing is shown that
 * was not recorded: no sample runs, no invented targets; missing values are marked as such.
 * v2.8: durations in minutes (analytics.js stays in seconds); the overall target cycle time is the reference of every
 * total; the bottleneck is the longest completed step; charts STEP DURATION BY UNIT and UNITS DEVELOPED VS TIME PER UNIT.
 * v2.9: the 45-minute cycle plan — durations shown as minutes:seconds (45:00, 1:15: the step allocations are whole
 * 15-second multiples, so every figure adds up exactly); CYCLE PLAN VS ACTUAL panel (planned, elapsed, remaining,
 * schedule status, progress and a plan / actual timeline) for the selected unit.
 *
 * v4.3: POST-ASSEMBLY VERIFICATION of the selected unit (runs/verification.js): a "Verified" checkbox column beside the status
 * of every step, bulk actions, observations, the operator's confirmation and CONFIRM COMPLETE / INCOMPLETE ASSEMBLY — saved in the
 * unit's record through the existing persistence (this device's store, or the API's PUT). BACK TO ASSEMBLY validates first: a
 * production unit awaiting its verification blocks it (rows highlighted, the reason shown, every selection kept); once valid the
 * verification is saved and the assembly view opens on its initial production screen (clean state). No record is ever deleted.
 *
 * v4.5: RESUME UNIT beside DELETE UNIT (INCOMPLETE production units: Production opens the same record at its next pending step);
 * the STATUS column says how each step was completed — COMPLETED – TRACKED (timed in the app; dot = its step-timer state),
 * COMPLETED – EXTERNAL (confirmed outside the tracking application) or PENDING — and a PENDING step of a finished incomplete
 * unit opens the external-completion verification (checkbox, observations, CONFIRM EXTERNAL COMPLETION; a distinct event is
 * stored); an external completion can be corrected back to PENDING with a reason (history kept). UNIT HISTORY: production
 * sessions, pause events with their reasons, status changes.
 *
 * State: selectedUnitId (run id), selectedDate (YYYY-MM-DD, local), range (days of history up to selectedDate, 0 = all),
 * unitSel (units shown in the grouped bars: run id → colour slot), stepView ('all' or a phase number).
 */
const $ = (id) => document.getElementById(id);
const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
const today = () => localDate(new Date().toISOString(), tz);
const params = new URLSearchParams(location.search);
const STATUS_TEXT = { on_target: 'On target', over_target: 'Over target', bottleneck: 'Bottleneck !', pending: 'Pending', in_progress: 'In progress', no_target: 'No target' };
const RUN_STATUS = { in_progress: 'In progress', completed: 'Completed', abandoned: 'Abandoned', incomplete: 'Finished early (incomplete)' };
const MODE_TEXT = { production: 'Production', training: 'Training' };       // v4.0: Unit Installation Production / Training
const num = (v) => v.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const mins = (sec) => clock(sec);                                            // v2.9: seconds → "m:ss", display only
const signedMin = (sec) => clock(sec, { signed: true });
const PLAN_STATE = {
  on_schedule: ['on_target', 'On schedule'], behind: ['bottleneck', 'Behind schedule'], over_target: ['bottleneck', 'Over the cycle target'],
  completed_on_target: ['on_target', 'Completed within target'], completed_over_target: ['bottleneck', 'Completed over target'],
  not_started: ['pending', 'Not started'], no_plan: ['no_target', 'No plan'], incomplete: ['incomplete', 'Finished early (incomplete)'],
};
const DEFAULT_UNITS = 4;                                     // latest units shown first (up to MAX_UNITS by choice)

const S = {
  ds: null, steps: null, data: null, summary: null, error: null, loading: true,
  record: null, verify: null, saving: false,                 // v4.3: the selected unit's record and its verification (working copy)
  selectedUnitId: params.get('run') || null, selectedDate: /^\d{4}-\d{2}-\d{2}$/.test(params.get('date') || '') ? params.get('date') : today(),
  range: 30, unitSel: null, stepView: 'all',               // unitSel: Map(run id → colour slot); null = the latest units
};
const tip = makeTip($('tip'));

function text(node, v) { node.textContent = v; return node; }
function td(tr, v, cls = '') { const c = document.createElement('td'); if (cls) c.className = cls; c.textContent = v; tr.appendChild(c); return c; }
function badge(status, label) { const b = document.createElement('span'); b.className = `sbadge s-${status}`; b.textContent = label; return b; }

// ------------------------------------------------------------------------------------------------ boot
async function boot() {
  $('tz-label').textContent = `Times: ${tz}`;
  $('sel-date').value = S.selectedDate;
  const ret = parseInt(params.get('return'), 10);
  if (ret > 0) $('btn-back').href = `./#step=${ret}`;
  try {
    const [stepsJson, targetsJson] = await Promise.all([
      fetch(CONFIG.tutorials.unit.assemblyUrl).then((r) => { if (!r.ok) throw new Error(`workflow data: HTTP ${r.status}`); return r.json(); }).then((j) => j.steps),
      fetch(CONFIG.dashboard.targetsUrl, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    const api = window.__MF550_API_BASE__ !== undefined ? window.__MF550_API_BASE__ : CONFIG.dashboard.apiBaseUrl;
    S.ds = new DataService({ apiBaseUrl: api, stepsJson, targetsJson, tz });
    S.targetsLoaded = !!targetsJson;
    $('src-chip').textContent = S.ds.mode === 'api' ? `Data: assembly API` : 'Data: this device';
    $('src-chip').title = S.ds.mode === 'api' ? S.ds.base : 'Runs recorded in this browser on this device (IndexedDB)';
  } catch (err) {
    showError(`The workflow data could not be loaded (${err.message}).`);
    return;
  }
  bindControls();
  await load();
  setInterval(() => { if (!document.hidden) load({ quiet: true }); }, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load({ quiet: true }); });
  // v2.8: a run completed in the assembly view (another tab, same device) shows up at once; v2.9: the same channel tells
  // the assembly view (and other dashboards) that a unit was deleted here
  try { S.channel = new BroadcastChannel('mf550-runs'); S.channel.onmessage = () => load({ quiet: true }); } catch { S.channel = null; /* no BroadcastChannel: the 30 s refresh */ }
  new ResizeObserver(debounce(() => { renderCharts(); renderPlan(); }, 150)).observe($('chart-bars'));
}

function bindControls() {
  $('sel-unit').addEventListener('change', (e) => selectRun(e.target.value || null));
  $('sel-date').addEventListener('change', (e) => { if (e.target.value) { S.selectedDate = e.target.value; renderAll(); syncUrl(); } });
  $('sel-range').addEventListener('click', (e) => { const b = e.target.closest('[data-range]'); if (!b) return; S.range = +b.dataset.range; renderAll(); });
  $('btn-refresh').addEventListener('click', () => load());
  bindDelete();
  bindVerify();
  bindResume();
  bindExternal();
  for (const b of $('sel-range').querySelectorAll('[data-range]')) b.setAttribute('aria-checked', String(+b.dataset.range === S.range));
}

// ------------------------------------------------------------------------------------------------ data
let inflight = null;
async function load({ quiet = false } = {}) {
  if (inflight) return inflight;
  $('dash').classList.toggle('is-refreshing', quiet && !!S.data);
  inflight = (async () => {
    try {
      const data = await S.ds.analytics();
      S.data = data; S.error = null;
      const ids = new Set(data.recent_runs.map((r) => r.id));
      if (!S.selectedUnitId || !ids.has(S.selectedUnitId)) {
        const wait = data.recent_runs.find((r) => r.verification && r.verification.required && r.verification.state !== 'confirmed');   // v4.3
        const live = data.recent_runs.find((r) => r.status === 'in_progress');
        const last = data.runs.at(-1);
        S.selectedUnitId = (wait || live || last || data.recent_runs[0] || {}).id || null;
      }
      S.summary = S.selectedUnitId ? await S.ds.summary(S.selectedUnitId) : null;
      await loadRecord();
    } catch (err) {
      console.warn('[dashboard]', err.message, err.info || '');
      if (!quiet || !S.data) { S.error = err; S.data = null; S.summary = null; }
    } finally {
      S.loading = false; inflight = null;
      $('dash').setAttribute('aria-busy', 'false'); $('dash').classList.remove('is-refreshing');
    }
    S.refreshing = quiet; renderAll(); S.refreshing = false;
  })();
  return inflight;
}

async function selectRun(id) {
  S.selectedUnitId = id;
  syncUrl();
  try { S.summary = id ? await S.ds.summary(id) : null; S.error = null; } catch (err) { S.error = err; S.summary = null; }
  await loadRecord();
  renderAll();
}

function syncUrl() {
  const p = new URLSearchParams(location.search);
  if (S.selectedUnitId) p.set('run', S.selectedUnitId); else p.delete('run');
  if (S.selectedDate !== today()) p.set('date', S.selectedDate); else p.delete('date');
  history.replaceState(null, '', `${location.pathname}${p.toString() ? '?' + p : ''}`);
}

// ------------------------------------------------------------------------------------------------ render
function renderAll() {
  for (const b of $('sel-range').querySelectorAll('[data-range]')) b.setAttribute('aria-checked', String(+b.dataset.range === S.range));
  renderBanner();
  renderSelector();
  renderKpis();
  renderPlan();
  renderTable();
  renderVerify();
  renderHistory();
  renderCharts();
  renderFoot();
}

// ------------------------------------------------------------------------------------------------ delete one unit (v2.9)
// Only the SELECTED unit, only after an explicit confirmation in the dialog (Cancel has the focus; Escape cancels).
// Uses the existing persistence (DataService → RunStore on this device, or DELETE /api/assemblies/:id); a failure
// removes nothing and says so. A deleted run that is still being timed in the assembly view stops there (channel).
let deleting = false;
function bindDelete() {
  const dlg = $('del-dialog');
  $('btn-delete').addEventListener('click', openDelete);
  $('del-cancel').addEventListener('click', () => { if (!deleting) dlg.close('cancel'); });
  $('del-confirm').addEventListener('click', confirmDelete);
  dlg.addEventListener('cancel', (e) => { if (deleting) e.preventDefault(); });           // Escape: never while deleting
}

function selectedRun() { return (S.data ? S.data.recent_runs : []).find((r) => r.id === S.selectedUnitId) || null; }
const unitName = (r) => r.unit_serial_number || 'without serial number';

function openDelete() {
  const r = selectedRun();
  if (!r || deleting || S.error) return;
  const s = S.summary && S.summary.id === r.id ? S.summary : null;
  const t = r.completed_at || r.started_at;
  const unit = $('del-unit');
  unit.replaceChildren(document.createTextNode(r.unit_serial_number ? `Unit ${r.unit_serial_number}` : 'Unit without serial number'));
  const sm = document.createElement('small');
  sm.textContent = `${MODE_TEXT[r.mode] || 'Training'} · ${RUN_STATUS[r.status] || r.status} · ${localDate(t, tz)} ${localTime(t, tz)}${s ? ` · ${s.steps_completed} of ${s.steps_total} steps timed` : ''}${s && s.production ? ` · session ${clock(s.production.elapsed_sec)} of the ${clock(s.production.target_sec)} target${s.production.exceeded ? ' (target exceeded)' : ''}` : ''} · ${r.id}`;
  unit.appendChild(sm);
  $('del-text').textContent = `Its assembly record and step times are removed ${S.ds.mode === 'api' ? 'from the assembly API' : 'from this device'} and the figures and charts are recalculated without it. Only this unit is deleted. This cannot be undone.`
    + (r.status === 'in_progress' ? ' The run is still in progress: its timing in the assembly view stops.' : '');
  $('del-err').hidden = true;
  $('del-confirm').disabled = false; $('del-cancel').disabled = false;
  $('del-dialog').dataset.id = r.id;
  $('del-dialog').dataset.name = unitName(r);
  $('del-dialog').showModal();
  $('del-cancel').focus();
}

async function confirmDelete() {
  const dlg = $('del-dialog'), id = dlg.dataset.id, name = dlg.dataset.name;
  if (deleting || !id) return;                                                           // double click: one deletion
  deleting = true;
  $('del-confirm').disabled = true; $('del-cancel').disabled = true; $('del-err').hidden = true; $('btn-delete').disabled = true;
  try {
    const existed = await S.ds.delete(id);
    try { if (S.channel) S.channel.postMessage({ type: 'deleted', id }); } catch { /* channel closed */ }
    dlg.close('deleted');
    if (S.selectedUnitId === id) S.selectedUnitId = null;
    S.summary = null;
    syncUrl();
    deleting = false;
    if (inflight) await inflight;                     // a refresh that read the data before the deletion
    await load();
    flash(existed ? `Unit ${name} deleted.` : `Unit ${name} had already been deleted.`);
    $('btn-delete').focus();
  } catch (err) {
    deleting = false;
    $('del-err').textContent = `The unit could not be deleted: ${err.message || err}. Nothing was removed.`;
    $('del-err').hidden = false;
    $('del-confirm').disabled = false; $('del-cancel').disabled = false;
    renderSelector();
  }
}

let flashTimer = 0;
function flash(msg) {
  const n = $('dstatus'); n.textContent = msg; n.hidden = false;
  clearTimeout(flashTimer); flashTimer = setTimeout(() => { n.hidden = true; }, 4000);
}

function showError(msg) {
  S.error = { message: msg }; S.loading = false; $('dash').setAttribute('aria-busy', 'false');
  renderBanner(); renderKpis(); renderPlan(); renderTable(); renderCharts();
}

function renderBanner() {
  const b = $('banner');
  b.replaceChildren();
  if (S.error) {
    b.hidden = false;
    const m = document.createElement('span');
    m.innerHTML = '<b>Data unavailable.</b> ';
    m.appendChild(document.createTextNode(S.error.message || String(S.error)));
    b.appendChild(m);
    if (S.ds) { const r = document.createElement('button'); r.className = 'btn btn-small'; r.type = 'button'; r.textContent = 'Retry'; r.addEventListener('click', () => load()); b.appendChild(r); }
    return;
  }
  if (S.data && !S.data.recent_runs.length) {
    b.hidden = false;
    b.innerHTML = `<span><b>No assembly runs recorded ${S.ds.mode === 'api' ? 'in the assembly API' : 'on this device'} yet.</b>
      A run starts automatically at step 1 of the unit installation and is counted here once it is completed with
      <b>Complete run</b>. The figures and charts appear as soon as runs exist.</span>`;
    return;
  }
  b.hidden = true;
}

function renderSelector() {
  const sel = $('sel-unit');
  sel.replaceChildren();
  const runs = S.data ? S.data.recent_runs : [];
  $('btn-delete').disabled = !runs.length || !S.selectedUnitId || !!S.error || deleting;
  // v4.5: RESUME UNIT only for an INCOMPLETE production unit (hidden otherwise — never an inactive button that looks usable)
  const chosen = runs.find((r) => r.id === S.selectedUnitId);
  $('btn-resume').hidden = !(chosen && chosen.status === 'incomplete' && (chosen.mode || 'training') === 'production') || !!S.error;
  if (!runs.length) {
    const o = document.createElement('option'); o.value = ''; o.textContent = S.loading ? 'Loading…' : 'No runs'; sel.appendChild(o); sel.disabled = true;
    $('unit-hint').textContent = '';
    return;
  }
  sel.disabled = false;
  for (const r of runs) {
    const o = document.createElement('option'); o.value = r.id;
    const t = r.completed_at || r.started_at;
    const vf = r.verification ? (r.verification.state === 'confirmed' ? ` · verified ${r.verification.result === 'incomplete' ? 'INCOMPLETE' : 'complete'}` : r.verification.required ? ' · verification pending' : '') : '';
    o.textContent = `${r.unit_serial_number || 'No serial'} · ${MODE_TEXT[r.mode] || 'Training'} · ${RUN_STATUS[r.status]}${vf} · ${localDate(t, tz)} ${localTime(t, tz)}`;
    sel.appendChild(o);
  }
  sel.value = S.selectedUnitId || '';
  const cur = runs.find((r) => r.id === S.selectedUnitId);
  $('unit-hint').textContent = cur && !cur.unit_serial_number ? 'This run has no unit serial number (it can be added in the run panel of the assembly view while the run is in progress).' : '';
}

function kpi(id, { value, small = null, sub = '', tone = null, isText = false }) {
  const k = $(id), v = k.querySelector('[data-v]');
  v.replaceChildren(document.createTextNode(value));
  if (small) { const s = document.createElement('small'); s.textContent = small; v.appendChild(s); }
  v.classList.toggle('is-text', isText);
  k.querySelector('[data-s]').textContent = sub;
  if (tone) k.dataset.tone = tone; else delete k.dataset.tone;
}

function renderKpis() {
  const s = S.summary;
  const unavailable = { value: '—', sub: S.loading ? 'Loading…' : S.error ? 'Data unavailable' : 'No run selected' };
  // 1 last build time (the selected run), in minutes, against the overall target cycle time
  if (!s || S.error) kpi('kpi-build', unavailable);
  else if (s.total_duration_sec === null) kpi('kpi-build', { value: '—', sub: s.status === 'in_progress' ? `In progress · no step completed yet` : 'No completed step' });
  else {
    const v = s.total_variance_sec;
    const sub = s.status === 'in_progress' ? `In progress · ${s.steps_completed} of ${s.steps_total} steps completed`
      : s.steps_completed < s.steps_total ? `Partial run · ${s.steps_completed} of ${s.steps_total} steps timed`
        : v === null ? `Completed ${s.completed_time} · no target to compare` : `Completed ${s.completed_time} · ${v > 0 ? 'over' : 'on or under'} target`;
    kpi('kpi-build', { value: mins(s.total_duration_sec), small: v === null ? null : `(${signedMin(v)})`, sub, tone: v === null ? null : v > 0 ? 'over' : 'good' });
  }
  // 2 target cycle time: the overall target (targets file cycle_target_sec, v2.9: 45 min per unit); without it Σ step targets
  if (!S.data || S.error) kpi('kpi-target', { value: '—', sub: S.loading ? 'Loading…' : 'Data unavailable' });
  else {
    const st = S.data.steps, set = st.filter((x) => x.target_duration_sec !== null && x.target_duration_sec !== undefined).length, n = st.length;
    const sumSteps = set === n && n ? st.reduce((a, x) => a + x.target_duration_sec, 0) : null;
    const cycle = S.data.cycle_target_sec ?? null;
    if (cycle !== null) {
      const plain = cycle % 3600 === 0 ? ` (${cycle / 3600} h)` : cycle % 60 === 0 ? ` (${cycle / 60} min)` : '';
      const extra = sumSteps === null ? '' : Math.abs(sumSteps - cycle) < 0.5 ? ` · ${n} planned step times add up to ${mins(sumSteps)}`
        : ` · planned step times add up to ${mins(sumSteps)}`;
      kpi('kpi-target', { value: mins(cycle), sub: `Overall assembly target per unit${plain}${extra}` });
    } else if (sumSteps !== null) kpi('kpi-target', { value: mins(sumSteps), sub: `Sum of ${n} planned step times` });
    else kpi('kpi-target', { value: 'Not set', sub: `No overall target; ${set} of ${n} steps have a target${S.ds.mode === 'local' && !S.targetsLoaded ? ' (targets file unavailable)' : ''}` });
  }
  // 3 bottleneck step (the selected run): the completed step with the longest actual time
  if (!s || S.error) kpi('kpi-bottleneck', unavailable);
  else {
    const b = s.bottleneck;
    if (b.state === 'step') {
      const vs = b.target_duration_sec !== null && b.target_duration_sec !== undefined
        ? ` · planned ${mins(b.target_duration_sec)} (${signedMin(b.variance_sec)}, ${b.variance_pct > 0 ? '+' : ''}${num(b.variance_pct)}%)` : ' · no planned time';
      kpi('kpi-bottleneck', { value: `Step ${b.step_number}: ${b.step_name}`, sub: `${mins(b.actual_duration_sec)} actual, the longest step${vs}`,
        tone: b.variance_sec !== null && b.variance_sec !== undefined && b.variance_sec <= 0 ? null : 'over', isText: true });
    } else kpi('kpi-bottleneck', { value: 'Insufficient Data', sub: s.status === 'in_progress' ? 'No step completed yet in this run' : 'No completed step with a valid time', isText: true });
  }
  // 4 units built on the selected date (unique completed runs)
  const isToday = S.selectedDate === today();
  $('kpi-units').querySelector('[data-h]').textContent = isToday ? 'Units today' : `Units on ${S.selectedDate}`;
  if (!S.data || S.error) kpi('kpi-units', { value: '—', sub: S.loading ? 'Loading…' : 'Data unavailable' });
  else kpi('kpi-units', { value: `${completedOn(S.data.runs, S.selectedDate, tz)} Built`, sub: `Completed runs · ${S.selectedDate}` });
}

/**
 * v2.9 CYCLE PLAN VS ACTUAL (selected unit): planned cycle (45:00), actual elapsed, remaining, schedule status,
 * progress and the plan / actual timeline. Without a run the plan alone is shown; without planned step times, a note.
 */
function renderPlan() {
  const stats = $('plan-stats'), host = $('plan-line'), meta = $('plan-meta');
  stats.replaceChildren(); meta.textContent = '';
  if (S.error || !S.data) {
    const p = document.createElement('p'); p.className = 'dstate'; p.textContent = S.loading ? 'Loading…' : 'The cycle plan is unavailable.'; host.replaceChildren(p);
    return;
  }
  const steps = S.data.steps, s = S.summary;
  const planned = steps.every((x) => x.target_duration_sec !== null && x.target_duration_sec !== undefined);
  const plan = planned ? steps.map((x) => ({ step_number: x.step_number, step_name: x.step_name, planned_sec: x.target_duration_sec })) : [];
  const plannedTotal = planned ? plan.reduce((a, x) => a + x.planned_sec, 0) : null;
  const cycle = S.data.cycle_target_sec ?? plannedTotal;
  const P = s && s.plan ? s.plan : null;
  const stat = (label, value, sub = '', tone = null, badgeOf = null) => {
    const d = document.createElement('div'); d.className = 'pstat'; if (tone) d.dataset.tone = tone;
    const h = document.createElement('span'); h.className = 'pl'; h.textContent = label;
    const v = document.createElement('span'); v.className = 'pv';
    if (badgeOf) v.appendChild(badge(badgeOf[0], badgeOf[1])); else v.textContent = value;
    const u = document.createElement('span'); u.className = 'ps'; u.textContent = sub;
    d.append(h, v, u); stats.appendChild(d);
  };
  stat('Planned cycle', cycle !== null ? mins(cycle) : 'Not set',
    plannedTotal !== null ? `${steps.length} steps · planned times add up to ${mins(plannedTotal)}` : 'Planned step times not set');
  if (!P) {
    stat('Actual elapsed', '—', S.loading ? 'Loading…' : 'No unit selected');
    stat('Remaining', '—', '');
    stat('Schedule', '—', '');
    stat('Progress', '—', '');
    meta.textContent = s ? '' : 'The plan of every unit. Select a recorded unit to compare it.';
  } else {
    const live = P.current;
    stat('Actual elapsed', mins(P.elapsed_sec), live ? `In progress · step ${live.step_number}: ${mins(live.recorded_sec)} of ${live.planned_sec !== null ? mins(live.planned_sec) : '—'} planned`
      : s.status === 'completed' ? `Completed ${s.completed_time}` : s.status === 'incomplete' ? `Finished early · ${s.steps_completed} of ${s.steps_total} steps` : 'Production time recorded');
    // v4.0: a Unit Installation Production session — its wall-clock session time (Start → Finish) against the 45:00 target
    if (s.production) {
      const Pr = s.production, cont = Pr.timing === 'continuous';
      stat('Production session', mins(Pr.elapsed_sec), `${cont ? 'Pauses included' : 'Start to Finish'}${Pr.paused_sec ? ` (paused ${mins(Pr.paused_sec)})` : ''}${Pr.sessions > 1 ? ` · ${Pr.sessions} sessions: earlier ${mins(Pr.previous_sec)} + resumed ${mins(Pr.session_sec)}` : ''} · target ${mins(Pr.target_sec)}${Pr.exceeded ? ' · target exceeded' : ''}`,
        Pr.exceeded ? 'over' : 'good');
    }
    if (P.remaining_sec === null) stat('Remaining', '—', 'No cycle target');
    else if (P.remaining_sec >= 0) stat('Remaining', mins(P.remaining_sec), s.status === 'completed' ? 'Left of the cycle target' : `Of the ${mins(P.cycle_sec)} cycle`, s.status === 'completed' ? 'good' : null);
    else stat('Remaining', `Over by ${mins(-P.remaining_sec)}`, `Past the ${mins(P.cycle_sec)} cycle target`, 'over');
    const sv = P.schedule_variance_sec;
    const schedSub = sv === null ? 'A completed step has no planned time'
      : P.steps_completed === 0 ? 'No step completed yet'
        : sv > 0 ? `${mins(sv)} behind the plan over ${P.steps_completed} completed step${P.steps_completed > 1 ? 's' : ''}`
          : sv < 0 ? `${mins(-sv)} ahead of the plan over ${P.steps_completed} completed step${P.steps_completed > 1 ? 's' : ''}`
            : `Exactly on the plan over ${P.steps_completed} completed step${P.steps_completed > 1 ? 's' : ''}`;
    stat('Schedule', '', schedSub, null, PLAN_STATE[P.state] || PLAN_STATE.no_plan);
    stat('Progress', `${P.steps_completed} / ${P.steps_total} steps`, P.progress_pct !== null ? `${num(P.progress_pct)}% of the planned work completed` : '');
    meta.replaceChildren(document.createTextNode('Unit '), Object.assign(document.createElement('b'), { textContent: s.unit_serial_number || 'no serial' }),
      document.createTextNode(` · ${RUN_STATUS[s.status] || s.status}`));
  }
  const actual = P && s ? s.steps.filter((r) => r.recorded_sec !== null && r.recorded_sec > 0).map((r) => ({
    step_number: r.step_number, step_name: r.step_name, sec: r.actual_duration_sec ?? r.recorded_sec, planned_sec: r.target_duration_sec,
    live: r.status === 'in_progress', done: r.actual_duration_sec !== null })) : [];
  planTimeline(host, { plan, actual, cycle, currentStep: P && P.current ? P.current.step_number : null, tip, label: s ? (s.unit_serial_number || 'this unit') : '' });
  renderPlanKey(!!actual.length);
}

function renderPlanKey(withActual) {
  const L = $('plan-key'); L.replaceChildren();
  const item = (colour, text, cls = '') => {
    const s = document.createElement('span'); s.className = 'lg-item';
    const k = document.createElement('i'); k.className = 'lg-key' + (cls ? ` ${cls}` : ''); k.style.background = colour;
    const t = document.createElement('span'); t.textContent = text; s.append(k, t); L.appendChild(s);
  };
  item(PLAN_COLOURS.planTodo, 'Planned step time');
  if (withActual) { item(PLAN_COLOURS.planDone, 'Planned, completed'); item(PLAN_COLOURS.within, 'Actual within plan'); item(PLAN_COLOURS.over, 'Actual over plan ▲'); item(PLAN_COLOURS.within, 'In progress', 'is-striped'); }
  const t = document.createElement('span'); t.className = 'lg-item';
  const NS = 'http://www.w3.org/2000/svg', k = document.createElementNS(NS, 'svg'); k.setAttribute('width', '18'); k.setAttribute('height', '12'); k.classList.add('lg-svg');
  const ln = document.createElementNS(NS, 'line'); for (const [a, v] of Object.entries({ x1: 9, x2: 9, y1: 0, y2: 12, stroke: TARGET_COLOUR, 'stroke-width': 2, 'stroke-dasharray': '4 3' })) ln.setAttribute(a, String(v));
  k.appendChild(ln); const tt = document.createElement('span'); tt.textContent = 'Cycle target'; t.append(k, tt); L.appendChild(t);
}

function renderTable() {
  // v4.3: a background refresh never rebuilds the rows under an observation being typed (focus and text are kept)
  const ae = document.activeElement;
  if (ae && ae.classList && ae.classList.contains('vobs') && S.verify && S.verify.dirty && S.summary && S.verify.id === S.summary.id && S.refreshing) return;
  const body = $('sum-body'), foot = $('sum-foot'), st = $('sum-state'), meta = $('sum-meta');
  body.replaceChildren(); foot.replaceChildren(); meta.replaceChildren();
  const s = S.summary;
  if (!s || S.error) {
    $('sum-table').hidden = true; st.hidden = false;
    st.textContent = S.loading ? 'Loading…' : S.error ? 'The run summary is unavailable.' : 'No run to show yet — the summary appears once a run has been recorded.';
    return;
  }
  $('sum-table').hidden = false; st.hidden = true;
  const add = (label, value) => { const b = document.createElement('b'); b.textContent = value; meta.append(label, b, '   '); };
  add('Unit ', s.unit_serial_number || 'no serial'); add('· Run ', s.id); add('· Started ', `${localDate(s.started_at, tz)} ${localTime(s.started_at, tz)}`);
  if (s.idle_excluded_sec > 0) add('· Idle not counted ', mins(s.idle_excluded_sec));
  if (s.interrupted_visits > 0) add('· Interrupted visits ', String(s.interrupted_visits));
  let phase = null;
  for (const r of s.steps) {
    const step = S.ds.steps[r.step_number - 1];
    if (step && step.phase !== phase) {
      phase = step.phase;
      const pr = document.createElement('tr'); pr.className = 'phase-row';
      td(pr, `Phase ${step.phase} · ${step.phase_title}`).colSpan = 7; body.appendChild(pr);
    }
    const tr = document.createElement('tr');
    if (r.status === 'in_progress') tr.className = 'is-live';
    tr.dataset.step = String(r.step_number);
    td(tr, String(r.step_number).padStart(2, '0'), 'sn');
    const nameCell = td(tr, r.step_name, 'name');
    td(tr, r.target_duration_sec === null ? '—' : mins(r.target_duration_sec), 'num' + (r.target_duration_sec === null ? ' muted-val' : ''));
    const act = r.actual_duration_sec !== null ? mins(r.actual_duration_sec) : r.status === 'in_progress' && r.recorded_sec !== null ? `${mins(r.recorded_sec)} …` : '—';
    const ac = td(tr, act, 'num' + (r.actual_duration_sec === null ? ' muted-val' : ''));
    actualNotes(ac, r);
    td(tr, r.variance_sec === null ? '—' : signedMin(r.variance_sec), 'num ' + (r.variance_sec === null ? 'muted-val' : r.variance_sec > 0 ? 'var-over' : 'var-under'));
    statusCell(tr, r);
    verifyCell(tr, nameCell, r);
    body.appendChild(tr);
  }
  const ft = document.createElement('tr');
  const ext = s.steps_completed_external || 0;
  td(ft, ''); td(ft, `TOTAL · ${s.steps_completed} of ${s.steps_total} steps completed${ext ? ` (${s.steps_completed_tracked} tracked · ${ext} external)` : ''}`);
  const tt = td(ft, s.total_target_duration_sec === null ? `Not set (${s.targets_set}/${s.steps_total})` : mins(s.total_target_duration_sec), 'num' + (s.total_target_duration_sec === null ? ' muted-val' : ''));
  if (s.total_target_source === 'cycle') tt.title = 'Overall target cycle time (the whole assembly)';
  td(ft, s.total_duration_sec === null ? '—' : mins(s.total_duration_sec), 'num');
  const v = s.total_variance_sec;
  td(ft, v === null ? '—' : signedMin(v), 'num ' + (v === null ? 'muted-val' : v > 0 ? 'var-over' : 'var-under'));
  const last = td(ft, '');
  const vd = s.verification && s.verification.state === 'confirmed' ? s.verification : null;     // v4.3: the verified result
  last.appendChild(s.status === 'completed' ? badge('completed', `Completed ${s.completed_time}${vd ? ' · verified' : ''}`) : s.status === 'in_progress' ? badge('in_progress', 'In progress')
    : s.status === 'incomplete' ? badge('incomplete', vd ? 'INCOMPLETE · verified' : 'Finished early · incomplete') : badge('abandoned', 'Abandoned'));
  const vc = td(ft, '', 'vcell');
  if (S.verify && S.verify.v && S.verify.id === s.id) { const v = S.verify.v; vc.textContent = `${v.steps.filter((x) => x.checked).length}/${v.steps.length}`; vc.title = 'Steps checked'; }
  foot.appendChild(ft);
  renderLegend(s);
  fitSummary();
}

// ------------------------------------------------------------------------------------------------ v4.5 status column
const TIMER_TEXT = { green: 'within the planned time', orange: 'near the planned time', red: 'over the planned time', neutral: 'no planned time' };
const pct = (x) => `${Math.round(x * 100)} %`;

/** STATUS: COMPLETED – TRACKED (its step-timer state as a coloured dot), COMPLETED – EXTERNAL, PENDING (a button where allowed). */
function statusCell(tr, r0) {
  const c = td(tr, '', 'scell'), s = S.summary;
  // a summary from an API built before v4.5 has no `completion`: derived from its fields (tracked = a measured actual time)
  const r = r0.completion !== undefined ? r0 : { ...r0, completion: r0.actual_duration_sec !== null ? 'tracked' : r0.status === 'completed_external' ? 'external' : null,
    timer_state: r0.actual_duration_sec !== null && r0.target_duration_sec !== null ? (r0.actual_duration_sec > r0.target_duration_sec ? 'red' : r0.actual_duration_sec >= (s.warn_share ?? 0.8) * r0.target_duration_sec ? 'orange' : 'green') : 'neutral' };
  const allow = externalAllowed(S.record && S.record.id === s.id ? S.record : null).ok;
  const action = (cls, label, title, n) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = `sbadge s-${cls}`; b.textContent = label; b.title = title;
    b.dataset.ext = String(n); b.setAttribute('aria-haspopup', 'dialog'); return b;
  };
  if (r.completion === 'tracked') {
    const st = r.timer_state || 'neutral', b = badge('tracked', 'Completed – tracked');
    b.classList.add(`t-${st}`); if (r.status === 'bottleneck') b.classList.add('is-bottleneck');
    b.title = `Completed in the tracking application: ${mins(r.actual_duration_sec)}${r.target_duration_sec !== null ? ` of ${mins(r.target_duration_sec)} planned` : ''} — ${TIMER_TEXT[st]}`
      + `${r.status === 'bottleneck' ? ' · the bottleneck (longest step)' : ''}${r.paused_sec ? ` · includes ${mins(r.paused_sec)} paused` : ''}`;
    c.appendChild(b);
  } else if (r.completion === 'external') {
    const e = r.external || {};
    const t = `Completed outside the tracking application · confirmed ${e.completed_at ? `${localDate(e.completed_at, tz)} ${localTime(e.completed_at, tz)}` : ''}${e.operator ? ` by ${e.operator}` : ''}`
      + `${e.observations ? ` · ${e.observations}` : ''} — click for details or a correction`;
    c.appendChild(S.record && S.record.id === s.id && s.status !== 'in_progress' ? action('completed_external', 'Completed – external', t, r.step_number) : Object.assign(badge('completed_external', 'Completed – external'), { title: t }));
  } else if (r.status === 'in_progress') {
    const st = r.target_duration_sec !== null ? (r.recorded_sec || 0) > r.target_duration_sec ? 'red' : (r.recorded_sec || 0) >= (s.warn_share ?? 0.8) * r.target_duration_sec ? 'orange' : 'green' : 'neutral';
    const b = badge('in_progress', STATUS_TEXT.in_progress); b.classList.add(`t-${st}`); b.title = `In progress — ${TIMER_TEXT[st]}`; c.appendChild(b);
  } else if (allow) {
    c.appendChild(action('pending', 'Pending', 'Pending — click to confirm that this step was completed outside the tracking application', r.step_number));
  } else {
    const b = badge('pending', 'Pending');
    b.title = s.status === 'in_progress' ? 'Pending — the unit is being assembled' : 'Pending';
    c.appendChild(b);
  }
}

/** ACTUAL: a ⏸ mark when the step's time includes pauses; the sessions that recorded it (resumed units) in the tooltip. */
function actualNotes(cell, r) {
  const notes = [];
  if (r.paused_sec > 0) notes.push(`includes ${mins(r.paused_sec)} paused`);
  if ((r.by_session || []).length > 1) {
    const idx = sessionIndex();
    notes.push(r.by_session.map((x) => `${idx.get(x.session_id) ? `session ${idx.get(x.session_id)}` : 'session'} ${mins(x.sec)}`).join(' + '));
  }
  if (!notes.length) return;
  cell.title = notes.join(' · ');
  if (r.paused_sec > 0) { const m = document.createElement('span'); m.className = 'pmark'; m.textContent = '⏸'; m.setAttribute('aria-label', notes[0]); cell.appendChild(m); }
}

function sessionIndex() { return new Map(((S.summary && S.summary.sessions) || []).map((x, i) => [x.session_id, i + 1])); }

function renderLegend(s) {
  const L = $('sum-legend');
  if (!s) { L.hidden = true; return; }
  L.hidden = false;
  L.replaceChildren();
  const add = (html) => { const sp = document.createElement('span'); sp.innerHTML = html; L.appendChild(sp); };
  add(`<b>Completed – tracked</b>: timed in the app, its step time against the plan — <i style="color:#3ccf8e">●</i> within, <i style="color:#ffab4a">●</i> from ${pct(s.warn_share ?? 0.8)} of it, <i style="color:#ff6b6b">●</i> over (pauses included, ⏸). `);
  add('<b>Completed – external</b>: confirmed completed outside the tracking application. ');
  add(externalAllowed(S.record && S.record.id === s.id ? S.record : null).ok ? '<b>Pending</b>: click it to confirm an external completion.' : '<b>Pending</b>: not completed.');
}

// ------------------------------------------------------------------------------------------------ v4.5 unit history
function renderHistory() {
  const box = $('uhist'), s = S.summary;
  const sessions = (s && s.sessions) || [], pauses = (s && s.pause_events) || [], events = (s && s.step_events) || [];
  if (!s || S.error || (sessions.length < 2 && !pauses.length && !events.length && !s.pause_open)) { box.hidden = true; return; }
  box.hidden = false;
  const when = (iso) => (iso ? `${localDate(iso, tz)} ${localTime(iso, tz)}` : '—');
  const idx = sessionIndex();
  const block = (id, title, summary, headers, rows) => {
    const el = $(id); el.replaceChildren();
    if (!rows.length) return;
    const h = document.createElement('h4'); h.textContent = title; el.appendChild(h);
    if (summary) { const p = document.createElement('p'); p.className = 'usum'; p.textContent = summary; el.appendChild(p); }
    el.appendChild(table(headers, rows));
  };
  block('uhist-sessions', 'Production sessions', sessions.length > 1 ? `${sessions.length} sessions on the same unit record — earlier time is kept, each session's time is apart` : '',
    ['Session', 'Kind', 'Started', 'Ended', 'Time (m:ss)', 'Paused (m:ss)'],
    sessions.map((x, i) => [String(i + 1), x.kind === 'resume' ? 'Resumed (RESUME UNIT)' : 'Start', when(x.started_at), x.ended_at ? when(x.ended_at) : 'in progress',
      Number.isFinite(x.elapsed_sec) ? mins(x.elapsed_sec) : '—', Number.isFinite(x.paused_sec) ? mins(x.paused_sec) : '—']));
  const byReason = PAUSE_REASONS.map((r) => { const ev = pauses.filter((e) => e.reason === r.id); return ev.length ? `${r.label}: ${ev.length} × ${mins(ev.reduce((a, e) => a + (e.duration_sec || 0), 0))}` : null; }).filter(Boolean);
  const prow = pauses.map((e) => [e.step_number ? `${e.step_number} · ${e.step_name}` : '—', when(e.paused_at), when(e.resumed_at), mins(e.duration_sec), e.reason_label || '—',
    { resume: 'Resume', navigation: 'Navigation', finish: 'Finish', unknown: '—' }[e.ended_by] || e.ended_by || '—', idx.get(e.session_id) ? String(idx.get(e.session_id)) : '—']);
  if (s.pause_open) prow.push([s.pause_open.step_number ? `${s.pause_open.step_number} · ${s.pause_open.step_name}` : '—', when(s.pause_open.paused_at), 'paused now', '…', 'asked on resume', '—', idx.get(s.pause_open.session_id) ? String(idx.get(s.pause_open.session_id)) : '—']);
  block('uhist-pauses', 'Pause history', pauses.length ? `${pauses.length} pause${pauses.length > 1 ? 's' : ''}, ${mins(s.paused_sec || 0)} in all — ${byReason.join(' · ')}` : '',
    ['Step', 'Paused', 'Resumed', 'Duration', 'Reason', 'Ended by', 'Session'], prow);
  const label = (st) => ({ pending: 'PENDING', completed_external: 'COMPLETED – EXTERNAL', completed_tracked: 'COMPLETED – TRACKED' })[st] || st;
  block('uhist-events', 'Status changes', '', ['When', 'Step', 'Change', 'Method', 'Operator', 'Observations'],
    events.map((e) => [when(e.timestamp), `${e.step_number} · ${e.step_name}`, `${label(e.previous_status)} → ${label(e.new_status)}`, e.method, e.operator || '—', e.observations || '—']));
}

// ------------------------------------------------------------------------------------------------ v4.5 RESUME UNIT
function bindResume() { $('btn-resume').addEventListener('click', onResume); }

async function onResume() {
  const r = selectedRun(); if (!r) return;
  let rec = null;
  try { rec = await S.ds.record(r.id); } catch (err) { flash(`The unit cannot be resumed: its record could not be read (${err.message || err}).`); return; }
  const runs = S.data ? S.data.recent_runs : [];
  const live = runs.find((x) => x.status === 'in_progress' && (x.mode || 'training') === 'production');
  const awaiting = runs.filter((x) => (x.mode || 'training') === 'production' && x.verification && x.verification.required && x.verification.state !== 'confirmed').map((x) => x.id);
  const chk = resumeCheck(rec, S.ds.steps, { inProgressId: live ? live.id : null, awaitingIds: awaiting });
  if (!chk.ok) { $('unit-hint').textContent = `RESUME UNIT: ${chk.reason}`; flash(`The unit cannot be resumed: ${chk.reason}`); return; }
  location.href = `./?mode=production&resume=${encodeURIComponent(r.id)}`;
}

// ------------------------------------------------------------------------------------------------ v4.5 external completion
const EXT = { step: null, mode: null, busy: false };
function bindExternal() {
  $('sum-body').addEventListener('click', (e) => { const b = e.target.closest('button[data-ext]'); if (b) openExternal(+b.dataset.ext); });
  $('ext-ok').addEventListener('change', () => { $('ext-confirm').disabled = !$('ext-ok').checked || EXT.busy; $('ext-err').hidden = true; });
  $('ext-cancel').addEventListener('click', () => { if (!EXT.busy) $('ext-dialog').close('cancel'); });
  $('ext-dialog').addEventListener('cancel', (e) => { if (EXT.busy) e.preventDefault(); });
  $('ext-confirm').addEventListener('click', confirmExternal);
}

function openExternal(n) {
  const s = S.summary, rec = S.record; if (!s || !rec || rec.id !== s.id) return;
  const row = s.steps.find((x) => x.step_number === n); if (!row) return;
  const mode = row.completion === 'external' ? 'correct' : row.completion ? null : 'confirm';
  if (!mode) return;
  if (mode === 'confirm' && !externalAllowed(rec).ok) { flash(externalAllowed(rec).reason); return; }
  Object.assign(EXT, { step: n, mode, busy: false });
  $('ext-title').textContent = mode === 'confirm' ? 'Confirm external completion' : `External completion — step ${n}`;
  $('ext-unit').textContent = `${rec.unit_serial_number ? `Unit ${rec.unit_serial_number}` : 'Unit without serial number'} · ${RUN_STATUS[rec.status] || rec.status} · ${rec.id}`;
  $('ext-step').textContent = `Step ${n} · ${row.step_name}`;
  $('ext-status').textContent = mode === 'confirm' ? 'PENDING' : 'COMPLETED – EXTERNAL';
  const hist = $('ext-history'); hist.hidden = mode !== 'correct'; hist.replaceChildren();
  if (mode === 'confirm') {
    $('ext-text').textContent = `Use this only when the step was completed on the unit outside the tracking application. It becomes COMPLETED – EXTERNAL (no tracked time is added); the change is stored as its own event — method "${EXTERNAL_METHOD}", the time, your observations and the operator — and the tracked history is kept.`;
    $('ext-ok-label').textContent = 'I confirm that this step was completed outside the tracking application.';
    $('ext-notes-label').textContent = 'Observations';
    $('ext-notes').placeholder = 'Who did it, where, anything to note (optional)';
    $('ext-confirm').textContent = 'CONFIRM EXTERNAL COMPLETION'; $('ext-confirm').className = 'btn btn-accent';
  } else {
    const e = row.external || {};
    const line = (t) => { const p = document.createElement('div'); p.textContent = t; hist.appendChild(p); };
    line(`Confirmed ${e.completed_at ? `${localDate(e.completed_at, tz)} ${localTime(e.completed_at, tz)}` : ''}${e.operator ? ` by ${e.operator}` : ''} — ${EXTERNAL_METHOD}.`);
    if (e.observations) line(`Observations: ${e.observations}`);
    $('ext-text').textContent = 'A correction returns this step to PENDING. It needs a reason and your confirmation; the external completion stays in the unit history.';
    $('ext-ok-label').textContent = 'I confirm that this step must return to PENDING (correction).';
    $('ext-notes-label').textContent = 'Reason for the correction (required)';
    $('ext-notes').placeholder = 'Why the external completion is not valid';
    $('ext-confirm').textContent = 'RETURN TO PENDING'; $('ext-confirm').className = 'btn btn-danger';
  }
  $('ext-ok').checked = false; $('ext-notes').value = ''; $('ext-op').value = '';
  $('ext-confirm').disabled = true; $('ext-cancel').disabled = false; $('ext-err').hidden = true;
  $('ext-dialog').showModal();
  $('ext-ok').focus();
}

async function confirmExternal() {
  if (EXT.busy || !EXT.step) return;
  const id = S.selectedUnitId, n = EXT.step;
  EXT.busy = true; $('ext-confirm').disabled = true; $('ext-cancel').disabled = true; $('ext-err').hidden = true;
  try {
    const rec = await S.ds.record(id);
    if (!rec) throw new Error('the unit record no longer exists');
    const args = { stepNumber: n, confirmed: $('ext-ok').checked, operator: $('ext-op').value, nowMs: Date.now(), appVersion: CONFIG.version };
    const { run: updated, event } = EXT.mode === 'confirm' ? externalComplete(rec, S.ds.steps, { ...args, observations: $('ext-notes').value })
      : correctExternal(rec, S.ds.steps, { ...args, reason: $('ext-notes').value });
    await S.ds.save(updated);                                          // nothing is shown as done before the store confirms it
    try { if (S.channel) S.channel.postMessage({ type: 'updated', id }); } catch { /* closed */ }
    // the verification working copy follows the change (unsaved selections are kept)
    if (S.verify && S.verify.id === id && S.verify.v && S.verify.v.state !== 'confirmed' && S.verify.dirty) {
      const row = S.verify.v.steps.find((x) => x.step_number === n);
      if (row) { row.recorded = event.new_status === 'pending' ? 'pending' : 'completed_external'; row.checked = row.recorded !== 'pending'; }
    } else S.verify = null;
    EXT.busy = false;
    $('ext-dialog').close('done');
    await load({ quiet: true });
    flash(EXT.mode === 'confirm' ? `Step ${n} confirmed as completed outside the tracking application — saved.` : `Step ${n} returned to PENDING (correction saved).`);
  } catch (err) {
    EXT.busy = false;
    $('ext-err').textContent = `Not saved: ${err.message || err}. Nothing was changed.`; $('ext-err').hidden = false;
    $('ext-confirm').disabled = !$('ext-ok').checked; $('ext-cancel').disabled = false;
  }
}

/**
 * v4.4: every step of the summary at once, never an inner scroll box. One column of compact rows where the table fits the
 * window's height; where it is taller (a shorter screen) and the window is wide enough (SPLIT_MIN_W), its rows flow into two
 * side-by-side halves (CSS columns, one header each, totals under the right half) — the same rows, data-driven, one per step.
 * A narrow window keeps the single column (the page scrolls). Measured after each render and on resize.
 */
const SPLIT_MIN_W = 1100;
function fitSummary() {
  const t = $('sum-table');
  if (!t || t.hidden) return;
  const was = t.classList.contains('split');
  t.classList.remove('split');
  const top = document.querySelector('.topbar'), head = top ? top.getBoundingClientRect().height : 0;
  const avail = window.innerHeight - head - 16;
  const split = t.getBoundingClientRect().height > avail && window.innerWidth >= SPLIT_MIN_W;
  t.classList.toggle('split', split);
  S.summaryLayout = { split, avail: Math.round(avail), height: Math.round(t.getBoundingClientRect().height) };
  if (split !== was) t.dispatchEvent(new CustomEvent('layout', { detail: S.summaryLayout }));
}
let fitRaf = 0;
window.addEventListener('resize', () => { cancelAnimationFrame(fitRaf); fitRaf = requestAnimationFrame(fitSummary); });

// ------------------------------------------------------------------------------------------------ v4.3 verification
/** The selected unit's record and its verification (working copy: the operator's selections are kept across refreshes). */
async function loadRecord() {
  const id = S.selectedUnitId;
  if (!id || !S.summary || !['completed', 'incomplete'].includes(S.summary.status)) { if (!S.verify || S.verify.id !== id) S.verify = null; S.record = null; return; }
  let rec = null;
  try { rec = await S.ds.record(id); S.recordError = null; } catch (err) { rec = null; S.recordError = err.message || String(err); }
  S.record = rec;
  const base = rec ? verificationOf(rec, S.ds.steps, { appVersion: CONFIG.version }) : null;
  if (!base) { S.verify = S.recordError ? { id, v: null, error: S.recordError } : null; return; }
  if (S.verify && S.verify.id === id && S.verify.v && S.verify.dirty && base.state !== 'confirmed') return;   // keep the selections
  S.verify = { id, v: JSON.parse(JSON.stringify(base)), dirty: false, errors: null };
}

const vRow = (n) => (S.verify && S.verify.v ? S.verify.v.steps.find((x) => x.step_number === n) : null);
const vErr = (n) => (S.verify && S.verify.errors ? S.verify.errors.find((e) => e.step_number === n) : null);

/** The "Verified" cell of a step row (checkbox while pending, the result once confirmed) and its observation. */
function verifyCell(tr, nameCell, row) {
  const c = td(tr, '', 'vcell');
  const V = S.verify && S.verify.id === S.summary.id ? S.verify : null;
  const r = V ? vRow(row.step_number) : null;
  if (!r) { c.textContent = '—'; c.classList.add('muted-val'); return; }
  const v = V.v, req = stepRequired(v, r);
  if (v.state === 'confirmed') {
    const m = document.createElement('span'); m.className = 'vmark';
    if (r.recorded === 'pending' && v.flow === 'incomplete') { m.classList.add('pend'); m.textContent = 'NOT DONE'; m.title = 'Confirmed not completed'; }
    else if (r.checked) { m.classList.add('ok'); m.textContent = '✓'; m.title = 'Verified'; }
    else { m.classList.add('no'); m.textContent = '✗'; m.title = 'Not verified'; }
    c.appendChild(m);
    if (r.observation) { const o = document.createElement('span'); o.className = 'vobs-text'; o.textContent = `Observation: ${r.observation}`; nameCell.appendChild(o); }
    if (!r.checked) tr.classList.add('v-unchecked');
    return;
  }
  const cb = document.createElement('input'); cb.type = 'checkbox'; cb.className = 'vchk'; cb.dataset.step = String(r.step_number); cb.checked = !!r.checked;
  cb.setAttribute('aria-label', req ? `Step ${r.step_number}: confirm that it was not completed` : `Step ${r.step_number} verified`);
  cb.title = req ? 'Pending step: check to confirm it was NOT completed' : 'Checked = done and verified on the unit (uncheck with an observation)';
  c.appendChild(cb);
  if (!r.checked && !req) {
    tr.classList.add('v-unchecked');
    const o = document.createElement('input'); o.type = 'text'; o.className = 'vobs'; o.dataset.step = String(r.step_number); o.maxLength = 300;
    o.placeholder = 'Observation (required): what was found'; o.value = r.observation || ''; o.setAttribute('aria-label', `Step ${r.step_number} observation`);
    nameCell.appendChild(o);
  }
  if (vErr(r.step_number)) tr.classList.add('v-err');
}

function renderVerify() {
  const box = $('verify'), V = S.verify && S.summary && S.verify.id === S.summary.id ? S.verify : null;
  if (!V || S.error) { box.hidden = true; return; }
  box.hidden = false;
  const st = $('verify-state'); st.replaceChildren();
  if (!V.v) { $('verify-help').textContent = `The verification needs the unit's record, which could not be read (${V.error}).`; for (const id of ['verify-bulk', 'verify-err', 'verify-done']) $(id).hidden = true; box.classList.add('is-confirmed'); return; }
  const v = V.v, confirmed = v.state === 'confirmed', res = resultOf(v);
  box.classList.toggle('is-confirmed', confirmed);
  box.dataset.flow = v.flow; box.dataset.state = v.state;
  st.appendChild(confirmed ? badge(v.result === 'complete' ? 'v_complete' : 'v_incomplete', v.result === 'complete' ? 'Verified complete' : 'Verified INCOMPLETE')
    : badge('v_pending', v.required ? 'Verification required' : 'Verification (optional)'));
  $('verify-help').textContent = confirmed ? ''
    : v.flow === 'complete'
      ? 'The session saved this unit as completed. Every step is checked: uncheck a step that is not done correctly on the unit and write what was found — one unchecked step makes the unit INCOMPLETE. Then confirm.'
      : 'The session was finished early: this unit is INCOMPLETE. Check each pending step to confirm it was not completed (Select all pending), note the problems, then confirm. Pending steps are never marked as completed.'
        + (v.required ? '' : '');
  $('v-check-all').hidden = v.flow !== 'complete'; $('v-select-pending').hidden = v.flow !== 'incomplete';
  const pend = v.steps.filter((r) => stepRequired(v, r));
  $('verify-count').textContent = v.flow === 'complete' ? `${v.steps.filter((r) => r.checked).length} of ${v.steps.length} steps checked`
    : `${pend.filter((r) => r.checked).length} of ${pend.length} pending steps confirmed`;
  $('v-notes-label').textContent = v.flow === 'complete' ? 'Observations / problems found' : 'Problems found (why the assembly is incomplete)';
  $('v-notes').placeholder = v.flow === 'complete' ? 'What was found on the unit (optional when every step is verified)' : 'What stopped the assembly, what is missing or damaged';
  const notes = $('v-notes'); if (document.activeElement !== notes) notes.value = v.observations || '';
  $('v-op-ok').checked = !!(v.operator && v.operator.confirmed);
  const nm = $('v-op-name'); if (document.activeElement !== nm) nm.value = (v.operator && v.operator.name) || '';
  const btn = $('v-confirm'); btn.textContent = res === 'complete' ? 'CONFIRM COMPLETE ASSEMBLY' : 'CONFIRM INCOMPLETE ASSEMBLY'; btn.disabled = S.saving;
  btn.dataset.result = res;
  const err = $('verify-err'), errs = V.errors || [];
  err.hidden = !errs.length; err.replaceChildren();
  if (errs.length) {
    const b = document.createElement('b'); b.textContent = V.blockedBack ? 'BACK TO ASSEMBLY is blocked — the verification is not complete:' : 'The verification cannot be confirmed yet:';
    const ul = document.createElement('ul'), li = (t) => { const x = document.createElement('li'); x.textContent = t; ul.appendChild(x); };
    const pend = errs.filter((e) => e.field === 'pending').map((e) => e.step_number), obs = errs.filter((e) => e.field === 'observation');
    if (pend.length) li(`${pend.length} pending step${pend.length > 1 ? 's are' : ' is'} not confirmed as not completed (step${pend.length > 1 ? 's' : ''} ${spans(pend)}) — check ${pend.length > 1 ? 'them' : 'it'} or use "Select all pending".`);
    for (const e of obs.slice(0, 8)) li(e.message);
    if (obs.length > 8) li(`… and ${obs.length - 8} more unchecked steps without an observation (highlighted in the table).`);
    for (const e of errs.filter((x) => x.step_number === null)) li(e.message);
    err.append(b, ul);
  }
  document.querySelector('.verify-check').classList.toggle('v-err', errs.some((e) => e.field === 'operator'));
  box.classList.toggle('has-error', !!errs.length);
  const done = $('verify-done'); done.hidden = !confirmed;
  if (confirmed) {
    const who = v.operator && v.operator.name ? ` by ${v.operator.name}` : ' by the operator';
    done.textContent = `${v.result === 'complete' ? 'Verified COMPLETE' : 'Verified INCOMPLETE'} on ${localDate(v.confirmed_at, tz)} ${localTime(v.confirmed_at, tz)}${who}`
      + ` · ${v.steps.filter((r) => r.checked && !(r.recorded === 'pending' && v.flow === 'incomplete')).length} of ${v.steps.length} steps verified done`
      + (v.original_status === 'completed' && v.result === 'incomplete' ? ' · saved as completed by the session, now INCOMPLETE' : '')
      + (v.observations ? ` · Observations: ${v.observations}` : '');
  }
}

/** "7–12, 15, 20–37": step numbers as ranges. */
function spans(ns) {
  const out = []; let a = null, b = null;
  for (const n of [...ns].sort((x, y) => x - y)) { if (a !== null && n === b + 1) b = n; else { if (a !== null) out.push(a === b ? `${a}` : `${a}–${b}`); a = b = n; } }
  if (a !== null) out.push(a === b ? `${a}` : `${a}–${b}`);
  return out.join(', ');
}

function touch() { if (S.verify) { S.verify.dirty = true; if (S.verify.errors) S.verify.errors = validate(S.verify.v).errors.length ? S.verify.errors : null; } }

function bindVerify() {
  const body = $('sum-body');
  body.addEventListener('change', (e) => {
    const cb = e.target.closest('.vchk'); if (!cb || !S.verify || !S.verify.v) return;
    const r = vRow(+cb.dataset.step); if (!r) return;
    r.checked = cb.checked; if (r.checked) r.observation = r.observation || '';
    touch(); recheck(); renderTable(); renderVerify();
    if (!cb.checked) { const o = body.querySelector(`.vobs[data-step="${cb.dataset.step}"]`); if (o) o.focus(); }
  });
  body.addEventListener('input', (e) => {
    const o = e.target.closest('.vobs'); if (!o || !S.verify || !S.verify.v) return;
    const r = vRow(+o.dataset.step); if (r) { r.observation = o.value; touch(); }
  });
  body.addEventListener('focusout', (e) => { if (e.target.closest('.vobs') && S.verify && S.verify.errors) { recheck(); renderTable(); renderVerify(); } });
  $('v-check-all').addEventListener('click', () => { if (!S.verify || !S.verify.v) return; for (const r of S.verify.v.steps) r.checked = true; touch(); recheck(); renderTable(); renderVerify(); });
  $('v-select-pending').addEventListener('click', () => { const v = S.verify && S.verify.v; if (!v) return; for (const r of v.steps) if (stepRequired(v, r)) r.checked = true; touch(); recheck(); renderTable(); renderVerify(); });
  $('v-notes').addEventListener('input', (e) => { if (S.verify && S.verify.v) { S.verify.v.observations = e.target.value; touch(); } });
  $('v-op-name').addEventListener('input', (e) => { if (S.verify && S.verify.v) { S.verify.v.operator = { ...(S.verify.v.operator || {}), name: e.target.value }; touch(); } });
  $('v-op-ok').addEventListener('change', (e) => { if (S.verify && S.verify.v) { S.verify.v.operator = { ...(S.verify.v.operator || {}), confirmed: e.target.checked }; touch(); recheck(); renderVerify(); } });
  $('v-confirm').addEventListener('click', () => confirmVerify());
  $('btn-back').addEventListener('click', onBack);
}

/** Errors shown so far are re-evaluated as the operator fixes them (the highlight follows; nothing new is flagged early). */
function recheck() { if (S.verify && S.verify.errors && S.verify.v) { const e = validate(S.verify.v).errors; S.verify.errors = e.length ? e : null; if (!e.length) S.verify.blockedBack = false; } }

/** CONFIRM (and BACK TO ASSEMBLY): validate, then save the verified record. Resolves true once saved (or nothing to save). */
async function confirmVerify({ fromBack = false } = {}) {
  const V = S.verify;
  if (!V || !V.v || V.v.state === 'confirmed') return true;
  if (S.saving) return false;
  const chk = validate(V.v);
  if (!chk.ok) {
    V.errors = chk.errors; V.blockedBack = fromBack;
    renderTable(); renderVerify();
    const first = chk.errors.find((e) => e.step_number !== null);
    const row = first ? document.querySelector(`#sum-body tr[data-step="${first.step_number}"]`) : null;
    (row || $('verify')).scrollIntoView({ block: 'center', behavior: 'smooth' });
    flash(fromBack ? 'BACK TO ASSEMBLY is blocked: complete the verification (highlighted).' : 'The verification is not complete (highlighted).');
    return false;
  }
  S.saving = true; renderVerify();
  try {
    const rec = (await S.ds.record(V.id)) || S.record;
    if (!rec) throw new Error('the unit record no longer exists');
    const updated = confirmVerification(rec, V.v, { now: new Date().toISOString() });
    await S.ds.save(updated);
    try { if (S.channel) S.channel.postMessage({ type: 'verified', id: V.id }); } catch { /* channel closed */ }
    S.verify = { id: V.id, v: updated.verification, dirty: false, errors: null };
    S.saving = false;
    await load({ quiet: true });
    flash(`Unit ${unitName(updated)} verified: ${updated.verification.result === 'complete' ? 'COMPLETE' : 'INCOMPLETE'} — saved.`);
    return true;
  } catch (err) {
    S.saving = false;
    V.errors = [{ step_number: null, field: 'save', message: `Not saved: ${err.message || err}. Nothing was changed — try again.` }];
    renderVerify();
    return false;
  }
}

/** v4.3: BACK TO ASSEMBLY — the validator. */
async function onBack(e) {
  const V = S.verify && S.verify.v && S.verify.v.state !== 'confirmed' ? S.verify : null;
  const needsThis = !!(V && (V.v.required || V.dirty));
  const other = (S.data ? S.data.recent_runs : []).find((r) => r.id !== S.selectedUnitId && r.verification && r.verification.required && r.verification.state !== 'confirmed');
  if (!needsThis && !other) return;                                     // nothing to verify: the link works as before
  e.preventDefault();
  if (needsThis) {
    const prod = V.v.required || V.v.session.mode === 'production';
    const ok = await confirmVerify({ fromBack: true });
    if (!ok) return;
    const more = (S.data ? S.data.recent_runs : []).find((r) => r.id !== V.id && r.verification && r.verification.required && r.verification.state !== 'confirmed');
    if (more) { await selectRun(more.id); flash(`Unit ${unitName(more)} also awaits its verification — verify it before going back.`); return; }
    location.href = prod ? './?mode=production' : $('btn-back').getAttribute('href');      // the initial production screen, clean
    return;
  }
  await selectRun(other.id);
  if (S.verify && S.verify.v) { S.verify.errors = validate(S.verify.v).errors; S.verify.blockedBack = true; renderTable(); renderVerify(); }
  flash(`BACK TO ASSEMBLY is blocked: unit ${unitName(other)} awaits its verification.`);
}

/** First day (YYYY-MM-DD) of the history window ending on selectedDate (null = all). */
function windowStart() {
  return S.range ? localDate(new Date(Date.parse(`${S.selectedDate}T12:00:00Z`) - (S.range - 1) * 86400000).toISOString(), 'UTC') : null;
}

/** Completed runs inside the history window ending on selectedDate, in completion order, ready for the charts. */
function chartRuns() {
  if (!S.data) return [];
  const end = S.selectedDate, start = windowStart();
  return S.data.runs.filter((r) => r.assembly_date <= end && (!start || r.assembly_date >= start)).map((r, i) => ({
    id: r.id, label: r.unit_serial_number || `Run ${r.assembly_date} ${r.completed_time}`, serial: r.unit_serial_number,
    when: `${r.assembly_date} ${r.completed_time}`, date: r.assembly_date, time: r.completed_time, total_sec: r.total_duration_sec,
    steps_completed: r.steps_completed, steps_total: r.steps_total, n: i + 1,
    byStep: new Map(r.steps.map((x) => [x.step_number, x.actual_duration_sec])),
  }));
}

/** Units shown in the grouped bars: keep each shown unit's colour slot; default = the latest units of the window. */
function shownUnits(runs) {
  const ids = new Set(runs.map((r) => r.id));
  if (S.unitSel) for (const id of [...S.unitSel.keys()]) if (!ids.has(id)) S.unitSel.delete(id);
  if (!S.unitSel || !S.unitSel.size) {
    S.unitSel = new Map(runs.slice(-DEFAULT_UNITS).map((r, k) => [r.id, k]));
  }
  return runs.filter((r) => S.unitSel.has(r.id)).map((r) => ({ ...r, slot: S.unitSel.get(r.id), colour: UNIT_COLOURS[S.unitSel.get(r.id)] }));
}

function toggleUnit(id) {
  if (S.unitSel.has(id)) { if (S.unitSel.size > 1) S.unitSel.delete(id); }
  else if (S.unitSel.size < MAX_UNITS) {
    const used = new Set(S.unitSel.values()); let slot = 0; while (used.has(slot)) slot++;
    S.unitSel.set(id, slot);
  }
  renderCharts();
}

/** One entry per calendar day of the window (days without production included), each with its completed units. */
function chartDays(runs) {
  const end = S.selectedDate;
  const start = windowStart() || (runs.length ? runs[0].date : end);
  const out = [];
  for (let t = Date.parse(`${start}T12:00:00Z`), e = Date.parse(`${end}T12:00:00Z`); t <= e; t += 86400000) {
    const date = new Date(t).toISOString().slice(0, 10);
    out.push({ date, units: runs.filter((r) => r.date === date && r.total_sec !== null && r.total_sec !== undefined) });
  }
  return out;
}

function stepsInView(steps) {
  return S.stepView === 'all' ? steps : steps.filter((s) => s.phase === S.stepView);
}

function renderCharts() {
  const hostB = $('chart-bars'), hostT = $('chart-trend');
  if (S.error || !S.data) {
    const msg = S.loading ? 'Loading…' : 'Chart unavailable — no data.';
    for (const h of [hostB, hostT]) { const p = document.createElement('p'); p.className = 'dstate'; p.textContent = msg; h.replaceChildren(p); }
    $('legend-bars').replaceChildren(); $('legend-trend').replaceChildren(); $('twin-bars').replaceChildren(); $('twin-trend').replaceChildren();
    $('trend-meta').textContent = '';
    return;
  }
  const runs = chartRuns(), steps = S.data.steps;
  const period = S.range ? `${S.range} day${S.range > 1 ? 's' : ''} to ${S.selectedDate}` : `up to ${S.selectedDate}`;
  const empty = S.data.runs.length ? `No completed unit in this period (${period}).` : 'No completed units yet — completed units appear here.';
  const units = runs.length ? shownUnits(runs) : [];
  const view = stepsInView(steps);
  stepUnitBars(hostB, { units, steps: view, selectedId: S.selectedUnitId, onSelect: (id) => selectRun(id), tip, emptyText: empty });
  const days = chartDays(runs);
  const cycle = S.data.cycle_target_sec ?? null;
  unitsVsTime(hostT, { days, target: cycle, selectedId: S.selectedUnitId, onSelect: (id) => selectRun(id), tip, emptyText: empty });
  const timed = runs.filter((r) => r.total_sec !== null && r.total_sec !== undefined);
  $('trend-meta').textContent = timed.length
    ? `${timed.length} unit${timed.length > 1 ? 's' : ''} completed · average ${mins(timed.reduce((a, r) => a + r.total_sec, 0) / timed.length)} per unit · ${period}`
    : `Completed units · minutes per unit and units per day · ${period}`;
  renderLegendBars(runs, steps);
  renderLegendTrend(cycle);
  renderTwins(units, view, days, cycle);
}

function renderLegendBars(runs, steps) {
  const L = $('legend-bars'); L.replaceChildren();
  if (!runs.length) return;
  const tools = document.createElement('div'); tools.className = 'lg-tools';
  const lab = document.createElement('label'); lab.className = 'lg-view';
  const sp = document.createElement('span'); sp.textContent = 'Steps';
  const pick = document.createElement('select'); pick.setAttribute('aria-label', 'Steps shown in the chart');
  const add = (value, text) => { const o = document.createElement('option'); o.value = value; o.textContent = text; pick.appendChild(o); };
  add('all', `All ${steps.length} steps`);
  for (const ph of [...new Set(steps.map((s) => s.phase))]) {
    const ps = steps.filter((s) => s.phase === ph);
    add(String(ph), `Phase ${ph} · ${ps[0].phase_title} (steps ${ps[0].step_number}${ps.length > 1 ? `–${ps.at(-1).step_number}` : ''})`);
  }
  pick.value = String(S.stepView);
  pick.addEventListener('change', () => { S.stepView = pick.value === 'all' ? 'all' : +pick.value; renderCharts(); });
  lab.append(sp, pick);
  const latest = document.createElement('button'); latest.type = 'button'; latest.className = 'btn btn-small'; latest.textContent = `Latest ${Math.min(DEFAULT_UNITS, runs.length)} units`;
  latest.addEventListener('click', () => { S.unitSel = null; renderCharts(); });
  const note = document.createElement('span'); note.className = 'dmeta';
  note.textContent = `Colour = unit · click a unit to show / hide it (up to ${MAX_UNITS}) · click a bar to select that unit`;
  tools.append(lab, latest, note); L.appendChild(tools);
  const row = document.createElement('div'); row.className = 'lg-units';
  for (const r of runs) {
    const on = S.unitSel.has(r.id);
    const b = document.createElement('button'); b.type = 'button'; b.className = 'lg-unit' + (r.id === S.selectedUnitId ? ' is-sel' : '');
    b.setAttribute('aria-pressed', String(on));
    b.disabled = !on && S.unitSel.size >= MAX_UNITS;
    const k = document.createElement('i'); k.className = 'lg-key';
    if (on) k.style.background = UNIT_COLOURS[S.unitSel.get(r.id)];
    const t = document.createElement('span'); t.textContent = r.label;
    b.title = `${r.label} · completed ${r.when}${b.disabled ? ` · at most ${MAX_UNITS} units at once` : on ? ' · click to hide' : ' · click to show'}`;
    b.append(k, t);
    b.addEventListener('click', () => toggleUnit(r.id));
    row.appendChild(b);
  }
  L.appendChild(row);
}

function renderLegendTrend(cycle) {
  const L = $('legend-trend'); L.replaceChildren();
  const row = document.createElement('div'); row.className = 'lg-tools';
  // keys drawn like their marks: a ringed dot, a bar, a dashed line
  const NS = 'http://www.w3.org/2000/svg';
  const item = (kind, colour, text) => {
    const s = document.createElement('span'); s.className = 'lg-item';
    const k = document.createElementNS(NS, 'svg'); k.setAttribute('width', '18'); k.setAttribute('height', '12'); k.setAttribute('aria-hidden', 'true'); k.classList.add('lg-svg');
    const m = document.createElementNS(NS, kind === 'dot' ? 'circle' : kind === 'bar' ? 'rect' : 'line');
    const set = (o) => { for (const [a, v] of Object.entries(o)) m.setAttribute(a, String(v)); };
    if (kind === 'dot') set({ cx: 9, cy: 6, r: 4.5, fill: colour });
    else if (kind === 'bar') set({ x: 4, y: 1, width: 10, height: 11, rx: 2, fill: colour });
    else set({ x1: 0, x2: 18, y1: 6, y2: 6, stroke: colour, 'stroke-width': 2, 'stroke-dasharray': '5 4' });
    k.appendChild(m);
    const t = document.createElement('span'); t.textContent = text; s.append(k, t); row.appendChild(s);
  };
  item('dot', DUR_COLOUR, 'Minutes per unit (one dot per completed unit)');
  item('bar', COUNT_COLOUR, 'Units completed per day');
  if (cycle) item('dash', TARGET_COLOUR, `Target cycle time ${mins(cycle)}`);
  L.appendChild(row);
}

function table(headers, rows) {
  const t = document.createElement('table'), h = document.createElement('tr');
  for (const x of headers) { const th = document.createElement('th'); th.textContent = x; h.appendChild(th); }
  const th = document.createElement('thead'); th.appendChild(h); t.appendChild(th);
  const tb = document.createElement('tbody');
  for (const r of rows) { const tr = document.createElement('tr'); for (const v of r) td(tr, v); tb.appendChild(tr); }
  t.appendChild(tb); return t;
}

function renderTwins(units, steps, days, cycle) {
  const v = (x) => (x === null || x === undefined ? '—' : mins(x));
  $('twin-bars').replaceChildren(table(['Step', 'Step name', 'Planned (m:ss)', ...units.map((u) => `${u.label} (m:ss)`)],
    steps.map((s) => [String(s.step_number), s.step_name, v(s.target_duration_sec), ...units.map((u) => v(u.byStep.get(s.step_number)))])));
  $('twin-trend').replaceChildren(table(['Date', 'Units completed', 'Unit', 'Completed', 'Time per unit (m:ss)', 'vs target (m:ss)'],
    days.flatMap((d) => (d.units.length ? d.units.map((u, k) => [d.date, k ? '' : String(d.units.length), u.label, u.time, v(u.total_sec),
      cycle ? signedMin(u.total_sec - cycle) : '—']) : []))));
}

let diagLogged = false;
function renderFoot() {
  const f = $('dfoot'); f.replaceChildren();
  if (!S.ds) return;
  const item = (label, value) => { const s = document.createElement('span'); const b = document.createElement('b'); b.textContent = value; s.append(label, b); f.appendChild(s); };
  item('Workflow: ', `Unit installation · ${S.ds.steps.length} steps`);
  item('Version: ', CONFIG.version);
  // v2.8: technical details (targets file, timing rule) are not shown to users; they stay available to developers
  if (!diagLogged) {
    diagLogged = true;
    const t = S.ds.targets;
    console.info(`[dashboard] targets: ${S.ds.mode === 'local' ? `${t.set} of ${S.ds.steps.length} steps set, cycle ${t.cycle ?? 'not set'} s (${CONFIG.dashboard.targetsUrl})` : 'assembly API'}; `
      + `step time = visible, active time on the step, idle over ${CONFIG.dashboard.idleMinutes} min not counted`);
    if (t.unknown.length) console.warn('[dashboard] ignored target keys (not a step title):', t.unknown.join(', '));
    if (t.invalid.length) console.warn('[dashboard] ignored target values (not a positive number):', t.invalid.join(', '));
  }
}

function debounce(fn, ms) { let t; return () => { clearTimeout(t); t = setTimeout(fn, ms); }; }

boot();
