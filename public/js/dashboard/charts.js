/**
 * Dashboard charts (v2.7) — plain SVG, no library. Marks follow the dataviz rules: bars <= 24 px with a 2 px surface
 * gap between stacked segments and a 4 px rounded data end, 2 px lines, markers >= 8 px with a 2 px surface ring,
 * hairline solid grid, one y axis, text in text inks (never the series colour), a legend for every multi-series
 * chart, tooltips that enhance (every value is also in the data-table twin), labels inserted with textContent.
 *
 * Colour: one validated categorical hue per PHASE (8 slots, dark steps validated on the panel surface #151c24 —
 * scripts/validate_palette.js, all checks pass), the 9th phase in neutral grey; a step's segments / line keep their
 * phase hue in both charts. Steps of one phase are told apart by the gaps, the tooltip, the legend and (trend) the
 * marker shape and end label.
 */
export const PHASE_COLOURS = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263', '#7f8b99'];
export const MARKERS = ['circle', 'square', 'diamond', 'triangle'];
const SVGNS = 'http://www.w3.org/2000/svg';
const SURFACE = '#151c24';

export const colourOf = (step) => PHASE_COLOURS[Math.max(0, Math.min(PHASE_COLOURS.length - 1, (step.phase || 1) - 1))];
export const fmtS = (x) => `${x.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`;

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

/**
 * BUILD DURATION BY DATE & TIMESTAMP — one stacked bar per completed run (chronological), one segment per step
 * (bottom = step 1), height = the run's measured seconds of the visible steps. Missing measurements draw nothing.
 */
export function stackedBars(host, { runs, steps, hidden, selectedId, onSelect, tip, emptyText }) {
  if (!runs.length) { state(host, emptyText); return; }
  const vis = steps.filter((s) => !hidden.has(s.step_number));
  const tot = (r) => vis.reduce((a, s) => a + (r.byStep.get(s.step_number) ?? 0), 0);
  const max = Math.max(...runs.map(tot), 0);
  const T = ticks(max);
  const H = 300, padL = 52, padR = 12, padT = 12, padB = 44, plotH = H - padT - padB;
  const avail = Math.max(280, host.clientWidth - 24);
  const slot = Math.max(34, Math.min(64, (avail - padL - padR) / runs.length));
  const W = Math.max(avail, padL + padR + slot * runs.length);
  const bw = Math.min(24, slot * 0.62);
  const y = (v) => padT + plotH - (v / T.at(-1)) * plotH;
  const svg = el('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img',
    'aria-label': `Stacked bars: build duration in seconds of ${runs.length} completed run(s), one segment per step` });
  const defs = el('defs', {}, svg);
  const grid = el('g', { class: 'grid' }, svg), axis = el('g', { class: 'axis' }, svg);
  for (const v of T) {
    el('line', { x1: padL, x2: W - padR, y1: y(v), y2: y(v) }, grid);
    el('text', { x: padL - 8, y: y(v) + 4, 'text-anchor': 'end' }, axis, tickText(v));
  }
  el('text', { x: 12, y: padT + plotH / 2, transform: `rotate(-90 12 ${padT + plotH / 2})`, 'text-anchor': 'middle' }, axis, 'Total time (s)');
  const every = Math.max(1, Math.ceil(46 / slot));
  const selShown = runs.some((r) => r.id === selectedId);          // dim the others only when the selected run is a bar
  runs.forEach((r, i) => {
    const cx = padL + slot * (i + 0.5), x0 = cx - bw / 2;
    const g = el('g', { class: 'bar' + (selShown && r.id !== selectedId ? ' is-dim' : ''), tabindex: 0, role: 'button',
      'aria-label': `${r.label}, ${r.when}: ${fmtS(tot(r))}. Select this run.`, 'data-run': r.id }, svg);
    el('rect', { class: 'hit', x: cx - slot / 2 + 1, y: padT, width: slot - 2, height: plotH, fill: 'transparent' }, g);
    const total = tot(r), top = y(total);
    const clip = el('clipPath', { id: `bclip-${i}` }, defs);
    el('rect', { x: x0, y: top, width: bw, height: Math.max(0, y(0) - top) + 4, rx: 4 }, clip);
    const segs = el('g', { 'clip-path': `url(#bclip-${i})` }, g);
    let acc = 0; const parts = [];
    for (const s of vis) {
      const v = r.byStep.get(s.step_number);
      if (v === null || v === undefined || v <= 0) continue;
      const yb = y(acc), yt = y(acc + v), h = yb - yt;
      const gap = h > 10 ? 1 : h > 4 ? 0.5 : 0;                    // surface gap between segments: 2 px, 1 px when they are thin
      el('rect', { x: x0, y: yt + gap, width: bw, height: Math.max(0.6, h - 2 * gap), fill: colourOf(s) }, segs);
      parts.push({ s, v, yt, yb }); acc += v;
    }
    if (r.id === selectedId) el('path', { class: 'sel-mark', d: `M${cx - 5} ${H - 4} L${cx + 5} ${H - 4} L${cx} ${H - 10} Z` }, g);
    if (i % every === 0) {
      el('text', { x: cx, y: padT + plotH + 15, 'text-anchor': 'middle' }, axis, r.dateShort);
      el('text', { x: cx, y: padT + plotH + 29, 'text-anchor': 'middle' }, axis, r.time);
    }
    const missing = steps.filter((s) => r.byStep.get(s.step_number) === null || r.byStep.get(s.step_number) === undefined).length;
    const describe = (ev) => {
      const py = ev.clientY - svg.getBoundingClientRect().top;
      const p = parts.find((q) => py >= q.yt - 1 && py <= q.yb + 1);
      const rows = [];
      if (p) rows.push({ value: fmtS(p.v), label: `Step ${p.s.step_number} · ${p.s.step_name}`, colour: colourOf(p.s), kind: 'rect' });
      rows.push({ value: fmtS(total), label: hidden.size ? 'shown steps' : 'total' });
      if (missing) rows.push({ value: `${missing}`, label: `step${missing > 1 ? 's' : ''} without a measurement` });
      tip.show(ev, `${r.label} · ${r.when}`, rows);
    };
    g.addEventListener('pointermove', describe);
    g.addEventListener('pointerleave', () => tip.hide());
    g.addEventListener('focus', () => { const b = g.getBoundingClientRect(); describe({ clientX: b.right, clientY: b.top + 30 }); });
    g.addEventListener('blur', () => tip.hide());
    g.addEventListener('click', () => onSelect(r.id));
    g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(r.id); } });
  });
  el('line', { class: 'base', x1: padL, x2: W - padR, y1: y(0), y2: y(0) }, svg);
  host.replaceChildren(svg);
}

function marker(parent, shape, x, y, colour) {
  const a = { fill: colour, stroke: SURFACE, 'stroke-width': 2 };
  if (shape === 'square') return el('rect', { x: x - 4, y: y - 4, width: 8, height: 8, rx: 1, ...a }, parent);
  if (shape === 'diamond') return el('path', { d: `M${x} ${y - 5.5} L${x + 5.5} ${y} L${x} ${y + 5.5} L${x - 5.5} ${y} Z`, ...a }, parent);
  if (shape === 'triangle') return el('path', { d: `M${x} ${y - 5.5} L${x + 5.5} ${y + 4.5} L${x - 5.5} ${y + 4.5} Z`, ...a }, parent);
  return el('circle', { cx: x, cy: y, r: 4.5, ...a }, parent);
}

/**
 * STEP TIME TREND ACROSS RUNS — one 2 px line per selected step over the completed runs (chronological), a
 * dashed horizontal line at its target; no point where a run has no valid measurement (the line breaks there).
 * Crosshair + one tooltip with every selected step at that run.
 */
export function trend(host, { runs, steps, selection, tip, emptyText }) {
  const sel = selection.map((x) => ({ ...x, step: steps.find((s) => s.step_number === x.step_number) })).filter((x) => x.step);
  if (!runs.length) { state(host, emptyText); return; }
  if (!sel.length) { state(host, 'Choose a step below to see its time across the runs.'); return; }
  const vals = sel.flatMap((x) => runs.map((r) => r.byStep.get(x.step_number)).filter((v) => v !== null && v !== undefined));
  const tg = sel.map((x) => x.step.target_duration_sec).filter((v) => v !== null && v !== undefined);
  const T = ticks(Math.max(0, ...vals, ...tg));
  const H = 300, padL = 52, padR = 56, padT = 12, padB = 44, plotH = H - padT - padB;
  const avail = Math.max(280, host.clientWidth - 24);
  const gap = Math.max(36, Math.min(120, (avail - padL - padR) / Math.max(1, runs.length)));
  const W = Math.max(avail, padL + padR + gap * runs.length);
  const x = (i) => padL + gap * (i + 0.5), y = (v) => padT + plotH - (v / T.at(-1)) * plotH;
  const svg = el('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img',
    'aria-label': `Lines: seconds per run for ${sel.length} step(s) across ${runs.length} completed run(s); dashed lines are targets` });
  const grid = el('g', { class: 'grid' }, svg), axis = el('g', { class: 'axis' }, svg);
  for (const v of T) { el('line', { x1: padL, x2: W - padR, y1: y(v), y2: y(v) }, grid); el('text', { x: padL - 8, y: y(v) + 4, 'text-anchor': 'end' }, axis, tickText(v)); }
  el('text', { x: 12, y: padT + plotH / 2, transform: `rotate(-90 12 ${padT + plotH / 2})`, 'text-anchor': 'middle' }, axis, 'Step time (s)');
  const every = Math.max(1, Math.ceil(70 / gap));
  runs.forEach((r, i) => { if (i % every === 0) el('text', { x: x(i), y: padT + plotH + 16, 'text-anchor': 'middle' }, axis, r.short); });
  el('line', { class: 'base', x1: padL, x2: W - padR, y1: y(0), y2: y(0) }, svg);
  const ends = [];
  for (const s of sel) {
    const c = colourOf(s.step), t = s.step.target_duration_sec;
    if (t !== null && t !== undefined) {
      el('line', { class: 'tline', x1: padL, x2: W - padR, y1: y(t), y2: y(t), stroke: c }, svg);
    }
    let d = '', pen = false; const pts = [];
    runs.forEach((r, i) => {
      const v = r.byStep.get(s.step_number);
      if (v === null || v === undefined) { pen = false; return; }
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)} `; pen = true; pts.push([i, v]);
    });
    if (d) el('path', { class: 'sline', d, stroke: c }, svg);
    for (const [i, v] of pts) marker(svg, MARKERS[s.slot % MARKERS.length], x(i), y(v), c);
    if (pts.length) ends.push({ y: y(pts.at(-1)[1]), x: x(pts.at(-1)[0]), text: `${s.step_number}` });
  }
  // direct end labels only where they do not collide (the legend and the tooltip carry the rest)
  ends.sort((a, b) => a.y - b.y).forEach((e, k, a) => {
    if (a.some((o, j) => j !== k && Math.abs(o.y - e.y) < 13)) return;
    el('text', { class: 'lbl-strong', x: e.x + 9, y: e.y + 4 }, svg, `S${e.text}`);
  });
  const cross = el('line', { class: 'cross', y1: padT, y2: padT + plotH, x1: padL, x2: padL, visibility: 'hidden' }, svg);
  const hit = el('rect', { x: padL, y: padT, width: W - padL - padR, height: plotH, fill: 'transparent' }, svg);
  hit.addEventListener('pointermove', (ev) => {
    const px = ev.clientX - svg.getBoundingClientRect().left;
    const i = Math.max(0, Math.min(runs.length - 1, Math.round((px - padL) / gap - 0.5)));
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible');
    const r = runs[i];
    tip.show(ev, `${r.label} · ${r.when}`, sel.map((s) => {
      const v = r.byStep.get(s.step_number), t = s.step.target_duration_sec;
      return { value: v === null || v === undefined ? 'no measurement' : fmtS(v), colour: colourOf(s.step), kind: 'line',
        label: `S${s.step_number} ${s.step.step_name}${t !== null && t !== undefined ? ` · target ${fmtS(t)}` : ' · no target'}` };
    }));
  });
  hit.addEventListener('pointerleave', () => { cross.setAttribute('visibility', 'hidden'); tip.hide(); });
  host.replaceChildren(svg);
}
