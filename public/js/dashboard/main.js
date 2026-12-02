import { CONFIG } from '../config.js';
import { DataService } from '../runs/DataService.js';
import { completedOn, localDate, localTime, runLabel } from '../runs/analytics.js';
import { stackedBars, trend, makeTip, colourOf, fmtS, PHASE_COLOURS } from './charts.js';

/**
 * Assembly & Performance Dashboard (v2.7) — dashboard.html. Reads the recorded runs of the unit installation through
 * DataService (this device, or the assembly API when CONFIG.dashboard.apiBaseUrl is set). Nothing is shown that was
 * not recorded: no sample runs, no invented targets; missing values are marked as such.
 *
 * State: selectedUnitId (run id), selectedDate (YYYY-MM-DD, local), range (days of history up to selectedDate, 0 = all),
 * hidden steps of the stacked bars, the trend's selected steps.
 */
const $ = (id) => document.getElementById(id);
const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
const today = () => localDate(new Date().toISOString(), tz);
const params = new URLSearchParams(location.search);
const STATUS_TEXT = { on_target: 'On target', bottleneck: 'Bottleneck !', pending: 'Pending', in_progress: 'In progress', no_target: 'No target' };
const RUN_STATUS = { in_progress: 'In progress', completed: 'Completed', abandoned: 'Abandoned' };
const num = (v) => v.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const signed = (v) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${num(Math.abs(v))}`;

const S = {
  ds: null, steps: null, data: null, summary: null, error: null, loading: true,
  selectedUnitId: params.get('run') || null, selectedDate: /^\d{4}-\d{2}-\d{2}$/.test(params.get('date') || '') ? params.get('date') : today(),
  range: 30, hidden: new Set(), trendSel: null,           // trendSel: [{ step_number, slot }] (null = not chosen yet)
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
  new ResizeObserver(debounce(() => renderCharts(), 150)).observe($('chart-bars'));
}

function bindControls() {
  $('sel-unit').addEventListener('change', (e) => selectRun(e.target.value || null));
  $('sel-date').addEventListener('change', (e) => { if (e.target.value) { S.selectedDate = e.target.value; renderAll(); syncUrl(); } });
  $('sel-range').addEventListener('click', (e) => { const b = e.target.closest('[data-range]'); if (!b) return; S.range = +b.dataset.range; renderAll(); });
  $('btn-refresh').addEventListener('click', () => load());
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
  renderTable();
  renderCharts();
  renderFoot();
}

function showError(msg) {
  S.error = { message: msg }; S.loading = false; $('dash').setAttribute('aria-busy', 'false');
  renderBanner(); renderKpis(); renderTable(); renderCharts();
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
  if (!runs.length) {
    const o = document.createElement('option'); o.value = ''; o.textContent = S.loading ? 'Loading…' : 'No runs'; sel.appendChild(o); sel.disabled = true;
    $('unit-hint').textContent = '';
    return;
  }
  sel.disabled = false;
  for (const r of runs) {
    const o = document.createElement('option'); o.value = r.id;
    const t = r.completed_at || r.started_at;
    o.textContent = `${r.unit_serial_number || 'No serial'} · ${RUN_STATUS[r.status]} · ${localDate(t, tz)} ${localTime(t, tz)}`;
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
  // 1 last build time (the selected run)
  if (!s || S.error) kpi('kpi-build', unavailable);
  else if (s.total_duration_sec === null) kpi('kpi-build', { value: '—', sub: s.status === 'in_progress' ? `In progress · no step completed yet` : 'No completed step' });
  else {
    const v = s.total_variance_sec;
    const sub = s.status === 'in_progress' ? `In progress · ${s.steps_completed} of ${s.steps_total} steps completed`
      : s.steps_completed < s.steps_total ? `Partial run · ${s.steps_completed} of ${s.steps_total} steps timed`
        : v === null ? `Completed ${s.completed_time} · no target to compare` : `Completed ${s.completed_time} · ${v > 0 ? 'over' : 'on or under'} target`;
    kpi('kpi-build', { value: `${num(s.total_duration_sec)}s`, small: v === null ? null : `(${v >= 0 ? '+' : ''}${num(v)}s)`, sub, tone: v === null ? null : v > 0 ? 'over' : 'good' });
  }
  // 2 target cycle time = Σ step targets (the workflow steps of the data source); 'Not set' unless every step has one
  if (!S.data || S.error) kpi('kpi-target', { value: '—', sub: S.loading ? 'Loading…' : 'Data unavailable' });
  else {
    const st = S.data.steps, set = st.filter((x) => x.target_duration_sec !== null && x.target_duration_sec !== undefined).length, n = st.length;
    const total = set === n && n ? Math.round(st.reduce((a, x) => a + x.target_duration_sec, 0) * 10) / 10 : null;
    kpi('kpi-target', total === null
      ? { value: 'Not set', sub: `${set} of ${n} steps have a target${S.ds.mode === 'local' && !S.targetsLoaded ? ' (targets file unavailable)' : ''}` }
      : { value: `${num(total)}s`, sub: `Sum of ${n} step targets` });
  }
  // 3 bottleneck step (the selected run)
  if (!s || S.error) kpi('kpi-bottleneck', unavailable);
  else {
    const b = s.bottleneck;
    if (b.state === 'step') kpi('kpi-bottleneck', { value: `Step ${b.step_number}: ${b.step_name}`, sub: `${signed(b.variance_sec)} s over its target`, tone: 'over', isText: true });
    else if (b.state === 'none') kpi('kpi-bottleneck', { value: 'None (All On Target)', sub: `${s.steps.filter((x) => x.status === 'on_target').length} completed steps judged against a target`, tone: 'good', isText: true });
    else kpi('kpi-bottleneck', { value: 'Insufficient Data', sub: s.targets_set ? 'No completed step with a target yet' : 'No step targets set', isText: true });
  }
  // 4 units built on the selected date (unique completed runs)
  const isToday = S.selectedDate === today();
  $('kpi-units').querySelector('[data-h]').textContent = isToday ? 'Units today' : `Units on ${S.selectedDate}`;
  if (!S.data || S.error) kpi('kpi-units', { value: '—', sub: S.loading ? 'Loading…' : 'Data unavailable' });
  else kpi('kpi-units', { value: `${completedOn(S.data.runs, S.selectedDate, tz)} Built`, sub: `Completed runs · ${S.selectedDate}` });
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
  if (s.idle_excluded_sec > 0) add('· Idle not counted ', fmtS(s.idle_excluded_sec));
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
    td(tr, r.target_duration_sec === null ? '—' : num(r.target_duration_sec), 'num' + (r.target_duration_sec === null ? ' muted-val' : ''));
    const act = r.actual_duration_sec !== null ? num(r.actual_duration_sec) : r.status === 'in_progress' && r.recorded_sec !== null ? `${num(r.recorded_sec)} …` : '—';
    td(tr, act, 'num' + (r.actual_duration_sec === null ? ' muted-val' : ''));
    td(tr, r.variance_sec === null ? '—' : signed(r.variance_sec), 'num ' + (r.variance_sec === null ? 'muted-val' : r.variance_sec > 0 ? 'var-over' : 'var-under'));
    td(tr, '').appendChild(badge(r.status, STATUS_TEXT[r.status]));
    body.appendChild(tr);
  }
  const ft = document.createElement('tr');
  td(ft, ''); td(ft, `TOTAL · ${s.steps_completed} of ${s.steps_total} steps completed`);
  td(ft, s.total_target_duration_sec === null ? `Not set (${s.targets_set}/${s.steps_total})` : num(s.total_target_duration_sec), 'num' + (s.total_target_duration_sec === null ? ' muted-val' : ''));
  td(ft, s.total_duration_sec === null ? '—' : num(s.total_duration_sec), 'num');
  const v = s.total_variance_sec;
  td(ft, v === null ? '—' : signed(v), 'num ' + (v === null ? 'muted-val' : v > 0 ? 'var-over' : 'var-under'));
  const last = td(ft, '');
  last.appendChild(s.status === 'completed' ? badge('completed', `Completed ${s.completed_time}`) : s.status === 'in_progress' ? badge('in_progress', 'In progress') : badge('abandoned', 'Abandoned'));
  foot.appendChild(ft);
}

/** Completed runs inside the history window ending on selectedDate, in completion order, ready for the charts. */
function chartRuns() {
  if (!S.data) return [];
  const end = S.selectedDate;
  const start = S.range ? localDate(new Date(Date.parse(`${end}T12:00:00Z`) - (S.range - 1) * 86400000).toISOString(), 'UTC') : null;
  return S.data.runs.filter((r) => r.assembly_date <= end && (!start || r.assembly_date >= start)).map((r, i) => ({
    id: r.id, label: runLabel(r, tz), short: r.unit_serial_number || `Run #${i + 1}`,
    when: `${r.assembly_date} ${r.completed_time}`, dateShort: r.assembly_date.slice(5), time: r.completed_time,
    byStep: new Map(r.steps.map((x) => [x.step_number, x.actual_duration_sec])),
  }));
}

function renderCharts() {
  const hostB = $('chart-bars'), hostT = $('chart-trend');
  if (S.error || !S.data) {
    const msg = S.loading ? 'Loading…' : 'Chart unavailable — no data.';
    for (const h of [hostB, hostT]) { const p = document.createElement('p'); p.className = 'dstate'; p.textContent = msg; h.replaceChildren(p); }
    $('legend-bars').replaceChildren(); $('legend-trend').replaceChildren(); $('twin-bars').replaceChildren(); $('twin-trend').replaceChildren();
    return;
  }
  const runs = chartRuns(), steps = S.data.steps;
  const empty = S.data.runs.length ? `No completed run in this period (${S.range ? `${S.range} day${S.range > 1 ? 's' : ''} to ${S.selectedDate}` : `up to ${S.selectedDate}`}).`
    : 'No completed runs yet — completed runs appear here.';
  stackedBars(hostB, { runs, steps, hidden: S.hidden, selectedId: S.selectedUnitId, onSelect: (id) => selectRun(id), tip, emptyText: empty });
  if (S.trendSel === null && runs.length) S.trendSel = defaultTrend(runs, steps);
  trend(hostT, { runs, steps, selection: S.trendSel || [], tip, emptyText: empty });
  renderLegendBars(steps);
  renderLegendTrend(steps);
  renderTwins(runs, steps);
}

/** Default trend: the (up to) four steps with the longest mean time over the shown runs. */
function defaultTrend(runs, steps) {
  const mean = steps.map((s) => { const v = runs.map((r) => r.byStep.get(s.step_number)).filter((x) => x !== null && x !== undefined); return [s.step_number, v.length ? v.reduce((a, b) => a + b, 0) / v.length : -1]; });
  return mean.filter(([, m]) => m >= 0).sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 4).map(([n], i) => ({ step_number: n, slot: i }));
}

function renderLegendBars(steps) {
  const L = $('legend-bars'); L.replaceChildren();
  const tools = document.createElement('div'); tools.className = 'lg-tools';
  const all = document.createElement('button'); all.type = 'button'; all.className = 'btn btn-small'; all.textContent = 'Show all steps';
  all.addEventListener('click', () => { S.hidden.clear(); renderCharts(); });
  const none = document.createElement('button'); none.type = 'button'; none.className = 'btn btn-small'; none.textContent = 'Hide all';
  none.addEventListener('click', () => { steps.forEach((s) => S.hidden.add(s.step_number)); renderCharts(); });
  const note = document.createElement('span'); note.className = 'dmeta'; note.textContent = 'Colour = phase · click a phase or a step number to show / hide it';
  tools.append(all, none, note); L.appendChild(tools);
  const phases = [...new Set(steps.map((s) => s.phase))];
  for (const ph of phases) {
    const ps = steps.filter((s) => s.phase === ph);
    const row = document.createElement('div'); row.className = 'lg-phase';
    const pb = document.createElement('button'); pb.type = 'button'; pb.className = 'lg-ph';
    const shown = ps.some((s) => !S.hidden.has(s.step_number));
    pb.setAttribute('aria-pressed', String(shown));
    const k = document.createElement('i'); k.className = 'lg-key'; k.style.background = PHASE_COLOURS[Math.min(PHASE_COLOURS.length - 1, (ph || 1) - 1)];
    const t = document.createElement('span'); t.textContent = `Phase ${ph} · ${ps[0].phase_title}`;
    pb.append(k, t); pb.title = shown ? 'Hide this phase' : 'Show this phase';
    pb.addEventListener('click', () => { ps.forEach((s) => (shown ? S.hidden.add(s.step_number) : S.hidden.delete(s.step_number))); renderCharts(); });
    row.appendChild(pb);
    for (const s of ps) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'lg-step';
      b.textContent = String(s.step_number).padStart(2, '0'); b.title = `Step ${s.step_number} · ${s.step_name}`;
      b.setAttribute('aria-pressed', String(!S.hidden.has(s.step_number)));
      b.setAttribute('aria-label', `Step ${s.step_number}, ${s.step_name}`);
      b.addEventListener('click', () => { S.hidden.has(s.step_number) ? S.hidden.delete(s.step_number) : S.hidden.add(s.step_number); renderCharts(); });
      row.appendChild(b);
    }
    L.appendChild(row);
  }
}

function renderLegendTrend(steps) {
  const L = $('legend-trend'); L.replaceChildren();
  const sel = S.trendSel || [];
  const tools = document.createElement('div'); tools.className = 'lg-tools';
  for (const x of sel) {
    const s = steps.find((q) => q.step_number === x.step_number); if (!s) continue;
    const chip = document.createElement('span'); chip.className = 'lg-sel';
    const k = document.createElement('i'); k.className = 'lg-key line'; k.style.background = colourOf(s);
    const t = document.createElement('span'); t.textContent = `S${s.step_number} · ${s.step_name}${s.target_duration_sec === null ? ' · no target' : ''}`; t.title = t.textContent;
    const rm = document.createElement('button'); rm.type = 'button'; rm.textContent = '×'; rm.setAttribute('aria-label', `Remove step ${s.step_number} from the trend`);
    rm.addEventListener('click', () => { S.trendSel = sel.filter((y) => y !== x); renderCharts(); });
    chip.append(k, t, rm); tools.appendChild(chip);
  }
  const pick = document.createElement('select'); pick.setAttribute('aria-label', 'Add a step to the trend');
  const o0 = document.createElement('option'); o0.value = ''; o0.textContent = sel.length >= 4 ? 'Up to 4 steps — remove one to add another' : 'Add a step…'; pick.appendChild(o0);
  pick.disabled = sel.length >= 4;
  let og = null, ph = null;
  for (const s of steps) {
    if (s.phase !== ph) { ph = s.phase; og = document.createElement('optgroup'); og.label = `Phase ${ph} · ${s.phase_title}`; pick.appendChild(og); }
    if (sel.some((x) => x.step_number === s.step_number)) continue;
    const o = document.createElement('option'); o.value = String(s.step_number); o.textContent = `${s.step_number} · ${s.step_name}`; og.appendChild(o);
  }
  pick.addEventListener('change', () => {
    const n = +pick.value; if (!n) return;
    const used = new Set(sel.map((x) => x.slot)); let slot = 0; while (used.has(slot)) slot++;
    S.trendSel = [...sel, { step_number: n, slot }]; renderCharts();
  });
  tools.appendChild(pick);
  L.appendChild(tools);
}

function table(headers, rows) {
  const t = document.createElement('table'), h = document.createElement('tr');
  for (const x of headers) { const th = document.createElement('th'); th.textContent = x; h.appendChild(th); }
  const th = document.createElement('thead'); th.appendChild(h); t.appendChild(th);
  const tb = document.createElement('tbody');
  for (const r of rows) { const tr = document.createElement('tr'); for (const v of r) td(tr, v); tb.appendChild(tr); }
  t.appendChild(tb); return t;
}

function renderTwins(runs, steps) {
  const v = (x) => (x === null || x === undefined ? '—' : num(x));
  $('twin-bars').replaceChildren(table(['Run', 'Completed', 'Total (s)', ...steps.map((s) => `S${s.step_number}`)],
    runs.map((r) => [r.label, r.when, num([...r.byStep.values()].reduce((a, x) => a + (x || 0), 0)), ...steps.map((s) => v(r.byStep.get(s.step_number)))])));
  const sel = (S.trendSel || []).map((x) => steps.find((s) => s.step_number === x.step_number)).filter(Boolean);
  $('twin-trend').replaceChildren(table(['Run', 'Completed', ...sel.flatMap((s) => [`S${s.step_number} (s)`, `S${s.step_number} target`])],
    runs.map((r) => [r.short, r.when, ...sel.flatMap((s) => [v(r.byStep.get(s.step_number)), v(s.target_duration_sec)])])));
}

function renderFoot() {
  const f = $('dfoot'); f.replaceChildren();
  if (!S.ds) return;
  const item = (label, value) => { const s = document.createElement('span'); const b = document.createElement('b'); b.textContent = value; s.append(label, b); f.appendChild(s); };
  item('Workflow: ', `Unit installation · ${S.ds.steps.length} steps`);
  if (S.ds.mode === 'local') {
    item('Targets: ', `${S.ds.targets.set} of ${S.ds.steps.length} steps set (assets/unit/step-targets.json)`);
    if (S.ds.targets.unknown.length) item('Ignored target keys (not a step title): ', S.ds.targets.unknown.join(', '));
    if (S.ds.targets.invalid.length) item('Ignored target values (not a positive number): ', S.ds.targets.invalid.join(', '));
  } else if (S.data) item('Targets: ', `${S.data.steps.filter((x) => x.target_duration_sec !== null).length} of ${S.data.steps.length} steps set (assembly API)`);
  item('Step time: ', `visible, active time on the step; idle over ${CONFIG.dashboard.idleMinutes} min not counted`);
  item('Version: ', CONFIG.version);
}

function debounce(fn, ms) { let t; return () => { clearTimeout(t); t = setTimeout(fn, ms); }; }

boot();
