/**
 * Assembly run analytics (v2.7, v2.8) — pure functions shared by the dashboard, the data service, the tests and (if one
 * is built) a backend: they have no DOM or browser dependency, so a Node server can import this module and return
 * exactly the values the dashboard computes locally.
 *
 * Units and formats: durations in SECONDS (one decimal) in every output — the canonical unit; the dashboard converts
 * to minutes for display only (v2.8). The recorder stores milliseconds.
 * Timestamps ISO 8601 (UTC). Dates YYYY-MM-DD in the viewer's time zone (`tz`, IANA name).
 *
 * Definitions (README § Assembly & Performance Dashboard):
 *   actual_duration_sec  time on the step while the page was visible and the operator active (idle over the
 *                        idle limit left out), summed over every visit of the step in the run — only for a
 *                        COMPLETED step (left forward with NEXT, or the final step when the run is completed)
 *   variance_sec         actual_duration_sec − target_duration_sec (completed steps with a target only)
 *   total_duration_sec   Σ actual_duration_sec of the completed steps
 *   total_target_…       v2.8: the overall target cycle time (targets file `cycle_target_sec`, 3 h = 10 800 s) —
 *                        authoritative; without it Σ target_duration_sec when every step has a target (else null)
 *   total_variance_sec   total − total target — only when every step is completed and a total target exists
 *   bottleneck           v2.8: the completed step with the LONGEST actual duration (not the largest variance);
 *                        ties → the lower step number; no completed step → insufficient data
 *   plan                 v2.9: the run against the cycle plan (45:00 per unit, step allocations in the targets file) —
 *                        planOf() below: elapsed, remaining, schedule variance, progress, state
 */

export const RUN_SCHEMA = 1;
export const WORKFLOW = 'unit';
export const STATUS = Object.freeze({
  ON_TARGET: 'on_target', OVER_TARGET: 'over_target', BOTTLENECK: 'bottleneck', NO_TARGET: 'no_target', PENDING: 'pending', IN_PROGRESS: 'in_progress',
});

const r1 = (x) => Math.round(x * 10) / 10;
const sum = (a) => a.reduce((s, x) => s + x, 0);

/**
 * v2.9: seconds → "m:ss" ("45:00", "1:15"); from one hour "h:mm:ss". signed: "+0:31" / "−1:05" / "±0:00".
 * Display only (whole seconds); every calculation stays in seconds.
 */
export function clock(sec, { signed = false } = {}) {
  if (sec === null || sec === undefined || !Number.isFinite(sec)) return '—';
  const t = Math.round(Math.abs(sec)), neg = sec < 0 && t > 0;
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = String(t % 60).padStart(2, '0');
  const body = h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
  return signed ? `${neg ? '−' : t ? '+' : '±'}${body}` : `${neg ? '−' : ''}${body}`;
}

/**
 * v2.9: the cycle plan of the workflow — each step's planned time and its window in the cycle (start / end, seconds
 * from the start of the unit), in workflow order. null when a step has no planned time (no complete plan).
 */
export function planWindows(steps, targets) {
  let t = 0;
  const out = [];
  for (const s of steps) {
    const p = targets.byName.get(s.step_name);
    if (p === undefined || p === null) return null;
    out.push({ step_number: s.step_number, step_name: s.step_name, planned_sec: p, start_sec: r1(t), end_sec: r1(t + p) });
    t += p;
  }
  return out;
}

/** Workflow step definitions from the tutorial data (assembly.json steps) — never a separate list. */
export function workflowSteps(stepsJson) {
  return stepsJson.map((s, i) => ({ step_number: i + 1, step_name: s.title, phase: s.phase ?? null, phase_title: s.phaseTitle ?? null }));
}

/**
 * Engineering targets (assets/unit/step-targets.json): { version, workflow, units: "s", cycle_target_sec, targets:
 * { "<step title>": seconds } }. Only positive finite numbers count; titles that are not steps of the workflow are
 * reported, never used. v2.8: cycle_target_sec = the overall target cycle time of the whole assembly (one value).
 */
export function readTargets(json, steps) {
  const byName = new Map(), unknown = [], invalid = [];
  let cycle = null;
  const cv = json ? json.cycle_target_sec : undefined;
  if (cv !== null && cv !== undefined && cv !== '') {
    if (typeof cv === 'number' && Number.isFinite(cv) && cv > 0) cycle = r1(cv); else invalid.push('cycle_target_sec');
  }
  const names = new Set(steps.map((s) => s.step_name));
  const t = (json && json.targets) || {};
  for (const [k, v] of Object.entries(t)) {
    if (!names.has(k)) { unknown.push(k); continue; }
    if (v === null || v === undefined || v === '') continue;                 // explicitly not set
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) { invalid.push(k); continue; }
    byName.set(k, r1(v));
  }
  const all = byName.size === steps.length && steps.length > 0;
  return { byName, set: byName.size, total: steps.length, unknown, invalid, source: (json && json.source) || null,
    cycle, stepsTotal: all ? r1(sum([...byName.values()])) : null };
}

/** Local calendar date (YYYY-MM-DD) and time (HH:MM) of an ISO timestamp in time zone tz. */
export function localDate(iso, tz) {
  if (!iso) return null;
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
export function localTime(iso, tz) {
  if (!iso) return null;
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
}

/** A run record is usable when it has the fields the calculations rely on. */
export function validRun(run) {
  return !!(run && typeof run.id === 'string' && run.id && run.workflow && Array.isArray(run.steps) && run.started_at
    && ['in_progress', 'completed', 'abandoned', 'incomplete'].includes(run.status));   // v4.0: 'incomplete' = a production session finished early
}

/**
 * Summary of one run against the workflow steps and the targets — the GET /api/assemblies/:id/summary contract.
 * The open visit of an in-progress run (heartbeat) counts as the step IN PROGRESS, never as a completed time.
 */
export function summarize(run, steps, targets, { tz = 'UTC' } = {}) {
  const rec = new Map((run.steps || []).map((s) => [s.step_name, s]));
  const live = run.status === 'in_progress' && run.open_visit ? run.open_visit : null;
  const rows = steps.map((st) => {
    const r = rec.get(st.step_name);
    const target = targets.byName.get(st.step_name) ?? null;
    const isLive = !!(live && live.step_name === st.step_name);
    const completed = !!(r && r.completed_at) && !isLive;
    const recordedMs = (r ? r.active_ms || 0 : 0) + (isLive ? live.active_ms || 0 : 0);
    const actual = completed ? r1(recordedMs / 1000) : null;
    const variance = actual !== null && target !== null ? r1(actual - target) : null;
    const status = isLive ? STATUS.IN_PROGRESS : !completed ? STATUS.PENDING
      : target === null ? STATUS.NO_TARGET : variance <= 0 ? STATUS.ON_TARGET : STATUS.OVER_TARGET;   // bottleneck: below
    return {
      step_number: st.step_number, step_name: st.step_name, phase: st.phase,
      target_duration_sec: target, actual_duration_sec: actual, variance_sec: variance,
      recorded_sec: recordedMs > 0 ? r1(recordedMs / 1000) : null,
      started_at: (r && r.first_started_at) || (isLive ? live.started_at : null), completed_at: completed ? r.completed_at : null,
      visits: (r ? r.visits || 0 : 0) + (isLive ? 1 : 0), idle_excluded_sec: r1(((r && r.idle_ms) || 0) / 1000 + (isLive ? (live.idle_ms || 0) / 1000 : 0)),
      interrupted_visits: (r && r.interrupted) || 0, status,
    };
  });
  const done = rows.filter((r) => r.actual_duration_sec !== null);
  const withTarget = rows.filter((r) => r.target_duration_sec !== null);
  const total = done.length ? r1(sum(done.map((r) => r.actual_duration_sec))) : null;
  const stepsTarget = withTarget.length === rows.length && rows.length ? r1(sum(rows.map((r) => r.target_duration_sec))) : null;
  const cycle = targets.cycle ?? null;
  const totalTarget = cycle !== null ? cycle : stepsTarget;                 // v2.8: the overall cycle target is authoritative
  const allDone = done.length === rows.length && rows.length > 0;
  const bottleneck = bottleneckOf(rows);
  if (bottleneck.state === 'step') rows.find((r) => r.step_number === bottleneck.step_number).status = STATUS.BOTTLENECK;
  const plan = planOf(rows, { cycle, status: run.status });
  return {
    id: run.id, workflow: run.workflow, workflow_version: run.workflow_version || null,
    unit_serial_number: run.unit_serial_number || null, status: run.status,
    mode: run.mode || 'training', production: run.production || null, finished_at: run.finished_at || null,   // v4.0
    verification: run.verification || null,                                     // v4.3: post-assembly verification (verification.js)
    started_at: run.started_at, completed_at: run.status === 'completed' ? run.completed_at || null : null,
    assembly_date: localDate(run.status === 'completed' && run.completed_at ? run.completed_at : run.started_at, tz),
    completed_time: run.status === 'completed' ? localTime(run.completed_at, tz) : null,
    current_step_number: live ? (steps.find((s) => s.step_name === live.step_name) || {}).step_number ?? null : null,
    total_duration_sec: total, total_target_duration_sec: totalTarget,
    total_target_source: cycle !== null ? 'cycle' : stepsTarget !== null ? 'steps' : null, steps_target_total_sec: stepsTarget,
    total_variance_sec: allDone && totalTarget !== null && total !== null ? r1(total - totalTarget) : null,
    steps_completed: done.length, steps_total: rows.length, targets_set: withTarget.length,
    idle_excluded_sec: r1(sum(rows.map((r) => r.idle_excluded_sec))),
    interrupted_visits: sum(rows.map((r) => r.interrupted_visits)),
    bottleneck,
    plan,
    steps: rows,
  };
}

/**
 * v2.9 — one run against the cycle plan (the 45-minute target per unit and its step allocations).
 *   cycle_sec               the plan length: the overall cycle target (authoritative), else Σ planned step times
 *   planned_total_sec       Σ planned step times (null unless every step has one); planned_matches_cycle: Σ = cycle
 *   elapsed_sec             production time recorded so far in the run (every step, the step in progress included)
 *   remaining_sec           cycle − elapsed (negative = over the cycle target)
 *   earned_plan_sec         planned time of the COMPLETED steps (the part of the plan done)
 *   schedule_variance_sec   Σ actual − Σ planned over the completed steps (> 0 behind the plan, ≤ 0 on / ahead of it);
 *                           null when a completed step has no planned time
 *   progress_pct            earned plan / Σ planned step times (else / cycle) × 100, one decimal: the share of the plan done
 *   state                   no_plan | not_started | on_schedule | behind | over_target | completed_on_target |
 *                           completed_over_target
 *   current                 the step in progress: { step_number, planned_sec, recorded_sec } (or null)
 */
export function planOf(rows, { cycle = null, status = 'in_progress' } = {}) {
  const planned = rows.length && rows.every((r) => r.target_duration_sec !== null && r.target_duration_sec !== undefined)
    ? r1(sum(rows.map((r) => r.target_duration_sec))) : null;
  const ref = cycle ?? planned;
  const elapsed = r1(sum(rows.map((r) => r.recorded_sec || 0)));
  const done = rows.filter((r) => r.actual_duration_sec !== null && r.actual_duration_sec !== undefined);
  const live = rows.find((r) => r.status === STATUS.IN_PROGRESS) || null;
  const current = live ? { step_number: live.step_number, planned_sec: live.target_duration_sec ?? null, recorded_sec: live.recorded_sec ?? 0 } : null;
  if (ref === null) {
    return { state: 'no_plan', cycle_sec: null, planned_total_sec: planned, planned_matches_cycle: false, elapsed_sec: elapsed,
      remaining_sec: null, earned_plan_sec: null, schedule_variance_sec: null, progress_pct: null,
      steps_completed: done.length, steps_total: rows.length, current };
  }
  const known = done.every((r) => r.target_duration_sec !== null && r.target_duration_sec !== undefined);
  const earned = r1(sum(done.map((r) => r.target_duration_sec || 0)));
  const schedule = done.length && known ? r1(sum(done.map((r) => r.actual_duration_sec)) - earned) : done.length ? null : 0;
  const remaining = r1(ref - elapsed);
  const state = status === 'completed' ? (elapsed <= ref ? 'completed_on_target' : 'completed_over_target')
    : status === 'incomplete' ? 'incomplete'                  // v4.0: a production session finished before its last step
    : elapsed <= 0 ? 'not_started'
      : remaining < 0 ? 'over_target'
        : schedule !== null && schedule > 0 ? 'behind' : 'on_schedule';
  return {
    state, cycle_sec: ref, planned_total_sec: planned,
    planned_matches_cycle: planned !== null && cycle !== null && Math.abs(planned - cycle) < 0.05,
    elapsed_sec: elapsed, remaining_sec: remaining, earned_plan_sec: earned, schedule_variance_sec: schedule,
    progress_pct: Math.round(Math.min(1, earned / (planned || ref)) * 1000) / 10,
    steps_completed: done.length, steps_total: rows.length, current,
  };
}

/**
 * v2.8: the bottleneck is the completed step that took the LONGEST (actual duration), whatever its target — the step
 * that consumes the most production time. Pending / in-progress steps and steps without a valid measurement are left
 * out; ties → the lower step number.
 * → { state: 'step', step_number, step_name, actual_duration_sec, target_duration_sec, variance_sec, variance_pct }
 *   | { state: 'insufficient' } (no completed step)
 */
export function bottleneckOf(rows) {
  let best = null;
  for (const r of rows) {
    const a = r.actual_duration_sec;
    if (a === null || a === undefined || !Number.isFinite(a) || a < 0) continue;
    if (!best || a > best.actual_duration_sec) best = r;          // strictly longer: a tie keeps the lower step number
  }
  if (!best) return { state: 'insufficient' };
  const t = best.target_duration_sec ?? null;
  return { state: 'step', step_number: best.step_number, step_name: best.step_name, actual_duration_sec: best.actual_duration_sec,
    target_duration_sec: t, variance_sec: t !== null ? r1(best.actual_duration_sec - t) : null,
    variance_pct: t ? Math.round(((best.actual_duration_sec - t) / t) * 1000) / 10 : null };
}

/** Unique completed runs whose completion falls on `date` (YYYY-MM-DD) in time zone tz. */
export function completedOn(runs, date, tz) {
  const ids = new Set();
  for (const r of runs) if (r && r.status === 'completed' && r.completed_at && localDate(r.completed_at, tz) === date) ids.add(r.id);
  return ids.size;
}

/**
 * Historical analytics — the GET /api/assemblies/analytics contract: the workflow steps with their targets, every
 * completed run in completion order with its per-step actual durations (null = no valid measurement), and the
 * recent / active runs for the unit selector.
 */
export function analytics(runs, steps, targets, { tz = 'UTC', recent = 200 } = {}) {
  const good = runs.filter(validRun).filter((r) => r.workflow === WORKFLOW);
  const uniq = [...new Map(good.map((r) => [r.id, r])).values()];
  const completed = uniq.filter((r) => r.status === 'completed' && r.completed_at).sort((a, b) => a.completed_at.localeCompare(b.completed_at));
  const sums = completed.map((r) => summarize(r, steps, targets, { tz }));
  const listed = uniq.filter((r) => r.status !== 'abandoned')
    .sort((a, b) => (b.status === 'in_progress') - (a.status === 'in_progress') || (b.completed_at || b.finished_at || b.started_at).localeCompare(a.completed_at || a.finished_at || a.started_at))
    .slice(0, recent);
  return {
    workflow: WORKFLOW, time_zone: tz, cycle_target_sec: targets.cycle ?? null,
    steps: steps.map((s) => ({ step_number: s.step_number, step_name: s.step_name, phase: s.phase, phase_title: s.phase_title,
      target_duration_sec: targets.byName.get(s.step_name) ?? null })),
    runs: sums.map((s) => ({
      id: s.id, unit_serial_number: s.unit_serial_number, status: s.status, mode: s.mode, started_at: s.started_at, completed_at: s.completed_at,
      assembly_date: s.assembly_date, completed_time: s.completed_time, total_duration_sec: s.total_duration_sec,
      steps_completed: s.steps_completed, steps_total: s.steps_total,
      steps: s.steps.map((x) => ({ step_number: x.step_number, actual_duration_sec: x.actual_duration_sec })),
    })),
    recent_runs: listed.map((r) => ({ id: r.id, unit_serial_number: r.unit_serial_number || null, status: r.status, mode: r.mode || 'training',
      started_at: r.started_at, completed_at: r.status === 'completed' ? r.completed_at || null : null, finished_at: r.finished_at || null,
      verification: r.verification ? { required: !!r.verification.required, state: r.verification.state, result: r.verification.result || null } : null })),   // v4.3
  };
}

/** Short, human label of a run for selectors and axes: its serial number, else "Run <time>". */
export function runLabel(r, tz) {
  if (r.unit_serial_number) return r.unit_serial_number;
  const t = r.completed_at || r.started_at;
  return `Run ${localDate(t, tz)} ${localTime(t, tz)}`;
}
