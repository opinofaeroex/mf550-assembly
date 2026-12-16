import { analytics, readTargets, summarize, validRun, workflowSteps } from './analytics.js';
import { RunStore } from './RunStore.js';

/**
 * DataService (v2.7) — where the dashboard reads assembly runs from, and where the recorder sends them.
 *
 *   mode 'local'  (no API base URL configured): the runs recorded on THIS device (IndexedDB, RunStore); every
 *                 figure is computed with analytics.js.
 *   mode 'api'    (CONFIG.dashboard.apiBaseUrl set): a backend implementing the contract in README § Assembly &
 *                 Performance Dashboard → API:
 *                   GET  {base}/api/assemblies/analytics?workflow=unit   -> analytics() shape
 *                   GET  {base}/api/assemblies/:id/summary              -> summarize() shape
 *                   PUT  {base}/api/assemblies/:id                      <- run record (the recorder, create or update)
 *                   DELETE {base}/api/assemblies/:id                    v2.9: delete ONE stored unit (dashboard)
 *                   GET  {base}/api/assemblies/:id                      v4.3: the run record (verification on the dashboard)
 *                 No credentials are sent or stored by the frontend (the API is expected to authorise the station by
 *                 its network / an auth proxy — README); responses are validated before use and never replaced by
 *                 made-up data when the request fails (the error is shown with a retry).
 */
export class DataService {
  constructor({ apiBaseUrl = '', stepsJson, targetsJson, tz = Intl.DateTimeFormat().resolvedOptions().timeZone, store = null,
    fetchImpl = globalThis.fetch && globalThis.fetch.bind(globalThis), timeoutMs = 10000 } = {}) {
    this.base = String(apiBaseUrl || '').replace(/\/+$/, '');
    this.mode = this.base ? 'api' : 'local';
    this.steps = workflowSteps(stepsJson);
    this.targets = readTargets(targetsJson, this.steps);
    this.tz = tz;
    this.store = store || (this.mode === 'local' ? new RunStore() : null);
    this.fetch = fetchImpl;
    this.timeoutMs = timeoutMs;
    this.cache = new Map();          // url -> { t, data } (short-lived, avoids duplicate requests)
  }

  get sourceLabel() { return this.mode === 'api' ? `API ${this.base}` : 'This device'; }

  async #get(path, maxAgeMs = 3000) {
    const url = `${this.base}${path}`;
    const hit = this.cache.get(url);
    if (hit && Date.now() - hit.t < maxAgeMs) return hit.data;
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), this.timeoutMs);
    let res;
    try {
      res = await this.fetch(url, { headers: { Accept: 'application/json' }, signal: ctl.signal, credentials: 'omit' });
    } catch (err) {
      throw new DataError(`The assembly API at ${this.base} could not be reached`, { cause: err && err.message });
    } finally { clearTimeout(to); }
    if (!res.ok) throw new DataError(`The assembly API answered ${res.status} ${res.statusText || ''}`.trim(), { status: res.status });
    let data;
    try { data = await res.json(); } catch { throw new DataError('The assembly API returned something that is not JSON'); }
    this.cache.set(url, { t: Date.now(), data });
    return data;
  }

  /** Historical analytics + the runs for the selector (analytics() shape). */
  async analytics() {
    if (this.mode === 'local') {
      await this.store.open();
      return analytics(await this.store.all(), this.steps, this.targets, { tz: this.tz });
    }
    const d = await this.#get(`/api/assemblies/analytics?workflow=unit`);
    if (!d || !Array.isArray(d.steps) || !Array.isArray(d.runs) || !Array.isArray(d.recent_runs)) throw new DataError('Unexpected analytics response (steps, runs, recent_runs expected)');
    return d;
  }

  /** One run against the workflow and the targets (summarize() shape). */
  async summary(id) {
    if (this.mode === 'local') {
      const run = await this.store.get(id);
      if (!validRun(run)) return null;
      return summarize(run, this.steps, this.targets, { tz: this.tz });
    }
    const d = await this.#get(`/api/assemblies/${encodeURIComponent(id)}/summary`);
    if (!d || d.id !== id || !Array.isArray(d.steps)) throw new DataError('Unexpected summary response (id, steps expected)');
    return d;
  }

  /** v4.3: the stored run record itself (the dashboard's verification reads and updates it). null when it does not exist. */
  async record(id) {
    if (!id) return null;
    if (this.mode === 'local') { await this.store.open(); return this.store.get(id); }
    this.cache.delete(`${this.base}/api/assemblies/${encodeURIComponent(id)}`);
    return this.#get(`/api/assemblies/${encodeURIComponent(id)}`, 0);
  }

  /**
   * v4.3: save an updated run record (the verification) through the EXISTING persistence — this device's store, or the API's
   * PUT (the recorder's own call). Rejects with a DataError when it could not be saved (nothing is changed then).
   */
  async save(run) {
    if (!run || !run.id) throw new DataError('No run to save');
    this.cache.clear();
    if (this.mode === 'local') {
      try { await this.store.put(run); return true; } catch (err) { throw new DataError(`this device's storage refused it (${err && err.message ? err.message : err})`); }
    }
    let res;
    try {
      res = await this.fetch(`${this.base}/api/assemblies/${encodeURIComponent(run.id)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(run), credentials: 'omit' });
    } catch (err) { throw new DataError(`The assembly API at ${this.base} could not be reached`, { cause: err && err.message }); }
    if (!res.ok) throw new DataError(`The assembly API answered ${res.status} ${res.statusText || ''}`.trim(), { status: res.status });
    return true;
  }

  /**
   * v2.9: delete ONE stored unit (run record) by its id — the selected unit only; there is no bulk delete. Resolves
   * true when it was deleted, false when it no longer existed (already deleted elsewhere); rejects with a DataError
   * when it could not be deleted (nothing is removed then).
   */
  async delete(id) {
    if (!id || typeof id !== 'string') throw new DataError('No unit selected');
    this.cache.clear();
    if (this.mode === 'local') {
      try { return await this.store.delete(id); } catch (err) { throw new DataError(`this device's storage refused it (${err && err.message ? err.message : err})`); }
    }
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), this.timeoutMs);
    let res;
    try {
      res = await this.fetch(`${this.base}/api/assemblies/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { Accept: 'application/json' }, signal: ctl.signal, credentials: 'omit' });
    } catch (err) {
      throw new DataError(`The assembly API at ${this.base} could not be reached`, { cause: err && err.message });
    } finally { clearTimeout(to); }
    if (res.status === 404) return false;
    if (!res.ok) throw new DataError(`The assembly API answered ${res.status} ${res.statusText || ''}`.trim(), { status: res.status });
    return true;
  }

  /** Recorder hook in API mode: send the run (throttled; immediately on start / complete / abandon). */
  pusher({ minIntervalMs = 15000 } = {}) {
    if (this.mode !== 'api') return null;
    let last = 0, pending = null, busy = false;
    const forgotten = new Set();                    // v2.9: runs deleted in the dashboard are never sent again
    const send = async (run) => {
      if (forgotten.has(run.id)) return;
      busy = true;
      try {
        const res = await this.fetch(`${this.base}/api/assemblies/${encodeURIComponent(run.id)}`, {
          method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(run), credentials: 'omit' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        last = Date.now();
      } catch (err) {
        console.warn('[runs] could not send the run to the API (kept on this device, sent again with the next update):', err && err.message);
        pending = pending || run;
      } finally { busy = false; }
      if (pending && pending !== run) { const p = pending; pending = null; send(p); }
    };
    const push = (run, force) => {
      if (forgotten.has(run.id)) return;
      if (busy) { pending = run; return; }
      if (force || Date.now() - last >= minIntervalMs) { pending = null; send(run); } else pending = run;
    };
    push.forget = (id) => { forgotten.add(id); if (pending && pending.id === id) pending = null; };
    return push;
  }
}

export class DataError extends Error {
  constructor(message, info = {}) { super(message); this.name = 'DataError'; this.info = info; }
}
