import { newVerification } from './verification.js';
import { sessionsOf } from './analytics.js';

/**
 * v4.5 — the unit record's production history: pause events with their reasons, steps confirmed as completed outside the
 * tracking application (and their controlled correction), and RESUME UNIT. Pure functions on the run record (no DOM, no
 * storage): shared by the production session, the dashboard and the tests. Every change returns a NEW record and appends to
 * the record's history — nothing recorded before is overwritten or removed.
 *
 *  run.pause_events[]       { pause_id, unit_id, unit_serial_number, session_id, step_number, step_name, paused_at, resumed_at,
 *                             duration_sec, reason ('part_problem' | 'hardware_missing' | 'qc_inspection'), reason_label, ended_by }
 *  run.production_pause_open  the pause in progress (same fields up to paused_at) — closed by closePause() on RESUME
 *  run.production_sessions[]  { session_id, kind 'start' | 'resume', started_at, ended_at, elapsed_sec, paused_sec }
 *  run.step_events[]        { event_id, type 'status_change', unit_id, unit_serial_number, step_number, step_name, previous_status,
 *                             new_status, method, operator_confirmation, observations, operator, timestamp, app_version }
 *  run.steps[i].external    { completed_at, event_id, observations, operator } — the step's external completion (its tracked
 *                             fields are untouched); a corrected one moves to run.steps[i].external_history[]
 *  run.resumes[]            { at, session_id, from_status, next_step, reopened }
 *  run.verification_history[], run.production_history[]   the verifications and finish summaries before a resume
 */
export const PAUSE_REASONS = Object.freeze([
  Object.freeze({ id: 'part_problem', label: 'Problem with a part' }),
  Object.freeze({ id: 'hardware_missing', label: 'Hardware missing' }),
  Object.freeze({ id: 'qc_inspection', label: 'QC inspection' }),
]);
export const PAUSE_QUESTION = 'Why was the assembly process paused?';
export const EXTERNAL_METHOD = 'COMPLETED OUTSIDE TRACKING APPLICATION';
export const CORRECTION_METHOD = 'CORRECTION — RETURNED TO PENDING';
export const STEP_STATUS = Object.freeze({ TRACKED: 'completed_tracked', EXTERNAL: 'completed_external', PENDING: 'pending' });

const clone = (o) => JSON.parse(JSON.stringify(o));
const r1 = (x) => Math.round(x * 10) / 10;
const reasonLabel = (id) => (PAUSE_REASONS.find((r) => r.id === id) || {}).label || null;

/** A short unique id: `<prefix>-YYYYMMDD-HHMMSS-<6 hex>`. */
export function newId(prefix, nowMs = Date.now()) {
  const stamp = new Date(nowMs).toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-');
  const rnd = (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(16).slice(2) + '000000').replace(/-/g, '').slice(0, 6);
  return `${prefix}-${stamp}-${rnd}`;
}

// ------------------------------------------------------------------------------------------------ step status
/** How a step of the record is completed: 'tracked' (timed in the app) | 'external' (confirmed outside it) | null (pending). */
export function completionOf(run, stepName) {
  const r = (run && run.steps ? run.steps : []).find((x) => x.step_name === stepName);
  if (!r) return null;
  if (r.completed_at) return 'tracked';
  if (r.external && r.external.completed_at) return 'external';
  return null;
}

/** Display status of a step: STEP_STATUS.TRACKED | EXTERNAL | PENDING. */
export function stepStatusOf(run, stepName) {
  const c = completionOf(run, stepName);
  return c === 'tracked' ? STEP_STATUS.TRACKED : c === 'external' ? STEP_STATUS.EXTERNAL : STEP_STATUS.PENDING;
}

/** Names of the completed steps (tracked or external). */
export function completedNames(run) {
  return new Set((run && run.steps ? run.steps : []).filter((r) => r.completed_at || (r.external && r.external.completed_at)).map((r) => r.step_name));
}

function recordOf(run, step) {
  let r = run.steps.find((x) => x.step_name === step.step_name);
  if (!r) {
    r = { step_number: step.step_number, step_name: step.step_name, active_ms: 0, idle_ms: 0, visits: 0, first_started_at: null, last_ended_at: null, completed_at: null, interrupted: 0 };
    run.steps.push(r);
    run.steps.sort((a, b) => a.step_number - b.step_number);
  }
  return r;
}

// ------------------------------------------------------------------------------------------------ pauses (item 2)
/** The pause that starts now (production, operator pause). */
export function openPause(run, { nowMs, sessionId = null, step = null }) {
  return { pause_id: newId('pause', nowMs), unit_id: run.id, unit_serial_number: run.unit_serial_number || null, session_id: sessionId,
    step_number: step ? step.step_number : null, step_name: step ? step.step_name : null, paused_at: new Date(nowMs).toISOString() };
}

/**
 * The open pause ended now with its reason (one of PAUSE_REASONS — required) → the closed event. `endedBy`: 'resume' (Resume,
 * Space, ✋, AR), 'navigation', 'finish'. `allowNoReason` only for a pause that ended without the operator (the unit deleted).
 */
export function closePause(open, { nowMs, reason, endedBy = 'resume', allowNoReason = false }) {
  if (!open) throw new Error('No pause is open.');
  const label = reasonLabel(reason);
  if (!label && !allowNoReason) throw new Error('Select why the assembly process was paused.');
  const a = Date.parse(open.paused_at);
  return { ...open, resumed_at: new Date(nowMs).toISOString(), duration_sec: r1(Math.max(0, (nowMs - a) / 1000)),
    reason: label ? reason : null, reason_label: label || 'Not given', ended_by: endedBy };
}

/** Seconds of operator pause inside [fromMs, nowMs] of a session (closed events + the open one) — for the planned-time playback. */
export function pausedWithin(run, fromMs, nowMs) {
  let s = 0;
  for (const e of run && run.pause_events ? run.pause_events : []) {
    const a = Math.max(fromMs, Date.parse(e.paused_at)), b = Math.min(nowMs, Date.parse(e.resumed_at));
    if (b > a) s += (b - a) / 1000;
  }
  const o = run && run.production_pause_open;
  if (o) { const a = Math.max(fromMs, Date.parse(o.paused_at)); if (nowMs > a) s += (nowMs - a) / 1000; }
  return s;
}

// ------------------------------------------------------------------------------------------------ external completion (item 5)
function stepByNumber(steps, n) {
  const st = steps.find((x) => x.step_number === n);
  if (!st) throw new Error(`Step ${n} is not a step of this workflow.`);
  return st;
}

/** Can steps of this record be confirmed as completed outside the app? { ok, reason } */
export function externalAllowed(run) {
  if (!run) return { ok: false, reason: 'The unit record no longer exists.' };
  if (run.status === 'in_progress') return { ok: false, reason: 'This unit is still being assembled in the tracking application: complete or finish it there first.' };
  if (run.status !== 'incomplete') return { ok: false, reason: `Only an INCOMPLETE unit can have steps confirmed as completed outside the tracking application (this unit is ${run.status}).` };
  return { ok: true, reason: '' };
}

/**
 * A PENDING step confirmed as completed outside the tracking application (dashboard, STATUS column). Requires the operator's
 * confirmation; observations and the operator's name are optional. The step's tracked data is untouched; a distinct status-change
 * event is appended. A pending verification shows the step as completed (external); a confirmed verification is history and stays
 * as it is — if no step is pending any more, a new (optional) verification is opened so the unit can be confirmed COMPLETE.
 */
export function externalComplete(run, steps, { stepNumber, confirmed, observations = '', operator = '', nowMs, appVersion = null }) {
  const ok = externalAllowed(run); if (!ok.ok) throw new Error(ok.reason);
  const st = stepByNumber(steps, stepNumber);
  const c = completionOf(run, st.step_name);
  if (c) throw new Error(`Step ${stepNumber} is not pending: it is already completed (${c}).`);
  if (confirmed !== true) throw new Error('Confirm that the step was completed outside the tracking application (checkbox).');
  const now = new Date(nowMs).toISOString();
  const out = clone(run); out.steps = out.steps || [];
  const obs = String(observations || '').trim().slice(0, 500), op = String(operator || '').trim().slice(0, 60) || null;
  const ev = { event_id: newId('evt', nowMs), type: 'status_change', unit_id: out.id, unit_serial_number: out.unit_serial_number || null,
    step_number: st.step_number, step_name: st.step_name, previous_status: STEP_STATUS.PENDING, new_status: STEP_STATUS.EXTERNAL,
    method: EXTERNAL_METHOD, operator_confirmation: true, observations: obs, operator: op, timestamp: now, app_version: appVersion };
  const r = recordOf(out, st);
  r.external = { completed_at: now, event_id: ev.event_id, observations: obs, operator: op };
  out.step_events = [...(out.step_events || []), ev];
  syncVerification(out, steps, st, 'completed_external', { now, appVersion, reason: 'external_completion' });
  out.updated_at = now;
  return { run: out, event: ev };
}

/**
 * Controlled correction of an external completion: back to PENDING, with a required reason and the operator's confirmation.
 * The external completion is kept in the step's external_history and a correction event is appended.
 */
export function correctExternal(run, steps, { stepNumber, confirmed, reason = '', operator = '', nowMs, appVersion = null }) {
  if (!run) throw new Error('The unit record no longer exists.');
  if (run.status === 'in_progress') throw new Error('This unit is being assembled in the tracking application: correct it once it is finished.');
  const st = stepByNumber(steps, stepNumber);
  if (completionOf(run, st.step_name) !== 'external') throw new Error(`Step ${stepNumber} is not completed outside the tracking application.`);
  const why = String(reason || '').trim().slice(0, 500);
  if (!why) throw new Error('Write why the external completion is corrected (reason).');
  if (confirmed !== true) throw new Error('Confirm the correction (checkbox).');
  const now = new Date(nowMs).toISOString();
  const out = clone(run);
  const ev = { event_id: newId('evt', nowMs), type: 'status_change', unit_id: out.id, unit_serial_number: out.unit_serial_number || null,
    step_number: st.step_number, step_name: st.step_name, previous_status: STEP_STATUS.EXTERNAL, new_status: STEP_STATUS.PENDING,
    method: CORRECTION_METHOD, operator_confirmation: true, observations: why, operator: String(operator || '').trim().slice(0, 60) || null, timestamp: now, app_version: appVersion };
  const r = recordOf(out, st);
  r.external_history = [...(r.external_history || []), { ...r.external, corrected_at: now, correction_event_id: ev.event_id }];
  delete r.external;
  out.step_events = [...(out.step_events || []), ev];
  syncVerification(out, steps, st, 'pending', { now, appVersion, reason: 'correction' });
  out.updated_at = now;
  return { run: out, event: ev };
}

/** Keep the record's verification consistent with a step status change (history is never rewritten). */
function syncVerification(out, steps, st, recorded, { now, appVersion, reason }) {
  const v = out.verification;
  if (v && v.state !== 'confirmed') {
    const row = (v.steps || []).find((x) => x.step_number === st.step_number);
    if (row) { row.recorded = recorded; row.checked = recorded !== 'pending'; row.observation = row.observation || ''; }
    v.updated_at = now;
    return;
  }
  // confirmed (or none): history. Once nothing is pending any more, a new optional verification lets the unit be confirmed COMPLETE.
  if (recorded !== 'pending' && steps.every((s) => completionOf(out, s.step_name))) {
    if (v) out.verification_history = [...(out.verification_history || []), { ...v, superseded_at: now, superseded_by: reason }];
    out.verification = newVerification(out, steps, { required: false, now, appVersion });
  }
}

// ------------------------------------------------------------------------------------------------ RESUME UNIT (item 4)
/** Steps that the last confirmed verification found NOT done correctly (complete flow, unchecked) — they are reopened on resume. */
function notVerified(run) {
  const v = run && run.verification;
  if (!v || v.state !== 'confirmed') return new Set();
  return new Set((v.steps || []).filter((r) => r.recorded !== 'pending' && !r.checked).map((r) => r.step_name));
}

/**
 * Can this record be resumed in Unit Installation Production? { ok, reason, next (0-based step index), pending, reopen }.
 * `inProgressId`: the production run in progress on this device (if any); `awaitingIds`: production units awaiting verification.
 */
export function resumeCheck(run, steps, { inProgressId = null, awaitingIds = [] } = {}) {
  const no = (reason) => ({ ok: false, reason, next: -1, pending: 0, reopen: [] });
  if (!run) return no('The unit record no longer exists (it may have been deleted).');
  if (run.workflow && run.workflow !== 'unit') return no('This record is not a unit installation.');
  if ((run.mode || 'training') !== 'production') return no('Only units assembled in Unit Installation Production can be resumed.');
  if (run.status === 'in_progress') return inProgressId === run.id ? no('This unit is already being assembled on this device.') : no('This unit is in progress (it is open in the assembly view): continue it there.');
  if (run.status !== 'incomplete') return no(`Only an INCOMPLETE unit can be resumed (this unit is ${run.status}).`);
  if (inProgressId && inProgressId !== run.id) return no('Another production session is in progress on this device: finish it before resuming this unit.');
  const other = (awaitingIds || []).filter((id) => id !== run.id);
  if (other.length) return no('Another production unit awaits its verification: verify it on the Dashboard before resuming this unit.');
  const reopen = notVerified(run);
  const pendingIdx = steps.map((s, i) => (!completionOf(run, s.step_name) || reopen.has(s.step_name) ? i : -1)).filter((i) => i >= 0);
  if (!pendingIdx.length) return no('Every step of this unit is already completed (tracked or confirmed outside the app): confirm its verification on the Dashboard instead.');
  return { ok: true, reason: '', next: pendingIdx[0], pending: pendingIdx.length, reopen: [...reopen] };
}

/**
 * The record reopened for a new production session (RESUME UNIT): same id (no duplicate record), status in_progress, a new
 * session appended (kind 'resume'), the earlier finish summary and verification kept in their histories, steps that the last
 * verification found not done reopened (their completion kept in reopened[]), every pause, status event and tracked time kept.
 * Throws when resumeCheck() refuses it. Returns { run, next } (next = the 0-based index of the first pending step).
 */
export function prepareResume(run, steps, { nowMs, sessionId, appVersion = null, inProgressId = null, awaitingIds = [] }) {
  const chk = resumeCheck(run, steps, { inProgressId, awaitingIds });
  if (!chk.ok) throw new Error(chk.reason);
  const now = new Date(nowMs).toISOString();
  const out = clone(run);
  const from = out.status;
  out.production_sessions = sessionsOf(out).map((s) => ({ ...s, ended_at: s.ended_at || out.finished_at || now }));
  if (out.production) out.production_history = [...(out.production_history || []), { ...out.production, status: from, finished_at: out.production.finished_at || out.finished_at || null }];
  if (out.verification) out.verification_history = [...(out.verification_history || []), { ...out.verification, superseded_at: now, superseded_by: 'resume' }];
  for (const name of chk.reopen) {
    const r = out.steps.find((x) => x.step_name === name); if (!r) continue;
    if (r.completed_at) { r.reopened = [...(r.reopened || []), { completed_at: r.completed_at, reopened_at: now, why: 'not verified' }]; r.completed_at = null; }
    if (r.external) { r.external_history = [...(r.external_history || []), { ...r.external, corrected_at: now, why: 'not verified' }]; delete r.external; }
  }
  out.verification = null;
  out.production = null;
  out.finished_at = null;
  out.status = 'in_progress';
  out.production_pause_open = null; out.production_paused_since = null; out.open_visit = null;
  out.production_sessions.push({ session_id: sessionId, kind: 'resume', started_at: now, ended_at: null, elapsed_sec: null, paused_sec: null, app_version: appVersion });
  out.resumes = [...(out.resumes || []), { at: now, session_id: sessionId, from_status: from, next_step: chk.next + 1, reopened: chk.reopen }];
  out.updated_at = now;
  return { run: out, next: chk.next };
}
