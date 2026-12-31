/**
 * v4.3 — post-assembly VERIFICATION of a unit record (dashboard unit page). Pure functions on the run record, shared by the
 * production session (which opens the verification when it saves the unit), the dashboard (form, validator, save) and the tests.
 *
 *  run.verification = {
 *    version, required (production units: before the next unit can start), state 'pending' | 'confirmed',
 *    flow 'complete' | 'incomplete'   — from the status recorded at the finish (original_status),
 *    original_status                  — 'completed' | 'incomplete' as the session saved it (kept; never overwritten),
 *    result null | 'complete' | 'incomplete',
 *    steps: [{ step_number, step_name, recorded 'completed' | 'pending', checked, observation }],
 *    observations (general: problems found), operator { name, confirmed },
 *    session { mode, unit_serial_number, started_at, finished_at, elapsed_sec, paused_sec, target_sec, app_version, workflow_version },
 *    created_at, confirmed_at, updated_at }
 *
 *  COMPLETE flow (the session saved the unit as completed): every step is listed and CHECKED by default ("done and verified on
 *  the unit"); a step may be unchecked only with an observation; one unchecked step makes the result INCOMPLETE — the record's
 *  status becomes 'incomplete' (the original status stays in the verification). "Check all" checks every step.
 *  INCOMPLETE flow (the session was finished early): the PENDING steps form the checklist — each must be checked to confirm it
 *  was not done ("Select all pending"); completed steps stay checked unless unchecked with an observation; a problems field;
 *  CONFIRM INCOMPLETE ASSEMBLY. A pending step is never marked completed.
 *  v4.5: a step confirmed as completed outside the tracking application (unitRecord.externalComplete) is recorded
 *  'completed_external' and is checked like a completed step; once no step is pending, the incomplete flow can confirm COMPLETE.
 *  Both: the operator confirms (checkbox; name optional). validate() lists every blocking row — the dashboard highlights them
 *  and keeps every selection; nothing is saved until it passes.
 */
export const VERIFY_VERSION = 1;

/** The verification opened for a finished run (production: required). `steps` = workflowSteps(). */
export function newVerification(run, steps, { required = true, now = new Date().toISOString(), appVersion = null } = {}) {
  const done = new Set((run.steps || []).filter((s) => s.completed_at).map((s) => s.step_name));
  const ext = new Set((run.steps || []).filter((s) => !s.completed_at && s.external && s.external.completed_at).map((s) => s.step_name));   // v4.5
  const original = run.status === 'incomplete' ? 'incomplete' : 'completed';
  const flow = original === 'completed' ? 'complete' : 'incomplete';
  const P = run.production || {};
  return {
    version: VERIFY_VERSION, required: !!required, state: 'pending', flow, original_status: original, result: null,
    steps: steps.map((s) => {
      const recorded = done.has(s.step_name) ? 'completed' : ext.has(s.step_name) ? 'completed_external' : 'pending';
      return { step_number: s.step_number, step_name: s.step_name, recorded, checked: flow === 'complete' || recorded !== 'pending', observation: '' };
    }),
    observations: '', operator: { name: '', confirmed: false },
    session: { mode: run.mode || 'training', unit_serial_number: run.unit_serial_number || null, started_at: P.started_at || run.started_at || null,
      finished_at: P.finished_at || run.completed_at || run.finished_at || null, elapsed_sec: P.elapsed_sec ?? null, paused_sec: P.paused_sec ?? null,
      target_sec: P.target_sec ?? null, app_version: appVersion, workflow_version: run.workflow_version || null },
    created_at: now, confirmed_at: null, updated_at: now,
  };
}

/** A finished run without a verification block (recorded before v4.3, or a training run): an optional one, built on demand. */
export function verificationOf(run, steps, opts = {}) {
  if (!run || !['completed', 'incomplete'].includes(run.status)) return null;
  if (run.verification) return run.verification;
  return newVerification(run, steps, { ...opts, required: false });
}

/** Is a step's checkbox required to be checked (incomplete flow: every pending step must be confirmed)? */
export function stepRequired(v, row) { return v.flow === 'incomplete' && row.recorded === 'pending'; }

/**
 * Result the form gives as it stands: 'complete' only with every step checked — in the complete flow, or (v4.5) in the incomplete
 * flow once no step is pending any more (the pending steps were completed through the controlled external-completion process,
 * never by a checkbox here).
 */
export function resultOf(v) {
  if (v.flow === 'incomplete' && v.steps.some((r) => r.recorded === 'pending')) return 'incomplete';
  return v.steps.every((r) => r.checked) ? 'complete' : 'incomplete';
}

/**
 * Validator (CONFIRM buttons and BACK TO ASSEMBLY): { ok, result, errors: [{ step_number | null, field, message }] }.
 *   - a pending step of an incomplete assembly is not confirmed (unchecked)            → 'pending'
 *   - a step unchecked without an observation                                          → 'observation'
 *   - the operator has not confirmed                                                   → 'operator'
 */
export function validate(v) {
  const errors = [];
  for (const r of v.steps) {
    if (stepRequired(v, r) && !r.checked) errors.push({ step_number: r.step_number, field: 'pending', message: `Step ${r.step_number}: confirm that it was not completed (check it).` });
    else if (!stepRequired(v, r) && !r.checked && !String(r.observation || '').trim()) errors.push({ step_number: r.step_number, field: 'observation', message: `Step ${r.step_number}: unchecked — write what was found (observation).` });
  }
  if (!v.operator || !v.operator.confirmed) errors.push({ step_number: null, field: 'operator', message: 'The operator confirmation is not checked.' });
  return { ok: errors.length === 0, result: resultOf(v), errors };
}

/**
 * Confirm: returns the updated RUN (a copy) — verification confirmed with its result, timestamps and session; the record's
 * status reflects the result ('incomplete' when a step is not verified; a completed status is kept only for a complete result;
 * an incomplete record stays incomplete). Throws when validate() fails (nothing changes).
 */
export function confirmVerification(run, v, { now = new Date().toISOString() } = {}) {
  const chk = validate(v);
  if (!chk.ok) throw Object.assign(new Error(chk.errors[0].message), { errors: chk.errors });
  const out = JSON.parse(JSON.stringify(run));
  const ver = JSON.parse(JSON.stringify(v));
  ver.steps = ver.steps.map((r) => ({ ...r, observation: String(r.observation || '').trim(),
    outcome: r.recorded === 'pending' ? (r.checked ? 'confirmed_pending' : 'unconfirmed') : r.checked ? 'verified' : 'not_verified' }));
  ver.observations = String(ver.observations || '').trim();
  ver.operator = { name: String((ver.operator && ver.operator.name) || '').trim().slice(0, 60), confirmed: true };
  ver.state = 'confirmed'; ver.result = chk.result; ver.confirmed_at = now; ver.updated_at = now;
  if (!ver.original_status) ver.original_status = run.status;
  out.verification = ver;
  if (chk.result === 'incomplete' && out.status === 'completed') {
    out.status = 'incomplete';
    out.finished_at = out.finished_at || out.completed_at || now;      // the completion time is kept in completed_at
  } else if (chk.result === 'complete' && out.status === 'incomplete') {
    // v4.5: every step is done (tracked or confirmed outside the app) and verified: the unit is completed at the verification
    out.status = 'completed'; out.completed_at = now; out.completed_via = 'verification';
  }
  out.updated_at = now;
  return out;
}

/** Awaiting verification: a finished unit whose required verification is not confirmed. */
export function awaitingVerification(run) {
  return !!(run && run.verification && run.verification.required && run.verification.state !== 'confirmed' && ['completed', 'incomplete'].includes(run.status));
}
