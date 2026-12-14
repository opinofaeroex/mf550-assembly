/**
 * UnitSequencer — navigation + timeline of the unit-installation tutorial (v2.0).
 *
 * Same interface and events as scene/Sequencer.js (so the step card, BOM, narration,
 * gestures, camera, AR overlay and benchmark work unchanged):
 *   positions  ASSEMBLED (-2) completed unit · EXPLODED (-1) components at their starting
 *              points · 0 … N-1 installation steps
 *   events     'change' · 'stepstart' · 'animstate' · 'idle' · 'loop'
 *
 * A step plays its timeline once (animating = true), then repeats it after a short hold for
 * as long as the operator stays on the step (looping). Navigation is manual only: the end of
 * a step never advances the sequence. Each repeat replays the SAME objects from their starting
 * poses — nothing is duplicated, and the end pose of every motion is the CAD position.
 *
 * v2.4: after the FINAL step has played to its end (and its hold, and `canRestart()` — e.g. the narration has
 * finished), the tutorial restarts by itself: back to the starting position (overview), same reset as a manual
 * Restart (positions, effects, camera, progress, navigation). Event 'autorestart' just before.
 */
import { ASSEMBLED, EXPLODED } from '../scene/Sequencer.js';
import { LOOP } from './standards.js';

export class UnitSequencer extends EventTarget {
  constructor(model, rig, opts = {}) {
    super();
    this.model = model;
    this.rig = rig;
    this.N = model.stepCount;
    this.pos = ASSEMBLED;
    this.speed = 1;
    this.t = 0;
    this.hold = opts.hold ?? LOOP.hold;
    this.loop = opts.loop !== false;
    this.autoRestart = opts.autoRestart !== false;   // v2.4
    this.canRestart = opts.canRestart || (() => true);
    this.animating = false;
    this.looping = false;
    this.loopCount = 0;
    this.queue = [];                    // kept for API compatibility (isIdle)
    this.paused = false;                // v2.9: playback paused (Pause button, Space, palm-up gesture)
  }

  /**
   * v2.9 — pause / resume the step playback at the exact current time: the step clock stops, so every part, tool and
   * effect (rig tracks), the per-operation camera shots (they follow the clock) and the x-ray / inspection phases stay
   * where they are; resume continues from the same time. Navigation (goTo) always plays the new position.
   */
  pause() { if (!this.paused && this.isStep) { this.paused = true; this.#emit('pausestate'); } return this.paused; }
  resume() { if (this.paused) { this.paused = false; this.#emit('pausestate'); } return !this.paused; }

  get first() { return ASSEMBLED; }
  get last() { return this.N - 1; }
  get isStep() { return this.pos >= 0 && this.pos < this.N; }
  get isIdle() { return !this.animating; }
  get canPrev() { return this.pos > this.first; }
  get canNext() { return this.pos < this.last; }
  get duration() { return this.isStep ? this.model.steps[this.pos].duration : 0; }
  /** v4.0: playback rate of the current step (step clock per real second at speed 1). */
  get rate() { return this.isStep ? this.model.steps[this.pos].rate || 1 : 1; }
  /** v4.0: real seconds one pass of the current step takes at speed 1. */
  get realDuration() { return this.duration / this.rate; }

  goTo(pos, { animate = true } = {}) {
    pos = Math.max(this.first, Math.min(this.last, Math.round(pos)));
    this.pos = pos;
    if (this.paused) { this.paused = false; this.#emit('pausestate'); }
    this.looping = false;
    this.loopCount = 0;
    this.rig.setPosition(pos);
    this.t = this.isStep && !animate ? this.duration : 0;
    if (this.isStep) this.rig.apply(pos, this.t);
    this.#setAnimating(this.isStep && animate);
    this.#emit('change');
    this.#emit('stepstart');
    if (this.isStep && !animate) this.#emit('idle');
  }

  next() { if (this.canNext) this.goTo(this.pos + 1); return this.canNext; }
  prev() { if (this.canPrev) this.goTo(this.pos - 1); return this.canPrev; }
  restart() { this.goTo(ASSEMBLED); }
  replay() { this.goTo(this.pos); }

  update(dt) {
    if (!this.isStep || this.paused) return;
    const dur = this.duration;
    this.t += dt * this.speed * this.rate;      // v4.0: a step may play faster than real time (assembly.json steps[].rate, step 15: 2x)
    if (this.t >= dur && this.animating) {
      this.#setAnimating(false);
      this.#emit('idle');                         // never advances: navigation is manual
    }
    if (this.autoRestart && this.pos === this.last && this.t >= dur + this.hold) {
      if (this.canRestart()) {
        this.#emit('autorestart');                // v2.4: the final step has finished — start the process again
        this.goTo(this.first);
        return;
      }
      this.rig.apply(this.pos, dur);              // hold the finished final step (no loop) until the narration ends
      return;
    }
    if (this.loop && this.t >= dur + this.hold) {
      this.t = 0;                                 // repeat this step only, from the starting poses
      this.looping = true;
      this.loopCount++;
      this.#emit('loop');
    }
    this.rig.apply(this.pos, Math.min(this.t, dur));
  }

  progress() { return (this.pos - this.first) / (this.last - this.first); }

  #setAnimating(v) {
    if (this.animating === v) return;
    this.animating = v;
    this.#emit('animstate');
  }

  #emit(type) { this.dispatchEvent(new Event(type)); }
}

export { ASSEMBLED, EXPLODED };
