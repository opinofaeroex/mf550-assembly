/**
 * GestureClassifier — thumbs-up / thumbs-down / index-finger-up from the 21 MediaPipe hand landmarks.
 *
 * Landmarks (MediaPipe Hand Landmarker): 0 wrist; thumb 1–4 (CMC, MCP, IP, tip);
 * index 5–8, middle 9–12, ring 13–16, pinky 17–20 (MCP, PIP, DIP, tip).
 *
 * A pose is "thumbs up/down" only when ALL of these hold (several landmarks, never one):
 *   1. the four fingers are curled  — tip close to the palm (rotation-invariant, 3D
 *      world landmarks when available);
 *   2. the thumb is extended        — tip far from the index knuckle and the thumb
 *      joints nearly in line;
 *   3. the thumb points up / down   — thumb MCP→tip within `maxTiltDeg` of the image
 *      vertical (camera roll is assumed small: phone/webcam held upright);
 *   4. the thumb tip is the topmost / bottommost point of the hand.
 * v2.8 — ☝ "point" (index finger up = replay the step animation), checked only when the pose is not a thumbs
 * gesture: the index finger extended and straight, middle, ring and pinky curled, the index finger within
 * `pointMaxTiltDeg` of the image vertical, pointing UP, and its tip the topmost point of the hand.
 * The thumbs and ☝ rules never look at handedness: they are symmetric left/right (only the image vertical is used),
 * so a left hand and a right hand — and a mirrored or non-mirrored camera — give the same result.
 * v2.9 — ✋ "palm" (open palm facing UP = pause / resume the step animation): at least `palmMinExtended` of the four
 * fingers extended and the palm's normal within `palmMaxTiltDeg` of straight up (3D world landmarks). Which side of the
 * hand is the palm depends on the hand, so this rule takes the tracker's label for the hand in THIS picture (frame.hand,
 * 'Left' | 'Right' as MediaPipe reports it — the label that matches the landmark geometry, before any swap option): palm
 * direction = ±(index MCP − wrist) × (pinky MCP − wrist), − for a right hand, + for a left hand (y down, z away from
 * the camera, as MediaPipe's world landmarks). Mirroring the picture flips both the cross product and the label, so
 * the result is the same. Palm down is never ✋.
 * v4.2 — ✋ is also (and mainly) the OPEN PALM SHOWN TO THE CAMERA, fingers up (PalmGesture): all four fingers extended, the hand
 * upright in the picture (wrist → middle-finger knuckle within `palmUprightMaxDeg` of the image vertical, fingers up) and the
 * palm plane facing the camera (its normal within `palmFaceMaxDeg` of the camera axis). This rule does not need the hand label
 * (the plane's facing, not its side, is tested), so a swapped or missing left / right label never hides it; a raised open hand
 * is the deliberate "stop" sign — a hand at work (fingers curled, sideways or down, partly in view) is not.
 * Everything else (open hand, pointing down or sideways, fist, victory, partial hand) is 'none' = neutral.
 *
 * Pure function: no DOM, no MediaPipe import, so it is unit-tested with real landmark
 * fixtures (tests/fixtures/hand-landmarks.json).
 */
export const DEFAULT_CLASSIFIER = {
  // tuned on real Hand Landmarker output (tests/fixtures/hand-landmarks.json):
  // curled fingers 0.62–0.84, extended ≥ 1.3 · thumb reach: thumbs-up 0.71–0.80, fist 0.44–0.46
  // thumb straightness: thumbs-up ≥ 0.98, fist 0.80, pointing 0.88 · thumb-tip margin: ≥ 0.56
  maxCurlRatio: 1.0,       // finger curled if |tip − wrist| < ratio × max(|PIP − wrist|, |MCP − wrist|)
  minCurledFingers: 3,     // of index, middle, ring, pinky
  minThumbReach: 0.6,      // |thumb tip − index MCP| / palm size
  minThumbStraight: 0.9,   // |MCP→tip| / (|MCP→IP| + |IP→tip|)
  maxTiltDeg: 65,          // thumb direction vs. image vertical (a natural thumbs-up leans ~30°)
  extremeMargin: 0.2,      // thumb tip beyond every other landmark by margin × palm size (image)
  // v2.8 ☝ point (index finger up). Real landmarks: pointing_up.jpg reach 1.34, straightness 0.955; fist reach 0.72
  pointMinReach: 1.15,     // index tip farther from the wrist than its PIP / MCP by this factor (extended)
  pointMinStraight: 0.9,   // |MCP→tip| / (|MCP→PIP| + |PIP→DIP| + |DIP→tip|)
  pointMaxTiltDeg: 40,     // index direction vs. image vertical (stricter than the thumb: a deliberate pose)
  // v2.9 ✋ palm up (open palm facing the ceiling). Real landmarks: open hand (right_hands.jpg) finger reach 1.30–1.45
  palmMinExtended: 3,      // of index, middle, ring, pinky: reach >= palmMinReach × max(|PIP − wrist|, |MCP − wrist|)
  palmMinReach: 1.12,
  palmMaxTiltDeg: 40,      // palm normal vs. straight up
  // v4.2 ✋ open palm shown to the camera (fingers up): all four fingers extended, upright, palm plane facing the camera
  palmOpenMinExtended: 4,
  palmUprightMaxDeg: 45,   // wrist → middle MCP vs. image up
  palmFaceMaxDeg: 50,      // palm normal vs. the camera axis (either side of the hand)
};

const FINGERS = [[5, 6, 8], [9, 10, 12], [13, 14, 16], [17, 18, 20]];   // MCP, PIP, tip

const sub = (a, b) => a.map((v, i) => v - b[i]);
const len = (v) => Math.hypot(...v);
const dist = (a, b) => len(sub(a, b));

function toArrays(points, scaleX = 1) {
  return points.map((p) => (Array.isArray(p) ? [p[0] * scaleX, p[1], p[2] ?? 0] : [p.x * scaleX, p.y, p.z ?? 0]));
}

/**
 * @param {Array} landmarks  21 normalised image landmarks ({x,y,z} or [x,y,z]; y down)
 * @param {Array} [world]    21 world landmarks (metres, any unit) — preferred for shape tests
 * @param {{aspect?: number, hand?: 'Left'|'Right'}} [frame]  image width / height (normalised x is scaled by it); the
 *        tracker's hand label for this picture (v2.9, needed only by the ✋ palm-up rule)
 * @param {object} [cfg]
 * @returns {{gesture: 'up'|'down'|'point'|'palm'|'none', reason: string, metrics: object}}
 */
export function classifyGesture(landmarks, world, frame = {}, cfg = DEFAULT_CLASSIFIER) {
  const c = { ...DEFAULT_CLASSIFIER, ...cfg };
  if (!landmarks || landmarks.length < 21) return { gesture: 'none', reason: 'incomplete hand', metrics: {} };
  const img = toArrays(landmarks, frame.aspect || 1);
  const shp = world && world.length >= 21 ? toArrays(world) : img;

  // palm size (shape space): wrist–index MCP, wrist–pinky MCP, index MCP–pinky MCP
  const palm = (dist(shp[0], shp[5]) + dist(shp[0], shp[17]) + dist(shp[5], shp[17])) / 3 || 1e-6;

  // 1. curled fingers: the tip is not further from the wrist than its PIP joint (plus slack)
  let curled = 0;
  for (const [mcp, pip, tip] of FINGERS) {
    const reach = dist(shp[tip], shp[0]);
    const ref = Math.max(dist(shp[pip], shp[0]), dist(shp[mcp], shp[0]));
    if (reach < c.maxCurlRatio * ref) curled++;
  }

  // 2. thumb extended
  const thumbReach = dist(shp[4], shp[5]) / palm;
  const thumbStraight = dist(shp[2], shp[4]) / ((dist(shp[2], shp[3]) + dist(shp[3], shp[4])) || 1e-6);

  // 3. thumb direction in the image (y down)
  const v = sub(img[4], img[2]);
  const vl = Math.hypot(v[0], v[1]) || 1e-6;
  const upCos = -v[1] / vl;
  const tilt = Math.acos(Math.min(1, Math.abs(upCos))) * 180 / Math.PI;

  // 4. thumb tip is the extreme point of the hand along the vertical
  const palmImg = (dist(img[0], img[5]) + dist(img[0], img[17]) + dist(img[5], img[17])) / 3 || 1e-6;
  let minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < 21; i++) {
    if (i >= 1 && i <= 4) continue;
    minY = Math.min(minY, img[i][1]); maxY = Math.max(maxY, img[i][1]);
  }
  const m = c.extremeMargin * palmImg;
  const topmost = img[4][1] < minY - m;
  const bottommost = img[4][1] > maxY + m;

  const metrics = {
    curled, thumbReach: +thumbReach.toFixed(3), thumbStraight: +thumbStraight.toFixed(3),
    tiltDeg: +tilt.toFixed(1), upCos: +upCos.toFixed(3), topmost, bottommost,
  };
  let res;
  if (curled < c.minCurledFingers) res = { gesture: 'none', reason: 'fingers not curled', metrics };
  else if (thumbReach < c.minThumbReach || thumbStraight < c.minThumbStraight) res = { gesture: 'none', reason: 'thumb not extended', metrics };
  else if (tilt > c.maxTiltDeg) res = { gesture: 'none', reason: 'thumb not vertical', metrics };
  else if (upCos > 0 && topmost) return { gesture: 'up', reason: 'thumbs up', metrics };
  else if (upCos < 0 && bottommost) return { gesture: 'down', reason: 'thumbs down', metrics };
  else res = { gesture: 'none', reason: 'thumb not the extreme point', metrics };
  // v2.8 ☝ index finger up (only when the pose is not a thumbs gesture)
  const p = pointUp(img, shp, palmImg, c);
  Object.assign(metrics, p.metrics);
  if (p.ok) return { gesture: 'point', reason: 'index finger up', metrics: { ...metrics, tiltDeg: p.metrics.pointTiltDeg } };
  // v4.2 ✋ open palm shown to the camera, fingers up / v2.9 ✋ open palm facing up (world landmarks only: facing is 3D)
  if (world && world.length >= 21) {
    const o = palmOpen(shp, img, c);
    Object.assign(metrics, o.metrics);
    if (o.ok) return { gesture: 'palm', reason: 'open palm to the camera', metrics };
    const q = palmUp(shp, frame.hand, c);
    Object.assign(metrics, q.metrics);
    if (q.ok) return { gesture: 'palm', reason: 'open palm facing up', metrics: { ...metrics, tiltDeg: q.metrics.palmTiltDeg } };
  }
  return res;
}

/** v4.2 ✋: an open hand shown to the camera — four fingers extended, upright in the picture, the palm plane facing the camera. */
function palmOpen(w, img, c) {
  let extended = 0;
  for (const [mcp, pip, tip] of FINGERS) {
    const ref = Math.max(dist(w[pip], w[0]), dist(w[mcp], w[0])) || 1e-6;
    if (dist(w[tip], w[0]) >= c.palmMinReach * ref) extended++;
  }
  const v = sub(img[9], img[0]);
  const upCos = -v[1] / (Math.hypot(v[0], v[1]) || 1e-6);                 // y down: fingers up = +1
  const upright = Math.acos(Math.max(-1, Math.min(1, upCos))) * 180 / Math.PI;
  const a = sub(w[5], w[0]), b = sub(w[17], w[0]);
  const n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const face = Math.acos(Math.min(1, Math.abs(n[2]) / (len(n) || 1e-6))) * 180 / Math.PI;   // plane normal vs. the camera axis
  const metrics = { openExtended: extended, openUprightDeg: +upright.toFixed(1), openFaceDeg: +face.toFixed(1) };
  return { ok: extended >= c.palmOpenMinExtended && upright <= c.palmUprightMaxDeg && face <= c.palmFaceMaxDeg, metrics };
}

/** ✋: an open hand (fingers extended) whose palm faces up. Needs the physical hand to know which side is the palm. */
function palmUp(w, hand, c) {
  let extended = 0;
  for (const [mcp, pip, tip] of FINGERS) {
    const ref = Math.max(dist(w[pip], w[0]), dist(w[mcp], w[0])) || 1e-6;
    if (dist(w[tip], w[0]) >= c.palmMinReach * ref) extended++;
  }
  const a = sub(w[5], w[0]), b = sub(w[17], w[0]);
  const n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const nl = len(n) || 1e-6;
  const sign = hand === 'Right' ? -1 : hand === 'Left' ? 1 : 0;
  const up = sign ? (-sign * n[1]) / nl : 0;                  // cos(angle between the palm direction and straight up, y down)
  const tilt = Math.acos(Math.max(-1, Math.min(1, up))) * 180 / Math.PI;
  const metrics = { palmExtended: extended, palmUpCos: +up.toFixed(3), palmTiltDeg: +tilt.toFixed(1) };
  return { ok: !!sign && extended >= c.palmMinExtended && tilt <= c.palmMaxTiltDeg, metrics };
}

/** ☝: index extended and straight, the other three fingers curled, index up and its tip the topmost point. */
function pointUp(img, shp, palmImg, c) {
  const reach = dist(shp[8], shp[0]);
  const ref = Math.max(dist(shp[6], shp[0]), dist(shp[5], shp[0])) || 1e-6;
  const extended = reach >= c.pointMinReach * ref;
  const straight = dist(shp[5], shp[8]) / ((dist(shp[5], shp[6]) + dist(shp[6], shp[7]) + dist(shp[7], shp[8])) || 1e-6);
  let others = 0;
  for (const [mcp, pip, tip] of FINGERS.slice(1)) {
    const r = dist(shp[tip], shp[0]);
    if (r < c.maxCurlRatio * Math.max(dist(shp[pip], shp[0]), dist(shp[mcp], shp[0]))) others++;
  }
  const v = sub(img[8], img[5]);
  const vl = Math.hypot(v[0], v[1]) || 1e-6;
  const upCos = -v[1] / vl;
  const tilt = Math.acos(Math.min(1, Math.abs(upCos))) * 180 / Math.PI;
  let minY = Infinity;
  for (let i = 0; i < 21; i++) if (i < 6 || i > 8) minY = Math.min(minY, img[i][1]);
  const topmost = img[8][1] < minY - c.extremeMargin * palmImg;
  const metrics = { pointReach: +(reach / ref).toFixed(3), pointStraight: +straight.toFixed(3), othersCurled: others, pointTiltDeg: +tilt.toFixed(1), pointTop: topmost };
  return { ok: extended && straight >= c.pointMinStraight && others === 3 && upCos > 0 && tilt <= c.pointMaxTiltDeg && topmost, metrics };
}
