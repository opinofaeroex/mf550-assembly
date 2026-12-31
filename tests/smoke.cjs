/**
 * End-to-end checks (headless Chromium via Playwright).
 *
 *   npm test                      # starts tools/serve.mjs on :8099 and runs all checks
 *   BASE_URL=https://opinofaeroex.github.io/mf550-assembly/public npm test   # test the live site
 *
 * Natural voice (v1.4): the recorded MP3 narration really plays in headless Chromium
 * (autoplay allowed by a launch flag); an in-page spy on the audio element logs every
 * play / pause / ended with the recording key. Headless Chromium has no speech voices, so
 * the Web Speech API (fallback voice) is replaced by a deterministic in-page mock
 * (speechSynthesis + SpeechSynthesisUtterance) that logs every speak / start / end / cancel.
 * The app code under test is unchanged.
 *
 * [1] Viewer & data: loads without errors; GLB ↔ assembly.json; geometry of every part
 *     within tolerance of the OpenCascade B-rep boxes.
 * [2] Exploded view ×6 (v2.1; soft cap on the longest): every displayed vector = 6 × the pipeline vector, same direction;
 *     components return to their exact CAD positions.
 * [3] Synchronisation for all steps: positions, highlight, BOM row, step card, spoken script
 *     (same operation, component, quantity, target and direction as the card).
 * [4] Manual navigation: NEXT/PREVIOUS buttons, boundaries, no automatic advance after the
 *     animation or the narration, navigation during animation, rapid clicks, late downloads.
 * [5] Natural voice: auto-start on step entry, previous narration stopped, pause / resume
 *     (same position) / replay / mute / speed / volume via the UI, next-step preload,
 *     blocked-until-gesture, browsers without Web Speech or without audio.
 * [5b] Browser-voice fallback: recordings unavailable → the Web Speech voice narrates with the
 *     v1.1–v1.3 behaviour (sentence pause/resume, best voice), one notice; missing file.
 * [6] WebXR AR flow under the Immersive Web Emulation Runtime (IWER + SEM), incl. NEXT in AR
 *     and the gesture camera being released during the AR session.
 * [7] New STEP integration: names from MF-550-210-B_MIST_FIT_550_FINAL_NAMED.STEP, structure
 *     map provenance, concise step instructions (card text == spoken text), step loop.
 * [8] Gestures with either hand (v2.8): classifier on real MediaPipe landmarks (tests/fixtures),
 *     trigger state machine, and end-to-end with a fake camera + scripted tracker: thumbs up /
 *     down navigate exactly once with the right OR left hand, both hands at once = one action,
 *     opposite gestures = none, ☝ replays the step animation, boundaries, disable, permission denied.
 *     (The real MediaPipe model is checked on the live site, see README § Tests.)
 * [9] Automatic step camera. [10] AR capability detection + camera overlay with gestures on its
 *     picture (one camera stream, v2.8). [11] Branding and BOM (v1.3)
 *     + AEROEX symbol, favicon and loading screen (v1.4).
 * [12] Natural-voice recordings: manifest covers every position with the exact spoken script,
 *     every MP3 decodes in the browser with the listed duration, consistent loudness metadata.
 */
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const PORT = 8099;
let BASE = process.env.BASE_URL;
let server;
let failures = 0;
const check = (ok, msg) => { console.log(`${ok ? '  ✓' : '  ✗'} ${msg}`); if (!ok) failures++; };

/** In-page Web Speech API mock. opts.requireGesture: refuse ('not-allowed') until a pointerdown;
 *  opts.msPerChar: speaking time per character (default 10 ms). */
const speechMock = (opts = {}) => `(() => {
  const log = []; let queue = []; let cur = null; let speaking = false; let gesture = ${opts.requireGesture ? 'false' : 'true'};
  addEventListener('pointerdown', () => { gesture = true; }, true);
  const fire = (u, type, extra) => u.dispatchEvent(Object.assign(new Event(type), extra || {}));
  const pump = () => {
    if (cur || !queue.length) { speaking = !!cur; return; }
    cur = queue.shift(); speaking = true;
    const u = cur;
    setTimeout(() => { if (cur === u) { log.push({ t: 'start', text: u.text }); fire(u, 'start'); } }, 5);
    setTimeout(() => { if (cur !== u) return; cur = null; log.push({ t: 'end', text: u.text }); fire(u, 'end'); pump(); }, 30 + u.text.length * ${opts.msPerChar || 10});
  };
  class Utterance extends EventTarget {
    constructor(text) { super(); this.text = text; this.lang = ''; this.rate = 1; this.voice = null;
      for (const k of ['start', 'end', 'error']) this.addEventListener(k, (e) => this['on' + k] && this['on' + k](e)); }
  }
  const synth = {
    get speaking() { return speaking; }, get pending() { return queue.length > 0; }, paused: false,
    getVoices: () => [
      { name: 'Microsoft Jenny Online (Natural) - English (United States)', lang: 'en-US', voiceURI: 'jenny', localService: false, default: false },
      { name: 'Microsoft David - English (United States)', lang: 'en-US', voiceURI: 'david', localService: true, default: true },
      { name: 'Microsoft Sabina - Spanish (Mexico)', lang: 'es-MX', voiceURI: 'sabina', localService: true, default: false }],
    speak(u) {
      log.push({ t: 'speak', text: u.text });
      if (!gesture) { setTimeout(() => fire(u, 'error', { error: 'not-allowed' }), 5); return; }
      queue.push(u); pump();
    },
    cancel() {
      const c = cur, q = queue; cur = null; queue = []; speaking = false;
      if (c) { log.push({ t: 'cancel', text: c.text }); fire(c, 'error', { error: 'interrupted' }); }
      q.forEach((u) => fire(u, 'error', { error: 'canceled' }));
    },
    pause() {}, resume() {}, addEventListener() {}, removeEventListener() {},
  };
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
  window.SpeechSynthesisUtterance = Utterance;
  window.__speechLog = log;
  window.__speechActive = () => !!cur;
})();`;

/** Spy on the narration audio element (real playback): logs play / pause / ended with the
 *  recording key. opts.requireGesture: play() is refused (NotAllowedError) until a pointerdown. */
const audioSpy = (opts = {}) => `(() => {
  const log = []; let gesture = ${opts.requireGesture ? 'false' : 'true'};
  addEventListener('pointerdown', () => { gesture = true; }, true);
  const P = HTMLAudioElement.prototype;               // narration only: <video> elements are untouched
  const play = HTMLMediaElement.prototype.play, pause = HTMLMediaElement.prototype.pause;
  const keyOf = () => (window.app && app.narrator && app.narrator.recorded.current) || null;
  P.play = function () {
    if (!this.__spy) { this.__spy = true; this.addEventListener('ended', () => log.push({ t: 'ended', key: keyOf() })); }
    if (!gesture) { log.push({ t: 'blocked', key: keyOf() }); return Promise.reject(new DOMException('needs a gesture', 'NotAllowedError')); }
    log.push({ t: 'play', key: keyOf(), at: this.currentTime, seq: window.app ? app.seq.pos : null });
    return play.call(this);
  };
  P.pause = function () { if (!this.paused) log.push({ t: 'pause', key: keyOf(), at: this.currentTime }); return pause.call(this); };
  window.__audioLog = log;
  window.__audioActive = () => { const a = window.app && app.narrator.recorded.audio; return !!a && !a.paused && !a.ended; };
})();`;

const noSpeech = `(() => {
  Object.defineProperty(window, 'speechSynthesis', { value: undefined, configurable: true });
  window.SpeechSynthesisUtterance = undefined;
})();`;

async function startServer() {
  if (BASE) return;
  server = spawn(process.execPath, [path.join(ROOT, 'tools/serve.mjs'), '--port', String(PORT), '--host', '127.0.0.1'], { stdio: 'pipe' });
  BASE = `http://127.0.0.1:${PORT}`;
  await new Promise((r) => server.stdout.once('data', r));
}

async function launch() {
  return chromium.launch({
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
      '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
      '--autoplay-policy=no-user-gesture-required'],   // real narration audio plays without a click
  });
}

/** v1.5: sections [1]–[12] test the full-detail behaviour; headless Chromium renders in software,
 *  which the app would otherwise detect as "Low performance". Section [13] tests the profiles. */
const pinProfile = (id) => `try { localStorage.setItem('mf550.perf.profile', '${id}'); } catch (e) {}`;

/** v2.0: sections [1]–[13] test the original parts tutorial; section [14] the unit tutorial. */
// v4.0: the Parts Assembly process is no longer offered to operators — the regression tests open it through the developer flag
const pinTutorial = (id) => `try { localStorage.setItem('mf550.tutorial', '${id}'); localStorage.removeItem('mf550.panel.collapsed'); ${id === 'parts' ? "localStorage.setItem('mf550.dev', '1');" : "localStorage.removeItem('mf550.dev');"} } catch (e) {}`;

async function openApp(browser, init, viewport = { width: 1280, height: 800 }, { setup, audio, profile = 'high', query = '', tutorial = 'parts' } = {}) {
  const page = await browser.newPage({ viewport });
  if (profile) await page.addInitScript(pinProfile(profile));
  if (tutorial) await page.addInitScript(pinTutorial(tutorial));
  await page.addInitScript(audioSpy(audio));
  if (init) await page.addInitScript(init);
  if (setup) await setup(page);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`${BASE}/${query}`);
  await page.waitForFunction(() => window.app && window.app.seq && window.app.narrator, null, { timeout: 120000 });
  return { page, errors };
}

/** Scripted stand-in for MediaPipe: returns whatever window.__fakeHands holds for each frame. */
const fakeTracker = `(() => {
  window.__fakeHands = [];
  window.__detectCalls = 0;
  window.__MF550_TEST_TRACKER__ = () => ({
    landmarker: null, delegate: null,
    async init() { await new Promise((r) => setTimeout(r, 50)); this.landmarker = {}; this.delegate = 'TEST'; },
    detect() { window.__detectCalls++; return { hands: window.__fakeHands }; },
    close() { this.landmarker = null; },
  });
})();`;

/** Real Hand Landmarker output (fixtures) + exact image transforms for the other cases. */
const FIX = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'hand-landmarks.json'), 'utf8')).hands;
function hand(name, { rot = 0, mirror = false } = {}) {
  const f = FIX.find((h) => h.img === name);
  const r = (rot * Math.PI) / 180, cs = Math.cos(r), sn = Math.sin(r);
  const lm = [], wl = [];
  for (let i = 0; i < 21; i++) {
    let x = f.lm[i * 3] / 1000, y = f.lm[i * 3 + 1] / 1000;
    let X = f.wl[i * 3] / 1000, Y = f.wl[i * 3 + 1] / 1000;
    if (mirror) { x = 1 - x; X = -X; }
    // rotate the picture about its centre (in pixels, so the aspect ratio is respected)
    const px = (x - 0.5) * f.w, py = (y - 0.5) * f.h;
    lm.push({ x: 0.5 + (px * cs - py * sn) / f.w, y: 0.5 + (px * sn + py * cs) / f.h, z: f.lm[i * 3 + 2] / 1000 });
    wl.push({ x: X * cs - Y * sn, y: X * sn + Y * cs, z: f.wl[i * 3 + 2] / 1000 });
  }
  const label = mirror ? (f.label === 'Right' ? 'Left' : 'Right') : f.label;
  return { label, score: 0.98, landmarks: lm, world: wl, w: f.w, h: f.h };
}

/**
 * v2.9 ✋: a real open hand (right_hands.jpg world landmarks) turned so that its palm faces `target` (world: y down,
 * z away from the camera), optionally mirrored (= the other hand, label swapped as the tracker would report it) and
 * turned about the vertical by `roll` degrees. Image landmarks = orthographic view of the turned world pose.
 */
function palmHand(name, target, { mirror = false, roll = 0 } = {}) {
  const f = FIX.find((h) => h.img === name);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
  const sub = (a, b) => a.map((x, i) => x - b[i]);
  let W = [];
  for (let i = 0; i < 21; i++) W.push([f.wl[i * 3] / 1000, f.wl[i * 3 + 1] / 1000, f.wl[i * 3 + 2] / 1000]);
  const n = unit(cross(sub(W[5], W[0]), sub(W[17], W[0])));
  const p = f.label === 'Right' ? n.map((x) => -x) : n;         // the palm side of this hand
  const u = unit(target), v = cross(p, u), sn = Math.hypot(...v), cs = p[0] * u[0] + p[1] * u[1] + p[2] * u[2];
  let R = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];                    // Rodrigues: rotation taking p onto u
  if (sn > 1e-9) {
    const k = v.map((x) => x / sn), K = [[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]];
    const K2 = K.map((r) => [0, 1, 2].map((j) => r[0] * K[0][j] + r[1] * K[1][j] + r[2] * K[2][j]));
    R = R.map((r, i) => r.map((x, j) => x + sn * K[i][j] + (1 - cs) * K2[i][j]));
  } else if (cs < 0) R = [[1, 0, 0], [0, -1, 0], [0, 0, -1]];
  W = W.map((w) => [0, 1, 2].map((i) => R[i][0] * w[0] + R[i][1] * w[1] + R[i][2] * w[2]));
  if (roll) { const a = (roll * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); W = W.map(([x, y, z]) => [x * c - z * s, y, x * s + z * c]); }
  let label = f.label;
  if (mirror) { W = W.map(([x, y, z]) => [-x, y, z]); label = label === 'Right' ? 'Left' : 'Right'; }
  const asp = f.w / f.h;
  return { label, score: 0.98, landmarks: W.map(([x, y, z]) => ({ x: 0.5 + (3 * x) / asp, y: 0.5 + 3 * y, z })),
    world: W.map(([x, y, z]) => ({ x, y, z })), w: f.w, h: f.h };
}

const waitFor = (page, fn, arg, timeout = 30000) => page.waitForFunction(fn, arg, { timeout, polling: 100 }).then(() => true, () => false);

async function testViewer(browser) {
  console.log('\n[1] viewer and data');
  const { page, errors } = await openApp(browser, speechMock());
  check(errors.length === 0, `loads without errors ${errors.length ? JSON.stringify(errors) : ''}`);

  const fidelity = await page.evaluate(() => {
    const { model, loaded, viewer } = window.app;
    const Box3 = viewer.boxOf().constructor;
    const off = viewer.model.position;
    const lift = viewer.modelRoot.position.y;
    let worst = 0, worstId = null;
    for (const id of model.partIds) {
      const n = model.node(id);
      const b = new Box3().setFromObject(loaded.objects.get(id), true);
      const exp = [n.bboxMin, n.bboxMax];
      const got = [b.min, b.max];
      for (let k = 0; k < 2; k++) {
        const d = Math.max(Math.abs(got[k].x - off.x - exp[k][0]), Math.abs(got[k].y - off.y - lift - exp[k][1]), Math.abs(got[k].z - off.z - exp[k][2]));
        if (d > worst) { worst = d; worstId = n.cad; }
      }
    }
    return { worstMm: worst * 1000, worstId, parts: model.partIds.length };
  });
  check(fidelity.worstMm < 0.75, `${fidelity.parts} parts at CAD position; max bbox deviation ${fidelity.worstMm.toFixed(3)} mm (${fidelity.worstId})`);

  console.log('\n[2] exploded view ×6 (v2.1: twice the v2.0 distance; soft cap on the longest vectors)');
  const ex = await page.evaluate(async () => {
    const { explode, model } = window.app;
    const { CONFIG } = await import('./js/config.js');
    const cap = CONFIG.explodeSoftCap;
    let worstLen = 0, worstDir = 0, hw = 0, parts = 0, asms = 0, exact2x = 0, capped = 0;
    for (const e of explode.entries) {
      const v = model.node(e.id).explode;
      const len0 = Math.hypot(v[0], v[1], v[2]);
      const len = e.vec.length();
      const L6 = 6 * len0;
      const want = cap && L6 > cap.from ? cap.from + (L6 - cap.from) * cap.rate : L6;
      worstLen = Math.max(worstLen, Math.abs(len - want));
      if (Math.abs(len - L6) < 1e-9) exact2x++; else capped++;
      const cos = (e.vec.x * v[0] + e.vec.y * v[1] + e.vec.z * v[2]) / (len * len0);
      worstDir = Math.max(worstDir, 1 - cos);
      const n = model.node(e.id);
      if (n.kind === 'assembly') asms++; else if (model.steps[n.step] && model.steps[n.step].kind === 'fasten') hw++; else parts++;
    }
    return { scale: explode.scale, worstLen, worstDir, n: explode.entries.length, hw, parts, asms, exact2x, capped, cap };
  });
  check(ex.scale === 6 && ex.worstLen < 1e-9 && ex.worstDir < 1e-9 && ex.exact2x / ex.n > 0.9,
    `${ex.n} displacement vectors (${ex.hw} hardware, ${ex.parts} parts, ${ex.asms} sub-assemblies): ${ex.exact2x} exactly 6× the pipeline vectors (2× v2.0), ${ex.capped} longest ones soft-capped beyond ${ex.cap.from} m; every direction unchanged`);
  const back = await page.evaluate(() => {
    const { seq, explode } = window.app;
    seq.goTo(-1, { animate: false });
    let worst = 0;
    for (const e of explode.entries) worst = Math.max(worst, Math.abs(e.obj.position.distanceTo(e.base) - e.vec.length()));
    seq.goTo(seq.last, { animate: false });
    let maxOff = 0;
    for (const e of explode.entries) maxOff = Math.max(maxOff, e.obj.position.distanceTo(e.base));
    return { worst, maxOff };
  });
  check(back.worst < 1e-9, `parts-kit offsets measured in the scene equal the displayed (2×) vectors (max deviation ${back.worst.toExponential(1)} m)`);
  check(back.maxOff === 0, `after the final step every component is back at its exact CAD position (max offset ${back.maxOff})`);
  const usdz = await page.evaluate(async () => {
    const ql = window.app.quickLook;
    const url = await ql.prepare(null, { kind: 'step', pos: 28 });
    const buf = new Uint8Array(await (await fetch(url)).arrayBuffer());
    const head = new TextDecoder().decode(buf.subarray(0, 200000));
    return { size: buf.length, zip: buf[0] === 0x50 && buf[1] === 0x4b, anim: head.includes('timeSamples') };
  });
  check(usdz.zip && usdz.size > 1e6 && usdz.anim, `iOS Quick Look USDZ of step 29 generated in the browser (${(usdz.size / 1e6).toFixed(1)} MB, animated)`);

  console.log('\n[3] synchronisation for every step');
  const sync = await page.evaluate(async () => {
    const { model, seq, explode, appearance, activeParts } = window.app;
    const { narrationText } = await import('./js/audio/narrationScript.js');
    const { stepFacts, plural } = await import('./js/ui/text.js');
    const { numberWords } = await import('./js/audio/spokenScript.js');
    const problems = [];
    for (let k = 0; k < model.stepCount; k++) {
      seq.goTo(k, { animate: false });
      for (let i = 0; i < explode.entries.length; i++) {
        const e = explode.entries[i];
        const want = e.step === null || e.step <= k ? 0 : 1;
        if (Math.abs(explode.f[i] - want) > 1e-6) { problems.push(`step ${k + 1}: ${e.id} factor ${explode.f[i]} != ${want}`); break; }
      }
      const active = new Set(model.partIds.filter((id) => appearance.get(id) === 2));
      const expected = activeParts[k];
      if (active.size !== expected.size || [...expected].some((id) => !active.has(id))) problems.push(`step ${k + 1}: highlight mismatch`);
      const curRows = [...document.querySelectorAll('#bom-table tr.is-current')].map((tr) => tr.dataset.item).sort();
      const wantRows = [...new Set(model.steps[k].nodes.map((id) => model.rowByNode.get(id).item))].sort();
      if (curRows.join() !== wantRows.join()) problems.push(`step ${k + 1}: BOM rows ${curRows} != ${wantRows}`);
      const card = document.getElementById('step-badge').textContent;
      if (card !== `Step ${k + 1} / ${model.stepCount}`) problems.push(`step ${k + 1}: card shows ${card}`);
      // the voice describes the same operation as the card: component, quantity, target, direction
      const script = narrationText(model, k);
      const desc = document.getElementById('step-desc').textContent.toLowerCase();
      const title = document.getElementById('step-title').textContent.toLowerCase();
      const f = stepFacts(model, k);
      const names = [f.label.toLowerCase(), plural(f.label).toLowerCase()];
      const cardText = `${title} ${desc}`;
      const same = script.startsWith(`Step ${k + 1}. `)
        && names.some((n) => script.includes(n) && cardText.includes(n))
        && (f.kind === 'base' || (script.includes(`to the ${f.target}`) && desc.includes(`to the ${f.target}`)) || script.includes('to the first'))
        && (!f.direction || (script.includes(f.direction) && desc.includes(f.direction)))
        && (f.per === 1 || (script.includes(`${numberWords(f.per)} `) && desc.includes(`${f.per} `)))
        && (f.instances < 2 || (/Repeat this on/.test(script) && /repeat on/.test(desc)))
        && (!f.last || script.endsWith('The assembly is complete.'));
      if (!same) problems.push(`step ${k + 1}: spoken script ("${script}") does not match the card`);
    }
    return { problems, steps: model.stepCount };
  });
  check(sync.problems.length === 0, `${sync.steps} steps: positions, highlight, BOM row, step card and spoken script (same component, quantity, target, direction) in sync ${sync.problems.slice(0, 3).join('; ')}`);
  await page.close();
}

async function testNavigationAndVoice(browser) {
  console.log('\n[4] manual navigation');
  const { page, errors } = await openApp(browser, speechMock({ msPerChar: 40 }));
  const st = () => page.evaluate(() => ({
    pos: app.seq.pos, animating: app.seq.animating, status: app.narrator.status, id: app.narrator.id,
    prev: document.getElementById('btn-prev').disabled, next: document.getElementById('btn-next').disabled,
    badge: document.getElementById('step-badge').textContent, label: document.getElementById('progress-label').textContent,
  }));
  await page.evaluate(() => app.seq.goTo(-2, { animate: false }));
  let s = await st();
  check(s.pos === -2 && s.prev && !s.next, `overview: PREVIOUS disabled, NEXT enabled (${s.label})`);
  await page.click('#btn-next');
  s = await st();
  check(s.pos === -1, `NEXT STEP → parts kit (${s.badge})`);
  await page.click('#btn-next');
  s = await st();
  check(s.pos === 0 && s.badge === 'Step 1 / 69', `NEXT STEP → ${s.badge}`);
  await page.click('#btn-prev');
  s = await st();
  check(s.pos === -1, 'PREVIOUS STEP → parts kit');
  await page.evaluate(() => app.seq.goTo(app.seq.last));
  s = await st();
  check(s.next && !s.prev && s.label === 'Step 69 / 69', `final step: NEXT disabled (${s.label})`);
  await page.click('#btn-next', { force: true }).catch(() => {});
  s = await st();
  check(s.pos === 68, 'clicking the disabled NEXT on the final step does nothing');

  // no automatic advance; the step's motion loops, the narration is not repeated
  await page.evaluate(() => app.seq.goTo(10));
  const ended = await waitFor(page, () => app.narrator.status === 'ended' && !app.seq.animating, null, 60000);
  const loops = await waitFor(page, () => app.seq.loopCount >= 2, null, 90000);
  s = await st();
  const loopInfo = await page.evaluate(() => ({
    loops: app.seq.loopCount, engine: app.narrator.engine,
    plays: __audioLog.filter((x) => x.t === 'play' && x.key === 'step-11').length,
    ends: __audioLog.filter((x) => x.t === 'ended' && x.key === 'step-11').length,
    log: __audioLog.filter((x) => x.key === 'step-11').map((x) => x.t).join(','),
  }));
  check(ended && loops && s.pos === 10 && loopInfo.plays === 1 && loopInfo.ends === 1 && loopInfo.engine === 'natural',
    `step 11: animation repeated ${loopInfo.loops}× without changing step; natural-voice narration played once to the end (status ${s.status}${loopInfo.plays === 1 ? '' : `; ${loopInfo.log}`})`);

  // navigation during animation, and rapid clicks
  await page.evaluate(() => { app.seq.speed = 0.25; app.seq.goTo(20); });
  const during = await page.evaluate(() => app.seq.animating);
  await page.click('#btn-prev');
  s = await st();
  check(during && s.pos === 19 && s.animating, 'PREVIOUS during an animation: new step animates (no overlap)');
  await page.evaluate(() => { app.seq.speed = 1; });
  for (let i = 0; i < 5; i++) await page.click('#btn-next', { delay: 0 });
  const mark = await page.evaluate(() => __audioLog.length);
  await page.click('#btn-next', { delay: 0 });
  s = await st();
  check(s.pos === 25, `6 rapid NEXT clicks → step ${s.pos + 1}`);
  const cur = await waitFor(page, () => app.narrator.id === app.seq.pos && app.narrator.status === 'speaking' && window.__audioActive(), null, 20000);
  await page.waitForTimeout(400);
  const overlap = await page.evaluate((n) => ({
    plays: __audioLog.slice(n).filter((x) => x.t === 'play').map((x) => x.key),
    stale: __audioLog.filter((x) => x.t === 'play' && x.seq >= 0 && x.key !== `step-${String(x.seq + 1).padStart(2, '0')}`).map((x) => `${x.key}@${x.seq + 1}`),
    current: app.narrator.recorded.current, text: app.narrator.recorded.manifest.entries[app.narrator.recorded.current].text === app.narrator.text,
  }), mark);
  check(cur && overlap.current === 'step-26' && overlap.text && overlap.plays.slice(-1)[0] === 'step-26' && overlap.stale.length === 0,
    `after rapid clicks only the current step's recording plays; no recording ever started for a step the user had left (${overlap.stale.join(', ') || 'none'})`);

  // a slow download for a step the user has already left must never play
  await page.route('**/assets/narration/**/step-29-*.mp3', async (route) => { await new Promise((r) => setTimeout(r, 4000)); await route.continue().catch(() => {}); });
  const mark2 = await page.evaluate(() => __audioLog.length);
  const raced = await page.evaluate(async () => {
    const n = app.narrator;
    n.recorded.cache.delete('step-29');
    app.seq.goTo(28);
    const t0 = performance.now();
    while (!(n.id === 28 && n.recorded.pending.has('step-29')) && performance.now() - t0 < 3000) await new Promise((r) => setTimeout(r, 20));
    const waiting = n.recorded.pending.has('step-29');
    app.seq.goTo(29);                                       // leave while step 29's recording is still downloading
    return waiting;
  });
  await waitFor(page, () => app.narrator.id === 29 && app.narrator.status === 'speaking', null, 15000);
  await page.waitForTimeout(4500);                          // the delayed step-29 response would have arrived by now
  const late = await page.evaluate((n) => ({ keys: __audioLog.slice(n).filter((x) => x.t === 'play').map((x) => x.key), current: app.narrator.recorded.current }), mark2);
  await page.unroute('**/assets/narration/**/step-29-*.mp3');
  check(raced && !late.keys.includes('step-29') && late.current === 'step-30',
    `a recording that arrives after the user moved on is dropped (played: ${late.keys.join(', ')})`);

  console.log('\n[5] natural voice narration');
  // DOM clicks: same click event on the same buttons, without Playwright's actionability round-trips
  const domClick = (sel) => page.evaluate((q) => document.querySelector(q).click(), sel);
  const audio = () => page.evaluate(() => { const a = app.narrator.recorded.audio; return { t: a.currentTime, paused: a.paused, rate: a.playbackRate, vol: a.volume, key: app.narrator.recorded.current }; });
  await page.evaluate(() => app.seq.goTo(30));
  await waitFor(page, () => app.narrator.id === 30 && app.narrator.status === 'speaking' && window.__audioActive() && app.narrator.recorded.audio.currentTime > 0.8);
  s = await st();
  const playing = await page.evaluate(() => ({ engine: app.narrator.engine, key: app.narrator.recorded.current, same: app.narrator.recorded.manifest.entries['step-31'].text === app.narrator.text, voice: app.narrator.voice.name }));
  check(s.status === 'speaking' && s.id === 30 && playing.engine === 'natural' && playing.key === 'step-31' && playing.same,
    `narration starts automatically when entering a step: recording "step-31" (${playing.voice}), script identical to step 31's spoken text`);
  await domClick('#nar-play');
  s = await st();
  const label1 = await page.textContent('#nar-play-label');
  const p1 = await audio();
  check(s.status === 'paused' && label1 === 'Resume' && p1.paused, `Pause → status ${s.status}, button "${label1}", audio paused at ${p1.t.toFixed(2)} s`);
  const lastPlay = () => page.evaluate(() => __audioLog.filter((x) => x.t === 'play').slice(-1)[0]);
  const plays = () => page.evaluate(() => __audioLog.filter((x) => x.t === 'play').length);
  await domClick('#nar-play');
  await waitFor(page, () => app.narrator.status === 'speaking' && window.__audioActive(), null, 10000);
  const p2 = await lastPlay();
  check(p2.key === 'step-31' && Math.abs(p2.at - p1.t) < 0.1, `Resume → continues from the same point (paused at ${p1.t.toFixed(2)} s, resumed at ${p2.at.toFixed(2)} s), not from the beginning`);
  // speed and volume apply to the narration that is playing, without restarting it
  const n0 = await plays();
  await page.evaluate(() => {
    document.getElementById('nar-settings').click();
    const r = document.getElementById('nar-rate'); r.value = '1.25'; r.dispatchEvent(new Event('change', { bubbles: true }));
    const v = document.getElementById('nar-volume'); v.value = '60'; v.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const p3 = await audio();
  const saved = await page.evaluate(() => ({ rate: localStorage.getItem('mf550.narration.rate'), vol: localStorage.getItem('mf550.narration.volume'), out: document.getElementById('nar-volume-out').textContent }));
  check(p3.rate === 1.25 && Math.abs(p3.vol - 0.6) < 1e-6 && p3.key === 'step-31' && (await plays()) === n0 && saved.rate === '1.25' && saved.vol === '0.6' && saved.out === '60%',
    `speed 1.25× and volume 60 % apply at once to the playing recording (no restart) and are remembered`);
  await page.evaluate(() => {
    const r = document.getElementById('nar-rate'); r.value = '1'; r.dispatchEvent(new Event('change', { bubbles: true }));
    const v = document.getElementById('nar-volume'); v.value = '100'; v.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('nar-settings').click();
  });
  const n1 = await plays();
  await domClick('#nar-replay');
  s = await st();
  check(s.pos === 30 && s.animating, 'Replay → same step, animation restarts');
  await waitFor(page, (k) => __audioLog.filter((x) => x.t === 'play').length > k && app.narrator.status === 'speaking', n1, 10000);
  const p4 = await lastPlay();
  check(p4.key === 'step-31' && p4.at < 0.05, `Replay → narration restarts from the beginning (${p4.at.toFixed(2)} s)`);
  await page.click('#nar-mute');
  s = await st();
  check(s.status === 'muted' && !(await page.evaluate(() => window.__audioActive())), 'Mute → narration stops immediately');
  const before = await page.evaluate(() => __audioLog.length);
  await page.click('#btn-next');
  await page.waitForTimeout(800);
  const playedWhileMuted = await page.evaluate((n) => __audioLog.slice(n).some((x) => x.t === 'play'), before);
  check(!playedWhileMuted, 'NEXT while muted → no audio');
  await page.click('#nar-mute');
  const unmuted = await waitFor(page, () => app.narrator.status === 'speaking' && app.narrator.id === 31 && app.narrator.recorded.current === 'step-32');
  check(unmuted, 'Unmute → narrates the current step');
  const pre = await waitFor(page, () => app.narrator.recorded.cache.has('step-33'), null, 10000);
  const prePlayed = await page.evaluate(() => __audioLog.some((x) => x.t === 'play' && x.key === 'step-33'));
  check(pre && !prePlayed && (await audio()).key === 'step-32', 'the next step\'s recording is preloaded in the background without interrupting the current one');
  await domClick('#nar-replay');
  await waitFor(page, () => app.narrator.status === 'speaking' && window.__audioActive(), null, 10000);
  await page.keyboard.press('Space');
  check((await st()).status === 'paused', 'Space key pauses the narration');
  await page.keyboard.press('ArrowRight');
  const kb = await waitFor(page, () => app.seq.pos === 32 && app.narrator.id === 32 && app.narrator.status === 'speaking' && app.narrator.recorded.current === 'step-33');
  check(kb, '→ key: next step, new narration starts (from the preloaded recording)');
  const voiceInfo = await page.evaluate(() => ({ v: app.narrator.voice.name, kind: document.getElementById('nar-voice-kind').textContent, options: document.querySelectorAll('#nar-voice option').length, sel: document.getElementById('nar-voice').value }));
  check(/Heart \(natural voice\)/.test(voiceInfo.v) && /neural/.test(voiceInfo.kind) && voiceInfo.sel === 'natural' && voiceInfo.options === 3,
    `natural voice used by default (${voiceInfo.v}); ${voiceInfo.options - 1} browser voices offered as alternatives`);
  // switching to a browser voice and back while narrating (the real <select>, inside the page)
  const pick = (v) => page.evaluate((val) => { app.narrator.replay(); const sel = document.getElementById('nar-voice'); sel.value = val; sel.dispatchEvent(new Event('change', { bubbles: true })); }, v);
  await pick('jenny');
  const sw = await waitFor(page, () => app.narrator.engine === 'browser' && app.narrator.status === 'speaking' && window.__speechActive() && !window.__audioActive(), null, 10000);
  const savedPick = await page.evaluate(() => localStorage.getItem('mf550.narration.voicePref'));
  await pick('natural');
  const back = await waitFor(page, () => app.narrator.engine === 'natural' && app.narrator.status === 'speaking' && window.__audioActive() && !window.__speechActive(), null, 10000);
  check(sw && back && savedPick === '"jenny"', 'choosing a browser voice switches engines without overlap (choice remembered); choosing the natural voice switches back');
  check(errors.length === 0, `no page errors ${errors.length ? JSON.stringify(errors.slice(0, 3)) : ''}`);
  await page.close();

  // a browser voice picked in v1.1–v1.3 (stored as "voice") does not hide the natural voice after the update
  const old = await openApp(browser, speechMock() + `try { localStorage.setItem('mf550.narration.voice', JSON.stringify('jenny')); } catch {}`);
  await old.page.evaluate(() => app.seq.goTo(4));
  const oldNat = await waitFor(old.page, () => app.narrator.id === 4 && app.narrator.status === 'speaking' && app.narrator.engine === 'natural' && window.__audioActive() && !window.__speechActive(), null, 15000);
  const oldSel = await old.page.evaluate(() => document.getElementById('nar-voice').value);
  check(oldNat && oldSel === 'natural' && old.errors.length === 0, 'returning visitor with a v1.3 browser-voice choice: the natural voice is used (the old choice is not carried over)');
  await old.page.close();

  // browsers that block sound until the first user gesture
  const g = await openApp(browser, speechMock({ requireGesture: true }), undefined, { audio: { requireGesture: true } });
  await g.page.evaluate(() => app.seq.goTo(3));
  const blocked = await waitFor(g.page, () => app.narrator.status === 'blocked');
  const hint = await g.page.textContent('#nar-status');
  await g.page.mouse.click(600, 400);
  const unlocked = await waitFor(g.page, () => app.narrator.status === 'speaking' && window.__audioActive() && app.narrator.recorded.current === 'step-04');
  check(blocked && unlocked, `audio blocked before the first gesture ("${hint}"), starts on the first tap`);
  await g.page.close();

  // browser without the Web Speech API: the recorded voice does not need it
  const u = await openApp(browser, noSpeech);
  await u.page.evaluate(() => app.seq.goTo(5));
  const ns = await waitFor(u.page, () => app.narrator.status === 'speaking' && app.narrator.engine === 'natural' && window.__audioActive(), null, 15000);
  check(ns && u.errors.length === 0, 'no Web Speech API: the natural voice still narrates');
  await u.page.close();

  // neither audio playback nor speech synthesis: controls disabled, everything else works
  const n = await openApp(browser, noSpeech + 'window.Audio = undefined;');
  const un = await n.page.evaluate(() => ({
    status: app.narrator.status, disabled: document.getElementById('nar-play').disabled,
    text: document.getElementById('nar-status').textContent, card: document.getElementById('step-desc').textContent.length,
  }));
  await n.page.click('#btn-next');
  const moved = await n.page.evaluate(() => app.seq.pos);
  check(un.status === 'unsupported' && un.disabled && un.card > 20 && moved === -1 && n.errors.length === 0,
    `no audio and no speech: controls disabled ("${un.text}"), written instructions and navigation still work`);
  await n.page.close();

  console.log('\n[5b] browser-voice fallback (recordings unavailable)');
  const offline = (page) => page.route('**/assets/narration/**', (r) => r.abort('internetdisconnected'));
  const f = await openApp(browser, speechMock({ msPerChar: 40 }), undefined, { setup: offline });
  const fst = () => f.page.evaluate(() => ({ pos: app.seq.pos, animating: app.seq.animating, status: app.narrator.status, id: app.narrator.id, engine: app.narrator.engine }));
  const fClick = (sel) => f.page.evaluate((q) => document.querySelector(q).click(), sel);
  await f.page.evaluate(() => app.seq.goTo(30));
  await waitFor(f.page, () => app.narrator.id === 30 && app.narrator.status === 'speaking' && window.__speechActive());
  s = await fst();
  const notice = await f.page.evaluate(() => ({ text: document.getElementById('toast').textContent, pe: getComputedStyle(document.getElementById('toast')).pointerEvents }));
  check(s.status === 'speaking' && s.id === 30 && s.engine === 'browser' && /browser voice/.test(notice.text) && notice.pe === 'none',
    `recordings unreachable → the browser voice narrates; notice "${notice.text}" (does not block the step buttons)`);
  const spoken = await f.page.evaluate(() => { const t = __speechLog.filter((x) => x.t === 'start').slice(-1)[0].text; return { t, ok: app.narrator.text.startsWith('Step 31.') && app.narrator.text.includes(t) }; });
  check(spoken.ok, `the sentence being spoken belongs to step 31: "${spoken.t.slice(0, 70)}"`);
  await fClick('#nar-play');
  s = await fst();
  const flabel = await f.page.textContent('#nar-play-label');
  check(s.status === 'paused' && flabel === 'Resume', `Pause → status ${s.status}, button "${flabel}"`);
  const paused = await f.page.evaluate(() => ({ idx: app.narrator.index, text: app.narrator.chunks[app.narrator.index], n: __speechLog.length }));
  await fClick('#nar-play');
  s = await fst();
  await waitFor(f.page, (k) => __speechLog.slice(k).some((x) => x.t === 'speak'), paused.n, 10000);
  const resumed = await f.page.evaluate((k) => __speechLog.slice(k).find((x) => x.t === 'speak').text, paused.n);
  check(s.status === 'speaking' && resumed === paused.text, `Resume → continues from the interrupted sentence ("${paused.text.slice(0, 50)}")`);
  await waitFor(f.page, () => app.narrator.index >= 1);
  await fClick('#nar-replay');
  const freplayed = await waitFor(f.page, () => app.narrator.index === 0 && app.narrator.status === 'speaking' && app.narrator.id === 30, null, 10000);
  check(freplayed, 'Replay → narration restarts from the beginning');
  await f.page.evaluate(() => app.seq.goTo(10));
  const fended = await waitFor(f.page, () => app.narrator.status === 'ended' && !app.seq.animating, null, 60000);
  const floops = await waitFor(f.page, () => app.seq.loopCount >= 2, null, 90000);
  const fonce = await f.page.evaluate(() => ({ pos: app.seq.pos, n: __speechLog.filter((x) => x.t === 'speak' && x.text === app.narrator.chunks[0]).length, toasts: 1 }));
  check(fended && floops && fonce.pos === 10 && fonce.n === 1, 'browser voice: narration spoken once per step while the animation loops, no automatic advance');
  const fvoice = await f.page.evaluate(() => ({ v: app.narrator.voice.name, kind: document.getElementById('nar-voice-kind').textContent, options: document.querySelectorAll('#nar-voice option').length }));
  check(/Natural/.test(fvoice.v) && /neural/.test(fvoice.kind) && fvoice.options === 2,
    `best English browser voice chosen automatically (${fvoice.v}); ${fvoice.options} English voices offered`);
  check(f.errors.filter((e) => !/narration|ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(e)).length === 0, `no page errors ${JSON.stringify(f.errors.filter((e) => !/narration|ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(e)).slice(0, 3))}`);
  await f.page.close();

  // one recording missing (404): that step falls back, the next step uses the natural voice again
  const m = await openApp(browser, speechMock(), undefined, { setup: (page) => page.route('**/assets/narration/**/step-13-*.mp3', (r) => r.fulfill({ status: 404, body: 'not found' })) });
  await m.page.evaluate(() => app.seq.goTo(12));
  const miss = await waitFor(m.page, () => app.narrator.id === 12 && app.narrator.engine === 'browser' && app.narrator.status === 'speaking' && window.__speechActive(), null, 15000);
  await m.page.evaluate(() => app.seq.goTo(13));
  const next = await waitFor(m.page, () => app.narrator.id === 13 && app.narrator.engine === 'natural' && app.narrator.status === 'speaking' && window.__audioActive() && !window.__speechActive(), null, 15000);
  check(miss && next, 'missing recording (HTTP 404) → browser voice for that step only; the next step plays its recording');
  await m.page.close();

  // web speech also unavailable: an explicit message, written instructions and navigation unaffected
  const e = await openApp(browser, noSpeech, undefined, { setup: offline });
  await e.page.evaluate(() => app.seq.goTo(2));
  await waitFor(e.page, () => app.narrator.status === 'error', null, 15000);
  const er = await e.page.evaluate(() => ({ status: app.narrator.status, text: document.getElementById('nar-status').textContent, toast: document.getElementById('toast').textContent, card: document.getElementById('step-desc').textContent }));
  await e.page.click('#btn-next');
  const emoved = await e.page.evaluate(() => app.seq.pos);
  check(er.status === 'error' && /written instructions/.test(er.text) && /not available/.test(er.toast) && er.card.length > 20 && emoved === 3,
    `no recordings and no speech: "${er.text}"; notice shown; navigation continues (step ${emoved + 1})`);
  await e.page.close();
}

async function testIntegration(browser) {
  console.log('\n[7] new STEP integration, instructions, step loop');
  const { page, errors } = await openApp(browser, speechMock());
  const d = await page.evaluate(async () => {
    const { model } = window.app;
    const { positionText } = await import('./js/ui/text.js');
    const { spokenText, forSpeech } = await import('./js/audio/spokenScript.js');
    const m = model.meta;
    const parts = model.partIds.map((id) => model.node(id));
    const texts = model.steps.map((s, k) => positionText(model, k));
    return {
      source: m.sourceFile, structure: m.structureSource,
      labelled: parts.filter((n) => n.label).length, parts: parts.length,
      names: new Set(parts.map((n) => n.label)).size,
      bomLabelled: model.bom.filter((r) => r.label || r.insideUnit).length, bom: model.bom.length,
      bomCell: document.querySelector('#bom-table tr[data-item="1.1.2"] .pn-label')?.textContent,
      longestTitle: Math.max(...texts.map((t) => t.title.length)),
      longestDesc: Math.max(...texts.map((t) => t.desc.length)),
      longestSpeechWords: Math.max(...texts.map((t) => t.speech.split(/\s+/).length)),
      sample: texts[17].speech,
      noPartNumbersSpoken: texts.every((t) => !/[A-Z0-9]{3,}-[A-Z0-9]{3,}/.test(t.speech)),
      spoken: model.steps.map((s, k) => forSpeech(spokenText(model, k))),
    };
  });
  check(d.source === 'MF-550-210-B_MIST_FIT_550_FINAL_NAMED.STEP' && d.structure && d.structure.verification.otherDifferences === 0
    && d.structure.verification.renamedBodies === 220,
  `model converted from ${d.source}; hierarchy/part numbers from ${d.structure && d.structure.structureFrom} (verified identical geometry)`);
  check(d.labelled === d.parts && d.names === 46 && d.bomLabelled === d.bom && d.bomCell === 'Back Panel',
    `all ${d.parts} parts carry their STEP name (${d.names} distinct); BOM shows names (item 1.1.2 = "${d.bomCell}")`);
  check(d.longestTitle <= 60 && d.longestDesc <= 170 && d.longestSpeechWords <= 40 && d.noPartNumbersSpoken,
    `instructions are short: title ≤ ${d.longestTitle} chars, instruction ≤ ${d.longestDesc} chars, speech ≤ ${d.longestSpeechWords} words, no part numbers read aloud — e.g. "${d.sample}"`);
  const sw = Math.max(...d.spoken.map((t) => t.split(/\s+/).length));
  check(sw <= 30 && d.spoken.every((t) => !/[A-Z0-9]{3,}-[A-Z0-9]{3,}|\(\d\/\d\)|\d\s*\/\s*\d/.test(t)),
    `spoken script: ≤ ${sw} words per step, no part numbers or "(1/2)" marks read aloud — e.g. "${d.spoken[34]}"`);
  check(errors.length === 0, `no page errors ${errors.length ? JSON.stringify(errors.slice(0, 3)) : ''}`);
  await page.close();
}

async function testGestures(browser) {
  console.log('\n[8] gesture navigation with either hand (v2.8: bilateral, ☝ replay)');
  // ---- pure modules on real MediaPipe landmarks ---------------------------------
  const { page, errors } = await openApp(browser, speechMock({ msPerChar: 60 }) + fakeTracker);
  const cases = {
    'thumbs up (photo)': [hand('thumb_up.jpg'), 'up'],
    'thumbs up tilted +25°': [hand('thumb_up.jpg', { rot: 25 }), 'up'],
    'thumbs up tilted −25°': [hand('thumb_up.jpg', { rot: -25 }), 'up'],
    'thumbs down (rotated photo)': [hand('thumb_up.jpg', { rot: 180 }), 'down'],
    'thumbs down tilted': [hand('thumb_up.jpg', { rot: 155 }), 'down'],
    'left-hand thumbs up (mirrored)': [hand('thumb_up.jpg', { mirror: true }), 'up'],
    'fist': [hand('fist.jpg'), 'none'],
    'fist rotated 90°': [hand('fist.jpg', { rot: 90 }), 'none'],
    'pointing up (v2.8 ☝)': [hand('pointing_up.jpg'), 'point'],
    'left hand pointing up (mirrored)': [hand('pointing_up.jpg', { mirror: true }), 'point'],
    'pointing up tilted 20°': [hand('pointing_up.jpg', { rot: 20 }), 'point'],
    'pointing sideways (60°)': [hand('pointing_up.jpg', { rot: 60 }), 'none'],
    'pointing down': [hand('pointing_up.jpg', { rot: 180 }), 'none'],
    'left-hand thumbs down (mirrored)': [hand('thumb_up.jpg', { mirror: true, rot: 180 }), 'down'],
    'victory': [hand('victory.jpg'), 'none'],
    'open hand': [hand('right_hands.jpg'), 'none'],
    '✋ open hand raised (v4.2: fingers up, palm to the camera)': [hand('right_hands.jpg', { rot: 180 }), 'palm'],
    // v2.9 ✋ open palm facing up (pause / resume)
    '✋ open palm up (right)': [palmHand('right_hands.jpg', [0, -1, 0]), 'palm'],
    '✋ open palm up (left hand)': [palmHand('right_hands.jpg', [0, -1, 0], { mirror: true }), 'palm'],
    '✋ palm up, hand turned 90° about the vertical': [palmHand('right_hands.jpg', [0, -1, 0], { roll: 90 }), 'palm'],
    '✋ palm up tilted 30° toward the camera': [palmHand('right_hands.jpg', [0, -0.866, -0.5]), 'palm'],
    'palm tilted 55° (not up enough)': [palmHand('right_hands.jpg', [0, -0.574, -0.819]), 'none'],
    'open palm facing the camera, fingers down (not raised)': [palmHand('right_hands.jpg', [0, 0, -1]), 'none'],
    'palm down (back of the hand up)': [palmHand('right_hands.jpg', [0, 1, 0]), 'none'],
    'left palm down': [palmHand('right_hands.jpg', [0, 1, 0], { mirror: true }), 'none'],
    'fist turned palm up': [palmHand('fist.jpg', [0, -1, 0]), 'none'],
  };
  const cls = await page.evaluate(async (cases) => {
    const { classifyGesture } = await import('./js/gesture/GestureClassifier.js');
    const out = {};
    for (const [k, [h, want]] of Object.entries(cases)) {
      const r = classifyGesture(h.landmarks, h.world, { aspect: h.w / h.h, hand: h.label });
      // without a hand label the ✋ rule cannot tell the palm from the back of the hand: never ✋
      const blind = classifyGesture(h.landmarks, h.world, { aspect: h.w / h.h });
      out[k] = { got: r.gesture, want, reason: r.reason, blind: blind.gesture };
    }
    return out;
  }, cases);
  const bad = Object.entries(cls).filter(([, v]) => v.got !== v.want);
  check(bad.length === 0, `classifier on real landmarks: ${Object.keys(cls).length} poses correct ${bad.map(([k, v]) => `${k}: ${v.got} (${v.reason})`).join('; ')}`);
  const palms = Object.values(cls).filter((v) => v.want === 'palm').length;
  // v4.2: the raised open palm is tested on the palm plane (no hand label needed); the v2.9 palm-up rule still needs the label
  const blindWant = (k, v) => (v.want === 'palm' ? (/raised/.test(k) ? 'palm' : 'none') : v.want);
  const blindBad = Object.entries(cls).filter(([k, v]) => v.blind !== blindWant(k, v));
  check(palms === 5 && blindBad.length === 0,
    `✋ open palm: ${palms} poses recognised (v2.9 palm up — either hand, turned, tilted 30° — and the v4.2 raised open hand); tilted 55°, a palm to the camera with the fingers down, palm down and a turned fist are not; without a hand label only the raised palm (plane test) is ✋ ${blindBad.map(([k, v]) => `${k}: ${v.blind}`).join('; ')}`);

  const unit = await page.evaluate(async () => {
    const { GestureTrigger } = await import('./js/gesture/GestureTrigger.js');
    const { physicalHand } = await import('./js/gesture/HandTracker.js');
    // v2.0 trigger: time-based, smoothed (gesture/GestureTrigger.js defaults)
    const run = (hz) => {
      const T = new GestureTrigger();
      const fires = []; let t = 0; const dt = 1000 / hz;
      const feed = (g, n, conf = 1) => { for (let i = 0; i < n; i++) { t += dt; const r = T.update(g, t, conf); if (r.fire) fires.push([r.fire, t]); } };
      feed(null, 10);
      feed('up', 1); const single = fires.length;                       // one frame: never
      feed('none', 8);
      feed('up', Math.round(0.13 * hz)); const blip = fires.length;      // ~0.13 s blip: never
      feed('none', 8);
      const t0 = t; feed('up', Math.round(3 * hz)); const held = fires.length;   // held 3 s: exactly one
      const latency = fires.length ? Math.round(fires[fires.length - 1][1] - t0) : null;
      feed('down', Math.round(1.5 * hz)); const otherWhileLocked = fires.length; // opposite gesture without neutral: ignored
      feed('none', Math.round(0.45 * hz)); feed('down', Math.round(0.6 * hz)); const rearmed = fires.length;
      feed(null, Math.round(1 * hz)); feed('up', 2); feed(null, 1); feed('up', Math.round(0.4 * hz)); const gap = fires.length;  // 1-frame drop-out
      feed(null, Math.round(1 * hz)); feed('up', Math.round(2 * hz), 0.35); const lowConf = fires.length;          // low confidence: never
      return { single, blip, held, latency, otherWhileLocked, rearmed, gap, lowConf, fires: fires.map((f) => f[0]).join(',') };
    };
    const r15 = run(15), r8 = run(8);
    const ok = (r) => r.single === 0 && r.blip === 0 && r.held === 1 && r.otherWhileLocked === 1 && r.rearmed === 2 && r.gap === 3 && r.lowConf === 3;
    // v2.8 ☝ 'point': a deliberate 0.4 s hold; a 0.25 s point never fires, a held point fires once
    const P = new GestureTrigger(); let pt = 0; const pf = [];
    const pfeed = (g, n) => { for (let i = 0; i < n; i++) { pt += 1000 / 15; const r = P.update(g, pt, 1); if (r.fire) pf.push([r.fire, pt]); } };
    pfeed(null, 10); pfeed('point', 4); const shortPoint = pf.length; pfeed('none', 10);
    const p0 = pt; pfeed('point', 30); const heldPoint = pf.length; const pLat = pf.length ? Math.round(pf.at(-1)[1] - p0) : null;
    // v2.9 ✋ 'palm' (v4.2: 0.4 s hold; v4.4: 0.2 s): a 0.27 s palm never fires; a palm held 3 s fires ONCE (no pause → resume
    // flicker); it fires again only after a neutral pose
    const Q = new GestureTrigger(); let qt = 0; const qf = [];
    const qfeed = (g, n) => { for (let i = 0; i < n; i++) { qt += 1000 / 15; const r = Q.update(g, qt, 1); if (r.fire) qf.push([r.fire, qt]); } };
    qfeed(null, 10); qfeed('palm', 4); const shortPalm = qf.length; qfeed('none', 10);
    const q0 = qt; qfeed('palm', 45); const heldPalm = qf.length; const qLat = qf.length ? Math.round(qf.at(-1)[1] - q0) : null;
    qfeed('none', 10); qfeed('palm', 15); const again = qf.length;
    return {
      palm: shortPalm === 0 && heldPalm === 1 && again === 2 && qf.every((f) => f[0] === 'palm') && qLat >= 300 && qLat < 450, qLat,   // v4.4: 0.2 s hold
      point: shortPoint === 0 && heldPoint === 1 && pf[0][0] === 'point' && pLat >= 400 && pLat <= 560, pLat,
      ok15: ok(r15), ok8: ok(r8), lat15: r15.latency, lat8: r8.latency, fires: r15.fires + ' | ' + r8.fires,
      hands: [physicalHand('Right'), physicalHand('Right', { inputMirrored: true }), physicalHand('Right', { swap: true }),
        physicalHand('Right', { inputMirrored: true, swap: true }), physicalHand('Left')].join(','),
    };
  });
  check(unit.ok15 && unit.ok8 && unit.lat15 <= 280 && unit.lat8 <= 280,
    `trigger (v2.0, smoothed): 1 frame / 0.13 s blips never fire, a 3 s hold fires once after ${unit.lat15} ms at 15 Hz / ${unit.lat8} ms at 8 Hz (v1.x: 333 / 625 ms), opposite gesture ignored until neutral, 1-frame drop-out tolerated, low-confidence frames ignored (${unit.fires})`);
  check(unit.hands === 'Right,Left,Left,Right,Left', `handedness: raw frames = physical hand, mirrored input or swap option invert it (${unit.hands})`);
  check(unit.point, `☝ trigger (v2.8): a 0.25 s point never fires, a held point fires once after ${unit.pLat} ms (deliberate 0.4 s hold)`);
  check(unit.palm, `✋ trigger (v4.4: 0.2 s hold, was 0.4 s): a 0.27 s palm never fires, a palm held 3 s fires once after ${unit.qLat} ms, again only after a neutral pose`);

  // ---- end to end: fake camera (Chromium) + scripted tracker -----------------------
  const set = (h) => page.evaluate((h) => { window.__fakeHands = h; }, h);
  const pos = () => page.evaluate(() => app.seq.pos);
  const UP = [hand('thumb_up.jpg')], DOWN = [hand('thumb_up.jpg', { rot: 180 })];
  const LEFT_UP = [hand('thumb_up.jpg', { mirror: true })], LEFT_DOWN = [hand('thumb_up.jpg', { mirror: true, rot: 180 })];
  const OPEN = [hand('right_hands.jpg')];
  // headless SwiftShader renders slowly, so waits count processed camera frames, not seconds
  const frames = async (n) => {
    const c0 = await page.evaluate(() => window.__detectCalls);
    await waitFor(page, (c) => window.__detectCalls >= c, c0 + n, 60000);
  };
  const neutral = async () => {
    await set(OPEN); await frames(3); await set([]);
    await waitFor(page, () => app.gestures.trigger.state === 'ready', null, 30000);
  };

  if (process.env.GESTURE_DEBUG) {
    page.on('console', (m) => { if (m.text().startsWith('[dbg]')) console.log('    ' + m.text()); });
    await page.evaluate(() => {
      app.gestures.addEventListener('trigger', (e) => console.log(`[dbg] trigger ${e.detail.gesture} at pos ${app.seq.pos}`));
      app.gestures.addEventListener('status', (e) => console.log(`[dbg] status ${JSON.stringify(e.detail)}`));
    });
  }
  await page.click('#btn-gestures');
  const off = await page.evaluate(() => ({ panel: !document.getElementById('gesture-panel').hidden, cam: !!app.gestures.camera.stream }));
  check(off.panel && !off.cam, 'Gesture Control panel opens; the camera stays off until the user enables it');
  await page.click('#gp-toggle');
  const on = await waitFor(page, () => app.gestures.status.phase === 'on' && app.gestures.camera.active, null, 30000);   // fake camera start is slow under SwiftShader
  const ui = await page.evaluate(() => ({ cam: document.getElementById('gp-camera').textContent, chip: !document.getElementById('gesture-chip').hidden }));
  check(on && ui.chip, `enable → camera permission, tracker loaded, status "${ui.cam}", status chip on the 3D view`);

  await page.evaluate(() => app.seq.goTo(4));
  await waitFor(page, () => app.narrator.id === 4 && app.narrator.status === 'speaking');
  const logBefore = await page.evaluate(() => __audioLog.length);
  await set(UP);
  const moved = await waitFor(page, () => app.seq.pos === 5, null, 30000);
  const toast = await page.textContent('#gesture-toast');
  await frames(30);                                      // keep holding the thumbs up (~2 s at 15 fps)
  const held = await pos();
  const nar = await page.evaluate((n) => {
    const after = __audioLog.slice(n);
    return { id: app.narrator.id, src: app.state.get('lastNavigation').source,
      // step 5's recording was stopped by the gesture (or had already finished), step 6's plays alone
      cancelled: (after.some((x) => x.t === 'pause' && x.key === 'step-05') || __audioLog.some((x) => x.t === 'ended' && x.key === 'step-05'))
        && after.some((x) => x.t === 'play' && x.key === 'step-06') && app.narrator.recorded.current === 'step-06' };
  }, logBefore);
  check(moved && held === 5 && toast.includes('NEXT STEP ACTIVATED') && nar.src === 'gesture',
    `right thumbs up → NEXT once (step 6), held 2 s → still step ${held + 1}; feedback "${toast}"`);
  check(nar.id === 5 && nar.cancelled, 'gesture during narration: previous narration stopped, step 6 narration started');
  await neutral();
  await set(UP);
  const second = await waitFor(page, () => app.seq.pos === 6, null, 30000);
  await neutral();
  await set(DOWN);
  const back = await waitFor(page, () => app.seq.pos === 5, null, 30000);
  const toast2 = await page.textContent('#gesture-toast');
  check(second && back && toast2.includes('PREVIOUS STEP ACTIVATED'), `after returning to neutral: thumbs up → step 7, thumbs down → step 6 ("${toast2}")`);
  // v2.8: the LEFT hand has the same gestures
  await neutral();
  await set(LEFT_UP);
  const leftNext = await waitFor(page, () => app.seq.pos === 6, null, 30000);
  const leftToast = await page.textContent('#gesture-toast');
  const leftHand = await page.evaluate(() => app.gestures.status.hand);
  await neutral();
  await set(LEFT_DOWN);
  const leftPrev = await waitFor(page, () => app.seq.pos === 5, null, 30000);
  check(leftNext && leftPrev && leftHand === 'left' && /left hand/.test(leftToast), `left hand (v2.8): thumbs up → NEXT (step 7), thumbs down → PREVIOUS (step 6); feedback "${leftToast}"`);
  // both hands at once: one action; two different gestures: none
  await neutral();
  await set([...UP, ...LEFT_UP]);
  const bothMoved = await waitFor(page, () => app.seq.pos === 6, null, 30000);
  await frames(30);                                      // both hands keep the thumbs up ~2 s
  const both = await page.evaluate(() => ({ pos: app.seq.pos, hand: app.gestures.status.hand }));
  await neutral();
  await set([...UP, ...LEFT_DOWN]);
  await frames(25);
  const conflict = await page.evaluate(() => ({ pos: app.seq.pos, c: app.gestures.status.conflict }));
  await set([...LEFT_UP, ...OPEN]);                      // a gesture with one hand, the other hand relaxed
  const mixed = await waitFor(page, () => app.seq.pos === 7, null, 30000);
  check(bothMoved && both.pos === 6 && both.hand === 'both' && conflict.pos === 6 && conflict.c && mixed,
    'both hands: the same thumbs up with both hands → ONE step (held 2 s: step 7 only); 👍 + 👎 at once → nothing; one hand gesturing beside a relaxed hand → works');
  // ☝ index finger up (either hand): replays the step animation like the Replay button — no navigation, no new visit
  await neutral();
  await page.evaluate(() => { window.__changes = 0; app.seq.addEventListener('change', () => window.__changes++); });
  await set([hand('pointing_up.jpg')]);
  const rep1 = await waitFor(page, () => window.__changes >= 1, null, 30000);
  const repToast = await page.textContent('#gesture-toast');
  await neutral();
  await set([hand('pointing_up.jpg', { mirror: true })]);
  const rep2 = await waitFor(page, () => window.__changes >= 2, null, 30000);
  const rp = await page.evaluate(() => ({ pos: app.seq.pos, n: window.__changes, animating: app.seq.animating }));
  check(rep1 && rep2 && rp.pos === 7 && rp.n === 2 && /ANIMATION REPLAYED/.test(repToast),
    `☝ index finger up, right then left hand → the current step's animation replays twice, the step stays ${rp.pos + 1} ("${repToast}")`);
  // ✋ open palm facing up (v2.9, either hand) = Pause / Resume button = Space: the step animation stops at the exact
  // frame, the camera and the narration with it; a palm kept up stays paused (no flicker); after a neutral pose the
  // palm resumes from the same frame; NEXT ends a pause; the production clock is not touched (animation only)
  await neutral();
  const PALM = [palmHand('right_hands.jpg', [0, -1, 0])], LEFT_PALM = [palmHand('right_hands.jpg', [0, -1, 0], { mirror: true })];
  const snap = () => page.evaluate(() => ({
    f: Array.from(app.explode.f).reduce((a, b) => a + b, 0), cam: app.viewer.camera.position.toArray().map((x) => +x.toFixed(6)).join(','),
    paused: app.seq.paused, nar: app.narrator.status, pos: app.seq.pos, label: document.getElementById('nar-play-label').textContent,
    status: document.getElementById('nar-status') ? document.getElementById('nar-status').textContent : '',
  }));
  await page.evaluate(() => {
    window.__ps = [];
    app.seq.addEventListener('pausestate', () => window.__ps.push({ paused: app.seq.paused, f: Array.from(app.explode.f).reduce((a, b) => a + b, 0) }));
    app.seq.speed = 0.2; app.seq.goTo(7);
  });
  await waitFor(page, () => app.seq.animating && app.narrator.status === 'speaking', null, 30000);
  await set(PALM);
  const paused = await waitFor(page, () => app.seq.paused, null, 30000);
  const pToast = await page.textContent('#gesture-toast');
  const a0 = await snap();
  await frames(25);                                      // palm kept up ~1.7 s: stays paused, nothing moves
  const a1 = await snap();
  await neutral();
  const a2 = await snap();
  await set(LEFT_PALM);
  const resumed = await waitFor(page, () => !app.seq.paused, null, 30000);
  const rToast = await page.textContent('#gesture-toast');
  const narBack = await waitFor(page, () => app.narrator.status === 'speaking' || app.narrator.status === 'ended', null, 15000);
  await frames(10);
  const a3 = await snap();
  const ps = await page.evaluate(() => window.__ps);
  check(paused && a0.paused && a1.paused && a1.f === a0.f && a1.cam === a0.cam && a0.nar === 'paused' && a1.nar === 'paused'
    && a2.paused && /✋ PAUSED/.test(pToast) && a0.label === 'Resume' && a0.pos === 7,
    `✋ palm up (right hand) during the step 8 animation → paused at that frame: parts, camera and narration hold for 25 frames with the palm kept up and after a neutral pose ("${pToast}", button "${a0.label}")`);
  check(resumed && narBack && !a3.paused && a3.f !== a1.f && a3.nar !== 'paused' && a3.pos === 7 && /✋ RESUMED/.test(rToast) && /left hand/.test(rToast)
    && ps.length >= 2 && ps[0].paused && !ps[1].paused && ps[1].f === ps[0].f,
    `✋ palm up again (left hand) → resumes from the exact paused frame (explode state at resume = at pause), the animation and the narration continue, the step stays 8 ("${rToast}")${process.env.GESTURE_DEBUG ? JSON.stringify({ a1, a3, ps }) : ''}`);
  await neutral();
  await page.keyboard.press('Space');
  const k1 = await snap();
  await page.click('#nar-play');
  const k2 = await snap();
  await page.keyboard.press('Space');
  await page.click('#btn-next');
  const k3 = await snap();
  await page.evaluate(() => { app.seq.speed = 1; app.seq.goTo(7); });
  check(k1.paused && k1.label === 'Resume' && !k2.paused && k3.pos === 8 && !k3.paused,
    'Space pauses, the Resume button resumes (same toggle as ✋); NEXT STEP on a paused step goes on to step 9 and plays it');
  await page.check('#gp-swap');
  await neutral();
  await set(LEFT_UP);
  const swapped = await waitFor(page, () => app.seq.pos === 8, null, 30000);
  const swapHand = await page.evaluate(() => app.gestures.status.hand);
  await neutral();
  await set(PALM);                                       // ✋ reads the tracker's own label: the swap option changes nothing
  const swapPalm = await waitFor(page, () => app.seq.paused, null, 30000);
  await neutral();
  await set(PALM);
  const swapPalm2 = await waitFor(page, () => !app.seq.paused, null, 30000);
  await page.uncheck('#gp-swap');
  check(swapped && swapHand === 'right' && swapPalm && swapPalm2, '"Swap left / right labels" option: a hand labelled Left is shown as the right hand (both hands work either way; ✋ pause / resume unaffected)');
  await neutral();

  // during an animation, and at the boundaries
  await page.evaluate(() => { app.seq.speed = 0.25; app.seq.goTo(20); });
  await set(UP);
  const anim = await waitFor(page, () => app.seq.pos === 21 && app.seq.animating, null, 30000);
  await page.evaluate(() => { app.seq.speed = 1; });
  check(anim, 'thumbs up during an animation: transitions to the next step and animates it');
  await neutral();
  await page.evaluate(() => app.seq.goTo(app.seq.last));
  await set(UP);
  await waitFor(page, () => !document.getElementById('gesture-toast').hidden && document.getElementById('gesture-toast').textContent.includes('Final'), null, 30000);
  const atEnd = await page.evaluate(() => ({ pos: app.seq.pos, last: app.seq.last, toast: document.getElementById('gesture-toast').textContent }));
  await neutral();
  await page.evaluate(() => app.seq.goTo(-2));
  await set(DOWN);
  await waitFor(page, () => document.getElementById('gesture-toast').textContent.includes('first'), null, 30000);
  const atStart = await page.evaluate(() => ({ pos: app.seq.pos, toast: document.getElementById('gesture-toast').textContent }));
  check(atEnd.pos === atEnd.last && atStart.pos === -2, `boundaries: thumbs up on the final step ("${atEnd.toast}") and thumbs down on the overview ("${atStart.toast}") are ignored`);
  await neutral();

  // button and gesture share one navigation function
  await page.evaluate(() => app.seq.goTo(8));
  await page.click('#btn-next');
  const viaButton = await page.evaluate(() => ({ pos: app.seq.pos, src: app.state.get('lastNavigation').source, nar: app.narrator.id }));
  await set(UP);
  await waitFor(page, () => app.seq.pos === 10, null, 30000);
  const viaGesture = await page.evaluate(() => ({ pos: app.seq.pos, src: app.state.get('lastNavigation').source }));
  check(viaButton.pos === 9 && viaButton.src === 'button' && viaGesture.pos === 10 && viaGesture.src === 'gesture',
    'NEXT STEP button and thumbs up use the same App.next() (step 9 → 10 → 11)');
  await neutral();

  // disable: camera released, gestures ignored
  await page.click('#gp-toggle');
  const calls = await page.evaluate(() => window.__detectCalls);
  await set(UP);
  await page.waitForTimeout(1500);
  const dis = await page.evaluate((c) => ({ pos: app.seq.pos, cam: app.gestures.camera.stream, calls: window.__detectCalls - c, phase: app.gestures.status.phase, chip: document.getElementById('gesture-chip').hidden }), calls);
  check(dis.pos === 10 && dis.cam === null && dis.calls === 0 && dis.phase === 'off' && dis.chip,
    'disable → camera released, no tracking, thumbs up ignored');
  check(errors.length === 0, `no page errors ${errors.length ? JSON.stringify(errors.slice(0, 3)) : ''}`);
  await page.close();

  // permission denied / no camera API: manual navigation unaffected
  const deny = `navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));`;
  const p2 = await openApp(browser, speechMock() + fakeTracker + deny);
  await p2.page.click('#btn-gestures');
  await p2.page.click('#gp-toggle');
  await waitFor(p2.page, () => app.gestures.status.phase === 'error');
  const msg = await p2.page.textContent('#gp-msg');
  await p2.page.click('#btn-next');
  const mpos = await p2.page.evaluate(() => app.seq.pos);
  check(/denied/i.test(msg) && mpos === -1 && p2.errors.length === 0, `camera permission denied → "${msg.slice(0, 60)}…"; NEXT STEP button still works`);
  await p2.page.close();
  const p3 = await openApp(browser, speechMock() + 'Object.defineProperty(navigator, "mediaDevices", { value: undefined });');
  const un = await p3.page.evaluate(() => ({ dis: document.getElementById('gp-toggle').disabled, msg: document.getElementById('gp-msg').textContent }));
  await p3.page.click('#btn-next');
  const upos = await p3.page.evaluate(() => app.seq.pos);
  check(un.dis && un.msg.length > 10 && upos === -1, 'browser without camera access: gesture control disabled with an explanation, buttons work');
  await p3.page.close();
}

/** A page with an emulated WebXR AR device (IWER: Meta Quest 3 runtime + a synthetic living room). */
async function iwerPage(browser, { tutorial = 'parts', viewport = { width: 1000, height: 700 }, init = '' } = {}) {
  const nm = (p) => path.join(ROOT, 'node_modules', p);
  if (!fs.existsSync(nm('iwer')) || !fs.existsSync(nm('@iwer/sem'))) return null;
  const page = await browser.newPage({ viewport });
  await page.addInitScript(pinProfile('high'));
  await page.addInitScript(pinTutorial(tutorial));
  await page.addInitScript(speechMock() + fakeTracker + init);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/__iwer/iwer.js', (r) => r.fulfill({ path: nm('iwer/build/iwer.module.js'), contentType: 'text/javascript' }));
  await page.route('**/__iwer/sem.js', (r) => r.fulfill({ path: nm('@iwer/sem/build/es/index.js'), contentType: 'text/javascript' }));
  await page.route('**/__iwer/room.json', (r) => r.fulfill({ path: nm('@iwer/sem/captures/living_room.json'), contentType: 'application/json' }));
  await page.route(`${BASE}/`, async (route) => {
    const res = await route.fetch();
    let html = await res.text();
    html = html.replace('"three/addons/": "./vendor/three/addons/"', '"three/addons/": "./vendor/three/addons/", "iwer": "./__iwer/iwer.js"');
    html = html.replace('<script type="module" src="js/main.js"></script>', `<script type="module">
      import { XRDevice, metaQuest3 } from 'iwer';
      import { SyntheticEnvironmentModule } from './__iwer/sem.js';
      const d = new XRDevice(metaQuest3); d.installRuntime({ forceInstall: true }); d.installSEM(SyntheticEnvironmentModule);
      window.xrDevice = d;
      window.semReady = fetch('./__iwer/room.json').then((r) => r.json()).then((j) => d.sem.loadEnvironment(j));
    </script><script type="module" src="js/main.js"></script>`);
    route.fulfill({ response: res, body: html, headers: { ...res.headers(), 'content-type': 'text/html' } });
  });
  await page.goto(`${BASE}/`);
  await page.waitForFunction(() => window.app && window.app.arCaps, null, { timeout: 120000 });
  await page.evaluate(() => window.semReady);
  return { page, errors };
}

async function testAR(browser) {
  console.log('\n[6] WebXR AR flow (IWER emulation)');
  const ip = await iwerPage(browser);
  if (!ip) { console.log('  – skipped: run `npm install` to get iwer and @iwer/sem (devDependencies)'); return; }
  const { page, errors } = ip;
  const caps = await page.evaluate(() => ({ mode: app.arCaps.mode, state: app.arCaps.state, btn: document.getElementById('btn-ar').dataset.ar, label: document.getElementById('btn-ar-label').textContent }));
  check(caps.mode === 'webxr' && caps.state === 'supported' && caps.btn === 'supported', `AR detected: ${caps.mode}, state ${caps.state}, button "${caps.label}" (green status)`);
  await page.evaluate(() => window.xrDevice.quaternion.set(-0.5, 0, 0, 0.866));
  await page.evaluate(() => app.gestures.enable());
  const gOn = await waitFor(page, () => app.gestures.status.phase === 'on', null, 10000);
  await page.click('#btn-ar');
  await page.waitForFunction(() => window.app.xr && window.app.xr.reticle.visible, null, { timeout: 20000 }).catch(() => {});
  let s = await page.evaluate(() => ({ presenting: app.viewer.renderer.xr.isPresenting, reticle: app.xr.reticle.visible, btn: document.getElementById('btn-ar').dataset.ar, cam: app.cameraCtl.mode }));
  check(s.presenting && s.reticle, 'immersive-ar session started from the AR button, floor found by hit-test');
  check(s.btn === 'active' && s.cam === 'ar', `AR state shown as active; automatic 3D camera hands over to the device (${s.cam})`);
  const gAR = await page.evaluate(() => ({ phase: app.gestures.status.phase, reason: app.gestures.status.reason, cam: app.gestures.camera.stream }));
  check(gOn && gAR.phase === 'paused' && gAR.reason === 'ar' && gAR.cam === null, 'gesture camera released while WebXR owns the camera (tracking paused)');
  await page.evaluate(async () => { const c = window.xrDevice.controllers.right; c.updateButtonValue('trigger', 1); await new Promise((r) => setTimeout(r, 300)); c.updateButtonValue('trigger', 0); });
  await page.waitForFunction(() => !window.app.xr.placing, null, { timeout: 10000 }).catch(() => {});
  s = await page.evaluate(() => ({ placed: !app.xr.placing, visible: app.viewer.stage.visible, y: app.viewer.stage.position.y }));
  check(s.placed && s.visible, `model placed on the detected floor (stage y = ${s.y.toFixed(2)} m)`);
  s = await page.evaluate(async () => {
    app.seq.speed = 30; app.seq.goTo(10);
    document.getElementById('ar-next').click();
    await new Promise((r) => setTimeout(r, 1500));
    app.xr.setScale(0.5);
    return { pos: app.seq.pos, title: document.getElementById('ar-step-badge').textContent, scale: app.viewer.stage.scale.x, narr: app.narrator.id };
  });
  check(s.pos === 11 && s.title === 'Step 12 / 69' && s.scale === 0.5 && s.narr === 11, `NEXT, narration and scaling inside AR (${s.title}, scale ${s.scale})`);
  await page.evaluate(() => app.xr.end());
  await page.waitForFunction(() => !window.app.inAR, null, { timeout: 10000 }).catch(() => {});
  s = await page.evaluate(() => ({ inAR: app.inAR, stage: app.viewer.stage.position.length(), btn: document.getElementById('btn-ar').dataset.ar, cam: app.cameraCtl.mode }));
  check(!s.inAR && s.stage === 0 && s.btn === 'supported' && s.cam === 'auto', 'session ends cleanly; 3D viewer, AR button and automatic camera restored');
  const gBack = await waitFor(page, () => app.gestures.status.phase === 'on' && app.gestures.camera.active, null, 10000);
  check(gBack, 'gesture tracking resumes automatically after the AR session');
  check(errors.length === 0, `no page errors during AR ${errors.length ? JSON.stringify(errors.slice(0, 3)) : ''}`);
  await page.close();
}

/** v2.9: every unit-installation step in AR — WebXR (Android, IWER emulation) and AR Quick Look (iPhone / iPad). */
async function testUnitAR(browser) {
  console.log('\n[16] unit installation in AR (v2.9): WebXR on Android (IWER emulation) and AR Quick Look on iPhone / iPad');
  const ip = await iwerPage(browser, { tutorial: 'unit', viewport: { width: 412, height: 860 } });
  if (!ip) { console.log('  – skipped: run `npm install` to get iwer and @iwer/sem (devDependencies)'); return; }
  const { page, errors } = ip;
  await page.waitForFunction(() => document.getElementById('loader').style.display === 'none', null, { timeout: 120000 });
  await page.evaluate(() => app.seq.goTo(16));   // v4.0: the impeller guard is step 17
  await page.evaluate(() => window.xrDevice.quaternion.set(-0.5, 0, 0, 0.866));
  const caps = await page.evaluate(() => ({ mode: app.arCaps.mode, state: app.arCaps.state }));
  await page.click('#btn-ar');
  await waitFor(page, () => app.xr && app.xr.reticle.visible, null, 20000);
  await page.evaluate(async () => { const c = window.xrDevice.controllers.right; c.updateButtonValue('trigger', 1); await new Promise((r) => setTimeout(r, 300)); c.updateButtonValue('trigger', 0); });
  await waitFor(page, () => !app.xr.placing, null, 10000);
  const a0 = await page.evaluate(() => {
    const $ = (id) => document.getElementById(id), s = app.model.steps[16];
    return { presenting: app.viewer.renderer.xr.isPresenting, placed: !app.xr.placing && app.viewer.stage.visible, scale: app.viewer.stage.scale.x, cam: app.cameraCtl.mode,
      badge: $('ar-step-badge').textContent, title: $('ar-step-title').textContent, text: $('ar-step-text').textContent === s.text, body: !$('ar-step-body').hidden,
      specs: $('ar-step-specs').textContent, plan: $('ar-step-plan').textContent, controls: !$('ar-controls').hidden, replay: !$('ar-replay').disabled };
  });
  check(caps.mode === 'webxr' && caps.state === 'supported' && a0.presenting && a0.placed && a0.scale === 1 && a0.cam === 'ar' && a0.badge === 'Step 17 / 37' && a0.title === 'Install the impeller guard'
    && a0.text && a0.body && /Impeller Guard Sheet Metal Screw/.test(a0.specs) && /Tools: Cordless drill/.test(a0.specs) && a0.plan === 'Planned time 1:15 of the 45:00 cycle' && a0.controls && a0.replay,
    `WebXR (unit tutorial): step 17 placed on the detected floor at 1:1, the device camera takes over; the AR panel shows "${a0.badge}", the title, the instruction, components / tools and "${a0.plan}"`);
  const all = await page.evaluate(() => {
    const bad = [];
    for (let k = 0; k < app.model.stepCount; k++) {
      app.seq.goTo(k);
      if (document.getElementById('ar-step-badge').textContent !== `Step ${k + 1} / ${app.model.stepCount}` || document.getElementById('ar-step-text').textContent !== app.model.steps[k].text
        || !app.viewer.stage.visible || !app.viewer.renderer.xr.isPresenting) bad.push(k + 1);
    }
    return { n: app.model.stepCount, bad };
  });
  check(all.n === 37 && all.bad.length === 0, `every step is reachable inside AR: ${all.n} of ${all.n} steps show their own number, instruction and scene without leaving the session ${all.bad.join(',')}`);
  const a1 = await page.evaluate(async () => {
    const $ = (id) => document.getElementById(id), wait = (ms) => new Promise((r) => setTimeout(r, ms));
    app.seq.goTo(17); await wait(300);
    $('ar-next').click(); const next = app.seq.pos; await wait(800); const nar = app.narrator.id;
    $('ar-prev').click(); const prev = app.seq.pos;
    let changes = 0; const h = () => changes++; app.seq.addEventListener('change', h);
    $('ar-replay').click(); app.seq.removeEventListener('change', h);
    await wait(700);
    $('ar-voice').click();                                                  // the same toggle as Space / the ✋ gesture
    const p0 = { paused: app.seq.paused, t: app.seq.t, tag: !$('ar-play-state').hidden, label: $('ar-voice').getAttribute('aria-label') };
    await wait(900);
    const p1 = app.seq.t;
    $('ar-voice').click(); await wait(700);
    const p2 = { paused: app.seq.paused, t: app.seq.t, tag: !$('ar-play-state').hidden };
    const sc = []; for (let k = 0; k < 3; k++) { $('ar-scale-toggle').click(); sc.push(app.viewer.stage.scale.x); }
    $('ar-details').click(); const hidden = $('ar-step-body').hidden; $('ar-details').click(); const shown = !$('ar-step-body').hidden;
    $('ar-reposition').click(); const repl = { placing: app.xr.placing, stage: app.viewer.stage.visible, hint: !$('ar-hint').hidden };
    return { next, nar, prev, changes, pos: app.seq.pos, p0, p1, p2, sc, hidden, shown, repl };
  });
  check(a1.next === 18 && a1.nar === 18 && a1.prev === 17 && a1.changes === 1 && a1.pos === 17, `AR controls: NEXT / PREVIOUS step (narration follows), Replay restarts the step animation in place${process.env.AR_DEBUG ? JSON.stringify(a1) : ''}`);
  check(a1.p0.paused && a1.p0.tag && /Resume/i.test(a1.p0.label) && a1.p1 === a1.p0.t && !a1.p2.paused && a1.p2.t > a1.p1 && !a1.p2.tag,
    `AR Pause / Resume: the step animation stops at ${a1.p0.t.toFixed(2)} s (a "Paused" tag in the panel) and goes on from there`);
  check(a1.sc.join() === '0.5,0.25,1' && a1.hidden && a1.shown && a1.repl.placing && !a1.repl.stage && a1.repl.hint,
    'placement and scale: 1:1 → 1:2 → 1:4 → 1:1, Reposition hides the model until the floor is tapped again; the instructions panel can be hidden and shown');
  await page.evaluate(async () => { const c = window.xrDevice.controllers.right; c.updateButtonValue('trigger', 1); await new Promise((r) => setTimeout(r, 300)); c.updateButtonValue('trigger', 0); });
  await waitFor(page, () => !app.xr.placing, null, 10000);
  const a2 = await page.evaluate(async () => {
    const $ = (id) => document.getElementById(id), ov = $('ar-overlay');
    app.seq.goTo(app.seq.last); const lastNext = $('ar-next').disabled;
    ov.dispatchEvent(new CustomEvent('ar-tracking-state', { detail: { lost: true } })); const lost = { shown: !$('ar-hint').hidden, text: $('ar-hint').textContent };
    ov.dispatchEvent(new CustomEvent('ar-tracking-state', { detail: { lost: false } })); const back = $('ar-hint').hidden;
    $('toast').hidden = true; $('toast').textContent = '';
    app.xr.session.end();                                                    // ended by the system, not by the user
    await new Promise((r) => setTimeout(r, 800));
    return { lastNext, lost, back, inAR: app.inAR, toast: $('toast').hidden ? '' : $('toast').textContent, stage: app.viewer.stage.position.length(), pos: app.seq.pos };
  });
  check(a2.lastNext && a2.lost.shown && /Tracking lost/.test(a2.lost.text) && a2.back, `final step: NEXT in AR is disabled (the run is finished outside AR); tracking lost → "${a2.lost.text}", hidden again when tracking returns`);
  check(!a2.inAR && /ended by the browser or the device/.test(a2.toast) && a2.stage === 0 && a2.pos === all.n - 1,
    `a session ended by the system: back to the 3D viewer at the same step with an explanation ("${a2.toast.slice(0, 60)}…")`);
  await page.click('#btn-ar');
  await waitFor(page, () => app.inAR, null, 20000);
  await page.evaluate(() => { document.getElementById('toast').hidden = true; });
  await page.evaluate(() => app.xr.end());
  await waitFor(page, () => !app.inAR, null, 10000);
  const quiet = await page.evaluate(() => document.getElementById('toast').hidden);
  check(quiet && errors.length === 0, `Exit AR (the user's choice) ends quietly; no page errors in AR ${errors.length ? JSON.stringify(errors.slice(0, 3)) : ''}`);
  await page.close();

  // ---- iPhone / iPad: Safari without WebXR, AR Quick Look supported → one USDZ per position with the step's motion
  const ios = await browser.newContext({ viewport: { width: 390, height: 844 },
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
  await ios.addInitScript(pinProfile('high')); await ios.addInitScript(pinTutorial('unit'));
  await ios.addInitScript(speechMock() + `Object.defineProperty(navigator, 'xr', { value: undefined, configurable: true });
    { const o = DOMTokenList.prototype.supports; DOMTokenList.prototype.supports = function (t) { return t === 'ar' ? true : o.call(this, t); }; }`);
  const q = await ios.newPage(); const qerr = []; q.on('pageerror', (e) => qerr.push(e.message));
  await q.goto(`${BASE}/`);
  await q.waitForFunction(() => window.app && app.arCaps && document.getElementById('loader').style.display === 'none', null, { timeout: 120000 });
  await q.evaluate(() => app.seq.goTo(16));   // v4.0: the impeller guard is step 17
  await q.click('#btn-ar');
  await q.waitForSelector('#ql-step');
  const d0 = await q.evaluate(() => ({ mode: app.arCaps.mode, text: document.getElementById('ar-dialog-body').innerText, btn: document.getElementById('ql-step').textContent }));
  await q.click('#ql-step');
  await q.waitForFunction(() => /Ready|could not/.test(document.getElementById('ql-status').textContent), null, { timeout: 180000 });
  const d1 = await q.evaluate(async () => {
    const b = document.getElementById('ql-step'), url = b.dataset.url;
    const buf = url ? new Uint8Array(await (await fetch(url)).arrayBuffer()) : new Uint8Array();
    const txt = new TextDecoder().decode(buf.subarray(0, Math.min(buf.length, 4e6)));
    const head = txt.slice(txt.indexOf('#usda 1.0'), txt.indexOf('#usda 1.0') + 4000);
    return { status: document.getElementById('ql-status').textContent, btn: b.textContent, mb: buf.length / 1e6, zip: buf[0] === 0x50 && buf[1] === 0x4b,
      info: app.quickLook.info, anim: /endTimeCode = [1-9]/.test(head) && /timeCodesPerSecond = 30/.test(head), plane: /planeAnchoring:alignment = "horizontal"/.test(txt) };
  });
  check(d0.mode === 'quicklook' && /Prepare step 17/.test(d0.btn) && /real size on your floor/.test(d0.text) && /NEXT STEP/.test(d0.text),
    'iPhone / iPad (Safari, no WebXR): the AR window offers AR Quick Look for the current step and says how to go on (back in Safari, NEXT STEP)');
  check(d1.zip && d1.anim && d1.plane && /Open step 17 in AR/.test(d1.btn) && d1.info.samples > 100 && d1.info.animated >= 5 && d1.info.parts >= 5 && d1.info.partsAtCad === d1.info.parts,
    `USDZ of step 17 generated on the device (${d1.mb.toFixed(1)} MB, floor-anchored): ${d1.info.animated} moving objects sampled ${d1.info.samples}× over ${d1.info.duration} s from the same tracks; all ${d1.info.parts} moving parts end at their CAD pose${process.env.AR_DEBUG ? JSON.stringify({ ...d1, info: d1.info }) : ''}`);
  check(qerr.length === 0, `no page errors on the simulated iPhone ${qerr.length ? JSON.stringify(qerr.slice(0, 3)) : ''}`);
  await ios.close();
}

async function testCamera(browser) {
  console.log('\n[9] automatic step camera');
  const { page, errors } = await openApp(browser, speechMock() + fakeTracker);
  // every step: target = the components listed in assembly.json steps[k].nodes
  const rv = await page.evaluate(() => {
    const r = app.cameraCtl.review();
    const ok = r.filter((x) => x.source === 'steps[k].nodes' && x.parts > 0 && Number.isFinite(x.radiusMm) && x.radiusMm > 0);
    const views = new Set(r.map((x) => `${x.elevationDeg}/${x.azimuthDeg}`));
    const sameParts = app.model.steps.every((s, k) => app.cameraCtl.stepParts[k].size === new Set(s.nodes.flatMap((id) => app.model.partsUnder(id))).size);
    return { n: r.length, ok: ok.length, views: views.size, sameParts, flagged: r.filter((x) => x.flags.some((f) => f.startsWith('enclosed'))).map((x) => x.step) };
  });
  check(rv.n === 69 && rv.ok === 69 && rv.sameParts, `camera targets computed for ${rv.ok} / ${rv.n} steps from steps[k].nodes (no invented targets)`);
  check(rv.views >= 8, `${rv.views} different viewpoints chosen from the geometry (not one fixed position)`);
  console.log(`    review: enclosed steps (x-ray highlight, flagged for manual review): ${rv.flagged.join(', ') || 'none'}`);

  // representative steps: first, single part, fasteners, large part, sub-assembly install, other area, final
  const cases = { 0: 'first', 2: 'fasteners ×6', 3: 'large structural part', 17: 'single part', 21: 'sub-assembly', 40: 'motor area washers', 55: 'rivets all over the unit', 68: 'final' };
  const bad = [];
  for (const [k, what] of Object.entries(cases)) {
    await page.evaluate((k) => app.next && app.seq.goTo(+k), k);
    // steady state: entry animation finished, camera arrived on the final (fully evaluated) view
    await waitFor(page, (k) => app.cameraCtl.goal && app.cameraCtl.goal.pos === +k && app.cameraCtl.goal.final && !app.cameraCtl.tween && !app.seq.animating, k, 60000);
    await page.waitForTimeout(300);
    const r = await page.evaluate((k) => {
      const THREE = app.viewer.camera.constructor;   // just to reach Vector3 via a projection helper below
      const cam = app.viewer.camera;
      cam.updateMatrixWorld(); cam.updateProjectionMatrix();
      const vp = document.getElementById('viewport').getBoundingClientRect();
      const card = document.getElementById('step-card').getBoundingClientRect();
      const left = card.width < vp.width * 0.6 ? card.right - vp.left : 0;
      const top = card.width < vp.width * 0.6 ? 0 : card.bottom - vp.top;
      const ids = [...app.cameraCtl.stepParts[k]];
      let inside = 0;
      // final (CAD) position of each component: its box centre with this step's entries at f = 0
      for (const id of ids) {
        const box = app.viewer.boxOf(app.loaded.objects.get(id));
        const c = box.getCenter(app.viewer.camera.position.clone());
        // parts may be mid-loop: use the CAD position = current minus the step offset
        const e = app.explode.entries.find((x) => x.step === +k && app.model.partsUnder(x.id).includes(id));
        if (e) c.addScaledVector(e.vec.clone(), -app.explode.f[app.explode.index.get(e.id)]);
        const p = c.project(cam);
        const x = (p.x + 1) / 2 * vp.width, y = (1 - p.y) / 2 * vp.height;
        if (p.z < 1 && x >= left - 2 && x <= vp.width + 2 && y >= top - 2 && y <= vp.height + 2) inside++;
      }
      const dist = cam.position.distanceTo(app.viewer.controls.target);
      return { inside, n: ids.length, dist, radius: app.cameraCtl.goal.radius, modelR: app.cameraCtl.modelRadius };
    }, k);
    if (r.inside < r.n || r.dist < r.radius) bad.push(`step ${+k + 1} (${what}): ${r.inside}/${r.n} visible`);
    else console.log(`    step ${String(+k + 1).padStart(2)} ${what.padEnd(26)} ${r.n} components in view, camera ${r.dist.toFixed(2)} m from target (focus radius ${(r.radius * 1000).toFixed(0)} mm)`);
  }
  check(bad.length === 0, `representative steps: all components of the step inside the uncovered viewport ${bad.join('; ')}`);

  // smooth transition: no jumps, orbit around the target
  const smooth = await page.evaluate(async () => {
    app.seq.goTo(10);
    await new Promise((r) => setTimeout(r, 50));
    const samples = [];
    await new Promise((resolve) => {
      const t0 = performance.now();
      const tick = () => {
        samples.push(app.viewer.camera.position.clone());
        if (app.cameraCtl.tween || performance.now() - t0 < 300) requestAnimationFrame(tick); else resolve();
      };
      requestAnimationFrame(tick);
    });
    let path = 0, maxStep = 0;
    for (let i = 1; i < samples.length; i++) { const d = samples[i].distanceTo(samples[i - 1]); path += d; maxStep = Math.max(maxStep, d); }
    return { frames: samples.length, path, maxStep };
  });
  check(smooth.frames > 5 && smooth.maxStep < Math.max(0.35 * smooth.path, 0.02), `smooth move: ${smooth.frames} frames, largest frame step ${(smooth.maxStep * 100).toFixed(1)} cm of a ${(smooth.path * 100).toFixed(0)} cm path`);

  // the step loop: each cycle moves the step's parts out and back in; PREVIOUS removes a part without snapping back
  const loopShape = await page.evaluate(async () => {
    app.seq.goTo(40);
    const e = app.explode.entries.findIndex((x) => x.step === 40);
    const seen = [];
    await new Promise((resolve) => {
      const tick = () => { seen.push([app.seq.loopCount, app.explode.f[e]]); if (app.seq.loopCount < 3) requestAnimationFrame(tick); else resolve(); };
      requestAnimationFrame(tick);
    });
    const byCycle = {};
    for (const [c, f] of seen) (byCycle[c] = byCycle[c] || []).push(f);
    const cycles = [1, 2].map((c) => ({ max: Math.max(...byCycle[c]), last: byCycle[c][byCycle[c].length - 1] }));
    app.seq.goTo(41);
    await new Promise((r) => { const w = () => (app.seq.animating ? requestAnimationFrame(w) : r()); w(); });
    const e41 = app.explode.entries.findIndex((x) => x.step === 41);
    app.seq.speed = 0.5; app.seq.goTo(40);
    const path = [];
    await new Promise((resolve) => { const tick = () => { path.push(app.explode.f[e41]); if (app.seq.animating) requestAnimationFrame(tick); else resolve(); }; requestAnimationFrame(tick); });
    app.seq.speed = 1;
    let back = 0;
    for (let i = 1; i < path.length; i++) back = Math.max(back, path[i - 1] - path[i]);
    return { cycles, prevEnd: path[path.length - 1], back };
  });
  check(loopShape.cycles.every((c) => c.max > 0.95 && c.last < 0.02) && loopShape.prevEnd > 0.99 && loopShape.back < 1e-6,
    `loop: every cycle moves the parts out (f ${loopShape.cycles.map((c) => c.max.toFixed(2)).join(', ')}) and back to the CAD position; PREVIOUS removes the next step's part smoothly (no snap-back)`);

  // the user takes over: drag → paused, camera left alone while the step loops; Refocus / next step resume
  await waitFor(page, () => !app.cameraCtl.tween, null, 20000);
  const vp = await page.evaluate(() => { const r = document.querySelector('#viewport canvas').getBoundingClientRect(); return { x: r.left + r.width * 0.72, y: r.top + r.height * 0.5 }; });
  await page.mouse.move(vp.x, vp.y); await page.mouse.down(); await page.mouse.move(vp.x + 120, vp.y + 30, { steps: 6 }); await page.mouse.up();
  // orbit damping is frame-based: wait until the user's orbit has fully come to rest
  await page.evaluate(async () => {
    let last = app.viewer.camera.position.clone();
    for (let i = 0; i < 200; i++) {
      await new Promise((r) => setTimeout(r, 150));
      const now = app.viewer.camera.position.clone();
      if (now.distanceTo(last) < 1e-5) break;
      last = now;
    }
  });
  const p1 = await page.evaluate(() => ({ mode: app.cameraCtl.mode, chip: !document.getElementById('cam-chip').hidden, pos: app.viewer.camera.position.toArray(), loops: app.seq.loopCount, step: app.seq.pos }));
  await waitFor(page, (l) => app.seq.loopCount > l, p1.loops, 30000);
  const p2 = await page.evaluate(() => ({ pos: app.viewer.camera.position.toArray(), loops: app.seq.loopCount, step: app.seq.pos }));
  const still = p1.pos.every((v, i) => Math.abs(v - p2.pos[i]) < 1e-3);
  check(p1.mode === 'paused' && p1.chip && still && p2.step === p1.step && p2.loops > p1.loops,
    `manual orbit pauses the automatic camera ("Auto camera paused" + Refocus shown); view kept while the step keeps looping (${p1.mode}, still ${still}, loops ${p1.loops}→${p2.loops})`);
  await page.click('#cam-refocus');
  const re = await waitFor(page, () => app.cameraCtl.mode === 'auto' && document.getElementById('cam-chip').hidden && !app.cameraCtl.tween, null, 20000);
  check(re, 'Refocus restores the recommended view of the current step');
  await page.mouse.move(vp.x, vp.y); await page.mouse.wheel(0, -300); await page.waitForTimeout(300);
  const zoomPaused = await page.evaluate(() => app.cameraCtl.mode);
  await page.click('#btn-next');
  const resumed = await page.evaluate(() => ({ mode: app.cameraCtl.mode, goal: app.cameraCtl.goal.pos, pos: app.seq.pos, src: app.state.get('lastNavigation').source }));
  check(zoomPaused === 'paused' && resumed.mode === 'auto' && resumed.goal === resumed.pos, 'zooming pauses it too; NEXT STEP resumes automatic focus on the new step');

  // every navigation input moves the camera through the same path
  const inputs = [];
  await page.keyboard.press('ArrowRight'); inputs.push(await page.evaluate(() => [app.state.get('lastNavigation').source, app.cameraCtl.goal.pos === app.seq.pos]));
  await page.click('#btn-prev'); inputs.push(await page.evaluate(() => [app.state.get('lastNavigation').source, app.cameraCtl.goal.pos === app.seq.pos]));
  await page.click('#btn-gestures'); await page.click('#gp-toggle');
  await waitFor(page, () => app.gestures.status.phase === 'on', null, 15000);
  const before = await page.evaluate(() => app.seq.pos);
  await page.evaluate((h) => { window.__fakeHands = h; }, [hand('thumb_up.jpg')]);
  await waitFor(page, (b) => app.seq.pos === b + 1, before, 30000);
  await page.evaluate(() => { window.__fakeHands = []; });
  inputs.push(await page.evaluate(() => [app.state.get('lastNavigation').source, app.cameraCtl.goal.pos === app.seq.pos]));
  await page.click('#gp-toggle');
  check(inputs.every((x) => x[1]) && inputs.map((x) => x[0]).join(',') === 'key,button,gesture', `camera follows every input: ${inputs.map((x) => x[0]).join(', ')}`);

  // narration once per step, loop never advances, with the camera running
  await page.evaluate(() => app.seq.goTo(30));
  const loopOk = await waitFor(page, () => app.seq.loopCount >= 2, null, 90000);
  const lo = await page.evaluate(() => ({ pos: app.seq.pos, spoken: __audioLog.filter((x) => x.t === 'play' && x.key === 'step-31').length }));
  check(loopOk && lo.pos === 30 && lo.spoken === 1, 'with the camera active the loop still never advances and the narration is spoken once');

  // turn the automatic camera off: steps no longer move the view; setting persists
  await page.click('#tool-focus');
  const offPos = await page.evaluate(() => app.viewer.camera.position.toArray());
  await page.click('#btn-next');
  await page.waitForTimeout(1500);
  const off = await page.evaluate((p0) => ({ mode: app.cameraCtl.mode, same: app.viewer.camera.position.toArray().every((v, i) => Math.abs(v - p0[i]) < 1e-3), saved: localStorage.getItem('mf550.camera.auto') }), offPos);
  await page.click('#tool-focus');
  const on = await page.evaluate(() => app.cameraCtl.mode);
  check(off.mode === 'off' && off.same && off.saved === 'false' && on === 'auto', 'Auto camera toggle: off keeps the view on step changes (saved), on refocuses');
  check(errors.length === 0, `no page errors ${errors.length ? JSON.stringify(errors.slice(0, 3)) : ''}`);
  await page.close();
}

async function testARCapabilities(browser) {
  console.log('\n[10] AR capability detection (Chrome) and camera overlay');
  const gumSpy = `(() => { const md = navigator.mediaDevices; if (!md) return; const o = md.getUserMedia.bind(md); window.__gum = [];
    md.getUserMedia = (c) => { window.__gum.push(JSON.stringify((c && c.video && c.video.facingMode) || null)); return o(c); }; })();`;
  const { page, errors } = await openApp(browser, speechMock() + fakeTracker + gumSpy);
  const det = await page.evaluate(async () => {
    const { detectAR, arErrorText } = await import('./js/ar/ARSupport.js');
    const nav = (o) => ({
      userAgent: o.ua, userAgentData: o.brands ? { brands: o.brands.map((b) => ({ brand: b })) } : undefined, platform: o.platform || '', maxTouchPoints: o.touch || 0,
      xr: o.xr === undefined ? undefined : { isSessionSupported: async () => o.xr },
      permissions: { query: async () => ({ state: o.cam || 'prompt' }) },
      mediaDevices: { getUserMedia: () => {} },
    });
    const doc = (o) => ({ createElement: () => ({ relList: { supports: (t) => !!o.ql && t === 'ar' } }), permissionsPolicy: { allowsFeature: () => o.policy !== false } });
    const win = (o) => ({ isSecureContext: o.secure !== false });
    const run = async (o) => { const r = await detectAR({ nav: nav(o), doc: doc(o), win: win(o) }); return `${r.mode}/${r.state}: ${r.reason}`; };
    const androidChrome = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
    const deskChrome = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
    return {
      androidOk: await run({ ua: androidChrome, brands: ['Google Chrome'], xr: true }),
      androidDenied: await run({ ua: androidChrome, brands: ['Google Chrome'], xr: true, cam: 'denied' }),
      androidPolicy: await run({ ua: androidChrome, brands: ['Google Chrome'], xr: true, policy: false }),
      androidNoArcore: await run({ ua: androidChrome, brands: ['Google Chrome'], xr: false }),
      desktopChrome: await run({ ua: deskChrome, brands: ['Google Chrome'], xr: false }),
      iphone: await run({ ua: iphone, ql: true }),
      insecure: await run({ ua: androidChrome, brands: ['Google Chrome'], xr: true, secure: false }),
      err: arErrorText({ name: 'NotAllowedError' }, 'Chrome'),
    };
  });
  for (const [k, v] of Object.entries(det)) console.log(`    ${k.padEnd(15)} ${v.slice(0, 120)}`);
  check(det.androidOk.startsWith('webxr/supported') && det.androidDenied.startsWith('webxr/needs-permission') && det.androidPolicy.startsWith('webxr/needs-permission')
    && det.androidNoArcore.startsWith('none/unavailable') && /ARCore/.test(det.androidNoArcore) && det.desktopChrome.startsWith('none/unavailable') && /phone or tablet/.test(det.desktopChrome)
    && det.iphone.startsWith('quicklook/supported') && det.insecure.startsWith('webxr/unavailable') && /HTTPS/.test(det.insecure) && /allow camera access/.test(det.err),
  'states: supported (Android Chrome + ARCore), needs-permission (camera denied / embedded), unavailable with reason (no ARCore, desktop Chrome, no HTTPS), Quick Look on iPhone');

  // this headless desktop Chromium: no immersive AR → never presented as AR
  const ui = await page.evaluate(() => ({ state: document.getElementById('btn-ar').dataset.ar, label: document.getElementById('btn-ar-label').textContent, title: document.getElementById('btn-ar').title }));
  await page.click('#btn-ar');
  await page.waitForSelector('#ar-dialog[open]');
  const dlg = await page.evaluate(() => ({ text: document.getElementById('ar-dialog-body').innerText, overlay: !!document.getElementById('ar-overlay-start') }));
  check(ui.state === 'unavailable' && ui.label !== 'View in AR' && /no AR tracking|no WebXR AR/.test(ui.title) && /not available here/.test(dlg.text) && dlg.overlay,
    `unsupported browser: button "${ui.label}" (grey) with the reason; dialog explains and offers the camera overlay`);

  // camera overlay fallback: labelled "not AR"; v2.8: gestures keep working on the overlay's own picture (one camera)
  await page.click('#ar-dialog [value=close]');
  await page.click('#btn-gestures'); await page.click('#gp-toggle');
  await waitFor(page, () => app.gestures.status.phase === 'on', null, 15000);
  const gum0 = await page.evaluate(() => window.__gum.length);
  await page.click('#btn-ar'); await page.waitForSelector('#ar-dialog[open]');
  await page.click('#ar-overlay-start');
  const ov = await waitFor(page, () => app.cameraView.active && !document.getElementById('overlay-video').paused, null, 30000);
  const onOverlay = await waitFor(page, () => app.gestures.status.phase === 'on' && app.gestures.status.source === 'overlay' && !app.gestures.camera.stream, null, 15000);
  const o = await page.evaluate(() => ({
    banner: document.getElementById('overlay-banner').innerText, btn: document.getElementById('btn-ar').dataset.ar,
    g: app.gestures.status.phase + '/' + app.gestures.status.source, xr: app.viewer.renderer.xr.isPresenting, gum: window.__gum.slice(),
    cam: document.getElementById('gp-camera').textContent,
  }));
  await page.click('#btn-next');
  const nav = await page.evaluate(() => app.seq.pos);
  // a gesture while the overlay is on: analysed from the overlay video, same central navigation, hands drawn on the picture
  const calls0 = await page.evaluate(() => window.__detectCalls);
  await page.evaluate((h) => { window.__fakeHands = h; }, [hand('thumb_up.jpg', { mirror: true })]);
  const gNav = await waitFor(page, () => app.seq.pos === 0, null, 30000);
  const og = await page.evaluate((c0) => ({ calls: window.__detectCalls - c0, src: app.state.get('lastNavigation').source, canvas: !document.getElementById('overlay-hands').hidden,
    toast: document.getElementById('gesture-toast').textContent }), calls0);
  await page.evaluate(() => { window.__fakeHands = []; });
  await page.click('#overlay-exit');
  const back = await waitFor(page, () => !app.cameraView.active && app.gestures.status.phase === 'on' && app.gestures.status.source === 'camera' && !!app.gestures.camera.stream, null, 15000);
  const gum = await page.evaluate(() => window.__gum.slice());
  check(ov && onOverlay && /not AR/.test(o.banner) && o.btn === 'overlay' && o.g === 'on/overlay' && !o.xr && nav === -1 && back && /camera overlay picture/.test(o.cam),
    `camera overlay: camera picture behind the 3D view, labelled "not AR"; gestures stay ON using the overlay picture (${o.cam}) and return to their own camera after; buttons work`);
  check(o.gum.length === gum0 + 1 && JSON.parse(o.gum.at(-1)).ideal === 'environment' && gum.length === gum0 + 2 && gNav && og.calls > 0 && og.src === 'gesture' && og.canvas && /NEXT STEP/.test(og.toast),
    `one camera at a time: the overlay opens the only stream (getUserMedia ${o.gum.length - gum0}× for the overlay, no second gesture camera); a left-hand thumbs up on the overlay picture → NEXT ("${og.toast}"), hands drawn on the picture`);
  check(errors.length === 0, `no page errors ${errors.length ? JSON.stringify(errors.slice(0, 3)) : ''}`);
  await page.close();
}

async function testBrandingAndBom(browser) {
  console.log('\n[11] Mist-Fit 550 branding, hidden source file name, BOM without item numbers');
  const { page, errors } = await openApp(browser, speechMock());
  const OLD = 'MF-550-210-B', FILE = 'MF-550-210-B_MIST_FIT_550_FINAL_NAMED.STEP';
  const visible = () => page.evaluate(() => {
    const attrs = [...document.querySelectorAll('*')].flatMap((e) => ['title', 'aria-label', 'alt', 'placeholder'].map((a) => e.getAttribute(a) || ''));
    const dialogs = [...document.querySelectorAll('dialog')].map((d) => d.textContent);
    return [document.title, document.body.innerText, ...attrs, ...dialogs].join('\n');
  });
  const texts = [];
  const brand = await page.evaluate(() => ({ title: document.title, head: document.getElementById('product-title').textContent, overview: document.getElementById('step-title').textContent, speech: app.narrator.text || '' }));
  texts.push(await visible());
  for (const k of [0, 10, 20, 50, 68]) { await page.evaluate((k) => app.seq.goTo(k), k); await page.waitForTimeout(200); texts.push(await visible()); }
  // details of a top-level row and of a part instance, the AR dialog and help
  await page.evaluate(() => app.select({ row: app.model.rowByItem.get('1') }));
  texts.push(await visible());
  await page.evaluate(() => app.select({ row: app.model.rowByItem.get('1.1.2'), partId: app.model.rowByItem.get('1.1.2').nodes[0] }));
  texts.push(await visible());
  const all = texts.join('\n');
  check(brand.title.startsWith('Mist-Fit 550') && brand.head === 'Mist-Fit 550' && /Mist-Fit 550/.test(brand.overview) && !all.includes(OLD),
    `visible name "Mist-Fit 550" (tab title, header, overview, details path); "${OLD}" not shown anywhere`);
  check(!all.includes(FILE) && !/MIST_FIT|\.STEP\b/.test(all), 'the STEP source file name is not shown (viewer, panels, dialogs, tooltips)');

  // v1.4: AEROEX symbol (supplied artwork) in the header and loading screen, favicon
  const logo = await page.evaluate(async () => {
    const img = document.querySelector('.brand-logo');
    const r = img.getBoundingClientRect();
    const title = document.getElementById('product-title').getBoundingClientRect();
    const view = document.getElementById('viewport').getBoundingClientRect();
    const icons = [...document.querySelectorAll('link[rel~="icon"], link[rel="apple-touch-icon"]')];
    const iconOk = await Promise.all(icons.map(async (l) => {
      const res = await fetch(l.href); const b = await createImageBitmap(await res.blob());
      return { href: l.getAttribute('href'), ok: res.ok, square: b.width === b.height, size: b.width };
    }));
    const orig = await Promise.all(['assets/brand/original/images.png', 'assets/brand/original/Logo.jpg'].map(async (u) => (await fetch(u)).ok));
    return {
      loaded: img.complete && img.naturalWidth > 0, alt: img.alt, ratio: r.width / r.height, natural: img.naturalWidth / img.naturalHeight,
      h: r.height, beforeTitle: r.right <= title.left, insideHeader: r.bottom <= view.top + 1,
      loader: !!document.querySelector('#loader .loader-logo'), iconOk, orig,
      productTitle: document.getElementById('product-title').textContent, docTitle: document.title,
    };
  });
  check(logo.loaded && logo.alt === 'AEROEX Technologies' && Math.abs(logo.ratio - logo.natural) < 0.01 && logo.h >= 20 && logo.h <= 32
    && logo.beforeTitle && logo.insideHeader && logo.loader && logo.productTitle === 'Mist-Fit 550' && logo.docTitle.startsWith('Mist-Fit 550'),
  `AEROEX symbol in the header (${logo.h}px high, proportions ${logo.ratio.toFixed(3)} = artwork ${logo.natural.toFixed(3)}) and on the loading screen; product title stays "${logo.productTitle}"`);
  check(logo.iconOk.length >= 3 && logo.iconOk.every((i) => i.ok && i.square) && logo.orig.every(Boolean),
    `favicon / touch icons from the AEROEX symbol (${logo.iconOk.map((i) => `${i.size}px`).join(', ')}); original artwork kept (images.png, Logo.jpg)`);

  const bom = await page.evaluate(() => {
    const t = document.getElementById('bom-table');
    const head = [...t.querySelectorAll('th')].map((x) => x.textContent);
    const rows = [...t.querySelectorAll('tbody tr')];
    const hier = /(^|\s)\d+(\.\d+)+(\s|$)/;
    return {
      head, items: rows.filter((r) => hier.test(r.innerText)).length, rows: rows.length, cItem: t.querySelectorAll('.c-item').length,
      card: document.getElementById('step-components').textContent, detailsHead: document.getElementById('details-item').textContent,
      callouts: [...document.querySelectorAll('.callout-label')].map((c) => c.textContent).join(' | '),
      parts: [...document.querySelectorAll('#parts-table tbody tr')].filter((r) => hier.test(r.innerText)).length,
      dataItems: rows.filter((r) => r.dataset.item).length, rowByItem: app.model.rowByItem.size,
      nested: app.model.bom.filter((r) => r.item.split('.').length > 2).length, parents: app.model.bom.filter((r) => r.parent).length,
    };
  });
  check(bom.head.join('|') === 'Component|Qty|Step' && bom.items === 0 && bom.cItem === 0 && bom.parts === 0
    && !/\d+\.\d+\.\d+|BOM item/.test(bom.card + bom.detailsHead + bom.callouts) && !/^Item /.test(bom.detailsHead),
  `no hierarchical item numbers in the BOM (${bom.rows} rows), parts list, step card, details or balloons — columns: ${bom.head.join(' / ')}`);
  check(bom.dataItems === 78 && bom.rowByItem === 78 && bom.nested > 0 && bom.parents > 0,
    `internal structure intact: ${bom.rowByItem} BOM rows keyed by item, ${bom.nested} nested rows, parent links, part numbers unchanged`);
  // selection, highlight and step sync still work from the BOM
  await page.click('#bom-table tr[data-item="1.1.4"]');
  const sel = await page.evaluate(() => ({ sel: app.state.get('selection'), title: document.getElementById('details-title').textContent, hi: [...app.selection.partSet].length }));
  await page.click('#details-goto');
  const go = await page.evaluate(() => ({ pos: app.seq.pos, cur: document.querySelector('#bom-table tr.is-current')?.dataset.item }));
  check(sel.sel === '1.1.4' && sel.title === 'Filter Element Track' && sel.hi === 1 && go.pos === 6 && go.cur === '1.1.4',
    `BOM row click selects + highlights "${sel.title}"; "Go to step" → step ${go.pos + 1}, BOM row current`);
  check(errors.length === 0, `no page errors ${errors.length ? JSON.stringify(errors.slice(0, 3)) : ''}`);
  await page.close();
}

async function testVoiceAssets(browser) {
  console.log('\n[12] natural-voice recordings');
  const { page, errors } = await openApp(browser, speechMock());
  const r = await page.evaluate(async () => {
    const { narrationText, narrationKeys } = await import('./js/audio/narrationScript.js');
    const { model } = window.app;
    const man = await (await fetch('assets/narration/manifest.json', { cache: 'no-store' })).json();
    const ctx = new OfflineAudioContext(1, 24000, 24000);
    const missing = [], textDiff = [], bad = [], durDiff = [], names = [];
    let positions = 0, bytes = 0;
    const jobs = [];
    for (let pos = -2; pos <= model.stepCount; pos++) {
      positions++;
      const { key } = narrationKeys(model, pos);
      const e = man.entries[key];
      if (!e) { missing.push(key); continue; }
      if (e.text !== narrationText(model, pos)) textDiff.push(key);
      names.push(e.file);
      jobs.push(fetch(`assets/narration/${e.file}`).then(async (res) => {
        const buf = await res.arrayBuffer();
        bytes += buf.byteLength;
        if (!res.ok || buf.byteLength !== e.bytes || !/audio\/mpeg/.test(res.headers.get('content-type') || '')) {
          bad.push(`${key}: HTTP ${res.status}, ${buf.byteLength} bytes, ${res.headers.get('content-type')}`); return;
        }
        try {
          const ab = await ctx.decodeAudioData(buf);
          if (Math.abs(ab.duration - e.duration) > 0.15) durDiff.push(`${key}: ${ab.duration.toFixed(2)} s vs ${e.duration}`);
        } catch (err) { bad.push(`${key}: ${err.name}`); }
      }));
    }
    // v2.4: the unit installation tutorial is narrated with the same natural voice (unit-overview, unit-kit, unit-step-NN)
    const { AssemblyModel } = await import('./js/data/AssemblyModel.js');
    const { CONFIG } = await import('./js/config.js');
    const um = new AssemblyModel(await (await fetch(CONFIG.tutorials.unit.assemblyUrl, { cache: 'no-store' })).json());
    um.meta.displayName = CONFIG.productName;
    const uMissing = [], uDiff = [], uNames = []; let uPositions = 0;
    for (let pos = -2; pos < um.stepCount; pos++) {
      uPositions++;
      const { key } = narrationKeys(um, pos); const e = man.entries[key];
      if (!e) { uMissing.push(key); continue; }
      if (e.text !== narrationText(um, pos)) uDiff.push(key);
      uNames.push(e.file);
      jobs.push(fetch(`assets/narration/${e.file}`).then(async (res) => {
        const buf = await res.arrayBuffer(); bytes += buf.byteLength;
        if (!res.ok || buf.byteLength !== e.bytes) { bad.push(`${key}: HTTP ${res.status}`); return; }
        try { const ab = await ctx.decodeAudioData(buf); if (Math.abs(ab.duration - e.duration) > 0.15) durDiff.push(key); } catch (err) { bad.push(`${key}: ${err.name}`); }
      }));
    }
    await Promise.all(jobs);
    const waCount = Object.keys(man.entries).filter((k) => /^wa-/.test(k)).length;     // v3.1: the work-area section narrations (tested in [18])
    return { positions, count: man.count, waCount, voice: man.voice, format: man.format, missing, textDiff, bad, durDiff, bytes,
      uPositions, uMissing, uDiff, uSteps: um.stepCount,
      uDescriptive: uNames.every((f) => /^en-US-heart\/unit-(overview|kit|step-\d\d-[a-z0-9-]+)\.mp3$/.test(f)),
      descriptive: names.every((f) => /^en-US-heart\/(overview|parts-kit|complete|step-\d\d-[a-z0-9-]+)\.mp3$/.test(f)),
      unique: new Set([...names, ...uNames]).size === names.length + uNames.length, sample: names[10] };
  });
  check(r.positions === 72 && r.count === 72 + r.uPositions + r.waCount && r.waCount === 9 && r.missing.length === 0 && r.textDiff.length === 0,
    `${r.count} recordings: ${r.positions} parts-tutorial positions (overview, parts kit, 69 steps, completion), each of exactly the spoken script; + ${r.uPositions} unit, + ${r.waCount} work area ${[...r.missing, ...r.textDiff].join(' ')}`);
  check(r.uPositions === r.uSteps + 2 && r.uMissing.length === 0 && r.uDiff.length === 0 && r.uDescriptive,
    `v2.4: unit tutorial narrated with the natural voice — ${r.uPositions} recordings (overview, components, ${r.uSteps} steps), each of exactly the text the app speaks ${[...r.uMissing, ...r.uDiff].join(' ')}`);
  check(r.bad.length === 0 && r.durDiff.length === 0,
    `every MP3 downloads (audio/mpeg) and decodes in the browser with its listed duration (${(r.bytes / 1e6).toFixed(2)} MB) ${[...r.bad, ...r.durDiff].slice(0, 3).join('; ')}`);
  check(r.descriptive && r.unique && r.voice.model === 'Kokoro-82M v1.0' && r.voice.voice === 'af_heart' && r.format.loudnessLUFS === -17 && r.format.codec === 'mp3',
    `${r.voice.model} voice "${r.voice.voiceName}" (${r.voice.lang}), loudness-normalised to ${r.format.loudnessLUFS} LUFS, descriptive file names (e.g. ${r.sample})`);
  // real playback in the browser's media pipeline (plain page: the software-rendered 3D loop of
  // headless SwiftShader would delay event delivery): plays to its end, in real time
  const file = await page.evaluate(() => app.narrator.recorded.manifest.entries['step-06'].file);
  const plain = await browser.newPage();
  await plain.goto(`${BASE}/assets/narration/manifest.json`);
  const real = await plain.evaluate(async (f) => {
    const a = new Audio(f);                       // relative to assets/narration/
    let tp = 0;
    a.onplaying = () => { tp = performance.now(); };
    await a.play();
    await new Promise((res, rej) => { a.onended = res; a.onerror = rej; setTimeout(() => rej(new Error('timeout')), 20000); });
    return { secs: (performance.now() - tp) / 1000, dur: a.duration, end: a.currentTime };
  }, file).catch((e) => ({ error: e.message }));
  await plain.close();
  check(!real.error && Math.abs(real.secs - real.dur) < 0.6 && Math.abs(real.end - real.dur) < 0.05,
    `real playback of step 6: ${real.secs?.toFixed(2)} s for a ${real.dur?.toFixed(2)} s recording, played to the end ${real.error || ''}`);
  check(errors.length === 0, `no page errors ${errors.length ? JSON.stringify(errors.slice(0, 3)) : ''}`);
  await page.close();
}


async function testPerformance(browser) {
  console.log('\n[13] performance profiles (v1.5)');
  // automatic choice from the WebGL renderer string (pure function)
  {
    const { page } = await openApp(browser, speechMock());
    const det = await page.evaluate(async () => {
      const { detectProfile, isSoftware } = await import('./js/perf/Profiles.js');
      const nav = { hardwareConcurrency: 8, deviceMemory: 8 };
      const d = (renderer) => detectProfile({ renderer, software: isSoftware(renderer) }, nav).id;
      return {
        pi5: d('ANGLE (Broadcom, V3D 7.1.10.2, OpenGL ES 3.1 Mesa 25.0.7)'), pi4: d('V3D 4.2.14.0'),
        llvmpipe: d('llvmpipe (LLVM 19.1.7, 128 bits)'), swiftshader: d('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)'),
        nvidia: d('ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002504) Direct3D11 vs_5_0 ps_5_0, D3D11)'),
        mali: d('Mali-G610'), small: detectProfile({ renderer: 'Intel(R) UHD Graphics' }, { hardwareConcurrency: 4, deviceMemory: 4 }).id,
      };
    });
    check(det.pi5 === 'balanced' && det.pi4 === 'low' && det.llvmpipe === 'low' && det.swiftshader === 'low' && det.nvidia === 'high' && det.mali === 'balanced' && det.small === 'balanced',
      `automatic profile: Pi 5 (V3D 7) → ${det.pi5}, Pi 4 (V3D 4) → ${det.pi4}, llvmpipe / SwiftShader → ${det.llvmpipe} / ${det.swiftshader}, desktop GPU → ${det.nvidia}, Mali → ${det.mali}, 4 cores + 4 GB → ${det.small}`);

    // the three model tiers: same components, names, BOM ids, transforms; geometry within the stated tolerance
    const tiers = await page.evaluate(async () => {
      const THREE = await import('three');
      const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
      const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js');
      const info = await (await fetch('assets/model/model-tiers.json', { cache: 'no-store' })).json();
      const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
      const load = async (file) => (await loader.loadAsync('assets/model/' + file)).scene;
      const describe = (root) => {
        root.updateMatrixWorld(true);
        const nodes = [], boxes = new Map();
        let tris = 0, meshes = 0;
        root.traverse((o) => {
          nodes.push(`${o.name}|${o.userData.nid || ''}|${o.position.toArray().map((x) => x.toFixed(9))}|${o.quaternion.toArray().map((x) => x.toFixed(9))}|${o.scale.toArray().map((x) => x.toFixed(9))}|${o.isMesh ? o.material.name : ''}`);
          if (o.isMesh) { meshes++; tris += o.geometry.index.count / 3; }
          if (o.userData.nid) boxes.set(o.userData.nid, new THREE.Box3().setFromObject(o));
        });
        return { sig: nodes.join('\n'), tris, meshes, boxes };
      };
      const high = describe(await load(info.high.file));
      const out = { high: { tris: high.tris, meshes: high.meshes } };
      for (const t of ['balanced', 'low']) {
        const d = describe(await load(info.tiers[t].file));
        let dev = 0;
        for (const [id, b] of high.boxes) {
          const o = d.boxes.get(id);
          dev = Math.max(dev, Math.abs(o.min.x - b.min.x), Math.abs(o.min.y - b.min.y), Math.abs(o.min.z - b.min.z), Math.abs(o.max.x - b.max.x), Math.abs(o.max.y - b.max.y), Math.abs(o.max.z - b.max.z));
        }
        out[t] = { same: d.sig === high.sig, tris: d.tris, meshes: d.meshes, maxBoxDevMm: +(dev * 1000).toFixed(3), limitMm: info.tiers[t].maxErrorMm,
          recordedMm: info.tiers[t].measuredBoundsMm, kB: Math.round(info.tiers[t].bytes / 1024) };
      }
      return out;
    });
    for (const t of ['balanced', 'low']) {
      const x = tiers[t];
      // the error target is meshoptimizer's metric, not a hard bound: the measured change is recorded by the tool
      check(x.same && x.meshes === tiers.high.meshes && x.tris < tiers.high.tris * 0.3 && x.maxBoxDevMm <= x.recordedMm + 0.005 && x.maxBoxDevMm <= 1.5 * x.limitMm,
        `${t} model: identical node tree (names, BOM ids, transforms, materials, ${x.meshes} meshes), ${tiers.high.tris} → ${x.tris} triangles, component bounds moved ≤ ${x.maxBoxDevMm} mm (target ${x.limitMm} mm, recorded ${x.recordedMm} mm), ${x.kB} kB`);
    }

    // precomputed camera plans = the runtime planner (both ghosting options)
    const plans = await page.evaluate(() => {
      const c = app.cameraCtl;
      const pre = c.precomputed;
      if (!pre) return { loaded: false };
      const steps = [0, 12, 29, 40, 55, 68];
      let worstVis = 0, worstT = 0, worstR = 0, same = true;
      for (const ghost of [true, false]) {
        app.setOption('ghost', ghost);
        for (const k of steps) {
          const p = c.plan(k);
          c.usePrecomputed(null, '');
          const r = c.plan(k);
          worstT = Math.max(worstT, p.target.distanceTo(r.target));
          worstR = Math.max(worstR, Math.abs(p.radius - r.radius));
          p.candidates.forEach((x, i) => { worstVis = Math.max(worstVis, Math.abs(x.visibility - r.candidates[i].visibility)); });
          same = same && p.precomputed && !r.precomputed;
          c.usePrecomputed(pre, pre.key);
        }
      }
      app.setOption('ghost', true);
      const stale = c.usePrecomputed({ ...pre, key: 'other model' }, pre.key);
      c.usePrecomputed(pre, pre.key);
      return { loaded: true, same, worstVis, worstTmm: worstT * 1000, worstRmm: worstR * 1000, staleIgnored: !stale };
    });
    check(plans.loaded && plans.same && plans.worstVis < 2e-4 && plans.worstTmm < 0.01 && plans.worstRmm < 0.01 && plans.staleIgnored,
      `precomputed camera plans equal the runtime planner (6 steps × 2 ghost options: visibility Δ ${plans.worstVis?.toExponential(1)}, target Δ ${plans.worstTmm?.toFixed(4)} mm); a file for another model is ignored`);
    await page.close();
  }

  // profiles as loaded by the app
  for (const prof of ['balanced', 'low']) {
    const { page, errors } = await openApp(browser, speechMock(), undefined, { profile: null, query: `?profile=${prof}` });
    await waitFor(page, () => document.getElementById('loader').style.display === 'none', null, 20000);
    const r = await page.evaluate(() => ({ id: app.perf.id, tier: app.modelTier, pr: app.viewer.renderer.getPixelRatio(), aa: app.viewer.renderer.getContext().getContextAttributes().antialias,
      cap: app.perf.settings.maxFps, edgesOn: app.opts.edges, blur: getComputedStyle(document.querySelector('.step-card')).backdropFilter, plans: !!app.cameraCtl.precomputed,
      worker: app.gestures.cfg.worker, gfps: app.gestures.cfg.fps, aw: app.gestures.cfg.analysisWidth, cam: app.cameraView.constraints }));
    const ok = prof === 'balanced'
      ? r.tier === 'balanced' && r.pr <= 1 && r.aa === true && r.cap === 30 && r.edgesOn && r.blur === 'none' && r.gfps === 12 && r.cam.width === 1280
      : r.tier === 'low' && r.pr <= 0.75 && r.aa === false && r.cap === 30 && !r.edgesOn && r.blur === 'none' && r.gfps === 8 && r.aw === 320 && r.cam.width === 640;
    check(ok && r.id === prof && r.plans && r.worker && errors.length === 0,
      `?profile=${prof}: model ${r.tier}, pixel ratio ${r.pr}, MSAA ${r.aa}, ${r.cap} fps cap, edges ${r.edgesOn ? 'on' : 'off'}, no backdrop blur, gestures ${r.gfps} Hz at ${r.aw} px in a worker, camera ${r.cam.width}×${r.cam.height}@${r.cam.frameRate}`);
    await page.close();
  }

  // demand rendering, static transforms, analytic floor lift (High profile)
  {
    const { page, errors } = await openApp(browser, speechMock());
    await waitFor(page, () => document.getElementById('loader').style.display === 'none', null, 20000);
    await page.evaluate(() => app.seq.goTo(-2, { animate: false }));
    // frame-based windows (independent of how fast this machine renders)
    const settled = await waitFor(page, () => {
      const s = app.viewer.stats;
      if (window.__lr !== s.renders) { window.__lr = s.renders; window.__lt = s.ticks; return false; }
      return s.ticks - window.__lt >= 3;
    }, null, 120000);
    const ticksWindow = (n, action) => page.evaluate(async ([n, action]) => {
      const s = app.viewer.stats; const r0 = s.renders, t0 = s.ticks;
      if (action === 'select') app.select({ row: app.model.bom[3] });
      if (action === 'step') app.seq.goTo(10);
      while (s.ticks - t0 < n) await new Promise((r) => setTimeout(r, 20));
      if (action === 'select') app.select(null);
      return { renders: s.renders - r0, ticks: s.ticks - t0 };
    }, [n, action]);
    const idle = await ticksWindow(4);
    const sel = (await ticksWindow(2, 'select')).renders;
    const anim = await ticksWindow(4, 'step');
    check(settled && idle.ticks >= 4 && idle.renders === 0 && sel >= 1 && anim.renders >= anim.ticks - 1,
      `on-demand rendering: still view ${idle.renders} draws in ${idle.ticks} loop frames; a BOM selection draws (${sel}); the step animation draws every frame (${anim.renders} / ${anim.ticks})`);
    // invariant: every world matrix equals a full forced recomputation (no stale transforms), at several poses
    const inv = await page.evaluate(async () => {
      const THREE = await import('three');
      const v = app.viewer;
      let worst = 0, worstLift = 0, checked = 0;
      for (const pos of [-1, 3, 29, 40, 68, -2]) {
        app.seq.goTo(pos);
        for (let i = 0; i < 6; i++) { await new Promise((r) => setTimeout(r, 300)); }
        app.cameraCtl.focus(pos);                                          // also uses localToWorld paths
        v.scene.updateMatrixWorld();                                       // what the renderer does
        const snap = [];
        v.scene.traverse((o) => snap.push([o, o.matrixWorld.clone()]));
        v.scene.traverse((o) => { if (o.matrixAutoUpdate) THREE.Object3D.prototype.updateMatrix.call(o); });
        v.scene.updateMatrixWorld(true);                                   // stock three.js: recompute everything
        for (const [o, m] of snap) { for (let i = 0; i < 16; i++) worst = Math.max(worst, Math.abs(m.elements[i] - o.matrixWorld.elements[i])); checked++; }
        const y = v.modelRoot.position.y; v.modelRoot.position.y = 0; v.modelRoot.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(v.model);
        v.modelRoot.position.y = y; v.modelRoot.updateMatrixWorld(true);
        worstLift = Math.max(worstLift, Math.abs(box.min.y - app.explode.lowestPoint()));
      }
      return { worst, worstLift, checked };
    });
    check(inv.worst < 1e-9 && inv.worstLift < 1e-9,
      `static transforms: ${inv.checked} world matrices at 6 poses equal a full recomputation (max Δ ${inv.worst.toExponential(1)}); analytic floor lift = bounding-box lift (Δ ${inv.worstLift.toExponential(1)} m)`);
    check(errors.length === 0, `no page errors ${errors.length ? JSON.stringify(errors.slice(0, 3)) : ''}`);
    await page.close();
  }

  // gesture tracking off the main thread: async trackers keep at most one frame in flight; late results are dropped
  {
    const asyncTracker = `(() => {
      window.__fakeHands = []; window.__detectCalls = 0; window.__inflight = 0; window.__maxInflight = 0;
      window.__MF550_TEST_TRACKER__ = () => ({
        landmarker: null, delegate: null, async: true, stats: { mode: 'worker', inferMs: 0, mainMs: 0 },
        async init() { this.landmarker = {}; this.delegate = 'TEST'; },
        detect() { throw new Error('sync detect must not be used'); },
        detectAsync() { window.__detectCalls++; window.__inflight++; window.__maxInflight = Math.max(window.__maxInflight, window.__inflight);
          return new Promise((r) => setTimeout(() => { window.__inflight--; this.stats.inferMs = 120; r({ hands: window.__fakeHands }); }, 120)); },
        close() { this.landmarker = null; },
      });
    })();`;
    const { page, errors } = await openApp(browser, speechMock() + asyncTracker);
    await page.evaluate(() => app.gestures.enable());
    await waitFor(page, () => app.gestures.status.phase === 'on', null, 20000);
    await page.waitForTimeout(2000);
    const g = await page.evaluate(() => ({ calls: window.__detectCalls, max: window.__maxInflight, stats: app.gestures.perfStats }));
    await page.evaluate(() => app.gestures.disable());
    const after = await page.evaluate(async () => { const n = window.__detectCalls; await new Promise((r) => setTimeout(r, 600)); return window.__detectCalls - n; });
    check(g.calls >= 3 && g.max === 1 && after === 0 && g.stats.mode === 'worker' && errors.length === 0,
      `async (worker) tracking: ${g.calls} frames analysed in 2 s with a 120 ms model, never more than ${g.max} in flight, nothing after disabling; dashboard reports ${g.stats.mode}, ${g.stats.inferMs} ms`);
    await page.close();
  }

  // development dashboard (hidden by default) and the display-quality setting
  {
    const { page, errors } = await openApp(browser, speechMock());
    await waitFor(page, () => document.getElementById('loader').style.display === 'none', null, 20000);
    const hud0 = await page.evaluate(() => document.querySelector('.perf-hud').hidden);
    await page.keyboard.press('Control+Shift+P');
    await page.waitForTimeout(700);
    const hud = await page.evaluate(() => ({ hidden: document.querySelector('.perf-hud').hidden, text: document.querySelector('.perf-hud').innerText }));
    await page.keyboard.press('Control+Shift+P');
    const opts = await page.evaluate(() => [...document.querySelectorAll('#perf-profile option')].map((o) => o.value));
    const loaderGone = await page.evaluate(() => getComputedStyle(document.getElementById('loader')).display);
    const want = ['Frames / s', 'Frame time', 'Draw calls', 'Triangles', 'Meshes', 'JS heap', 'Gestures', 'Camera', 'Model', 'GPU', 'Acceleration'];
    check(hud0 && !hud.hidden && want.every((w) => hud.text.includes(w)) && /SOFTWARE/.test(hud.text),
      `performance dashboard hidden by default, Ctrl+Shift+P shows FPS, frame time, draw calls, triangles, meshes, memory, camera/gesture rates, model load and the WebGL renderer (here: software rendering flagged)`);
    check(opts.join() === 'auto,high,balanced,low' && loaderGone === 'none' && errors.length === 0,
      `Display quality offers ${opts.join(' / ')}; the loader (and its spinner) leaves the page after loading`);
    await page.close();
  }

  // on-device benchmark (?bench): runs the scripted sequence and reports every phase
  {
    const { page, errors } = await openApp(browser, speechMock(), undefined, { query: '?bench' });
    const done = await waitFor(page, () => !!window.__benchReport, null, 120000);
    const r = await page.evaluate(() => window.__benchReport);
    check(done && r.phases.length === 6 && r.phases.every((p) => p.seconds > 0) && r.profile === 'high' && errors.length === 0,
      `?bench: ${r ? r.phases.length : 0} phases measured (${r ? r.phases.map((p) => `${p.phase}: ${p.drawnFps} fps`).join('; ') : ''})`);
    await page.close();
  }
}


async function testUnit(browser) {
  console.log('\n[14] unit installation tutorial (v2.0, refined in v2.1, main-unit process update v2.2, refinement v2.3, workflow v2.4, targeted v2.5)');
  const { page, errors } = await openApp(browser, speechMock(), { width: 1400, height: 860 }, { tutorial: 'unit' });
  await waitFor(page, () => document.getElementById('loader').style.display === 'none', null, 60000);
  const d = await page.evaluate(() => {
    const m = app.model;
    const parts = m.partIds.map((id) => m.node(id));
    const fitted = parts.filter((n) => !n.loose);                       // v2.5: clamp + knobs packed separately (never fitted)
    const loose = parts.filter((n) => n.loose).map((n) => n.name).sort();
    const once = fitted.every((n) => Number.isInteger(n.step)) && parts.filter((n) => n.loose).every((n) => n.step === null && Array.isArray(n.kit));
    const installs = new Map(); m.steps.forEach((s, i) => s.nodes.forEach((id) => installs.set(id, (installs.get(id) || 0) + 1)));
    const exactlyOnce = fitted.every((n) => installs.get(n.id) === 1) && parts.filter((n) => n.loose).every((n) => !installs.has(n.id));
    // every motion ends at the CAD pose: last key = identity delta (angle = whole turns)
    // a fastener started by hand in one step and tightened in the next continues from where it was
    // left: what matters is the LAST track of every part, and the hand-off between the two steps
    let worstT = 0, worstQ = 0, worstA = 0, handoff = 0;
    const lastTrack = new Map(), prevEnd = new Map();
    m.steps.forEach((s, i) => s.tracks.parts.forEach((tr) => {
      if (m.node(tr.node).removed === i) return;                        // v2.5: taken out again (FBF): ends where it is set down
      const pe = prevEnd.get(tr.node);
      if (pe) handoff = Math.max(handoff, Math.hypot(pe[1] - tr.keys[0][1], pe[2] - tr.keys[0][2], pe[3] - tr.keys[0][3]));
      prevEnd.set(tr.node, Math.hypot(tr.keys[tr.keys.length - 1][1], tr.keys[tr.keys.length - 1][2], tr.keys[tr.keys.length - 1][3]) > 1e-6 ? tr.keys[tr.keys.length - 1] : null);
      lastTrack.set(tr.node, tr);
    }));
    [...lastTrack.values()].forEach((tr) => {
      const k = tr.keys[tr.keys.length - 1];
      worstT = Math.max(worstT, Math.hypot(k[1], k[2], k[3]));
      worstQ = Math.max(worstQ, 1 - Math.abs(k[7]));
      // whole turns; hex parts (v2.1): multiples of 60° (identical look), so wrench strokes and part stay in step
      const sixths = k[8] / (Math.PI / 3); worstA = Math.max(worstA, Math.abs(sixths - Math.round(sixths)));
    });
    // independent filter modules: own step each, the whole module and nothing else installed there
    const grp = (name) => parts.filter((n) => app.model.node(n.parent).name === name).map((n) => n.id);
    const mod = ['StageFilter1_MechanicalFilter', 'StageFilter2_MechanicalFilter', 'HepaFilter'].map((g) => {
      const ids = grp(g); const st = new Set(ids.map((id) => m.node(id).step));
      const s = m.steps[[...st][0]];
      return { g, n: ids.length, oneStep: st.size === 1, alone: s.nodes.length === ids.length, title: s.title };
    });
    // hardware quantities in the steps = quantities in the CAD
    const base = (n) => n.replace(/\s*\(\d+\)$/, '');
    const cad = {}; parts.forEach((n) => { const b = base(n.name); if (/Rivet|Nut|Screw|Bolt|Washer/.test(b) && !/Blind Rivet|Spring Nut/.test(b)) cad[b] = (cad[b] || 0) + 1; });
    const listed = {}; m.steps.forEach((s, i) => (s.hardware || []).forEach((h) => { if (!m.steps.slice(0, i).some((p) => false)) listed[h.name] = (listed[h.name] || 0) + 0; }));
    const inst = {}; m.steps.forEach((s) => s.nodes.forEach((id) => { const b = base(m.node(id).name); if (b in cad) inst[b] = (inst[b] || 0) + 1; }));
    const qtyOk = Object.keys(cad).every((b) => inst[b] === cad[b]);
    const specOk = m.steps.every((s) => (s.hardware || []).every((h) => h.status && (h.size || h.confirm)));
    const checks = m.steps.flatMap((s) => s.checks); const clear = checks.filter((c) => c.clear).length;
    const unclearFlagged = m.steps.every((s) => s.checks.every((c) => c.clear) || s.flags.length > 0);
    const toolSteps = {}; m.steps.forEach((s, i) => s.tracks.tools.forEach((t) => { (toolSteps[t.tool] = toolSteps[t.tool] || []).push(i + 1); }));
    const socketSizes = [...new Set(m.steps.flatMap((s) => s.tracks.tools.filter((t) => ['drill', 'torquewrench', 'ratchet'].includes(t.tool) && !t.bit && t.socketAF).map((t) => +t.socketAF.toFixed(2))))];
    return { nParts: parts.length, loose, N: m.stepCount, tab: app.bom.tab, once, exactlyOnce, worstT, worstQ, worstA, handoff, mod, qtyOk, cad, inst, specOk, clear, checks: checks.length, unclearFlagged,
      toolSteps, socketSizes, line: document.querySelector('#tutorial-switch [aria-checked="true"]').textContent };
  });
  check(d.N >= 23 && d.tab === 'steps' && d.line === 'Unit Installation Training' && errors.length === 0,
    `unit tutorial loads: ${d.N} steps, side panel opens on Steps, tutorial switch "${d.line}"`);
  check(d.once && d.exactlyOnce && d.nParts === 231 && d.loose.join() === 'Filter Clamp,Filter Clamp Knob,Filter Clamp Knob (1)',
    `every one of the ${d.nParts - d.loose.length} fitted CAD components (of ${d.nParts}, v2.6: + 4 impeller guard screws) is installed in exactly one step; v2.5: ${d.loose.length} packed separately (${d.loose.join(', ')}) — components view only`);
  check(d.worstT < 1e-6 && d.worstQ < 1e-6 && d.worstA < 1e-5 && d.handoff < 1e-6,
    `every part ends exactly at its CAD position (max residual ${d.worstT.toExponential(1)} m); hand-started fasteners continue in the next step from where they were left`);
  check(d.mod.every((x) => x.oneStep && x.alone), `filter modules independent: ${d.mod.map((x) => `${x.g.replace('_MechanicalFilter', '')} (${x.n} parts) → "${x.title}"`).join('; ')}`);
  check(d.qtyOk && d.specOk, `hardware quantities equal the CAD (${Object.entries(d.cad).map(([k, v]) => `${k} ${v}`).join(', ')}); every hardware line has a size or a confirmation note and a status`);
  check(d.clear / d.checks > 0.96 && d.unclearFlagged, `path / tool collision checks: ${d.clear} / ${d.checks} clear; the rest are flagged on their step`);   // v4.2: + 4 flagged (right-angle bit through the CAD flange at screws 10 / 6)
  check(['drill', 'rivetgun', 'caulking', 'marker', 'wrench', 'ratchet', 'tapdrill', 'torquewrench'].every((t) => d.toolSteps[t]) && !d.toolSteps.crimper && d.socketSizes.length >= 3,   // v3.0: no crimping
    `supplied tools animated: ${Object.entries(d.toolSteps).map(([t, s]) => `${t} (steps ${[...new Set(s)].join(',')})`).join('; ')}; sockets ${d.socketSizes.join(' / ')} mm`);

  // runtime: tool appears only while used, socket engages the fastener, bead grows, nothing duplicates, never auto-advances
  const rt = await page.evaluate(async () => {
    const m = app.model; const seq = app.seq; const rig = app.rig;
    const THREE = await import('three');                   // v2.3: before applying poses (an await lets the render loop re-apply seq.t)
    const k = m.steps.findIndex((s) => s.title === 'Install and fasten the filter cover');   // v2.3: motor bolts use the torque wrench
    seq.goTo(k); seq.speed = 0;
    const tr = m.steps[k].tracks.tools[0];
    rig.apply(k, tr.keys[0][0] - 0.2); const before = rig.tools.drill.group.visible;
    const arrow0 = m.steps[k].tracks.fx.find((f) => f.type === 'spinArrow');
    const spin = arrow0.t[0] + 0.05;                       // first bolt starts turning (v2.1: the arrow shows it)
    rig.apply(k, spin); const during = rig.tools.drill.group.visible;
    app.viewer.scene.updateMatrixWorld();
    const sock = rig.tools.drill.group.getWorldPosition(new (rig.tools.drill.group.position.constructor)());
    let nearest = Infinity;
    for (const id of m.steps[k].tracks.parts.map((p) => p.node)) {
      const b = new THREE.Box3().setFromObject(app.loaded.objects.get(id)); nearest = Math.min(nearest, b.distanceToPoint(sock));
    }
    rig.apply(k, m.steps[k].duration); const after = rig.tools.drill.group.visible;
    // silicone bead grows during its step and stays complete afterwards
    const kb = m.steps.findIndex((s) => s.tracks.fx.some((f) => f.type === 'bead'));
    const bead = m.steps[kb].tracks.fx.find((f) => f.type === 'bead');
    seq.goTo(kb); seq.speed = 0;
    const mesh = () => rig.fx.get(kb).find((o) => o.userData.fx.type === 'bead');
    rig.apply(kb, (bead.grow[0] + bead.grow[1]) / 2); const mid = mesh().geometry.drawRange.count;
    rig.apply(kb, bead.grow[1] + 0.1); const full = mesh().geometry.drawRange.count;
    seq.goTo(kb + 1); const persists = mesh().visible && mesh().geometry.drawRange.count === full;
    // loop: same objects every repeat; the sequence never advances on its own
    const kd = m.steps.findIndex((s) => s.title === 'Install and fasten the filter cover');
    seq.goTo(kd); seq.speed = 1;
    const count = () => { let n = 0; app.viewer.scene.traverse(() => n++); return n; };
    const n0 = count(); const dur = m.steps[kd].duration;
    for (let i = 0; i < 3; i++) seq.update(dur + seq.hold + 0.1);
    for (let f = 0; f < 30; f++) seq.update(0.1);
    return { before, during, nearestMm: nearest * 1000, after, mid, full, persists, loops: seq.loopCount, pos: seq.pos === kd, sameCount: count() === n0, socketAF: tr.socketAF };
  });
  check(!rt.before && rt.during && !rt.after && rt.nearestMm < 2, `drill visible only while used; the ${rt.socketAF} mm socket sits on the bolt head while turning (${rt.nearestMm.toFixed(2)} mm from it)`);
  check(rt.mid > 0 && rt.mid < rt.full && rt.persists, `sealant bead grows along its path (${rt.mid} → ${rt.full} indices) and stays applied in the following steps`);
  check(rt.loops >= 3 && rt.pos && rt.sameCount, `step animation loops (${rt.loops}×) without duplicating objects and never advances on its own`);

  // decals after their step, camera behaviour, collapsible panel
  const ui = await page.evaluate(async () => {
    const m = app.model; const k = m.steps.findIndex((s) => s.title === 'Apply the front panel decals');
    app.seq.goTo(k + 1);
    const decals = app.rig.fx.get(k).filter((o) => o.userData.fx.type === 'decal');
    const applied = decals.length === 3 && decals.every((o) => o.visible && o.material.map && o.material.map.image);
    const w0 = document.getElementById('viewport').clientWidth;
    document.getElementById('panel-toggle').click();
    let w1 = w0;
    for (let i = 0; i < 60 && w1 <= w0 + 200; i++) { await new Promise((r) => setTimeout(r, 100)); w1 = document.getElementById('viewport').clientWidth; }
    document.getElementById('panel-toggle').click();
    app.cameraCtl.pauseByUser(); const paused = app.cameraCtl.mode;
    app.next('test'); const resumed = app.cameraCtl.mode;
    return { applied, w0, w1, paused, resumed };
  });
  check(ui.applied, 'front panel decals (AEROEX logo, MIST-FIT, MF-550) applied from the supplied photograph and kept after their step');
  check(ui.w1 > ui.w0 + 200, `side panel collapses: 3D view ${ui.w0} → ${ui.w1} px wide`);
  check(ui.paused === 'paused' && ui.resumed === 'auto', 'automatic camera pauses on user orbit and resumes on the next step');

  // ---------------------------------------------------------------- v2.1 refinements
  const v21 = await page.evaluate(async () => {
    const m = app.model; const T = (t) => m.steps.findIndex((s) => s.title === t);
    const out = {};
    // base clip nuts: every one starts straight BELOW its seat and rises (no lateral approach)
    const kb = T('Install the clip nuts');                 // v3.1: all clip nuts in step 2 — the base-flange ones (Nuts_Base) rise from below
    out.nuts = m.steps[kb].tracks.parts.filter((tr) => m.node(m.node(tr.node).parent).name === 'Nuts_Base').map((tr) => { const k = tr.keys[0]; return { dy: k[2], lat: Math.hypot(k[1], k[3]) }; });
    out.nutsUnderside = !!m.steps[kb].camera.underside;
    // the ten pre-installed closed-end rivets: installed with the main body (step 1), no motion, no rivet-gun use
    const pre = [22, 23, 35, 24, 39, 37, 26, 27, 25, 36].map((n) => `Closed-End Rivet (${n})`);
    const byName = new Map(m.partIds.map((id) => [m.node(id).name, id]));
    out.preFound = pre.filter((n) => byName.has(n)).length;
    out.preStep = [...new Set(pre.map((n) => m.node(byName.get(n)).step))];
    const preIds = new Set(pre.map((n) => byName.get(n)));
    out.preMoved = m.steps.some((s) => s.tracks.parts.some((tr) => preIds.has(tr.node) && tr.keys.some((k) => Math.hypot(k[1], k[2], k[3]) > 1e-9 || k[8])));
    const preHeads = pre.map((n) => byName.get(n));
    out.mandrelsOnPre = m.steps.reduce((c, s) => c + s.tracks.fx.filter((f) => f.type === 'mandrels').reduce((cc, f) => cc + f.items.filter((it) => preHeads.some((id) => { const n = m.node(id); const c0 = [(n.bboxMin[0] + n.bboxMax[0]) / 2, (n.bboxMin[1] + n.bboxMax[1]) / 2, (n.bboxMin[2] + n.bboxMax[2]) / 2]; return Math.hypot(it.head[0] - c0[0], it.head[1] - c0[1], it.head[2] - c0[2]) < 0.006; })).length, 0), 0);
    out.rivetSteps = m.steps.filter((s) => s.tracks.tools.some((t) => t.tool === 'rivetgun')).length;
    // Phase 3 order
    out.p3 = m.steps.filter((s) => s.phase === 3).map((s) => s.title);
    // drill: no socket / adapter / chuck rotation channels, body fixed while the arrow shows; one arrow per drilled fastener
    let rotCh = 0, bodyTurn = 0, arrows = 0;
    for (const s of m.steps) for (const tr of s.tracks.tools.filter((t) => t.tool === 'drill')) {
      if (!tr.rightAngle) rotCh += ['socket', 'adapter', 'chuck'].filter((c) => tr.sub && tr.sub[c]).length;   // v4.0: step 20 uses the step-13 tool again — no turning sub-parts on the straight drill (v4.2: the right-angle attachment turns its chuck and bit)
      for (const f of s.tracks.fx.filter((x) => x.type === 'spinArrow')) {
        const ks = tr.keys.filter((k) => k[0] >= f.t[0] - 1e-6 && k[0] <= f.t[1] + 1e-6);
        for (let i = 1; i < ks.length; i++) bodyTurn = Math.max(bodyTurn, 1 - Math.abs(ks[i][4] * ks[0][4] + ks[i][5] * ks[0][5] + ks[i][6] * ks[0][6] + ks[i][7] * ks[0][7]));
      }
    }
    for (const s of m.steps) { arrows += s.tracks.fx.filter((x) => x.type === 'spinArrow').length; }
    out.rotCh = rotCh; out.bodyTurn = bodyTurn; out.arrows = arrows;
    // arrow visible only while tightening
    const kt = T('Fasten the motor mounting bracket'); app.seq.goTo(kt); app.seq.speed = 0;
    const fa = m.steps[kt].tracks.fx.find((f) => f.type === 'spinArrow');
    const arrowObj = () => app.rig.fx.get(kt).find((o) => o.userData.fx === fa);
    app.rig.apply(kt, fa.t[0] - 0.2); const aBefore = arrowObj().visible;
    app.rig.apply(kt, (fa.t[0] + fa.t[1]) / 2); const aDuring = arrowObj().visible; const col = arrowObj().userData.mat.color.getHexString();
    app.rig.apply(kt, fa.t[1] + 0.2); const aAfter = arrowObj().visible;
    out.arrowVis = [aBefore, aDuring, aAfter]; out.arrowColour = col;
    // collision checks: every tool path clear; component paths clear except the flagged CAD issues
    const checks = m.steps.flatMap((s) => s.checks);
    out.toolPaths = checks.filter((c) => / path \(/.test(c.what)); out.toolPathsClear = out.toolPaths.filter((c) => c.clear).length;
    out.clipChecks = checks.filter((c) => /^clip /.test(c.what)); out.clipClear = out.clipChecks.filter((c) => c.clear).length;
    out.unclear = checks.filter((c) => !c.clear).map((c) => c.what);
    out.unclearTools = out.toolPaths.filter((c) => !c.clear).map((c) => c.what);       // v2.2: one flagged CAD case (wall holes off-axis)
    // v4.2: the right-angle bit at screws (10) / (6) passes the support-track flange where the CAD has no access hole (flagged on step 20)
    out.raFlagged = m.steps.some((s) => s.checks.some((c) => !c.clear && /^right-angle drill path/.test(c.what)) && s.flags.some((f) => /access hole/.test(f)));
    out.tapFlagged = m.steps.some((s) => s.checks.some((c) => !c.clear && /tapdrill/.test(c.what)) && s.flags.some((f) => /clearance holes .* off the screw axes/.test(f))) || !out.unclearTools.some((w) => /tapdrill/.test(w));   // v4.2: no tap-drill path unclear
    // camera shots: every step has its own (target/direction/zoom), several per step for operations
    const sig = m.steps.map((s) => JSON.stringify((s.camera.shots || []).map((x) => x.slice(1, 8).map((v) => +v.toFixed(3)))));
    out.shotSteps = m.steps.filter((s) => (s.camera.shots || []).length >= 2).length;
    out.uniqueShotSets = new Set(sig).size;
    const radii = m.steps.flatMap((s) => (s.camera.shots || []).map((x) => x[7]));
    out.rMin = Math.min(...radii); out.rMax = Math.max(...radii);
    out.inside = m.steps.flatMap((s) => s.camera.shotInside || []).filter(Boolean).length;
    out.occluded = m.steps.flatMap((s) => s.camera.shotBlocked || []).filter(Boolean).length;
    out.shots = radii.length; out.N = m.stepCount;
    return out;
  });
  check(v21.nuts.length === 8 && v21.nuts.every((n) => n.dy < -0.02 && n.lat < 0.004) && v21.nutsUnderside,
    `base clip nuts: all 8 start ${(-Math.max(...v21.nuts.map((n) => n.dy)) * 1000).toFixed(0)}–${(-Math.min(...v21.nuts.map((n) => n.dy)) * 1000).toFixed(0)} mm straight below their seats and rise (lateral ≤ ${(Math.max(...v21.nuts.map((n) => n.lat)) * 1000).toFixed(1)} mm); camera from underneath`);
  check(v21.preFound === 10 && v21.preStep.length === 1 && v21.preStep[0] === 0 && !v21.preMoved && v21.mandrelsOnPre === 0 && v21.rivetSteps >= 1,
    `10 pre-installed closed-end rivets shown at their CAD positions from step 1, never animated, no rivet-gun operation on them; rivet gun still used in ${v21.rivetSteps} step(s)`);
  const p3want = ['Set the motorized impeller on the worktable', 'Install the motorized impeller in the motor mounting bracket', 'Tighten the motor mounting bolts',
    'Mark the motor mounting bolts', 'Apply the rotation arrow sticker', 'Tie the motor cable to the bracket tab', 'Install the motor assembly in the unit',
    'Route the motor cable through the L-connector', 'Fasten the motor mounting bracket', 'Fit the connector hood and cut back the outer jacket',
    'Prepare the motor leads, insert and lock each terminal', 'Fit the connector hood and mate the female connector'];          // v4.0: insert + lock in one step
  check(JSON.stringify(v21.p3) === JSON.stringify(p3want), `Phase 3 order: ${v21.p3.join(' → ')}`);
  check(v21.rotCh === 0 && v21.bodyTurn < 1e-5 && v21.arrows >= 20 && !v21.arrowVis[0] && v21.arrowVis[1] && !v21.arrowVis[2] && v21.arrowColour === 'ff7a1a',
    `drill body never rotates and no chuck / socket turns (v4.0: step 20 as step 13); ${v21.arrows} orange (#${v21.arrowColour}) rotation arrows, each shown only while its fastener is tightened`);
  check(v21.toolPathsClear >= v21.toolPaths.length - 3 && v21.unclearTools.every((w) => /tapdrill|^right-angle drill path/.test(w)) && v21.tapFlagged && v21.raFlagged && v21.clipClear === v21.clipChecks.length,
    `collision-free: ${v21.toolPathsClear}/${v21.toolPaths.length} tool paths and ${v21.clipClear}/${v21.clipChecks.length} clip-nut slides (sheet not tolerated)${v21.unclear.length ? '; still flagged (CAD): ' + v21.unclear.join(', ') : ''}`);
  check(v21.shotSteps === v21.N && v21.uniqueShotSets === v21.N && v21.rMin >= 0.034 && v21.inside === 0 && v21.occluded / v21.shots < 0.02,
    `camera: all ${v21.N} steps have their own shot plan (${v21.shots} shots, ${v21.uniqueShotSets} distinct plans), zoom ${(v21.rMin * 1000).toFixed(0)}–${(v21.rMax * 1000).toFixed(0)} mm framing radius, no camera inside geometry, ${v21.occluded} shot(s) with a partial occluder`);

  // runtime camera: follows the shots in auto mode, user orbit is never overridden, refocus resumes, loop restarts at shot 0
  const cam = await page.evaluate(async () => {
    const c = app.cameraCtl, v = app.viewer, m = app.model;
    const k = m.steps.findIndex((s) => s.title === 'Install the clip nuts');
    app.seq.goTo(k); app.seq.speed = 0; app.seq.t = 0; c.focus(k, { instant: true });
    const dirOf = () => v.camera.position.clone().sub(v.controls.target).normalize();
    const p0c = v.camera.position.clone(), t0c = v.controls.target.clone();
    const shots = m.steps[k].camera.shots; const tMid = shots[3][0] + 0.3;            // v3.1: a base-flange clip nut (seen from below)
    app.seq.t = tMid; for (let i = 0; i < 90; i++) c.update(1 / 30);
    const want = c.shotState(k, tMid); const d1 = dirOf();
    const follow = d1.angleTo(want.dir) * 180 / Math.PI + v.controls.target.distanceTo(want.target) * 1000;   // deg + mm
    const moved = v.camera.position.distanceTo(p0c) * 1000;                      // mm: overview -> close-up
    const zoomIn = v.camera.position.distanceTo(v.controls.target) / p0c.distanceTo(t0c);
    const below = v.camera.position.y < v.controls.target.y;
    // user orbit: paused, camera stays where the user put it
    c.pauseByUser(); const p0 = v.camera.position.clone();
    app.seq.t = shots[shots.length - 1][0]; for (let i = 0; i < 30; i++) c.update(1 / 30);
    const kept = v.camera.position.distanceTo(p0);
    c.refocus(); for (let i = 0; i < 120; i++) c.update(1 / 30);
    const back = dirOf().angleTo(c.shotState(k, app.seq.t).dir) * 180 / Math.PI;
    app.seq.t = 0; for (let i = 0; i < 120; i++) c.update(1 / 30);
    const first = dirOf().angleTo(c.shotState(k, 0).dir) * 180 / Math.PI;
    const shadow = v.contactShadow.visible;
    return { follow, moved, zoomIn, below, mode: c.mode, kept, back, first, shadow };
  });
  check(cam.follow < 3 && cam.moved > 100 && cam.zoomIn < 0.8 && cam.below && !cam.shadow,
    `camera follows the operation: from the overview to a close-up of the nut being fitted (camera moved ${cam.moved.toFixed(0)} mm, distance ×${cam.zoomIn.toFixed(2)}, within ${cam.follow.toFixed(1)} of the planned shot), seen from below with the floor shadow hidden`);
  check(cam.kept < 1e-9 && cam.back < 3 && cam.first < 3,
    `manual camera never overridden (moved ${cam.kept} m while paused); Refocus returns to the planned shot (${cam.back.toFixed(1)}°); a loop restart returns to the first shot (${cam.first.toFixed(1)}°)`);

  // visual: rivet-gun materials, unit kit view ×2, no yellow warning on the operator card
  const vis = await page.evaluate(async () => {
    const t = app.rig.tools.rivetgun; const mats = []; t.group.traverse((o) => { if (o.isMesh) mats.push(o.material); });
    const orange = mats.some((mt) => mt.vertexColors) && mats.some((mt) => mt.color.getHexString() === 'e8731a');
    const metal = mats.filter((mt) => mt.metalness >= 0.8).length;
    const notGlossy = mats.every((mt) => mt.roughness >= 0.35);
    const m = app.model;
    app.seq.goTo(-1, { animate: false });
    let ratio = [], n = 0;
    for (const s of m.steps) for (const tr of s.tracks.parts) {
      if (m.steps.indexOf(s) !== m.node(tr.node).step) continue;
      if (tr.kit || tr.hold || tr.keys[0][8]) continue;   // v2.2: explicit kit positions (bench, door) tested separately; turned start (gauge)
      const k = tr.keys[0]; const L = Math.hypot(k[1], k[2], k[3]); if (L < 0.01 || L > 0.3 || k[7] < 0.99999) continue;
      const p = app.rig.parts.get(tr.node); const o = p.obj;
      const base = new o.position.constructor().setFromMatrixPosition(p.L0);
      ratio.push(o.position.distanceTo(base) / L); n++;
    }
    const kitOk = ratio.length > 50 && ratio.every((r) => Math.abs(r - 2) < 0.02);
    const k = m.steps.findIndex((s) => s.flags && s.flags.length);
    app.seq.goTo(k);
    const note = document.getElementById('step-note');
    const css = getComputedStyle(document.documentElement).getPropertyValue('--warn').trim();
    const yellow = [...document.querySelectorAll('body *')].filter((e) => { const c = getComputedStyle(e); return [c.color, c.backgroundColor, c.borderTopColor].some((x) => /rgba?\(242, 193, 78|rgba?\(243, 2(14|20)/.test(x)); }).length;
    const badges = document.querySelectorAll('.badge-flag').length;
    return { orange, metal, notGlossy, kitOk, kitN: ratio.length, noteHidden: note.hidden, css, yellow, badges };
  });
  check(vis.orange && vis.metal >= 3 && vis.notGlossy, `rivet gun: orange housing accents, ${vis.metal} satin-steel functional parts, dark grip/guard/battery, nothing glossy (roughness ≥ 0.35), original geometry`);
  check(vis.kitOk, `unit components view: ${vis.kitN} staged components exactly 2× further from their seats than in v2.0`);
  check(vis.noteHidden && vis.badges === 0 && vis.yellow === 0 && vis.css === '#a9b5c2',
    'no yellow warnings: open engineering items are not shown as warning notes or badges on the operator UI (kept in the engineering report); warning colour neutral');

  // ---------------------------------------------------------------- v2.2 main-unit process update
  const v22 = await page.evaluate(async () => {
    const m = app.model, rig = app.rig, seq = app.seq; const T = (t) => m.steps.findIndex((s) => s.title === t);
    const byName = new Map(m.partIds.map((id) => [m.node(id).name, id])); const id = (n) => byName.get(n);
    const out = {};
    const THREE = await import('three');
    const fxOf = (k, type) => m.steps[k].tracks.fx.filter((f) => f.type === type);
    // CAD: L-connector (NPTA12) replaces the cable strain relief; connector insert, hood and data tag integrated
    out.lconn = ['NPTA12_L_body_with_seal', 'NPTA12_sealing_nut', 'NPTA12_locknut', 'NPTA12_o_ring', 'CSHM 06 Connector Insert', 'Connector Hood', 'Data Tag',
      'M25 Cable Gland Body', 'M25 Cable Gland Nut', 'Data Tag Rivet', 'Data Tag Rivet (1)', ...[1, 2, 3, 4, 5, 6].map((k) => `Actuator Button ${k}`)].every((n) => byName.has(n));
    out.oldGone = !byName.has('1_Cable Strain Relief') && !byName.has('2_Strain Relief Nut')
      && ![...byName.keys()].some((n) => /^Hex Flange Nut/.test(n)) && !byName.has('Pan Head Machine Screw (10)') && !byName.has('Pan Head Machine Screw (11)');
    out.titles = m.steps.map((s) => s.title);
    out.riv = m.partIds.filter((i) => /^Closed-End Rivet/.test(m.node(i).name));
    out.rivetGunRivets = m.steps.reduce((c, s) => c + s.tracks.fx.filter((f) => f.type === 'mandrels').reduce((cc, f) => cc + f.items.length, 0), 0);
    out.rivStep1 = out.riv.filter((i) => m.node(i).step === 0).length;
    out.rivDoor = out.riv.filter((i) => m.node(i).step === m.node(id('Access Door')).step).length;
    // L-connector: black, HT200 on its thread (bead attached to the body, applied off the unit), no separate O-ring operation
    const k3 = T('Seal and fit the L-connector'); const b3 = fxOf(k3, 'bead')[0];
    const lb = app.loaded.objects.get(id('NPTA12_L_body_with_seal')); let dark = true;
    lb.traverse((o) => { if (o.isMesh && !o.userData.isXray) { const c = (o.userData.baseMaterial || o.material).color; if (c.r + c.g + c.b > 0.25) dark = false; } });
    const trL = m.steps[k3].tracks.parts.find((tr) => tr.node === id('NPTA12_L_body_with_seal')), trO = m.steps[k3].tracks.parts.find((tr) => tr.node === id('NPTA12_o_ring'));
    out.lconnector = dark && b3 && b3.colour === '#8f9397' && b3.attach === id('NPTA12_L_body_with_seal') && /thread/.test(m.steps[k3].text) && !/silicone/i.test(m.steps[k3].text + m.steps[k3].speech)
      && JSON.stringify(trL.keys) === JSON.stringify(trO.keys) && !out.titles.some((t) => /o-ring/i.test(t)) && m.steps[k3].tracks.tools.some((t) => t.tool === 'caulking' && t.sealant === '#8f9397');
    const k4 = T('Tighten the L-connector locknut');
    out.ratchet = m.steps[k4].tracks.tools.some((t) => t.tool === 'ratchet') && m.steps[k4].checks.every((c) => c.clear);
    // motorized impeller (as supplied) on a worktable beside the unit, bracket onto it, torque wrench, marks, arrow, cable tie
    const kb = T('Set the motorized impeller on the worktable'), kbr = T('Install the motorized impeller in the motor mounting bracket'), kl = T('Install the motor assembly in the unit');
    const mo = m.steps[kb].tracks.parts.find((tr) => tr.node === id('Impeller Drive Motor'));
    out.bench = mo.keys[mo.keys.length - 1].slice(1, 4).map((v) => +v.toFixed(3));
    out.wheelWithMotor = ['Impeller Shroud', 'Impeller Back Plate'].every((n) => m.node(id(n)).step === kb) && !out.titles.includes('Install the impeller on the motor shaft');
    out.bracketStep = m.node(id('Motor Mounting Bracket')).step === kbr;
    out.table = [kb, kbr, kb + 2, kb + 3, kb + 4, kb + 5, kl].every((k) => fxOf(k, 'prop').length === 1);
    const kt = T('Tighten the motor mounting bolts');
    out.torque = m.steps[kt].tracks.tools.filter((t) => t.tool === 'torquewrench').length === 4 && /torque wrench/i.test(m.steps[kt].text) && /approved torque/i.test(m.steps[kt].text)
      && m.steps[kt].checks.every((c) => c.clear) && !!rig.tools.torquewrench;
    out.marks = fxOf(T('Mark the motor mounting bolts'), 'line').length === 4;
    const ka = T('Apply the rotation arrow sticker'); const ar = fxOf(ka, 'decal')[0];
    out.arrow = !!ar && ar.id === 'rotation-arrow' && ar.attach === id('Motor Mounting Bracket') && Math.abs(ar.width - 0.026) < 1e-6 && Math.abs(ar.height - 0.077) < 1e-6;
    const kz = T('Tie the motor cable to the bracket tab');
    out.tabTie = fxOf(kz, 'ziptie').length === 1 && fxOf(kz, 'ziptie')[0].attach === id('Motor Mounting Bracket') && fxOf(kz, 'cable').some((f) => f.group === 'jacket' && f.rigid);
    const low = m.steps[kl].tracks.parts.find((tr) => tr.node === id('Impeller Drive Motor'));
    out.lowered = Math.abs(low.keys[0][3] - 0.6) < 1e-6 && Math.hypot(...low.keys[low.keys.length - 1].slice(1, 4)) < 1e-9;
    out.clipText = [T('Install the clip nuts')].every((k) => /fully seated/.test(m.steps[k].text) && /firmly holding its position/.test(m.steps[k].text)) && /installed in step 2/.test(m.steps[kl].text);   // v3.1
    // motor cable: black jacket, routed before the bracket is fastened; ends prepared at the work position
    const kr = T('Route the motor cable through the L-connector'), kf = T('Fasten the motor mounting bracket');
    const jk = fxOf(kr, 'cable');
    out.jacket = jk.length === 1 && jk[0].group === 'jacket' && Math.abs(jk[0].diameter - 0.008) < 1e-6 && jk[0].colour === '#1a1b1e' && jk[0].growFrom > 0 && jk[0].grow[1] > jk[0].grow[0];
    out.order = kr < kf && kr === kl + 1;
    const kh = T('Fit the connector hood and cut back the outer jacket'), ks = T('Prepare the motor leads, insert and lock each terminal');
    const kc = ks, kw = ks, khf = T('Fit the connector hood and mate the female connector');          // v4.0: the locks are in step 15
    const jh = fxOf(kh, 'cable').find((f) => f.group === 'jacket');
    const d15 = fxOf(kh, 'dims');
    out.strip = !!jh && jh.trim && Math.abs(jh.trim[jh.trim.length - 1][1] - 0.0381) < 1e-6 && fxOf(kh, 'cable').filter((f) => f.group === 'leads').every((f) => f.show > 0)
      && fxOf(kh, 'cable').filter((f) => f.group === 'leads').length === 9 && d15.length === 1 && d15[0].labels[0].text === '1.5 in'
      && Math.abs(new THREE.Vector3().fromArray(d15[0].segments.at(-1)[0]).distanceTo(new THREE.Vector3().fromArray(d15[0].segments.at(-1)[1])) - 0.0381) < 1e-4;
    const ls = fxOf(ks, 'cable').filter((f) => f.group === 'leads');
    // v3.0: 1/4 in of bare conductor (half of the 0.50 in shown up to v2.9)
    out.cores = ls.filter((f) => f.core && Math.abs(f.core.length - 0.00635) < 1e-6).length === 9 && ls.filter((f) => f.twist).length === 6
      && ls.filter((f) => f.id !== 'GND').every((f) => f.core.show > 0 && f.cut && f.cut.t > 0 && f.cut.t < f.core.show && Math.abs(f.cut.length - 0.005) < 1e-6)
      && ls.find((f) => f.id === 'GND').core.show > 0 && !ls.find((f) => f.id === 'GND').cut                       // v2.5: GND stripped, not cut
      && fxOf(kh, 'cable').filter((f) => f.group === 'leads').every((f) => f.core.show > 1e5);                     // insulated until stripped
    out.stripper = m.steps[ks].tracks.tools.some((t) => t.tool === 'stripper' && t.sub && t.sub.jaw) && m.steps[ks].checks.filter((c) => /^stripper \(cutstrip\)/.test(c.what)).length === 8
      && /cut the factory end/.test(m.steps[ks].text) && /1\/4 in/.test(m.steps[ks].text) && !!rig.tools.stripper;
    // v3.0: no crimping anywhere — no crimper track, no ferrule or splice on any lead, the text says so
    out.noCrimp = m.steps.every((st) => !st.tracks.tools.some((t) => t.tool === 'crimper') && !st.tracks.fx.some((f) => f.type === 'cable' && f.ferrule)
      && !st.checks.some((c) => /^crimper/.test(c.what))) && /Do not crimp/.test(m.steps[ks].text) && !/ferrule/i.test(m.steps[ks].text + m.steps[ks].speech);
    const d25 = fxOf(ks, 'dims').filter((f) => f.attach === undefined); out.quarterInch = d25.length === 1 && d25[0].labels.some((l) => l.text === '1/4 in');
    // the slug hides the conductor until it is stripped; the core shows afterwards
    seq.goTo(ks); seq.speed = 0;
    const c5 = () => rig.fx.get(ks).find((o) => o.userData.fx.type === 'cable' && o.userData.fx.id === 'White 5');
    const f5 = c5().userData.fx;
    rig.apply(ks, f5.core.show - 0.05); const before = [c5().userData.core.visible, c5().userData.slug.visible];
    rig.apply(ks, f5.core.show + f5.core.slide + 0.1); const after = [c5().userData.core.visible, c5().userData.slug.visible];
    out.stripOrder = !before[0] && before[1] && after[0] && !after[1];
    // v3.0: the conductors go into their terminals in step 15 (after stripping and twisting), the buttons are pressed in step 16
    const lw = fxOf(kw, 'cable').filter((f) => f.group === 'leads');
    const tip = (f) => new THREE.Vector3().fromArray(f.points[f.points.length - 1]).add(new THREE.Vector3(...f.end[f.end.length - 1].slice(1, 4)));
    const tipOf = (n) => tip(lw.find((f) => f.id === n));
    out.pairGap = [['Black', 'Grey'], ['Red', 'Blue'], ['Orange', 'Brown']].map(([a, b]) => tipOf(a).distanceTo(tipOf(b)));
    const lastStrip = Math.max(...m.steps[ks].tracks.tools.filter((t) => t.tool === 'stripper').map((t) => t.keys.at(-1)[0]));
    const twistEnd = Math.max(...ls.filter((f) => f.twist).map((f) => f.twist.t[1]));
    const inTerm = ls.filter((f) => f.end.length > 3).map((f) => f.end.at(-1)[0]);
    out.insertAfterPrep = ls.length === 9 && inTerm.length === 9 && inTerm.every((t) => t > Math.max(lastStrip, twistEnd))
      && ls.every((f) => { const e = f.end.at(-1), w = lw.find((x) => x.id === f.id).end.at(-1); return Math.hypot(e[1] - w[1], e[2] - w[2], e[3] - w[3]) < 1e-9; });   // step 16 starts where 15 ended
    out.cableChecks = [kr, kc, T('Coil the motor cable and secure it with two cable ties')].every((k) => m.steps[k].checks.filter((c) => /motor (cable|leads)/.test(c.what)).every((c) => c.clear));
    out.wiringFlag = m.steps[ks].flags.some((f) => /230\/3\/60/.test(f) && /Black\+Grey → 1/.test(f) && /Orange\+Brown → 3/.test(f));
    out.wiringText = /Black \+ Grey → 1/.test(m.steps[ks].text) && /button 4/.test(m.steps[kw].text) && /PE clamp/.test(m.steps[kw].text) && /lock that terminal at once/.test(m.steps[kw].text);
    // v2.4: actuator buttons supplied lifted (staged with the insert in step 15), pressed down one by one in step 16
    const ins = m.steps[ks].tracks.parts.find((tr) => tr.node === id('CSHM 06 Connector Insert'));
    const insEnd = ins.keys.at(-1).slice(1, 4);
    out.buttons = m.node(id('CSHM 06 Connector Insert')).step === ks && [1, 2, 3, 4, 5, 6].every((k) => {
      const tr = m.steps[kw].tracks.parts.find((x) => x.node === id(`Actuator Button ${k}`)); if (!tr || m.node(id(`Actuator Button ${k}`)).step !== ks) return false;
      const lifted = tr.keys.some((q) => Math.abs(q[2] - insEnd[1] - 0.0025) < 1e-6 && Math.abs(q[1] - insEnd[0]) < 1e-6);
      const e = tr.keys.at(-1); return lifted && Math.hypot(e[1] - insEnd[0], e[2] - insEnd[1], e[3] - insEnd[2]) < 1e-6;   // v4.0: lifted, then seated in the same step
    });
    const pins = fxOf(kw, 'dims').filter((f) => f.attach === id('CSHM 06 Connector Insert'));
    const pins15 = fxOf(ks, 'dims').filter((f) => f.attach === id('CSHM 06 Connector Insert'));
    out.pins = pins.map((f) => f.labels[0].text).sort().join(',') === '1,2,3,4,5,6,PE' && pins15.length === pins.length;
    out.peScrew = m.steps[kw].tracks.tools.some((t) => t.tool === 'screwdriver' && t.sub && t.sub.driver) && m.steps[kw].checks.some((c) => /screwdriver on PE/.test(c.what) && c.clear);
    out.hood = ['Connector Hood', 'M25 Cable Gland Body', 'M25 Cable Gland Nut'].every((n) => m.node(id(n)).step === kh && m.steps[khf].tracks.parts.some((tr) => tr.node === id(n)));
    const glandEnd = ((fxOf(khf, 'coupler')[0] || {}).gland || []).map((k) => k[0]).at(-1);         // v4.5: + the M25 gland body's arrow
    out.insertScrews = m.steps[khf].checks.filter((c) => /screwdriver on insert screw/.test(c.what) && c.clear).length === 4
      && fxOf(khf, 'spinArrow').filter((f) => f.t[1] !== glandEnd).length === 4 && m.steps[khf].checks.some((c) => /hood over the insert/.test(c.what) && c.clear);
    out.plugLabels = ['plug-warning', 'plug-prewired'].every((d) => fxOf(khf, 'decal').some((f) => f.id === d && f.attach === id('Connector Hood')));
    // coil on the back panel with two cable ties; the connector goes to its photographed position
    const kco = T('Coil the motor cable and secure it with two cable ties');
    const ce = m.steps[kco].tracks.parts.find((tr) => tr.node === id('CSHM 06 Connector Insert'));
    const jco = fxOf(kco, 'cable').find((f) => f.group === 'jacket');
    out.coil = ce && Math.hypot(...ce.keys[0].slice(1, 4)) > 0.1 && Math.hypot(...ce.keys[ce.keys.length - 1].slice(1, 4)) < 1e-9 && !!jco.morph
      && fxOf(kco, 'ziptie').length === 2 && fxOf(kco, 'cable').filter((f) => f.group === 'leads').every((f) => f.base && Math.hypot(...f.base[f.base.length - 1].slice(1, 4)) > 0.1);
    // v2.4: the connector follows the cable end — its offset is the jacket morph's own eased parameter at every key
    const eas = (u) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);
    const [m0, m1] = jco.morph.t, W0 = ce.keys.find((k) => k[0] >= m0 - 1e-6).slice(1, 4);
    out.coilSync = ce.keys.filter((k) => k[0] >= m0 - 1e-6 && k[0] <= m1 + 1e-6).length >= 20 && ce.keys.filter((k) => k[0] >= m0 - 1e-6 && k[0] <= m1 + 1e-6)
      .every((k) => { const u = eas((k[0] - m0) / (m1 - m0)); return Math.hypot(k[1] - W0[0] * (1 - u), k[2] - W0[1] * (1 - u), k[3] - W0[2] * (1 - u)) < 2e-6; })
      && m.steps[kco].checks.every((c) => !/motor cable/.test(c.what) || c.clear);
    // stickers on both stage filters, attached (exploded + assembled); soft highlight keeps them readable
    const st = m.steps.flatMap((s) => s.tracks.fx.filter((f) => f.type === 'decal' && /sticker/.test(f.id)));
    out.stickers = st.map((f) => [f.id, m.node(f.attach).name, !!f.kit]);
    out.soft = ['Install Stage Filter 1', 'Install Stage Filter 2'].every((t) => m.steps[T(t)].camera.highlight === 'soft');
    out.filterDims = ['Install Stage Filter 1', 'Install Stage Filter 2'].every((t) => {        // v2.4: until the filter is fully in
      const k = T(t), d = fxOf(k, 'dims')[0]; const end = Math.max(...m.steps[k].tracks.parts.map((tr) => tr.keys.at(-1)[0]));
      return d && d.t[1] >= end; });
    seq.goTo(T('Install Stage Filter 1')); seq.speed = 0; rig.apply(T('Install Stage Filter 1'), 7);
    const fmesh = []; app.loaded.objects.get(id('Filter Frame Half (1)')).traverse((o) => { if (o.isMesh && !o.userData.isXray) fmesh.push(o); });
    out.softState = fmesh.length > 0 && fmesh.every((o) => o.material.emissiveIntensity < 0.1 && !(o.children.find((c) => c.userData.isXray) || {}).visible);
    seq.goTo(-1, { animate: false });
    const kS = m.steps.findIndex((s) => s.tracks.fx.some((f) => f.id === 'sticker-mf55-f001'));
    const stObj = rig.fx.get(kS).find((o) => o.userData.fx.id === 'sticker-mf55-f001');
    app.viewer.scene.updateMatrixWorld();
    const sp = new THREE.Vector3().setFromMatrixPosition(stObj.matrixWorld);
    const fb = new THREE.Box3().setFromObject(app.loaded.objects.get(id('Filter Frame Half (1)')));
    out.stickerKit = stObj.visible && fb.distanceToPoint(sp) < 0.003;
    // access door: kit separation; clip nuts — Clip Nut / Clip Nut (1) come with the main body
    const door = new THREE.Box3().setFromObject(app.loaded.objects.get(id('Access Door')));
    const filt = new THREE.Box3();
    for (const g of ['StageFilter1_MechanicalFilter', 'StageFilter2_MechanicalFilter']) m.partIds.filter((i) => m.node(m.node(i).parent).name === g).forEach((i) => filt.expandByObject(app.loaded.objects.get(i)));
    out.doorKit = !door.intersectsBox(filt) && door.min.x - filt.max.x > 0.02;
    const gbc = app.loaded.objects.get(id('Gauge Box Cover')); const g0 = new THREE.Vector3().setFromMatrixPosition(rig.parts.get(id('Gauge Box Cover')).L0);
    out.gaugeCoverKit = gbc.position.distanceTo(g0) > 0.1;
    const kclip = T('Install the clip nuts');             // v3.1: the access door clip nuts are installed with all the others in step 2
    out.clips = ['Clip Nut (12)', 'Clip Nut (5)'].filter((n) => m.steps[kclip].nodes.includes(id(n)));
    out.clipsPre = ['Clip Nut', 'Clip Nut (1)'].every((n) => m.node(id(n)).step === 0 && !m.steps.some((s, k) => k > 0 && s.tracks.parts.some((tr) => tr.node === id(n) && !tr.hold)));
    // door: rubber gasket tape first (4 strips, long sides first), then the black silicone bead, attached to the door
    // v3.0: the gasket tape comes already applied on the filter cover (shown from the start, never laid); only the silicone is applied
    const kg = T('Apply the black silicone to the door gasket'), kd = T('Install and fasten the filter cover');
    const tapes = fxOf(kg, 'gasket'), beads = fxOf(kg, 'bead');
    out.tape = tapes.length === 4 && tapes.every((f) => f.closed === false && Math.abs(f.width - 0.0254) < 1e-6 && Math.abs(f.section - 0.00476) < 1e-6 && f.attach === id('Access Door')
      && f.preapplied && f.grow[1] <= 0)
      && beads.length === 1 && beads[0].colour === '#19191b' && beads[0].grow[0] > 0 && beads[0].attach === id('Access Door')
      && /already applied/.test(m.steps[kg].text) && /do not apply tape/.test(m.steps[kg].text);
    // v2.4: the bead (and the nozzle) stay outside the Door Frame outline on the door face
    const fr = m.node(id('Door Frame')), r_ = beads[0].diameter / 2;
    out.beadOutside = beads[0].points.every((p) => Math.hypot(Math.max(fr.bboxMin[1] - p[1], 0, p[1] - fr.bboxMax[1]), Math.max(Math.abs(p[2]) - fr.bboxMax[2], 0)) >= r_)
      && m.steps[kg].checks.some((c) => /caulking dispenser vs Door Frame/.test(c.what) && c.clear);
    seq.goTo(kd); seq.speed = 0; rig.apply(kd, 0.01); app.viewer.scene.updateMatrixWorld();
    const gm = rig.fx.get(kg).find((o) => o.userData.fx.type === 'gasket');
    const gb = new THREE.Box3().setFromObject(gm), db = new THREE.Box3().setFromObject(app.loaded.objects.get(id('Access Door')));
    rig.apply(kd, m.steps[kd].duration); app.viewer.scene.updateMatrixWorld();
    const gb2 = new THREE.Box3().setFromObject(gm), db2 = new THREE.Box3().setFromObject(app.loaded.objects.get(id('Access Door')));
    const moved = (a, b) => a.getCenter(new THREE.Vector3()).sub(b.getCenter(new THREE.Vector3()));
    out.gasketFollows = gb.intersectsBox(db.clone().expandByScalar(0.001)) && gb2.intersectsBox(db2.clone().expandByScalar(0.001))
      && moved(gb, gb2).distanceTo(moved(db, db2)) < 0.012 && moved(db, db2).length() > 0.3;
    out.washerLabel = m.steps[kd].hardware.some((h) => h.name === 'Bonded Sealed Washer') && /bonded sealed washer/i.test(m.steps[kd].text);
    // decals in inches; bracket holes tapped on the worktable (not on the body); wrench hold on the clamp bolts
    const kdc = T('Apply the front panel decals');
    const dims = fxOf(kdc, 'dims');
    out.dims = dims.length === 3 && dims.every((f) => f.labels.length === 2 && f.labels.every((l) => / in$/.test(l.text)) && f.refs.length === 1);
    // v4.0: the brackets come tapped — no tapping step; they are picked up from the worktable and fitted directly
    const ktp = T('Tap the filter clamp bolt brackets'), kpb = T('Position the filter clamp bolt brackets');
    const trb = m.steps[kpb].tracks.parts.find((tr) => tr.node === id('Filter Clamp Bolt Bracket'));
    out.tap = ktp < 0 && !m.steps.some((st) => st.tracks.tools.some((t) => t.tool === 'tapdrill') && /bracket/i.test(st.title)) && !!trb && trb.keys[0][3] > 0.25
      && m.node(id('Filter Clamp Bolt Bracket')).step === kpb && m.steps[kpb].checks.every((c) => c.clear) && /tapped/.test(m.steps[kpb].text);
    const kc2 = T('Fasten the filter clamp bolt brackets');
    const wr = m.steps[kc2].tracks.tools.filter((t) => t.tool === 'wrench');
    const nutArrows = fxOf(kc2, 'spinArrow').slice(-2);
    out.hold = wr.length === 2 && nutArrows.every((a, i) => { const k = wr[i].keys; const eng = k[1]; return k[0][0] <= a.t[0] && k[k.length - 1][0] >= a.t[1]
      && k.filter((x) => x[0] >= a.t[0] && x[0] <= a.t[1]).every((x) => Math.hypot(x[1] - eng[1], x[2] - eng[2], x[3] - eng[3]) < 1e-6); });
    // gauge: hole tapped, gauge (and its box cover) installed before the electrical verification
    const kv = T('Electrical system verification'), ktg = T('Tap the gauge mounting hole'), kg2 = T('Install the pressure gauge and its box cover');
    const wg = m.steps[kg2].tracks.tools.find((t) => t.tool === 'wrench');
    const cov = m.steps[kg2].tracks.parts.find((tr) => tr.node === id('Gauge Box Cover'));
    const kgc = T('Apply the level sticker and check the pressure gauge');
    out.gauge = !!wg && m.node(id('Gauge Box Cover')).step === kg2 && cov.keys[1][0] >= wg.keys[wg.keys.length - 1][0] - 1e-6
      && ktg === kg2 - 1 && kgc === kg2 + 1 && kv === kgc + 2 && T('Install the Fibre Bed Filter') === kgc + 1 && kco < ktg && m.steps[ktg].tracks.tools.some((t) => t.tool === 'tapdrill') && out.titles.filter((t) => t === 'Install the pressure gauge and its box cover').length === 1
      && m.steps[kgc].check && m.steps[kgc].check.icon === 'look' && /needle/.test(m.steps[kgc].text);
    // verification: rotation arrow + air path + listening check
    const fv = m.steps[kv].tracks.fx;
    const sa = fv.find((f) => f.type === 'spinArrow'), af = fv.find((f) => f.type === 'airflow');
    const rAx = (p) => Math.hypot(p[0] - sa.centre[0], p[2] - sa.centre[2]);
    out.airflow = !!(sa && af && af.colour !== '#ff7a1a' && sa.sense === 1 && af.paths.length >= 4
      && af.paths.every((P) => P[0][1] < -0.25 && P[P.length - 1][1] > 0.3 && P.some((p) => p[1] > -0.1 && p[1] < -0.065 && rAx(p) < 0.077)
        && P.filter((p) => p[1] > -0.016 && p[1] < 0.107).every((p) => rAx(p) > 0.085) && P.some((p) => Math.abs(p[1]) < 0.03 && rAx(p) > 0.126))
      && m.steps[kv].checks.some((c) => /airflow paths/.test(c.what) && c.clear));
    seq.goTo(kv);
    const chk = document.getElementById('step-check');
    out.listen = m.steps[kv].check && m.steps[kv].check.icon === 'listen' && !chk.hidden && !!chk.querySelector('svg') && /friction|rubbing/i.test(chk.textContent) && /rubbing noise/.test(m.steps[kv].text);
    // Fibre Bed Filter terminology; bellmouth on its plate first (worktable, machine screws), then into the unit
    out.hepa = m.steps.some((s) => /hepa/i.test(s.title + s.text + s.speech));
    out.fbf = m.steps.some((s) => s.title === 'Install the Fibre Bed Filter') && [...m.nodes.values()].some((n) => n.name === 'HepaFilter' && n.label === 'Fibre Bed Filter');
    const kba = T('Assemble the inlet bellmouth on its mounting plate'), kbi = T('Turn the unit over and install the bellmouth plate assembly');
    const bmt = m.steps[kba].tracks.parts.find((tr) => tr.node === id('Impeller Inlet Bellmouth'));
    out.bellmouth = m.node(id('Impeller Inlet Bellmouth')).step === kba && Math.abs(Math.abs(bmt.keys[bmt.keys.length - 1][4]) - 1) < 1e-3 && kbi === kba + 1
      && /sheet metal screws/.test(m.steps[kba].text) && !/bolt|nut/i.test(m.steps[kba].title + m.steps[kba].text) && m.steps[kbi].checks.every((c) => c.clear)
      && ['Bellmouth Machine Screw', 'Bellmouth Machine Screw (5)'].every((n) => m.node(id(n)).label === 'Sheet Metal Screw')     // v2.9 terminology (CAD node names unchanged)
      && m.steps[kba].tracks.tools.some((t) => t.tool === 'drill') && fxOf(kba, 'spinArrow').length === 6 && !m.steps[kba].nodes.some((i) => /Nut/.test(m.node(i).name));
    // v3.0: the unit is turned over first (the plate assembly waits on the worktable, stage frame), then the plate assembly is lifted
    // straight up off the table (stage up = CAD -y while the unit is upside down) without turning, and lowered onto the track
    const pl = m.steps[kbi].tracks.parts.find((tr) => tr.node === id('Bellmouth Mounting Plate'));
    const k0 = pl.keys.find((k) => k[0] > pl.stageUntil + 1e-6);
    const liftEnd = pl.keys.find((k) => k[0] > k0[0] && k0[2] - k[2] > 0.2);
    out.liftFirst = pl.stageUntil > 0 && !!liftEnd && Math.abs(Math.abs(liftEnd[7]) - 1) < 1e-6 && Math.abs(Math.abs(k0[7]) - 1) < 1e-6
      && Math.hypot(liftEnd[1] - k0[1], liftEnd[3] - k0[3]) < 1e-6;
    // back panel: data tag (with its two screws) and three labels
    const kdt = T('Rivet the data tag and apply the back-panel labels');
    out.backLabels = m.node(id('Data Tag')).step === kdt && ['Data Tag Rivet', 'Data Tag Rivet (1)'].every((n) => m.node(id(n)).step === kdt)
      && m.steps[kdt].tracks.tools.some((t) => t.tool === 'rivetgun') && !m.steps[kdt].tracks.tools.some((t) => t.tool === 'drill')
      && ['data-tag', 'motor-info', 'warning-disconnect', 'caution-disconnect'].every((d) => m.steps[kdt].tracks.fx.some((f) => f.type === 'decal' && f.id === d));
    out.noGaugeRivetStep = !out.titles.includes('Rivet the gauge box enclosure') && m.partIds.filter((i) => /^Closed-End Rivet/.test(m.node(i).name)).every((i) => m.node(i).step === 0 || m.node(i).step === m.node(id('Access Door')).step);
    // presentation worktable never shows in the finished machine
    seq.goTo(m.stepCount - 1, { animate: false }); rig.setPosition(m.stepCount); 
    out.noTableAtEnd = [...rig.fx.values()].flat().filter((o) => o.userData.fx.type === 'prop').every((o) => !o.visible);
    return out;
  });
  check(v22.lconn && v22.oldGone, 'CAD: L-connector replaces the cable strain relief; v2.4: CSHM 06 insert with six separate actuator buttons, TMAV 06 L25 hood + M20 gland (3 parts), data tag + 2 rivets; the 6 bellmouth nuts and back panel screws (10)/(11) removed');
  check(v22.rivStep1 === v22.riv.length - 6 && v22.rivDoor === 6 && v22.rivetGunRivets === 2 && v22.clipsPre && v22.noGaugeRivetStep,
    `main-body rivets (gauge box included) shown from step 1 (${v22.rivStep1}), 6 door rivets with the door, rivet gun on the 2 data-tag rivets; gauge-box rivet step removed; Clip Nut / Clip Nut (1) pre-installed`);
  check(v22.lconnector && v22.ratchet, 'L-connector black; HT200 (grey) wound on its thread with the caulking gun off the unit (bead attached to the body), no separate O-ring operation; locknut tightened with the ratchet');
  check(JSON.stringify(v22.bench) === JSON.stringify([0, 0.04, 0.6]) && v22.wheelWithMotor && v22.bracketStep && v22.table && v22.lowered,
    'motorized impeller (motor + wheel, as supplied) on a worktable beside the unit; Motor Mounting Bracket-1 fitted onto it there; the assembly is lifted into the unit');
  check(v22.torque && v22.marks && v22.arrow && v22.tabTie, 'motor bolts tightened one by one with the torque wrench (approved torque, no invented value), red marks, yellow rotation-arrow sticker (26 × 77 mm) and the cable tie on the bracket tab');
  check(v22.clipText, 'the clip-nut step ends with the seating / alignment / holding check (v3.1: one step; step 11 refers to it)');
  check(v22.jacket && v22.order, 'motor cable: black outer jacket (Ø8 mm) fed from the bracket tab through the L-connector — routed BEFORE the bracket is fastened');
  check(v22.strip && v22.cores && v22.quarterInch && v22.stripOrder && v22.stripper && v22.noCrimp,
    'v3.0 cable end: hood threaded on, jacket cut back 1.5 in (dimension), factory ends cut off (not GND) and leads stripped 1/4 in with the generic cutter / stripper, pairs twisted — no ferrules, no splices, no crimping anywhere');
  check(v22.insertAfterPrep && v22.pairGap.every((d) => Math.abs(d - 0.0017) < 0.0002) && v22.wiringFlag && v22.wiringText && v22.cableChecks,
    'v3.0 step 15: after stripping and twisting, every bare conductor goes into its terminal (1, 2, 3, 5, 6, PE; 4 empty; pairs side by side), step 16 starts from there; 230/3/60; cable collision-checked');
  check(v22.buttons && v22.pins && v22.peScrew, 'v4.0 step 15: insert staged with its buttons lifted; terminal by terminal the number is shown (1–6 + PE), the conductors go in and its orange button is pressed down to lock it; the PE screw with the screwdriver');
  check(v22.hood && v22.insertScrews && v22.plugLabels, 'hood (TMAV 06 L25 + M25 cable gland) slid down over the insert, four insert screws tightened with the screwdriver (arrows), WARNING and 230/3/60 labels on the hood');
  check(v22.coil && v22.coilSync, 'cable coiled on the back panel (two turns) with two cable ties; the connector moves with the cable end (same eased motion as the jacket), leads and jacket with it, collision-checked');
  check(v22.stickers.length === 2 && v22.stickers.every((x) => x[2]) && v22.stickerKit && v22.soft && v22.softState,
    `filter labels on both stage filters (${v22.stickers.map((x) => `${x[0]} → ${x[1]}`).join(', ')}), attached; soft highlight (no x-ray overlay) keeps them readable`);
  check(v22.filterDims, 'stage filter label measurements stay visible until each filter is fully installed');
  check(v22.doorKit && v22.gaugeCoverKit && v22.clips.join() === 'Clip Nut (12),Clip Nut (5)', 'components view: door clear of the filters, gauge box cover exploded; the upper door clip nuts Clip Nut (12) / (5) are installed in the clip-nut step (v3.1)');
  check(v22.tape && v22.gasketFollows && v22.washerLabel && v22.beadOutside, 'v3.0 door: the rubber gasket tape (4 strips, 1 in × .187 in) is already on the cover from the start (never laid), only the black silicone bead is applied along its inner edge — outside the Door Frame, nozzle clear of it — both following the door; Bonded Sealed Washer naming');
  check(v22.dims && v22.tap && v22.hold, 'decal positions in inches; v4.0: the clamp bolt brackets come tapped (no tapping step) and are fitted from the worktable; clamp bolt held by the wrench while the drill drives its nut');
  check(v22.gauge && v22.airflow && v22.listen && !v22.hepa && v22.fbf, 'gauge hole tapped, gauge + box cover installed, gauge check (look icon) BEFORE the electrical verification; air path + rotation arrow; listening check (icon); Fibre Bed Filter');
  check(v22.bellmouth && v22.liftFirst && v22.backLabels && v22.noTableAtEnd, 'bellmouth on its plate with six sheet metal screws (v2.9 terminology; drill + arrows, no nuts); v3.0: the plate assembly waits on the table while the unit turns over, then is lifted straight up without turning; data tag riveted + labels; worktable never in the finished machine');

  // v2.4 workflow rules: lateral L-connector view, outward marks, pin numbers at the drawing's terminals, notation, automatic restart
  const v24 = await page.evaluate(async () => {
    const m = app.model, rig = app.rig, seq = app.seq; const T = (t) => m.steps.findIndex((s) => s.title === t);
    const byName = new Map(m.partIds.map((id) => [m.node(id).name, id])); const id = (n) => byName.get(n);
    const out = {};
    const c3 = m.steps[T('Seal and fit the L-connector')].camera;
    out.lateral = c3.shots.length >= 4 && c3.shots.every((sh) => { const d = sh.slice(4, 7), n = Math.hypot(...d); return Math.abs(d[2]) / n > 0.8 && Math.abs(d[1]) / n < 0.45; });
    const k8 = T('Mark the motor mounting bolts'), ln = m.steps[k8].tracks.fx.filter((f) => f.type === 'line');
    const cx = ln.reduce((a, f) => a + f.points[0][0], 0) / ln.length, cz = ln.reduce((a, f) => a + f.points[0][2], 0) / ln.length;
    out.marksOut = ln.length === 4 && ln.every((f) => {
      const a = f.points[0], b = f.points.at(-1), d = [b[0] - a[0], b[2] - a[2]], r = [a[0] - cx, a[2] - cz];
      return (d[0] * r[0] + d[1] * r[1]) / Math.hypot(...d) / Math.hypot(...r) > 0.95; });
    // terminal table read from the insert drawing (insert frame, mm): x along the row, y across
    const TERM = { 1: [64.0, 23.93], 2: [57.3, 23.93], 3: [50.6, 23.93], 4: [64.0, 33.43], 5: [57.3, 33.43], 6: [50.6, 33.43], PE: [70.8, 28.68] };
    const kw = T('Prepare the motor leads, insert and lock each terminal');          // v4.0: numbers, conductors and locks in step 15
    const pins = m.steps[kw].tracks.fx.filter((f) => f.type === 'dims' && f.attach === id('CSHM 06 Connector Insert'));
    const off = pins.map((f) => { const a = f.segments[0][0], t = TERM[f.labels[0].text]; return [a[0] - t[1] / 1000, a[2] - t[0] / 1000]; });
    out.pinPos = pins.length === 7 && off.every((o) => Math.hypot(o[0] - off[0][0], o[1] - off[0][1]) < 2e-5);
    // v2.5: one number at a time, in terminal order, each shown while its conductor goes in and its button is pressed (lock)
    const order = ['1', '2', '3', '4', '5', '6', 'PE'], byPin = Object.fromEntries(pins.map((f) => [f.labels[0].text, f]));
    const press = (pin) => { const tr = m.steps[kw].tracks.parts.find((x) => x.node === id(`Actuator Button ${pin}`)); const k = tr.keys; return k.at(-1)[0]; };
    out.pinsVisible = order.every((p, i) => byPin[p] && (i === 0 || byPin[p].t[0] >= byPin[order[i - 1]].t[1] - 1e-6))
      && ['1', '2', '3', '4', '5', '6'].every((p) => press(p) > byPin[p].t[0] && press(p) <= byPin[p].t[1])
      && m.steps[kw].tracks.tools.filter((t) => t.tool === 'screwdriver').every((t) => t.keys[0][0] >= byPin.PE.t[0] && t.keys.at(-1)[0] <= byPin.PE.t[1] + 1e-6);
    // operator texts: inch fractions (1.5 in for the jacket), no inch marks, no decimal inches otherwise
    const txt = m.steps.map((s) => `${s.text} ${s.speech || ''}`).join(' ');
    out.notation = !/\d\s*"|\d''/.test(txt) && (txt.match(/\b\d*\.\d+\s?in\b/g) || []).every((x) => x === '1.5 in') && /1\/4 in/.test(txt) && /3\/8 in/.test(txt);
    out.titlesShort = m.steps.every((s) => s.title.length <= 60);
    // automatic restart: after the final step (and its hold) the tutorial returns to its start; not while the voice speaks
    const snap = () => [...app.loaded.objects.values()].map((o) => [o.visible, ...o.position.toArray().map((v) => +v.toFixed(6))].join());
    seq.goTo(seq.first, { animate: false }); const s0 = snap();
    const ok0 = seq.canRestart, sp0 = seq.speed; seq.speed = 1; let fired = 0; const onR = () => fired++; seq.addEventListener('autorestart', onR);
    seq.canRestart = () => false; seq.goTo(seq.last); seq.update(seq.duration + seq.hold + 0.1); seq.update(5);
    out.waitsForVoice = seq.pos === seq.last && fired === 0 && !seq.looping && seq.t > seq.duration + seq.hold + 5;
    seq.canRestart = () => true; seq.update(0.05);
    const s1 = snap(); out.restart = seq.pos === seq.first && fired === 1 && JSON.stringify(s1) === JSON.stringify(s0);
    out.dbg = [seq.pos, fired, s1.filter((x, i) => x !== s0[i]).slice(0, 3)];
    seq.canRestart = ok0; seq.speed = sp0; seq.removeEventListener('autorestart', onR);
    out.autoCfg = seq.autoRestart === true;
    return out;
  });
  check(v24.lateral, 'step 3: L-connector sealing seen from the side (lateral camera on every shot)');
  check(v24.marksOut, 'step 8: all four tightening marks run outward from the bolt pattern (same orientation rule)');
  check(v24.pinPos && v24.pinsVisible, 'insert: pin numbers 1–6 + PE anchored at the drawing terminal positions; v2.5: shown one at a time, each with its conductor and its button lock (PE with the screwdriver)');
  check(v24.notation && v24.titlesShort, 'operator texts: inch fractions (1/4 in, 3/8 in), 1.5 in jacket cutback, no inch marks or other decimal inches; short titles');
  if (!(v24.waitsForVoice && v24.restart)) console.log(JSON.stringify(v24.dbg), v24.waitsForVoice);
  check(v24.autoCfg && v24.waitsForVoice && v24.restart, 'automatic restart: after the final step + hold the tutorial returns to its start (scene identical to a fresh start), but not while the narration is speaking');
  // ---------------------------------------------------------------- v2.5 targeted improvements
  const v25 = await page.evaluate(async () => {
    const m = app.model, rig = app.rig, seq = app.seq; const T = (t) => m.steps.findIndex((s) => s.title === t);
    const byName = new Map(m.partIds.map((id) => [m.node(id).name, id])); const id = (n) => byName.get(n);
    const fxOf = (k, type) => m.steps[k].tracks.fx.filter((f) => f.type === type);
    const THREE = await import('three');
    const out = {};
    // 1 marker: orange of the other tools (vertex colours), dark writing tip, geometry untouched
    await rig.ready;
    const mk = []; rig.tools.marker.group.traverse((o) => { if (o.isMesh) mk.push(o); });
    const col = mk[0].geometry.attributes.color; let orange = 0, dark = 0;
    const O = new THREE.Color(0xe8731a), Rg = new THREE.Color(0xe8731a);    // the rivet gun's housing orange (RIVET_GUN_STYLE)
    for (let i = 0; i < col.count; i++) { const r = col.getX(i), g = col.getY(i), b = col.getZ(i); if (Math.abs(r - O.r) + Math.abs(g - O.g) + Math.abs(b - O.b) < 0.02) orange++; else if (r + g + b < 0.2) dark++; }
    out.marker = mk.length === 1 && mk[0].material.vertexColors && orange > col.count * 0.8 && dark > 0 && mk[0].material.roughness >= 0.5;
    // 2-3 GND insulated until it is stripped; v3.0: bare conductors (no ferrule mesh on any lead)
    const ks = T('Prepare the motor leads, insert and lock each terminal'), kh = T('Fit the connector hood and cut back the outer jacket');
    const g14 = fxOf(kh, 'cable').find((f) => f.id === 'GND'), g15 = fxOf(ks, 'cable').find((f) => f.id === 'GND');
    out.gnd = g14.core.show > 1e5 && g15.core.show > 0 && g15.core.show < 1e5 && !g15.cut && m.steps[ks].checks.some((c) => /stripper \(strip\) on GND/.test(c.what) && c.clear)
      && !g15.ferrule && /GND included/.test(m.steps[ks].text);
    seq.goTo(ks, { animate: false });
    const leads = (rig.fx.get(ks) || []).filter((o) => o.userData.fx && o.userData.fx.type === 'cable' && o.userData.fx.group === 'leads');
    out.collar = leads.length === 9 && leads.every((o) => !o.userData.ferrule);
    out.collarMesh = leads.every((o) => o.userData.core);
    // 5 step 17: the CameraViewStep17 view (from below, looking up at the insert face) while screwing, then one view per label face
    const k17 = T('Fit the connector hood and mate the female connector'), c17 = m.steps[k17].camera;   // v4.0: step 16
    const drv = m.steps[k17].tracks.tools.filter((t) => t.tool === 'screwdriver');
    const t0 = drv[0].keys[0][0], t1 = drv.at(-1).keys.at(-1)[0];
    const under = c17.shots.filter((sh) => sh[0] >= t0 - 0.5 && sh[0] <= t1);
    out.view17 = under.length >= 1 && under.every((sh) => sh[5] / Math.hypot(sh[4], sh[5], sh[6]) < -0.8 && sh[4] < 0);
    out.labels17 = fxOf(k17, 'decal').every((f) => { const ts = f.keys[1][0]; const sh = c17.shots.filter((x) => x[0] <= ts + 0.2 && x[0] >= ts - 1.2);
      return f.keys[0][0] > t1 && sh.length && sh.some((x) => (x[4] * f.normal[0] + x[5] * f.normal[1] + x[6] * f.normal[2]) / Math.hypot(x[4], x[5], x[6]) > 0.6); });
    // 6 step 19: six machine screws of the step-21 model (same geometry size), no hex flange bolts left there
    const kba = T('Assemble the inlet bellmouth on its mounting plate');
    const sz = (n) => { const b = new THREE.Box3().setFromObject(app.loaded.objects.get(id(n))); return b.getSize(new THREE.Vector3()).toArray().map((v) => +v.toFixed(5)).sort().join(); };
    seq.goTo(m.stepCount - 1, { animate: false });
    const scr = [...byName.keys()].filter((n) => /^Bellmouth Machine Screw/.test(n));
    out.screws = scr.length === 6 && scr.every((n) => m.node(id(n)).step === kba && sz(n) === sz('Self-Tapping Pan Head Screw (10)'))
      && ![7, 8, 9, 11, 12, 13].some((k) => byName.has(`Hex Flange Bolt (${k})`)) && !m.steps[kba].nodes.some((i) => /Bolt|Nut/.test(m.node(i).name))
      && m.steps[kba].tracks.tools.some((t) => t.tool === 'drill' && t.bit === 'placeholder-hex');
    // 7 step 28: rivet gun turned 90° to the right — grip to the operator's right (+z), still on the rivet axis
    const k28 = T('Rivet the data tag and apply the back-panel labels'), rg = m.steps[k28].tracks.tools.find((t) => t.tool === 'rivetgun');
    const q = rg.keys.find((k) => k[0] > 0)?.slice(4, 8) || rg.keys[0].slice(4, 8);
    const X = new THREE.Vector3(1, 0, 0).applyQuaternion(new THREE.Quaternion(...q)), Yt = new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion(...q));
    out.rivetRoll = X.z < -0.95 && Math.abs(Yt.x) > 0.95 && m.steps[k28].checks.filter((c) => /rivet gun on/.test(c.what)).every((c) => c.clear);
    // 8 step 32: both cable ties close round touching passes, the coil never passes through itself
    const k32 = T('Coil the motor cable and secure it with two cable ties');
    const tieChecks = m.steps[k32].checks.filter((c) => /^cable tie \d: .*closes round (\d) cable passes/.test(c.what));
    out.ties = fxOf(k32, 'ziptie').length === 2 && tieChecks.length === 2 && tieChecks.every((c) => c.clear) && /closes round 3/.test(tieChecks[0].what)
      && m.steps[k32].checks.some((c) => /no pass through another/.test(c.what) && c.clear) && /wrapped round the cable/.test(m.steps[k32].text);
    // 9 step 35: level sticker on the gauge dial (in the text), pointer at rest
    const k35 = T('Apply the level sticker and check the pressure gauge');
    const lv = fxOf(k35, 'decal').find((f) => f.id === 'gauge-level');
    out.level = !!lv && lv.attach === id('Pressure Gauge') && /level sticker/.test(m.steps[k35].text) && /level sticker/i.test(m.steps[k35].check.text)
      && Math.abs(lv.width - 0.053) < 1e-6 && fxOf(T('Install the pressure gauge and its box cover'), 'needle').length === 1;
    // 10 electrical test: after the impeller animation (x-ray ends) the pointer rises into the green band and fluctuates there
    const kv = T('Electrical system verification'), cv = m.steps[kv].camera, nd = fxOf(kv, 'needle')[0];
    const deg = (a) => -a * 180 / Math.PI, tMove = nd.keys.find((k) => k[1] !== 0)[0], after = nd.keys.filter((k) => k[0] >= tMove + 1.5);
    const spinEnd = fxOf(kv, 'spinArrow')[0].t[1], dv = after.map((k) => deg(k[1])), mean = dv.reduce((a, b) => a + b, 0) / dv.length;
    out.gaugeRun = cv.xrayUntil >= spinEnd - 0.5 && nd.keys.find((k) => k[1] !== 0)[0] >= spinEnd && dv.every((v) => v > 43 && v < 113.5)
      && Math.max(...dv) - Math.min(...dv) > 1.5 && Math.max(...dv.map((v) => Math.abs(v - mean))) < 6 && nd.group === 'gauge-needle'
      && m.steps[kv].tracks.parts.filter((tr) => tr.axis[1] === 1).every((tr) => tr.keys.at(-1)[0] >= nd.keys.at(-1)[0] - 0.05);
    // 11-12 order: gauge check -> FBF in -> electrical test -> FBF out (onto the worktable) -> final check -> storage
    const kf = T('Install the Fibre Bed Filter'), kr = T('Remove the Fibre Bed Filter'), kfin = T('Final assembly overview'), kst = T('Move the unit to workshop storage');
    const fbf = m.partIds.filter((i) => m.node(m.node(i).parent).name === 'HepaFilter');
    out.order = m.stepCount === 37 && kf === k35 + 1 && kv === kf + 1 && kr === kv + 1 && kfin === kr + 1 && kst === kfin + 1 && kst === m.stepCount - 1
      && !m.steps.some((s) => /^Install the filter clamp$/i.test(s.title)) && fbf.every((i) => m.node(i).step === kf && m.node(i).removed === kr)
      && fxOf(kr, 'prop').length === 1 && m.steps[kr].checks.every((c) => c.clear) && !m.steps[kr].nodes.length
      && m.steps[kr].tracks.parts.length === fbf.length && fxOf(kr, 'needle').length === 1 && fxOf(kr, 'needle')[0].keys.every((k) => k[1] === 0);
    // runtime: FBF and clamp gone after the removal / in the overview, the clamp in the components view
    const vis = (i) => app.loaded.meshesByPart.get(i).some((ms) => { let o = ms; while (o) { if (!o.visible) return false; o = o.parent; } return true; });
    const clamp = ['Filter Clamp', 'Filter Clamp Knob', 'Filter Clamp Knob (1)'].map(id);
    seq.goTo(kr + 1, { animate: false }); const gone = fbf.every((i) => !vis(i)) && clamp.every((i) => !vis(i));
    seq.goTo(kf, { animate: false }); const there = fbf.every(vis) && clamp.every((i) => !vis(i));
    seq.goTo(-2, { animate: false }); const ovr = fbf.every((i) => !vis(i)) && clamp.every((i) => !vis(i));
    seq.goTo(-1, { animate: false }); const kit = clamp.every(vis);
    out.visibility = gone && there && ovr && kit;
    // 13 storage: rack + five stored copies (instanced), the unit carried onto the free slot, shadow off; back home afterwards
    const st = fxOf(kst, 'storage')[0];
    seq.goTo(kst); seq.speed = 0; seq.t = m.steps[kst].duration; rig.apply(kst, seq.t);
    const so = (rig.fx.get(kst) || []).find((o) => o.userData.fx.type === 'storage');
    const inst = so.userData.copies.children.filter((c) => c.isInstancedMesh);
    const end = st.move.at(-1), body = app.loaded.objects.get(id('Unit Body'));
    const wp = new THREE.Vector3(); body.getWorldPosition(wp); const rootP = new THREE.Vector3(); app.loaded.root.getWorldPosition(rootP);
    out.storage = st.slots.length === 5 && inst.length > 10 && inst.every((c) => c.count === 5) && Math.abs(end[1] - st.slots[0][0]) < 1e-9
      && Math.abs(end[2] - st.slots[0][1]) < 1e-9 && st.slots.every((p, i) => i === 0 || Math.abs(p[2] - st.slots[i - 1][2] - 0.48) < 1e-9)
      && Math.abs(rig.carrierOff.x - end[1]) < 1e-9 && Math.abs(rig.carrierOff.y - end[2]) < 1e-9 && app.viewer.contactShadow.visible === false
      && m.steps[kst].checks.some((c) => /storage rack/.test(c.what) && c.clear) && so.parent === rig.stageRoot;
    seq.speed = 1; seq.goTo(-2, { animate: false });
    out.home = rig.carrierOff.length() === 0;
    return out;
  });
  check(v25.marker, 'v2.5 marker: orange like the other tools (satin, vertex colours on the original geometry), dark writing tip');
  check(v25.gnd && v25.collar && v25.collarMesh, 'v2.5 step 15: GND insulated until the cutter / stripper strips it; v3.0: every lead ends in bare copper (no ferrule, no crimp)');
  check(v25.view17 && v25.labels17, 'v2.5 step 17: reference view from below the insert while the screws are tightened, then a view of each hood face as its label goes on');
  check(v25.screws, 'v2.5 step 19: six machine screws of the step-21 model (same size), driven with the drill bit; no hex flange bolts or nuts left');
  check(v25.rivetRoll, 'v2.5 step 28: rivet gun turned 90° to the right (grip to the operator\'s right), on the rivet axis, collision-free');
  check(v25.ties, 'v2.5 step 32: cable tie 1 closes round the three passes at the junction, tie 2 round both turns, passes touching; the coil never passes through itself');
  check(v25.level && v25.gaugeRun, 'v2.5 gauge: level sticker on the dial (text + check), pointer at rest; after the impeller animation the pointer rises into the green band and fluctuates slightly while the motor keeps running');
  check(v25.order && v25.visibility, 'v2.5 order: gauge check → Fibre Bed Filter in → electrical test → Fibre Bed Filter out (onto the worktable) → final check → storage; no clamp step; FBF / clamp off the finished unit, clamp in the components view');
  check(v25.storage && v25.home, 'v2.5 storage: pallet rack with five stored copies (instanced), the unit carried onto the free slot of the row, floor shadow off; the unit back home afterwards');

  // v2.6 targeted inspection and assembly improvements
  const v26 = await page.evaluate(async () => {
    const m = app.model, rig = app.rig, seq = app.seq; const T = (t) => m.steps.findIndex((s) => s.title === t);
    const byName = new Map(m.partIds.map((id) => [m.node(id).name, id])); const id = (n) => byName.get(n);
    const fxOf = (k, type) => m.steps[k].tracks.fx.filter((f) => f.type === type);
    const man = app.narrator.recorded.manifest.entries; const delay = 0.15;      // CONFIG.narration.startDelayMs
    const out = {};
    // 1 inspection orbit: four faces in turn (glide shots), bends + rivets of the face in view highlighted, voice on cue
    // v4.0: the orbit is followed by the caulking inspection inside the unit (its windows carry `keep`, its glides follow the orbit's 5)
    const c1 = m.steps[0].camera, ins = c1.inspect.filter((w) => !w.keep), fi = fxOf(0, 'inspect')[0];
    const glides = c1.shots.filter((sh) => sh[8] === 1);
    const azim = glides.slice(0, 4).map((sh) => Math.atan2(sh[6], sh[4]) * 180 / Math.PI);
    const turns = azim.slice(1).map((a, i) => ((a - azim[i]) % 360 + 360) % 360);
    const rivets = m.steps[0].nodes.filter((i) => /Closed-End Rivet/.test(m.node(i).name));
    const lit = new Set(ins.flatMap((w) => w.parts));
    out.orbit = ins.length === 4 && glides.length === 13 && turns.every((d) => Math.abs(d - 90) < 1) && fi.faces.length === 4   // v4.3: 4 faces + closing + 8 caulking glides
      && fi.faces.every((f, k) => f.bends.length >= 4 && f.rings.length === ins[k].parts.length) && rivets.length === 38
      && rivets.every((i) => lit.has(i)) && glides[4][0] <= 60 && /bends and rivet/.test(m.steps[0].action);   // v4.2: step time at 2x
    seq.goTo(0); seq.speed = 0;
    const stateAt = (t) => { seq.t = t; rig.apply(0, t); app.viewer.onUpdate.forEach((f) => f(0)); const o = (rig.fx.get(0) || []).find((x) => x.userData.fx.type === 'inspect');
      return { lit: o.userData.faces.map((x) => x.visible), act: rivets.filter((i) => app.appearance.get(i) === 2).length,
               body: app.appearance.get(id('Unit Body')) }; };
    const mids = ins.map((w) => (w.t[0] + w.t[1]) / 2);
    const st = mids.map(stateAt);
    out.orbitRuntime = st.every((x, k) => x.lit.filter(Boolean).length === 1 && x.lit[k] && x.act === ins[k].parts.length && x.body === 0);
    seq.speed = 1;
    const sync = (key, step) => { const cs = man[key].cueStarts || [], cues = m.steps[step].speechCues || [], rate = m.steps[step].rate || 1;   // v4.2: cues in step time / rate
      return cs.length === cues.length && cues.every(([p, t], i) => cs[i][0].startsWith(p.slice(0, 20)) && Math.abs(cs[i][1] + delay - t / rate) < 0.06); };
    // the glide to the next face starts (at the previous shot's time) only once the face's sentence has been spoken
    // (v4.2: the orbit's glides follow its 4 sentences; inside the unit the glide to the gauge box follows the back-panel sentence,
    // the one back to the overview follows the gauge box sentence and the closing one the criteria — step time = real time × rate)
    const cs1 = man['unit-step-01'].cueStarts, r1 = m.steps[0].rate || 1, endOf = (p) => cs1.find((c) => c[0].startsWith(p))[2];
    const after = (g, p) => c1.shots[c1.shots.indexOf(g) - 1][0] / r1 >= endOf(p) + delay - 0.05;
    out.voice1 = sync('unit-step-01', 0) && glides.slice(1, 5).every((sh, k) => c1.shots[c1.shots.indexOf(sh) - 1][0] / r1 >= cs1[k][2] + delay - 0.05)
      && after(glides[6], 'Along the back panel') && after(glides[8], 'Around the gauge box') && after(glides[9], 'In the filter section')   // v4.3: the filter section
      && after(glides[10], 'From below') && after(glides[11], 'Then the same joints') && after(glides[12], 'Every caulked joint');
    // 2/4 step 18: guard positioned and aligned first, then four machine screws at its corners, each tightened with the drill
    const k18 = T('Install the impeller guard'), s18 = m.steps[k18];
    const gs = [...byName.keys()].filter((n) => /^Impeller Guard Machine Screw/.test(n));
    const guardTr = s18.tracks.parts.find((tr) => tr.node === id('Impeller Guard')), guardDone = guardTr.keys.at(-1)[0];
    const dr = s18.tracks.tools.filter((t) => t.tool === 'drill');
    const scrTr = gs.map((n) => s18.tracks.parts.find((tr) => tr.node === id(n)));
    out.guard = gs.length === 4 && gs.every((n) => m.node(id(n)).step === k18) && dr.length === 1 && dr[0].bit === 'placeholder-hex'
      && scrTr.every((tr) => tr.keys.find((k) => Math.hypot(k[1], k[2], k[3]) < 0.02)[0] >= guardDone - 1e-6)
      && fxOf(k18, 'spinArrow').length === 4 && s18.checks.filter((c) => /^drill on Impeller Guard Machine Screw/.test(c.what)).length === 4
      && s18.checks.every((c) => c.clear) && /four sheet metal screws/.test(s18.action) && !s18.flags.some((f) => /no fasteners on the impeller guard/.test(f));
    // 3 electrical verification: the step label is anchored on screen (no leader to the spinning impeller)
    const kv = T('Electrical system verification');
    seq.goTo(kv); seq.speed = 0;
    const lab = () => { seq.t += 0; rig.apply(kv, seq.t); app.viewer.onUpdate.forEach((f) => f(0)); app.viewer.onRender.forEach((f) => f());
      const el = app.stepCallout.label; return [el.style.left, el.style.top, app.stepCallout.dot.style.display, app.stepCallout.el.style.opacity].join(); };
    const spin = fxOf(kv, 'spinArrow')[0].t; const L = [];
    for (const t of [spin[0] + 0.3, spin[0] + 1.7, spin[1] - 0.5, spin[1] + 3]) { seq.t = t; L.push(lab()); }
    out.label = m.steps[kv].camera.callout === 'fixed' && L.every((x) => x === L[0]) && /none/.test(L[0]) && /,1$/.test(L[0]);
    seq.speed = 1;
    // 5 step 17: each label stays in view until its sentence has been spoken (voice on cue)
    // v4.0: step 16 (female connector sentence first, then the two label sentences)
    const k17 = T('Fit the connector hood and mate the female connector'), c17 = m.steps[k17].camera, cs17 = man['unit-step-16'].cueStarts;
    out.labels = sync('unit-step-16', k17) && cs17.length === 4 && m.steps[k17].speechCues.every(([p, t], i) => {   // v4.5: + the M25 gland sentence
      if (!/label/.test(p)) return true;
      const end = cs17[i][2] + delay, nx = c17.shots.find((sh) => sh[0] > t + 0.5); const prev = nx ? c17.shots[c17.shots.indexOf(nx) - 1] : null;
      return !nx || nx[0] - Math.min(0.9, (nx[0] - prev[0]) * 0.7) >= end - 0.05; });
    // 7 step 16: one steady reference view for terminals 4-6 (front row towards the camera, PE end left), numbers facing it
    const k16 = T('Prepare the motor leads, insert and lock each terminal'), c16 = m.steps[k16].camera;   // v4.0: terminals wired and locked in step 15
    const ref = c16.shots.filter((sh) => Math.abs(sh[4] - 0.75) < 0.05 && Math.abs(sh[5] - 0.5) < 0.05 && Math.abs(sh[6] - 0.433) < 0.05);
    const nums = fxOf(k16, 'dims').filter((f) => ['4', '5', '6'].includes(f.labels[0].text));
    const pe = fxOf(k16, 'dims').find((f) => f.labels[0].text === 'PE');
    out.view16 = ref.length >= 1 && nums.length === 3 && nums.every((f) => { const n = f.labels[0].normal; return n[0] * 0.75 + n[1] * 0.5 + n[2] * 0.433 > 0.95 * Math.hypot(0.75, 0.5, 0.433); })
      && nums.every((f) => f.t[0] >= ref[0][0] - 0.01) && c16.shots.filter((sh) => sh[0] > ref[0][0] && sh[0] < nums[2].t[1]).length === 0;
    // 6 right-hand step list: a call to action under every title
    const acts = [...document.querySelectorAll('#steps-list li[data-step] .sa')].map((e) => e.textContent);
    out.actions = m.steps.every((s) => s.action && s.action.length <= 100 && /^[A-Z][a-z]+/.test(s.action) && s.action.endsWith('.'))
      && acts.length === m.stepCount && acts.every((a, i) => a === m.steps[i].action) && new Set(m.steps.map((s) => s.action)).size === m.stepCount;
    return out;
  });
  check(v26.orbit && v26.orbitRuntime, 'v2.6 step 1: inspection orbit — the camera glides round the four faces (90° each); the bends and rivets of the face in view light up in orange (all 38 rivets once), the body itself stays plain');
  check(v26.voice1, 'v2.6 step 1: each face\'s sentence starts as the camera arrives (recording cues ±0.06 s) and the camera stays until it has been spoken');
  check(v26.guard, 'v2.6 step 18: impeller guard positioned and aligned first, then four sheet metal screws (v2.9 terminology) at its corner holes, each tightened with the drill (bit, rotation arrow), collision-free');
  check(v26.label, 'v2.6 electrical verification: the step label stays anchored on screen while the impeller spins (no leader to the moving parts)');
  check(v26.labels, 'v2.6 step 16 (v4.0 numbering): each connector label stays in view until its sentence (what the label says) has been spoken; voice on cue');
  check(v26.view16, 'v2.6 step 15 (v4.0: wired and locked there): terminals 4, 5 and 6 in one steady reference view (perspectiveElectricalConnector), their numbers facing it');
  check(v26.actions, 'v2.6 step list: a short call to action under every step title (imperative, one line, unique)');

  // v2.9: terminology (sheet metal screws; #8-32 UNC; 1/4 in NPT), the step card's planned time, smaller type, collapse
  const v29 = await page.evaluate(async () => {
    const m = app.model, S = (n) => m.steps[n - 1], txt = (n) => JSON.stringify([S(n).text, S(n).speech, S(n).action, S(n).hardware, S(n).tools]);
    const out = {};
    out.sms = [17, 18, 20].every((n) => /sheet metal screw/i.test(S(n).text) && /sheet metal screw/i.test(S(n).speech || S(n).text) && !/machine screw/i.test(S(n).text + ' ' + (S(n).speech || ''))
      && (S(n).hardware || []).filter((h) => /screw/i.test(h.name)).every((h) => /Sheet Metal Screw/.test(h.name) && /sheet metal screw/i.test(h.type)));
    out.unc = /#8-32 UNC/.test(S(27).text) && /tapped/.test(S(27).text) && !/thread to confirm/.test(txt(27));   // v4.0: brackets supplied tapped (step 27)
    out.npt = /1\/4 in NPT/.test(S(30).text) && /1\/4 in NPT/.test(S(30).tools.map((t) => t.label).join()) && !/thread to confirm/.test(txt(30));   // v4.0: step 30
    app.seq.goTo(15); await new Promise((r) => setTimeout(r, 300));          // v4.0: step 16 (2:00)
    const card = document.getElementById('step-card'), cs = (id) => parseFloat(getComputedStyle(document.getElementById(id)).fontSize);
    out.target = document.getElementById('step-target').textContent;
    out.fonts = { title: cs('step-title'), desc: cs('step-desc') };
    const w0 = card.getBoundingClientRect().width, h0 = card.getBoundingClientRect().height;
    document.getElementById('step-card-toggle').click();
    for (let k = 0; k < 150 && card.getBoundingClientRect().height > 130; k++) await new Promise((r) => setTimeout(r, 100));   // the .28 s collapse transition (slow software rendering: ~1–2 frames/s)
    const r1 = card.getBoundingClientRect();
    out.collapsed = { cls: card.classList.contains('is-collapsed'), w: Math.round(r1.width), h: Math.round(r1.height), w0: Math.round(w0), h0: Math.round(h0),
      aria: document.getElementById('step-card-toggle').getAttribute('aria-expanded'), inert: document.getElementById('step-card-body').inert,
      play: getComputedStyle(document.getElementById('nar-play')).display !== 'none' && document.getElementById('nar-play').getBoundingClientRect().height > 0,
      mini: document.getElementById('step-mini').textContent, stored: localStorage.getItem('mf550.stepcard.collapsed'), insets: { ...app.viewer.insets },
      tray: !document.getElementById('hw-tray').hidden, trayRight: document.getElementById('hw-tray').getBoundingClientRect().right - document.getElementById('viewport').getBoundingClientRect().left };
    app.seq.goTo(16); await new Promise((r) => setTimeout(r, 200));
    out.miniNext = document.getElementById('step-mini').textContent === m.steps[16].title && card.classList.contains('is-collapsed');
    document.getElementById('step-card-toggle').click();
    for (let k = 0; k < 150 && card.getBoundingClientRect().height <= 200; k++) await new Promise((r) => setTimeout(r, 100));
    out.expanded = !card.classList.contains('is-collapsed') && Math.round(card.getBoundingClientRect().height) > 200 && !document.getElementById('step-card-body').inert
      && localStorage.getItem('mf550.stepcard.collapsed') === 'false';
    return out;
  });
  check(v29.sms && v29.unc && v29.npt, 'v2.9 terminology: steps 17, 18, 20 say sheet metal screws (text, narration, hardware, no machine screws); step 27 brackets supplied tapped #8-32 UNC and step 30 1/4 in NPT in the text and the tap label');
  check(/^Planned time 2:00 · plan \d+:\d{2} → \d+:\d{2} of the 45:00 cycle$/.test(v29.target) && v29.fonts.title <= 15 && v29.fonts.desc <= 12.5,
    `v2.9 step card: "${v29.target}"; smaller type (title ${v29.fonts.title} px, text ${v29.fonts.desc} px)`);
  const vc = v29.collapsed;
  check(vc.cls && vc.aria === 'false' && vc.inert && vc.play && vc.w <= 340 && vc.h < 130 && vc.h < vc.h0 / 2 && vc.mini === 'Fit the connector hood and mate the female connector' && vc.stored === 'true'
    && (vc.tray ? Math.abs(vc.insets.left - (vc.trayRight + 8)) < 2 && vc.insets.top === 0 : vc.insets.left === 0 && vc.insets.top > 0) && v29.miniNext && v29.expanded,
    `v2.9 collapse: ${vc.w0}×${vc.h0} → ${vc.w}×${vc.h} px (step number + title + voice / pause controls stay; hidden text inert; the 3D view gets the full width — v3.1: right of the hardware panel when it is shown), remembered, follows the steps, expands again`);

  // v2.4: natural recorded voice in the unit tutorial
  await page.evaluate(() => app.seq.goTo(app.seq.first));
  if (await page.evaluate(() => app.narrator.status === 'muted')) await page.click('#nar-mute');
  await page.evaluate(() => app.seq.goTo(15));
  const uv = await waitFor(page, () => app.narrator.status === 'speaking' && app.narrator.recorded.current === 'unit-step-16'
    && app.narrator.recorded.manifest.entries['unit-step-16'].text === app.narrator.text, null, 15000);
  const eng = await page.evaluate(() => app.narrator.engine);
  check(uv, `natural voice in the unit tutorial: step 16 plays its Kokoro recording (unit-step-16, exactly the text the app shows), engine ${eng}`);
  check(errors.length === 0, `no page errors ${errors.length ? JSON.stringify(errors.slice(0, 3)) : ''}`);
  await page.close();
}


// --------------------------------------------------------------------------------------- [15] v2.7 dashboard
const RUN_CLOCK = `(() => { window.__T = Date.now(); window.__MF550_RUN_CLOCK__ = () => window.__T; })();`;

/** Mock assembly API (test only) implementing the documented contract with the app's own analytics.js. */
async function startMockApi() {
  const http = require('http');
  const A = await import(path.join(ROOT, 'public/js/runs/analytics.js'));
  const stepsJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/unit/assembly.json'), 'utf8')).steps;
  const steps = A.workflowSteps(stepsJson), targets = A.readTargets({ targets: {} }, steps);
  const runs = new Map(), log = [];
  const srv = http.createServer((req, res) => {
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, PUT, DELETE, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Accept' };
    const send = (code, body) => { res.writeHead(code, { 'Content-Type': 'application/json', ...cors }); res.end(body === undefined ? '' : JSON.stringify(body)); };
    const u = new URL(req.url, 'http://x'); log.push(`${req.method} ${u.pathname}`);
    if (req.method === 'OPTIONS') return send(204);
    if (req.method === 'GET' && u.pathname === '/api/assemblies/analytics') return send(200, A.analytics([...runs.values()], steps, targets, { tz: 'UTC' }));
    let m = u.pathname.match(/^\/api\/assemblies\/([^/]+)\/summary$/);
    if (req.method === 'GET' && m) { const r = runs.get(decodeURIComponent(m[1])); return r ? send(200, A.summarize(r, steps, targets, { tz: 'UTC' })) : send(404, { error: 'not found' }); }
    m = u.pathname.match(/^\/api\/assemblies\/([^/]+)$/);
    if (req.method === 'GET' && m && api.recordGet) { const r = runs.get(decodeURIComponent(m[1])); return r ? send(200, r) : send(404, { error: 'not found' }); }   // v4.3 (optional)
    if (req.method === 'DELETE' && m) {                                   // v2.9: delete one stored unit
      if (api.failDelete) { api.failDelete = false; return send(503, { error: 'unavailable' }); }
      return runs.delete(decodeURIComponent(m[1])) ? send(200, { deleted: decodeURIComponent(m[1]) }) : send(404, { error: 'not found' });
    }
    if (req.method === 'PUT' && m) {
      let b = ''; req.on('data', (c) => { b += c; });
      req.on('end', () => { try { const r = JSON.parse(b); if (r.id !== decodeURIComponent(m[1]) || !A.validRun(r)) return send(400, { error: 'invalid run' }); runs.set(r.id, r); send(200, { id: r.id }); } catch { send(400, { error: 'bad json' }); } });
      return;
    }
    send(404, { error: 'unknown endpoint' });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const api = { url: `http://127.0.0.1:${srv.address().port}`, runs, log, failDelete: false, close: () => srv.close() };
  return api;
}

async function testDashboard(browser) {
  console.log('\n[15] assembly run timing and the Assembly & Performance Dashboard (v2.7, v2.8)');
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 860 } });
  await ctx.addInitScript(pinProfile('high')); await ctx.addInitScript(pinTutorial('unit')); await ctx.addInitScript(speechMock()); await ctx.addInitScript(RUN_CLOCK);
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${BASE}/`);
  await waitFor(page, () => window.app && app.runs && document.getElementById('loader').style.display === 'none', null, 120000);
  const adv = `(s) => { for (let k = 0; k < s; k++) { window.__T += 1000; app.runs.stats(); } }`;
  const r1 = await page.evaluate(async (advSrc) => {
    const adv = eval(advSrc), out = {}, rec = () => app.runs.run.steps;
    app.seq.goTo(4); out.noRunAt5 = !app.runs.active;                                   // timing starts at step 1 only
    app.seq.goTo(0); out.started = app.runs.active && app.runs.stats().step === 1;
    out.chip = document.getElementById('run-ctl').classList.contains('is-active');
    adv(30); app.next();                                                                 // central NEXT
    const snap = (n) => JSON.parse(JSON.stringify(rec().find((x) => x.step_number === n) || null));
    out.s1 = snap(1);
    app.next();                                                                          // rapid: step 2 passed through
    out.s2rapid = snap(2);
    adv(4); app.prev(); adv(20); app.next(); adv(2); app.next();                         // re-entry of step 2
    out.s2 = rec().find((x) => x.step_number === 2); out.s3pre = rec().find((x) => x.step_number === 3);
    // step 4: 6 min without input -> 5 min counted, 1 min idle; hidden page time not counted
    adv(360); app.runs.input(); adv(10); app.runs.setVisible(false); adv(20); app.runs.setVisible(true); adv(5); app.next();
    out.s4 = rec().find((x) => x.step_number === 4);
    // animation loops never add visits or completions
    const before = JSON.stringify(rec()); app.seq.speed = 8; await new Promise((r) => setTimeout(r, 2500)); app.seq.speed = 1;
    out.loopsSame = JSON.stringify(rec()) === before;
    // the final step: no automatic restart while the run is timed
    const last = app.model.stepCount - 1;
    app.seq.goTo(last, { animate: false }); adv(15);
    app.narrator.stop();                                                                 // narration idle: only the run can hold the restart
    app.seq.t = app.model.steps[last].duration + 30; app.seq.update(0.016); app.seq.update(0.016);
    out.noRestart = app.seq.pos === last && app.seq.canRestart() === false;
    out.id = app.runs.run.id;
    await app.runs.flush();
    return out;
  }, adv);
  check(r1.noRunAt5 && r1.started && r1.chip, 'run timing: no run when a later step is opened first; a run starts automatically at step 1 (header chip active)');
  check(r1.s1 && r1.s1.completed_at && Math.abs(r1.s1.active_ms - 30000) < 1001 && r1.s1.visits === 1, `step 1 left forward with NEXT after 30 s: completed, ${r1.s1 && r1.s1.active_ms} ms`);
  check(r1.s2rapid && !r1.s2rapid.completed_at && r1.s2rapid.passed_through === 1 && r1.s2 && r1.s2.completed_at && r1.s2.visits === 2 && Math.abs(r1.s2.active_ms - 20000) < 2001,
    `rapid navigation: step 2 passed through is not completed; re-entered, it adds visits and time (${r1.s2 && r1.s2.visits} visits, ${r1.s2 && r1.s2.active_ms} ms)`);
  check(r1.s4 && Math.abs(r1.s4.active_ms - 315000) < 2001 && Math.abs(r1.s4.idle_ms - 60000) < 2001 && r1.s4.completed_at,
    `idle over 5 min not counted (${r1.s4 && r1.s4.active_ms} ms active, ${r1.s4 && r1.s4.idle_ms} ms idle), hidden-page time not counted`);
  check(r1.loopsSame, 'animation loops of the current step add no time record, visit or completion');
  check(r1.noRestart, 'the final step does not restart the tutorial by itself while a run is being timed');
  // refresh: the run in progress is resumed, the open visit closed at its last heartbeat (interrupted)
  await page.reload();
  await waitFor(page, () => window.app && app.runs && document.getElementById('loader').style.display === 'none', null, 120000);
  const r2 = await page.evaluate(() => ({ id: app.runs.run && app.runs.run.id, last: app.runs.run.steps.find((x) => x.step_number === app.model.stepCount) }));
  check(r2.id === r1.id && r2.last && r2.last.interrupted === 1 && !r2.last.completed_at && Math.abs(r2.last.active_ms - 15000) < 2001,
    `after a refresh the run in progress is resumed; the open final-step visit is closed at its last heartbeat (interrupted, ${r2.last && r2.last.active_ms} ms)`);
  // v2.8: Step 40 → Assembly Run window → explicit confirmation → saved record → restart (the old "Complete run" path below)
  await page.evaluate((advSrc) => { const adv = eval(advSrc); app.seq.goTo(app.model.stepCount - 1, { animate: false }); adv(8); }, adv);
  const TIME = /\b\d{1,2}:\d{2}\b|\d+(\.\d+)?\s?(s|sec|secs|min|mins|h)\b/i;
  const fin0 = await page.evaluate(() => ({ label: document.getElementById('btn-next').innerText.replace(/\s+/g, ' ').trim().toLowerCase(), dis: document.getElementById('btn-next').disabled,
    top: document.querySelector('.topbar').innerText, chip: document.getElementById('run-ctl').dataset.state }));
  await page.click('#btn-next');
  await page.waitForSelector('#run-pop.is-finish:not([hidden])');
  const fin1 = await page.evaluate(() => { const g = app.next('gesture'); const k = app.next('key');
    return { g, k, active: app.runs.active, open: !document.getElementById('run-pop').hidden, text: document.getElementById('run-pop').innerText }; });
  check(fin0.label === 'finish run' && !fin0.dis && fin0.chip === 'active' && !TIME.test(fin0.top) && fin1.g === 'finish' && fin1.k === 'finish' && fin1.active && fin1.open
    && /Confirm completion/.test(fin1.text) && /pending/.test(fin1.text) && !TIME.test(fin1.text),
    'final step: NEXT becomes FINISH RUN and opens the Assembly Run window (pending steps listed); NEXT / a gesture again never confirms; no elapsed time anywhere (green dot only)');
  await page.click('#run-pop [data-act="complete"]');
  await waitFor(page, () => !app.runs.active && app.seq.pos === -2, null, 30000);
  const fin2 = await page.evaluate(async () => { const st = new (await import('./js/runs/RunStore.js')).RunStore();
    return { all: await st.all(), dot: document.getElementById('run-ctl').dataset.state, pop: document.getElementById('run-pop').innerText,
      label: document.getElementById('btn-next').innerText.replace(/\s+/g, ' ').trim().toLowerCase() }; });
  const done = fin2.all.find((x) => x.id === r1.id);
  check(done && done.status === 'completed' && done.completed_at && done.steps.find((x) => x.step_number === done.steps_total).completed_at
    && fin2.all.filter((x) => x.status === 'completed').length === 1 && fin2.dot === 'done' && /saved/i.test(fin2.pop) && /Start next unit/.test(fin2.pop) && fin2.label === 'next step',
    'Confirm completion (a click) → one completed record saved (final step completed with it), then back to the overview; tick indicator, "Start next unit" offered');
  await page.click('#run-pop [data-act="next-unit"]');
  const nu = await page.evaluate(() => ({ pos: app.seq.pos, active: app.runs.active, id: app.runs.run && app.runs.run.id, dot: document.getElementById('run-ctl').dataset.state }));
  check(nu.pos === 0 && nu.active && nu.id && nu.id !== r1.id && nu.dot === 'active', 'Start next unit → step 1: a new run with a new id starts (green dot); the completed record stays in the history');
  // v2.9: Pause (Space / button / ✋) stops the step animation and its camera at the exact frame; the production clock
  // of the run keeps running (animation-only pause)
  const pz = await page.evaluate(async (advSrc) => {
    const adv = eval(advSrc), wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const cam = () => app.viewer.camera.position.toArray().map((x) => +x.toFixed(6)).join(',');
    const until = async (f, ms) => { const s0 = performance.now(); while (!f() && performance.now() - s0 < ms) await wait(50); };   // software rendering: ~1–2 frames/s here
    app.seq.speed = 0.3; app.seq.replay(); await wait(500); await until(() => app.seq.t > 0, 10000);
    const a = app.togglePlayback('key');
    const t0 = app.seq.t, c0 = cam(), m0 = app.runs.stats().active_ms;
    await wait(900); adv(20);
    const t1 = app.seq.t, c1 = cam(), m1 = app.runs.stats().active_ms, play = app.state.get('playback');
    const b = app.togglePlayback('key'); await wait(700); await until(() => app.seq.t > t1, 10000);
    const t2 = app.seq.t; app.seq.speed = 1;
    return { a, b, t0, t1, t2, c0, c1, m0, m1, play, pos: app.seq.pos };
  }, adv);
  check(pz.a === 'pause' && pz.b === 'resume' && pz.t1 === pz.t0 && pz.c1 === pz.c0 && pz.play === 'paused' && pz.t2 > pz.t1 && pz.pos === 0 && pz.m1 - pz.m0 >= 19000,
    `unit tutorial pause: step clock ${pz.t0.toFixed(2)} s and camera frozen while paused, resume continues (${pz.t2.toFixed(2)} s); the run's production time kept counting (+${Math.round((pz.m1 - pz.m0) / 1000)} s)`);
  // abandoned run (the run panel's Abandon run, with its confirmation)
  await page.evaluate((advSrc) => { const adv = eval(advSrc); adv(12); app.next(); }, adv);
  await page.click('#run-chip'); await page.click('#run-pop [data-act="abandon"]'); await page.click('#run-pop [data-act="abandon"]');
  await waitFor(page, () => !app.runs.active, null, 5000);
  // the panel's Complete run (not on the final step): pending steps → confirmation first
  await page.evaluate((advSrc) => { const adv = eval(advSrc); app.seq.goTo(0, { animate: false }); adv(6); app.next(); adv(6); }, adv);
  await page.click('#run-chip');
  await page.click('#run-pop [data-act="complete"]');
  const confirmShown = await page.isVisible('#run-pop .run-confirm');
  await page.click('#run-pop [data-act="cancel"]');
  await page.click('#run-pop [data-act="abandon"]'); await page.click('#run-pop [data-act="abandon"]');
  await waitFor(page, () => !app.runs.active, null, 5000);
  check(confirmShown, 'run panel: Complete run before the final step asks for confirmation (pending steps listed); cancel keeps the run');
  // a second completed run (central navigation, quick) for the history charts
  const r4 = await page.evaluate(async (advSrc) => {
    const adv = eval(advSrc), N = app.model.stepCount;
    window.__T += 3600000; app.seq.goTo(0, { animate: false }); app.runs.setSerial('TEST-0002');
    for (let i = 0; i < N; i++) { adv(5 + (i % 4)); app.runs.input(); if (i < N - 1) app.runs.onPosition(i + 1); }
    const r = await app.runs.completeRun(); return { id: r.id, n: r.steps.filter((x) => x.completed_at).length };
  }, adv);
  const canRestartAfter = await page.evaluate(() => { app.narrator.stop(); return app.seq.canRestart(); });
  check(r4.n === 37 && canRestartAfter, `a second run completed through all ${r4.n} steps; with no run in progress the automatic restart is allowed again`);
  // ------------------------------------------------------------- the dashboard (same device: same IndexedDB)
  const steps = await page.evaluate(() => app.model.steps.map((s) => s.title));
  const dash = await ctx.newPage(); const derr = []; dash.on('pageerror', (e) => derr.push(e.message));
  await dash.route('**/step-targets.json', (route) => route.fulfill({ contentType: 'application/json',     // test step targets (not shipped)
    body: JSON.stringify({ version: 3, workflow: 'unit', cycle_target_sec: 2700, targets: Object.fromEntries(steps.map((t, i) => [t, i === 3 ? 100 : 6])) }) }));
  await dash.goto(`${BASE}/dashboard.html`);
  await waitFor(dash, () => document.getElementById('dash').getAttribute('aria-busy') === 'false', null, 30000);
  const d1 = await dash.evaluate(() => {
    const opts = [...document.getElementById('sel-unit').options].map((o) => o.textContent);
    const rows = [...document.querySelectorAll('#sum-body tr:not(.phase-row)')];
    const kv = (id) => document.querySelector(`#${id} [data-v]`).textContent;
    const ks = (id) => document.querySelector(`#${id} [data-s]`).textContent;
    return { opts, rows: rows.length, statuses: rows.map((r) => r.lastElementChild.textContent), foot: document.getElementById('sum-foot').textContent,
      build: kv('kpi-build'), target: kv('kpi-target'), targetSub: ks('kpi-target'), bott: kv('kpi-bottleneck'), bottSub: ks('kpi-bottleneck'), units: kv('kpi-units'),
      head: document.querySelector('#sum-table thead').textContent, bars: document.querySelectorAll('#chart-bars .ubar').length, groups: document.querySelectorAll('#chart-bars .sgroup').length,
      dots: document.querySelectorAll('#chart-trend .udot').length, cbars: document.querySelectorAll('#chart-trend .cbar').length, tline: document.querySelectorAll('#chart-trend .tline').length,
      titles: [...document.querySelectorAll('.dcharts h2')].map((h) => h.textContent), dfoot: document.getElementById('dfoot').textContent, source: document.getElementById('src-chip').textContent,
      plan: [...document.querySelectorAll('#plan-stats .pstat')].map((d) => d.innerText.replace(/\s+/g, ' ').trim()), pseg: document.querySelectorAll('#plan-line .pseg').length,
      aseg: document.querySelectorAll('#plan-line .aseg').length, ptitle: document.getElementById('plan-title').textContent, pline: document.querySelectorAll('#plan-line .tline').length };
  });
  const builtToday = await dash.evaluate(async () => {                                   // expected count from the stored records
    const A = await import('./js/runs/analytics.js'); const st = new (await import('./js/runs/RunStore.js')).RunStore();
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone; return A.completedOn(await st.all(), A.localDate(new Date().toISOString(), tz), tz);
  });
  check(d1.opts.length === 2 && d1.opts.some((o) => /TEST-0002 · Training · Completed/.test(o)) && d1.opts.some((o) => /No serial · Training · Completed/.test(o)) && !d1.opts.some((o) => /Abandoned/.test(o)),
    `unit selector: the completed runs (serial or "No serial", v4.0: with their mode), never the abandoned one (${d1.opts.length} runs)`);
  check(d1.rows === 37 && /Completed/.test(d1.foot) && /TOTAL/.test(d1.foot) && d1.source === 'Data: this device',
    `summary table: one row per workflow step (${d1.rows}), TOTAL row with the completion time; source "this device"`);
  const bottExpected = await dash.evaluate(async () => {                               // longest completed step of the selected run, from the record
    const A = await import('./js/runs/analytics.js'); const st = new (await import('./js/runs/RunStore.js')).RunStore();
    const id = document.getElementById('sel-unit').value; const run = await st.get(id);
    const done = run.steps.filter((x) => x.completed_at).sort((a, b) => b.active_ms - a.active_ms || a.step_number - b.step_number);
    return done.length ? done[0].step_number : null;
  });
  const planSum = ((x) => `${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}`)(100 + 6 * (d1.rows - 1));   // the test targets: 100 s on step 4, 6 s on the others
  check(/^\d+:\d{2}/.test(d1.build) && d1.target === '45:00' && /Overall assembly target per unit \(45 min\)/.test(d1.targetSub) && new RegExp(`planned step times add up to ${planSum}`).test(d1.targetSub)
    && d1.bott.startsWith(`Step ${bottExpected}: `) && /actual, the longest step/.test(d1.bottSub) && d1.units === `${builtToday} Built` && builtToday >= 1 && /Planned \(m:ss\).*Actual \(m:ss\).*Variance \(m:ss\)/.test(d1.head),
    `KPIs in minutes:seconds (v2.9): last build ${d1.build}, target ${d1.target} (45 min, authoritative over Σ planned step times ${planSum}), bottleneck = the longest step "${d1.bott.slice(0, 40)}" (${d1.bottSub.slice(0, 40)}), units ${d1.units}`);
  check(d1.ptitle === 'Cycle plan vs actual' && d1.plan.length === 5 && /^PLANNED CYCLE 45:00/i.test(d1.plan[0]) && /^ACTUAL ELAPSED \d+:\d{2}/i.test(d1.plan[1]) && /^REMAINING \d+:\d{2}/i.test(d1.plan[2])
    && /^SCHEDULE (COMPLETED WITHIN TARGET|COMPLETED OVER TARGET)/i.test(d1.plan[3]) && /^PROGRESS 37 \/ 37 steps/i.test(d1.plan[4]) && d1.pseg === 37 && d1.aseg === 37 && d1.pline === 1,
    `CYCLE PLAN VS ACTUAL (v2.9): ${d1.plan.join(' · ')}; timeline ${d1.pseg} planned + ${d1.aseg} actual segments, dashed cycle target`);
  check(d1.titles.join('|') === 'Step duration by unit|Units developed vs time per unit' && d1.groups === 37 && d1.bars >= 38 && d1.dots === 2 && d1.cbars >= 1 && d1.tline >= 1,
    `charts: STEP DURATION BY UNIT (${d1.groups} step groups, ${d1.bars} unit bars) and UNITS DEVELOPED VS TIME PER UNIT (${d1.dots} unit dots, ${d1.cbars} day bar(s), dashed 45:00 target)`);
  check(!/Targets:|Step time:|step-targets\.json|idle over/.test(d1.dfoot) && new RegExp(`Version: ${require('../package.json').version.replace(/\./g, '\\.')}`).test(d1.dfoot), `footer without technical details: "${d1.dfoot.trim()}"`);
  // bar click -> selected unit synchronised (selector, table, KPIs); unit legend toggles; step view (phase)
  const other = await dash.evaluate(() => { const sel = document.getElementById('sel-unit').value;
    const b = [...document.querySelectorAll('#chart-bars .ubar')].find((x) => x.dataset.run !== sel); return b ? b.dataset.run : null; });
  await dash.click(`#chart-bars .ubar[data-run="${other}"] >> nth=0`);
  await waitFor(dash, (id) => document.getElementById('sel-unit').value === id && document.getElementById('sum-meta').textContent.includes(id), other, 5000);
  const d2 = await dash.evaluate((id) => ({ sel: document.getElementById('sel-unit').value === id, url: location.search.includes(id),
    marked: document.querySelectorAll(`#chart-bars .ubar.is-sel[data-run="${id}"]`).length > 0 }), other);
  const counts = () => dash.evaluate(() => ({ bars: document.querySelectorAll('#chart-bars .ubar').length, groups: document.querySelectorAll('#chart-bars .sgroup').length,
    units: document.querySelectorAll('#legend-bars .lg-unit[aria-pressed="true"]').length, colour: document.querySelector('#legend-bars .lg-unit[aria-pressed="true"] .lg-key').style.background }));
  const k0 = await counts();
  await dash.click('#legend-bars .lg-unit[aria-pressed="true"] >> nth=1');                 // hide the second unit: the first keeps its colour
  const k1 = await counts();
  await dash.selectOption('#legend-bars select', '1');
  const k2 = await counts();
  const phase1 = await dash.evaluate(() => document.querySelectorAll('#twin-bars tbody tr').length);
  check(d2.sel && d2.url && d2.marked, 'clicking a unit\'s bar selects that unit by id: selector, summary table and KPIs follow; its bars are outlined');
  check(k0.units === 2 && k1.units === 1 && k1.bars < k0.bars && k1.colour === k0.colour && k2.groups === phase1 && k2.groups < 39,
    `legend: a unit can be hidden (${k0.bars} → ${k1.bars} bars, the other keeps its colour); the step view shows one phase (${k2.groups} steps) — every step stays reachable`);
  // v2.9: delete ONE stored unit (the selected one) after a confirmation; an in-progress run stops in the assembly view
  await page.evaluate((advSrc) => { const adv = eval(advSrc); app.seq.goTo(0, { animate: false }); app.runs.setSerial('TEST-0003'); adv(10); app.runs.input(); app.runs.flush(); }, adv);
  const liveId = await page.evaluate(() => app.runs.run.id);
  await dash.reload();
  await waitFor(dash, (id) => document.getElementById('dash').getAttribute('aria-busy') === 'false' && [...document.getElementById('sel-unit').options].some((o) => o.value === id), liveId, 30000);
  await dash.selectOption('#sel-unit', liveId);
  await waitFor(dash, (id) => document.getElementById('sum-meta').textContent.includes(id), liveId, 10000);
  const all = () => dash.evaluate(async () => (await new (await import('./js/runs/RunStore.js')).RunStore().all()).map((r) => r.id).sort().join());
  const before = await all();
  const dlgOpen = () => dash.evaluate(() => document.getElementById('del-dialog').open);
  await dash.click('#btn-delete');
  const dl1 = await dash.evaluate(() => ({ open: document.getElementById('del-dialog').open, unit: document.getElementById('del-unit').textContent, text: document.getElementById('del-text').textContent,
    focus: document.activeElement && document.activeElement.id, modal: document.getElementById('del-dialog').matches(':modal') }));
  await dash.click('#del-cancel');
  const afterCancel = { open: await dlgOpen(), all: await all() };
  await dash.click('#btn-delete'); await dash.keyboard.press('Escape');
  const afterEsc = { open: await dlgOpen(), all: await all() };
  check(dl1.open && dl1.modal && /TEST-0003/.test(dl1.unit) && /In progress/.test(dl1.unit) && /cannot be undone/.test(dl1.text) && /Only this unit/.test(dl1.text) && /timing in the assembly view stops/.test(dl1.text)
    && dl1.focus === 'del-cancel' && !afterCancel.open && afterCancel.all === before && !afterEsc.open && afterEsc.all === before,
    `Delete unit (v2.9): a modal confirmation names the selected unit ("${dl1.unit.slice(0, 40)}…"), says it cannot be undone and that only this unit goes; Cancel has the focus; Cancel / Escape delete nothing`);
  await dash.click('#btn-delete');
  await dash.evaluate(() => { const b = document.getElementById('del-confirm'); b.click(); b.click(); });          // double click: one deletion
  await waitFor(dash, (id) => !document.getElementById('del-dialog').open && ![...document.getElementById('sel-unit').options].some((o) => o.value === id), liveId, 30000);
  const appStopped = await waitFor(page, () => !app.runs.active, null, 10000);
  await page.evaluate((advSrc) => { const adv = eval(advSrc); adv(12); app.runs.input(); app.runs.flush(); }, adv);   // the assembly view keeps running: nothing comes back
  await new Promise((r) => setTimeout(r, 500));
  const del1 = await dash.evaluate(async (id) => ({ gone: !(await new (await import('./js/runs/RunStore.js')).RunStore().get(id)), opts: document.getElementById('sel-unit').options.length,
    flash: document.getElementById('dstatus').textContent, units: document.querySelector('#kpi-units [data-v]').textContent }), liveId);
  const remaining1 = await all();
  check(del1.gone && remaining1 === before.split(',').filter((x) => x !== liveId).join() && del1.opts === 2 && /TEST-0003 deleted/.test(del1.flash) && appStopped && del1.units === `${builtToday} Built`,
    `confirmed: only the selected in-progress unit is deleted (${before.split(',').length} → ${remaining1.split(',').length} records, the others untouched), selector refreshed, "${del1.flash}"; the assembly view stopped timing it and nothing of it was saved again`);
  // a completed unit: the counts and the charts follow
  const t2 = await dash.evaluate(() => [...document.getElementById('sel-unit').options].find((o) => /TEST-0002/.test(o.textContent)).value);
  await dash.selectOption('#sel-unit', t2);
  await waitFor(dash, (id) => document.getElementById('sum-meta').textContent.includes(id), t2, 10000);
  // failure: the store refuses → message, nothing removed, the dialog stays open for a retry
  await dash.evaluate(() => { window.__del = IDBObjectStore.prototype.delete; IDBObjectStore.prototype.delete = function () { throw new DOMException('test failure', 'UnknownError'); }; });
  await dash.click('#btn-delete'); await dash.click('#del-confirm');
  await waitFor(dash, () => !document.getElementById('del-err').hidden, null, 10000);
  const fail = await dash.evaluate(() => ({ err: document.getElementById('del-err').textContent, open: document.getElementById('del-dialog').open, en: !document.getElementById('del-confirm').disabled }));
  const afterFail = await all();
  await dash.evaluate(() => { IDBObjectStore.prototype.delete = window.__del; });
  await dash.click('#del-confirm');
  await waitFor(dash, (id) => !document.getElementById('del-dialog').open && ![...document.getElementById('sel-unit').options].some((o) => o.value === id), t2, 30000);
  const del2 = await dash.evaluate(() => ({ opts: [...document.getElementById('sel-unit').options].map((o) => o.textContent), units: document.querySelector('#kpi-units [data-v]').textContent,
    dots: document.querySelectorAll('#chart-trend .udot').length, bars: new Set([...document.querySelectorAll('#chart-bars .ubar')].map((b) => b.dataset.run)).size }));
  check(/could not be deleted.*Nothing was removed/.test(fail.err) && fail.open && fail.en && afterFail === remaining1,
    `a failed deletion removes nothing and says so in the dialog ("${fail.err.slice(0, 70)}…"); Delete unit can be tried again`);
  check(del2.opts.length === 1 && !/TEST-0002/.test(del2.opts.join()) && del2.units === `${builtToday - 1} Built` && del2.dots === 1 && del2.bars === 1,
    `deleting a completed unit (TEST-0002): units ${builtToday} → ${del2.units}, history chart ${del2.dots} unit dot, step chart ${del2.bars} unit; one unit left in the selector`);
  check(errors.length === 0 && derr.length === 0, `no page errors in the app or the dashboard ${JSON.stringify(errors.concat(derr)).slice(0, 200)}`);
  await ctx.close();

  // ------------------------------------------------------------- empty and error states (fresh device)
  const c2 = await browser.newContext({ viewport: { width: 1024, height: 768 } });
  const e1 = await c2.newPage(); await e1.goto(`${BASE}/dashboard.html`);
  await waitFor(e1, () => document.getElementById('dash').getAttribute('aria-busy') === 'false', null, 30000);
  const em = await e1.evaluate(() => ({ banner: document.getElementById('banner').textContent, build: document.querySelector('#kpi-build [data-v]').textContent,
    target: document.querySelector('#kpi-target [data-v]').textContent, units: document.querySelector('#kpi-units [data-v]').textContent,
    table: document.getElementById('sum-table').hidden, bars: document.querySelectorAll('#chart-bars .ubar').length, chart: document.getElementById('chart-bars').textContent,
    bott: document.querySelector('#kpi-bottleneck [data-v]').textContent, tsub: document.querySelector('#kpi-target [data-s]').textContent,
    plan: [...document.querySelectorAll('#plan-stats .pstat')].map((d) => d.innerText.replace(/\s+/g, ' ').trim()), pseg: document.querySelectorAll('#plan-line .pseg').length, aseg: document.querySelectorAll('#plan-line .aseg').length }));
  check(/No assembly runs recorded on this device/.test(em.banner) && em.build === '—' && em.target === '45:00' && /planned step times add up to 43:45/.test(em.tsub) && em.units === '0 Built' && em.bott === '—' && em.table && em.bars === 0 && /No completed units/.test(em.chart)
    && /^PLANNED CYCLE 45:00/i.test(em.plan[0]) && /37 steps · planned times add up to 43:45/i.test(em.plan[0]) && /^ACTUAL ELAPSED —/i.test(em.plan[1]) && em.pseg === 37 && em.aseg === 0,
    'empty state: no runs recorded → clear message, no figures invented (build "—"); the shipped 45:00 cycle target with its plan (v4.0: 37 planned step times adding up to 43:45) shown alone, no actual segments, no bars');
  const e2 = await c2.newPage(); await e2.addInitScript(() => { window.__MF550_API_BASE__ = 'http://127.0.0.1:9'; });
  await e2.goto(`${BASE}/dashboard.html`);
  await waitFor(e2, () => document.getElementById('dash').getAttribute('aria-busy') === 'false', null, 30000);
  const er = await e2.evaluate(() => ({ banner: document.getElementById('banner').textContent, retry: !!document.querySelector('#banner button'),
    build: document.querySelector('#kpi-build [data-v]').textContent, units: document.querySelector('#kpi-units [data-v]').textContent }));
  check(/Data unavailable/.test(er.banner) && er.retry && er.build === '—' && er.units === '—', 'error state: API unreachable → message with Retry, no substitute data');
  await c2.close();

  // ------------------------------------------------------------- API mode (mock backend implementing the contract)
  const api = await startMockApi();
  const c3 = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await c3.addInitScript(pinProfile('high')); await c3.addInitScript(pinTutorial('unit')); await c3.addInitScript(speechMock()); await c3.addInitScript(RUN_CLOCK);
  await c3.addInitScript((u) => { window.__MF550_API_BASE__ = u; }, api.url);
  const p3 = await c3.newPage();
  await p3.goto(`${BASE}/`);
  await waitFor(p3, () => window.app && app.runs && document.getElementById('loader').style.display === 'none', null, 120000);
  await p3.evaluate(async (advSrc) => { const adv = eval(advSrc); app.seq.goTo(0, { animate: false }); app.runs.setSerial('API-0001');
    for (let i = 0; i < 3; i++) { adv(6); app.runs.input(); app.runs.onPosition(i + 1); } await app.runs.completeRun(); }, adv);
  await waitFor(p3, () => true, null, 100); await new Promise((r) => setTimeout(r, 800));
  const sent = [...api.runs.values()];
  const d3 = await c3.newPage(); await d3.goto(`${BASE}/dashboard.html`);
  await waitFor(d3, () => document.getElementById('dash').getAttribute('aria-busy') === 'false', null, 30000);
  const ap = await d3.evaluate(() => ({ source: document.getElementById('src-chip').textContent, opts: [...document.getElementById('sel-unit').options].map((o) => o.textContent),
    rows: document.querySelectorAll('#sum-body tr:not(.phase-row)').length, done: document.getElementById('sum-foot').textContent }));
  check(sent.length === 1 && sent[0].status === 'completed' && sent[0].unit_serial_number === 'API-0001' && api.log.some((l) => /^PUT \/api\/assemblies\//.test(l)),
    `API mode: the recorder sends the run to PUT /api/assemblies/:id (kept locally as well) — ${api.log.filter((l) => l.startsWith('PUT')).length} PUT request(s)`);
  check(ap.source === 'Data: assembly API' && ap.opts.length === 1 && /API-0001/.test(ap.opts[0]) && ap.rows === 37 && /3 of 37 steps completed/.test(ap.done)
    && api.log.some((l) => l === 'GET /api/assemblies/analytics') && api.log.some((l) => /^GET \/api\/assemblies\/.+\/summary$/.test(l)),
    'API mode: the dashboard reads GET /api/assemblies/analytics and GET /api/assemblies/:id/summary (contract shapes from analytics.js)');
  // v2.9: Delete unit in API mode → DELETE /api/assemblies/:id (a refused request removes nothing)
  api.failDelete = true;
  await d3.click('#btn-delete'); await d3.click('#del-confirm');
  await waitFor(d3, () => !document.getElementById('del-err').hidden, null, 10000);
  const apiFail = { err: await d3.textContent('#del-err'), kept: api.runs.size };
  await d3.click('#del-confirm');
  await waitFor(d3, () => !document.getElementById('del-dialog').open, null, 15000);
  await waitFor(d3, () => !!document.getElementById('banner').textContent.match(/No assembly runs/), null, 15000);
  check(/503/.test(apiFail.err) && apiFail.kept === 1 && api.runs.size === 0 && api.log.filter((l) => /^DELETE \/api\/assemblies\//.test(l)).length === 2,
    `API mode delete: a refused DELETE (503) keeps the unit and says so; the retry sends DELETE /api/assemblies/:id and the dashboard shows no runs`);
  await c3.close(); api.close();
}

async function testV30(browser) {
  console.log('\n[17] v3.0 hardware identification, purchasing data, clip-nut preparation, unit turned over, work area');
  const { page, errors } = await openApp(browser, speechMock(), { width: 1440, height: 860 }, { tutorial: 'unit' });
  await waitFor(page, () => document.getElementById('loader').style.display === 'none' && !!window.app.hwTray, null, 60000);
  // 1 central data: one record per item, purchasing exactly as in the authoritative CSV, quantities from the CAD and the sequence
  const csv = fs.readFileSync(path.join(__dirname, '..', 'pipeline/unit/data/hardware-purchasing.csv'), 'utf8');
  const H = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public/assets/unit/hardware.json'), 'utf8'));
  const rows = csv.trim().split('\n').slice(1).map((l) => { const out = []; let cur = '', q = false;
    for (let i = 0; i < l.length; i++) { const c = l[i]; if (q) { if (c === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; } else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c; }
    out.push(cur); return out; });
  const byKey = new Map(rows.map((r) => [r[0], r]));
  const IH = 'AEROEX Manufacturing';   // v4.1
  const mism = H.items.filter((it) => { const r = byKey.get(it.purchasingKey);
    if (!r) return !(it.id === 'connector-female' && it.purchasing === null);      // v4.0: the female ILME connector — no purchasing record supplied
    if (it.purchasing && it.purchasing.inHouse) return r[3] !== 'Not in ERP' || it.purchasing.supplier !== IH || it.purchasing.vendorPartNumber !== null;   // v4.0: the 8 in-house components
    if (it.purchasing && it.purchasing.providedWith) { const w = H.items.find((i) => i.id === it.purchasing.providedWith);   // v4.0: provided with the motorized impeller
      return !w || ['supplier', 'supplierNumber', 'vendorPartNumber', 'erpStock'].some((k) => it.purchasing[k] !== w.purchasing[k]); }
    if (r[3] === 'Not in ERP') return it.purchasing !== null;
    return !it.purchasing || it.purchasing.supplier !== r[3] || String(it.purchasing.supplierNumber) !== r[2] || it.purchasing.vendorPartNumber !== r[4] || it.purchasing.erpStock !== r[5]; });
  const clip = H.items.find((i) => i.id === 'clip-nut');
  const nIH = H.items.filter((i) => i.purchasing && i.purchasing.inHouse).length, nProv = H.items.filter((i) => i.purchasing && !i.purchasing.inHouse).length;
  check(H.items.length === 52 && new Set(H.items.map((i) => i.id)).size === 52 && mism.length === 0 && nProv === 39 && nIH === 12 && H.items.filter((i) => !i.purchasing).length === 1
    && H.steps.length === 37 && H.steps.every((s) => s.items.every((x) => H.items.some((i) => i.id === x.id))),
    `hardware data: 52 items, one record each; supplier, supplier # and vendor P/N equal the purchasing list for all ${nProv} provided (the motor sticker from the motorized impeller), ${nIH} "AEROEX Manufacturing" (in-house), 1 null (shown "Not provided")${mism.length ? ' — mismatch: ' + mism.map((i) => i.id).join(', ') : ''}`);
  check(clip.quantityPerUnit === 14 && JSON.stringify(H.prep.groups.map((g) => [g.step, g.qty])) === '[[2,14]]' && clip.purchasing.vendorPartNumber === '55518704'
    && !H.steps[14].items.some((x) => /ferrule/.test(x.id)) && H.steps[22].items.find((x) => x.id === 'gasket-tape').isNew === false,
    'clip nuts 14 per unit, all in step 2 as one item (v4.0: counted out together); no ferrules (v3.0); the gasket tape is not kitted (already on the cover)');
  // 2 hardware tray: context-aware, persistent through loops / pause / camera moves, hidden without hardware
  const tray = await page.evaluate(async () => {
    const a = window.app, el = document.getElementById('hw-tray'), snap = () => [el.hidden, el.dataset.step, document.getElementById('hw-cards').innerHTML];
    const out = {};
    a.seq.goTo(1); await new Promise((r) => setTimeout(r, 300));
    for (let k = 0; k < 50; k++) { const im = document.querySelector('#hw-cards .hw-card img'); if (im && im.complete && im.naturalWidth) break; await new Promise((r) => setTimeout(r, 100)); }   // the picture may still be loading
    const cards = [...document.querySelectorAll('#hw-cards .hw-card')];
    out.s2 = !el.hidden && cards.length === 1 && /×14/.test(cards[0].textContent) && /WHITECAP/.test(cards[0].textContent) && /55518704/.test(cards[0].textContent)   // v4.0: one item
      && cards[0].querySelector('img').complete && cards[0].querySelector('img').naturalWidth > 0;
    const s0 = JSON.stringify(snap());
    a.seq.update(a.seq.duration + 3); a.seq.update(a.seq.duration + 3);          // the animation loops
    a.togglePlayback('test'); a.seq.update(1); a.togglePlayback('test');          // pause / resume
    a.viewer.camera.position.multiplyScalar(1.3); a.cameraCtl.pauseByUser(); a.viewer.controls.update();
    out.persist = JSON.stringify(snap()) === s0;
    a.seq.goTo(11); await new Promise((r) => setTimeout(r, 200)); out.none = el.hidden;          // step 12: no hardware
    a.seq.goTo(25); await new Promise((r) => setTimeout(r, 200));          // v4.0: step 26 (data tag and back-panel labels)
    const c28 = [...document.querySelectorAll('#hw-cards .hw-card')];
    out.s28 = !el.hidden && el.classList.contains('is-compact') && c28.length === 5 && c28.filter((c) => /Not provided/.test(c.textContent)).length === 0   // v4.1: the WARNING sticker is in-house
      && c28.some((c) => /Provided with the motorized impeller/i.test(c.textContent));
    const card = document.getElementById('step-components');
    out.card28 = /Hardware & purchasing/i.test(card.textContent) && /DPM #22/.test(card.textContent) && /Black-Metal-Tags-Large/.test(card.textContent) && /AEROEX Manufacturing/.test(card.textContent);   // v4.1
    a.seq.goTo(19); await new Promise((r) => setTimeout(r, 200));          // v4.0: step 20
    out.card21 = /8 ×/.test(document.getElementById('step-components').textContent) && /55516042/.test(document.getElementById('step-components').textContent);
    // a card selects the item's parts in 3D
    document.querySelector('#hw-cards .hw-card').click(); await new Promise((r) => setTimeout(r, 200));
    out.select = !!a.selection && a.selection.partSet.size === 8 && /Vendor P\/N/.test(document.getElementById('details-grid').textContent);   // step 20: the 8 plate screws
    // v3.1: the panel floats on the left, directly below the step card, clear of the view tools and inside the view (settles in a few frames)
    for (let k = 0; k < 40; k++) { await new Promise((res) => setTimeout(res, 150)); const t = el.getBoundingClientRect(), c = document.getElementById('step-card').getBoundingClientRect(); if (t.top >= c.bottom - 1 && t.bottom <= document.getElementById('viewport').getBoundingClientRect().bottom + 1) break; }
    const r = el.getBoundingClientRect(), tools = document.querySelector('.viewport-tools').getBoundingClientRect(), sc = document.getElementById('step-card').getBoundingClientRect(), vp = document.getElementById('viewport').getBoundingClientRect();
    out.layout = Math.abs(r.left - sc.left) <= 1 && r.top >= sc.bottom - 1 && r.top - sc.bottom <= 12 && r.right <= tools.left + 1 && r.bottom <= vp.bottom + 1;
    return out;
  });
  check(tray.s2 && tray.none && tray.s28 && tray.select && tray.layout, (tray.s2 && tray.none && tray.s28 && tray.select && tray.layout ? '' : JSON.stringify(tray) + ' ') +
    'hardware panel: step 2 shows the clip nut once (×14; picture, WHITECAP, 55518704); step 12 none (hidden); step 26 five items, compact, none "Not provided" (v4.1), the motor sticker provided with the motorized impeller; a card selects its 8 parts (step 20 screws); on the left directly below the step card, inside the view');
  check(tray.persist, 'hardware tray stays exactly as it is through animation loops, pause / resume and user camera moves (it depends on the step only)');
  check(tray.card28 && tray.card21, 'step card: "Hardware & purchasing" section — quantity, item, supplier with its number, vendor P/N (DPM #22 Black-Metal-Tags-Large; 8 × 55516042 in step 20), "Not provided" where missing');
  // 3 before you start: the clip-nut preparation is not a numbered step and installs nothing
  const prep = await page.evaluate(async () => {
    const a = window.app; a.seq.goTo(-2); await new Promise((r) => setTimeout(r, 300));
    const box = document.getElementById('step-prep');
    const out = { box: !box.hidden && /14 clip nuts/.test(box.textContent) && /together for step 2\./.test(box.textContent) && !/separated by location/.test(box.textContent) };   // v4.0: one item
    out.list = !!document.querySelector('#steps-list li[data-prep]') && document.querySelectorAll('#steps-list li[data-step]').length === 37
      && document.querySelector('#steps-list li[data-step="0"] .sn').textContent === '01';
    const before = JSON.stringify(a.model.steps[1].tracks.parts.map((t) => t.keys.at(-1)));
    document.getElementById('prep-clipnuts').click();
    await new Promise((r) => { const t0 = performance.now(); const f = () => (a.workArea && a.workArea.stageInfo) || performance.now() - t0 > 60000 ? r() : setTimeout(f, 100); f(); });
    await new Promise((r) => setTimeout(r, 400));
    const st = a.workArea.stageInfo;
    out.prep = st.type === 'prep' && !st.playing && a.viewer.suspended === true && /step 2/i.test(document.getElementById('wa-info').textContent)
      && /keep them together in one place/.test(document.getElementById('wa-info').textContent) && document.querySelectorAll('#wa-info .wa-prep li').length === 1;   // v4.0: one position
    let nuts = 0; a.workArea.objects.get('clip-nut-prep').g.traverse((x) => { if (x.isMesh && x.parent && x.parent.type === 'Group' && x.parent.parent && x.parent.parent.name === 'clip-nut-prep') nuts++; });
    out.nuts = a.workArea.data.prep.slots.length === 14 && new Set(a.workArea.data.prep.slots.map((x) => x.location)).size === 1;
    out.nothingInstalled = a.seq.pos === -2 && JSON.stringify(a.model.steps[1].tracks.parts.map((t) => t.keys.at(-1))) === before;
    return out;
  });
  check(prep.box && prep.list, 'before you start: the overview card offers the work-area tour and the clip-nut preparation (v4.0: the 14 counted out together for step 2); an unnumbered row heads the step list, steps 01–37');
  check(prep.prep && prep.nuts && prep.nothingInstalled, 'clip-nut preparation opens in the work area: 14 clip nuts together in one compartment of the tray (v4.0, all for step 2); nothing is installed (still at the overview, step 2 unchanged)');
  // 4 work area: stations, tour controls, tools with their steps, step highlight, exit
  const wa = await page.evaluate(async () => {
    const a = window.app, W = a.workArea, $ = (id) => document.getElementById(id), out = {};
    out.stations = W.data.stations.length === 6 && W.stages[0].type === 'overview' && W.stages.at(-1).type === 'review' && W.stages.filter((s) => s.type === 'station').length === 6;
    const drill = W.data.tools.find((t) => t.id === 'drill'), crimper = W.data.tools.find((t) => t.id === 'crimper');
    out.tools = drill.steps.join() === '13,17,18,20,24,28,31' && drill.station === 'power' && crimper.steps.length === 0 && W.data.tools.every((t) => W.objects.has(t.object));
    const meshes = []; W.objects.get('drills').g.traverse((x) => x.isMesh && meshes.push(x)); out.reuse = meshes.length > 0;     // the tutorial's drill model
    W.narrator.setMuted(true);                         // v3.1: the tour waits for a section's narration — muted here to test the timing alone
    $('wa-overview').click(); $('wa-play').click(); out.playing = W.playing;
    // software rendering runs the work area at ~1 frame/s here: wait for the camera glide by its state, not by the clock
    const until = async (f, ms) => { const t0 = performance.now(); while (!f() && performance.now() - t0 < ms) await new Promise((r) => setTimeout(r, 100)); };
    await until(() => !W.tween, 30000);
    W.stageT = 99; await until(() => W.stage > 0, 15000); out.advanced = W.stage > 0;
    $('wa-play').click(); out.paused = !W.playing; const k = W.stage;
    $('wa-next').click(); out.next = W.stageInfo.type === 'station' || W.stageInfo.type === 'prep' || W.stageInfo.type === 'review';
    $('wa-prev').click(); out.prev = W.stage < W.stages.length && W.stage <= Math.max(k, 1);
    $('wa-replay').click(); out.replay = W.stage === 0 && W.playing; $('wa-play').click();
    // highlight the tools and hardware of step 13 (drill + hex flange bolts in the bins)
    const sel = $('wa-step'); sel.value = '13'; sel.dispatchEvent(new Event('change'));
    out.filter = W.highlighted.has('drills') && W.highlighted.has('bins') && /Hex flange bolt/.test($('wa-info').textContent) && /TRY HARD/.test($('wa-info').textContent);
    sel.value = ''; sel.dispatchEvent(new Event('change'));
    // an object picked in 3D shows its information; a step chip opens that step
    W.goToStage(W.stages.findIndex((s) => s.type === 'item' && s.object.id === 'torque-wrench'));
    out.item = /Torque wrench/.test($('wa-info').textContent) && !!$('wa-info').querySelector('[data-step="7"]');
    W.narrator.setMuted(false);
    $('wa-info').querySelector('[data-step="7"]').click(); await new Promise((r) => setTimeout(r, 300));
    out.goto = $('work-area').hidden && a.seq.pos === 6 && a.viewer.suspended === false;
    return out;
  });
  check(wa.stations && wa.tools && wa.reuse, 'work area: overview, 6 stations from the photographs, review; tools at their stations with the steps that use them (v4.0 drill 13, 17, 18, 20, 24, 28, 31; crimper none since v3.0), tutorial tool models reused');
  check(wa.playing && wa.advanced && wa.paused && wa.next && wa.prev && wa.replay, 'work-area tour: play, automatic advance, pause, next / previous station, replay');
  check(wa.filter && wa.item && wa.goto, 'work area ↔ steps: "Highlight a step" marks its tools and hardware (step 13: drills, bins, hex flange bolts with TRY HARD); a tool shows its steps; a step chip opens that step and closes the work area');
  // 5 step 20 / 21: the whole unit turned over, the plate assembly waits on the table, lowered in afterwards; upright again after 21
  const flip = await page.evaluate(async () => {
    const THREE = await import('three');
    const a = window.app, m = a.model, rig = a.rig, out = {};
    const k20 = m.steps.findIndex((s) => s.title === 'Turn the unit over and install the bellmouth plate assembly'), k21 = k20 + 1;
    const car = m.steps[k20].tracks.fx.find((f) => f.type === 'carrier'), car21 = m.steps[k21].tracks.fx.find((f) => f.type === 'carrier');
    const q = (k) => new THREE.Quaternion(k[4], k[5], k[6], k[7]);
    const ang = (k) => 2 * Math.acos(Math.min(1, Math.abs(q(k).w))) * 180 / Math.PI;
    out.keys = !!car && ang(car.keys[0]) < 1e-3 && Math.abs(ang(car.keys.at(-1)) - 180) < 1e-3 && Math.abs(Math.hypot(car.keys.at(-1)[1], car.keys.at(-1)[2], car.keys.at(-1)[3])) < 1e-9
      && Math.abs(Math.abs(q(car.keys.at(-1)).x) - 1) < 1e-6
      && !!car21 && Math.abs(ang(car21.keys[0]) - 180) < 1e-3 && ang(car21.keys.at(-1)) < 1e-3;
    const pl = m.steps[k20].tracks.parts.find((t) => t.node === m.partIds.find((i) => m.node(i).name === 'Bellmouth Mounting Plate'));
    const tEnd = car.keys.at(-1)[0];
    out.order = pl.stageUntil >= tEnd - 1e-6 && pl.keys.filter((k) => k[0] > pl.stageUntil).every((k) => k[0] >= tEnd);
    a.seq.goTo(k20); a.seq.speed = 0;
    const plate = a.loaded.objects.get(pl.node), wp = () => { a.viewer.scene.updateMatrixWorld(true); return new THREE.Vector3().setFromMatrixPosition(plate.matrixWorld); };
    const body = a.loaded.objects.get(m.partIds.find((i) => m.node(i).name === 'Unit Body'));
    const wq = (o) => { a.viewer.scene.updateMatrixWorld(true); return o.getWorldQuaternion(new THREE.Quaternion()); };
    rig.apply(k20, 0.2); const p0 = wp(), b0 = wq(body);
    rig.apply(k20, car.keys[Math.floor(car.keys.length / 2)][0]); const p1 = wp(), b1 = wq(body);
    rig.apply(k20, tEnd); const p2 = wp(), b2 = wq(body);
    out.waits = p0.distanceTo(p1) < 1e-5 && p0.distanceTo(p2) < 1e-5;          // the plate assembly stays on the worktable
    out.turns = b0.angleTo(b1) > 0.5 && Math.abs(b0.angleTo(b2) - Math.PI) < 1e-3;
    const tbl = rig.fx.get(k20).find((o) => o.userData.fx.type === 'prop'); out.table = !!tbl && tbl.parent === rig.stageRoot && tbl.visible;
    rig.apply(k20, m.steps[k20].duration); out.endFlipped = Math.abs(rig.carrier.elements[5] + 1) < 1e-6;
    out.checks = m.steps[k20].checks.some((c) => /unit turned over/.test(c.what) && c.clear) && m.steps[k21].checks.some((c) => /unit turned upright/.test(c.what) && c.clear);
    // step 21: screws from the top (camera looks down while they go in), rotation arrows, unit upright at the end
    const c21 = m.steps[k21].camera, sk = c21.shotKinds;
    out.top = c21.shots.filter((sh, i) => sk[i] === 'detail' || sk[i] === 'wide').slice(0, 9).every((sh) => sh[5] / Math.hypot(sh[4], sh[5], sh[6]) > 0.3)
      && m.steps[k21].tracks.fx.filter((f) => f.type === 'spinArrow').length === 8 && /from the top/.test(m.steps[k21].text);
    a.seq.goTo(k21); rig.apply(k21, 0); out.start21 = Math.abs(rig.carrier.elements[5] + 1) < 1e-6;
    rig.apply(k21, m.steps[k21].duration); out.end21 = rig.carrier.equals(new THREE.Matrix4());
    a.seq.goTo(k21 + 1); out.next = rig.carrier.equals(new THREE.Matrix4());
    a.seq.speed = 1;
    return out;
  });
  check(flip.keys && flip.order && flip.waits && flip.turns && flip.table && flip.checks,
    'step 19 (v4.0 numbering): the whole unit turns 180° about its front-back axis first (lifted clear of the floor, checked) while the plate assembly waits on the static worktable; it is installed only after the turn');
  check(flip.endFlipped && flip.start21 && flip.top && flip.end21 && flip.next,
    'step 20: the unit stays upside down, the eight sheet metal screws go in from the top (views from above, rotation arrows), then the unit is turned upright again — step 21 starts upright');
  check(!errors.length, `no page errors in the v3.0 checks${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  await page.close();
}

async function testV31(browser) {
  console.log('\n[18] v3.1 clip nuts in one step, hardware panel on the left, terminal locks and PE view (step 15 since v4.0), plate supports, plate drill, work area');
  const ROOT = path.join(__dirname, '..');
  const A = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/unit/assembly.json'), 'utf8'));
  const H = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/unit/hardware.json'), 'utf8'));
  const TG = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/unit/step-targets.json'), 'utf8'));
  const NM = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/narration/manifest.json'), 'utf8'));
  const WA = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/workarea/workarea.json'), 'utf8'));
  const byId = new Map(A.nodes.map((n) => [n.id, n]));
  const T = (title) => A.steps.findIndex((x) => x.title === title);
  // 1 clip nuts: one step (2) installs all 14 at three locations; no other step installs one; plan and hardware follow
  const k2 = T('Install the clip nuts'), s2 = A.steps[k2];
  const clipNodes = A.nodes.filter((n) => n.kind === 'part' && /^Clip Nut( \(\d+\))?$/.test(n.name));
  const fitted = clipNodes.filter((n) => n.step === k2), pre = clipNodes.filter((n) => n.step === 0);
  const clipChecks = s2.checks.filter((c) => /^clip /.test(c.what));
  check(k2 === 1 && fitted.length === 14 && pre.length === 4 && clipNodes.every((n) => n.step === k2 || n.step === 0) && clipChecks.length === 14 && clipChecks.every((c) => c.clear)
    && !A.steps.some((x) => /^Install the (base|access door) clip nuts$/.test(x.title)) && A.steps.length === 37,
    `clip nuts: step 2 installs all 14 (8 base flange + 4 bracket supports + 2 upper door flange, 14 slide checks clear); the 4 delivered with the main body stay in step 1; no other step installs one; 37 steps (v4.0)`);
  const h2 = H.steps[k2].items.filter((x) => x.id === 'clip-nut'), h11 = H.steps[T('Install the motor assembly in the unit')].items;
  check(JSON.stringify(h2.map((x) => x.qty)) === '[14]' && h2.every((x) => x.isNew) && h11.length === 1 && h11[0].id === 'clip-nut' && !h11[0].isNew
    && !A.steps[T('Install the motor assembly in the unit')].tracks.parts.some((tr) => /^Clip Nut/.test(byId.get(tr.node).name) && tr.keys.length > 1)
    && Object.keys(TG.targets).length === 37 && Object.values(TG.targets).reduce((a, b) => a + b, 0) <= TG.cycle_target_sec && TG.targets['Install the clip nuts'] === 75,
    'hardware and plan: step 2 lists the clip nut as one item (v4.0: ×14, new); step 11 shows its 4 as already installed (in use, no motion); 37 planned times within the 45:00 target (step 2 = 1:15)');
  const cue = NM.entries['unit-step-02'] && NM.entries['unit-step-02'].cueStarts;
  check(!!s2.camera.xrayFrom && s2.camera.xrayUntil > s2.camera.xrayFrom && s2.speechCues.length === 2 && !!cue && cue.every((c, i) => Math.abs(c[1] + 0.15 - s2.speechCues[i][1]) < 0.25)
    && NM.entries['unit-step-02'].duration <= s2.duration + 0.5,
    `step 2 voice and picture in step: the bracket-support and door sentences start when their clip nuts are shown (cues ${s2.speechCues.map((c) => c[1]).join(' / ')} s; x-ray only for the supports), the step lasts as long as its narration`);
  // 2 v4.0: the terminals are wired and locked one by one in step 15 (the separate lock step is gone); the PE screw in the Connector_cameraPerspective view (distance-limited)
  const k16 = T('Prepare the motor leads, insert and lock each terminal'), c16 = A.steps[k16].camera;
  const ref = [0.727, 0.515, 0.454], rn = Math.hypot(...ref), dotR = (sh) => sh.slice(4, 7).reduce((a, v, i) => a + v * ref[i] / rn, 0);
  const tool16 = c16.shotKinds.indexOf('tool'), top16 = c16.shots.filter((sh) => Math.abs(sh[5] - 0.88) < 0.01);
  check(T('Lock the connector insert terminals') < 0 && tool16 > 0 && dotR(c16.shots[tool16]) > 0.9995 && c16.shotMax && c16.shotMax[tool16] > 0.15 && c16.shotMax[tool16] < 0.3
    && top16.length >= 3 && top16[0][0] < c16.shots[tool16][0] && c16.shotBlocked.every((b) => b === 0),
    `step 15 (v4.0): terminals 1-3 in the top view; the PE screw in the reference view (azimuth 32°, elevation 31°, camera limited to ${(c16.shotMax[tool16] || 0).toFixed(3)} m so it stays outside the back panel); no view blocked`);
  const ins = A.nodes.find((n) => n.name === 'CSHM 06 Connector Insert'), btns = A.nodes.filter((n) => /^Actuator Button \d$/.test(n.name));
  const trOf = (k, id) => A.steps[k].tracks.parts.find((tr) => tr.node === id);
  const insT = trOf(k16, ins.id).keys.at(-1).slice(1, 4);
  const seated = btns.every((b) => { const tr = trOf(k16, b.id); const L = tr.keys.at(-1).slice(1, 4);
    return L.every((v, i) => Math.abs(v - insT[i]) < 1e-6) && tr.keys.some((q) => Math.abs(q[2] - L[1] - 0.0025) < 1e-6 && Math.abs(q[1] - L[0]) < 1e-6); });   // lifted by the stroke, then seated
  const pa = A.steps[k16].tracks.fx.filter((f) => f.type === 'pressArrow');
  check(btns.length === 6 && seated && pa.length === 6 && pa.every((f) => f.press[1] > f.press[0] && f.t[0] < f.press[0] && f.t[1] > f.press[1] && Math.abs(f.stroke - 0.0025) < 1e-9),
    'step 15 locks (v4.0): each actuator button travels its whole stroke to the seated CAD pose relative to the insert (the supplied model has no lower position: the legs bear on the wire face) with an orange push arrow over it during the press');
  // 3 step 19: the wooden supports stand under the measured plate underside; table and supports are solid obstacles (all clear)
  const k19 = T('Assemble the inlet bellmouth on its mounting plate'), sup = A.steps[k19].tracks.fx.find((f) => f.type === 'prop' && f.label === 'wooden supports');
  const k20 = T('Turn the unit over and install the bellmouth plate assembly');
  check(!!sup && sup.boxes.every((b) => Math.abs(b.max[1] - 0.00836) < 2e-5) && A.steps[k19].checks.every((c) => c.clear) && A.steps[k20].checks.every((c) => c.clear)
    && A.steps[k19].checks.some((c) => /plate laid upside down/.test(c.what)) && A.steps[k20].checks.some((c) => /plate assembly into the turned-over unit/.test(c.what)),
    'steps 19-20: the supports stop 0.5 mm under the plate (measured underside); plate, bellmouth, screws and drill checked against the worktable and the supports (also in the turned-over frame of step 20) — all clear');
  // 4 step 20 (v4.0): the drill drives the screws it can reach with the step-13 tool (no turning sub-parts); v4.2: the other four with
  // the right-angle attachment (section [22]) — no screw by hand
  const k21 = T('Fasten the bellmouth plate and turn the unit upright'), s21 = A.steps[k21];
  const dr = s21.tracks.tools.find((tr) => tr.tool === 'drill' && !tr.rightAngle);
  const spun = dr && !['chuck', 'socket', 'bit'].some((c) => dr.sub && dr.sub[c]);
  const drilled = s21.checks.filter((c) => /^drill on /.test(c.what));
  check(!!dr && spun && dr.extension > 0.1 && drilled.length === 4 && drilled.every((c) => c.clear) && s21.checks.some((c) => /^drill path/.test(c.what) && c.clear)
    && s21.camera.shotKinds.filter((k) => k === 'tool').length === 8 && s21.camera.shots.filter((sh, i) => s21.camera.shotKinds[i] === 'tool').slice(0, 4).every((sh) => sh[7] >= 0.12 - 1e-6)   // v4.0: framed as in step 13
    && s21.tracks.fx.filter((f) => f.type === 'spinArrow').length === 8 && s21.flags.some((f) => /RIGHT-ANGLE/.test(f)) && /cordless drill/.test(s21.text),
    'step 20: the cordless drill (step-13 tool: 3/8 in socket, 6 in extension, collision-checked) approaches, engages and drives 4 screws home, framed with its body; v4.2: the 4 screws under the back panel flange / spring nut angle are driven with the right-angle attachment (section [22])');
  // 5 work area: reference camera, narration per section, voice controls
  const { page, errors } = await openApp(browser, speechMock(), { width: 1500, height: 860 }, { tutorial: 'unit' });
  await waitFor(page, () => document.getElementById('loader').style.display === 'none' && !!window.app.hwTray, null, 60000);
  const w = await page.evaluate(async () => {
    const a = window.app; await a.openWorkArea('overview');
    const W = a.workArea, out = {};
    out.t0 = W.cameraPose.tween;
    await new Promise((r) => { const t0 = performance.now(); const f = () => (!W.cameraPose.tween || performance.now() - t0 > 60000 ? r() : setTimeout(f, 100)); f(); });
    const P = W.cameraPose; out.pose = P.position.map((v) => +v.toFixed(3)); out.target = P.target; out.fov = P.fov;
    const vr = W.els.canvas.parentElement.getBoundingClientRect(); out.k = Math.max(1, Math.min(1.8, 1.37 / (vr.width / vr.height)));   // narrower views back off along the same line
    out.az = [W.controls.minAzimuthAngle, W.controls.maxAzimuthAngle];
    out.k0 = W.stageInfo.narration; out.sec0 = W.stageInfo.section;
    // the tour does not leave a section while its narration is still being spoken
    const frames = (n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
    // (the voice is held "speaking" here so the rule is tested whatever the length of the recording)
    W.setPlaying(false); W.narrator.stop(); W.narrator.status = 'speaking';           // (the real recording stopped: it cannot end mid-test)
    W.setPlaying(true); W.stageT = 99; await frames(4);
    out.waits = W.stage === 0 && W.narrationBusy;
    W.narrator.status = 'ended'; await frames(4); out.moves = W.stage === 1;
    W.setPlaying(false); W.narrator.status = 'idle';
    document.querySelector('#wa-stations [data-station="hardware"]').click(); await new Promise((r) => setTimeout(r, 300));
    out.k1 = W.narrator.key;
    W.goToStage(W.stages.findIndex((s) => s.type === 'item' && s.station.id === 'hardware')); await new Promise((r) => setTimeout(r, 200));
    out.k2 = W.narrator.key; out.same = W.stageInfo.section === 'station:hardware';
    document.querySelector('#wa-stations [data-station="prep"]').click(); await new Promise((r) => setTimeout(r, 300));
    out.k3 = W.narrator.key;
    out.audios = [...document.querySelectorAll('audio')].filter((x) => !x.paused).length;
    document.getElementById('wa-voice-mute').click(); out.muted = W.narrator.muted; document.getElementById('wa-voice-mute').click();
    W.close(); await new Promise((r) => setTimeout(r, 200)); out.closed = W.narrator.status; out.appVoice = a.narrator.status;
    return out;
  });
  const ov = WA.overview;
  check(w.t0 && w.pose.every((v, i) => Math.abs(v - (ov.target[i] + (ov.position[i] - ov.target[i]) * w.k)) < 0.01) && JSON.stringify(w.target) === JSON.stringify(ov.target) && w.fov === 40 && w.az[0] < 0 && w.az[1] > 0
    && Math.abs(ov.position[0] + 4.733) < 1e-6,
    `work area: entered with a smooth glide into the WorkAreaPerspective camera (reference -4.733, 1.268, 3.894 → target ${w.target.join(', ')}, 40° FOV; this ${w.k > 1 ? 'narrower ' : ''}view ${w.pose.join(', ')}, same line of sight × ${w.k.toFixed(2)} so the wall fits); orbit limited to the front of the wall`);
  const waKeys = ['wa-overview', ...WA.stations.map((x) => `wa-station-${x.id}`), 'wa-prep', 'wa-review'];
  check(waKeys.every((k) => NM.entries[k] && NM.entries[k].duration > 3) && WA.narration.stations.sealing && !/wear|must wear|always wear/i.test(JSON.stringify(WA.narration)),
    `work area narration: ${waKeys.length} natural-voice recordings (overview, 6 stations, clip-nut preparation, review), texts built from the work-area data — no safety instruction invented`);
  check(w.waits && w.moves && w.k0 === 'wa-overview' && w.sec0 === 'overview' && w.k1 === 'wa-station-hardware' && w.k2 === 'wa-station-hardware' && w.same && w.k3 === 'wa-prep' && w.audios <= 1 && w.muted === true && w.closed !== 'speaking',
    `work area voice: one narration per section (an item keeps its station\'s narration), the previous one stops on a new section, never two at once; the tour waits while the voice speaks and moves on when it ends; mute works; exit stops it`);
  check(!errors.length, `no page errors in the v3.1 checks${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  // 6 hardware panel on smaller screens: landscape tablet below the card, portrait tablet a strip along the bottom
  for (const [vw, vh, kind] of [[1024, 768, 'landscape tablet'], [768, 1024, 'portrait tablet']]) {
    await page.setViewportSize({ width: vw, height: vh });
    const l = await page.evaluate(async () => {
      const a = window.app; a.seq.goTo(1);
      const R = (q) => document.querySelector(q).getBoundingClientRect();
      // the layout settles within a few frames (software rendering: frames are slow)
      for (let k = 0; k < 40; k++) { await new Promise((r) => setTimeout(r, 150)); if (R('#hw-tray').top >= R('#step-card').bottom - 1 && R('#hw-tray').bottom <= R('#viewport').bottom + 1) break; }
      const t = R('#hw-tray'), c = R('#step-card'), v = R('#viewport'), tl = R('.viewport-tools');
      const ov = (a2, b) => a2.left < b.right && b.left < a2.right && a2.top < b.bottom && b.top < a2.bottom;
      return { in: t.top >= v.top - 1 && t.bottom <= v.bottom + 1 && t.left >= v.left - 1 && t.right <= v.right + 1, card: !ov(t, c), tools: !ov(t, tl), below: t.top >= c.bottom - 1, bottom: Math.abs(v.bottom - t.bottom) < 12 };
    });
    check(l.in && l.card && l.tools && (kind === 'landscape tablet' ? l.below : l.bottom), `hardware panel on a ${kind} (${vw}×${vh}): inside the view, clear of the step card and the view tools${kind === 'landscape tablet' ? ', below the card' : ', a strip along the bottom'}`);
  }
  await page.close();
}


async function testV40(browser) {
  console.log('\n[20] v4.0 caulking inspection, step 15 locks, female connector, plate from the table, step-13 drill, in-house hardware, tapping removed, header, Unit Installation Production');
  const ROOT = path.join(__dirname, '..');
  const A = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/unit/assembly.json'), 'utf8'));
  const H = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/unit/hardware.json'), 'utf8'));
  const TG = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/unit/step-targets.json'), 'utf8'));
  const WA = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/workarea/workarea.json'), 'utf8'));
  const NM = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/narration/manifest.json'), 'utf8'));
  const byName = new Map(A.nodes.map((n) => [n.name, n])), byId = new Map(A.nodes.map((n) => [n.id, n]));
  const T = (title) => A.steps.findIndex((x) => x.title === title);
  const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;

  // 1 step 1: caulking inspection inside the unit — joints lit per inspection point, walls solid, the rest ghosted, criteria spoken
  const s1 = A.steps[0], cam1 = s1.camera;
  const caulkWins = (cam1.inspect || []).filter((w) => w.keep && w.keep.length);
  const keepNames = caulkWins.length ? caulkWins[0].keep.map((id) => byId.get(id).name) : [];
  const caulkFx = s1.tracks.fx.find((f) => f.type === 'caulk'), tubes = caulkFx ? caulkFx.seams : [];   // v4.2: every joint drawn once
  check(caulkWins.length === 1 && ['Unit Body', 'Filter Base', 'Impeller Bracket Support (1)', 'Gauge Box Enclosure'].every((n) => keepNames.includes(n)) && !keepNames.includes('Back Panel')
    && cam1.xray && cam1.xrayFrom > 20 && cam1.xrayUntil > cam1.xrayFrom && caulkFx && tubes.length === 21   // v4.3: + 11 filter-section joints
    && caulkWins[0].t[0] >= cam1.xrayFrom - 1 && caulkWins[0].t[1] <= cam1.xrayUntil + 1 && tubes.every((q) => q[6] >= caulkWins[0].t[0] && q[7] <= caulkWins[0].t[1]),
    `step 1 caulking (v4.2): after the outside orbit, ${tubes.length} caulked joints drawn one by one inside the unit (orange tubes on the CAD edges), the joined walls and parts solid (${keepNames.length}), the rest ghosted (x-ray ${cam1.xrayFrom.toFixed(1)}–${cam1.xrayUntil.toFixed(1)} s)`);
  check(/smooth and properly applied, dry, free of scalps and visible irregularities, and continuous over the whole required edge/.test(s1.speech)   // v4.1 wording (brief) && /caulking inside the unit/.test(s1.text)
    && s1.speechCues.some((c) => c[0] === 'Every caulked joint') && NM.entries['unit-step-01'] && NM.entries['unit-step-01'].cueStarts.some((c) => /^Every caulked joint/.test(c[0])),
    'step 1 caulking criteria exactly as supplied (smooth and properly applied, dry, no imperfections — scalps or irregularities —, continuous), in the step text and the natural voice, spoken while every joint is lit');

  // 2 step 15: each terminal locked at once after its conductors are in; the step plays at 2x
  const k15 = T('Prepare the motor leads, insert and lock each terminal'), s15 = A.steps[k15];
  const btn = ['1', '2', '3', '4', '5', '6'].map((t) => byName.get(`Actuator Button ${t}`));
  const press = s15.tracks.fx.filter((f) => f.type === 'pressArrow').map((f) => f.press);
  const leads = s15.tracks.fx.filter((f) => f.type === 'cable' && f.end && /lead$/.test(f.label || ''));
  const seatT = (label) => { const L = leads.find((f) => f.label === label); return L ? L.end.at(-1)[0] : null; };
  const pairs = [['Black lead', 0], ['Grey lead', 0], ['Red lead', 1], ['Blue lead', 1], ['Orange lead', 2], ['Brown lead', 2], ['White 5 lead', 4], ['White 6 lead', 5]];
  const lockAfter = pairs.every(([l, i]) => { const t = seatT(l); return t !== null && press[i][0] >= t && press[i][0] - t < 1.0; });
  const nextLead = [['Red lead', 0], ['Orange lead', 1], ['White 5 lead', 3]].every(([l, i]) => { const L = leads.find((f) => f.label === l); return L && press[i][1] <= L.end.find((k) => k[0] > (press[i][0] - 3))[0] + 2; });
  const old15 = 44.9;
  check(k15 === 14 && s15.rate >= 2 && press.length === 6 && press.every((p, i) => !i || p[0] > press[i - 1][1]) && lockAfter && T('Lock the connector insert terminals') < 0
    && btn.every((b) => s15.tracks.parts.some((tr) => tr.node === b.id)) && s15.tools.some((t) => t.id === 'screwdriver'),
    `step 15: each terminal is locked right after its conductors are seated (button pressed ≤ 1 s later, in terminal order 1-2-3-4-5-6, then the PE screw) — the former step 16 is merged; plays at ${s15.rate}x: ${(s15.duration / s15.rate).toFixed(1)} s real for insertion + locking (v3.2 insertion alone ${old15} s)`);

  // 3 step 16: hood screwed, then the female connector mated (levers closed), then the WARNING and the 230/3/60 labels
  const k16 = T('Fit the connector hood and mate the female connector'), s16 = A.steps[k16];
  const cpl = s16.tracks.fx.find((f) => f.type === 'coupler'), dec = s16.tracks.fx.filter((f) => f.type === 'decal');
  const warn = dec.find((d) => d.id === 'plug-warning'), cfg = dec.find((d) => d.id === 'plug-prewired');
  const hood = byName.get('Connector Hood');
  const screwsEnd = Math.max(...s16.tracks.tools.filter((t) => t.tool === 'screwdriver').map((t) => t.keys.at(-1)[0]));
  check(!!cpl && cpl.attach === hood.id && cpl.keys.at(-1)[1] === 0 && cpl.keys[0][1] < -0.05 && cpl.lever.at(-1)[1] === 0 && cpl.lever[0][1] > 0.5 && cpl.model === 'mhv-06-lg25' && cpl.frame.length === 16   // v4.1: the supplied STEP model
    && cpl.keys[0][0] >= screwsEnd - 0.5 && warn && cfg && warn.keys[1][0] > cpl.lever.at(-1)[0] && cfg.keys[1][0] > warn.keys[1][0] && warn.attach === hood.id && cfg.attach === hood.id
    && Math.abs(cfg.centre[1] - (-0.204)) < 0.002 && warn.centre[1] < -0.204 && s16.flags.some((f) => /mhv_06_lg25\.stp/.test(f)),
    'step 16: insert screws → female ILME connector (v4.1: the supplied MHV 06 LG25 model) brought up from below and pushed on, its lever locked → WARNING label on the female half → 230/3/60 label across both halves (attached to the hood)');

  // 4 step 19: the plate assembly starts on the worktable, both in view, carried slowly into the turned-over unit
  const k19 = T('Turn the unit over and install the bellmouth plate assembly'), s19 = A.steps[k19];
  const plate = byName.get('Bellmouth Mounting Plate'), trP = s19.tracks.parts.find((tr) => tr.node === plate.id);
  const stageShots = s19.camera.shots.filter((sh, i) => s19.camera.shotKinds[i] !== 'result').length;
  check(!!trP && trP.stageUntil > 0 && s19.checks.every((c) => c.clear) && s19.camera.xrayFrom > trP.stageUntil + 3 && s19.duration > 15
    && s19.camera.shots[0][3] > 0.2 && stageShots >= 4,
    `step 19: the unit is turned over first; the plate assembly waits on the worktable (table and unit framed together from the start, x-ray only once it reaches the opening at ${s19.camera.xrayFrom.toFixed(1)} s) and is carried slowly (9 s) into the unit — path clear`);

  // 5 step 20: the step-13 tool (drill, 3/8 in socket, extension) and its movement — no turning sub-parts
  const k20 = T('Fasten the bellmouth plate and turn the unit upright'), s20 = A.steps[k20];
  const d13 = A.steps[T('Fasten the motor mounting bracket')].tracks.tools.find((t) => t.tool === 'drill'), d20 = s20.tracks.tools.find((t) => t.tool === 'drill');
  // v4.3 (engineering): the step-18 tool (drill + 1/4 in hex bit), no longer the step-13 3/8 in socket
  const d18 = A.steps[T('Assemble the inlet bellmouth on its mounting plate')].tracks.tools.find((t) => t.tool === 'drill');
  check(!!d13 && !!d20 && !d20.sub && !d13.sub && d20.extension === d13.extension && d20.socketAF === d18.socketAF && d20.bit === 'placeholder-hex' && d18.bit === 'placeholder-hex'
    && s20.checks.filter((c) => /^drill on /.test(c.what)).every((c) => c.clear) && /step 18/.test(s20.text),
    `step 20 (v4.3): the step-18 tool — cordless drill and 1/4 in hex bit (${d18.socketAF} mm) — on a ${(d20.extension * 1000).toFixed(0)} mm bit holder extension, with the drill's movement of step 13 (no separately turning chuck / bit parts); collision checks clear`);

  // 6 hardware: AEROEX in-house parts, the motor sticker provided with the motor, one clip-nut item, the female connector
  const inHouse = H.items.filter((i) => i.purchasing && i.purchasing.inHouse).map((i) => i.id).sort();
  const sticker = H.items.find((i) => i.id === 'label-motor-info'), motor = H.items.find((i) => i.id === 'motorized-impeller');
  const notProv = H.items.filter((i) => !i.purchasing).map((i) => i.id).sort();
  check(JSON.stringify(inHouse) === JSON.stringify(['bellmouth-plate', 'clamp-bracket', 'filter-clamp', 'filter-cover', 'gauge-box-cover', 'impeller-guard', 'label-230', 'label-f001', 'label-f002', 'label-warning-orange', 'motor-bracket', 'stage-filter-1'])
    && H.items.filter((i) => i.purchasing && i.purchasing.inHouse).every((i) => i.purchasing.supplier === 'AEROEX Manufacturing' && i.purchasing.classification === 'In-house part' && i.purchasing.supplierNumber === null)   // v4.1
    && sticker.purchasing && sticker.purchasing.supplier === motor.purchasing.supplier && sticker.purchasing.vendorPartNumber === motor.purchasing.vendorPartNumber && sticker.purchasing.providedWith === 'motorized-impeller'
    && JSON.stringify(notProv) === JSON.stringify(['connector-female']),
    `hardware data: 12 AEROEX in-house parts (v4.1: the 8 components and the 230/3/60, MF55-F001, MF55-F002 and WARNING labels — supplier "AEROEX Manufacturing", In-house part); the motor information sticker carries the motorized impeller's supplier and vendor P/N (${sticker.purchasing.supplier} / ${sticker.purchasing.vendorPartNumber}, provided with the motor); only the female connector stays "Not provided"`);
  const h2 = H.steps[1].items;
  check(h2.length === 1 && h2[0].id === 'clip-nut' && h2[0].qty === 14 && H.prep.groups.length === 1 && H.prep.groups[0].qty === 14 && A.steps[1].hardware.length === 1 && A.steps[1].hardware[0].qty === 14
    && WA.prep.groups.length === 1 && WA.prep.slots.length === 14,
    'clip nuts: one hardware item ×14 in step 2 (hardware panel, step card, step list) and one position of 14 on the work-area preparation tray');

  // 7 tapping removed: 37 steps, no tapping of the brackets, the brackets come from the worktable; plan 43:45 within 45:00
  const kpb = T('Position the filter clamp bolt brackets'), br = byName.get('Filter Clamp Bolt Bracket');
  const trB = A.steps[kpb].tracks.parts.find((tr) => tr.node === br.id);
  const tot = Object.values(TG.targets).reduce((a, b) => a + b, 0);
  check(A.steps.length === 37 && T('Tap the filter clamp bolt brackets') < 0 && !A.steps.some((s) => /Tap the filter clamp/.test(s.title)) && br.step === kpb && trB && Math.hypot(...trB.keys[0].slice(1, 4)) > 0.1
    && Object.keys(TG.targets).length === 37 && tot === 2625 && TG.cycle_target_sec === 2700 && TG.targets['Prepare the motor leads, insert and lock each terminal'] === 390
    && A.steps.every((s, i) => TG.targets[s.title] > 0) && Object.keys(NM.entries).filter((k) => /^unit-step-/.test(k)).length === 37,
    `37 steps: the tapping step is removed (brackets supplied tapped, picked up from the worktable in step ${kpb + 1}); the plan keeps every other planned time — step 15 = 3:30 + 3:00 = 6:30, total ${Math.floor(tot / 60)}:${String(tot % 60).padStart(2, '0')} within the 45:00 target; 37 step recordings`);

  // 8 header and sections; the hardware panel shows the new supplier data
  const { page, errors } = await openApp(browser, speechMock(), { width: 1440, height: 900 }, { tutorial: 'unit' });
  await waitFor(page, () => document.getElementById('loader').style.display === 'none' && !!window.app.hwTray, null, 60000);
  const hd = await page.evaluate(async () => {
    const a = window.app, out = {};
    out.chips = document.getElementById('meta-chips').innerText;
    out.sw = [...document.querySelectorAll('#tutorial-switch button')].map((b) => b.textContent);
    out.on = document.querySelector('#tutorial-switch .is-on') && document.querySelector('#tutorial-switch .is-on').textContent;
    out.parts = /Parts assembly/i.test(document.querySelector('.topbar').innerText);
    out.prodHidden = document.getElementById('prod-bar').hidden;
    const tray = async (k) => { a.seq.goTo(k); await new Promise((r) => setTimeout(r, 400)); return document.getElementById('hw-cards').innerText; };
    out.t6 = await tray(5); out.t26 = await tray(25); out.t16 = await tray(15);
    out.card6 = document.getElementById('step-hw') ? document.getElementById('step-hw').innerText : '';
    a.seq.goTo(5); await new Promise((r) => setTimeout(r, 300));
    out.card6 = document.querySelector('.hwp') ? document.querySelector('.hwp').innerText : '';
    // at a caulking point: the walls solid, the back panel ghosted, the joints lit
    a.seq.goTo(0); a.seq.pause(); const w = a.model.steps[0].camera.inspect.find((x) => x.keep);
    a.seq.t = (w.t[0] + w.t[1]) / 2; a.rig.apply(0, a.seq.t); a.seq.resume(); a.seq.pause(); await new Promise((r) => setTimeout(r, 300));
    const st = (n) => a.appearance.get(a.model.partIds.find((id) => a.model.node(id).name === n));
    out.body = st('Unit Body'); out.back = st('Back Panel'); out.fb = st('Filter Base');
    return out;
  });
  check(hd.chips.trim() === '' && JSON.stringify(hd.sw)   // v4.1: no component count either === JSON.stringify(['Unit Installation Training', 'Unit Installation Production'])
    && hd.on === 'Unit Installation Training' && !hd.parts && hd.prodHidden,
    `header: no component count, steps or phases indicators (v4.1); the section switch offers Unit Installation Training (on) and Unit Installation Production — Parts Assembly is no longer offered`);
  check(/AEROEX Manufacturing/.test(hd.t6) && !/Developed by/.test(hd.t6) && /In-house part/.test(hd.t6) && /AEROEX Manufacturing/.test(hd.card6)
    && /CFM/.test(hd.t26) && /RO-TMK250-2-34/.test(hd.t26) && /Provided with the motorized impeller/i.test(hd.t26) && !/Not provided/.test(hd.t26)
    && /Female ILME connector/.test(hd.t16),
    'hardware panel and step card: the motor mounting bracket (step 6) shows "AEROEX Manufacturing" / In-house part (v4.1); step 26 shows the motor sticker with CFM / RO-TMK250-2-34, provided with the motorized impeller, and no "Not provided" (v4.1: the WARNING sticker is in-house); step 16 lists the female ILME connector');
  check(hd.body === 0 && hd.fb === 0 && hd.back === 1,
    `caulking point in the app: the Unit Body and the Filter Base stay solid (normal), the Back Panel is ghosted (x-ray) — the joints inside are seen through it`);
  // a saved "parts" choice no longer opens Parts Assembly (only the developer flag of the tests does)
  const pp = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  await pp.addInitScript(() => { try { localStorage.setItem('mf550.tutorial', 'parts'); localStorage.removeItem('mf550.dev'); localStorage.setItem('mf550.narration.muted', 'true'); } catch (e) {} });
  await pp.addInitScript(speechMock());
  await pp.goto(`${BASE}/`);
  await waitFor(pp, () => window.app && window.app.model, null, 120000);
  const tut = await pp.evaluate(() => window.app.tutorial);
  check(tut === 'unit', `a saved "Parts assembly" choice opens the unit installation (${tut}): Parts Assembly is not available to operators`);
  await pp.close();
  await page.close();

  // 9 Unit Installation Production: Start, timer, planned-time playback and automatic advance, Finish, dashboard
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(pinProfile('high')); await ctx.addInitScript(pinTutorial('unit')); await ctx.addInitScript(speechMock()); await ctx.addInitScript(RUN_CLOCK);
  const pg = await ctx.newPage(); const perr = []; pg.on('pageerror', (e) => perr.push(e.message));
  await pg.goto(`${BASE}/?mode=production`);
  await waitFor(pg, () => window.app && app.productionSession && document.getElementById('loader').style.display === 'none', null, 120000);
  const p1 = await pg.evaluate(async () => {
    const a = app, P = a.productionSession, out = {};
    const bar = () => document.getElementById('prod-bar').innerText.replace(/\s+/g, ' ');
    out.ready = bar(); out.sw = document.querySelector('#tutorial-switch .is-on').textContent; out.runChip = getComputedStyle(document.getElementById('run-ctl')).display;
    out.noRun = !a.runs.run;
    a.seq.goTo(0); await new Promise((r) => setTimeout(r, 200)); out.noAuto = !a.runs.run;       // navigation alone never starts a run
    a.seq.goTo(-2);
    document.querySelector('#prod-bar [data-act="start"]').click(); await new Promise((r) => setTimeout(r, 400));
    out.started = { pos: a.seq.pos, run: a.runs.run && a.runs.run.mode, planned: P.planned, speed: a.seq.speed, passes: P.passes, pass: (a.seq.duration + a.seq.hold) / a.seq.rate, bar: bar() };
    // the step's animation fills exactly its planned time: whole passes at the fitted speed
    out.fit = Math.abs(P.passes * out.started.pass / a.seq.speed - P.planned) < 0.01;
    const tick = (s) => { for (let k = 0; k < s; k++) { window.__T += 1000; P.tick(); } };
    const tickBig = (n) => { for (let k = 0; k < n; k++) { window.__T += 15000; P.tick(); } };   // fast time (15 s per tick)
    tick(74); out.at74 = a.seq.pos; tick(2); out.at76 = a.seq.pos;
    out.step2 = { planned: P.planned, passes: P.passes, fit: Math.abs(P.passes * ((a.seq.duration + a.seq.hold) / a.seq.rate) / a.seq.speed - P.planned) < 0.01 };
    // step 15 (planned 6:30, played at 2x): many passes, each near natural speed — reached by the automatic advance
    let guard = 0; while (a.seq.pos < 14 && guard++ < 400) tickBig(1);
    out.s15 = { pos: a.seq.pos, planned: P.planned, passes: P.passes, speed: a.seq.speed, rate: a.seq.rate };
    // pause: the step clock stops, the session timer does not
    const c0 = P.stepClock, e0 = P.elapsed, s0 = P.stepElapsed; a.seq.pause(); tick(10); out.pausedStep = P.stepClock - c0; out.pausedSession = P.elapsed - e0; out.pausedTimer = P.stepElapsed - s0; a.seq.resume();   // v4.5: the timers count on
    // the rest of the session in fast time: every step advances by itself at its planned time, the last waits for Finish
    guard = 0; while (a.seq.pos < a.seq.last && guard++ < 600) tickBig(1);
    tickBig(30); out.last = a.seq.pos; out.state = P.state; out.elapsed = Math.round(P.elapsed); out.over = document.getElementById('prod-bar').classList.contains('is-over');
    out.barOver = bar();
    document.querySelector('#prod-bar [data-act="finish"]').click();
    for (let k = 0; k < 900 && P.state === 'saving'; k++) await new Promise((r) => setTimeout(r, 200));   // the save waits for the queued heartbeats (fast test clock)
    out.finished = P.state; out.result = bar();
    const recs = await a.runs.store.all();
    out.rec = recs.map((r) => ({ status: r.status, mode: r.mode, completed: r.steps.filter((x) => x.completed_at).length, prod: r.production }));
    return out;
  });
  check(/Not started/.test(p1.ready) && /Start/.test(p1.ready) && /45:00/.test(p1.ready) && p1.sw === 'Unit Installation Production' && p1.runChip === 'none' && p1.noRun && p1.noAuto,
    `production section: its own bar (title, Start, 45:00 target, current step); navigating alone starts nothing — a session starts only with Start`);
  check(p1.started.pos === 0 && p1.started.run === 'production' && p1.started.planned === 75 && p1.fit && /Step 1 \/ 37/.test(p1.started.bar) && /Planned 1:15/.test(p1.started.bar)
    && p1.at74 === 0 && p1.at76 === 1 && p1.step2.planned === TG.targets['Install the clip nuts'] && p1.step2.fit,
    `Start: new production run, step 1 plays at once for its planned 1:15 (${p1.started.passes} pass at ${p1.started.speed.toFixed(2)}x of its ${p1.started.pass.toFixed(1)} s animation) and the session moves to step 2 by itself at 1:15 — no NEXT needed; step 2 likewise fits its plan`);
  check(p1.s15.pos === 14 && p1.s15.planned === 390 && p1.s15.passes >= 10 && p1.s15.speed > 0.8 && p1.s15.speed < 1.3 && p1.s15.rate === 2 && Math.abs(p1.pausedStep) < 0.01 && Math.abs(p1.pausedSession - 10) < 0.01 && Math.abs(p1.pausedTimer - 10) < 0.01,
    `planned-time playback: step 15 (6:30) repeats its ${p1.s15.passes} passes at ${p1.s15.speed.toFixed(2)}x (never a frozen slow motion); Pause holds the playback (${p1.pausedStep.toFixed(1)} s) while — v4.5 — the step timer (+${p1.pausedTimer.toFixed(1)} s) and the session timer (+${p1.pausedSession.toFixed(1)} s) keep counting`);
  check(p1.last === 36 && p1.state === 'done' && p1.elapsed > 2700 && p1.over && /Over target/i.test(p1.barOver) && p1.finished === 'finished' && /Completed in/.test(p1.result) && /exceeded by/.test(p1.result)
    && p1.rec.length === 1 && p1.rec[0].status === 'completed' && p1.rec[0].mode === 'production' && p1.rec[0].completed === 37 && p1.rec[0].prod.target_sec === 2700 && p1.rec[0].prod.exceeded === true
    && p1.rec[0].prod.completion === 'completed' && Math.abs(p1.rec[0].prod.elapsed_sec - p1.elapsed) <= 1,
    `the whole session: 37 steps advanced at their planned times; the last step waits for Finish; the timer keeps counting past 45:00 (shown as over target); Finish saves ONE completed production record (37 steps, ${Math.floor(p1.elapsed / 60)}:${String(p1.elapsed % 60).padStart(2, '0')}, target exceeded) through the existing recorder`);
  // finished early → incomplete (never completed); a reload resumes a session in progress with its timer
  const p2 = await pg.evaluate(async () => {
    const a = app, P = a.productionSession, out = {};
    // v4.3: the saved unit is verified first (as on the dashboard: every step checked, the operator confirms) — then Start
    const { confirmVerification } = await import('./js/runs/verification.js');
    for (const r of await a.runs.store.all()) {
      if (!r.verification || r.verification.state === 'confirmed') continue;
      const v = JSON.parse(JSON.stringify(r.verification)); v.operator = { name: 'test', confirmed: true };
      for (const st of v.steps) st.checked = true;
      await a.runs.store.put(confirmVerification(r, v));
    }
    await P.refreshGate();
    document.querySelector('#prod-bar [data-act="start"]').click(); await new Promise((r) => setTimeout(r, 300));
    for (let k = 0; k < 16; k++) { window.__T += 10000; P.tick(); }
    out.pos = a.seq.pos; out.id = a.runs.run.id; out.t = window.__T;
    return out;
  });
  await pg.evaluate(() => app.runs.flush());
  await pg.evaluate((t) => sessionStorage.setItem('T', String(t + 30000)), p2.t);
  await pg.addInitScript(() => { const t = sessionStorage.getItem('T'); if (t) window.__T = +t; });
  await pg.reload();
  await waitFor(pg, () => window.app && app.productionSession && app.productionSession.state === 'running' && app.seq.isStep, null, 120000);
  const p3 = await pg.evaluate(async () => {
    const a = app, P = a.productionSession, out = {};
    await new Promise((r) => setTimeout(r, 400));
    out.pos = a.seq.pos; out.id = a.runs.run && a.runs.run.id; out.elapsed = Math.round(P.elapsed); out.msg = document.getElementById('prod-bar').innerText;
    document.querySelector('#prod-bar [data-act="finish"]').click(); await new Promise((r) => setTimeout(r, 200));
    out.confirm = P.state; out.confirmText = document.getElementById('prod-bar').innerText.replace(/\s+/g, ' ');
    document.querySelector('#prod-bar [data-act="finish"]').click();
    for (let k = 0; k < 900 && P.state === 'saving'; k++) await new Promise((r) => setTimeout(r, 200));
    const recs = await a.runs.store.all();
    out.rec = recs.filter((r) => r.id === out.id).map((r) => ({ status: r.status, completed_at: r.completed_at, finished_at: r.finished_at, prod: r.production }))[0];
    return out;
  });
  check(p3.id === p2.id && p3.pos === p2.pos && p3.elapsed >= 190 && /resumed/i.test(p3.msg) && p3.confirm === 'confirm' && /saved as incomplete/.test(p3.confirmText)
    && p3.rec && p3.rec.status === 'incomplete' && !p3.rec.completed_at && !!p3.rec.finished_at && p3.rec.prod.completion === 'finished_early' && p3.rec.prod.exceeded === false,
    `reload during a session: the same run resumes at step ${p3.pos + 1} (the first not completed) and the timer continues from the start (${p3.elapsed} s, the reload gap included); Finish before the last step asks first and saves it as INCOMPLETE (finished early), never as completed`);
  // dashboard: both production records with their status
  const dash = await ctx.newPage();
  await dash.goto(`${BASE}/dashboard.html`);
  await waitFor(dash, () => document.querySelectorAll('#sel-unit option').length >= 2, null, 60000);
  const dd = await dash.evaluate(() => ({ opts: [...document.querySelectorAll('#sel-unit option')].map((o) => o.textContent) }));
  check(dd.opts.filter((o) => /Production/.test(o)).length === 2 && dd.opts.some((o) => /Finished early/.test(o)) && dd.opts.some((o) => /Completed/.test(o)),
    `dashboard: the production sessions appear with the other units (${dd.opts.length} listed: ${dd.opts.map((o) => o.split(' · ').slice(1, 3).join(' ')).join(' | ')})`);
  await dash.close();
  // a step without a planned time is reported and never timed automatically
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx2.addInitScript(pinProfile('high')); await ctx2.addInitScript(pinTutorial('unit')); await ctx2.addInitScript(speechMock()); await ctx2.addInitScript(RUN_CLOCK);
  await ctx2.route('**/assets/unit/step-targets.json*', async (route) => {
    const res = await route.fetch(); const j = await res.json(); delete j.targets['Install the clip nuts'];
    route.fulfill({ response: res, body: JSON.stringify(j), headers: { ...res.headers(), 'content-type': 'application/json' } });
  });
  const pm = await ctx2.newPage();
  await pm.goto(`${BASE}/?mode=production`);
  await waitFor(pm, () => window.app && app.productionSession && document.getElementById('loader').style.display === 'none', null, 120000);
  const pmo = await pm.evaluate(async () => {
    const a = app, P = a.productionSession, out = {};
    document.querySelector('#prod-bar [data-act="start"]').click(); await new Promise((r) => setTimeout(r, 300));
    out.msg = document.getElementById('prod-bar').innerText;
    for (let k = 0; k < 8; k++) { window.__T += 10000; P.tick(); }
    out.pos1 = a.seq.pos; out.planned = P.planned; out.bar = document.getElementById('prod-bar').innerText;
    for (let k = 0; k < 40; k++) { window.__T += 15000; P.tick(); }
    out.pos2 = a.seq.pos;
    return out;
  });
  check(/No planned time for step 2/.test(pmo.msg) && pmo.pos1 === 1 && pmo.planned === null && /No planned time/.test(pmo.bar) && pmo.pos2 === 1,
    'a step without a planned time (step 2 removed from the plan here) is reported at Start and on the step, and is never timed automatically: it waits for NEXT (no fallback time invented)');
  await ctx2.close();
  check(!errors.length && !perr.length, `no page errors in the v4.0 checks${errors.concat(perr).length ? ': ' + errors.concat(perr).slice(0, 3).join(' | ') : ''}`);
  await ctx.close();
}


/** v4.1: precision refinement — step 1 caulking on the Filter Base top edges, step 19 plate start (no frame-switch jump), step 16
 *  female connector from the supplied STEP model, AEROEX in-house labels, step 27 label anchored at the installation location, header. */
async function testV41(browser) {
  console.log('\n[21] v4.1 caulking top edges, step 19 plate start, supplied female connector, in-house labels, step 27 label, header');
  const ROOT = path.join(__dirname, '..');
  const A = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/unit/assembly.json'), 'utf8'));
  const H = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/unit/hardware.json'), 'utf8'));
  const CJ = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/unit/connector/connector.json'), 'utf8'));
  const NM = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/narration/manifest.json'), 'utf8'));
  const byName = new Map(A.nodes.map((n) => [n.name, n]));
  const T = (title) => A.steps.findIndex((x) => x.title === title);
  // 1 step 1: the joints of CaulkingTopEdges — the Filter Base top edge against the four walls and the gauge box joints — nothing else
  const s1 = A.steps[0], cam1 = s1.camera, fb = byName.get('Filter Base'), gb = byName.get('Gauge Box Enclosure');
  const caulk = s1.tracks.fx.find((f) => f.type === 'caulk');   // v4.2: fx 'caulk' — every joint once (seams [x0..z1, t0, t1])
  // v4.3: the 11 filter-section joints (y < -0.12 m, newCaulking1-4) are checked in [23]; here the v4.1 / v4.2 joints
  const all = caulk.seams.map((q) => q.slice(0, 6)).filter((q) => q[1] > -0.12 && q[4] > -0.12), R = 0.003, near = (a, b, e = 0.0011) => Math.abs(a - b) < e;
  const topY = fb.bboxMax[1] + R;
  const edges = all.filter((b) => near(b[1], topY) && near(b[4], topY));
  const atWall = (b) => (near(b[2], fb.bboxMin[2] + R) && near(b[5], fb.bboxMin[2] + R)) || (near(b[2], fb.bboxMax[2] - R) && near(b[5], fb.bboxMax[2] - R))
    || (near(b[0], fb.bboxMin[0] + R) && near(b[3], fb.bboxMin[0] + R)) || (near(b[0], fb.bboxMax[0] - R) && near(b[3], fb.bboxMax[0] - R));
  const gauge = all.filter((b) => !edges.includes(b));
  const onGauge = gauge.every((b) => [b[0], b[3]].every((x) => x > gb.bboxMin[0] - 0.004 && x < gb.bboxMax[0] + 0.004) && [b[1], b[4]].every((y) => y > gb.bboxMin[1] - 0.004 && y < gb.bboxMax[1] + 0.004)
    && [b[2], b[5]].every((z) => z > gb.bboxMin[2] - 0.004 && z < gb.bboxMax[2] + 0.004));
  const caulkShots = cam1.shots.filter((sh) => sh[0] > cam1.xrayFrom && sh[0] < cam1.xrayUntil);
  check(all.length === 10 && edges.length === 4 && edges.every(atWall) && gauge.length === 6 && onGauge
    && caulkShots.length >= 6 && caulkShots.filter((sh) => sh[5] / Math.hypot(sh[4], sh[5], sh[6]) > 0.7).length >= 3,
    `step 1 caulking (CaulkingTopEdges + caulkingEdgesMissing, v4.2): the Filter Base top edge against the left / right side walls, the front and the back panel (y ${(topY * 1000).toFixed(1)} mm, in the inside corner) and the 6 gauge box joints with the walls — 10 lines, nothing else; the Filter Base edges seen from above`);
  check(/smooth and properly applied, dry, free of scalps and visible irregularities, and continuous over the whole required edge/.test(s1.speech) && /top edges of the filter base/.test(s1.text)
    && NM.entries['unit-step-01'].text === `Step 1. ${s1.speech}` && s1.speechCues.length === 14,   // v4.3: + 3 filter-section sentences (11 in v4.2)
    'step 1 criteria as in the brief (smooth and properly applied, dry, free of scalps and visible irregularities, covering the whole required edge), spoken and in the text; recording up to date');
  // 2 data: the four labels are AEROEX in-house parts; supplier name and classification one convention for all twelve
  const lab = ['label-230', 'label-f001', 'label-f002', 'label-warning-orange'].map((id) => H.items.find((i) => i.id === id));
  const stepsOf = (id) => H.steps.map((st, k) => (st.items.some((x) => x.id === id) ? k + 1 : 0)).filter(Boolean);
  check(lab.every((i) => i.purchasing && i.purchasing.inHouse && i.purchasing.supplier === 'AEROEX Manufacturing' && i.purchasing.classification === 'In-house part' && i.purchasing.supplierNumber === null)
    && JSON.stringify(lab.map((i) => stepsOf(i.id))) === JSON.stringify([[16], [21], [22], [26]]) && lab.every((i) => H.items.filter((x) => x.id === i.id).length === 1)
    && H.items.filter((i) => i.purchasing && i.purchasing.inHouse).every((i) => i.purchasing.supplier === 'AEROEX Manufacturing')
    && !JSON.stringify(H).includes('Developed by AEROEX'),
    'hardware data: the 230/3/60 (step 16), MF55-F001 (step 21), MF55-F002 (step 22) and WARNING (step 26) labels are AEROEX in-house parts (supplier "AEROEX Manufacturing", In-house part), one record each; all 12 in-house items use the same supplier name');
  // 3 the supplied female connector: converted geometry, proportions kept, lever locked at the end
  const k16 = T('Fit the connector hood and mate the female connector'), cpl = A.steps[k16].tracks.fx.find((f) => f.type === 'coupler');
  const ext = CJ.boundsM[1].map((v, i) => v - CJ.boundsM[0][i]);
  const cchk = A.steps[k16].checks.filter((c) => /^female connector/.test(c.what));
  check(fs.existsSync(path.join(ROOT, 'public/assets/unit/connector', CJ.file)) && /MHV 06 LG25/.test(CJ.model) && CJ.source === 'mhv_06_lg25.stp'
    && Math.abs(ext[0] - 0.076) < 0.0005 && Math.abs(ext[1] - (CJ.gland ? 0.0233 + 0.09425 : 0.0813)) < 0.0005 && Math.abs(ext[2] - 0.066) < 0.0005 && ['body', 'lever', 'pins'].every((n) => CJ.nodes[n] && CJ.nodes[n].faces > 0)   // v4.2: + the M25 gland below the entry
    && cpl.model === 'mhv-06-lg25' && cpl.lever[0][1] > 0.9 && cpl.lever.at(-1)[1] === 0 && cpl.keys.at(-1)[1] === 0
    && cchk.length === 2 && cchk.find((c) => /body/.test(c.what)).clear && A.steps[k16].flags.some((f) => /mhv_06_lg25\.stp/.test(f) && /oblong pegs/.test(f)),
    `step 16 female connector = the supplied mhv_06_lg25.stp (ILME MHV 06 LG25): ${CJ.nodes.body.faces + CJ.nodes.lever.faces + CJ.nodes.pins.faces} faces, extents ${ext.map((v) => (v * 1000).toFixed(1)).join(' × ')} mm as in the STEP; housing, lever (opened ${(cpl.lever[0][1] * 180 / Math.PI).toFixed(0)}°, locked at the end) and pivot pins; housing vs hood clear, lever overlap measured and flagged`);
  // 4 in the app: plate continuity (step 19), connector built from the model, labels in the panels, step 27 label, header
  const { page, errors } = await openApp(browser, speechMock(), { width: 1440, height: 900 }, { tutorial: 'unit' });
  await waitFor(page, () => document.getElementById('loader').style.display === 'none' && !!window.app.hwTray, null, 60000);
  const r = await page.evaluate(async () => {
    const THREE = await import('three');
    const a = window.app, m = a.model, out = {}, wait = (ms) => new Promise((res) => setTimeout(res, ms));
    const T = (t) => m.steps.findIndex((x) => x.title === t);
    out.chipsTraining = document.getElementById('meta-chips').hidden && document.getElementById('meta-chips').innerText.trim() === '';
    out.bomRows = document.querySelectorAll('#bom-table tbody tr').length;
    // step 19: the plate's world pose sampled through the whole step (0.01 s round the end of the turn)
    const k19 = T('Turn the unit over and install the bellmouth plate assembly'), s19 = m.steps[k19];
    const plate = a.loaded.objects.get(m.partIds.find((id) => m.node(id).name === 'Bellmouth Mounting Plate'));
    a.seq.goTo(k19); a.seq.pause();
    const P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3();
    const pose = (t) => { a.seq.t = t; a.rig.apply(k19, t); a.viewer.scene.updateMatrixWorld(true); plate.matrixWorld.decompose(P, Q, S); return [P.clone(), Q.clone()]; };
    let maxJump = 0, maxTurn = 0, maxSpeed = 0, prev = pose(0), tPrev = 0; const p0 = prev[0].clone(); let restMove = 0;
    const tPick = s19.tracks.parts.find((tr) => tr.node === plate.userData.nid || tr.stageUntil).stageUntil;
    for (let t = 0.01; t <= s19.duration; t += (t > tPick - 0.3 && t < tPick + 0.9 ? 0.01 : 0.05)) {
      const cur = pose(t), dj = cur[0].distanceTo(prev[0]); maxJump = Math.max(maxJump, dj); maxSpeed = Math.max(maxSpeed, dj / (t - tPrev)); tPrev = t;
      maxTurn = Math.max(maxTurn, cur[1].angleTo(prev[1]) * 180 / Math.PI);
      if (t <= tPick + 0.3) restMove = Math.max(restMove, cur[0].distanceTo(p0));
      prev = cur;
    }
    out.plate = { maxJump, maxTurn, maxSpeed, restMove, tPick };
    // step 16: the connector is the supplied model (housing, lever, pins), lever open while pushed on, locked at the end
    const k16 = T('Fit the connector hood and mate the female connector'); a.seq.goTo(k16); a.seq.pause();
    const fx = a.rig.fx.get(k16).find((o) => o.userData.fx.type === 'coupler'), f = fx.userData.fx;
    a.rig.apply(k16, f.keys[0][0] + 0.1); const open = fx.userData.levers[0].rotation.x;
    a.rig.apply(k16, f.lever.at(-1)[0] + 0.5); const locked = fx.userData.levers[0].rotation.x;
    let meshes = 0; (fx.userData.model || fx).traverse((o) => { if (o.isMesh) meshes++; });
    out.conn = { model: !!fx.userData.model, open, locked, meshes, vis: fx.visible };
    // hardware panel: the labels with AEROEX Manufacturing / In-house part
    const tray = async (k) => { a.seq.goTo(k); await wait(350); return document.getElementById('hw-cards').innerText; };
    out.t16 = await tray(15); out.t21 = await tray(20); out.t22 = await tray(21); out.t26 = await tray(25);
    // step 27: the label points at the installation location of the bracket being fitted, not at the moving bracket
    const k27 = T('Position the filter clamp bolt brackets'), s27 = m.steps[k27], at = s27.camera.calloutAt;
    a.seq.goTo(k27); a.seq.pause(); await wait(200);
    const cam = a.viewer.activeCamera(), W = a.viewer.width, Hh = a.viewer.height, rows = [];
    for (let t = 0.2; t < s27.duration; t += 0.25) {
      a.seq.t = t; a.rig.apply(k27, t); a.viewer.onUpdate.forEach((fn) => fn(0)); a.viewer.scene.updateMatrixWorld(true); cam.updateMatrixWorld();
      a.stepCallout.update(cam, W, Hh);
      const tr = a.stepCallout.dot.style.transform.match(/translate\(([-\d.]+)px, ([-\d.]+)px\)/);
      const k = t <= at[1][0] ? 0 : t >= at[2][0] ? 2 : -1;
      if (k < 0) continue;
      const v = a.loaded.root.localToWorld(new THREE.Vector3(at[k][1], at[k][2], at[k][3])).project(cam);
      const ex = (v.x * 0.5 + 0.5) * W, ey = (-v.y * 0.5 + 0.5) * Hh;
      const dot = tr ? [+tr[1], +tr[2]] : null, lbl = parseFloat(a.stepCallout.label.style.left);
      if (dot && Math.abs(v.x) < 1 && Math.abs(v.y) < 1) rows.push({ t: +t.toFixed(2), err: Math.hypot(dot[0] - ex, dot[1] - ey), side: Math.sign(lbl - dot[0]) });
    }
    out.c27 = { n: rows.length, maxErr: Math.max(...rows.map((x) => x.err)), sides: [...new Set(rows.map((x) => x.side))], anchors: at.length };
    // header in production mode
    return out;
  });
  check(r.plate.maxSpeed < 0.5 && r.plate.maxTurn < 3 && r.plate.restMove < 0.0005,   // carried at ≤ 0.5 m/s; the v4.0 glitch was ~30 m/s
    `step 19: the plate assembly rests on the worktable from the first frame until it is picked up (moved ${(r.plate.restMove * 1000).toFixed(2)} mm up to ${(r.plate.tPick + 0.3).toFixed(1)} s) — no jump to a vertical pose at the end of the turn (BellmouthPlate_StartingPosition); fastest ${(r.plate.maxSpeed * 1000).toFixed(0)} mm/s while carried, largest turn between samples ${r.plate.maxTurn.toFixed(2)}°`);
  check(r.conn.model && r.conn.meshes >= 3 && Math.abs(r.conn.open - 55 * Math.PI / 180) < 1e-6 && r.conn.locked === 0 && r.conn.vis,
    `step 16 in the app: the female connector is the converted STEP model (${r.conn.meshes} meshes: housing, lever, pins), lever ${(r.conn.open * 180 / Math.PI).toFixed(0)}° open while pushed on, locked (0°) at the end`);
  check([r.t16, r.t21, r.t22, r.t26].every((t) => /AEROEX Manufacturing/.test(t) && /In-house part/.test(t)) && !/Not provided/.test(r.t21 + r.t22 + r.t26) && /230\/3\/60/.test(r.t16) && /MF55-F001/.test(r.t21) && /MF55-F002/.test(r.t22) && /WARNING/i.test(r.t26),
    'hardware panel: the 230/3/60 label (step 16), MF55-F001 (step 21), MF55-F002 (step 22) and the WARNING label (step 26) show "AEROEX Manufacturing" / In-house part');
  check(r.c27.n >= 12 && r.c27.maxErr < 1.5 && r.c27.sides.length === 1 && r.c27.anchors === 3,
    `step 27: the label's leader points at the installation location of the bracket being fitted (${r.c27.n} frames, within ${r.c27.maxErr.toFixed(2)} px of its CAD position, not at the bracket while it is carried), its label never changes side; it moves once to the second bracket`);
  check(r.chipsTraining && r.bomRows > 50, `header: no component count, labels or numbers; the component data stays in the BOM (${r.bomRows} rows) and the panels`);
  check(!errors.length, `no page errors in the v4.1 checks${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  await page.close();
}

/** v4.2: assembly animation refinement, gesture control and AR placement — step 1 caulking (every joint once, the gauge box
 *  loop, 2x), step 15 label, step 16 gland, step 20 motorized screws, ✋ open palm (training and production), WebXR
 *  surface detection / preview / anchors / rotate / reset, Quick Look plane anchoring. */
async function testV42(browser) {
  console.log('\n[22] v4.2 caulking once + gauge box loop + 2x, step 15 label, step 16 gland, step 20 drill on all 8 screws, open-palm pause, AR placement');
  const ROOT = path.join(__dirname, '..');
  const A = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/unit/assembly.json'), 'utf8'));
  const CJ = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/unit/connector/connector.json'), 'utf8'));
  const NM = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/narration/manifest.json'), 'utf8'));
  const byName = new Map(A.nodes.map((n) => [n.name, n]));
  const T = (title) => A.steps.findIndex((x) => x.title === title);
  // 1 step 1 data: ten joints, each drawn ONCE (one window each, one after the other), the four Filter Base edges in one overview,
  //   the gauge box loop of six joints (the three of caulkingEdgesMissing added), criteria at the end, 2x with the voice in sync
  const s1 = A.steps[0], cam1 = s1.camera, fb = byName.get('Filter Base'), gb = byName.get('Gauge Box Enclosure');
  const ck = s1.tracks.fx.filter((f) => f.type === 'caulk');
  const oldCaulk = s1.tracks.fx.filter((f) => f.type === 'inspect' && f.faces.every((x) => !x.rings.length));
  const seamsAll = ck.length ? ck[0].seams : [], R = 0.003, near = (a, b, e = 0.0011) => Math.abs(a - b) < e;
  const seams = seamsAll.filter((q) => q[1] > -0.12 && q[4] > -0.12);     // v4.3: the filter-section joints (below) are checked in [23]
  const key = (q) => q.slice(0, 6).map((v) => v.toFixed(4)).join(',');
  const topY = fb.bboxMax[1] + R;
  const fbE = seams.filter((q) => near(q[1], topY) && near(q[4], topY)), gj = seams.filter((q) => !fbE.includes(q));
  const inBox = (q) => [0, 3].every((i) => q[i] > gb.bboxMin[0] - 0.004 && q[i] < gb.bboxMax[0] + 0.004) && [1, 4].every((i) => q[i] > gb.bboxMin[1] - 0.004 && q[i] < gb.bboxMax[1] + 0.004)
    && [2, 5].every((i) => q[i] > gb.bboxMin[2] - 0.004 && q[i] < gb.bboxMax[2] + 0.004);
  const lowY = gb.bboxMin[1] - R, gzl = gb.bboxMin[2] + R + 0.0005, gxb = gb.bboxMin[0] - R;
  const newOnes = [gj.find((q) => near(q[1], lowY) && near(q[4], lowY) && near(q[0], q[3])),            // bottom edge on the front panel
    gj.find((q) => near(q[1], lowY) && near(q[4], lowY) && near(q[2], gzl) && near(q[5], gzl)),          // bottom edge on the side wall
    gj.find((q) => near(q[0], gxb) && near(q[3], gxb) && !near(q[1], q[4]))];                             // vertical edge at the back, on the side wall
  const loop = gj.every((q, i) => i === 0 || Math.hypot(q[0] - gj[i - 1][3], q[1] - gj[i - 1][4], q[2] - gj[i - 1][5]) < 1e-4)
    && Math.hypot(gj[0][0] - gj[5][3], gj[0][1] - gj[5][4], gj[0][2] - gj[5][5]) < 1e-4;
  const seq = seamsAll.every((q, i) => q[7] > q[6] && (i === 0 || q[6] >= seamsAll[i - 1][7] - 1e-6)) && seamsAll.every((q) => q[7] < ck[0].until);
  check(ck.length === 1 && oldCaulk.length === 0 && seams.length === 10 && new Set(seams.map(key)).size === 10 && fbE.length === 4 && gj.length === 6
    && gj.every(inBox) && newOnes.every(Boolean) && loop && seq,
    `step 1 caulking: ${seams.length} joints, each drawn ONCE (its own window, one after the other, then lit steady until ${ck[0] && ck[0].until.toFixed(1)} s — no joint lit, faded and lit again); the 4 Filter Base edges + the gauge box loop of 6 joints with the walls (the vertical edge at the back and both bottom edges of caulkingEdgesMissing added)`);
  const shots = cam1.shots, inWin = (t0, t1) => shots.filter((sh) => sh[0] > t0 + 1e-3 && sh[0] < t1 - 1e-3);
  const fb0 = fbE[0][6], fb1 = fbE[3][7];
  const gShots = inWin(gj[0][6] - 2.5, gj[5][7] + 0.01);
  const dirY = (sh) => sh[5] / Math.hypot(sh[4], sh[5], sh[6]);
  const ov = shots.filter((sh) => sh[0] > cam1.xrayFrom && sh[0] < fb0 && dirY(sh) > 0.95);
  check(inWin(fb0, fb1).length === 0 && ov.length >= 1 && gShots.some((sh) => dirY(sh) > 0.2) && gShots.some((sh) => dirY(sh) < -0.2)
    && shots.filter((sh) => sh[0] > gj[5][7] && sh[0] < ck[0].until && dirY(sh) > 0.95).length >= 1,
    'step 1 camera: one overview from above for the four Filter Base edges (no camera move while they are drawn), the gauge box in one close-up sweeping from above the box to below it (top joints, then bottom joints), the criteria back on the overview');
  const cues = s1.speechCues.map((c) => c[0]);
  const rec = NM.entries['unit-step-01'];
  const fin = (p) => s1.speechCues.find((c) => c[0] === p)[1];
  check(s1.rate === 2 && s1.duration / s1.rate < 90 && s1.duration > 100 && rec.text === `Step 1. ${s1.speech}` && rec.duration <= s1.duration / s1.rate   // v4.3: + 3 points (82 s at 2x)
    && JSON.stringify(cues.slice(4)) === JSON.stringify(['Next, check the caulking inside', 'Along the left side wall', 'Along the front panel', 'Along the right side wall', 'Along the back panel', 'Around the gauge box',
      'In the filter section', 'From below', 'Then the same joints', 'Every caulked joint'])
    && fin('Every caulked joint') > gj[5][7] && Math.abs(fbE[0][6] - fin('Along the left side wall') - 0.4) < 0.05
    && /smooth and properly applied, dry, free of scalps and visible irregularities, and continuous over the whole required edge/.test(s1.speech) && /top, vertical and bottom edges/.test(s1.text),
    `step 1 at 2x (Step.rate ${s1.rate}): ${s1.duration.toFixed(1)} s of animation in ${(s1.duration / s1.rate).toFixed(1)} s (v4.1: 69.9 s), nothing skipped; the natural voice (${rec.duration.toFixed(1)} s) at its normal speed, each sentence cued where its joints are drawn, the criteria last`);
  // 2 step 15 label under the insert; step 16 gland; step 20 every screw driven by the drill
  const k15 = T('Prepare the motor leads, insert and lock each terminal'), k16 = T('Fit the connector hood and mate the female connector');
  const k20 = T('Fasten the bellmouth plate and turn the unit upright'), s20 = A.steps[k20];
  const gchk = A.steps[k16].checks.find((c) => /M25 cable gland vs female connector hood/.test(c.what));
  check(A.steps[k15].camera.callout === 'below' && CJ.gland && Math.abs(CJ.gland.scale - 1.25) < 1e-9 && CJ.nodes.gland && CJ.nodes.gland.faces > 1000 && gchk && gchk.clear
    && A.steps[k16].flags.some((f) => /supplied gland model \(file TMAV-06-L25_M20-Gland_Assembly\.stp, body \+ nut\) scaled to M25/.test(f)),   // v4.5: never called M20
    `step 15: the step label is placed under the insert (the leads enter from above); step 16: the M25 cable gland (the supplied gland model × 1.25, ${CJ.nodes.gland && CJ.nodes.gland.faces} faces) screwed into the female connector's entry — clear of its hood (${gchk && gchk.samples} samples)`);
  const plate = A.nodes.filter((n) => n.kind === 'part' && /^Self-Tapping Pan Head Screw/.test(n.name) && n.step === k20);
  const tracks = s20.tracks.tools.filter((t) => t.tool === 'drill');
  const ra = tracks.filter((t) => t.rightAngle);
  const driven = plate.every((n) => {
    const tr = s20.tracks.parts.find((p) => p.node === n.id); const last = tr.keys[tr.keys.length - 1];
    return tracks.some((t) => last[0] >= t.keys[0][0] && last[0] <= t.keys[t.keys.length - 1][0]) && Math.hypot(last[1], last[2], last[3]) < 1e-6;
  });
  const raChk = s20.checks.filter((c) => /^right-angle drill on/.test(c.what)), rest = s20.checks.filter((c) => /bit excluded/.test(c.what));
  const bad = raChk.filter((c) => !c.clear);
  // v4.4: the four right-angle screws in one track (one orientation group per side of access): 4 spins of the chuck and bit
  const raSpins = ra.reduce((n, t) => n + (t.sub && t.sub.bit ? t.sub.bit.length / 2 : 0), 0);
  check(plate.length === 8 && driven && raSpins === 4 && ra.every((t) => t.keys.length >= 8 && t.bit === 'right-angle' && t.sub && t.sub.chuck && t.sub.bit)
    && !/by hand \(no straight access\)|turn in the four screws .* by hand/.test(s20.text) && !/screws beside the back panel and the front angle by hand/.test(s20.speech)
    && /Drive all eight with the cordless drill/.test(s20.text) && raChk.length === 4 && bad.every((c) => Object.keys(c.collisions).join() === 'Bellmouth Support Track') && rest.length >= (bad.length ? 1 : 0) && rest.every((c) => c.clear)
    && s20.flags.some((f) => /RIGHT-ANGLE DRILL ATTACHMENT/.test(f) && /no screw is turned in by hand/.test(f)) && s20.tools.some((t) => /right-angle/.test(t.label))
    && NM.entries[`unit-step-${String(k20 + 1).padStart(2, '0')}`].text === `Step ${k20 + 1}. ${s20.speech}`,
    `step 20: all 8 plate screws are driven home by the cordless drill — 4 with the socket + extension, 4 with the right-angle attachment (slide in, lower, drive, lift, slide out; chuck and bit turn); none by hand; ${4 - bad.length} of 4 right-angle passes clear, ${bad.length} flagged where the CAD flange over the head has no access hole (bit only — head, neck and drill clear)`);

  // 3 in the app: caulk drawing, step 15 label below, gland mesh, right-angle tool, pause badge
  const { page, errors } = await openApp(browser, speechMock() + fakeTracker, { width: 1280, height: 800 }, { tutorial: 'unit' });
  await waitFor(page, () => document.getElementById('loader').style.display === 'none' && window.app.rig && window.app.rig.connector, null, 120000);
  const r = await page.evaluate(async ([k15, k16, k20, sd]) => {
    const a = app, out = {}, wait = (ms) => new Promise((res) => setTimeout(res, ms));
    a.seq.goTo(0); a.seq.speed = 0;
    const set = (k, t) => { a.seq.t = t; a.rig.apply(k, t); };
    const grp = () => [...a.rig.fx.get(0)].find((o) => o.userData.fx && o.userData.fx.type === 'caulk');
    const [m0, m1] = [sd[0], sd[1]];
    set(0, (m0[6] + m0[7]) / 2); let g = grp();
    out.mid = { vis: g.visible, len0: g.userData.seams[0].scale.y / g.userData.seams[0].userData.len, tip: g.userData.seams[0].userData.tip.visible, next: g.userData.seams[1].visible };
    set(0, m1[7] + 0.05); out.after = { l0: g.userData.seams[0].scale.y / g.userData.seams[0].userData.len, l1: g.userData.seams[1].scale.y / g.userData.seams[1].userData.len, op: g.userData.mat.opacity };
    set(0, g.userData.fx.until + 2); out.gone = !g.visible;
    // step 15: label under the insert at its close-ups
    a.seq.goTo(k15); await wait(400);
    const s = a.model.steps[k15], below = [];
    for (const t of s.camera.shots.map((sh) => sh[0] + 0.4)) {
      set(k15, t); a.cameraCtl.focus(k15, { instant: true }); await wait(120);
      a.stepCallout.update(a.viewer.activeCamera(), a.viewer.container.clientWidth, a.viewer.container.clientHeight);
      const lab = a.stepCallout.label.getBoundingClientRect(), dot = a.stepCallout.dot.getBoundingClientRect();
      if (a.stepCallout.el.style.opacity === '0') continue;
      const vr = a.viewer.container.getBoundingClientRect(), dy0 = dot.top + dot.height / 2;
      below.push({ t: +t.toFixed(2), dy: Math.round(lab.top + lab.height / 2 - dy0), fs: getComputedStyle(a.stepCallout.label).fontSize,
        inView: dy0 > vr.top + 10 && dy0 < vr.bottom - 70 });                // the insert in view (not below the bottom edge)
    }
    out.below = below;
    // step 16: the gland in the female connector model
    a.seq.goTo(k16); await wait(400); set(k16, a.model.steps[k16].duration);
    const cp = [...a.rig.fx.get(k16)].find((o) => o.userData.fx && o.userData.fx.type === 'coupler');
    let gland = 0; cp.userData.model.traverse((o) => { if (o.isMesh && /gland/i.test(o.name + (o.parent ? o.parent.name : ''))) gland++; });
    out.gland = gland;
    // step 20: the right-angle tool at work
    a.seq.goTo(k20); await wait(400);
    const st = a.model.steps[k20], trs = st.tracks.tools.filter((t) => t.rightAngle);
    const tr = trs[0], tw = (tr.keys[3][0] + tr.keys[4][0]) / 2; set(k20, tw);
    const D = a.rig.tools.drill, sock = D.nodes['Deep_Socket_9-16in_1-4in_Drive_6pt'];
    out.ra = { vis: D.group.visible, att: !!(D.ra && D.ra.visible), sock: sock ? sock.visible : null, rot: +(1 - Math.abs(D.inner.quaternion.w)).toFixed(3), bitTurn: +D.ra.userData.bit.rotation.y.toFixed(2) };
    const t1 = st.tracks.tools.find((t) => !t.rightAngle); set(k20, (t1.keys[2][0] + t1.keys[3][0]) / 2);
    out.straight = { att: !!(D.ra && D.ra.visible), sock: sock ? sock.visible : null, bit: !!(D.bit && D.bit.visible), ext: +D.inner.position.y.toFixed(4), rot: +(1 - Math.abs(D.inner.quaternion.w)).toFixed(3) };
    // pause badge: PAUSED while paused (any source), a brief RESUMED
    a.seq.goTo(7); a.seq.speed = 1; await wait(300);
    a.togglePlayback('key'); await wait(50);
    const pb = document.getElementById('pause-badge');
    out.badgeP = { shown: !pb.hidden, text: pb.textContent.trim() };
    a.togglePlayback('key'); await wait(50);
    out.badgeR = { shown: !pb.hidden, text: pb.textContent.trim() };
    await wait(1600); out.badgeGone = pb.hidden;
    return out;
  }, [k15, k16, k20, seams]);
  check(r.mid.vis && r.mid.len0 > 0.2 && r.mid.len0 < 0.8 && r.mid.tip && !r.mid.next && r.after.l0 === 1 && r.after.l1 === 1 && r.after.op > 0.9 && r.gone,
    `caulking in the app: a joint grows along its edge (${Math.round(r.mid.len0 * 100)} % drawn, bright bead at its end, the next one not yet shown), stays fully lit and steady once drawn, and every joint is gone after the inspection`);
  const vis15 = r.below.filter((b) => b.inView);
  check(vis15.length >= 4 && vis15.every((b) => b.dy >= 30) && r.below.every((b) => b.fs === '12px'),
    `step 15: at every view with the insert in the picture (${vis15.length} of ${r.below.length}) the label sits under it (${Math.min(...vis15.map((b) => b.dy))}–${Math.max(...vis15.map((b) => b.dy))} px below its dot) — the cable entry above stays clear; text size unchanged (${r.below[0] && r.below[0].fs})${process.env.V42_DEBUG ? JSON.stringify(r.below) : ''}`);
  check(r.gland >= 1 && r.ra.vis && r.ra.att && r.ra.sock === false && r.ra.rot > 0.1 && Math.abs(r.ra.bitTurn) > 0 && !r.straight.att && r.straight.sock === false && r.straight.bit && r.straight.ext > 0.1 && r.straight.rot < 1e-3,   // v4.3: the step-18 bit, no socket
    `in the app: the gland is part of the female connector model; step 20 shows the right-angle adapter (bit turning, socket hidden, drill turned across the work) and, v4.3, the straight drill with the 1/4 in hex bit (no socket) on its bit holder extension for the other screws`);
  check(r.badgeP.shown && /Paused/i.test(r.badgeP.text) && r.badgeR.shown && /Resumed/i.test(r.badgeR.text) && r.badgeGone,
    'subtle PAUSED badge over the view while a step is paused (every source), a short RESUMED when it plays on');
  check(errors.length === 0, `no page errors ${errors.length ? JSON.stringify(errors.slice(0, 3)) : ''}`);
  await page.close();

  // 4 ✋ open palm shown to the camera (fingers up), either hand, < 1 s, once per presentation, re-armed after the hand leaves
  const { page: gp, errors: gerr } = await openApp(browser, speechMock() + fakeTracker, { width: 1000, height: 700 }, { tutorial: 'unit' });
  await waitFor(gp, () => window.app && window.app.gestures, null, 120000);
  const raised = { 'raised open hand (right)': [hand('right_hands.jpg', { rot: 180 }), 'palm'], 'raised open hand (left)': [hand('right_hands.jpg', { rot: 180, mirror: true }), 'palm'],
    'raised, leaning 30°': [hand('right_hands.jpg', { rot: 150 }), 'palm'], 'raised, leaning 70° (sideways)': [hand('right_hands.jpg', { rot: 250 }), 'none'],
    'open hand hanging down': [hand('right_hands.jpg'), 'none'], 'palm to the camera, edge-on': [palmHand('right_hands.jpg', [1, 0, 0]), 'none'],
    'fist': [hand('fist.jpg'), 'none'], 'victory': [hand('victory.jpg'), 'none'], 'palm up (v2.9) still': [palmHand('right_hands.jpg', [0, -1, 0]), 'palm'],
    'thumbs up unchanged': [hand('thumb_up.jpg'), 'up'], 'point unchanged': [hand('pointing_up.jpg'), 'point'] };
  const g = await gp.evaluate(async (cases) => {
    const { classifyGesture } = await import('./js/gesture/GestureClassifier.js');
    const { GestureTrigger } = await import('./js/gesture/GestureTrigger.js');
    const cls = {};
    for (const [k, [h, want]] of Object.entries(cases)) {
      const x = classifyGesture(h.landmarks, h.world, { aspect: h.w / h.h, hand: h.label }), b = classifyGesture(h.landmarks, h.world, { aspect: h.w / h.h, hand: h.label === 'Right' ? 'Left' : 'Right' });
      cls[k] = { got: x.gesture, want, swapped: b.gesture, reason: x.reason };
    }
    const sim = (hz) => {
      const Q = new GestureTrigger(); let t = 0; const f = []; const dt = 1000 / hz;
      const feed = (o, n) => { for (let i = 0; i < n; i++) { t += dt; const r = Q.update(o, t, 1); if (r.fire) f.push([r.fire, t]); } };
      feed(null, 10); const t0 = t; feed('palm', Math.round(3 * hz)); const held = f.length, lat = f.length ? Math.round(f[0][1] - t0) : null;
      feed(null, Math.round(0.3 * hz)); feed('palm', Math.round(1 * hz)); const drop = f.length;       // 0.3 s landmark loss while held
      feed(null, Math.round(0.8 * hz)); feed('palm', Math.round(1 * hz)); const again = f.length;     // the hand left: re-armed
      return { held, lat, drop, again };
    };
    return { cls, s30: sim(30), s15: sim(15), s8: sim(8) };
  }, raised);
  const gb2 = Object.entries(g.cls).filter(([, v]) => v.got !== v.want);
  const swapBad = Object.entries(g.cls).filter(([k, v]) => /raised/.test(k) && v.want === 'palm' && v.swapped !== 'palm');
  check(gb2.length === 0 && swapBad.length === 0, `✋ open palm (v4.2) on real landmarks: the raised open hand (fingers up, palm to the camera) is ✋ with either hand and a swapped left / right label, leaning up to 30°; sideways, hanging, edge-on, fist and victory are not; palm up, 👍 and ☝ unchanged ${gb2.map(([k, v]) => `${k}: ${v.got} (${v.reason})`).join('; ')}`);
  const okSim = (s) => s.held === 1 && s.lat <= 700 && s.drop === 1 && s.again === 2;
  check(okSim(g.s30) && okSim(g.s15) && okSim(g.s8),
    `✋ trigger: fires in ${g.s30.lat} / ${g.s15.lat} / ${g.s8.lat} ms at 30 / 15 / 8 Hz (< 1 s), once for a palm held 3 s, not again after a 0.3 s loss of the landmarks, again only after the hand has left`);
  check(gerr.length === 0, `no page errors (gestures) ${gerr.length ? JSON.stringify(gerr.slice(0, 3)) : ''}`);
  await gp.close();

  // 5 production: ✋ (or Pause) pauses the step (v4.5: the timers keep counting); ✋ again asks for the pause reason, then resumes
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(pinProfile('high')); await ctx.addInitScript(pinTutorial('unit')); await ctx.addInitScript(speechMock()); await ctx.addInitScript(RUN_CLOCK); await ctx.addInitScript(fakeTracker);
  const pg = await ctx.newPage(); const perr = []; pg.on('pageerror', (e) => perr.push(e.message));
  await pg.goto(`${BASE}/?mode=production`);
  await waitFor(pg, () => window.app && app.productionSession && document.getElementById('loader').style.display === 'none', null, 120000);
  await pg.evaluate(() => { document.querySelector('#prod-bar [data-act="start"]').click(); });
  await waitFor(pg, () => app.productionSession.state === 'running' && app.seq.pos === 0, null, 20000);
  const P0 = await pg.evaluate(() => { const P = app.productionSession; for (let k = 0; k < 20; k++) { window.__T += 1000; P.tick(); } return { e: P.elapsed, left: P.planned - P.stepClock }; });
  await pg.evaluate(() => app.gestures.enable());
  await waitFor(pg, () => app.gestures.status.phase === 'on', null, 20000);
  const RAISED = [hand('right_hands.jpg', { rot: 180 })];
  await pg.evaluate((h) => { window.__fakeHands = h; }, RAISED);
  const pz = await waitFor(pg, () => app.seq.paused, null, 20000);
  await pg.evaluate(() => { window.__fakeHands = []; });
  const P1 = await pg.evaluate(() => {
    const P = app.productionSession, e0 = P.elapsed, l0 = P.planned - P.stepClock, s0 = P.stepElapsed;
    for (let k = 0; k < 30; k++) { window.__T += 1000; P.tick(); }
    const bar = document.getElementById('prod-bar');
    return { e0, e1: P.elapsed, l0, l1: P.planned - P.stepClock, s0, s1: P.stepElapsed, paused: P.paused, cls: bar.classList.contains('is-paused'), txt: bar.innerText.replace(/\s+/g, ' '),
      open: !!app.runs.run.production_pause_open, toast: document.getElementById('gesture-toast').textContent };
  });
  await waitFor(pg, () => app.gestures.trigger.state === 'ready', null, 20000);
  // v4.5: ✋ again (left hand) asks WHY the process was paused before it resumes — nothing moves until a reason is confirmed
  await pg.evaluate((h) => { window.__fakeHands = h; }, [hand('right_hands.jpg', { rot: 180, mirror: true })]);
  const asked = await waitFor(pg, () => document.getElementById('pause-reason').open, null, 20000);
  await pg.evaluate(() => { window.__fakeHands = []; });
  const P2 = await pg.evaluate(async () => {
    const P = app.productionSession, d = document.getElementById('pause-reason'), out = { stillPaused: app.seq.paused, okDisabled: d.querySelector('[data-r="ok"]').disabled };
    out.labels = [...d.querySelectorAll('.pr-opt')].map((x) => x.textContent.trim()); out.q = d.querySelector('[data-r="q"]').textContent;
    d.querySelector('input[value="part_problem"]').click(); d.querySelector('[data-r="ok"]').click();
    await new Promise((r) => setTimeout(r, 100));
    const e0 = P.elapsed;
    for (let k = 0; k < 5; k++) { window.__T += 1000; P.tick(); }
    const ev = app.runs.run.pause_events || [];
    return { ...out, e0, e1: P.elapsed, paused: app.seq.paused, ev: ev[ev.length - 1], open: app.runs.run.production_pause_open, closed: !d.open };
  });
  if (process.env.V42_DEBUG) console.log(JSON.stringify({ pz, P1, P2 }));
  check(pz && P1.paused && P1.cls && /Paused/i.test(P1.txt) && /timers running/i.test(P1.txt) && Math.abs(P1.e1 - P1.e0 - 30) < 0.01 && Math.abs(P1.s1 - P1.s0 - 30) < 0.01 && Math.abs(P1.l1 - P1.l0) < 0.01 && P1.open && /PAUSED/.test(P1.toast),
    `production: ✋ (right hand) pauses the step — v4.5: over 30 s of pause the step timer (${Math.round(P1.s0)} → ${Math.round(P1.s1)} s) and the session timer keep counting, the step keeps its ${Math.round(P1.l0)} s of planned playback; the bar shows "Paused · timers running"`);
  check(asked && P2.stillPaused && P2.okDisabled && P2.q === 'Why was the assembly process paused?' && JSON.stringify(P2.labels) === JSON.stringify(['Problem with a part', 'Hardware missing', 'QC inspection'])
    && P2.closed && !P2.paused && P2.e1 - P2.e0 > 4.9 && P2.ev && P2.ev.reason === 'part_problem' && P2.ev.duration_sec >= 29.5 && P2.ev.step_number === 1 && P2.ev.session_id && P2.open === null,
    `production: ✋ again (left hand) asks "Why was the assembly process paused?" (3 reasons, nothing resumes before one is confirmed); then it resumes and the pause event is stored (${P2.ev && P2.ev.reason_label}, ${P2.ev && P2.ev.duration_sec} s, step ${P2.ev && P2.ev.step_number})`);
  check(perr.length === 0, `no page errors (production) ${perr.length ? JSON.stringify(perr.slice(0, 3)) : ''}`);
  await ctx.close();

  // 6 AR (WebXR under IWER: an emulated device, not a real phone): surface detection, preview, confirm, anchors, rotate, reset
  const ip = await iwerPage(browser, { tutorial: 'unit', viewport: { width: 412, height: 860 } });
  if (!ip) { console.log('  – AR skipped: run `npm install` to get iwer and @iwer/sem (devDependencies)'); return; }
  const { page: ap, errors: aerr } = ip;
  await ap.waitForFunction(() => document.getElementById('loader').style.display === 'none', null, { timeout: 120000 });
  await ap.evaluate(() => { window.__arStatus = []; document.getElementById('ar-overlay').addEventListener('ar-status', (e) => window.__arStatus.push(e.detail.phase)); });
  await ap.evaluate(() => app.seq.goTo(16));
  await ap.evaluate(() => window.xrDevice.quaternion.set(-0.5, 0, 0, 0.866));
  await ap.click('#btn-ar');
  await waitFor(ap, () => app.xr && app.xr.reticle.visible && app.xr.valid, null, 20000);
  await ap.waitForTimeout(300);
  const x0 = await ap.evaluate(() => {
    const X = app.xr, $ = (id) => document.getElementById(id), b = X.preview.userData.box.scale, ms = app.viewer.modelSize;
    return { feat: X.features, preview: X.preview.visible, box: [b.x, b.y, b.z].map((v, i) => Math.abs(v - [ms.x, ms.y, ms.z][i]) < 1e-6).every(Boolean), place: !$('ar-place').hidden,
      hint: $('ar-hint').textContent, phase: $('ar-hint').dataset.phase, stage: app.viewer.stage.visible, at: X.preview.position.toArray() };
  });
  await ap.evaluate(() => document.getElementById('ar-place').click());   // DOM overlay control (the emulated headset has no DOM overlay)
  await waitFor(ap, () => !app.xr.placing, null, 10000);
  const anch = await waitFor(ap, () => !!app.xr.anchor, null, 8000);
  await ap.waitForTimeout(300);
  const x1 = await ap.evaluate(async () => {
    const X = app.xr, st = app.viewer.stage, $ = (id) => document.getElementById(id), wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const yaw = () => new THREE_E().setFromQuaternion(st.quaternion, 'YXZ').y;
    function THREE_E() { return new (st.rotation.constructor)(); }
    const o = { placed: !X.placing && st.visible, pos: st.position.toArray(), prevAt: null, status: $('ar-status').textContent, rot: !$('ar-rotate').hidden, reset: !$('ar-reset').hidden, place: $('ar-place').hidden };
    const y0 = yaw(); X.rotateBy(45); await wait(100); o.turn = +((yaw() - y0) * 180 / Math.PI).toFixed(1);
    X.setScale(0.5); X.user.pos.x += 0.4; X.rotateBy(30); await wait(100);
    X.reset(); await wait(150);
    o.afterReset = { scale: st.scale.x, back: X.user.pos.distanceTo(X.placedAt.pos) < 1e-6 };
    X.reposition(); await wait(100);
    o.repl = { placing: X.placing, anchor: X.anchor, stage: st.visible };
    return o;
  });
  const phases = await ap.evaluate(() => [...new Set(window.__arStatus)]);
  await ap.evaluate(() => app.xr.end());
  await waitFor(ap, () => !app.inAR, null, 10000);
  const dlg = await ap.evaluate(() => { document.getElementById('btn-ar') && null; return { session: app.arSession }; });
  check(x0.feat.hitTest && x0.feat.planeDetection !== undefined && x0.feat.anchors !== undefined && x0.preview && x0.box && x0.place && x0.phase === 'surface' && /Surface found/.test(x0.hint) && !x0.stage,
    `AR (IWER emulation): the floor is found automatically (hit-test against planes; session features reported as enabled — plane detection ${x0.feat.planeDetection}, anchors ${x0.feat.anchors}); a level surface shows the PREVIEW (the assembly's bounding box at real size + footprint) and "Place here" before anything is placed`);
  check(x1.placed && anch && /anchored/.test(x1.status) && x1.rot && x1.reset && x1.place && Math.abs(x1.turn - 45) < 0.5 && x1.afterReset.scale === 1 && x1.afterReset.back
    && x1.repl.placing && x1.repl.anchor === null && !x1.repl.stage && phases.includes('surface') && phases.includes('placed') && dlg.session && dlg.session.anchored,
    `AR: Place here confirms (bounding-box bottom centre on the surface, 1:1, facing the user), an XRAnchor holds it ("${x1.status}"); ⟳ turns 45° (${x1.turn}°), ↺ Reset undoes move, turn and scale (1:1 on the confirmed spot), Reposition drops the anchor and previews again; status phases ${phases.join(' → ')}`);
  // Quick Look (iPhone / iPad): the generated USDZ asks ARKit for horizontal plane anchoring
  const usd = await ap.evaluate(async () => {
    const url = await app.quickLook.prepare(() => {}, { pos: 16 });
    const buf = new Uint8Array(await (await fetch(url)).arrayBuffer());
    const txt = new TextDecoder('latin1').decode(buf);
    return { anch: /preliminary:anchoring:type = "plane"/.test(txt), align: /preliminary:planeAnchoring:alignment = "horizontal"/.test(txt), size: buf.length };
  });
  check(usd.anch && usd.align && usd.size > 10000, `AR Quick Look: the step's USDZ (${(usd.size / 1e6).toFixed(1)} MB) carries ARKit plane anchoring (type plane, alignment horizontal) — ARKit finds the floor or a table itself; real-device behaviour needs an iPhone / iPad`);
  check(aerr.length === 0, `no page errors (AR) ${aerr.length ? JSON.stringify(aerr.slice(0, 3)) : ''}`);
  await ap.close();
}

/** v4.3: parts kit (turntable, labels, AR, Quick Look), step 1 filter-section caulking, M25 gland, step 20 with the step-18 bit and
 *  a compact right-angle adapter, production START lock, post-assembly verification on the dashboard (checklist, validator). */
async function testV43(browser) {
  console.log('\n[23] v4.3 parts kit turntable + labels + AR, filter-section caulking, M25 gland, step 20 step-18 bit, production START lock, post-assembly verification');
  const ROOT = path.join(__dirname, '..');
  const A = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/unit/assembly.json'), 'utf8'));
  const H = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/unit/hardware.json'), 'utf8'));
  const WA = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/workarea/workarea.json'), 'utf8'));
  const NM = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/narration/manifest.json'), 'utf8'));
  const T = (title) => A.steps.findIndex((x) => x.title === title);
  const key = (k) => `unit-step-${String(k + 1).padStart(2, '0')}`;

  // 1 step 1: the filter-section joints of newCaulking1-4 (11 more, each drawn once), three new inspection points, voice in sync
  const s1 = A.steps[0], ck = s1.tracks.fx.find((f) => f.type === 'caulk'), seams = ck ? ck.seams : [];
  const near = (a, b, e = 0.0006) => Math.abs(a - b) < e;
  const lvl = (y) => seams.filter((q) => near(q[1], y) && near(q[4], y));
  const R = 0.003, top = lvl(-0.1987 + R), bot = lvl(-0.2575 - R), bell = lvl(-0.1424 - R), leg = lvl(-0.2838 - R);
  const sideOf = (q) => (near(q[2], q[5]) ? (q[2] > 0 ? 'R' : 'L') : 'B');
  const sides = (L) => L.map(sideOf).sort().join('');
  const keep = (s1.camera.inspect || []).find((w) => w.keep).keep.map((id) => A.nodes.find((n) => n.id === id).name);
  const cues = s1.speechCues.map((c) => c[0]);
  const cs = NM.entries['unit-step-01'].cueStarts;
  const inSync = cs.every((c) => { const q = s1.speechCues.find((x) => c[0].startsWith(x[0])); return q && Math.abs(c[1] - q[1] / (s1.rate || 1) - 0) < 3; });
  check(seams.length === 21 && new Set(seams.map((q) => q.slice(0, 6).join())).size === 21 && sides(top) === 'BLR' && sides(bot) === 'BLR' && sides(bell) === 'BLR' && sides(leg) === 'LR'
    && ['Filter Element Track', 'Bellmouth Support Track', 'Track Mount Leg', 'Track Mount Leg (1)'].every((n) => keep.includes(n))
    && ['In the filter section', 'From below', 'Then the same joints'].every((c) => cues.includes(c)) && cues.indexOf('In the filter section') < cues.indexOf('Every caulked joint')
    && /filter element track/.test(s1.text) && /bellmouth support track/.test(s1.text) && /track mount legs/.test(s1.text) && s1.rate === 2
    && ['In the filter section', 'From below', 'Then the same joints'].every((c) => cs.some((x) => x[0].startsWith(c))),
    `step 1 caulking (newCaulking1-4): ${seams.length} joints, each drawn once — + the Filter Element Track's top and bottom edges and the Bellmouth Support Track's bottom edges on both side walls and the back panel (3 × 3) and the Track Mount Leg on each side wall (2); the tracks stay solid; three new points (through the filter opening, from below right, from below left) with their sentences recorded in the natural voice (2x kept)`);

  // 2 M25 cable gland (step 16 / 14): names, BOM, hardware, narration, the model scaled 25/20 about its seat
  const body = A.nodes.find((n) => n.name === 'M25 Cable Gland Body'), nut = A.nodes.find((n) => n.name === 'M25 Cable Gland Nut');
  const rows = [...A.bom, ...(A.partsList || [])].filter((r) => /Gland/.test(r.name));
  const hwB = H.items.find((i) => i.id === 'm25-gland-body'), hwN = H.items.find((i) => i.id === 'm25-gland-nut');
  const k14 = T('Fit the connector hood and cut back the outer jacket'), k16 = T('Fit the connector hood and mate the female connector');
  const visible = JSON.stringify([A.bom, A.partsList, A.steps.map((s) => [s.text, s.speech, s.hardware, s.tools]), H.items.map((i) => [i.name, i.spec]), WA.stations], (k, v) => (k === 'cadSource' ? undefined : v));
  check(!!body && !!nut && body.cadSource === 'M20 Cable Gland Body' && nut.cadSource === 'M20 Cable Gland Nut' && /^M25/.test(body.label) && rows.length >= 2 && rows.every((r) => /^M25/.test(r.name) && !/M20/.test(r.label || ''))
    && !/M20 Cable Gland|M20 cable gland|m20-gland/.test(visible) && hwB && hwN && hwB.name === 'M25 cable gland body' && hwB.purchasing && hwB.purchasing.supplier === 'NEDCO' && hwB.purchasing.erpStock === 'CS-840'
    && hwB.relatedSteps.join() === '14,16' && /M25 cable gland/.test(A.steps[k16].text) && /M25 cable gland/.test(A.steps[k16].speech) && /M25 cable gland/.test(A.steps[k14].text)
    && NM.entries[key(k16)].text === `Step ${k16 + 1}. ${A.steps[k16].speech}` && NM.entries[key(k14)].text === `Step ${k14 + 1}. ${A.steps[k14].speech}`
    && Math.abs((body.bboxMax[0] - body.bboxMin[0]) - 0.03375) < 0.0002 && Math.abs(body.bboxMin[1] - (-0.117 - 1.25 * 0.009)) < 0.0003 && A.steps[k14].flags.some((f) => /v4\.3.*M25/.test(f)),
    `M25 cable gland (step 16): body and nut renamed M25 in the model, BOM, labels, step texts, voice and hardware (CAD names kept as cadSource; no "M20 cable gland" left in what the operator sees); purchasing as instructed — the gland's supplied record (NEDCO #49, CS-840); the 3D gland scaled 25/20 about its seat on the hood (body ${((body.bboxMax[0] - body.bboxMin[0]) * 1000).toFixed(2)} mm across)`);

  // 3 step 20: the step-18 tool (drill + 1/4 in hex bit) on a bit holder extension and a compact right-angle adapter — no 3/8 socket
  const k18 = T('Assemble the inlet bellmouth on its mounting plate'), k20 = T('Fasten the bellmouth plate and turn the unit upright');
  const s20 = A.steps[k20], d18 = A.steps[k18].tracks.tools.find((t) => t.tool === 'drill');
  const st = s20.tracks.tools.find((t) => t.tool === 'drill' && !t.rightAngle), ras = s20.tracks.tools.filter((t) => t.rightAngle);
  const bad20 = s20.checks.filter((c) => !c.clear);
  check(st && d18 && st.bit === 'placeholder-hex' && d18.bit === 'placeholder-hex' && st.socketAF === d18.socketAF && Math.abs(st.socketAF - 6.35) < 1e-6 && st.extension > 0.05
    && ras.reduce((n, t) => n + (t.sub && t.sub.bit ? t.sub.bit.length / 2 : 0), 0) === 4 && ras.every((t) => t.rightAngle.head[0] <= 0.0225 && t.rightAngle.neckR <= 0.0105 && Math.abs(t.rightAngle.bitAF - 0.00635) < 1e-9)
    && !/3\/8 in socket|socket/.test(s20.text) && /1\/4 in hex bit of step 18/.test(s20.text) && /compact right-angle adapter/.test(s20.text) && /quarter inch hex bit/.test(s20.speech)
    && s20.tools.every((t) => !/socket/.test(t.label)) && /1\/4 in hex bit/.test(s20.tools[0].label) && /compact right-angle adapter/.test(s20.tools[0].label)
    && s20.checks.filter((c) => /^drill on /.test(c.what)).every((c) => c.clear) && s20.checks.filter((c) => /bit excluded/.test(c.what)).every((c) => c.clear)
    && bad20.every((c) => Object.keys(c.collisions).every((n) => n === 'Bellmouth Support Track')) && NM.entries[key(k20)].text === `Step ${k20 + 1}. ${s20.speech}`,
    `step 20: the oversized tools are gone — the four middle screws with the step-18 drill and 1/4 in hex bit (${st && st.socketAF} mm, same as step 18) on a ${st && (st.extension / 0.0254).toFixed(0)} in bit holder extension, the four blocked screws with the same bit in a compact right-angle adapter (head ${ras[0] && ras[0].rightAngle.head.map((v) => v * 1000).join(' × ')} mm, neck Ø${ras[0] && ras[0].rightAngle.neckR * 2000} mm); drill, head, neck and body clear (only the bit through the CAD's support-track flange, flagged); text, tools and voice updated`);

  // 4 parts kit: the exploded kit turns about a central vertical axis, labelled, non-overlapping; identity on the steps; Quick Look
  const { page, errors } = await openApp(browser, speechMock(), { width: 1500, height: 860 }, { tutorial: 'unit' });
  await waitFor(page, () => document.getElementById('loader').style.display === 'none' && !!window.app.kitView, null, 120000);
  const kit = await page.evaluate(async () => {
    const a = app, K = a.kitView, wait = (ms) => new Promise((r) => setTimeout(r, ms));
    a.seq.goTo(-1, { animate: false }); await wait(1600);
    const out = { samples: [], overlaps: 0, texts: null };
    const fb = a.loaded.objects.get(a.model.partsUnder([...a.model.nodes.values()].find((n) => n.name === 'HepaFilter').id)[0]);
    const THREE = await import('three'); const box = new THREE.Box3();
    let prev = K.angle;
    for (let i = 0; i < 8; i++) {
      await wait(450);
      const r = K.rects(); out.texts = r.map((x) => x.text).sort();
      for (let p = 0; p < r.length; p++) for (let q = p + 1; q < r.length; q++) {
        const A1 = r[p], B1 = r[q]; if (A1.x < B1.x + B1.w && B1.x < A1.x + A1.w && A1.y < B1.y + B1.h && B1.y < A1.y + A1.h) out.overlaps++;
      }
      box.setFromObject(fb);
      out.samples.push({ a: +K.angle.toFixed(3), d: +(((K.angle - prev) + 2 * Math.PI) % (2 * Math.PI)).toFixed(3), y: +box.min.y.toFixed(5), n: r.length,
        lines: [...document.querySelectorAll('.kit-label .callout-line')].filter((l) => parseFloat(l.style.width) > 5).length });
      prev = K.angle;
    }
    out.turnAxis = a.viewer.turn.quaternion.toArray().map((v) => +v.toFixed(4));
    out.pivotY = K.pivot.y;
    a.viewer.controls.dispatchEvent({ type: 'start' }); const h0 = K.angle; await wait(500); out.heldDelta = Math.abs(K.angle - h0); a.viewer.controls.dispatchEvent({ type: 'end' });
    const ql = await a.quickLook.prepare(() => {}, { pos: -1 });
    const buf = new Uint8Array(await (await fetch(ql)).arrayBuffer()); const txt = new TextDecoder('latin1').decode(buf);
    out.ql = { info: a.quickLook.info, anim: /timeSamples/.test(txt), orient: /xformOp:orient\.timeSamples/.test(txt), labels: (txt.match(/kitLabel_/g) || []).length, size: buf.length };
    a.seq.goTo(0); await wait(400);
    out.step = { active: K.active, q: a.viewer.turn.quaternion.toArray(), p: a.viewer.turn.position.toArray(), labels: [...document.querySelectorAll('.kit-label')].every((e) => e.style.opacity === '0') };
    return out;
  });
  const dA = kit.samples.slice(1).map((s) => s.d);
  check(kit.texts && kit.texts.join() === 'Fibre Bed Filter,Motorized Impeller,Stage Filter 1,Stage Filter 2' && kit.overlaps === 0 && kit.samples.every((s) => s.n === 4 && s.lines === 4)
    && dA.every((d) => d > 0.15 && d < 1.2) && Math.abs(kit.turnAxis[0]) < 1e-4 && Math.abs(kit.turnAxis[2]) < 1e-4 && kit.pivotY === 0
    && kit.samples.every((s) => Math.abs(s.y - kit.samples[0].y) < 1e-6) && kit.heldDelta < 1e-6,
    `parts kit: the exploded kit turns about its central vertical axis (${(dA.reduce((s, d) => s + d, 0) / dA.length / 0.45 * 180 / Math.PI).toFixed(0)}°/s sampled — v4.4: 34°/s; heights unchanged; it waits while the user orbits); 4 labels with leaders — ${kit.texts && kit.texts.join(', ')} — never overlapping in ${kit.samples.length} samples while it turns${kit.overlaps || kit.heldDelta > 1e-6 ? ` [overlaps ${kit.overlaps}, held ${kit.heldDelta}, d ${dA.map((d) => d.toFixed(2))}]` : ''}`);
  check(kit.ql.info && kit.ql.info.kit && Math.abs(kit.ql.info.kit.period - 34.79) < 0.05 && kit.ql.info.kit.samples === Math.round(kit.ql.info.kit.period * 10) + 1 && kit.ql.info.kit.labels === 4 && kit.ql.anim && kit.ql.orient && kit.ql.labels >= 4
    && !kit.step.active && kit.step.q.join() === '0,0,0,1' && kit.step.p.join() === '0,0,0' && kit.step.labels,
    `parts kit in AR Quick Look (iPhone / iPad): the USDZ (${(kit.ql.size / 1e6).toFixed(1)} MB) turns the kit and presents its four isometric sides in a ${kit.ql.info && kit.ql.info.kit ? kit.ql.info.kit.period.toFixed(1) : '?'} s loop (${kit.ql.info && kit.ql.info.kit ? kit.ql.info.kit.samples : '?'} orientation samples, v4.4) with 4 label boards readable from both sides; the steps never turn (turntable identity, labels hidden)`);
  check(errors.length === 0, `no page errors (kit) ${errors.length ? JSON.stringify(errors.slice(0, 3)) : ''}`);
  await page.close();

  // 5 parts kit and manual rotation in WebXR AR (IWER emulation): labels in the overlay, the kit turns under the anchored stage
  const ip = await iwerPage(browser, { tutorial: 'unit', viewport: { width: 412, height: 860 } });
  if (!ip) console.log('  – AR skipped: run `npm install` to get iwer and @iwer/sem (devDependencies)');
  else {
    const { page: ap, errors: aerr } = ip;
    await ap.waitForFunction(() => document.getElementById('loader').style.display === 'none', null, { timeout: 120000 });
    await ap.evaluate(() => app.seq.goTo(-1, { animate: false }));
    await ap.evaluate(() => window.xrDevice.quaternion.set(-0.5, 0, 0, 0.866));
    await ap.click('#btn-ar');
    await waitFor(ap, () => app.xr && app.xr.reticle.visible && app.xr.valid, null, 20000);
    await ap.evaluate(() => document.getElementById('ar-place').click());
    await waitFor(ap, () => !app.xr.placing, null, 10000);
    await waitFor(ap, () => !!app.xr.anchor, null, 8000);
    const x = await ap.evaluate(async () => {
      const a = app, st = a.viewer.stage, K = a.kitView, wait = (ms) => new Promise((r) => setTimeout(r, ms));
      await wait(500);
      const s0 = st.matrixWorld.toArray(), a0 = K.angle; await wait(1200);
      const s1 = st.matrixWorld.toArray(), a1 = K.angle;
      const inOverlay = !!document.querySelector('#ar-overlay #callout-layer .kit-label');
      const shown = [...document.querySelectorAll('.kit-label')].filter((e) => e.style.opacity === '1').length;
      const drift = Math.max(...s0.map((v, i) => Math.abs(v - s1[i])));
      // manual rotation in a step: about the vertical through the anchor point, no vertical displacement
      a.seq.goTo(10); await wait(300);
      const p0 = st.position.clone(), y0 = st.position.y; a.xr.rotateBy(45); await wait(150);
      const p1 = st.position.clone(); const e = new (st.rotation.constructor)().setFromQuaternion(st.quaternion, 'YXZ');
      return { inOverlay, shown, drift, turned: ((a1 - a0) + 2 * Math.PI) % (2 * Math.PI), moved: p0.distanceTo(p1), dy: Math.abs(p1.y - y0), tilt: Math.abs(e.x) + Math.abs(e.z), rot: !document.getElementById('ar-rotate').hidden };
    });
    await ap.evaluate(() => app.xr.end());
    check(x.inOverlay && x.shown === 4 && x.turned > 0.3 && x.drift < 1e-6 && x.rot && x.moved < 1e-6 && x.dy < 1e-9 && x.tilt < 1e-6,
      `AR (IWER emulation — real iOS / Android devices not tested here): the parts kit opens in WebXR with its 4 labels in the AR overlay and keeps turning (${(x.turned * 180 / Math.PI).toFixed(0)}° in 1.2 s) while the anchored stage does not move (${x.drift.toExponential(1)}); ⟳ in a step turns the unit about the vertical through its anchor point (no vertical displacement, no tilt)`);
    check(aerr.length === 0, `no page errors (AR kit) ${aerr.length ? JSON.stringify(aerr.slice(0, 3)) : ''}`);
    await ap.close();
  }

  // 6 production: START is mandatory — every input is locked before it; one session per Start; training is not locked
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(pinProfile('high')); await ctx.addInitScript(pinTutorial('unit')); await ctx.addInitScript(speechMock()); await ctx.addInitScript(RUN_CLOCK);
  const pg = await ctx.newPage(); const perr = []; pg.on('pageerror', (e) => perr.push(e.message));
  await pg.goto(`${BASE}/?mode=production#step=5`);
  await waitFor(pg, () => window.app && app.productionSession && app.productionSession.gateReady && document.getElementById('loader').style.display === 'none', null, 120000);
  const L = await pg.evaluate(async () => {
    const a = app, P = a.productionSession, $ = (id) => document.getElementById(id), wait = (ms) => new Promise((r) => setTimeout(r, ms)), out = {};
    out.pos0 = a.seq.pos; out.dis = ['btn-next', 'btn-prev', 'ar-next', 'ar-prev', 'btn-explode'].map((id) => $(id).disabled);
    out.next = a.next('button'); out.key = (document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })), a.seq.pos);
    out.gesture = a.next('gesture'); out.ar = a.next('ar');
    a.bom.dispatchEvent(new CustomEvent('goto-step', { detail: { index: 4 } }));
    $('progress').dispatchEvent(new MouseEvent('click', { clientX: $('progress').getBoundingClientRect().right - 2, bubbles: true }));
    await wait(200); out.after = a.seq.pos; out.run = !!a.runs.run; out.lock = a.state.get('lastNavigation'); out.cls = document.body.classList.contains('prod-locked');
    const btn = document.querySelector('#prod-bar [data-act="start"]'); btn.click(); btn.click(); P.start(); await wait(400);
    const recs = await a.runs.store.all();
    out.started = { pos: a.seq.pos, state: P.state, runs: recs.filter((r) => r.status === 'in_progress').length, next: !$('btn-next').disabled, cls: document.body.classList.contains('prod-locked') };
    out.nav = a.next('button'); await wait(200); out.navPos = a.seq.pos;
    out.t0 = Date.parse(a.runs.run.production_started_at) === window.__T || Math.abs(Date.parse(a.runs.run.production_started_at) - window.__T) < 2000;
    return out;
  });
  check(L.pos0 === -2 && L.dis.every(Boolean) && L.next === false && L.key === -2 && L.gesture === false && L.ar === false && L.after === -2 && !L.run && L.lock && L.lock.locked && L.cls
    && L.started.pos === 0 && L.started.state === 'running' && L.started.runs === 1 && L.started.next && !L.started.cls && L.nav === true && L.navPos === 1 && L.t0,
    `production: before START nothing moves the position — NEXT / PREVIOUS / kit buttons and the AR buttons disabled, NEXT, → key, gesture and AR NEXT refused, the step list, the progress bar and a #step=5 link ignored (the overview stays, no run starts); START (clicked three times) starts ONE session at step 1 with its timer; then navigation works`);

  // 7 post-assembly verification: INCOMPLETE flow (the session finished early) — dashboard checklist, BACK TO ASSEMBLY validator
  const fin = await pg.evaluate(async () => {
    const a = app, P = a.productionSession, wait = (ms) => new Promise((r) => setTimeout(r, ms)), out = {};
    for (let k = 0; k < 12; k++) { window.__T += 15000; P.tick(); }
    document.querySelector('#prod-bar [data-act="finish"]').click(); await wait(150);
    document.querySelector('#prod-bar [data-act="finish"]').click();
    for (let k = 0; k < 300 && P.state === 'saving'; k++) await wait(100);
    out.state = P.state; out.id = P.summary && P.summary.id;
    const rec = await a.runs.store.get(out.id);
    out.v = rec.verification && { required: rec.verification.required, state: rec.verification.state, flow: rec.verification.flow, n: rec.verification.steps.length,
      pend: rec.verification.steps.filter((s) => s.recorded === 'pending').length, session: rec.verification.session.mode };
    out.status = rec.status; out.completed = rec.steps.filter((s) => s.completed_at).length;
    out.bar = document.getElementById('prod-bar').innerText.replace(/\s+/g, ' ');
    out.startDisabled = document.querySelector('#prod-bar [data-act="start"]').disabled;
    out.link = (document.querySelector('#prod-bar [data-act="verify"]') || {}).href || null;
    out.retry = P.start(); out.msg = P.message; out.locked = document.getElementById('btn-next').disabled;
    return out;
  });
  check(fin.state === 'finished' && fin.status === 'incomplete' && fin.v && fin.v.required && fin.v.state === 'pending' && fin.v.flow === 'incomplete' && fin.v.n === 37 && fin.v.pend === 37 - fin.completed
    && fin.v.session === 'production' && fin.startDisabled && /dashboard\.html\?run=/.test(fin.link || '') && fin.retry === false && /not verified yet/.test(fin.msg) && fin.locked,
    `production Finish (early): the unit is saved INCOMPLETE with its verification opened (37 steps, ${fin.v && fin.v.pend} pending); the next unit cannot start (Start disabled, refused with the reason) until it is verified — "Verify unit in Dashboard" opens that unit`);
  const dash = await ctx.newPage(); const derr = []; dash.on('pageerror', (e) => derr.push(e.message));
  await dash.goto(`${BASE}/${fin.link.split('/').pop()}`);
  await waitFor(dash, () => document.querySelectorAll('#sum-body .vchk').length > 0 && !document.getElementById('verify').hidden, null, 60000);
  const d1 = await dash.evaluate(async () => {
    const $ = (id) => document.getElementById(id), wait = (ms) => new Promise((r) => setTimeout(r, ms)), out = {};
    const cbs = [...document.querySelectorAll('#sum-body .vchk')];
    out.col = [...document.querySelectorAll('#sum-table thead th')].map((t) => t.textContent).join('|');
    out.n = cbs.length; out.checked = cbs.filter((c) => c.checked).length; out.state = $('verify-state').textContent; out.btn = $('v-confirm').textContent;
    out.pendingVisible = !$('v-select-pending').hidden; out.checkAllHidden = $('v-check-all').hidden;
    // BACK TO ASSEMBLY without the checklist: blocked, rows highlighted, the reason shown, the page stays
    const href0 = location.href; $('btn-back').click(); await wait(600);
    out.blocked = location.href === href0; out.err = !$('verify-err').hidden && /BACK TO ASSEMBLY is blocked/.test($('verify-err').textContent);
    out.hl = document.querySelectorAll('#sum-body tr.v-err').length;
    // partial selection kept across a refresh; then Select all pending + operator confirmation + problems → BACK saves and leaves
    const first = document.querySelector('#sum-body tr.v-err .vchk'); first.click(); await wait(100);
    document.getElementById('btn-refresh').click(); await wait(900);
    out.kept = document.querySelector(`#sum-body tr[data-step="${first.dataset.step}"] .vchk`).checked && document.querySelectorAll('#sum-body tr.v-err').length === out.hl - 1;
    $('v-select-pending').click(); await wait(100);
    out.hlAfter = document.querySelectorAll('#sum-body tr.v-err').length;
    $('v-notes').value = 'Stopped after step 3: the motor cable was damaged.'; $('v-notes').dispatchEvent(new Event('input', { bubbles: true }));
    $('v-op-name').value = 'Op 7'; $('v-op-name').dispatchEvent(new Event('input', { bubbles: true }));
    $('v-op-ok').click();
    return out;
  });
  const nav = dash.waitForURL(/\?mode=production/, { timeout: 20000 }).then(() => true, () => false);
  await dash.evaluate(() => document.getElementById('btn-back').click());
  const left = await nav;
  const rec1 = await pg.evaluate(async (id) => { const r = await app.runs.store.get(id); return { status: r.status, v: r.verification, done: r.steps.filter((s) => s.completed_at).length, all: (await app.runs.store.all()).length }; }, fin.id);
  check(/Verified/.test(d1.col) && d1.n === 37 && d1.checked === fin.completed && /Verification required/.test(d1.state) && /CONFIRM INCOMPLETE ASSEMBLY/.test(d1.btn) && d1.pendingVisible && d1.checkAllHidden
    && d1.blocked && d1.err && d1.hl === 37 - fin.completed && d1.kept && d1.hlAfter === 0,
    `dashboard (incomplete unit): a "Verified" checkbox column beside the status (completed steps checked, ${37 - fin.completed} pending to confirm); BACK TO ASSEMBLY is BLOCKED while a pending step is unconfirmed — ${d1.hl} rows highlighted, the reason listed, the page kept, the selections kept across a refresh; "Select all pending" confirms them`);
  check(left && rec1.status === 'incomplete' && rec1.v.state === 'confirmed' && rec1.v.result === 'incomplete' && rec1.v.operator.confirmed && rec1.v.operator.name === 'Op 7'
    && /motor cable was damaged/.test(rec1.v.observations) && rec1.done === fin.completed && rec1.v.steps.filter((s) => s.outcome === 'confirmed_pending').length === 37 - fin.completed
    && rec1.v.steps.every((s) => s.recorded === 'completed' || s.outcome === 'confirmed_pending') && !!rec1.v.confirmed_at && rec1.all >= 1,
    `CONFIRM INCOMPLETE ASSEMBLY through BACK TO ASSEMBLY: the verification is saved with the unit (INCOMPLETE, the ${37 - fin.completed} pending steps confirmed as not done — none marked completed — problems, operator, timestamps, session) and the assembly view opens on its initial production screen`);
  await waitFor(dash, () => window.app && app.productionSession && app.productionSession.gateReady, null, 120000);
  const back = await dash.evaluate(() => ({ state: app.productionSession.state, awaiting: app.productionSession.awaiting, pos: app.seq.pos, start: !!document.querySelector('#prod-bar [data-act="start"]:not([disabled])') }));
  check(back.state === 'ready' && back.awaiting === null && back.pos === -2 && back.start,
    'back in the assembly view: a clean production screen (overview, Not started, Start enabled — the verified unit no longer holds the next one)');

  // 8 COMPLETE flow: every step checked by default; an unchecked step needs an observation and makes the unit INCOMPLETE
  const cid = await pg.evaluate(async () => {
    const { newVerification } = await import('./js/runs/verification.js'); const { workflowSteps } = await import('./js/runs/analytics.js');
    const steps = workflowSteps(app.model.steps), t0 = Date.parse('2026-12-14T15:00:00Z');
    const run = { id: 'test-v43-complete', schema: 1, workflow: 'unit', workflow_version: 'test', mode: 'production', unit_serial_number: 'V43-TEST-1', status: 'completed',
      started_at: new Date(t0).toISOString(), completed_at: new Date(t0 + 2600000).toISOString(), open_visit: null,
      steps: steps.map((s, i) => ({ step_number: s.step_number, step_name: s.step_name, active_ms: 70000, idle_ms: 0, visits: 1, first_started_at: new Date(t0 + i * 70000).toISOString(),
        last_ended_at: new Date(t0 + (i + 1) * 70000).toISOString(), completed_at: new Date(t0 + (i + 1) * 70000).toISOString(), interrupted: 0 })),
      production: { target_sec: 2700, elapsed_sec: 2590, paused_sec: 0, started_at: new Date(t0).toISOString(), finished_at: new Date(t0 + 2600000).toISOString(), exceeded: false, completion: 'completed' } };
    run.verification = newVerification(run, steps, { required: true });
    await app.runs.store.put(run);
    return run.id;
  });
  await dash.goto(`${BASE}/dashboard.html?run=${cid}`);
  await waitFor(dash, () => document.querySelectorAll('#sum-body .vchk').length === 37, null, 60000);
  const d2 = await dash.evaluate(async () => {
    const $ = (id) => document.getElementById(id), wait = (ms) => new Promise((r) => setTimeout(r, ms)), out = {};
    const cb = (n) => document.querySelector(`#sum-body .vchk[data-step="${n}"]`);
    out.all = [...document.querySelectorAll('#sum-body .vchk')].every((c) => c.checked); out.btn0 = $('v-confirm').textContent; out.checkAll = !$('v-check-all').hidden;
    cb(5).click(); await wait(100); out.obs = !!document.querySelector('#sum-body tr[data-step="5"] .vobs'); out.btn1 = $('v-confirm').textContent;
    $('v-check-all').click(); await wait(100); out.reset = cb(5).checked;
    cb(5).click(); cb(9).click(); await wait(100);
    $('v-op-ok').click(); $('v-confirm').click(); await wait(500);
    out.blocked = !$('verify-err').hidden && document.querySelectorAll('#sum-body tr.v-err').length === 2;
    for (const n of [5, 9]) { const o = document.querySelector(`#sum-body tr[data-step="${n}"] .vobs`); o.value = `Step ${n}: fastener missing`; o.dispatchEvent(new Event('input', { bubbles: true })); }
    $('v-confirm').click();
    for (let k = 0; k < 40 && !$('verify').classList.contains('is-confirmed'); k++) await wait(100);
    out.done = $('verify-done').textContent; out.state = $('verify-state').textContent;
    out.foot = $('sum-foot').textContent; out.sel = $('sel-unit').selectedOptions[0].textContent;
    return out;
  });
  const rec2 = await pg.evaluate(async (id) => { const r = await app.runs.store.get(id); return { status: r.status, v: r.verification, completed_at: r.completed_at, n: (await app.runs.store.all()).length }; }, cid);
  check(d2.all && /CONFIRM COMPLETE ASSEMBLY/.test(d2.btn0) && d2.checkAll && d2.obs && /CONFIRM INCOMPLETE ASSEMBLY/.test(d2.btn1) && d2.reset && d2.blocked
    && rec2.status === 'incomplete' && rec2.v.original_status === 'completed' && rec2.v.result === 'incomplete' && rec2.v.steps.filter((s) => !s.checked).map((s) => s.step_number).join() === '5,9'
    && rec2.v.steps.filter((s) => s.observation).length === 2 && !!rec2.completed_at && /Verified INCOMPLETE/.test(d2.state) && /INCOMPLETE · verified/.test(d2.foot) && /verified INCOMPLETE/.test(d2.sel) && rec2.n >= 2,
    `dashboard (completed unit): all 37 steps checked by default ("Check all" restores them); unchecking steps 5 and 9 asks for an observation each, turns the button into CONFIRM INCOMPLETE ASSEMBLY and blocks it until written; saved: the unit is now INCOMPLETE (the session's "completed" kept as original_status), observations per step, no record deleted (${rec2.n} records)`);
  check(perr.length === 0 && derr.length === 0, `no page errors (production / dashboard) ${[...perr, ...derr].slice(0, 3).join(' | ')}`);
  await ctx.close();

  // 9 training is not locked and needs no verification
  const { page: tp, errors: terr } = await openApp(browser, speechMock(), { width: 1280, height: 800 }, { tutorial: 'unit' });
  await waitFor(tp, () => document.getElementById('loader').style.display === 'none', null, 120000);
  const tr = await tp.evaluate(async () => { const ok = app.next('button'); await new Promise((r) => setTimeout(r, 200)); return { ok, pos: app.seq.pos, dis: document.getElementById('btn-next').disabled, ps: !!app.productionSession }; });
  check(tr.ok === true && tr.pos === -1 && !tr.dis && !tr.ps && terr.length === 0, 'Unit Installation Training: navigation free from the start (no START, no lock) — unchanged');
  await tp.close();
}

/** v4.4: parts kit (labels on top, the four isometric views, the slower turn), step 20 (extension to the chuck, one orientation
 *  group per side of access), the drill's colour fix, the faster ✋ palm, the compact summary table. */
async function testV44(browser) {
  console.log('\n[24] v4.4 kit labels on top + isometric tour + slower turn, step 20 extension and right-angle moves, drill colour fix, ✋ 0.2 s, compact summary table');
  const ROOT = path.join(__dirname, '..');
  const A = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/unit/assembly.json'), 'utf8'));
  const k20 = A.steps.findIndex((x) => x.title === 'Fasten the bellmouth plate and turn the unit upright'), s20 = A.steps[k20];

  // 1 step 20 data: the right-angle screws in ONE track; inside an orientation group the tool only translates; one turn between groups
  const ra = s20.tracks.tools.filter((t) => t.rightAngle), st = s20.tracks.tools.find((t) => t.tool === 'drill' && !t.rightAngle);
  const tr = ra[0] || { keys: [], sub: {} };
  const qs = tr.keys.map((k) => k.slice(4, 8).map((v) => v.toFixed(5)).join());
  const changes = qs.filter((q, i) => i && q !== qs[i - 1]).length;
  const spins = (tr.sub.bit || []).length / 2;
  const turnDeg = (() => { let m = 0; for (let i = 1; i < tr.keys.length; i++) { const a = tr.keys[i - 1].slice(4, 8), b = tr.keys[i].slice(4, 8); const d = Math.abs(a.reduce((s, v, j) => s + v * b[j], 0)); m = Math.max(m, 2 * Math.acos(Math.min(1, d)) * 180 / Math.PI); } return m; })();
  // the turn happens between two screws only: never while a screw is driven (spin intervals keep one orientation)
  const subT = tr.sub.bit || [], spinIv = []; for (let i = 0; i < subT.length; i += 2) spinIv.push([subT[i][0], subT[i + 1][0]]);
  const qAt = (t) => { const k = tr.keys; let j = 0; while (j < k.length - 1 && k[j + 1][0] <= t) j++; return k[j].slice(4, 8).map((v) => v.toFixed(5)).join(); };
  const steadyWhileDriving = spinIv.every(([a, b]) => qAt(a + 1e-3) === qAt(b - 1e-3));
  const monotonic = ['chuck', 'bit'].every((p) => (tr.sub[p] || []).every((c, i, arr) => !i || c[1] <= arr[i - 1][1] + 1e-9));
  const arrows = s20.tracks.fx.filter((f) => f.type === 'spinArrow' && f.t[0] >= tr.keys[0][0] - 1e-3 && f.t[1] <= tr.keys[tr.keys.length - 1][0] + 1e-3);
  const arrowsSync = arrows.length === spins && spinIv.every(([a, b]) => arrows.some((f) => Math.abs(f.t[0] - a) < 2e-3 && Math.abs(f.t[1] - b) < 2e-3));
  const rest = s20.checks.filter((c) => /bit excluded/.test(c.what)), raPath = s20.checks.filter((c) => /^right-angle drill path/.test(c.what));
  check(ra.length === 1 && tr.common === true && spins === 4 && tr.orientations <= 2 && changes === tr.orientations - 1 && turnDeg <= 45 && steadyWhileDriving && monotonic && arrowsSync
    && rest.length === 1 && rest[0].clear && raPath.length === 1 && Object.keys(raPath[0].collisions).every((n) => n === 'Bellmouth Support Track') && st && st.extension > 0.15,
    `step 20 right-angle moves: the four screws in one track — the drill keeps its working orientation and only TRANSLATES between screws of the same side of access (${tr.orientations} orientation group(s): ${changes} turn of ${turnDeg.toFixed(0)}° about the screw axis, in the open between two screws, never while driving); chuck and bit turn on (never back), the 4 rotation arrows on the 4 drives; head, neck and drill body clear on the whole path (only the bit through the CAD flange, flagged)`);

  const { page, errors } = await openApp(browser, speechMock(), { width: 1500, height: 860 }, { tutorial: 'unit' });
  await waitFor(page, () => document.getElementById('loader').style.display === 'none' && !!window.app.kitView && !!window.app.rig.tools.drill, null, 120000);

  // 2 step 20 in the app: the bit holder extension runs into the chuck — coaxial, no gap — and the adapter of the socket set is not shown
  const ex = await page.evaluate(async (k20) => {
    const a = app, wait = (ms) => new Promise((r) => setTimeout(r, ms));
    a.seq.goTo(k20); a.seq.speed = 0; await wait(300);
    const st = a.model.steps[k20], t1 = st.tracks.tools.find((t) => t.tool === 'drill' && !t.rightAngle);
    const t = (t1.keys[3][0] + t1.keys[4][0]) / 2; a.seq.t = t; a.rig.apply(k20, t);
    const D = a.rig.tools.drill, g = D.group; g.updateMatrixWorld(true);
    const THREE = await import('three'); const inv = new THREE.Matrix4().copy(g.matrixWorld).invert(), v = new THREE.Vector3();
    // the chuck's nose: its lowest ring of vertices (tool frame, mm)
    const pts = []; D.nodes.Drill_Part_06.traverse((o) => { if (!o.isMesh) return; const m = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld), p = o.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m); pts.push([v.x * 1000, v.y * 1000, v.z * 1000]); } });
    const y0 = Math.min(...pts.map((p) => p[1])), ring = pts.filter((p) => p[1] < y0 + 1.5);
    const cx = (Math.min(...ring.map((p) => p[0])) + Math.max(...ring.map((p) => p[0]))) / 2, cz = (Math.min(...ring.map((p) => p[2])) + Math.max(...ring.map((p) => p[2]))) / 2;
    const bar = D.extBar, top = (bar.position.y + bar.scale.y / 2) * 1000, bottom = (bar.position.y - bar.scale.y / 2) * 1000;
    return { vis: bar.visible, top, bottom, nose: y0, cx, cz, barX: bar.position.x * 1000, barZ: bar.position.z * 1000, ext: t1.extension * 1000,
      adapter: D.nodes['Adapter_1-4in_Hex_to_1-4in_Square'].visible, bit: D.bit.visible };
  }, k20);
  const gap = ex.nose - ex.top;
  check(ex.vis && ex.bit && !ex.adapter && gap <= 0 && gap > -1.5 && ex.bottom < 50.5 && Math.hypot(ex.cx - ex.barX, ex.cz - ex.barZ) < 0.6,
    `step 20 extension: the ${(ex.ext / 25.4).toFixed(0)} in bit holder extension runs from the bit holder (${ex.bottom.toFixed(1)} mm) into the drill's chuck (nose face at ${ex.nose.toFixed(1)} mm, bar end ${ex.top.toFixed(1)} mm: no gap, ${(-gap).toFixed(1)} mm inside) and is coaxial with the chuck (${Math.hypot(ex.cx - ex.barX, ex.cz - ex.barZ).toFixed(2)} mm off) — only the extension changed; the socket set's adapter is not shown on an extension`);

  // 3 MeshColliding_Tool: the drill foot plate coplanar with the shell takes the colour around it — nothing else changes
  const col = await page.evaluate(async () => {
    const THREE = await import('three'); const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js'); const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js');
    const { applyToolColourFixes } = await import('./js/unit/toolFixes.js');
    const L = new GLTFLoader(); L.setMeshoptDecoder(MeshoptDecoder);
    const colOf = (root, n) => { let c = null; const o = root.getObjectByName(n); o.traverse((x) => { if (!c && x.isMesh) { const a = x.geometry.attributes.color; c = a ? [a.getX(0), a.getY(0), a.getZ(0)].map((v) => +v.toFixed(3)) : null; } }); return c; };
    const sig = (root) => { const out = {}; root.traverse((x) => { if (!x.isMesh) return; let n = x; while (n && !/^Drill_Part|^Tap|^Adapter|^Deep/.test(n.name)) n = n.parent; const k = n ? n.name : x.name;
      const a = x.geometry.attributes.color, p = x.geometry.attributes.position; let cs = 0, ps = 0; if (a) for (let i = 0; i < a.count; i += 7) cs += a.getX(i) * 3 + a.getY(i) * 5 + a.getZ(i) * 7; for (let i = 0; i < p.count; i += 5) ps += p.getX(i) + p.getY(i) * 2 + p.getZ(i) * 3;
      out[k] = [p.count, +ps.toFixed(6), +cs.toFixed(4)]; }); return out; };
    const res = {};
    for (const id of ['drill', 'tapdrill']) {
      const raw = (await L.loadAsync(`./assets/unit/tools/${id}.glb`)).scene, live = app.rig.tools[id].inner;
      const a = sig(raw), b = sig(live), diff = Object.keys(a).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
      res[id] = { p26: colOf(live, 'Drill_Part_26'), p25: colOf(live, 'Drill_Part_25'), raw26: colOf(raw, 'Drill_Part_26'), shell: colOf(live, 'Drill_Part_31'), diff,
        geo: a.Drill_Part_26[0] === b.Drill_Part_26[0] && a.Drill_Part_26[1] === b.Drill_Part_26[1], fixed: !!live.getObjectByName('Drill_Part_26').getObjectByProperty('isMesh', true).userData.colourFix };
    }
    const wa = (await L.loadAsync('./assets/workarea/tools/drill.glb')).scene; const n = applyToolColourFixes(wa, 'drill');
    res.wa = { n, p26: colOf(wa, 'Drill_Part_26'), p25: colOf(wa, 'Drill_Part_25') };
    return res;
  });
  const same = (x, y) => !!x && !!y && x.every((v, i) => Math.abs(v - y[i]) < 1e-3);
  check(['drill', 'tapdrill'].every((id) => col[id].fixed && same(col[id].p26, col[id].p25) && same(col[id].p26, col[id].shell) && !same(col[id].raw26, col[id].p25)
    && col[id].diff.join() === 'Drill_Part_26' && col[id].geo) && col.wa.n === 1 && same(col.wa.p26, col.wa.p25),
    `MeshColliding_Tool: the drill's foot plate Drill_Part_26 (black in the supplied model, its outer face in the plane of the orange handle shell → stripes) now has the colour of its three twin plates and of the shell (cordless drill and tap drill, and the work-area copy); its geometry and every other part of the tool unchanged (only that part differs from the supplied file)`);

  // 4 parts kit: the slower turn (measured), then the four isometric views (camera orbit, held, kit centred), back to the start, looping
  const kit = await page.evaluate(async () => {
    const a = app, K = a.kitView, wait = (ms) => new Promise((r) => setTimeout(r, ms)), out = {};
    const { KIT_TURN, KIT_TOUR } = await import('./js/unit/standards.js'); const { spinAngle, presentAngle } = await import('./js/unit/KitView.js');
    a.seq.goTo(-1, { animate: false }); await wait(1800);
    const tl = K.tl; out.tl = { spin: tl.spin, total: tl.total, speed: KIT_TURN.speedDeg, segs: tl.segs.length };
    out.end = Math.abs(spinAngle(tl.spin, tl) - 2 * Math.PI) < 1e-9 && spinAngle(0, tl) === 0;
    // measured speed on the constant part of the turn (wall clock)
    K.seqT = 2.0; K.lastT = performance.now(); K.held = 0; await wait(60);
    const a0 = K.angle, t0 = performance.now(); await wait(1500); const a1 = K.angle, t1 = performance.now();
    out.measured = ((a1 - a0) * 180 / Math.PI) / ((t1 - t0) / 1000);
    const cam = () => { const c = a.viewer.camera.position, T = a.viewer.controls.target, d = c.clone().sub(T), r = d.length();
      return { az: (Math.atan2(d.z, d.x) * 180 / Math.PI + 360) % 360, el: Math.asin(d.y / r) * 180 / Math.PI, r, T: T.toArray() }; };
    const rects = () => K.rects();
    const overlap = (r) => { let n = 0; for (let p = 0; p < r.length; p++) for (let q = p + 1; q < r.length; q++) { const A = r[p], B = r[q]; if (A.x < B.x + B.w && B.x < A.x + A.w && A.y < B.y + B.h && B.y < A.y + A.h) n++; } return n; };
    // the start of the tour: the automatic camera's view
    K.seqT = tl.spin - 0.05; K.lastT = performance.now(); await wait(250); out.start = cam();
    const THREE = await import('three'); const box = new THREE.Box3(); a.loaded.root.traverseVisible((o) => { if (o.isMesh && !o.userData.isXray) box.expandByObject(o); });
    out.views = [];
    for (let k = 0; k < 4; k++) {
      const s = tl.segs.find((x) => x.kind === 'hold' && x.to === k);
      K.seqT = (s.t0 + s.t1) / 2 - 1.0; K.lastT = performance.now(); await wait(400);
      // the sequence waits (as while the user drags) so the view stays; the labels glide to their place (settled: < 0.5 px a frame)
      K.hold(true); let prevR = null;
      for (let w = 0; w < 40; w++) { a.viewer.requestRender(); await wait(150); const cur = K.rects(); if (prevR && cur.length === prevR.length && cur.every((x, i) => Math.abs(x.x - prevR[i].x) < 0.5 && Math.abs(x.y - prevR[i].y) < 0.5)) break; prevR = cur; }
      const c = cam(), r = rects(), W = a.viewer.container.clientWidth, H = a.viewer.container.clientHeight, ins = a.viewer.insets || {};
      let inView = true; for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
        const p = new THREE.Vector3(x, y, z).project(a.viewer.camera), sx = (p.x * 0.5 + 0.5) * W, sy = (-p.y * 0.5 + 0.5) * H; if (sx < (ins.left || 0) - 2 || sx > W + 2 || sy < -2 || sy > H + 2) inView = false; }
      out.views.push({ phase: K.phase, view: K.view, ...c, n: r.length, ov: overlap(r), places: r.map((x) => `${x.text}:${x.place}`).sort().join('|'),
        above: r.every((x) => (x.place === 'below' ? x.y >= x.dot[1] - 2 : x.y + x.h <= x.dot[1] + 2)), inView, angle: K.angle,
        rs: r.map((x) => [x.text, x.place, Math.round(x.x), Math.round(x.y), Math.round(x.w), Math.round(x.h), x.dot.map(Math.round)]) });
      K.holding = false; K.held = 0;
    }
    K.seqT = tl.total - 0.02; K.lastT = performance.now(); await wait(120); out.back = cam(); await wait(400); out.loop = { t: K.seqT, phase: K.phase };
    // labels: the leader dot on the top centre of the component's main body (model frame), carried by the turn
    K.seqT = 4.0; K.lastT = performance.now(); await wait(300); K.hold(true); a.viewer.requestRender(); await wait(400);   // the kit still: dots and anchors compared in one pose
    out.anch = K.labels.map((l) => ({ text: l.text, top: l.top && Math.abs(l.top.y - l.box.max.y) < 1e-9 && Math.abs(l.bottom.y - l.box.min.y) < 1e-9, prefer: l.prefer, place: l.place, dot: l.dotAt,
      proj: (() => { const p = a.loaded.root.localToWorld((l.place === 'below' ? l.bottom : l.top).clone()).project(a.viewer.camera); return [(p.x * 0.5 + 0.5) * a.viewer.container.clientWidth, (-p.y * 0.5 + 0.5) * a.viewer.container.clientHeight]; })() }));
    K.holding = false; K.held = 0;
    // AR / Quick Look presentation: the same four sides turned to the viewer, one direction, back to 360°
    const pa = []; for (let t = 0; t <= tl.total; t += 0.05) pa.push(presentAngle(t, tl));
    // one direction (mod 360°)
    out.present = { mono: pa.every((v, i) => !i || ((v - pa[i - 1]) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) < 1), holds: KIT_TOUR.views.map((v, k) => { const s = tl.segs.find((x) => x.kind === 'hold' && x.to === k); return +(presentAngle((s.t0 + s.t1) / 2, tl) * 180 / Math.PI).toFixed(3); }),
      end: Math.abs(presentAngle(tl.total - 1e-6, tl) - 2 * Math.PI) < 1e-3 };
    // the user takes the view: no tour (the camera is the user's), the turn goes on; Refocus brings the tour back
    a.viewer.controls.dispatchEvent({ type: 'start' }); a.viewer.controls.dispatchEvent({ type: 'end' });
    const before = a.viewer.camera.position.clone(); K.seqT = tl.spin + 3; K.lastT = performance.now(); K.held = 0; await wait(400);
    out.user = { mode: a.cameraCtl.mode, phase: K.phase, moved: a.viewer.camera.position.distanceTo(before), t: K.seqT };
    a.cameraCtl.refocus(); await wait(200);
    // leaving the kit: identity, labels hidden
    a.seq.goTo(0); await wait(300);
    out.step = { q: a.viewer.turn.quaternion.toArray(), labels: [...document.querySelectorAll('.kit-label')].every((e) => e.style.opacity === '0') };
    return out;
  });
  if (process.env.V44_DEBUG) console.log(JSON.stringify(kit));
  const V = kit.views, near = (x, y, e) => Math.abs(x - y) < e, azd = (x, y) => Math.abs(((x - y + 540) % 360) - 180);
  const want = [45, 135, 225, 315];
  check(kit.end && near(kit.tl.speed, 34, 1e-9) && near(kit.tl.spin, 360 / 34 + 0.8, 1e-6) && kit.measured > 34 * 0.8 && kit.measured < 34 * 1.12,
    `parts kit turn 15 % slower: ${kit.tl.speed}°/s at full speed (v4.3: 40°/s — −${(100 - 100 * 34 / 40).toFixed(0)} %, inside the 10–20 % asked), measured ${kit.measured.toFixed(1)}°/s on the wall clock; one 360° turn in ${kit.tl.spin.toFixed(2)} s (was 9.00 s) with 0.8 s speed ramps, ending exactly at 360°`);
  check(V.length === 4 && V.every((v, k) => v.phase === 'hold' && v.view === k && azd(v.az, want[k]) < 1.5 && near(v.el, 30, 1.5) && near(v.r, kit.start.r, kit.start.r * 0.01)
    && v.T.every((x, i) => near(x, kit.start.T[i], 1e-6)) && v.inView && v.angle === 0) && azd(kit.back.az, kit.start.az) < 1 && near(kit.back.el, kit.start.el, 1) && kit.loop.phase === 'spin'
    && kit.present.mono && kit.present.holds.join() === '45,135,225,315' && kit.present.end && kit.user.mode === 'paused' && kit.user.phase === 'spin' && kit.user.moved < 1e-9,
    `parts kit tour after the turn: four isometric views (${V.map((v) => `${v.az.toFixed(0)}°/${v.el.toFixed(0)}°`).join(', ')} — front, right, rear and left sides each seen twice), the camera orbiting the still kit at one distance about its centre (kit whole in view), glides 2.0 / 1.8 s, holds 3.5 s each; back to the starting view, then the turn again (loop ${kit.tl.total.toFixed(1)} s). In AR / Quick Look the turntable presents the same four sides (${kit.present.holds.join(', ')}°, one direction). Never against the user: an orbited view keeps the camera — the turn goes on, the tour waits for Refocus`);
  const placeOk = (p) => /Fibre Bed Filter:above/.test(p) && /Stage Filter 2:above/.test(p) && /Stage Filter 1:below/.test(p) && /Motorized Impeller:(above|right|left)/.test(p);
  check(V.every((v) => v.n === 4 && v.ov === 0 && v.above && placeOk(v.places))
    && kit.anch.every((l) => l.top && Math.hypot(l.dot[0] - l.proj[0], l.dot[1] - l.proj[1]) < 2.5) && kit.anch.find((l) => l.text === 'Stage Filter 1').prefer === 'below'
    && kit.step.q.join() === '0,0,0,1' && kit.step.labels,
    `parts kit labels on top (Places_Labels_MainUnit_AR_Assembly): each leader dot on the TOP centre of its component (from its geometry, carried by the turn and the views), the label above it at a constant offset — Fibre Bed Filter and Stage Filter 2 straight on top, Motorized Impeller on top (or at its top right where that place is taken: ${V.map((v) => (v.places.match(/Motorized Impeller:(\w+)/) || [])[1]).join(' / ')}), Stage Filter 1 under its stack (Stage Filter 2 sits on it) — 4 labels, none overlapping, in all four views; the steps never turn`);
  check(errors.length === 0, `no page errors (v4.4 app) ${errors.length ? JSON.stringify(errors.slice(0, 3)) : ''}`);
  await page.close();

  // 5 ✋ palm 50 % faster: hold 0.4 → 0.2 s; response measured at 30 / 15 / 8 Hz; thumbs and ☝ unchanged; still one toggle, re-arm unchanged
  const gp = await browser.newPage(); const gerr = []; gp.on('pageerror', (e) => gerr.push(e.message));
  await gp.goto(`${BASE}/`); await gp.waitForFunction(() => document.readyState === 'complete');
  const g = await gp.evaluate(async () => {
    const { GestureTrigger, DEFAULT_TRIGGER } = await import('./js/gesture/GestureTrigger.js');
    const OLD = { ...DEFAULT_TRIGGER, holdMs: { ...DEFAULT_TRIGGER.holdMs, palm: 400 } };
    const lat = (cfg, hz, gest = 'palm', conf = 0.9) => { const Q = new GestureTrigger(cfg); const dt = 1000 / hz; let t = 0; for (; t < 1000; t += dt) Q.update(null, t, 1);
      const t0 = t; for (; t < t0 + 3000; t += dt) { const r = Q.update(gest, t, conf); if (r.fire) return { ms: Math.round(t - t0), fire: r.fire }; } return null; };
    const fires = (cfg, hz, dur, conf = 0.9) => { const Q = new GestureTrigger(cfg); const dt = 1000 / hz; let t = 0, n = 0; for (; t < 1000; t += dt) Q.update(null, t, 1);
      const t0 = t; for (; t < t0 + dur; t += dt) if (Q.update('palm', t, conf).fire) n++; for (; t < t0 + dur + 1500; t += dt) if (Q.update(null, t, 1).fire) n++; return n; };
    const hz = [30, 15, 8];
    return { hold: DEFAULT_TRIGGER.holdMs.palm, rearm: DEFAULT_TRIGGER.rearmMs.palm, point: DEFAULT_TRIGGER.holdMs.point,
      old: hz.map((h) => lat(OLD, h).ms), now: hz.map((h) => lat(DEFAULT_TRIGGER, h).ms),
      thumbs: hz.map((h) => ['up', 'down', 'point'].map((k) => lat(DEFAULT_TRIGGER, h, k).ms === lat(OLD, h, k).ms && lat(DEFAULT_TRIGGER, h, k).fire === k).every(Boolean)),
      short: hz.map((h) => fires(DEFAULT_TRIGGER, h, 250)), held: hz.map((h) => fires(DEFAULT_TRIGGER, h, 3000)), weak: hz.map((h) => fires(DEFAULT_TRIGGER, h, 3000, 0.45)) };
  });
  check(g.hold === 200 && g.rearm === 450 && g.point === 400 && g.now.every((v, i) => v <= 400 && g.old[i] - v >= 150) && g.thumbs.every(Boolean)
    && g.short.every((n) => n === 0) && g.held.every((n) => n === 1) && g.weak.every((n) => n === 0) && gerr.length === 0,
    `✋ open palm 50 % faster: hold 400 → 200 ms (re-arm 450 ms unchanged); pause / resume answers in ${g.now.join(' / ')} ms at 30 / 15 / 8 Hz (v4.3: ${g.old.join(' / ')} ms); a palm held 3 s toggles once, a 0.25 s passing palm and a low-confidence palm never; 👍 👎 ☝ unchanged (same response, no mix-up)`);
  await gp.close();

  // 6 dashboard: all 37 steps at once, no scroll box — compact rows on a full-HD window, two halves on a shorter one, one column when narrow
  const dctx = await browser.newContext({ viewport: { width: 1920, height: 960 } });
  const dp = await dctx.newPage(); const derr = []; dp.on('pageerror', (e) => derr.push(e.message));
  await dp.goto(`${BASE}/dashboard.html`); await dp.waitForTimeout(800);
  await dp.evaluate(async () => {
    const { RunStore } = await import('./js/runs/RunStore.js'); const { newVerification } = await import('./js/runs/verification.js'); const { workflowSteps } = await import('./js/runs/analytics.js');
    const j = await (await fetch('./assets/unit/assembly.json')).json(); const steps = workflowSteps(j.steps); const st = new RunStore(); await st.open();
    const t0 = Date.parse('2026-12-15T14:00:00Z');
    const run = { id: 'v44-a', schema: 1, workflow: 'unit', workflow_version: 'x', mode: 'production', unit_serial_number: 'V44-A', status: 'completed', started_at: new Date(t0).toISOString(),
      completed_at: new Date(t0 + 2600000).toISOString(), finished_at: null, open_visit: null,
      steps: steps.map((s, i) => ({ step_number: s.step_number, step_name: s.step_name, active_ms: 50000 + (i * 7919 % 40000), idle_ms: 0, visits: 1, first_started_at: new Date(t0 + i * 65000).toISOString(),
        last_ended_at: new Date(t0 + (i + 1) * 65000).toISOString(), completed_at: new Date(t0 + (i + 1) * 65000).toISOString(), interrupted: 0 })),
      production: { target_sec: 2700, elapsed_sec: 2405, paused_sec: 0, started_at: new Date(t0).toISOString(), finished_at: new Date(t0 + 2405000).toISOString(), exceeded: false, completion: 'completed' } };
    run.verification = newVerification(run, steps, { required: true }); await st.put(run);
  });
  const measure = async (w, h) => {
    await dp.setViewportSize({ width: w, height: h });
    await dp.goto(`${BASE}/dashboard.html?run=v44-a`);
    await dp.waitForFunction(() => document.querySelectorAll('#sum-body .vchk').length > 0, null, { timeout: 30000 }); await dp.waitForTimeout(300);
    return dp.evaluate(async () => {
      const t = document.getElementById('sum-table'), panel = t.closest('.dpanel'), rows = [...document.querySelectorAll('#sum-body tr:not(.phase-row)')];
      const scrollers = [panel, ...panel.querySelectorAll('*')].filter((e) => { const s = getComputedStyle(e); return /(auto|scroll)/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 1; }).length;
      const names = rows.map((r) => r.querySelector('td.name'));
      const top = document.querySelector('.topbar').getBoundingClientRect().height;
      const cb = rows[3].querySelector('.vchk'), cbr = cb.getBoundingClientRect();
      const st = rows.map((r) => r.querySelector('.sbadge')).filter(Boolean).map((b) => Math.round(b.getBoundingClientRect().left));
      const m = { split: t.classList.contains('split'), h: t.getBoundingClientRect().height, avail: innerHeight - top - 16, scrollers, n: rows.length,
        order: rows.map((r) => +r.dataset.step).join() === Array.from({ length: rows.length }, (_, i) => i + 1).join(),
        fs: parseFloat(getComputedStyle(names[0]).fontSize), rowH: Math.max(...rows.filter((r) => r.querySelector('td.name').getBoundingClientRect().height < 30).map((r) => r.getBoundingClientRect().height)),
        trunc: names.filter((n) => n.scrollWidth > n.clientWidth + 1).length, cb: cbr.width, badgeCols: new Set(st).size };
      const ds = (await (await fetch('./assets/unit/assembly.json')).json()).steps.length;
      // the checkboxes stay usable: uncheck one (its observation field appears), check it again
      cb.click(); await new Promise((r) => setTimeout(r, 80)); const obs = !!document.querySelector(`#sum-body tr[data-step="${cb.dataset.step}"] .vobs`);
      document.querySelector(`#sum-body .vchk[data-step="${cb.dataset.step}"]`).click(); await new Promise((r) => setTimeout(r, 80));
      return { ...m, ds, obs, recheck: document.querySelector(`#sum-body .vchk[data-step="${cb.dataset.step}"]`).checked };
    });
  };
  const D1 = await measure(1920, 960), D2 = await measure(1366, 657), D3 = await measure(820, 1000);
  if (process.env.V44_DEBUG) console.log(JSON.stringify({ D1, D2, D3 }));
  check([D1, D2, D3].every((d) => d.scrollers === 0 && d.n === 37 && d.ds === 37 && d.order && d.trunc === 0 && d.cb >= 14 && d.obs && d.recheck)
    && !D1.split && D1.h <= D1.avail && D1.fs <= 12 && D1.rowH <= 19 && D1.badgeCols === 1 && D2.split && D2.h <= D2.avail && D2.badgeCols === 2 && !D3.split && derr.length === 0,
    `summary table (List_StatusVerifiedProcess): all 37 steps at once with no inner scroll box — full HD 1920×960: one column, ${D1.fs} px text, ${D1.rowH.toFixed(0)} px rows, the whole table ${D1.h.toFixed(0)} px ≤ ${D1.avail.toFixed(0)} px of window; 1366×657: the rows flow into two halves (${D2.h.toFixed(0)} px ≤ ${D2.avail.toFixed(0)} px), statuses aligned per half; 820 px wide: one column, the page scrolls (never the table); names never cut, checkboxes ${D1.cb.toFixed(0)} px and usable (uncheck → observation field), rows built from the data (${D1.ds} steps)`);
  await dctx.close();
}

async function testV32(browser) {
  console.log('\n[19] v3.2 work area measured on the bench photographs: rack and boards, bins, tools, light models, performance');
  const ROOT = path.join(__dirname, '..');
  const WA = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/workarea/workarea.json'), 'utf8'));
  const MM = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/workarea/tools/models.json'), 'utf8'));
  const O = new Map(WA.objects.map((o) => [o.id, o]));
  const prims = (id) => O.get(id).prims;
  // 1 data: the frame of the overview camera kept; the bench measured (12 ft bay, board to the shelf, shelf at the hose line)
  const bench = prims('bench'), box = (f) => bench.find(f);
  const beam = box((p) => p.shape === 'box' && Math.abs(p.size[1] - 0.14) < 1e-6 && p.pos[2] > 0);
  const boards = bench.filter((p) => p.tex && p.tex.k === 'plywood' && Math.abs(p.size[2] - 0.012) < 1e-6);
  const uprights = bench.filter((p) => p.tex && p.tex.k === 'teardrop');
  check(Math.abs(beam.pos[1] - 0.07 - 2.22) < 1e-6 && boards.length === 2 && Math.abs(boards[0].size[0] - 1.22) < 1e-6 && uprights.length === 4
    && uprights.every((p) => Math.abs(Math.abs(p.pos[0]) - 1.93) < 1e-6) && JSON.stringify(WA.overview.position) === '[-4.733,1.268,3.894]',
    'v3.2 bench measured on the photographs: backboard of two plywood sheets (left one 1.22 m — the scale), top beam underside 2.22 m (hose line), teardrop uprights in the v3.0 frame, overview camera unchanged');
  // 2 contents transcribed from the photographs
  const bins = prims('bins').filter((p) => p.shape === 'bin'), drills = prims('drills').filter((p) => p.shape === 'tool' && p.tool === 'drill');
  const SUPPORTED = ['box', 'cyl', 'plane', 'sphere', 'torus', 'prism', 'lathe', 'coil', 'tube', 'bin', 'helix', 'tool', 'part'];
  const all = WA.objects.flatMap((o) => o.prims);
  check(bins.length === 63 && new Set(bins.map((b) => b.color)).size === 4 && drills.length === 13 && drills.every((d) => d.order === 'YXZ' && d.rot[0] === -90)
    && all.every((p) => SUPPORTED.includes(p.shape)) && all.filter((p) => p.art).length > 60 && O.has('board-paint') && O.has('file-holder'),
    `v3.2 contents: ${bins.length} bins transcribed bin by bin (red / orange / blue / yellow), 13 drill / drivers standing on their batteries, ${all.filter((p) => p.art).length} printed or painted items, every primitive a supported shape`);
  check(WA.tools.every((t) => O.has(t.object)) && WA.stations.length === 6 && O.get('clip-nut-prep').prims.filter((p) => p.shape === 'part').length === 14
    && MM.models.every((m) => m.trianglesAfter < m.trianglesBefore && fs.existsSync(path.join(ROOT, 'public/assets/workarea/tools', `${m.id}.glb`)))
    && MM.models.find((m) => m.id === 'drill').recolouredVertices > 0 && /Adapter|Socket/.test(MM.models.find((m) => m.id === 'drill').dropped),
    `v3.2 tool models: light copies of the tutorial tools (${MM.models.reduce((s, m) => s + m.trianglesBefore, 0)} → ${MM.models.reduce((s, m) => s + m.trianglesAfter, 0)} triangles, ${MM.errorMm} mm), bench drills without socket in the photographed colours; stations, tools and the clip-nut tray kept`);
  // 3 run time: merged meshes, triangle budget, materials per object for the highlight, profile settings
  for (const profile of ['high', 'low']) {
    const bad = [];
    const { page, errors } = await openApp(browser, speechMock(), { width: 1500, height: 860 }, { tutorial: 'unit', profile,
      setup: (pg) => pg.on('response', (res) => { if (res.status() >= 400) bad.push(res.url()); }) });
    await waitFor(page, () => document.getElementById('loader').style.display === 'none' && !!window.app.hwTray, null, 60000);
    const r = await page.evaluate(async () => {
      const a = window.app; await a.openWorkArea('overview', { play: false });
      const W = a.workArea; W.narrator && W.narrator.setMuted(true);
      W.renderer.info.autoReset = false; W.renderer.info.reset(); W.renderer.render(W.scene, W.camera);
      let meshes = 0; W.scene.traverse((x) => x.isMesh && meshes++);
      const out = { meshes, calls: W.renderer.info.render.calls, tris: W.renderer.info.render.triangles, merged: W.kit.stats.merged, shadows: W.shadows,
        quality: W.quality, pr: W.renderer.getPixelRatio(), drills: W.objects.get('drills').g.children.length };
      // the highlight colours one object only (shared materials are copied first)
      const bench = W.objects.get('bench'); let benchMat = null; bench.g.traverse((x) => { if (x.isMesh && !benchMat) benchMat = x.material; });
      W.goToStage(W.stages.findIndex((s) => s.type === 'item' && s.object.id === 'torque-wrench'));
      let lit = 0; W.objects.get('torque-wrench').g.traverse((x) => { if (x.isMesh && x.material.emissive && x.material.emissiveIntensity > 0.3) lit++; });
      out.highlight = lit > 0 && benchMat.emissive.getHex() === 0;
      out.pickables = W.pickables.length;                  // every object mesh stays pickable after merging (floor and wall are not)
      return out;
    });
    await page.close();
    if (profile === 'high') {
      check(r.meshes < 400 && r.tris < 420000 && r.merged > 250 && r.drills === 13 && r.shadows && r.highlight && r.pickables === r.meshes - 2,
        `v3.2 work area at run time (high profile): ${r.meshes} meshes / ${r.calls} draw calls incl. shadows (v3.1: 1372), ${r.tris} triangles (v3.1: 1 177 312), ${r.merged} meshes merged, shadows on, highlight on one object only`);
    } else {
      check(!r.shadows && r.pr === 1 && r.tris < 220000 && r.calls < 400,
        `v3.2 work area on the Raspberry Pi 4 profile: no shadows, 1× resolution, smaller textures, ${r.calls} draw calls, ${r.tris} triangles`);
    }
    // the unit tutorial has no lighter model tiers: on the Raspberry Pi profiles its optional model-tiers.json probe answers 404 by design (v1.5)
    const optional = bad.length > 0 && bad.every((u) => /\/unit\/model-tiers\.json$/.test(u));
    const errs = errors.filter((e) => !(optional && /status of 404/.test(e)));
    check(errs.length === 0 && bad.every((u) => /model-tiers\.json$/.test(u)), `v3.2 work area (${profile} profile): no page errors, no missing file ${[...errs, ...bad].join(' | ')}`);
  }
}

async function testV45(browser) {
  console.log('\n[25] v4.5 continuous step timer + colours, pause reasons, step 16 M25 gland body, RESUME UNIT, external completion');
  const ROOT = path.join(__dirname, '..');
  const A = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/unit/assembly.json'), 'utf8'));
  const NM = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/narration/manifest.json'), 'utf8'));
  const CJ = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/unit/connector/connector.json'), 'utf8'));
  const TG = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/unit/step-targets.json'), 'utf8'));

  // 1 step 16 data: the M25 cable gland body aligned on the entry axis, straight to the thread start, then turning while it advances
  const k16 = A.steps.findIndex((x) => x.title === 'Fit the connector hood and mate the female connector'), s16 = A.steps[k16];
  const cp = s16.tracks.fx.find((f) => f.type === 'coupler') || {}, G = cp.gland || [];
  const arrow = s16.tracks.fx.find((f) => f.type === 'spinArrow' && G.length && Math.abs(f.t[0] - G[2][0]) < 1e-6);
  const thread = G.length ? G[2][1] * 1000 : 0, turns = G.length ? G[2][2] / (2 * Math.PI) : 0;
  const pathCheck = s16.checks.find((c) => /M25 cable gland body screwed into/.test(c.what));
  check(G.length === 4 && G[0][1] > G[2][1] && G[0][2] === G[1][2] && G[1][2] === G[2][2] && G[3][1] === 0 && G[3][2] === 0 && G[2][3] === 1 && G[3][3] === 0
    && Math.abs(thread / turns - 1.5) < 0.02 && Math.abs(turns * 6 - Math.round(turns * 6)) < 1e-9 && cp.keys[0][0] === G[0][0] && cp.keys[1][0] > G[3][0]
    && arrow && arrow.axis[1] === -1 && arrow.sense === -1 && Math.abs(arrow.t[1] - G[3][0]) < 1e-6 && pathCheck && pathCheck.clear,
    `step 16 data: the M25 cable gland body comes to the female connector's entry on its axis (${(G[0] ? G[0][1] * 1000 : 0).toFixed(1)} mm out), straight in to the thread start, then ${turns.toFixed(2)} turns while it advances ${thread.toFixed(2)} mm (M25 x 1.5, linear), ending exactly at its modelled seat (offset 0, angle 0, whole 60°) before the connector is brought up; rotation arrow clockwise from the cable side; screw-in path collision-checked (${pathCheck && pathCheck.clear ? 'clear' : 'NOT clear'})`);
  const e16 = NM.entries[`unit-step-${String(k16 + 1).padStart(2, '0')}`], cues = s16.speechCues;
  const sync = cues.every((c) => { const m = (e16.cueStarts || []).find((x) => x[0].startsWith(c[0].slice(0, 30))); return m && Math.abs(m[1] - c[1]) < 0.3; });
  const noM20 = ![s16.text, s16.speech, s16.action || '', ...(s16.flags || [])].some((t) => /M20(?!-Gland_Assembly)/.test(t)) && !/M20(?!-Gland_Assembly)/.test(JSON.stringify(CJ));
  check(/Screw the M25 cable gland body into the cable entry of the female ILME connector/.test(s16.text) && /Screw the M25 cable gland body/.test(s16.speech) && cues[0][0] === 'Screw the M25 cable gland body'
    && sync && noM20 && e16.text && /M25 cable gland body/.test(e16.text) && !/M20/.test(e16.text),
    'step 16 text and natural-voice narration name the M25 cable gland body (never M20 — only the supplied file name keeps it), each sentence starts on its cue (gland, mate, WARNING, 230/3/60)');

  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(pinProfile('high')); await ctx.addInitScript(pinTutorial('unit')); await ctx.addInitScript(speechMock()); await ctx.addInitScript(RUN_CLOCK);
  const pg = await ctx.newPage(); const perr = []; pg.on('pageerror', (e) => perr.push(e.message));

  // 2 step 16 at run time: the gland body moves along the entry axis and turns; the female connector is shown; it ends seated
  await pg.goto(`${BASE}/#step=${k16 + 1}`);
  await waitFor(pg, () => window.app && app.seq && app.seq.isStep && document.getElementById('loader').style.display === 'none', null, 120000);
  const rt = await pg.evaluate(({ G }) => {
    const rig = app.rig, idx = app.seq.pos, o = (rig.fx.get(idx) || []).find((x) => x.userData.fx.type === 'coupler');
    if (!o || !o.userData.gland) return null;
    const THREE = o.constructor && window.THREE;
    const at = (t) => { rig.apply(idx, t); o.updateMatrixWorld(true); const g = o.userData.gland; return { vis: o.visible, y: g.position.y, r: g.rotation.y, x: g.position.x, z: g.position.z }; };
    const tA = (G[1][0] + G[2][0]) / 2, tB = (G[2][0] + G[3][0]) / 2;
    return { start: at(G[1][0]), mid: at(tA), turn: at(tB), end: at(G[3][0] + 0.01), done: at(Infinity) };
  }, { G });
  check(rt && rt.start.vis && Math.abs(rt.start.y - G[1][1]) < 1e-6 && Math.abs(rt.start.r - G[1][2]) < 1e-6 && rt.mid.y < rt.start.y && Math.abs(rt.mid.r - G[1][2]) < 1e-6
    && Math.abs(rt.turn.y - G[2][1] / 2) < 1e-5 && Math.abs(rt.turn.r - G[2][2] / 2) < 1e-5 && rt.end.y === 0 && rt.end.r === 0 && rt.done.y === 0 && rt.done.r === 0 && rt.turn.x === 0 && rt.turn.z === 0,
    `step 16 at run time: the female connector is shown with the gland body on the entry axis (x = z = 0 in the connector frame); straight in first (no turn), then turning and advancing together (half the thread: half the turns), exactly seated at the end and in later steps`);

  // 3 production: the continuous step timer, its colours, pause reasons on every way out of a pause
  await pg.goto(`${BASE}/?mode=production`);
  await waitFor(pg, () => window.app && app.productionSession && app.productionSession.gateReady && document.getElementById('loader').style.display === 'none', null, 120000);
  const t1 = await pg.evaluate(async () => {
    const a = app, P = a.productionSession, out = {}, wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const tick = (n) => { for (let k = 0; k < n; k++) { window.__T += 1000; P.tick(); } };
    const st = () => { const e = document.querySelector('#prod-bar [data-v="steptimer"]'); return e ? { timer: e.dataset.timer, text: e.querySelector('[data-v="steptime"]').textContent } : null; };
    const dlg = document.getElementById('pause-reason');
    document.querySelector('#prod-bar [data-act="start"]').click(); await wait(300);
    out.s0 = { ...st(), planned: P.planned };
    tick(30); out.g = { ...st(), e: P.stepElapsed };
    tick(31); out.o = { ...st(), e: P.stepElapsed };
    a.togglePlayback('button'); out.open = a.runs.run.production_pause_open && a.runs.run.production_pause_open.step_number;
    tick(20); out.r = { ...st(), e: P.stepElapsed, pos: a.seq.pos, play: P.stepClock, paused: a.seq.paused };
    window.__T += 120000; out.jump = P.stepElapsed;                                   // a background tab: no ticks for 2 min
    P.key = null; P.render(); out.rerender = st().text;
    // Space → the reason dialog; Escape → stays paused; button → dialog; reason → resumes; the timer did not restart
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true })); await wait(50);
    out.spaceDlg = dlg.open; out.okDis = dlg.querySelector('[data-r="ok"]').disabled;
    dlg.querySelector('[data-r="ok"]').disabled = false; dlg.querySelector('form').requestSubmit(); await wait(50);
    out.noReasonErr = !dlg.querySelector('[data-r="err"]').hidden && a.seq.paused;
    dlg.dispatchEvent(new Event('cancel')); await wait(50); out.esc = { open: dlg.open, paused: a.seq.paused, pending: !!a.runs.run.production_pause_open };
    out.res = a.togglePlayback('button'); await wait(50);
    dlg.querySelector('input[value="qc_inspection"]').click(); dlg.querySelector('[data-r="ok"]').click(); await wait(100);
    out.after = { paused: a.seq.paused, e: P.stepElapsed, ev: (a.runs.run.pause_events || []).slice(-1)[0], open: a.runs.run.production_pause_open };
    // NEXT while paused asks too, then moves on; the next step's timer starts from zero
    a.togglePlayback('button'); tick(5);
    out.nextRes = a.next('button'); out.posWait = a.seq.pos;
    dlg.querySelector('input[value="hardware_missing"]').click(); dlg.querySelector('[data-r="ok"]').click(); await wait(200);
    out.step2 = { pos: a.seq.pos, e: P.stepElapsed, ...st(), ev: a.runs.run.pause_events.slice(-1)[0] };
    const s1 = a.runs.run.steps.find((x) => x.step_number === 1); out.s1 = { ms: s1 && s1.active_ms, done: !!(s1 && s1.completed_at) };
    // neutral without a planned time
    P.planned = null; P.render(); out.neutral = st().timer; P.planned = P.plannedOf(a.seq.pos); P.render();
    // automatic pauses (work area, AR hidden) open no pause event and need no reason
    a.togglePlayback('workarea'); out.auto1 = { paused: a.seq.paused, open: a.runs.run.production_pause_open }; a.togglePlayback('workarea'); out.auto2 = { paused: a.seq.paused, dlg: dlg.open };
    // in AR the dialog is shown inside the AR overlay (non-modal); a ✋ while it is open does not resume
    a.togglePlayback('button'); a.inAR = true; a.togglePlayback('gesture'); await wait(50);
    out.ar = { parent: dlg.parentElement && dlg.parentElement.id, open: dlg.open, cls: dlg.classList.contains('in-ar') };
    a.togglePlayback('gesture'); out.arStill = a.seq.paused && dlg.open;
    dlg.querySelector('input[value="part_problem"]').click();
    a.inAR = false; P.relocateReason(); out.arEnd = { parent: dlg.parentElement && dlg.parentElement.tagName, open: dlg.open, kept: dlg.querySelector('input[value="part_problem"]').checked };   // AR ended meanwhile
    dlg.querySelector('[data-r="ok"]').click(); await wait(50);
    out.arDone = { paused: a.seq.paused, open: dlg.open };
    // pause, then reload while paused: the pause stays open, the step timer continues from its entry
    a.togglePlayback('button'); tick(10); out.beforeReload = { e: P.stepElapsed, pos: a.seq.pos, pid: a.runs.run.production_pause_open.pause_id, T: window.__T };
    await a.runs.flush(); localStorage.setItem('__T', String(window.__T));
    return out;
  });
  const ok3 = t1.s0.timer === 'green' && t1.s0.planned === 75 && t1.g.timer === 'green' && t1.g.e === 30 && t1.o.timer === 'orange' && t1.o.e === 61 && t1.open === 1
    && t1.r.timer === 'red' && t1.r.e === 81 && t1.r.pos === 0 && t1.r.paused && Math.abs(t1.r.play - 61) < 0.01 && t1.jump === 201 && t1.rerender === '3:21';
  check(ok3, `continuous step timer: GREEN at 0:30 of 1:15, ORANGE from 80 % (1:01), RED past the plan while PAUSED (1:21 — the timer counts through the pause, the step does not advance: playback held at 1:01); timestamps — a 2-minute background gap counts (3:21) and a re-render shows the same time`);
  check(t1.spaceDlg && t1.okDis && t1.noReasonErr && !t1.esc.open && t1.esc.paused && t1.esc.pending && t1.res === 'reason' && !t1.after.paused && t1.after.e === 201 && t1.after.open === null
    && t1.after.ev.reason === 'qc_inspection' && t1.after.ev.duration_sec === 140 && t1.after.ev.ended_by === 'resume',
    'Resume (Space, button) asks "Why was the assembly process paused?" — no resume without a reason, Escape / Stay paused keeps the pause; after QC inspection it resumes on the same step with its timer NOT reset (3:21); the event keeps its 140 s');
  check(t1.nextRes === 'reason' && t1.posWait === 0 && t1.step2.pos === 1 && t1.step2.e === 0 && t1.step2.timer === 'green' && t1.step2.ev.ended_by === 'navigation' && t1.step2.ev.reason === 'hardware_missing'
    && t1.s1.done && t1.s1.ms === 206000 && t1.neutral === 'neutral' && t1.auto1.paused && t1.auto1.open === null && !t1.auto2.paused && !t1.auto2.dlg,
    `NEXT during a pause asks the reason first, then moves on; the next step's timer starts at 0:00; step 1 is recorded with its continuous time (${t1.s1.ms / 1000} s, pauses included); neutral without a planned time; automatic pauses (work area, AR hidden) open no pause and need no reason`);
  check(t1.ar.parent === 'ar-overlay' && t1.ar.open && t1.ar.cls && t1.arStill && t1.arEnd.parent === 'BODY' && t1.arEnd.open && t1.arEnd.kept && !t1.arDone.paused && !t1.arDone.open,
    'AR: the reason dialog is shown inside the AR overlay (non-modal); ✋ again while it is open does not resume; if AR ends meanwhile it moves back into the page with the selection kept; once confirmed it plays on');
  await pg.reload();
  await pg.evaluate(() => { const t = +localStorage.getItem('__T'); if (t) window.__T = t + 30000; });
  await waitFor(pg, () => window.app && app.productionSession && app.productionSession.state === 'running' && app.seq.isStep && app.seq.paused, null, 120000);
  const t2 = await pg.evaluate(async () => {
    const a = app, P = a.productionSession, dlg = document.getElementById('pause-reason');
    const out = { pos: a.seq.pos, e: P.stepElapsed, pid: a.runs.run.production_pause_open && a.runs.run.production_pause_open.pause_id, badge: !document.getElementById('pause-badge').hidden, bar: document.getElementById('prod-bar').innerText };
    out.res = a.togglePlayback('button'); await new Promise((r) => setTimeout(r, 50)); out.dlg = dlg.open;
    dlg.querySelector('input[value="part_problem"]').click(); dlg.querySelector('[data-r="ok"]').click(); await new Promise((r) => setTimeout(r, 50));
    out.ev = a.runs.run.pause_events.slice(-1)[0]; out.playing = !a.seq.paused;
    return out;
  });
  check(t2.pos === t1.beforeReload.pos && t2.pid === t1.beforeReload.pid && Math.abs(t2.e - (t1.beforeReload.e + 30)) < 1.5 && t2.badge && /paused/i.test(t2.bar) && t2.res === 'reason' && t2.dlg && t2.ev.pause_id === t1.beforeReload.pid && t2.playing,
    `reload while paused: the same step, still paused (the same pause event), its timer continued from the step's entry (${Math.round(t1.beforeReload.e)} s → ${Math.round(t2.e)} s); Resume asks the reason and closes that pause`);

  // 4 Finish while paused asks the reason first; the unit is saved INCOMPLETE with its sessions and pauses
  const fin = await pg.evaluate(async () => {
    const a = app, P = a.productionSession, dlg = document.getElementById('pause-reason'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const tick = (n) => { for (let k = 0; k < n; k++) { window.__T += 1000; P.tick(); } };
    a.runs.setSerial('V45-RESUME-1');
    for (let k = 0; k < 3; k++) { tick(10); a.next('button'); await wait(30); }
    tick(10); a.togglePlayback('button'); tick(15);
    P.requestFinish(); await wait(50); const asked = dlg.open && P.state !== 'saving';
    dlg.querySelector('input[value="hardware_missing"]').click(); dlg.querySelector('[data-r="ok"]').click(); await wait(50);
    P.requestFinish(); await wait(50);
    for (let k = 0; k < 200 && P.state !== 'finished'; k++) await wait(100);
    const r = await a.runs.store.get(P.summary.id);
    return { asked, state: P.state, id: r.id, status: r.status, ev: r.pause_events.map((e) => e.ended_by), prod: r.production, sessions: r.production_sessions, done: r.steps.filter((x) => x.completed_at).map((x) => x.step_number) };
  });
  check(fin.asked && fin.state === 'finished' && fin.status === 'incomplete' && fin.ev.slice(-1)[0] === 'finish' && fin.prod.timing === 'continuous' && fin.prod.paused_sec > 0 && fin.sessions.length === 1 && fin.sessions[0].ended_at && fin.sessions[0].elapsed_sec === fin.prod.elapsed_sec,
    `Finish during a pause asks the reason first; the unit is saved INCOMPLETE (${fin.done.length} steps) with its continuous production time (${fin.prod.elapsed_sec} s, ${fin.prod.paused_sec} s paused) and its session`);

  // 5 dashboard: status labels, external completion (controlled, its own event), correction, pause history
  const dash = await ctx.newPage(); const derr = []; dash.on('pageerror', (e) => derr.push(e.message));
  await dash.goto(`${BASE}/dashboard.html?run=${fin.id}`);
  await waitFor(dash, () => document.querySelectorAll('#sum-body tr[data-step]').length === 37 && document.querySelector('#sum-body button[data-ext]'), null, 60000);
  const d1 = await dash.evaluate(async (done) => {
    const $ = (id) => document.getElementById(id), wait = (ms) => new Promise((r) => setTimeout(r, ms)), out = {};
    const cell = (n) => document.querySelector(`#sum-body tr[data-step="${n}"] td.scell`);
    out.resume = !$('btn-resume').hidden; out.resumeNext = $('btn-resume').previousElementSibling && $('btn-resume').previousElementSibling.id;
    out.tracked = cell(done[0]).textContent.trim(); out.trackedDot = cell(done[0]).querySelector('.sbadge').className;
    out.pendBtn = !!cell(6).querySelector('button.s-pending'); out.pend = cell(6).textContent.trim();
    out.pmark = !!document.querySelector('#sum-body tr[data-step="1"] .pmark');
    out.hist = $('uhist').hidden ? '' : $('uhist').innerText; out.legend = $('sum-legend').innerText;
    cell(6).querySelector('button').click(); await wait(100);
    out.dlg = { open: $('ext-dialog').open, unit: $('ext-unit').textContent, step: $('ext-step').textContent, status: $('ext-status').textContent, dis: $('ext-confirm').disabled, btn: $('ext-confirm').textContent };
    $('ext-ok').click(); $('ext-notes').value = 'Done at the rework bench'; $('ext-op').value = 'OP-7'; out.en = !$('ext-confirm').disabled;
    $('ext-confirm').click();
    for (let k = 0; k < 50 && !/external/i.test(cell(6).textContent); k++) await wait(100);
    out.after = { cell: cell(6).textContent.trim(), foot: $('sum-foot').textContent, events: $('uhist-events').innerText, vchk: (document.querySelector('#sum-body .vchk[data-step="6"]') || {}).checked };
    // correction: a reason is required; the step returns to PENDING and the history keeps both events
    cell(6).querySelector('button').click(); await wait(100);
    out.corr = { status: $('ext-status').textContent, btn: $('ext-confirm').textContent, hist: $('ext-history').textContent };
    $('ext-ok').click(); $('ext-confirm').click(); await wait(300); out.corrErr = !$('ext-err').hidden && /reason/i.test($('ext-err').textContent);
    $('ext-notes').value = 'Recorded on the wrong unit'; $('ext-confirm').click();
    for (let k = 0; k < 50 && /external/i.test(cell(6).textContent); k++) await wait(100);
    out.corrected = cell(6).textContent.trim(); out.events2 = $('uhist-events').querySelectorAll('tbody tr').length;
    // complete it externally again for the resume test
    cell(6).querySelector('button').click(); await wait(100); $('ext-ok').click(); $('ext-confirm').click();
    for (let k = 0; k < 50 && !/external/i.test(cell(6).textContent); k++) await wait(100);
    return out;
  }, fin.done);
  const rec5 = await pg.evaluate(async (id) => { const r = await app.runs.store.get(id); const s6 = r.steps.find((x) => x.step_number === 6); return { ev: r.step_events, s6, v6: r.verification.steps[5] }; }, fin.id);
  check(d1.resume && d1.resumeNext === 'btn-delete' && /COMPLETED – TRACKED/i.test(d1.tracked) && /t-(green|orange|red)/.test(d1.trackedDot) && d1.pendBtn && /PENDING/i.test(d1.pend) && d1.pmark
    && /Pause history/i.test(d1.hist) && /Hardware missing/.test(d1.hist) && /QC inspection/.test(d1.hist) && /Problem with a part/.test(d1.hist) && /Completed – external/i.test(d1.legend),
    'dashboard: RESUME UNIT beside DELETE UNIT for the INCOMPLETE unit; STATUS reads COMPLETED – TRACKED (dot = its step-timer state) / PENDING (a button); ⏸ on a step whose time includes a pause; the pause history lists every reason');
  check(d1.dlg.open && /V45-RESUME-1/.test(d1.dlg.unit) && /Step 6 ·/.test(d1.dlg.step) && d1.dlg.status === 'PENDING' && d1.dlg.dis && d1.dlg.btn === 'CONFIRM EXTERNAL COMPLETION' && d1.en
    && /COMPLETED – EXTERNAL/i.test(d1.after.cell) && /\(\d+ tracked · 1 external\)/.test(d1.after.foot) && /COMPLETED OUTSIDE TRACKING APPLICATION/.test(d1.after.events) && /OP-7/.test(d1.after.events) && d1.after.vchk === true,
    'PENDING → the verification interface (unit, step, status, confirmation checkbox, observations, CONFIRM EXTERNAL COMPLETION — disabled until confirmed) → COMPLETED – EXTERNAL, counted apart in TOTAL, its event in the unit history, the verification row follows');
  check(/COMPLETED – EXTERNAL/.test(d1.corr.status) && d1.corr.btn === 'RETURN TO PENDING' && /OP-7/.test(d1.corr.hist) && d1.corrErr && /PENDING/i.test(d1.corrected) && d1.events2 === 2
    && rec5.ev.length === 3 && rec5.ev[0].method === 'COMPLETED OUTSIDE TRACKING APPLICATION' && rec5.ev[0].previous_status === 'pending' && rec5.ev[0].new_status === 'completed_external' && rec5.ev[0].operator === 'OP-7'
    && rec5.ev[0].observations === 'Done at the rework bench' && rec5.ev[1].new_status === 'pending' && rec5.ev[1].observations === 'Recorded on the wrong unit' && rec5.s6.external && rec5.s6.external_history.length === 1 && !rec5.s6.completed_at,
    'correction: only with a reason — the step returns to PENDING; the record keeps every event (complete, correction, complete again) and the corrected completion in its history; no tracked time is ever invented');

  // 6 RESUME UNIT: the same record continues in Production at its next genuinely pending step (the external step 6 is skipped)
  await dash.click('#btn-resume');
  await waitFor(dash, () => /resume=/.test(location.search) && window.app && app.productionSession && app.productionSession.resumeCandidate, null, 120000);
  const r6 = await dash.evaluate(async () => {
    const a = app, P = a.productionSession, out = { bar: document.getElementById('prod-bar').innerText, btn: !!document.querySelector('#prod-bar [data-act="resume"]') };
    document.querySelector('#prod-bar [data-act="resume"]').click();
    for (let k = 0; k < 50 && P.state !== 'running'; k++) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 300));
    const r = a.runs.run;
    Object.assign(out, { state: P.state, pos: a.seq.pos, id: r.id, status: r.status, sessions: r.production_sessions.map((s) => s.kind), vh: (r.verification_history || []).length, v: r.verification,
      done: r.steps.filter((x) => x.completed_at).length, ext: r.steps.filter((x) => x.external).length, url: location.search, all: (await a.runs.store.all()).length, el: P.elapsedParts, ev: (r.pause_events || []).length });
    const tick = (n) => { for (let k = 0; k < n; k++) { window.__T += 1000; P.tick(); } };
    tick(12); out.el2 = P.elapsedParts;
    return out;
  });
  const exp = (() => { const done = new Set([...fin.done, 6]); for (let i = 1; i <= 37; i++) if (!done.has(i)) return i - 1; return -1; })();
  check(r6.btn && /resumes at step/.test(r6.bar) && r6.state === 'running' && r6.id === fin.id && r6.status === 'in_progress' && r6.pos === exp && JSON.stringify(r6.sessions) === '["start","resume"]'
    && r6.vh === 1 && r6.v === null && r6.done === fin.done.length && r6.ext === 1 && !/resume=/.test(r6.url) && r6.all === 1 && r6.ev >= 4 && Math.abs(r6.el.previous - fin.prod.elapsed_sec) < 0.01 && Math.abs(r6.el2.current - r6.el.current - 12) < 0.01,
    `RESUME UNIT: Production offers the unit with one explicit click, then continues the SAME record (one record on the device) in a second session at step ${exp + 1} — the next genuinely pending step (external step 6 kept completed); earlier time (${fin.prod.elapsed_sec} s) and this session's time are apart; earlier verification and pauses kept`);
  // a second resume link while this session runs is refused with a clear message; a completed unit cannot be resumed
  const r7 = await dash.evaluate(async (id) => { const P = app.productionSession; const ok = await P.loadResume('no-such-unit'); return { ok, msg: P.message }; }, fin.id);
  check(r7.ok === false && /cannot be resumed/.test(r7.msg),
    `a unit that cannot be resumed is refused with a clear message ("${r7.msg.slice(0, 90)}…")`);
  check(perr.length === 0 && derr.length === 0, `no page errors (v4.5 production / dashboard) ${[...perr, ...derr].slice(0, 3).join(' | ')}`);
  await ctx.close();
}

(async () => {
  await startServer();
  const browser = await launch();
  try {
    const only = process.env.ONLY;     // e.g. ONLY=gestures npm test
    const run = (name) => !only || only.split(',').includes(name);
    if (run('viewer')) await testViewer(browser);
    if (run('navigation')) await testNavigationAndVoice(browser);
    if (run('integration')) await testIntegration(browser);
    if (run('gestures')) await testGestures(browser);
    if (run('ar')) await testAR(browser);
    if (run('camera')) await testCamera(browser);
    if (run('archrome')) await testARCapabilities(browser);
    if (run('branding')) await testBrandingAndBom(browser);
    if (run('voice')) await testVoiceAssets(browser);
    if (run('perf')) await testPerformance(browser);
    if (run('unit')) await testUnit(browser);
    if (run('dashboard')) await testDashboard(browser);
    if (run('unitar')) await testUnitAR(browser);
    if (run('v30')) await testV30(browser);
    if (run('v31')) await testV31(browser);
    if (run('v32')) await testV32(browser);
    if (run('v40')) await testV40(browser);
    if (run('v41')) await testV41(browser);
    if (run('v42')) await testV42(browser);
    if (run('v43')) await testV43(browser);
    if (run('v44')) await testV44(browser);
    if (run('v45')) await testV45(browser);
  } finally {
    await browser.close();
    if (server) server.kill();
  }
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
})();
