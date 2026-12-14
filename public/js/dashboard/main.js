import { CONFIG } from '../config.js';
import { DataService } from '../runs/DataService.js';
import { clock, completedOn, localDate, localTime } from '../runs/analytics.js';
import { stepUnitBars, unitsVsTime, planTimeline, makeTip, UNIT_COLOURS, MAX_UNITS, DUR_COLOUR, COUNT_COLOUR, TARGET_COLOUR, PLAN_COLOURS } from './charts.js';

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
        const live = data.recent_runs.find((r) => r.status === 'in_progress');
        const last = data.runs.at(-1);
        S.selectedUnitId = (live || last || data.recent_runs[0] || {}).id || null;
      }
      S.summary = S.selectedUnitId ? await S.ds.summary(S.selectedUnitId) : null;
    } catch (err) {
      console.warn('[dashboard]', err.message, err.info || '');
      if (!quiet || !S.data) { S.error = err; S.data = null; S.summary = null; }
    } finally {
      S.loading = false; inflight = null;
      $('dash').setAttribute('aria-busy', 'false'); $('dash').classList.remove('is-refreshing');
    }
    renderAll();
  })();
  return inflight;
}

async function selectRun(id) {
  S.selectedUnitId = id;
  syncUrl();
  try { S.summary = id ? await S.ds.summary(id) : null; S.error = null; } catch (err) { S.error = err; S.summary = null; }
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
  if (!runs.length) {
    const o = document.createElement('option'); o.value = ''; o.textContent = S.loading ? 'Loading…' : 'No runs'; sel.appendChild(o); sel.disabled = true;
    $('unit-hint').textContent = '';
    return;
  }
  sel.disabled = false;
  for (const r of runs) {
    const o = document.createElement('option'); o.value = r.id;
    const t = r.completed_at || r.started_at;
    o.textContent = `${r.unit_serial_number || 'No serial'} · ${MODE_TEXT[r.mode] || 'Training'} · ${RUN_STATUS[r.status]} · ${localDate(t, tz)} ${localTime(t, tz)}`;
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
    if (s.production) stat('Production session', mins(s.production.elapsed_sec), `Start to Finish, target ${mins(s.production.target_sec)}${s.production.exceeded ? ' · target exceeded' : ''}`,
      s.production.exceeded ? 'over' : 'good');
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
      td(pr, `Phase ${step.phase} · ${step.phase_title}`).colSpan = 6; body.appendChild(pr);
    }
    const tr = document.createElement('tr');
    if (r.status === 'in_progress') tr.className = 'is-live';
    td(tr, String(r.step_number).padStart(2, '0'), 'sn');
    td(tr, r.step_name, 'name');
    td(tr, r.target_duration_sec === null ? '—' : mins(r.target_duration_sec), 'num' + (r.target_duration_sec === null ? ' muted-val' : ''));
    const act = r.actual_duration_sec !== null ? mins(r.actual_duration_sec) : r.status === 'in_progress' && r.recorded_sec !== null ? `${mins(r.recorded_sec)} …` : '—';
    td(tr, act, 'num' + (r.actual_duration_sec === null ? ' muted-val' : ''));
    td(tr, r.variance_sec === null ? '—' : signedMin(r.variance_sec), 'num ' + (r.variance_sec === null ? 'muted-val' : r.variance_sec > 0 ? 'var-over' : 'var-under'));
    td(tr, '').appendChild(badge(r.status, STATUS_TEXT[r.status]));
    body.appendChild(tr);
  }
  const ft = document.createElement('tr');
  td(ft, ''); td(ft, `TOTAL · ${s.steps_completed} of ${s.steps_total} steps completed`);
  const tt = td(ft, s.total_target_duration_sec === null ? `Not set (${s.targets_set}/${s.steps_total})` : mins(s.total_target_duration_sec), 'num' + (s.total_target_duration_sec === null ? ' muted-val' : ''));
  if (s.total_target_source === 'cycle') tt.title = 'Overall target cycle time (the whole assembly)';
  td(ft, s.total_duration_sec === null ? '—' : mins(s.total_duration_sec), 'num');
  const v = s.total_variance_sec;
  td(ft, v === null ? '—' : signedMin(v), 'num ' + (v === null ? 'muted-val' : v > 0 ? 'var-over' : 'var-under'));
  const last = td(ft, '');
  last.appendChild(s.status === 'completed' ? badge('completed', `Completed ${s.completed_time}`) : s.status === 'in_progress' ? badge('in_progress', 'In progress')
    : s.status === 'incomplete' ? badge('incomplete', 'Finished early · incomplete') : badge('abandoned', 'Abandoned'));
  foot.appendChild(ft);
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
