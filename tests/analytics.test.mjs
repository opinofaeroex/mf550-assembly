/**
 * v2.7/v2.8 dashboard calculations (public/js/runs/analytics.js) — data-validation scenarios on synthetic TEST records
 * (built here, never shipped) — plus (v2.8) the minute formatting of the dashboard and the RunRecorder's completion
 * rules (idempotent, saved before closing, replay is not a visit). Run: node tests/analytics.test.mjs (part of npm test).
 */
import { readFileSync } from 'node:fs';
import { analytics, bottleneckOf, clock, completedOn, localDate, planOf, planWindows, readTargets, summarize, workflowSteps, STATUS } from '../public/js/runs/analytics.js';
import { fmtMin, fmtMinSigned } from '../public/js/dashboard/charts.js';
import { RunRecorder } from '../public/js/runs/RunRecorder.js';
import { newVerification, validate, confirmVerification, resultOf, awaitingVerification } from '../public/js/runs/verification.js';
import { stepTimerState, productionElapsed, sessionsOf, DEFAULT_WARN_SHARE } from '../public/js/runs/analytics.js';
import { PAUSE_REASONS, EXTERNAL_METHOD, CORRECTION_METHOD, openPause, closePause, pausedWithin, externalComplete, correctExternal, externalAllowed, resumeCheck, prepareResume, completionOf } from '../public/js/runs/unitRecord.js';

let failures = 0, n = 0;
const check = (ok, msg) => { n++; console.log(`${ok ? '  ✓' : '  ✗'} ${msg}`); if (!ok) failures++; };
console.log('\n[0] dashboard calculations (analytics.js, synthetic test records)');

const stepsJson = JSON.parse(readFileSync(new URL('../public/assets/unit/assembly.json', import.meta.url))).steps;
const steps = workflowSteps(stepsJson);
const N = steps.length;
const tz = 'America/Toronto';
const T0 = Date.parse('2026-12-01T14:00:00Z');
const iso = (ms) => new Date(ms).toISOString();
const noTargets = readTargets({ targets: {} }, steps);
const allTargets = readTargets({ targets: Object.fromEntries(steps.map((s) => [s.step_name, 60])) }, steps);

/** A run record as RunRecorder writes it: secs[i] = seconds of step i+1 (null = not visited), done[i] = completed. */
function run(id, { secs, done = secs.map((v) => v !== null), status = 'completed', start = T0, serial = null, open = null }) {
  let t = start;
  const st = [];
  secs.forEach((v, i) => {
    if (v === null) return;
    const s = steps[i];
    st.push({ step_number: s.step_number, step_name: s.step_name, active_ms: v * 1000, idle_ms: 0, visits: 1, first_started_at: iso(t),
      last_ended_at: iso(t + v * 1000), completed_at: done[i] ? iso(t + v * 1000) : null, interrupted: 0 });
    t += v * 1000;
  });
  return { id, schema: 1, workflow: 'unit', workflow_version: 'test', unit_serial_number: serial, status, started_at: iso(start),
    completed_at: status === 'completed' ? iso(t) : null, steps: st, open_visit: open };
}
const full = (v) => Array.from({ length: N }, (_, i) => (typeof v === 'function' ? v(i) : v));

// 0 the workflow comes from the tutorial data
check(N === stepsJson.length && steps[0].step_name === stepsJson[0].title && steps.at(-1).step_number === N, `workflow steps from assembly.json: ${N} steps, names and order kept`);

// 1 no runs
const a0 = analytics([], steps, noTargets, { tz });
check(a0.runs.length === 0 && a0.recent_runs.length === 0 && a0.steps.length === N && a0.steps.every((s) => s.target_duration_sec === null) && completedOn([], '2026-12-01', tz) === 0,
  '1 no runs: no runs, no units, every target null — nothing invented');

// 2 one completed run, no targets
const r1 = run('r1', { secs: full(30) });
const s1 = summarize(r1, steps, noTargets, { tz });
check(s1.total_duration_sec === 30 * N && s1.total_target_duration_sec === null && s1.total_variance_sec === null
  && s1.steps.filter((x) => x.status === STATUS.NO_TARGET).length === N - 1 && s1.steps[0].status === STATUS.BOTTLENECK
  && s1.bottleneck.state === 'step' && s1.bottleneck.step_number === 1 && s1.bottleneck.target_duration_sec === null && s1.steps_completed === N,
  '2 one completed run without targets: total = Σ steps, target / variance null, status "no target"; bottleneck = longest step (all equal → step 1)');

// 3 multiple completed runs: chronological order, units per local day
const r2 = run('r2', { secs: full(31), start: T0 + 86400000 });
const r3 = run('r3', { secs: full(29), start: T0 - 86400000 });
const a3 = analytics([r1, r2, r3], steps, noTargets, { tz });
check(a3.runs.map((r) => r.id).join() === 'r3,r1,r2' && completedOn([r1, r2, r3], localDate(r1.completed_at, tz), tz) === 1
  && a3.runs.every((r) => r.steps.length === N), '3 several completed runs: in completion order, one unit per day, per-step actuals for the charts');

// 4 an active run: the open visit is IN PROGRESS, never a completed time; not a unit built; first in the selector
const live = run('live', { secs: full((i) => (i < 3 ? 20 : null)), status: 'in_progress', start: T0 + 2 * 86400000,
  open: { step_number: 4, step_name: steps[3].step_name, started_at: iso(T0), active_ms: 12000, idle_ms: 0, heartbeat_at: iso(T0) } });
const s4 = summarize(live, steps, allTargets, { tz });
const a4 = analytics([r1, live], steps, noTargets, { tz });
check(s4.steps[3].status === STATUS.IN_PROGRESS && s4.steps[3].actual_duration_sec === null && s4.steps[3].recorded_sec === 12 && s4.current_step_number === 4
  && s4.steps[4].status === STATUS.PENDING && s4.total_duration_sec === 60 && s4.total_variance_sec === null && s4.completed_at === null
  && a4.recent_runs[0].id === 'live' && a4.runs.length === 1 && completedOn([live], localDate(live.started_at, tz), tz) === 0,
  '4 active run: open step in progress (recorded 12 s, no actual), later steps pending, total of completed steps only, no variance, not counted as built');

// 5 an incomplete (abandoned) run: never in history, never counted, not in the selector
const ab = run('ab', { secs: full((i) => (i < 5 ? 20 : null)), status: 'abandoned' });
const a5 = analytics([ab], steps, noTargets, { tz });
check(a5.runs.length === 0 && a5.recent_runs.length === 0 && completedOn([ab], '2026-12-01', tz) === 0, '5 abandoned run: excluded from history, selector and units built');

// 6 faster than target / 7 slower than target
const fast = summarize(run('f', { secs: full(50) }), steps, allTargets, { tz });
const slow = summarize(run('s', { secs: full((i) => (i === 7 ? 75 : 60)) }), steps, allTargets, { tz });
check(fast.steps.every((x) => x.variance_sec === -10) && fast.steps.slice(1).every((x) => x.status === STATUS.ON_TARGET) && fast.total_variance_sec === -10 * N
  && fast.bottleneck.state === 'step' && fast.bottleneck.step_number === 1 && fast.bottleneck.variance_sec === -10,
  '6 faster than target: variance −10 s per step, ON TARGET, total variance negative; the longest step is still the bottleneck (v2.8)');
check(slow.steps[7].variance_sec === 15 && slow.steps[7].status === STATUS.BOTTLENECK && slow.steps[6].status === STATUS.ON_TARGET && slow.bottleneck.step_number === 8
  && slow.bottleneck.actual_duration_sec === 75 && slow.bottleneck.variance_pct === 25 && slow.total_variance_sec === 15,
  '7 slower than target: +15 s (+25 %), the longest step is the bottleneck; variance = 0 counts as on target');

// 8 equal longest steps: the lower step number wins; other steps over target are OVER TARGET, not bottlenecks
const tie = summarize(run('t', { secs: full((i) => (i === 20 || i === 9 ? 70 : i === 30 ? 65 : 60)) }), steps, allTargets, { tz });
check(tie.bottleneck.step_number === 10 && tie.bottleneck.actual_duration_sec === 70 && tie.steps.filter((x) => x.status === STATUS.BOTTLENECK).length === 1
  && tie.steps[20].status === STATUS.OVER_TARGET && tie.steps[30].status === STATUS.OVER_TARGET,
  '8 equal longest steps: a tie goes to the lower step number (10 before 21); one bottleneck, the others over target');

// 8b the brief's example: the bottleneck is the LONGEST step (B), not the largest variance (A)
const abc = readTargets({ targets: { [steps[0].step_name]: 300, [steps[1].step_name]: 900, [steps[2].step_name]: 480 } }, steps);
const sAbc = summarize(run('abc', { secs: full((i) => (i === 0 ? 720 : i === 1 ? 1080 : i === 2 ? 600 : null)) }), steps, abc, { tz });
check(sAbc.bottleneck.step_number === 2 && sAbc.bottleneck.actual_duration_sec === 1080 && sAbc.bottleneck.variance_sec === 180 && sAbc.bottleneck.variance_pct === 20
  && sAbc.steps[0].variance_sec === 420 && sAbc.steps[0].status === STATUS.OVER_TARGET,
  '8b A 5→12 min, B 15→18 min, C 8→10 min: bottleneck B (18 min, +20 %), although A has the larger variance');

// 9 missing targets (some steps): variances only where a target exists; no target cycle time
const some = readTargets({ targets: { [steps[0].step_name]: 25, [steps[1].step_name]: null, 'Not a step': 9, [steps[2].step_name]: -3 } }, steps);
const s9 = summarize(run('m', { secs: full(30) }), steps, some, { tz });
check(some.set === 1 && some.unknown.join() === 'Not a step' && some.invalid.length === 1 && s9.steps[0].variance_sec === 5 && s9.steps[1].variance_sec === null
  && s9.steps[1].status === STATUS.NO_TARGET && s9.total_target_duration_sec === null && s9.total_variance_sec === null && s9.bottleneck.step_number === 1,
  '9 missing targets: only valid step-title keys count (unknown / non-positive reported), no target cycle time, no total variance');

// 10 missing actual durations (steps never completed in a completed run): pending, not zero
const gaps = run('g', { secs: full((i) => (i % 2 ? null : 40)), status: 'completed' });
const s10 = summarize(gaps, steps, allTargets, { tz });
const a10 = analytics([gaps], steps, allTargets, { tz });
check(s10.steps[1].actual_duration_sec === null && s10.steps[1].status === STATUS.PENDING && s10.total_duration_sec === 40 * Math.ceil(N / 2)
  && s10.total_variance_sec === null && a10.runs[0].steps[1].actual_duration_sec === null && a10.runs[0].steps_completed === Math.ceil(N / 2),
  '10 missing actual durations: pending (null), never a zero-duration step; partial totals, no variance against the full target');

// 11 missing timestamps / malformed records: skipped, never crash the analytics
const bad = [{ id: 'x' }, { id: 'y', workflow: 'unit', status: 'completed', steps: [] }, null, r1, { ...r1 }];
const a11 = analytics(bad, steps, noTargets, { tz });
check(a11.runs.length === 1 && a11.runs[0].id === 'r1', '11 missing timestamps / malformed records: ignored (no start time → not a run); duplicates counted once');

// 12 historical runs with incomplete measurements: visited but not completed steps are not results
const partial = run('p', { secs: full(30), done: full((i) => i !== 5) });
const s12 = summarize(partial, steps, allTargets, { tz });
const partial2 = run('p2', { secs: full((i) => (i === 5 ? 500 : 30)), done: full((i) => i !== 5) });
const s12b = summarize(partial2, steps, noTargets, { tz });
check(s12.steps[5].actual_duration_sec === null && s12.steps[5].recorded_sec === 30 && s12.steps[5].status === STATUS.PENDING && s12.steps_completed === N - 1
  && s12b.steps[5].recorded_sec === 500 && s12b.bottleneck.step_number === 1 && bottleneckOf([]).state === 'insufficient',
  '12 incomplete measurement (visited, never completed): recorded time kept aside, never an actual result nor the bottleneck (500 s pending step ignored)');

// date handling: the local day of a run completed late in the evening (UTC next day)
const late = run('late', { secs: full(1), start: Date.parse('2026-12-02T04:00:00Z') - N * 1000 });
check(localDate(late.completed_at, tz) === '2026-12-01' && completedOn([late], '2026-12-01', tz) === 1, 'units per day use the local date of the completion (23:00 Toronto = next day UTC)');

// 13 v2.8 overall target cycle time (3 h): authoritative for totals, never split over the steps
const cyc = readTargets({ cycle_target_sec: 10800, targets: {} }, steps);
const first = 10800 - 270 * (N - 1);                                               // v3.1: 39 steps — step 1 takes the rest of the 180 min
const runC = run('c', { secs: full((i) => (i === 0 ? first : 270)) });              // Σ = 180 min exactly
const runD = run('d', { secs: full((i) => (i === 0 ? first : i === 3 ? 870 : 270)) }); // + 10 min on step 4
const sC = summarize(runC, steps, cyc, { tz }), sD = summarize(runD, steps, cyc, { tz });
const both = readTargets({ cycle_target_sec: 10800, targets: Object.fromEntries(steps.map((x) => [x.step_name, 60])) }, steps);
const sBoth = summarize(runC, steps, both, { tz });
const bad1 = readTargets({ cycle_target_sec: -5, targets: {} }, steps), bad2 = readTargets({ cycle_target_sec: '3h', targets: {} }, steps);
check(cyc.cycle === 10800 && sC.total_target_duration_sec === 10800 && sC.total_target_source === 'cycle' && sC.total_variance_sec === 0
  && sD.total_variance_sec === 600 && sD.steps.every((x) => x.target_duration_sec === null) && analytics([runC], steps, cyc, { tz }).cycle_target_sec === 10800
  && sBoth.total_target_duration_sec === 10800 && sBoth.steps_target_total_sec === 60 * N && bad1.cycle === null && bad1.invalid.includes('cycle_target_sec') && bad2.cycle === null,
  `13 target cycle time 10 800 s: total target of every run (variance ${sD.total_variance_sec} s = +10 min), steps keep their own targets (none), Σ step targets never overrides it, invalid values reported`);

// 14 v2.9 the shipped targets file: the 45-minute cycle plan — a planned time for EVERY step; v4.0: adding up to 43:45, within 45:00
//    (the merged step 15 carries the planned times of the two v3.2 steps, the removed tapping step's 1:15 is not reallocated)
const shippedJson = JSON.parse(readFileSync(new URL('../public/assets/unit/step-targets.json', import.meta.url)));
const shipped = readTargets(shippedJson, steps);
const shippedVals = [...shipped.byName.values()];
const basisAll = steps.every((x) => typeof (shippedJson.basis || {})[x.step_name] === 'string' && shippedJson.basis[x.step_name].length > 10);
check(shipped.cycle === 2700 && shipped.set === N && shipped.stepsTotal === 2625 && shipped.stepsTotal <= shipped.cycle && !shipped.invalid.length && !shipped.unknown.length
  && shippedVals.every((v) => v >= 30 && v % 15 === 0) && basisAll,
  `14 shipped step-targets.json: cycle_target_sec 2 700 s (45:00), ${shipped.set}/${N} steps planned (${clock(Math.min(...shippedVals))}–${clock(Math.max(...shippedVals))}, whole 15 s), Σ = ${clock(shipped.stepsTotal)} ≤ 45:00 (v4.0: 1:15 slack, nothing reallocated), a documented basis for each step, nothing ignored`);

// 15 minutes for display only (seconds stay the canonical unit)
const mm = [fmtMin(180), fmtMin(90), fmtMin(45), fmtMin(3600), fmtMin(10800), fmtMinSigned(-60), fmtMinSigned(270), fmtMinSigned(0)].join(' | ');
check(mm === '3.0 min | 1.5 min | 0.8 min | 60.0 min | 180.0 min | −1.0 min | +4.5 min | ±0.0 min' && sC.total_duration_sec === 10800,
  `15 seconds → minutes (display): ${mm}; calculations stay in seconds`);

// 17 v2.9 m:ss display and the cycle plan (planWindows, planOf — the dashboard's CYCLE PLAN VS ACTUAL panel)
{
  const cl = [clock(2700), clock(75), clock(45), clock(5), clock(3600), clock(3725), clock(-42, { signed: true }), clock(31, { signed: true }), clock(0, { signed: true }), clock(null)].join(' | ');
  const win = planWindows(steps, shipped);
  const okWin = win && win.length === N && win[0].start_sec === 0 && win.at(-1).end_sec === shipped.stepsTotal && win.every((w, i) => !i || w.start_sec === win[i - 1].end_sec);
  const noWin = planWindows(steps, noTargets);
  // a unit in progress: steps 1–10 completed at 110 % of their plan, step 11 open (60 s so far)
  const secs = steps.map((x, i) => (i < 10 ? Math.round(shipped.byName.get(x.step_name) * 1.1) : null));
  const live = run('plan-live', { secs, status: 'in_progress', open: { step_name: steps[10].step_name, step_number: 11, started_at: iso(T0), active_ms: 60000, idle_ms: 0 } });
  const pL = summarize(live, steps, shipped, { tz }).plan;
  const done10 = secs.slice(0, 10).reduce((a, v) => a + v, 0), plan10 = win.slice(0, 10).at(-1).end_sec;
  // completed units: one inside the plan (90 %), one over it (+10 min on step 15)
  const fast = summarize(run('plan-fast', { secs: steps.map((x) => shipped.byName.get(x.step_name) * 0.9) }), steps, shipped, { tz }).plan;
  const slow = summarize(run('plan-slow', { secs: steps.map((x, i) => shipped.byName.get(x.step_name) + (i === 14 ? 600 : 0)) }), steps, shipped, { tz }).plan;
  const none = summarize(run('plan-none', { secs: full(60) }), steps, noTargets, { tz }).plan;
  const fresh = planOf(steps.map((x) => ({ step_number: x.step_number, target_duration_sec: shipped.byName.get(x.step_name), actual_duration_sec: null, recorded_sec: null, status: STATUS.PENDING })), { cycle: 2700, status: 'in_progress' });
  check(cl === '45:00 | 1:15 | 0:45 | 0:05 | 1:00:00 | 1:02:05 | −0:42 | +0:31 | ±0:00 | —' && okWin && noWin === null,
    `17a m:ss display (${cl}); plan windows: ${N} consecutive steps from 0:00 to ${clock(shipped.stepsTotal)} (none without a complete plan)`);
  check(pL.state === 'behind' && pL.cycle_sec === 2700 && !pL.planned_matches_cycle && pL.planned_total_sec === shipped.stepsTotal && Math.abs(pL.elapsed_sec - (done10 + 60)) < 0.11 && Math.abs(pL.remaining_sec - (2700 - done10 - 60)) < 0.11
    && Math.abs(pL.earned_plan_sec - plan10) < 0.11 && Math.abs(pL.schedule_variance_sec - (done10 - plan10)) < 0.11 && pL.current && pL.current.step_number === 11 && pL.current.recorded_sec === 60
    && pL.steps_completed === 10 && Math.abs(pL.progress_pct - Math.round((plan10 / shipped.stepsTotal) * 1000) / 10) < 0.051,
    `17b unit in progress (10 steps at 110 %, step 11 open 1:00): elapsed ${clock(pL.elapsed_sec)}, remaining ${clock(pL.remaining_sec)}, ${clock(pL.schedule_variance_sec)} behind, ${pL.progress_pct}% of the plan, state "${pL.state}"`);
  check(fast.state === 'completed_on_target' && Math.abs(fast.remaining_sec - (2700 - shipped.stepsTotal * 0.9)) < 0.11 && slow.state === 'completed_over_target'
    && Math.abs(slow.remaining_sec - (2700 - shipped.stepsTotal - 600)) < 0.11 && slow.schedule_variance_sec === 600
    && fresh.state === 'not_started' && fresh.elapsed_sec === 0 && fresh.remaining_sec === 2700 && none.state === 'no_plan' && none.remaining_sec === null,
    `17c completed within the plan (${clock(fast.remaining_sec)} left) / over it (${clock(slow.remaining_sec, { signed: true })}); a unit not started; no plan without planned times`);
}

// 16 v2.8 RunRecorder completion rules (memory store, fake clock)
{
  const rows = new Map(); let failPut = false, puts = 0;
  const store = { persistent: true, open: async () => {}, all: async () => [...rows.values()], get: async (id) => rows.get(id),
    put: async (r) => { puts++; if (failPut && r.status === 'completed') throw new Error('disk full'); rows.set(r.id, JSON.parse(JSON.stringify(r))); } };
  let T = T0;
  const rec = new RunRecorder({ store, steps, version: 'test', now: () => T, tickMs: 60000, tz });
  await rec.ready;
  const adv = (s) => { for (let k = 0; k < s; k++) { T += 1000; rec.input(); rec.stats(); } };
  rec.onPosition(0); adv(5); rec.onPosition(0); adv(5);                              // replay of step 1: same visit
  const visits1 = rec.run.open_visit === null ? null : 1;
  for (let i = 1; i < N; i++) { rec.onPosition(i); adv(3); }
  failPut = true;
  let failed = null;
  try { await rec.completeRun(); } catch (e) { failed = e.message; }
  const stillActive = rec.active && rec.run.status === 'in_progress' && !rows.get(rec.run.id).completed_at;
  failPut = false;
  const [c1, c2] = await Promise.all([rec.completeRun(), rec.completeRun()]);        // a double click / repeated gesture
  const c3 = await rec.completeRun();
  const stored = [...rows.values()].filter((r) => r.status === 'completed');
  const st1 = stored[0] && stored[0].steps.find((x) => x.step_number === 1);
  rec.onPosition(0);                                                                // next unit: a new run, a new id
  const second = rec.run && rec.run.id;
  clearInterval(rec.timer);
  check(visits1 === 1 && st1 && st1.visits === 1 && Math.abs(st1.active_ms - 10000) <= 1000 && /could not be saved/.test(failed || '') && stillActive
    && c1 && c1 === c2 && c3 === null && stored.length === 1 && stored[0].steps.filter((x) => x.completed_at).length === N && second && second !== c1.id && rec.lastCompleted === null,
    '16 recorder: a replay of the step is not a new visit; a failed save keeps the run in progress (no restart); two completions at once save ONE record; the next unit starts a new run id');
}

// 17 v4.3 post-assembly verification (verification.js): flows, validator, confirmation — the record's status follows the result
{
  const comp = run('vc', { secs: full(60), status: 'completed' }); comp.mode = 'production';
  const v = newVerification(comp, steps, { required: true });
  const ok0 = v.flow === 'complete' && v.steps.length === N && v.steps.every((r) => r.checked) && resultOf(v) === 'complete' && awaitingVerification({ ...comp, verification: v });
  const noOp = validate(v);                                                       // the operator has not confirmed
  v.steps[4].checked = false;
  const noObs = validate(v); v.operator.confirmed = true;
  const noObs2 = validate(v); v.steps[4].observation = 'bolt missing';
  const good = validate(v);
  const out = confirmVerification(comp, v, { now: '2026-12-15T10:00:00Z' });
  let threw = false; try { const w = newVerification(comp, steps); w.steps[0].checked = false; confirmVerification(comp, w); } catch { threw = true; }
  check(ok0 && !noOp.ok && noOp.errors.some((e) => e.field === 'operator') && !noObs.ok && noObs.errors.some((e) => e.step_number === 5 && e.field === 'observation') && !noObs2.ok && good.ok
    && good.result === 'incomplete' && out.status === 'incomplete' && comp.status === 'completed' && out.verification.original_status === 'completed' && out.verification.state === 'confirmed'
    && out.verification.steps[4].outcome === 'not_verified' && out.completed_at === comp.completed_at && threw && !awaitingVerification(out),
    '17 verification (completed unit): every step checked by default; an unchecked step needs an observation and the operator must confirm; one unchecked step makes the record INCOMPLETE (original status kept); nothing changes while invalid');
  const inc = run('vi', { secs: full((i) => (i < 6 ? 60 : null)), status: 'incomplete' }); inc.mode = 'production';
  const w = newVerification(inc, steps, { required: true });
  const pend = w.steps.filter((r) => r.recorded === 'pending');
  const bad = validate({ ...w, operator: { confirmed: true } });
  for (const r of pend) r.checked = true; w.operator.confirmed = true; w.observations = 'cable damaged';
  const o2 = confirmVerification(inc, w);
  check(w.flow === 'incomplete' && pend.length === N - 6 && bad.errors.filter((e) => e.field === 'pending').length === N - 6 && o2.status === 'incomplete' && o2.verification.result === 'incomplete'
    && o2.verification.steps.filter((r) => r.outcome === 'confirmed_pending').length === N - 6 && o2.steps.filter((x) => x.completed_at).length === 6,
    '17 verification (incomplete unit): every pending step must be confirmed as not completed (Select all pending); confirmed INCOMPLETE — no pending step is ever marked completed');
}

// 18 v4.5 step timer state (GREEN / ORANGE / RED / NEUTRAL) and the central warning share from the targets file
{
  const shipped = readTargets(JSON.parse(readFileSync(new URL('../public/assets/unit/step-targets.json', import.meta.url))), steps);
  const st = (a, p, w) => stepTimerState(a, p, w);
  const custom = readTargets({ step_warning_share: 0.9, targets: {} }, steps), bad = readTargets({ step_warning_share: 1.4, targets: {} }, steps);
  check(shipped.warnShare === 0.8 && DEFAULT_WARN_SHARE === 0.8 && st(0, 75) === 'green' && st(59.9, 75) === 'green' && st(60, 75) === 'orange' && st(75, 75) === 'orange' && st(75.1, 75) === 'red'
    && st(30, null) === 'neutral' && st(30, 0) === 'neutral' && st(null, 75) === 'green' && custom.warnShare === 0.9 && st(64, 75, custom.warnShare) === 'green' && st(68, 75, custom.warnShare) === 'orange'
    && bad.warnShare === 0.8 && bad.invalid.includes('step_warning_share'),
    '18 step timer: GREEN below 80 % of the planned time, ORANGE from 80 % to the planned time, RED beyond it, NEUTRAL without a planned time; the share is one value in step-targets.json (step_warning_share 0.8; invalid values reported, the default kept)');
}

// 19 v4.5 pause events: a reason is required (exactly three), duration from the timestamps, pause time inside a window
{
  const r = { id: 'p1', unit_serial_number: 'SN-1', pause_events: [] };
  const o = openPause(r, { nowMs: T0, sessionId: 'S1', step: steps[2] });
  let noReason = false; try { closePause(o, { nowMs: T0 + 5000, reason: null }); } catch { noReason = true; }
  let wrong = false; try { closePause(o, { nowMs: T0 + 5000, reason: 'coffee' }); } catch { wrong = true; }
  const ev = closePause(o, { nowMs: T0 + 95500, reason: 'hardware_missing', endedBy: 'navigation' });
  const within = pausedWithin({ pause_events: [ev], production_pause_open: { paused_at: iso(T0 + 200000) } }, T0 + 60000, T0 + 260000);
  check(PAUSE_REASONS.map((x) => x.label).join('|') === 'Problem with a part|Hardware missing|QC inspection' && noReason && wrong && ev.duration_sec === 95.5 && ev.reason_label === 'Hardware missing'
    && ev.unit_id === 'p1' && ev.session_id === 'S1' && ev.step_number === 3 && ev.step_name === steps[2].step_name && ev.paused_at === iso(T0) && ev.resumed_at === iso(T0 + 95500) && ev.ended_by === 'navigation'
    && Math.abs(within - (35.5 + 60)) < 1e-6,
    '19 pause events: exactly three reasons, a reason is required; each event keeps unit, session, step, pause / resume timestamps, reason and duration (95.5 s); pause time inside a window counts the open pause too');
}

// 20 v4.5 external completion: controlled, its own event, tracked data untouched; correction back to PENDING with a reason
{
  const inc = run('ext1', { secs: full((i) => (i < 23 ? 60 : null)), status: 'incomplete' }); inc.mode = 'production'; inc.unit_serial_number = 'SN-EXT';
  inc.verification = newVerification(inc, steps, { required: true });
  const before = JSON.stringify(inc.steps);
  let noConfirm = false; try { externalComplete(inc, steps, { stepNumber: 25, confirmed: false, nowMs: T0 }); } catch { noConfirm = true; }
  let notPending = false; try { externalComplete(inc, steps, { stepNumber: 3, confirmed: true, nowMs: T0 }); } catch { notPending = true; }
  const live = { ...inc, status: 'in_progress' }; let inProg = false; try { externalComplete(live, steps, { stepNumber: 25, confirmed: true, nowMs: T0 }); } catch { inProg = true; }
  const { run: a, event: e } = externalComplete(inc, steps, { stepNumber: 25, confirmed: true, observations: ' Done at the rework bench ', operator: 'OP-7', nowMs: T0 + 1000, appVersion: 'test' });
  const sA = summarize(a, steps, allTargets, { tz }), row = sA.steps[24];
  const vrow = a.verification.steps[24];
  const a25 = a.steps.find((x) => x.step_number === 25);
  check(noConfirm && notPending && inProg && JSON.stringify(inc.steps) === before && !a25.completed_at && a25.active_ms === 0 && a25.external.event_id === e.event_id
    && e.method === EXTERNAL_METHOD && e.method === 'COMPLETED OUTSIDE TRACKING APPLICATION' && e.previous_status === 'pending' && e.new_status === 'completed_external' && e.operator_confirmation === true
    && e.observations === 'Done at the rework bench' && e.operator === 'OP-7' && e.unit_id === 'ext1' && e.step_number === 25 && e.timestamp === iso(T0 + 1000)
    && row.status === STATUS.COMPLETED_EXTERNAL && row.completion === 'external' && row.actual_duration_sec === null && sA.steps_completed === 24 && sA.steps_completed_tracked === 23 && sA.steps_completed_external === 1
    && completionOf(a, steps[24].step_name) === 'external' && vrow.recorded === 'completed_external' && vrow.checked && a.step_events.length === 1 && a.status === 'incomplete',
    '20 external completion: needs the operator confirmation and a PENDING step of a finished incomplete unit; a distinct event (unit, step, previous / new status, method COMPLETED OUTSIDE TRACKING APPLICATION, confirmation, observations, operator, timestamp); tracked data untouched; COMPLETED – EXTERNAL in the summary (24 = 23 tracked + 1 external); the pending verification follows');
  let noReason = false; try { correctExternal(a, steps, { stepNumber: 25, confirmed: true, reason: '  ', nowMs: T0 + 2000 }); } catch { noReason = true; }
  const { run: b, event: c } = correctExternal(a, steps, { stepNumber: 25, confirmed: true, reason: 'Wrong unit', nowMs: T0 + 2000 });
  const b25 = b.steps.find((x) => x.step_number === 25);
  check(noReason && !b25.external && b25.external_history.length === 1 && b25.external_history[0].event_id === e.event_id && c.method === CORRECTION_METHOD && c.previous_status === 'completed_external'
    && c.new_status === 'pending' && b.step_events.length === 2 && b.verification.steps[24].recorded === 'pending' && !b.verification.steps[24].checked && summarize(b, steps, allTargets, { tz }).steps[24].status === STATUS.PENDING,
    '20 correction: only with a reason and the confirmation; the step returns to PENDING, the external completion stays in its history and a correction event is appended (2 events)');
  // the last pending steps completed outside the app after a confirmed INCOMPLETE verification: a new optional verification can confirm COMPLETE
  let c2 = JSON.parse(JSON.stringify(inc)); const vv = c2.verification; for (const r of vv.steps) if (r.recorded === 'pending') r.checked = true; vv.operator.confirmed = true;
  c2 = confirmVerification(c2, vv, { now: iso(T0 + 3000) });
  for (let k = 24; k <= N; k++) c2 = externalComplete(c2, steps, { stepNumber: k, confirmed: true, nowMs: T0 + 4000 + k }).run;
  const nv = c2.verification; for (const r of nv.steps) r.checked = true; nv.operator.confirmed = true;
  const done = confirmVerification(c2, nv, { now: iso(T0 + 9000) });
  check(c2.verification_history.length === 1 && c2.verification_history[0].result === 'incomplete' && nv.state === 'pending' && !nv.required && resultOf(nv) === 'complete'
    && done.status === 'completed' && done.completed_via === 'verification' && done.verification.result === 'complete' && analytics([done], steps, allTargets, { tz }).runs[0].total_duration_sec === null,
    '20 every remaining step completed outside the app: the confirmed INCOMPLETE verification is kept in the history and a new optional verification confirms the unit COMPLETE (no total time is claimed for it)');
}

// 21 v4.5 RESUME UNIT: same record, a new session, the next genuinely pending step, history kept, clear refusals
{
  const inc = run('res1', { secs: full((i) => (i < 10 ? 60 : i === 10 ? 20 : null)), done: full((i) => i < 10), status: 'incomplete' }); inc.mode = 'production';
  inc.production = { target_sec: 2700, started_at: iso(T0), finished_at: iso(T0 + 640000), elapsed_sec: 640, paused_sec: 30, completion: 'finished_early' };
  inc.finished_at = iso(T0 + 640000); inc.pause_events = [{ pause_id: 'p', step_number: 4, step_name: steps[3].step_name, duration_sec: 30, reason: 'qc_inspection', session_id: 'S1', paused_at: iso(T0), resumed_at: iso(T0 + 30000) }];
  inc.verification = newVerification(inc, steps, { required: true });
  const ext = externalComplete(inc, steps, { stepNumber: 11, confirmed: true, nowMs: T0 + 700000 }).run;
  const chk = resumeCheck(ext, steps);
  const { run: r, next } = prepareResume(ext, steps, { nowMs: T0 + 900000, sessionId: 'S2', appVersion: 'test' });
  const ses = sessionsOf(r), el = productionElapsed(r, T0 + 960000);
  const refuse = (x, o) => resumeCheck(x, steps, o).reason;
  check(chk.ok && chk.next === 11 && next === 11 && r.id === 'res1' && r.status === 'in_progress' && ses.length === 2 && ses[0].legacy && ses[0].ended_at === iso(T0 + 640000) && ses[1].session_id === 'S2' && ses[1].kind === 'resume'
    && Math.abs(el.previous - 640) < 1e-6 && Math.abs(el.current - 60) < 1e-6 && r.verification === null && r.verification_history.length === 1 && r.production === null && r.production_history[0].elapsed_sec === 640
    && r.pause_events.length === 1 && r.step_events.length === 1 && completionOf(r, steps[10].step_name) === 'external' && r.steps.filter((x) => x.completed_at).length === 10 && r.resumes[0].next_step === 12,
    '21 RESUME UNIT: the same record (id kept) in progress again with a second session (kind resume); it continues at step 12 — steps 1–10 completed in the app and step 11 completed outside it stay completed; earlier time (10:40), pauses, events, verification and finish summary kept in their histories');
  check(/INCOMPLETE/.test(refuse({ ...inc, status: 'completed' })) && /Production/.test(refuse({ ...inc, mode: 'training' })) && /Another production session/.test(refuse(inc, { inProgressId: 'other' }))
    && /awaits its verification/.test(refuse(inc, { awaitingIds: ['other', 'res1'] })) && resumeCheck(inc, steps, { awaitingIds: ['res1'] }).ok && /no longer exists/.test(refuse(null))
    && /already completed/.test(refuse({ ...inc, steps: steps.map((s) => ({ step_number: s.step_number, step_name: s.step_name, completed_at: iso(T0), active_ms: 1000 })) })),
    '21 RESUME UNIT refusals with a clear reason: a completed unit, a training run, another session in progress, another unit awaiting verification (its own pending verification does not block it), a deleted record, nothing left to do');
  // a step the last verification found NOT done (complete flow, unchecked) is reopened; its completion is kept in reopened[]
  const comp = run('res2', { secs: full(60), status: 'completed' }); comp.mode = 'production';
  const v = newVerification(comp, steps, { required: true }); v.steps[6].checked = false; v.steps[6].observation = 'loose'; v.operator.confirmed = true;
  const cv = confirmVerification(comp, v, { now: iso(T0 + 1) });
  const rr = prepareResume(cv, steps, { nowMs: T0 + 2, sessionId: 'S2' });
  const s7 = rr.run.steps[6];
  check(cv.status === 'incomplete' && rr.next === 6 && !s7.completed_at && s7.reopened.length === 1 && s7.active_ms === 60000,
    '21 RESUME UNIT of a unit verified INCOMPLETE (one step not done correctly): that step is reopened (its earlier completion and tracked time kept) and the session starts there');
}

// 22 v4.5 RunRecorder `continuous` (production): step time on the wall clock from entry — pauses, a hidden page and inactivity count;
// after a reload the visit of the same step continues from its original entry time; time is kept per production session
{
  const rows = new Map();
  const store = { persistent: true, open: async () => {}, all: async () => [...rows.values()], get: async (id) => rows.get(id), put: async (r) => { rows.set(r.id, JSON.parse(JSON.stringify(r))); } };
  let T = T0;
  const mk = () => new RunRecorder({ store, steps, version: 'test', now: () => T, tickMs: 60000, tz, mode: 'production', autoStart: false, continuous: true, idleMs: 60000 });
  const rec = mk(); await rec.ready;
  rec.sessionId = 'S1'; rec.start({ production_sessions: [{ session_id: 'S1', kind: 'start', started_at: iso(T) }] });
  rec.onPosition(0); T += 30000; rec.setVisible(false); T += 400000; rec.setVisible(true); T += 5000;     // hidden 400 s, no input for 405 s
  const s1 = rec.stats();
  rec.onPosition(1); T += 20000; rec.flush();
  const id = rec.run.id; clearInterval(rec.timer);
  T += 90000;                                                                                            // the page is closed for 90 s
  const rec2 = mk(); await rec2.ready; rec2.sessionId = 'S1';
  rec2.onPosition(-2); const carried = !!rec2.carried; rec2.onPosition(1);
  const v2 = rec2.visit; T += 10000; rec2.input();
  const ms2 = v2 ? v2.active_ms : null;
  rec2.onPosition(2); await rec2.flush();
  const r = rows.get(id), st1 = r.steps.find((x) => x.step_number === 1), st2 = r.steps.find((x) => x.step_number === 2);
  clearInterval(rec2.timer);
  check(Math.abs(s1.active_ms - 435000) < 1 && st1.completed_at && st1.active_ms === 435000 && st1.idle_ms === 0 && st1.by_session.S1 === 435000
    && carried && v2 && v2.t0 === T0 + 435000 && ms2 === 120000 && st2.active_ms === 120000 && st2.visits === 1 && st2.completed_at,
    '22 continuous step timing (production): 7:15 on step 1 with a hidden page and no input (all counted, per session S1); after a reload the open step 2 continues from its entry time (20 s + 90 s closed + 10 s = 2:00, one visit)');
}

console.log(failures ? `\n${failures} of ${n} calculation check(s) failed` : `\n${n} calculation checks passed`);
process.exit(failures ? 1 : 0);
