/**
 * GestureTrigger — turns per-frame gesture observations into single navigation events.
 *
 * v2.0: time-based recognition with temporal smoothing (faster, same at 8, 15 or 30 Hz):
 *
 *   evidence  e.up / e.down / e.none: exponential moving averages (time constant tauMs) of the
 *             per-frame observation, weighted by its confidence (hand score × thumb verticality);
 *             observations below minConfidence count as neutral
 *   arm       a gesture is a candidate while its evidence ≥ fireLevel AND leads both the other
 *             gesture and neutral by ≥ margin (thumbs-up vs thumbs-down never mix)
 *   FIRE      once the candidate has led for ≥ minHoldMs and was seen in ≥ minFrames frames
 *             (a single-frame blip can never fire) — ≈ 0.25 s instead of 5 frames (0.33 s at
 *             15 Hz, 0.63 s at 8 Hz before)
 *   re-arm    only after the hand returns to neutral (e.none ≥ neutralLevel) for ≥ neutralMs and
 *             cooldownMs has passed: holding a gesture never repeats it
 *
 * v2.8: three gestures — 'up' (next), 'down' (previous), 'point' (☝ replay the step animation) — on the same rules;
 * each gesture must lead every other gesture and neutral; `holdMs` can ask a longer hold for one gesture (☝: 0.4 s,
 * a deliberate pose). One trigger serves BOTH hands (the controller feeds it one observation per frame), so a
 * gesture shown with two hands at once still fires once.
 *
 * v4.2 ✋ palm (pause / resume, toggles): a 0.4 s hold (it fires in about half a second, under 1 s); after it fired it re-arms
 * only once the hand has left the gesture for `rearmMs.palm` (0.45 s of neutral / no hand) — a palm kept up never toggles
 * again, and a short loss of the landmarks (the tracker drops a few frames) neither fires nor re-arms it.
 * v4.4: the ✋ hold is halved, 0.4 s → 0.2 s (pause / resume answers in about a third of a second: measured 0.37 / 0.33 / 0.38 s
 * at 30 / 15 / 8 Hz, from 0.57 / 0.53 / 0.63 s); the evidence must still rise above fireLevel and lead every other gesture
 * and neutral by `margin`, in ≥ minFrames frames, so a passing hand or a thumb gesture never toggles; the re-arm is unchanged.
 *
 * Pure and clock-agnostic (`t` in ms), so it is unit-tested without a camera.
 */
export const GESTURES = ['up', 'down', 'point', 'palm'];   // v2.9 / v4.2: ✋ open palm = pause / resume
export const DEFAULT_TRIGGER = {
  tauMs: 110,          // smoothing time constant of the evidence
  fireLevel: 0.6,      // smoothed evidence needed for a gesture
  margin: 0.3,         // lead over the other gesture and over neutral
  minHoldMs: 120,      // candidate must lead for this long (time-based)
  minFrames: 2,        // …and be observed in at least this many frames
  neutralLevel: 0.6,   // re-arm: neutral evidence above this…
  neutralMs: 250,      // …for this long
  cooldownMs: 600,     // minimum time between two triggers
  minConfidence: 0.5,  // per-frame confidence below this counts as neutral
  holdMs: { point: 400, palm: 200 },   // v2.8/v2.9: per-gesture hold (default minHoldMs); v4.2: ✋ 0.4 s; v4.4: ✋ 0.2 s (−50 %)
  rearmMs: { palm: 450 },              // v4.2: neutral time before a gesture can fire again (default neutralMs)
};

export class GestureTrigger {
  constructor(cfg = {}) {
    // v1.x keys (stableFrames, maxGapFrames, neutralFrames) are ignored: the trigger is time-based now
    this.cfg = { ...DEFAULT_TRIGGER, ...Object.fromEntries(Object.entries(cfg).filter(([k]) => k in DEFAULT_TRIGGER)) };
    this.reset();
  }

  reset() {
    this.state = 'ready';        // 'ready' | 'arming' | 'locked'
    this.e = { up: 0, down: 0, point: 0, palm: 0, none: 1 };
    this.lastT = null;
    this.candidate = null;
    this.since = 0;
    this.frames = 0;
    this.neutralSince = null;
    this.lockedAt = -Infinity;
    this.lastFired = null;
  }

  /**
   * @param {'up'|'down'|'point'|'palm'|'none'|null} obs  the gesture seen this frame (null: no hand in view)
   * @param {number} t     timestamp in ms
   * @param {number} conf  confidence 0..1 of this observation (default 1)
   * @returns {{fire: 'up'|'down'|'point'|'palm'|null, state: string, candidate: string|null, progress: number, evidence: object}}
   */
  update(obs, t, conf = 1) {
    const c = this.cfg;
    let g = GESTURES.includes(obs) ? obs : 'none';
    if (g !== 'none' && conf < c.minConfidence) g = 'none';
    const dt = this.lastT === null ? c.tauMs * 0.7 : Math.max(0, Math.min(500, t - this.lastT));
    this.lastT = t;
    const a = 1 - Math.exp(-dt / c.tauMs);
    const w = g === 'none' ? 1 : Math.min(1, conf);
    const target = { up: 0, down: 0, point: 0, palm: 0, none: 1 - (g === 'none' ? 0 : w) };
    if (g !== 'none') target[g] = w;
    for (const k of [...GESTURES, 'none']) this.e[k] += a * (target[k] - this.e[k]);
    const e = this.e;

    if (this.state === 'locked') {
      if (e.none >= c.neutralLevel) {
        if (this.neutralSince === null) this.neutralSince = t;
        const rearm = (c.rearmMs && c.rearmMs[this.lastFired]) || c.neutralMs;
        if (t - this.neutralSince >= rearm && t - this.lockedAt >= c.cooldownMs) {
          this.state = 'ready';
          this.candidate = null;
        }
      } else {
        this.neutralSince = null;
      }
      return this.#out(null, 0);
    }

    const lead = (k) => e[k] - Math.max(e.none, ...GESTURES.filter((x) => x !== k).map((x) => e[x]));
    const best = GESTURES.reduce((a, k) => (e[k] > e[a] ? k : a), GESTURES[0]);
    const hold = (c.holdMs && c.holdMs[best]) || c.minHoldMs;
    const ok = e[best] >= c.fireLevel && lead(best) >= c.margin;
    if (ok) {
      if (this.candidate !== best) { this.candidate = best; this.since = t; this.frames = 0; }
      if (g === best) this.frames++;
      this.state = 'arming';
      if (t - this.since >= hold && this.frames >= c.minFrames) {
        this.state = 'locked';
        this.lockedAt = t;
        this.neutralSince = null;
        this.lastFired = best;
        this.candidate = null;
        return this.#out(best, 1);
      }
      return this.#out(null, Math.min(1, (t - this.since) / hold));
    }
    // not (or no longer) leading: keep a candidate briefly through a one-frame dip, else drop it
    if (this.candidate && e[this.candidate] < c.fireLevel * 0.75) this.candidate = null;
    this.state = this.candidate ? 'arming' : 'ready';
    const holdC = this.candidate ? (c.holdMs && c.holdMs[this.candidate]) || c.minHoldMs : c.minHoldMs;
    return this.#out(null, this.candidate ? Math.min(1, (t - this.since) / holdC) : Math.min(0.5, Math.max(...GESTURES.map((k) => e[k])) / c.fireLevel / 2));
  }

  #out(fire, progress) {
    return { fire, state: this.state, candidate: this.candidate, progress, evidence: { ...this.e } };
  }
}
