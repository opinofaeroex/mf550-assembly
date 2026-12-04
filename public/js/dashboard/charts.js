/**
 * Dashboard charts (v2.8) — plain SVG, no library. Marks follow the dataviz rules: bars <= 18 px with a 2 px surface
 * gap between adjacent bars and a 4 px rounded data end anchored to the baseline, 2 px lines, markers >= 8 px with a
 * 2 px surface ring, hairline solid grid, ONE y axis per plot (two measures = two plots on a shared x axis, never a
 * dual-axis chart), text in text inks (never the series colour), a legend for every multi-series chart, tooltips that
 * enhance (every value is also in the data-table twin), labels inserted with textContent.
 *
 * Durations arrive in SECONDS (the canonical unit of analytics.js) and are shown in MINUTES (one decimal); scales
 * work on minutes = seconds / 60, never on rounded values.
 *
 * Colour: the validated categorical order (8 slots, dark steps validated on the panel surface #151c24 —
 * scripts/validate_palette.js, all checks pass). In STEP DURATION BY UNIT a unit keeps its slot (and colour) while it
 * is shown: hiding or adding another unit never repaints it. At most 8 units at once (the palette's ceiling).
 */
export const UNIT_COLOURS = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];
export const MAX_UNITS = UNIT_COLOURS.length;
export const DUR_COLOUR = '#338ced';      // minutes per unit (single series)
export const COUNT_COLOUR = '#00a888';    // units completed per day (single series)
export const TARGET_COLOUR = '#d28e05';   // the overall target cycle time (dashed reference line)
const SVGNS = 'http://www.w3.org/2000/svg';
const SURFACE = '#151c24';

import { clock } from '../runs/analytics.js';

const minNum = (sec) => (sec / 60).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
/** v2.9: spoken form of a duration for screen readers ("1 min 15 s"); the visible form is clock() "1:15". */
export const spokenDur = (sec) => { const t = Math.round(Math.abs(sec)), m = Math.floor(t / 60), x = t % 60;
  return `${sec < 0 ? 'minus ' : ''}${m ? `${m} min` : ''}${m && x ? ' ' : ''}${x || !m ? `${x} s` : ''}`; };
/** seconds → "12.5 min" (display only; one decimal). */
export const fmtMin = (sec) => `${minNum(sec)} min`;
/** signed seconds → "+3.5 min" / "−1.0 min" / "±0.0 min". */
export const fmtMinSigned = (sec) => `${sec > 0 ? '+' : sec < 0 ? '−' : '±'}${minNum(Math.abs(sec))} min`;

function el(tag, attrs = {}, parent = null, text = null) {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) e.setAttribute(k, String(v));
  if (text !== null) e.textContent = text;
  if (parent) parent.appendChild(e);
  return e;
}

/** Clean axis ticks from 0 to >= max (1 / 2 / 2.5 / 5 x 10^k). */
export function ticks(max, n = 4) {
  if (!(max > 0)) return [0, 1];
  const raw = max / n, p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw);
  const out = [];
  for (let v = 0; v <= max + step * 0.999; v += step) out.push(Math.round(v * 1000) / 1000);
  return out;
}
/** Whole-number ticks for counts (units per day): 0 … ≥ max, at most 5 ticks. */
export function intTicks(max) {
  const step = max <= 4 ? 1 : Math.ceil(max / 4);
  const out = [];
  for (let v = 0; v < max + step; v += step) out.push(v);
  return out;
}
const tickText = (v) => v.toLocaleString('en-US', { maximumFractionDigits: 1 });

function state(host, text) {
  host.replaceChildren();
  const p = document.createElement('p'); p.className = 'dstate'; p.textContent = text; host.appendChild(p);
}

/** Tooltip helper: rows = [{ value, label, colour, kind:'rect'|'line' }], title = small header. */
export function makeTip(node) {
  return {
    show(ev, title, rows) {
      node.replaceChildren();
      if (title) { const t = document.createElement('div'); t.className = 'tt'; t.textContent = title; node.appendChild(t); }
      for (const r of rows) {
        const row = document.createElement('div'); row.className = 'tr';
        if (r.colour) { const k = document.createElement('i'); k.className = 'tk'; k.style.background = r.colour; if (r.kind === 'rect') { k.style.height = '10px'; k.style.width = '10px'; } row.appendChild(k); }
        const v = document.createElement('span'); v.className = 'tv'; v.textContent = r.value; row.appendChild(v);
        if (r.label) { const l = document.createElement('span'); l.textContent = r.label; row.appendChild(l); }
        node.appendChild(row);
      }
      node.hidden = false;
      const x = ev.clientX ?? 0, y = ev.clientY ?? 0, w = node.offsetWidth, h = node.offsetHeight;
      node.style.left = `${Math.min(window.innerWidth - w - 8, x + 14)}px`;
      node.style.top = `${Math.max(8, y - h - 12)}px`;
    },
    hide() { node.hidden = true; },
  };
}

/** Bar path with a 4 px rounded data end (top) anchored square on the baseline. */
function barPath(x, yTop, w, yBase) {
  const h = yBase - yTop;
  if (h <= 0.5) return '';
  const r = Math.min(4, w / 2, h);
  return `M${x} ${yBase} V${yTop + r} Q${x} ${yTop} ${x + r} ${yTop} H${x + w - r} Q${x + w} ${yTop} ${x + w} ${yTop + r} V${yBase} Z`;
}

function yAxis(svg, { T, y, padL, x2, title, plotTop, plotH }) {
  const grid = el('g', { class: 'grid' }, svg), axis = el('g', { class: 'axis' }, svg);
  for (const v of T) {
    el('line', { x1: padL, x2, y1: y(v), y2: y(v) }, grid);
    el('text', { x: padL - 8, y: y(v) + 4, 'text-anchor': 'end' }, axis, tickText(v));
  }
  const cy = plotTop + plotH / 2;
  el('text', { x: 12, y: cy, transform: `rotate(-90 12 ${cy})`, 'text-anchor': 'middle' }, axis, title);
  return axis;
}

/**
 * STEP DURATION BY UNIT — grouped bars: one group per workflow step (in workflow order), one bar per shown unit
 * (completed run, chronological), height = the step's actual minutes in that unit. A missing measurement draws no bar
 * (the tooltip says so). A short dashed line marks the step's planned time (v2.9 cycle plan). Hover a step: every shown unit
 * at that step; click a bar: select that unit.
 */
export function stepUnitBars(host, { units, steps, selectedId, onSelect, tip, emptyText }) {
  if (!units.length) { state(host, emptyText); return; }
  if (!steps.length) { state(host, 'No step in this view.'); return; }
  const n = units.length;
  const vals = units.flatMap((u) => steps.map((s) => u.byStep.get(s.step_number))).filter((v) => v !== null && v !== undefined);
  const tg = steps.map((s) => s.target_duration_sec).filter((v) => v !== null && v !== undefined);
  const T = ticks(Math.max(0, ...vals, ...tg) / 60);
  const H = 320, padL = 52, padR = 12, padT = 12, padB = 30, plotH = H - padT - padB;
  const avail = Math.max(280, host.clientWidth - 24);
  const fitGroup = (avail - padL - padR) / steps.length;
  let bw = Math.max(4, Math.min(18, (fitGroup - 8) / n - 2));
  const groupW = Math.max(fitGroup, 8 + n * (bw + 2));
  bw = Math.min(18, (groupW - 8) / n - 2);
  const W = Math.max(avail, padL + padR + groupW * steps.length);
  const y = (sec) => padT + plotH - ((sec / 60) / T.at(-1)) * plotH;
  const yBase = padT + plotH;
  const svg = el('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img',
    'aria-label': `Grouped bars: actual minutes per step for ${n} unit(s) over ${steps.length} step(s)` });
  yAxis(svg, { T, y: (m) => padT + plotH - (m / T.at(-1)) * plotH, padL, x2: W - padR, title: 'Minutes per step', plotTop: padT, plotH });
  const axis = svg.querySelector('.axis');
  const every = Math.max(1, Math.ceil(22 / groupW));
  const cross = el('rect', { class: 'gband', y: padT, height: plotH, width: groupW, x: padL, visibility: 'hidden' }, svg);
  steps.forEach((s, i) => {
    const gx = padL + groupW * i, inner = n * (bw + 2) - 2, x0 = gx + (groupW - inner) / 2;
    const g = el('g', { class: 'sgroup', 'data-step': s.step_number }, svg);
    units.forEach((u, k) => {
      const v = u.byStep.get(s.step_number);
      if (v === null || v === undefined || v <= 0) return;
      const d = barPath(x0 + k * (bw + 2), y(v), bw, yBase);
      if (!d) return;
      const b = el('path', { class: 'ubar' + (u.id === selectedId ? ' is-sel' : ''), d, fill: u.colour, 'data-run': u.id,
        tabindex: 0, role: 'button', 'aria-label': `${u.label}, step ${s.step_number} ${s.step_name}: ${spokenDur(v)}. Select this unit.` }, g);
      b.addEventListener('click', (ev) => { ev.stopPropagation(); onSelect(u.id); });
      b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(u.id); } });
      b.addEventListener('focus', () => { const r = b.getBoundingClientRect(); describe({ clientX: r.right, clientY: r.top + 10 }); });
      b.addEventListener('blur', () => tip.hide());
    });
    const t = s.target_duration_sec;
    if (t !== null && t !== undefined) el('line', { class: 'tline', x1: x0 - 3, x2: x0 + inner + 3, y1: y(t), y2: y(t), stroke: TARGET_COLOUR }, g);
    if (i % every === 0) el('text', { x: gx + groupW / 2, y: yBase + 16, 'text-anchor': 'middle' }, axis, String(s.step_number).padStart(2, '0'));
    const describe = (ev) => {
      cross.setAttribute('x', gx); cross.setAttribute('visibility', 'visible');
      const rows = units.map((u) => {
        const v = u.byStep.get(s.step_number);
        return { value: v === null || v === undefined ? 'no measurement' : clock(v), label: u.label, colour: u.colour, kind: 'rect' };
      });
      rows.push({ value: t !== null && t !== undefined ? clock(t) : 'not set', label: 'planned' });
      tip.show(ev, `Step ${s.step_number} · ${s.step_name}`, rows);
    };
    const hit = el('rect', { class: 'hit', x: gx, y: padT, width: groupW, height: plotH, fill: 'transparent' }, g);
    g.insertBefore(hit, g.firstChild);
    g.addEventListener('pointermove', describe);
    g.addEventListener('pointerleave', () => { cross.setAttribute('visibility', 'hidden'); tip.hide(); });
  });
  el('line', { class: 'base', x1: padL, x2: W - padR, y1: yBase, y2: yBase }, svg);
  el('text', { class: 'axis-note', x: W - padR, y: H - 4, 'text-anchor': 'end' }, svg, 'Step');
  host.replaceChildren(svg);
}

/**
 * UNITS DEVELOPED VS TIME PER UNIT — two plots on ONE shared date axis (no dual y axis):
 *   top     minutes per unit: one dot per completed unit on its completion day, the overall target cycle time as a
 *           dashed reference line;
 *   bottom  units completed per day: one bar per day (days without production stay empty at zero).
 * Hover a day: both plots, every unit of that day; click a dot: select that unit.
 */
export function unitsVsTime(host, { days, target, selectedId, onSelect, tip, emptyText }) {
  if (!days.some((d) => d.units.length)) { state(host, emptyText); return; }
  const durs = days.flatMap((d) => d.units.map((u) => u.total_sec));
  const T1 = ticks(Math.max(0, ...durs, target || 0) / 60);
  const T2 = intTicks(Math.max(1, ...days.map((d) => d.units.length)));
  const padL = 52, padR = 74, padT = 12, h1 = 190, gap = 34, h2 = 96, padB = 30;
  const H = padT + h1 + gap + h2 + padB;
  const avail = Math.max(280, host.clientWidth - 24);
  const slot = Math.max(14, (avail - padL - padR) / days.length);          // the days fill the width; scroll past ~90 days
  const W = Math.max(avail, padL + padR + slot * days.length);
  const x = (i) => padL + slot * (i + 0.5);
  const y1 = (m) => padT + h1 - (m / T1.at(-1)) * h1;
  const top2 = padT + h1 + gap, y2 = (c) => top2 + h2 - (c / T2.at(-1)) * h2;
  const svg = el('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img',
    'aria-label': `Minutes per completed unit and units completed per day over ${days.length} day(s)` });
  yAxis(svg, { T: T1, y: y1, padL, x2: W - padR, title: 'Minutes per unit', plotTop: padT, plotH: h1 });
  yAxis(svg, { T: T2, y: y2, padL, x2: W - padR, title: 'Units / day', plotTop: top2, plotH: h2 });
  const axis = svg.querySelectorAll('.axis')[1];
  el('line', { class: 'base', x1: padL, x2: W - padR, y1: padT + h1, y2: padT + h1 }, svg);
  el('line', { class: 'base', x1: padL, x2: W - padR, y1: top2 + h2, y2: top2 + h2 }, svg);
  const band = el('rect', { class: 'gband', y: padT, height: top2 + h2 - padT, width: slot, x: padL, visibility: 'hidden' }, svg);
  if (target) {
    const ty = y1(target / 60);
    el('line', { class: 'tline', x1: padL, x2: W - padR, y1: ty, y2: ty, stroke: TARGET_COLOUR }, svg);
    el('text', { class: 'lbl-strong', x: W - padR + 6, y: ty + 4 }, svg, `Target ${clock(target)}`);
  }
  const every = Math.max(1, Math.ceil(44 / slot));
  const bw = Math.min(18, slot * 0.6);
  days.forEach((d, i) => {
    const cx = x(i);
    if (d.units.length) el('path', { class: 'cbar', d: barPath(cx - bw / 2, y2(d.units.length), bw, top2 + h2), fill: COUNT_COLOUR }, svg);
    if (i % every === 0) el('text', { x: cx, y: top2 + h2 + 16, 'text-anchor': 'middle' }, axis, d.date.slice(5));
    const k = d.units.length, spread = Math.min(slot * 0.6, 10 * (k - 1));
    d.units.forEach((u, j) => {
      const ux = k > 1 ? cx - spread / 2 + (spread * j) / (k - 1) : cx;
      const dot = el('circle', { class: 'udot' + (u.id === selectedId ? ' is-sel' : ''), cx: ux, cy: y1(u.total_sec / 60), r: u.id === selectedId ? 6 : 4.5,
        fill: DUR_COLOUR, stroke: SURFACE, 'stroke-width': 2, tabindex: 0, role: 'button', 'data-run': u.id,
        'aria-label': `${u.label}, completed ${d.date}: ${spokenDur(u.total_sec)}. Select this unit.` }, svg);
      dot.addEventListener('click', () => onSelect(u.id));
      dot.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(u.id); } });
    });
  });
  // one hover layer for both plots: the day under the pointer (dots stay clickable above it)
  const hit = el('rect', { x: padL, y: padT, width: W - padL - padR, height: top2 + h2 - padT, fill: 'transparent' }, svg);
  svg.insertBefore(hit, band.nextSibling);
  const show = (ev) => {
    const px = ev.clientX - svg.getBoundingClientRect().left;
    const i = Math.max(0, Math.min(days.length - 1, Math.floor((px - padL) / slot)));
    const d = days[i];
    band.setAttribute('x', padL + slot * i); band.setAttribute('visibility', 'visible');
    const rows = [{ value: `${d.units.length}`, label: `unit${d.units.length === 1 ? '' : 's'} completed`, colour: COUNT_COLOUR, kind: 'rect' }];
    for (const u of d.units) rows.push({ value: clock(u.total_sec), label: u.label, colour: DUR_COLOUR });
    if (d.units.length > 1) rows.push({ value: clock(d.units.reduce((a, u) => a + u.total_sec, 0) / d.units.length), label: 'average that day' });
    if (target) rows.push({ value: clock(target), label: 'target cycle time', colour: TARGET_COLOUR, kind: 'line' });
    tip.show(ev, d.date, rows);
  };
  svg.addEventListener('pointermove', show);
  svg.addEventListener('pointerleave', () => { band.setAttribute('visibility', 'hidden'); tip.hide(); });
  host.replaceChildren(svg);
}

export const PLAN_COLOURS = Object.freeze({
  planDone: '#5b6b7c', planTodo: '#323e4b',          // the plan lane: neutral (completed part lighter)
  within: DUR_COLOUR, over: '#ff7a1a',                // actual lane: within the planned time / over it (+ ▲ in the tooltip)
  current: '#ff7a1a',                                 // outline of the step in progress (the app's current-step colour)
});

/**
 * v2.9 CYCLE PLAN VS ACTUAL — one unit on a time axis from 0 to the cycle target (further when the unit runs over):
 *   Plan    the planned time of every step end to end (the whole lane = the cycle plan, e.g. 45:00); the part of the
 *           plan already completed is lighter, the step in progress outlined;
 *   Actual  the recorded time of every step of the unit end to end, in step order: blue within the step's planned
 *           time, orange over it; the step in progress is striped (still counting).
 * A dashed line marks the cycle target. Hover a segment: the step's planned and actual time.
 * plan:   [{ step_number, step_name, planned_sec }]          (workflow order; empty = no plan)
 * actual: [{ step_number, step_name, sec, planned_sec, live, done }]   (steps with recorded time)
 */
export function planTimeline(host, { plan, actual = [], cycle, currentStep = null, tip, label = '' }) {
  if (!plan.length || !cycle) { state(host, 'No cycle plan: planned step times are not set.'); return; }
  const elapsed = actual.reduce((a, r) => a + r.sec, 0);
  const span = Math.max(cycle, elapsed);
  const avail = Math.max(300, host.clientWidth - 24);
  const padL = 62, padR = 70, padT = 10, laneH = 20, laneGap = 12, axisH = 26;
  const W = avail, H = padT + laneH * 2 + laneGap + axisH;
  const x = (sec) => padL + (sec / span) * (W - padL - padR);
  const y1 = padT, y2 = padT + laneH + laneGap;
  const svg = el('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img',
    'aria-label': `Cycle plan ${spokenDur(cycle)} over ${plan.length} steps${actual.length ? `; ${label || 'this unit'}: ${spokenDur(elapsed)} recorded` : ''}` });
  const defs = el('defs', {}, svg);
  const pat = el('pattern', { id: 'plan-live', width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, defs);
  el('rect', { width: 6, height: 6, fill: PLAN_COLOURS.within, opacity: 0.35 }, pat);
  el('rect', { width: 3, height: 6, fill: PLAN_COLOURS.within }, pat);
  const axis = el('g', { class: 'axis' }, svg), grid = el('g', { class: 'grid' }, svg);
  const T = ticks(span / 60, Math.max(3, Math.min(9, Math.floor((W - padL - padR) / 90))));
  for (const m of T) {
    if (m * 60 > span + 1e-6) continue;
    el('line', { x1: x(m * 60), x2: x(m * 60), y1: padT - 2, y2: y2 + laneH + 4 }, grid);
    el('text', { x: x(m * 60), y: H - 8, 'text-anchor': 'middle' }, axis, clock(m * 60));
  }
  el('text', { x: padL - 10, y: y1 + 14, 'text-anchor': 'end' }, axis, 'Plan');
  el('text', { x: padL - 10, y: y2 + 14, 'text-anchor': 'end' }, axis, 'Actual');
  const segs = el('g', {}, svg);
  const describe = (ev, r) => {
    const rows = [{ value: clock(r.planned_sec), label: 'planned', colour: PLAN_COLOURS.planDone, kind: 'rect' }];
    const a = actual.find((q) => q.step_number === r.step_number);
    if (a) {
      const over = a.planned_sec !== null && a.planned_sec !== undefined && a.sec > a.planned_sec;
      rows.push({ value: clock(a.sec), label: a.live ? 'so far (in progress)' : a.done ? 'actual' : 'recorded (not completed)',
        colour: over ? PLAN_COLOURS.over : PLAN_COLOURS.within, kind: 'rect' });
      if (a.planned_sec !== null && a.planned_sec !== undefined) rows.push({ value: clock(a.sec - a.planned_sec, { signed: true }), label: over ? '▲ over the planned time' : 'within the planned time' });
    } else rows.push({ value: '—', label: 'no time recorded' });
    tip.show(ev, `Step ${r.step_number} · ${r.step_name}`, rows);
  };
  let t = 0;
  const doneSet = new Set(actual.filter((a) => a.done).map((a) => a.step_number));
  for (const r of plan) {
    const x0 = x(t), x1 = x(t + r.planned_sec);
    const cur = r.step_number === currentStep;
    const g = el('g', { class: 'pseg', 'data-step': r.step_number }, segs);
    el('rect', { x: x0 + 1, y: y1, width: Math.max(1, x1 - x0 - 2), height: laneH, rx: 2,
      fill: doneSet.has(r.step_number) ? PLAN_COLOURS.planDone : PLAN_COLOURS.planTodo,
      stroke: cur ? PLAN_COLOURS.current : 'none', 'stroke-width': cur ? 2 : 0 }, g);
    g.addEventListener('pointermove', (ev) => describe(ev, r));
    g.addEventListener('pointerleave', () => tip.hide());
    t += r.planned_sec;
  }
  el('text', { class: 'lbl-strong', x: x(t) + 8, y: y1 + 14 }, svg, clock(t));
  let u = 0;
  for (const a of actual) {
    const x0 = x(u), x1 = x(u + a.sec);
    const over = a.planned_sec !== null && a.planned_sec !== undefined && a.sec > a.planned_sec;
    const g = el('g', { class: 'aseg' + (a.live ? ' is-live' : ''), 'data-step': a.step_number }, segs);
    el('rect', { x: x0 + 1, y: y2, width: Math.max(1, x1 - x0 - 2), height: laneH, rx: 2,
      fill: a.live ? 'url(#plan-live)' : over ? PLAN_COLOURS.over : PLAN_COLOURS.within, opacity: a.done || a.live ? 1 : 0.55 }, g);
    const r = plan.find((p) => p.step_number === a.step_number) || { step_number: a.step_number, step_name: a.step_name, planned_sec: a.planned_sec };
    g.addEventListener('pointermove', (ev) => describe(ev, r));
    g.addEventListener('pointerleave', () => tip.hide());
    u += a.sec;
  }
  if (actual.length) el('text', { class: 'lbl-strong', x: x(u) + 8, y: y2 + 14 }, svg, clock(u));
  const tx = x(cycle);
  el('line', { class: 'tline', x1: tx, x2: tx, y1: padT - 4, y2: y2 + laneH + 4, stroke: TARGET_COLOUR }, svg);
  host.replaceChildren(svg);
}
