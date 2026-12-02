/**
 * v2.7 dashboard calculations (public/js/runs/analytics.js) — data-validation scenarios on synthetic TEST records
 * (built here, never shipped). Run: node tests/analytics.test.mjs (part of npm test).
 */
import { readFileSync } from 'node:fs';
import { analytics, bottleneckOf, completedOn, localDate, readTargets, summarize, workflowSteps, STATUS } from '../public/js/runs/analytics.js';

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
check(s1.total_duration_sec === 30 * N && s1.total_target_duration_sec === null && s1.total_variance_sec === null && s1.steps.every((x) => x.status === STATUS.NO_TARGET)
  && s1.bottleneck.state === 'insufficient' && s1.steps_completed === N, '2 one completed run without targets: total = Σ steps, target / variance null, status "no target", bottleneck insufficient');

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
check(fast.steps.every((x) => x.variance_sec === -10 && x.status === STATUS.ON_TARGET) && fast.total_variance_sec === -10 * N && fast.bottleneck.state === 'none',
  '6 faster than target: variance −10 s per step, ON TARGET, total variance negative, bottleneck "None (All On Target)"');
check(slow.steps[7].variance_sec === 15 && slow.steps[7].status === STATUS.BOTTLENECK && slow.steps[6].status === STATUS.ON_TARGET && slow.bottleneck.step_number === 8
  && slow.total_variance_sec === 15, '7 slower than target: +15 s, BOTTLENECK, it is the bottleneck step; variance = 0 counts as on target');

// 8 several bottleneck steps, equal variance: the lower step number wins
const tie = summarize(run('t', { secs: full((i) => (i === 20 || i === 9 ? 70 : i === 30 ? 65 : 60)) }), steps, allTargets, { tz });
check(tie.bottleneck.step_number === 10 && tie.bottleneck.variance_sec === 10 && tie.steps.filter((x) => x.status === STATUS.BOTTLENECK).length === 3,
  '8 several bottlenecks: the highest positive variance; a tie goes to the lower step number (10 before 21)');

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
check(s12.steps[5].actual_duration_sec === null && s12.steps[5].recorded_sec === 30 && s12.steps[5].status === STATUS.PENDING && s12.steps_completed === N - 1
  && bottleneckOf(s12.steps).state === 'none', '12 incomplete measurement (visited, never completed): recorded time kept aside, not an actual result');

// date handling: the local day of a run completed late in the evening (UTC next day)
const late = run('late', { secs: full(1), start: Date.parse('2026-12-02T04:00:00Z') - N * 1000 });
check(localDate(late.completed_at, tz) === '2026-12-01' && completedOn([late], '2026-12-01', tz) === 1, 'units per day use the local date of the completion (23:00 Toronto = next day UTC)');

console.log(failures ? `\n${failures} of ${n} calculation check(s) failed` : `\n${n} calculation checks passed`);
process.exit(failures ? 1 : 0);
