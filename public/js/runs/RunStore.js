/**
 * RunStore (v2.7) — assembly run records on this device (IndexedDB "mf550-assembly-runs", store "runs", key "id").
 *
 * Records are the RunRecorder's run objects (schema RUN_SCHEMA in analytics.js). Where IndexedDB is unavailable
 * (some private-browsing modes) the store keeps the records in memory for this page only and reports
 * `persistent = false`, so the interface can say that the times are not kept.
 */
const DB = 'mf550-assembly-runs';
const STORE = 'runs';

export class RunStore {
  constructor({ name = DB } = {}) {
    this.name = name;
    this.db = null;
    this.mem = null;                 // fallback: Map id -> run
    this.persistent = false;
  }

  async open() {
    if (this.db || this.mem) return this.persistent;
    try {
      if (!('indexedDB' in globalThis)) throw new Error('IndexedDB not available');
      this.db = await new Promise((resolve, reject) => {
        const req = indexedDB.open(this.name, 1);
        req.onupgradeneeded = () => {
          const os = req.result.createObjectStore(STORE, { keyPath: 'id' });
          os.createIndex('status', 'status');
          os.createIndex('started_at', 'started_at');
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
        req.onblocked = () => reject(new Error('IndexedDB blocked'));
      });
      this.persistent = true;
    } catch (err) {
      console.warn('[runs] IndexedDB unavailable — run times are kept for this page only:', err && err.message);
      this.mem = new Map();
      this.persistent = false;
    }
    return this.persistent;
  }

  #tx(mode, fn) {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(STORE, mode);
      const out = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(out && 'result' in out ? out.result : undefined);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }

  async put(run) {
    await this.open();
    const copy = JSON.parse(JSON.stringify(run));
    if (this.mem) { this.mem.set(copy.id, copy); return; }
    await this.#tx('readwrite', (os) => os.put(copy));
  }

  async get(id) {
    await this.open();
    if (this.mem) { const r = this.mem.get(id); return r ? JSON.parse(JSON.stringify(r)) : null; }
    return (await this.#tx('readonly', (os) => os.get(id))) || null;
  }

  /** v2.9: delete ONE record by id (the dashboard's Delete unit). Resolves true when the record existed. */
  async delete(id) {
    await this.open();
    if (this.mem) return this.mem.delete(id);
    const had = !!(await this.get(id));
    await this.#tx('readwrite', (os) => os.delete(id));
    return had;
  }

  async all() {
    await this.open();
    if (this.mem) return [...this.mem.values()].map((r) => JSON.parse(JSON.stringify(r)));
    return (await this.#tx('readonly', (os) => os.getAll())) || [];
  }
}
