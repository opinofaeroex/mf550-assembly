import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Shapes — v3.2 geometry, procedural materials and printed artwork of the WORK AREA scene (WorkArea.js).
 *
 * The bench is described in assets/workarea/workarea.json as primitives (pipeline/workarea/build_workarea.py, modelled
 * from the six bench photographs). This module turns one primitive into a mesh:
 *
 *   box / cyl / plane / sphere / torus     the usual shapes; `tex` = procedural surface (plywood, teardrop upright, painted
 *                                          block wall, corrugated board stack, hardboard, concrete), mapped at a fixed
 *                                          texel size in metres (`tex.tile`) so neighbouring boards match
 *   prism / lathe                          an extruded polygon (side profiles: wedges, jaws, rivet-gun body…) / a turned profile
 *                                          (bottles, handles, chucks)
 *   helix / coil / tube                    a straight coil (v3.0), a coil wound along a curved path (the yellow air hose) and a
 *                                          tube along a path (cords, hoses)
 *   bin                                    a hollow louvered stacking bin (side walls sloping to a low front lip) with optional
 *                                          contents
 *   plane + art                            printed matter drawn on a canvas: wordmarks and logos painted on the boards, flags,
 *                                          crate stencils, sheets (table, drawing, list, photo), the calendar, barcode and box
 *                                          labels, label strips, decal sheets, the power-bar face, chargers…
 *
 * Everything is generated at run time (no image files). Materials are shared by key; `merge()` joins the meshes of one
 * object that share a material, so the scene stays at a few hundred draw calls whatever the level of detail.
 */
const TEX_PX = 512;

/* ------------------------------------------------------------------ small helpers */
function rng(seed) {                                   // deterministic (mulberry32): the same board looks the same every visit
  let a = (seed >>> 0) || 1;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const FONTS = {
  sans: 'system-ui, "Segoe UI", Roboto, Arial, sans-serif',
  wide: '"Arial Black", "Segoe UI Black", "Helvetica Neue", Arial, sans-serif',
  cond: '"Arial Narrow", "Roboto Condensed", "Segoe UI", sans-serif',
  hand: '"Segoe Print", "Comic Sans MS", "Bradley Hand", cursive',
  mono: '"Consolas", "Courier New", monospace',
};
function fitText(c, text, maxW, size, font, weight = 700, italic = false) {
  let s = size;
  for (let k = 0; k < 30; k++) { c.font = `${italic ? 'italic ' : ''}${weight} ${s}px ${FONTS[font] || font}`; if (c.measureText(text).width <= maxW || s < 6) break; s *= 0.92; }
  return s;
}

/* ------------------------------------------------------------------ procedural surfaces (tileable) */
function surface(kind, seed = 1, detail = 1) {
  const R = rng(seed * 7919 + kind.length);
  let W = TEX_PX, H = TEX_PX;
  if (kind === 'teardrop') { W = 64; H = 64; }
  if (kind === 'corrugated') { W = 256; H = 64; }
  if (kind === 'plywood') { W = 1024; H = 512; }
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  if (detail < 1 && kind !== 'teardrop') {             // lighter profiles: the same drawing on a smaller canvas
    cv.width = Math.max(64, Math.round(W * detail)); cv.height = Math.max(32, Math.round(H * detail));
    c.scale(cv.width / W, cv.height / H);
  }
  const speckle = (n, a, col) => { c.fillStyle = col; for (let i = 0; i < n; i++) { c.globalAlpha = a * R(); c.fillRect(R() * W, R() * H, 1 + R() * 2, 1 + R() * 2); } c.globalAlpha = 1; };
  switch (kind) {
    case 'plywood': {                                   // face veneer: horizontal grain, cathedral streaks, a few knots
      c.fillStyle = '#d8b582'; c.fillRect(0, 0, W, H);
      for (let i = 0; i < 26; i++) {                    // broad colour bands
        c.fillStyle = R() < 0.5 ? 'rgba(170,120,62,0.10)' : 'rgba(250,225,180,0.12)';
        const y = R() * H, h = 6 + R() * 40; c.fillRect(0, y, W, h); if (y + h > H) c.fillRect(0, y - H, W, h);
      }
      c.lineWidth = 1;
      for (let i = 0; i < 150; i++) {                   // grain lines (wrap vertically)
        const y0 = R() * H, amp = 2 + R() * 10, f = (1 + Math.floor(R() * 3)) * 2 * Math.PI / W, ph = R() * 6.28;
        c.strokeStyle = `rgba(${120 + R() * 40 | 0},${78 + R() * 30 | 0},${40 + R() * 20 | 0},${0.10 + R() * 0.22})`;
        for (const dy of [0, -H, H]) { c.beginPath(); for (let x = 0; x <= W; x += 8) { const y = y0 + dy + amp * Math.sin(x * f + ph); x ? c.lineTo(x, y) : c.moveTo(x, y); } c.stroke(); }
      }
      const knots = 3 + Math.floor(R() * 4);
      for (let i = 0; i < knots; i++) {                 // knots: dark core, rings
        const x = 40 + R() * (W - 80), y = 30 + R() * (H - 60), rx = 5 + R() * 9, ry = rx * (0.45 + R() * 0.3);
        for (let r = 4; r >= 1; r--) { c.fillStyle = `rgba(${105 - r * 8},${62 - r * 4},${28},${0.10 + 0.07 * (4 - r)})`; c.beginPath(); c.ellipse(x, y, rx * r * 0.9, ry * r * 0.9, 0, 0, 6.29); c.fill(); }
        c.fillStyle = 'rgba(70,40,18,0.85)'; c.beginPath(); c.ellipse(x, y, rx * 0.55, ry * 0.55, 0, 0, 6.29); c.fill();
      }
      speckle(1600, 0.25, '#7a5530');
      break;
    }
    case 'hardboard':
      c.fillStyle = '#b58b5c'; c.fillRect(0, 0, W, H); speckle(9000, 0.35, '#7d5a36'); speckle(4000, 0.25, '#d6ae7e'); break;
    case 'concrete':
      c.fillStyle = '#a3a5a4'; c.fillRect(0, 0, W, H); speckle(16000, 0.30, '#6f7273'); speckle(9000, 0.25, '#c9cbca');
      for (let i = 0; i < 8; i++) { c.strokeStyle = 'rgba(90,92,94,.18)'; c.beginPath(); let x = R() * W, y = R() * H; c.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (R() - 0.5) * 80; y += (R() - 0.5) * 80; c.lineTo(x, y); } c.stroke(); }
      break;
    case 'block': {                                      // painted concrete block wall: 4 courses, 2 blocks each, running bond
      c.fillStyle = '#e4e6e5'; c.fillRect(0, 0, W, H); speckle(5000, 0.18, '#a9adad');
      c.fillStyle = '#b9bdbd'; const ch = H / 4;
      for (let r = 0; r < 4; r++) { c.fillRect(0, r * ch, W, 3); const off = (r % 2) * W / 4; for (let k = 0; k < 3; k++) c.fillRect((off + k * W / 2) % W, r * ch, 3, ch); }
      break;
    }
    case 'teardrop': {                                  // pallet-rack upright face: one teardrop slot per 2 in
      c.fillStyle = '#26508f'; c.fillRect(0, 0, W, H);
      c.fillStyle = 'rgba(255,255,255,.06)'; c.fillRect(0, 0, 4, H); c.fillStyle = 'rgba(0,0,0,.18)'; c.fillRect(W - 4, 0, 4, H);
      c.fillStyle = '#0d1522'; c.beginPath(); c.arc(W / 2, H * 0.36, 9, Math.PI, 0); c.lineTo(W / 2 + 4, H * 0.78); c.lineTo(W / 2 - 4, H * 0.78); c.closePath(); c.fill();
      break;
    }
    case 'corrugated': {                                // edge of a stack of flattened corrugated blanks
      c.fillStyle = '#5c432c'; c.fillRect(0, 0, W, H);
      const n = 10, lh = H / n;
      for (let i = 0; i < n; i++) {
        const y = i * lh; c.fillStyle = `rgb(${92 + R() * 22 | 0},${66 + R() * 15 | 0},${44 + R() * 10 | 0})`; c.fillRect(0, y + 1, W, lh - 2);
        c.fillStyle = 'rgba(60,40,22,.55)'; for (let x = 0; x < W; x += 4) c.fillRect(x, y + 2, 2, lh - 4);   // flutes
        c.fillStyle = 'rgba(25,16,8,.8)'; c.fillRect(0, y, W, 2);
      }
      break;
    }
    case 'cardboard':
      c.fillStyle = '#b48c5e'; c.fillRect(0, 0, W, H); speckle(3000, 0.18, '#8a6a44');
      for (let x = 0; x < W; x += 6) { c.fillStyle = 'rgba(120,90,55,.06)'; c.fillRect(x, 0, 2, H); }
      break;
    default:
      c.fillStyle = '#888'; c.fillRect(0, 0, W, H);
  }
  return cv;
}

/* ------------------------------------------------------------------ printed artwork */
const CA_RED = '#d52b1e', US_RED = '#b22234', US_BLUE = '#3c3b6e';
function drawFlagCA(c, x, y, w, h) {
  c.fillStyle = '#fff'; c.fillRect(x, y, w, h); c.fillStyle = CA_RED; c.fillRect(x, y, w / 4, h); c.fillRect(x + w * 3 / 4, y, w / 4, h);
  c.beginPath(); const cx = x + w / 2, cy = y + h / 2, s = h * 0.32;
  c.moveTo(cx, cy - s); c.lineTo(cx + s * 0.35, cy - s * 0.2); c.lineTo(cx + s * 0.9, cy - s * 0.35); c.lineTo(cx + s * 0.6, cy + s * 0.25); c.lineTo(cx + s * 0.1, cy + s * 0.4);
  c.lineTo(cx + s * 0.1, cy + s); c.lineTo(cx - s * 0.1, cy + s); c.lineTo(cx - s * 0.1, cy + s * 0.4); c.lineTo(cx - s * 0.6, cy + s * 0.25); c.lineTo(cx - s * 0.9, cy - s * 0.35); c.lineTo(cx - s * 0.35, cy - s * 0.2);
  c.closePath(); c.fill();
}
function drawFlagUS(c, x, y, w, h) {
  for (let i = 0; i < 13; i++) { c.fillStyle = i % 2 ? '#fff' : US_RED; c.fillRect(x, y + i * h / 13, w, h / 13 + 0.5); }
  c.fillStyle = US_BLUE; c.fillRect(x, y, w * 0.4, h * 7 / 13);
  c.fillStyle = '#fff'; for (let r = 0; r < 4; r++) for (let k = 0; k < 5; k++) c.fillRect(x + w * 0.04 + k * w * 0.072, y + h * 0.06 + r * h * 0.12, 1.5, 1.5);
}
function barcode(c, x, y, w, h, R) {
  c.fillStyle = '#111'; let px = x;
  while (px < x + w) { const bw = 1 + Math.floor(R() * 3); if (R() < 0.6) c.fillRect(px, y, bw, h); px += bw + 1; }
}
function lines(c, x, y, w, n, gap, col = 'rgba(40,46,54,.45)', lw = 2, R = Math.random) {
  c.fillStyle = col; for (let i = 0; i < n; i++) c.fillRect(x, y + i * gap, w * (0.55 + 0.45 * R()), lw);
}
function sheet(c, W, H, a, R) {
  c.fillStyle = a.paper || '#fbfbf8'; c.fillRect(0, 0, W, H);
  c.strokeStyle = 'rgba(0,0,0,.12)'; c.lineWidth = 2; c.strokeRect(1, 1, W - 2, H - 2);
  const m = W * 0.07; let y = m;
  if (a.title) {
    const s = fitText(c, a.title, W - 2 * m, H * 0.07, 'sans', 700, a.italicTitle);
    c.fillStyle = '#1d2229'; c.textAlign = 'center'; c.textBaseline = 'top'; c.fillText(a.title, W / 2, y); y += s * 1.5;
    if (a.underline) c.fillRect(W * 0.25, y - s * 0.3, W * 0.5, 2);
  }
  switch (a.kind) {
    case 'table': {                                     // ruled table, header row shaded (lists pinned on the board)
      const cols = a.cols || 5, rows = a.rows || 16, tw = W - 2 * m, th = H - y - m, rh = th / rows;
      if (a.band) { for (let r = 0; r < rows; r += 2) { c.fillStyle = a.band; c.fillRect(m, y + r * rh, tw, rh); } }
      c.fillStyle = a.head || 'rgba(60,90,140,.25)'; c.fillRect(m, y, tw, rh);
      c.strokeStyle = 'rgba(30,36,44,.55)'; c.lineWidth = 1;
      for (let r = 0; r <= rows; r++) { c.beginPath(); c.moveTo(m, y + r * rh); c.lineTo(m + tw, y + r * rh); c.stroke(); }
      for (let k = 0; k <= cols; k++) { c.beginPath(); c.moveTo(m + k * tw / cols, y); c.lineTo(m + k * tw / cols, y + th); c.stroke(); }
      for (let r = 1; r < rows; r++) for (let k = 0; k < cols; k++) { c.fillStyle = 'rgba(30,36,44,.55)'; c.fillRect(m + k * tw / cols + 4, y + r * rh + rh * 0.35, (tw / cols - 8) * (0.4 + 0.5 * R()), Math.max(1, rh * 0.3)); }
      break;
    }
    case 'drawing': {                                   // engineering sheet: a few views in line drawing + title block
      c.strokeStyle = 'rgba(30,36,44,.75)'; c.lineWidth = 2;
      c.strokeRect(m * 0.6, m * 0.6, W - 1.2 * m, H - 1.2 * m);
      const vx = [0.18, 0.48, 0.74], vy = [0.40, 0.36, 0.55];
      vx.forEach((fx, i) => {
        const x = W * fx, yy = H * vy[i], s = W * (0.08 + 0.04 * R());
        c.strokeRect(x - s, yy - s * 0.8, s * 2, s * 1.6);
        c.beginPath(); c.ellipse(x, yy - s * 0.9, s * 0.8, s * 0.25, 0, 0, 6.29); c.stroke();
        if (i === 1) { c.beginPath(); c.moveTo(x - s, yy - s * 0.8); c.lineTo(x - s * 0.5, yy - s * 1.3); c.lineTo(x + s * 1.5, yy - s * 1.3); c.lineTo(x + s, yy - s * 0.8); c.stroke(); }
      });
      c.strokeRect(W * 0.62, H * 0.78, W * 0.33, H * 0.16); lines(c, W * 0.64, H * 0.81, W * 0.28, 3, H * 0.04, 'rgba(30,36,44,.5)', 2, R);
      break;
    }
    case 'photo': {
      c.fillStyle = '#8b9096'; c.fillRect(m, y, W - 2 * m, H * 0.55);
      c.fillStyle = 'rgba(60,64,70,.8)'; c.fillRect(m + W * 0.1, y + H * 0.12, W * 0.35, H * 0.3);
      c.fillStyle = 'rgba(210,214,218,.7)'; c.beginPath(); c.moveTo(m + W * 0.5, y + H * 0.5); c.lineTo(m + W * 0.75, y + H * 0.15); c.lineTo(m + W * 0.86, y + H * 0.5); c.fill();
      lines(c, m, y + H * 0.62, W - 2 * m, 4, H * 0.06, undefined, 2, R);
      break;
    }
    case 'form': {
      for (let i = 0; i < (a.blocks || 4); i++) {
        const by = y + i * (H - y - m) / (a.blocks || 4);
        c.fillStyle = 'rgba(30,36,44,.7)'; c.fillRect(m, by, W * 0.45, 3);
        if (a.blue && i === 1) { c.fillStyle = '#1f4fbf'; c.fillRect(m, by + 10, W * 0.6, H * 0.03); }
        lines(c, m, by + H * 0.05, W - 2 * m, 2, H * 0.035, undefined, 2, R);
      }
      break;
    }
    default: lines(c, m, y + 6, W - 2 * m, Math.floor((H - y - m) / (H * 0.045)), H * 0.045, undefined, Math.max(1, H * 0.008), R);
  }
}

function drawArt(c, W, H, a, R) {
  c.textBaseline = 'middle'; c.textAlign = 'center';
  switch (a.k) {
    case 'text': {
      if (a.bg) { c.fillStyle = a.bg; c.fillRect(0, 0, W, H); }
      const L = [].concat(a.lines || a.text || []), n = L.length, lh = H / (n + 0.25);
      L.forEach((t, i) => {
        const s = fitText(c, t, W * 0.96, lh * (a.size || 0.85), a.font || 'sans', a.weight || 700, a.italic);
        const y = lh * (i + 0.62), x = a.align === 'left' ? 2 : a.align === 'right' ? W - 2 : W / 2;
        c.textAlign = a.align || 'center';
        if (a.spacing) c.letterSpacing = `${a.spacing * s}px`;
        if (a.stroke) { c.lineWidth = Math.max(2, s * (a.strokeW || 0.08)); c.strokeStyle = a.stroke; c.strokeText(t, x, y); }
        if (a.color !== 'none') { c.fillStyle = a.color || '#1d2229'; c.fillText(t, x, y); }
        if (a.spacing) c.letterSpacing = '0px';
      });
      break;
    }
    case 'aeroex': {                                    // AEROEX wordmark (black), rule and "USA" under it — painted on the board
      const col = a.color || '#141516';
      const s = fitText(c, 'AEROEX', W * 0.92, H * 0.62, 'wide', 900);
      c.fillStyle = col; c.letterSpacing = `${s * 0.06}px`; c.fillText('AEROEX', W / 2, H * 0.38); c.letterSpacing = '0px';
      if (a.usa !== false) {
        c.fillRect(W * 0.08, H * 0.80, W * 0.36, Math.max(2, H * 0.03)); c.fillRect(W * 0.56, H * 0.80, W * 0.36, Math.max(2, H * 0.03));
        c.font = `700 ${H * 0.2}px ${FONTS.sans}`; c.letterSpacing = `${H * 0.05}px`; c.fillText('USA', W / 2, H * 0.82); c.letterSpacing = '0px';
      }
      break;
    }
    case 'aeroex-c': {                                  // colour AEROEX logo: blue italic letters, red swoosh
      const s = fitText(c, 'AEROEX', W * 0.9, H * 0.8, 'wide', 900, true);
      c.fillStyle = a.color || '#1f64c8'; c.fillText('AEROEX', W * 0.52, H * 0.5);
      c.strokeStyle = '#d6262b'; c.lineWidth = Math.max(3, s * 0.09); c.beginPath(); c.moveTo(W * 0.02, H * 0.86); c.quadraticCurveTo(W * 0.35, H * 0.52, W * 0.86, H * 0.78); c.stroke();
      break;
    }
    case 'a-logo': {                                    // the large "A" mark: right leg to the foot, left leg stopping on a bar run out to the left
      c.fillStyle = a.color || '#141516';
      c.beginPath(); c.moveTo(W * 0.40, 0); c.lineTo(W * 0.60, 0); c.lineTo(W, H); c.lineTo(W * 0.76, H); c.closePath(); c.fill();
      c.beginPath(); c.moveTo(W * 0.40, 0); c.lineTo(W * 0.56, 0); c.lineTo(W * 0.33, H * 0.58); c.lineTo(W * 0.12, H * 0.58); c.closePath(); c.fill();
      c.beginPath(); c.moveTo(0, H * 0.62); c.lineTo(W * 0.80, H * 0.62); c.lineTo(W * 0.86, H * 0.78); c.lineTo(0, H * 0.78); c.closePath(); c.fill();
      break;
    }
    case 'flags': { const fw = W * 0.46; drawFlagCA(c, 0, 0, fw, H); drawFlagUS(c, W - fw, 0, fw, H); break; }
    case 'stencil': {                                   // crate markings stamped on the plywood
      c.strokeStyle = a.color || 'rgba(40,40,44,.7)'; c.lineWidth = Math.max(2, H * 0.05); c.strokeRect(H * 0.06, H * 0.06, W - H * 0.12, H - H * 0.12);
      c.fillStyle = a.color || 'rgba(40,40,44,.7)';
      const L = a.lines || ['CSP'], n = L.length;
      L.forEach((t, i) => { const s = fitText(c, t, W * 0.86, H * 0.8 / n, 'cond', 700); c.save(); if (a.mirror) { c.translate(W, 0); c.scale(-1, 1); } c.fillText(t, W / 2, H * (i + 0.5) / n); c.restore(); void s; });
      break;
    }
    case 'calendar': {                                  // wall calendar: picture above, month grid below
      c.fillStyle = '#fbfbf8'; c.fillRect(0, 0, W, H);
      const ph = H * 0.47;
      for (let x = 0; x < W; x += W / 12) for (let y = 0; y < H * 0.09; y += H * 0.045) { c.fillStyle = ((x / (W / 12) + y / (H * 0.045)) | 0) % 2 ? '#111' : '#eee'; c.fillRect(x, y, W / 12 + 1, H * 0.045 + 1); }
      const g = c.createLinearGradient(0, H * 0.09, 0, ph); g.addColorStop(0, '#9ec6e8'); g.addColorStop(0.55, '#c8d4dc'); g.addColorStop(0.56, '#4a4e55'); g.addColorStop(1, '#30343a');
      c.fillStyle = g; c.fillRect(0, H * 0.09, W, ph - H * 0.09);
      c.fillStyle = '#d3242b'; c.beginPath(); c.moveTo(W * 0.12, ph * 0.82); c.lineTo(W * 0.2, ph * 0.62); c.lineTo(W * 0.62, ph * 0.6); c.lineTo(W * 0.8, ph * 0.7); c.lineTo(W * 0.88, ph * 0.82); c.closePath(); c.fill();
      c.fillStyle = '#111'; for (const fx of [0.27, 0.72]) { c.beginPath(); c.arc(W * fx, ph * 0.84, W * 0.06, 0, 6.29); c.fill(); }
      c.fillStyle = '#c8202a'; c.textAlign = 'right'; c.font = `700 ${H * 0.045}px ${FONTS.sans}`; c.fillText(a.month || 'December 2026', W * 0.95, ph + H * 0.04);
      c.strokeStyle = 'rgba(30,36,44,.5)'; c.lineWidth = 1; const gx = W * 0.04, gy = ph + H * 0.08, gw = W * 0.92, gh = H * 0.36;
      for (let r = 0; r <= 5; r++) { c.beginPath(); c.moveTo(gx, gy + r * gh / 5); c.lineTo(gx + gw, gy + r * gh / 5); c.stroke(); }
      for (let k = 0; k <= 7; k++) { c.beginPath(); c.moveTo(gx + k * gw / 7, gy); c.lineTo(gx + k * gw / 7, gy + gh); c.stroke(); }
      c.fillStyle = '#1d2229'; c.textAlign = 'right'; c.font = `600 ${H * 0.022}px ${FONTS.sans}`;
      for (let d = 1, cell = 2; d <= 31; d++, cell++) { const r = Math.floor(cell / 7), k = cell % 7; c.fillText(String(d), gx + (k + 1) * gw / 7 - 3, gy + r * gh / 5 + H * 0.018); }
      c.fillStyle = 'rgba(30,60,120,.8)'; c.fillRect(W * 0.2, H * 0.95, W * 0.6, H * 0.02);
      break;
    }
    case 'sheet': sheet(c, W, H, a, R); break;
    case 'barcode-label': {
      c.fillStyle = a.paper || '#f4f3ee'; c.fillRect(0, 0, W, H);
      barcode(c, W * 0.08, H * 0.12, W * 0.55, H * 0.45, R); lines(c, W * 0.08, H * 0.7, W * 0.8, 2, H * 0.12, 'rgba(30,30,30,.6)', Math.max(1, H * 0.04), R);
      c.fillStyle = 'rgba(30,30,30,.6)'; c.fillRect(W * 0.7, H * 0.12, W * 0.22, H * 0.45);
      break;
    }
    case 'techtop': {                                   // motor box side: maker's name and the white product label
      c.fillStyle = 'rgba(0,0,0,0)'; c.clearRect(0, 0, W, H);
      c.fillStyle = '#2a2622'; c.beginPath(); c.arc(W * 0.33, H * 0.1, H * 0.045, 0, 6.29); c.fill();
      c.textAlign = 'left'; c.font = `800 ${H * 0.075}px ${FONTS.wide}`; c.fillText(a.name || 'TECHTOP', W * 0.4, H * 0.1);
      c.fillStyle = '#f7f6f2'; c.fillRect(W * 0.26, H * 0.2, W * 0.5, H * 0.72);
      c.fillStyle = '#2a2622'; c.font = `700 ${H * 0.035}px ${FONTS.sans}`; c.fillText(a.model || '', W * 0.3, H * 0.27);
      lines(c, W * 0.3, H * 0.33, W * 0.36, 6, H * 0.05, 'rgba(30,30,30,.55)', Math.max(1, H * 0.012), R);
      barcode(c, W * 0.33, H * 0.68, W * 0.34, H * 0.12, R);
      c.fillStyle = '#e9eef6'; c.beginPath(); c.arc(W * 0.2, H * 0.78, H * 0.05, 0, 6.29); c.fill();
      break;
    }
    case 'label-strip': {                               // strip of printed warning / caution labels hanging from a roll
      c.fillStyle = a.paper || '#f7f5ee'; c.fillRect(0, 0, W, H);
      const n = a.n || 6, lh = H / n;
      for (let i = 0; i < n; i++) {
        const y = i * lh;
        if (a.style === 'red') { c.fillStyle = '#d62e2a'; c.fillRect(W * 0.06, y + lh * 0.08, W * 0.88, lh * 0.84); c.fillStyle = 'rgba(255,255,255,.85)'; lines(c, W * 0.14, y + lh * 0.3, W * 0.7, 3, lh * 0.16, 'rgba(255,255,255,.8)', Math.max(1, lh * 0.04), R); }
        else {
          c.fillStyle = a.style === 'yellow' ? '#f1c40f' : '#f07a1e'; c.fillRect(W * 0.08, y + lh * 0.12, W * 0.84, lh * 0.2);
          c.fillStyle = '#111'; c.beginPath(); c.moveTo(W * 0.15, y + lh * 0.3); c.lineTo(W * 0.2, y + lh * 0.14); c.lineTo(W * 0.25, y + lh * 0.3); c.fill();
          lines(c, W * 0.1, y + lh * 0.42, W * 0.78, 3, lh * 0.14, 'rgba(30,30,30,.55)', Math.max(1, lh * 0.035), R);
        }
        c.fillStyle = 'rgba(0,0,0,.12)'; c.fillRect(0, y, W, 1);
      }
      break;
    }
    case 'decal-sheet': {                               // MIST-FIT front decal on its backing sheet (outlined letters)
      c.fillStyle = '#f3f2ee'; c.fillRect(0, 0, W, H);
      c.fillStyle = '#6a6f76'; c.textAlign = 'left';
      c.font = `900 ${H * 0.2}px ${FONTS.wide}`; c.fillText('AEROEX', W * 0.12, H * 0.16);
      const s = fitText(c, 'MIST-FIT', W * 0.88, H * 0.5, 'wide', 900);
      c.lineWidth = Math.max(2, s * 0.05); c.strokeStyle = '#5d636b'; c.fillStyle = '#d9dadc'; c.fillText('MIST-FIT', W * 0.06, H * 0.52); c.strokeText('MIST-FIT', W * 0.06, H * 0.52);
      c.fillStyle = '#6a6f76'; c.textAlign = 'right'; c.font = `700 ${H * 0.16}px ${FONTS.sans}`; c.fillText(a.model || 'MF-10', W * 0.95, H * 0.86);
      break;
    }
    case 'outlet-strip': {                              // aluminium power bar: outlets in a column, red switch
      const g = c.createLinearGradient(0, 0, W, 0); g.addColorStop(0, '#9aa0a6'); g.addColorStop(0.5, '#e2e5e8'); g.addColorStop(1, '#8a9096');
      c.fillStyle = g; c.fillRect(0, 0, W, H);
      const n = a.n || 12;
      for (let i = 0; i < n; i++) { const y = H * (0.06 + 0.84 * i / (n - 1)); c.fillStyle = '#16181a'; c.fillRect(W * 0.3, y - W * 0.22, W * 0.4, W * 0.44); c.fillStyle = '#4a4d50'; c.fillRect(W * 0.38, y - W * 0.12, W * 0.06, W * 0.14); c.fillRect(W * 0.56, y - W * 0.12, W * 0.06, W * 0.14); }
      c.fillStyle = '#c62828'; c.fillRect(W * 0.3, H * 0.96, W * 0.4, W * 0.25);
      break;
    }
    case 'outlet': {
      c.fillStyle = '#f2f2ee'; c.fillRect(0, 0, W, H); c.strokeStyle = 'rgba(0,0,0,.2)'; c.lineWidth = 2; c.strokeRect(2, 2, W - 4, H - 4);
      for (const fy of [0.3, 0.7]) { c.fillStyle = '#e8e8e3'; c.beginPath(); c.ellipse(W / 2, H * fy, W * 0.28, H * 0.15, 0, 0, 6.29); c.fill(); c.fillStyle = '#222'; c.fillRect(W * 0.38, H * (fy - 0.06), W * 0.06, H * 0.08); c.fillRect(W * 0.56, H * (fy - 0.06), W * 0.06, H * 0.1); c.beginPath(); c.arc(W / 2, H * (fy + 0.07), W * 0.04, 0, 6.29); c.fill(); }
      break;
    }
    case 'charger': {                                   // battery charger front: dark body, printed instructions, LED
      c.fillStyle = '#1f2224'; c.fillRect(0, 0, W, H);
      c.fillStyle = '#2b2f32'; c.fillRect(W * 0.08, H * 0.05, W * 0.84, H * 0.42);
      c.fillStyle = '#cfd3cf'; c.fillRect(W * 0.14, H * 0.08, W * 0.72, H * 0.34);
      for (let i = 0; i < 6; i++) { c.fillStyle = ['#6b7a3a', '#9aa', '#ccc', '#7a7', '#ddd', '#999'][i]; c.fillRect(W * 0.18, H * (0.1 + i * 0.05), W * (0.3 + 0.3 * R()), H * 0.025); }
      c.fillStyle = '#c6d830'; c.fillRect(W * 0.3, H * 0.62, W * 0.4, H * 0.06);
      c.fillStyle = a.led || '#39d353'; c.beginPath(); c.arc(W * 0.5, H * 0.78, W * 0.05, 0, 6.29); c.fill();
      c.fillStyle = '#8b9096'; c.font = `700 ${H * 0.06}px ${FONTS.sans}`; c.fillText(a.brand || '', W / 2, H * 0.9);
      break;
    }
    case 'handnote': {                                  // handwritten shelf tag
      c.fillStyle = a.paper || '#f4f4f0'; c.fillRect(0, 0, W, H);
      const L = a.lines || []; c.fillStyle = '#2a2d33';
      L.forEach((t, i) => { fitText(c, t, W * 0.86, H * 0.7 / L.length, 'hand', 500); c.fillText(t, W / 2, H * (i + 0.55) / L.length); });
      break;
    }
    default: c.fillStyle = '#f0f'; c.fillRect(0, 0, W, H);
  }
}

/* ------------------------------------------------------------------ geometry builders */
function coilGeometry(p) {
  const path = new THREE.CatmullRomCurve3(p.path.map((v) => new THREE.Vector3().fromArray(v)), false, 'centripetal');
  const L = path.getLength(), turns = Math.max(1, L / p.pitch), N = Math.ceil(turns * 14);
  const fr = path.computeFrenetFrames(N, false), pts = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, a = t * turns * 2 * Math.PI, o = path.getPointAt(t);
    pts.push(o.addScaledVector(fr.normals[i], Math.cos(a) * p.radius).addScaledVector(fr.binormals[i], Math.sin(a) * p.radius));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), N * 2, p.tube, 6, false);
}
function prismGeometry(profile, depth) {              // polygon in (x, y), extruded along z, centred on z
  const s = new THREE.Shape(profile.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 6 });
  g.translate(0, 0, -depth / 2);
  return g;
}
const binCache = new Map();
function binGeometry(w, h, d) {                       // louvered stacking bin: back, bottom, sloped side walls, front lip
  const key = `${w}|${h}|${d}`;
  if (binCache.has(key)) return binCache.get(key);
  const t = Math.min(0.003, w * 0.03), hf = h * 0.42, hb = h;
  const side = (x) => { const g = prismGeometry([[-d / 2, 0], [d / 2, 0], [d / 2, hf], [-d / 2 + d * 0.3, hb], [-d / 2, hb]], t); g.rotateY(Math.PI / 2); g.translate(x, 0, 0); return g; };
  const box = (sx, sy, sz, x, y, z) => { const g = new THREE.BoxGeometry(sx, sy, sz); g.translate(x, y, z); return g; };
  const parts = [side(-w / 2 + t / 2), side(w / 2 - t / 2), box(w, hb, t, 0, hb / 2, -d / 2 + t / 2), box(w, t, d, 0, t / 2, 0), box(w, hf, t, 0, hf / 2, d / 2 - t / 2),
    box(w + 0.004, 0.006, 0.012, 0, hb - 0.003, -d / 2 - 0.004), box(w * 0.5, hf * 0.45, 0.002, 0, hf * 0.55, d / 2 + 0.001)];   // hanger lip, label window
  const g = mergeGeometries(parts.map((x) => (x.index ? x.toNonIndexed() : x)).map(strip));
  g.translate(0, -h / 2, 0);                          // origin at the bin's centre (like a box)
  binCache.set(key, g);
  return g;
}
function strip(g) { for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); return g; }

/** Scale a box's UVs to metres / tile so a texture keeps the same size on every face and every box. */
function tileBoxUV(g, size, tile) {
  const [sx, sy, sz] = size, [tu, tv] = tile, uv = g.attributes.uv;
  const faces = [[sz, sy], [sz, sy], [sx, sz], [sx, sz], [sx, sy], [sx, sy]];      // px nx py ny pz nz
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) { const i = f * 4 + k; uv.setXY(i, uv.getX(i) * faces[f][0] / tu, uv.getY(i) * faces[f][1] / tv); }
}

/* ------------------------------------------------------------------ the kit */
export class ShapeKit {
  /** detail: 1 on the 'high' profile; smaller texture canvases on the Raspberry Pi profiles (same drawing, less memory). */
  constructor({ anisotropy = 4, detail = 1 } = {}) {
    this.aniso = anisotropy; this.detail = detail;
    this.mats = new Map(); this.surfaces = new Map();
    this.stats = { art: 0, merged: 0 };
  }

  surfaceTex(kind, seed = 1) {
    const key = `${kind}|${seed}`;
    if (!this.surfaces.has(key)) {
      const t = new THREE.CanvasTexture(surface(kind, seed, this.detail));
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = this.aniso;
      this.surfaces.set(key, t);
    }
    return this.surfaces.get(key);
  }

  material(p) {
    const tx = p.tex ? `${p.tex.k}|${p.tex.seed || 1}` : '';
    const key = `${p.color}|${p.rough ?? 0.7}|${p.metal ?? 0}|${p.emissive || ''}|${p.opacity ?? 1}|${tx}|${p.side || ''}|${p.flat ? 1 : 0}`;
    if (!this.mats.has(key)) {
      const m = new THREE.MeshStandardMaterial({ color: p.tex ? (p.tint || '#ffffff') : p.color, roughness: p.rough ?? 0.7, metalness: p.metal ?? 0,
        emissive: p.emissive || '#000000', emissiveIntensity: p.emissive ? (p.glow ?? 0.8) : 1, flatShading: !!p.flat });
      if (p.tex) m.map = this.surfaceTex(p.tex.k, p.tex.seed || 1);
      if ((p.opacity ?? 1) < 1) { m.transparent = true; m.opacity = p.opacity; m.depthWrite = false; }
      if (p.side === 'double') m.side = THREE.DoubleSide;
      m.userData.shared = true;
      this.mats.set(key, m);
    }
    return this.mats.get(key);
  }

  artMaterial(p) {
    const [w, h] = p.size, a = p.art, ppm = (a.ppm || 1400) * this.detail;
    const W = Math.max(32, Math.min(1024, Math.round(w * ppm))), H = Math.max(16, Math.min(1024, Math.round(h * ppm * (a.vscale || 1))));
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const c = cv.getContext('2d');
    drawArt(c, W, H, a, rng(a.seed || (W * 31 + H)));
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = this.aniso;
    const paint = a.k !== 'sheet' && !a.bg && ['text', 'aeroex', 'aeroex-c', 'a-logo', 'stencil', 'techtop'].includes(a.k);
    this.stats.art++;
    return new THREE.MeshStandardMaterial({ map: tex, roughness: a.rough ?? 0.8, metalness: 0, transparent: paint, alphaTest: paint ? 0.04 : 0,
      depthWrite: !paint, side: THREE.DoubleSide, polygonOffset: paint, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  }

  /** One primitive → a mesh (or null for shapes the caller handles: tool, part, legacy text plane). */
  mesh(p) {
    let g = null, mat = null;
    switch (p.shape) {
      case 'box': g = new THREE.BoxGeometry(...p.size); if (p.tex) tileBoxUV(g, p.size, p.tex.tile || [1, 1]); break;
      case 'cyl': g = new THREE.CylinderGeometry(p.r2 ?? p.r, p.r, p.h, p.seg || 24, 1, !!p.open, 0, p.arc ? p.arc * Math.PI / 180 : Math.PI * 2); break;
      case 'sphere': g = new THREE.SphereGeometry(p.r, p.seg || 16, Math.max(6, (p.seg || 16) * 0.6 | 0)); if (p.sc) g.scale(...p.sc); break;
      case 'torus': g = new THREE.TorusGeometry(p.R, p.r, 8, p.seg || 24, (p.arc || 360) * Math.PI / 180); break;
      case 'plane':
        if (p.art) { g = new THREE.PlaneGeometry(...p.size); mat = this.artMaterial(p); break; }
        if (p.text) return null;                       // v3.0 labelled plane (WorkArea.#planeMat)
        g = new THREE.PlaneGeometry(...p.size);
        if (p.tex) { const uv = g.attributes.uv, t = p.tex.tile || [1, 1]; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * p.size[0] / t[0], uv.getY(i) * p.size[1] / t[1]); }
        break;
      case 'prism': g = prismGeometry(p.profile, p.depth); break;
      case 'lathe': g = new THREE.LatheGeometry(p.profile.map(([r, y]) => new THREE.Vector2(r, y)), p.seg || 20); break;
      case 'coil': g = coilGeometry(p); break;
      case 'tube': g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p.path.map((v) => new THREE.Vector3().fromArray(v)), !!p.closed, 'centripetal'), p.segs || Math.max(8, p.path.length * 6), p.r, p.radial || 6, !!p.closed); break;
      case 'bin': g = binGeometry(p.size[0], p.size[1], p.size[2]); break;
      default: return null;
    }
    const m = new THREE.Mesh(g, mat || this.material(p));
    if (p.pos) m.position.fromArray(p.pos);
    if (p.rot) m.rotation.set(p.rot[0] * Math.PI / 180, p.rot[1] * Math.PI / 180, p.rot[2] * Math.PI / 180, p.order || 'XYZ');
    if (p.scale) m.scale.setScalar(p.scale);
    m.userData.mergeable = !mat;
    m.userData.cachedGeo = p.shape === 'bin';            // shared geometry: never disposed with the mesh
    m.userData.decal = !!(p.art || p.shape === 'plane');
    return m;
  }

  /** Join the meshes of one group that share a material (same look, a fraction of the draw calls). */
  merge(group) {
    const sets = new Map();
    for (const m of [...group.children]) if (m.isMesh && m.userData.mergeable && m.material.userData.shared) {
      if (!sets.has(m.material)) sets.set(m.material, []);
      sets.get(m.material).push(m);
    }
    for (const [mat, ms] of sets) {
      if (ms.length < 2) continue;
      const geos = ms.map((m) => { m.updateMatrix(); let g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone(); g = strip(g); g.applyMatrix4(m.matrix); return g; });
      const merged = mergeGeometries(geos); if (!merged) continue;
      geos.forEach((g) => g.dispose());
      const one = new THREE.Mesh(merged, mat); one.userData.mergeable = false; one.userData.decal = ms.every((m) => m.userData.decal);
      for (const m of ms) { group.remove(m); if (!m.userData.cachedGeo) m.geometry.dispose(); }
      group.add(one);
      this.stats.merged += ms.length - 1;
    }
  }
}

/**
 * Join the meshes of a loaded tool model that share a material into one mesh each (a supplied drill has 70 parts: one draw
 * call instead of 70). Quantised glTF attributes are expanded to floats first; the look is unchanged.
 */
export function flatten(root) {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert(), sets = new Map();
  root.traverse((m) => { if (m.isMesh && !Array.isArray(m.material)) { if (!sets.has(m.material)) sets.set(m.material, []); sets.get(m.material).push(m); } });
  const out = new THREE.Group(); out.name = root.name;
  for (const [mat, ms] of sets) {
    const geos = ms.map((m) => {
      const g = new THREE.BufferGeometry(), src = m.geometry;
      for (const [k, a] of Object.entries(src.attributes)) {
        const f = new Float32Array(a.count * a.itemSize);
        for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) f[i * a.itemSize + c] = a.getComponent(i, c);   // de-quantised
        g.setAttribute(k, new THREE.BufferAttribute(f, a.itemSize));
      }
      if (src.index) g.setIndex(Array.from(src.index.array));
      g.applyMatrix4(inv.clone().multiply(m.matrixWorld));
      return g.index ? g.toNonIndexed() : g;
    });
    const keys = Object.keys(geos[0].attributes);
    const ok = geos.every((g) => Object.keys(g.attributes).length === keys.length && keys.every((k) => g.attributes[k]));
    const merged = ok ? mergeGeometries(geos) : null;
    if (!merged) return root;                                  // unusual model: keep it as it is
    out.add(new THREE.Mesh(merged, mat));
  }
  return out;
}

