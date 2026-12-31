import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { AIRFLOW, CABLE, CAULK, DIMS, DRILL_EXT, GASKET, INSPECT, KIT_VIEW, MARKER_STYLE, NEEDLE, PRESS_ARROW, RIVET_GUN_STYLE, SPIN_ARROW, STORAGE } from './standards.js';
import { applyToolColourFixes } from './toolFixes.js';

/**
 * UnitRig — applies the unit-installation tracks (v2.0) to the scene.
 *
 * Everything works in the MODEL frame (the GLB root: metres, Y up, front = +X), exactly as
 * pipeline/unit/build_unit.py wrote the tracks:
 *   parts  keys [t, Tx,Ty,Tz, qx,qy,qz,qw, angle, ease]: delta D = Tr(T)·R(q)·Tr(P)·Rot(axis,angle)·Tr(−P)
 *          applied to the part's CAD pose (D = identity is the installed CAD position)
 *   tools  keys [t, px,py,pz, qx,qy,qz,qw]: pose of the tool's working frame (origin = working point,
 *          +Y into the tool); `sub` channels drive the tool's moving components
 *   fx     silicone bead, marker line, rivet mandrels, decals; v2.1: spinArrow = orange curved
 *          arrow around a fastener axis shown only while it is being tightened (the drill body and
 *          socket stay still — the CAD fastener geometry is never altered to fake a rotation)
 *
 * v2.2: effects can be attached to a part (`attach`: node id) — stickers, the silicone door gasket,
 *       tightening marks made on the bench — and follow that part's rigid motion (translation + rotation
 *       of its track, not the spin about its own axis) in every step and in the components view;
 *       motor leads ('cable', group 'leads': the latest step's group is shown), dimension call-outs
 *       ('dims'), upward airflow ('airflow'); crimper / ratchet / tap-drill tools; drill socket extension.
 *
 * The rig only moves objects; visibility of not-yet-installed parts is the Appearance state
 * (main.js), so materials, x-ray and selection keep working as in the parts tutorial.
 */
const ease = (u) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);
/** v2.3: eased vector / number keys [[t, x, y, z] …] / [[t, v] …] (t = Infinity: last key). */
function keyVec(k, t, out) {
  if (t === Infinity) { const l = k[k.length - 1]; return out.set(l[1], l[2], l[3]); }
  const [i, u0] = seg(k, t); const a = k[i], b = k[Math.min(i + 1, k.length - 1)]; const u = ease(u0);
  return out.set(a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u, a[3] + (b[3] - a[3]) * u);
}
function keyNum(k, t) {
  if (t === Infinity) return k[k.length - 1][1];
  const [i, u0] = seg(k, t); const a = k[i], b = k[Math.min(i + 1, k.length - 1)];
  return a[1] + (b[1] - a[1]) * ease(u0);
}
/** v4.5: keys [t, a, b, ease] → [a, b] at t — eased into a key only where it says so (screw turns stay linear, rule A5). */
function keyPair(k, t) {
  const L = k[k.length - 1];
  if (t === Infinity || t >= L[0]) return [L[1], L[2]];
  if (t <= k[0][0]) return [k[0][1], k[0][2]];
  const [i, u0] = seg(k, t); const a = k[i], b = k[Math.min(i + 1, k.length - 1)]; const u = b[3] ? ease(u0) : u0;
  return [a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
}
const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const _mc = new THREE.Matrix4(), _mc2 = new THREE.Matrix4(), _mcar = new THREE.Matrix4();   // v3.0 carrier
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _Y = new THREE.Vector3(0, 1, 0);

/** Interpolate a keyed channel; returns [index, u] of the segment containing t. */
function seg(keys, t) {
  if (t <= keys[0][0]) return [0, 0];
  const n = keys.length;
  if (t >= keys[n - 1][0]) return [n - 2 < 0 ? 0 : n - 2, 1];
  let i = 0;
  while (i < n - 2 && t > keys[i + 1][0]) i++;
  const span = keys[i + 1][0] - keys[i][0];
  return [i, span > 0 ? (t - keys[i][0]) / span : 1];
}

/**
 * v2.1 rivet-gun materials (the supplied STEP has no colours): orange housing accents, satin steel
 * functional parts, dark contrasting grip / guard / battery. Original geometry untouched; the grip
 * is told apart from the housing by a per-vertex colour (tool frame x < −60 mm), so no texture
 * is needed (the model has no UVs) — nothing extra to download. Matte to satin, never glossy.
 */
function styleRivetGun(nodes) {
  const pbr = (color, metalness, roughness, extra = {}) => new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra });
  const { orange: ORANGE, rubber: RUBBER, gripBelowX, housing, parts } = RIVET_GUN_STYLE;   // standards.js
  const M = { s1: null };                                  // housing + grip: vertex colours below
  for (const [k, [c, me, ro]] of Object.entries(parts)) M[k] = pbr(c, me, ro);
  for (const [name, node] of Object.entries(nodes)) {
    const k = (name.match(/__(s\d+)$/) || [])[1];
    if (!k || !(k in M)) continue;
    node.traverse((o) => {
      if (!o.isMesh) return;
      if (M[k]) { o.material = M[k]; return; }
      const pos = o.geometry.attributes.position, n = pos.count;
      const col = new Float32Array(n * 3), a = new THREE.Color(ORANGE), b = new THREE.Color(RUBBER);
      // positions are quantised (gltfpack): take them to the tool frame with the mesh's own transform
      let root = o; while (root.parent) root = root.parent;
      root.updateMatrixWorld(true);
      const Mw = o.matrixWorld, v = new THREE.Vector3();
      for (let i = 0; i < n; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(Mw);
        const c = v.x < gripBelowX ? b : a;                // metres, tool frame: grip behind the head housing
        col[3 * i] = c.r; col[3 * i + 1] = c.g; col[3 * i + 2] = c.b;
      }
      o.geometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
      o.material = pbr(housing[0], housing[1], housing[2], { vertexColors: true });
    });
  }
}

/**
 * v2.5 marker: the supplied model has no colours — barrel in the orange of the other tools (same satin finish),
 * the writing tip dark. Geometry untouched; per-vertex colour by tool-frame height (the model has no UVs).
 */
function styleMarker(root) {
  const { orange, finish, tip, tipBelowY } = MARKER_STYLE;
  root.updateMatrixWorld(true);
  const a = new THREE.Color(orange), b = new THREE.Color(tip), v = new THREE.Vector3();
  root.traverse((o) => {
    if (!o.isMesh) return;
    const pos = o.geometry.attributes.position, n = pos.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
      const c = v.y < tipBelowY ? b : a;
      col[3 * i] = c.r; col[3 * i + 1] = c.g; col[3 * i + 2] = c.b;
    }
    o.geometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
    o.material = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, metalness: finish[0], roughness: finish[1],
      flatShading: !o.geometry.attributes.normal });
  });
}

/** Orange curved arrow (270° arc + head) about +Z of its group, radius r (m). sense: -1 = clockwise seen from +Z. */
function makeSpinArrow(r, sense) {
  const A = SPIN_ARROW;                                    // standards.js
  const mat = new THREE.MeshBasicMaterial({ color: A.colour, transparent: true, opacity: 0, depthWrite: false });
  const tube = Math.max(A.minTube, r * A.tubeShare);
  const arc = A.arc;
  const g = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.TorusGeometry(r, tube, A.radialSegments, A.tubularSegments, arc), mat);
  const head = new THREE.Mesh(new THREE.ConeGeometry(tube * A.headRadius, tube * A.headLength, A.headSegments), mat);
  // the head points along the direction of motion: at angle 0 towards −θ (clockwise) or at the arc end towards +θ
  const th = sense < 0 ? 0 : arc;
  head.position.set(r * Math.cos(th), r * Math.sin(th), 0);
  const tang = new THREE.Vector3(-Math.sin(th), Math.cos(th), 0).multiplyScalar(sense < 0 ? -1 : 1);
  head.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tang);
  head.position.addScaledVector(tang, tube * A.headOffset);
  for (const m of [ring, head]) { m.raycast = () => {}; m.renderOrder = A.renderOrder; g.add(m); }
  g.userData.mat = mat;
  return g;
}

/** v3.1: straight orange push arrow, tip at the group origin, pointing along -Y of the group (length L metres). */
function makePressArrow(L) {
  const A = PRESS_ARROW;
  const mat = new THREE.MeshBasicMaterial({ color: A.colour, transparent: true, opacity: 0, depthWrite: false });
  const g = new THREE.Group();
  const shaftL = Math.max(0.001, L - A.headLength);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(A.shaft, A.shaft, shaftL, A.segments), mat);
  shaft.position.y = A.headLength + shaftL / 2;
  const head = new THREE.Mesh(new THREE.ConeGeometry(A.headRadius, A.headLength, A.segments), mat);
  head.rotation.x = Math.PI;                      // the cone tip down, at the origin
  head.position.y = A.headLength / 2;
  for (const m of [shaft, head]) { m.raycast = () => {}; m.renderOrder = A.renderOrder; g.add(m); }
  g.userData.mat = mat;
  return g;
}

/** Text label for the dimension call-outs: canvas texture on a plane (height h metres). */
function makeLabel(text, h) {
  const c = document.createElement('canvas'); const ctx = c.getContext('2d');
  ctx.font = DIMS.font; const w = Math.ceil(ctx.measureText(text).width) + 28;
  c.width = w; c.height = 88;
  ctx.font = DIMS.font; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
  ctx.lineJoin = 'round'; ctx.lineWidth = 12; ctx.strokeStyle = DIMS.halo; ctx.strokeText(text, w / 2, 46);
  ctx.fillStyle = DIMS.textColour; ctx.fillText(text, w / 2, 46);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(h * 1.6 * w / 88, h * 1.6), mat);
  m.raycast = () => {}; m.renderOrder = DIMS.renderOrder;
  return m;
}

/** Thin cylinder between two points (dimension lines). */
function segMesh(a, b, r, mat) {
  const A = new THREE.Vector3().fromArray(a), B = new THREE.Vector3().fromArray(b);
  const L = A.distanceTo(B); const g = new THREE.CylinderGeometry(r, r, L, 6, 1, true);
  const m = new THREE.Mesh(g, mat); m.position.copy(A).add(B).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
  m.raycast = () => {}; m.renderOrder = DIMS.renderOrder;
  return m;
}

/** Rectangular-section strip swept along a path on a face (door gasket; v2.3: tape strips, open paths). */
function gasketGeometry(points, normal, section, width = section, closed = true) {
  const P = points.map((p) => new THREE.Vector3().fromArray(p)); const n = new THREE.Vector3().fromArray(normal).normalize();
  const N = P.length, h = section / 2, hw = width / 2, pos = [], idx = [];
  for (let i = 0; i < N; i++) {
    const a = closed ? P[(i - 1 + N) % N] : P[Math.max(0, i - 1)], c = closed ? P[(i + 1) % N] : P[Math.min(N - 1, i + 1)];
    const t = c.clone().sub(a).normalize();
    const b = new THREE.Vector3().crossVectors(t, n).normalize();
    for (const [u, v] of [[1, 1], [1, -1], [-1, -1], [-1, 1]]) {
      const q = P[i].clone().addScaledVector(n, u * h).addScaledVector(b, v * hw); pos.push(q.x, q.y, q.z);
    }
  }
  for (let i = 0; i < N - 1; i++) for (let k = 0; k < 4; k++) {
    const a = i * 4 + k, b = i * 4 + ((k + 1) % 4), c = (i + 1) * 4 + k, d = (i + 1) * 4 + ((k + 1) % 4);
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  g.computeVertexNormals();
  return { g, segs: N - 1 };
}

export class UnitRig {
  constructor({ viewer, model, loaded, base = 'assets/unit/' }) {
    this.viewer = viewer; this.model = model; this.loaded = loaded; this.base = base;
    this.root = loaded.root;                       // model frame
    this.fxRoot = new THREE.Group(); this.fxRoot.name = 'unit-fx';
    this.root.add(this.fxRoot);
    this.stageRoot = new THREE.Group(); this.stageRoot.name = 'unit-stage';   // v2.5: static surroundings (storage rack, stored units)
    this.root.add(this.stageRoot);
    this.carrierOff = new THREE.Vector3();         // v2.5: rigid offset of the whole unit (storage step)
    this.carrier = new THREE.Matrix4();            // v3.0: rigid pose of the whole unit (identity = assembly position)
    this.carrierInv = new THREE.Matrix4();
    this.tools = {};                               // id -> { group, nodes:{name:Object3D}, base:{name:Matrix4}, info }
    this.parts = new Map();                        // nid -> { obj, L0, A, Ainv }
    this.moved = new Set();
    this.fx = new Map();                           // step index -> [fx objects]
    this.follow = new Map();                       // v2.2: nid -> rigid motion (Matrix4) of the part now
    this.decalAlpha = 1;
    this.ready = this.#loadTools();
    this.#indexParts();
  }

  #indexParts() {
    this.root.updateMatrixWorld(true);
    const rootInv = new THREE.Matrix4().copy(this.root.matrixWorld).invert();
    for (const id of this.model.partIds) {
      const o = this.loaded.objects.get(id);
      const A = new THREE.Matrix4().multiplyMatrices(rootInv, o.parent.matrixWorld);   // parent in model frame
      o.updateMatrix();
      this.parts.set(id, { obj: o, L0: o.matrix.clone(), A, Ainv: A.clone().invert() });
    }
  }

  async #loadTools() {
    const res = await fetch(this.base + 'tools/tools.json');
    if (!res.ok) throw new Error('tools.json missing');
    this.toolInfo = (await res.json()).tools;
    const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
    await Promise.all(Object.entries(this.toolInfo).map(async ([id, info]) => {
      const gltf = await loader.loadAsync(this.base + 'tools/' + info.file);
      const group = new THREE.Group(); group.name = `tool-${id}`; group.visible = false;
      group.add(gltf.scene);
      const nodes = {}, base = {};
      gltf.scene.traverse((o) => {
        if (o.isMesh) {
          o.raycast = () => {};                    // tools are never picked
          o.castShadow = false;
        }
        if (o.name) { nodes[o.name] = o; o.updateMatrix(); base[o.name] = o.matrix.clone(); o.matrixAutoUpdate = false; }
      });
      if (id === 'rivetgun') styleRivetGun(nodes);      // before the group joins the scene: tool frame = world
      if (id === 'marker') styleMarker(gltf.scene);       // v2.5: orange like the other tools
      applyToolColourFixes(gltf.scene, id);               // v4.4: the drill's handle foot (coplanar plate, z-fighting)
      this.fxRoot.add(group);
      this.tools[id] = { group, nodes, base, info, inner: gltf.scene };
    }));
    // v4.1: the supplied female ILME connector (mhv_06_lg25.stp → connector/mhv-06-lg25.glb, build_connector.py) for step 16
    try {
      const cr = await fetch(this.base + 'connector/connector.json');
      if (cr.ok) {
        const info = await cr.json();
        const gltf = await loader.loadAsync(this.base + 'connector/' + info.file);
        const nodes = {};
        gltf.scene.traverse((o) => { if (o.isMesh) { o.raycast = () => {}; o.castShadow = true; o.receiveShadow = true; } if (o.name) nodes[o.name] = o; });
        this.connector = { scene: gltf.scene, nodes, info };
      }
    } catch (err) { console.warn('[connector]', err); this.connector = null; }
    // placeholder driver bit for the drill (no bit model was supplied): 1/4 in hex, labelled orange
    const d = this.tools.drill;
    if (d) {
      const g = new THREE.CylinderGeometry(0.00367, 0.00367, 0.11, 6); g.translate(0, 0.055, 0);
      const tip = new THREE.ConeGeometry(0.0034, 0.008, 6); tip.rotateX(Math.PI); tip.translate(0, -0.004 + 0.008, 0);
      const mat = new THREE.MeshStandardMaterial({ color: 0xff8a00, metalness: 0.4, roughness: 0.4 });
      const bit = new THREE.Group(); bit.add(new THREE.Mesh(g, mat), new THREE.Mesh(tip, mat));
      bit.traverse((o) => { if (o.isMesh) o.raycast = () => {}; });
      bit.name = 'placeholder-bit'; bit.visible = false;
      d.group.add(bit); d.bit = bit;
      // v2.2: socket extension bar (not supplied: generic, labelled in the tools list), length set per track
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(DRILL_EXT.r, DRILL_EXT.r, 1, 12), new THREE.MeshStandardMaterial({ color: 0xb3b8bf, metalness: 0.85, roughness: 0.35 }));
      bar.raycast = () => {}; bar.visible = false; d.group.add(bar); d.extBar = bar;
    }
  }

  // ------------------------------------------------------------ parts
  #resetMoved() {
    for (const id of this.moved) this.#setLocal(this.parts.get(id), null);
    this.moved.clear();
    this.follow.clear();
  }

  /** v2.2: rigid motion of a part now (identity when it sits at its CAD pose) — attached effects follow it. */
  followOf(nid) { return this.follow.get(nid) || UnitRig.IDENTITY; }

  #setLocal(p, D) {
    const o = p.obj;
    if (D) _m.multiplyMatrices(p.Ainv, D).multiply(p.A).multiply(p.L0);
    else _m.copy(p.L0);
    _m.decompose(o.position, o.quaternion, o.scale);
    o.matrix.copy(_m);
    o.matrixWorldNeedsUpdate = true;
  }

  #delta(track, t, out, rigid = null) {
    const k = track.keys;
    const [i, u0] = seg(k, t);
    const a = k[i], b = k[Math.min(i + 1, k.length - 1)];
    const u = b[9] ? ease(u0) : u0;
    _v.set(a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u, a[3] + (b[3] - a[3]) * u);
    _q.set(a[4], a[5], a[6], a[7]); _q2.set(b[4], b[5], b[6], b[7]); _q.slerp(_q2, u);
    const ang = a[8] + (b[8] - a[8]) * u;
    out.compose(_v, _q, _s);
    if (rigid) rigid.copy(out);
    if (ang) {
      const P = track._pivot || (track._pivot = new THREE.Vector3().fromArray(track.pivot));
      const ax = track._axis || (track._axis = new THREE.Vector3().fromArray(track.axis).normalize());
      _m2.makeTranslation(P.x, P.y, P.z);
      out.multiply(_m2);
      out.multiply(_m2.makeRotationAxis(ax, ang));
      out.multiply(_m2.makeTranslation(-P.x, -P.y, -P.z));
    }
    return out;
  }

  // ------------------------------------------------------------ tools
  #toolPose(id, tr, t) {
    const tool = this.tools[id]; if (!tool) return;
    const k = tr.keys;
    const vis = t >= k[0][0] - 1e-6 && t <= k[k.length - 1][0] + 1e-6;
    tool.group.visible = vis;
    if (!vis) return;
    const [i, u0] = seg(k, t);
    const a = k[i], b = k[Math.min(i + 1, k.length - 1)];
    const u = ease(u0);
    tool.group.position.set(a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u, a[3] + (b[3] - a[3]) * u);
    _q.set(a[4], a[5], a[6], a[7]); _q2.set(b[4], b[5], b[6], b[7]);
    tool.group.quaternion.copy(_q.slerp(_q2, u));
    const mp = tool.info.movingParts || {};
    const sub = tr.sub || {};
    // socket size / placeholder bit (drill)
    if (id === 'drill') {
      const bit = tr.bit === 'placeholder-hex';
      if (tool.bit) {
        tool.bit.visible = bit;
        // v3.1: the bit turns with the chuck while the drill drives a screw (sub channel 'bit', radians about the tool axis)
        const ch = (tr.sub || {}).bit;
        if (ch) { const [j, w0] = seg(ch, t); const c0 = ch[j], c1 = ch[Math.min(j + 1, ch.length - 1)]; tool.bit.rotation.y = c0[1] + (c1[1] - c0[1]) * w0; }
        else tool.bit.rotation.y = 0;
      }
      const ra = tr.rightAngle;                            // v4.2: right-angle attachment (generic) — the drill lies across the work
      if (tool.bit && ra) tool.bit.visible = false;
      const ext = tr.extension || 0;                       // v2.2: drill body set back on a socket extension
      // v4.4: on an extension the bar runs into the chuck (it carries the drive): the supplied adapter is not shown
      if (tool.nodes['Deep_Socket_9-16in_1-4in_Drive_6pt']) tool.nodes['Deep_Socket_9-16in_1-4in_Drive_6pt'].visible = !bit && !ra;
      if (tool.nodes['Adapter_1-4in_Hex_to_1-4in_Square']) tool.nodes['Adapter_1-4in_Hex_to_1-4in_Square'].visible = !bit && !ra && !(ext > 0);
      if (ra) {
        const g = this.#rightAngle(tool, ra);
        g.visible = true;
        const ch = (tr.sub || {}).bit;                     // the bit turns with the chuck while the screw runs home
        if (ch) { const [j, w0] = seg(ch, t); const c0 = ch[j], c1 = ch[Math.min(j + 1, ch.length - 1)]; g.userData.bit.rotation.y = c0[1] + (c1[1] - c0[1]) * w0; }
        const R = ra.R;
        _m.set(R[0][0], R[0][1], R[0][2], ra.T[0], R[1][0], R[1][1], R[1][2], ra.T[1], R[2][0], R[2][1], R[2][2], ra.T[2], 0, 0, 0, 1);
        _m.decompose(tool.inner.position, tool.inner.quaternion, tool.inner.scale);
      } else {
        if (tool.ra) tool.ra.visible = false;
        tool.inner.position.set(0, ext, ext > 0 ? -DRILL_EXT.chuckZ : 0); tool.inner.quaternion.identity(); tool.inner.scale.set(1, 1, 1);
      }
      tool.inner.updateMatrix();
      if (tool.extBar) {
        tool.extBar.visible = ext > 0;
        if (ext > 0) {                                     // v4.4: from the socket / bit holder up to the chuck's nose (no gap)
          const y0 = DRILL_EXT.from, y1 = DRILL_EXT.chuckNose + ext + DRILL_EXT.into;
          tool.extBar.scale.set(1, y1 - y0, 1); tool.extBar.position.set(0, (y0 + y1) / 2, 0);
        }
      }
    }
    if (id === 'caulking') {                               // v2.2: cartridge contents coloured as the sealant used
      const n = tool.nodes.Silicone_WEICON_HT300_Red;
      if (n) n.traverse((o) => {
        if (!o.isMesh) return;
        if (!o.userData.mat0) o.userData.mat0 = o.material;
        if (tr.sealant) {
          o.userData.mats = o.userData.mats || {};
          o.material = o.userData.mats[tr.sealant] || (o.userData.mats[tr.sealant] = new THREE.MeshStandardMaterial({ color: new THREE.Color(tr.sealant), roughness: 0.5, metalness: 0 }));
        } else o.material = o.userData.mat0;
      });
    }
    for (const [part, def] of Object.entries(mp)) {
      const ch = sub[part];
      let val = 0;
      if (ch) {
        const [j, w0] = seg(ch, t);
        const c0 = ch[j], c1 = ch[Math.min(j + 1, ch.length - 1)];
        const w = c1[2] ? ease(w0) : w0;
        val = c0[1] + (c1[1] - c0[1]) * w;
      }
      const ax = _v.fromArray(def.axis).normalize();
      _m.identity();
      if (def.kind === 'spin' || def.kind === 'screw') {
        const P = _v2.fromArray(def.pivot || [0, 0, 0]);
        _m.makeTranslation(P.x, P.y, P.z).multiply(_m2.makeRotationAxis(ax, val)).multiply(_m2.makeTranslation(-P.x, -P.y, -P.z));
        if (def.kind === 'screw' && def.pitchMm) _m.premultiply(_m2.makeTranslation(...ax.clone().multiplyScalar(-val / (2 * Math.PI) * def.pitchMm * 0.001).toArray()));
      } else if (def.kind === 'slide') {
        const d = def.strokeMm ? val * def.strokeMm * 0.001 : val;
        _m.makeTranslation(ax.x * d, ax.y * d, ax.z * d);
      }
      if (part === 'socket' && tr.socketScale && Math.abs(tr.socketScale - 1) > 1e-3) _m.multiply(_m2.makeScale(tr.socketScale, 1, tr.socketScale));
      if (part === 'socket' && id === 'drill' && tr.extension) _m.premultiply(_m2.makeTranslation(0, -tr.extension, 0));   // socket stays on the fastener
      for (const n of def.nodes) {
        const node = tool.nodes[n]; if (!node) continue;
        node.matrix.multiplyMatrices(_m, tool.base[n]);
        node.matrixWorldNeedsUpdate = true;
      }
    }
  }

  /** v4.2: the right-angle drill attachment (generic, not supplied): 1/4 in hex bit (orange placeholder, as the drill's), gear head,
   *  neck and input shank, tool frame (bit tip at the origin, +Y out of the screw, neck along -X); built once from the track's sizes. */
  #rightAngle(tool, ra) {
    if (tool.ra) return tool.ra;
    const g = new THREE.Group(); g.name = 'right-angle-attachment';
    const steel = new THREE.MeshStandardMaterial({ color: 0x41464d, metalness: 0.7, roughness: 0.38 });
    const bitMat = new THREE.MeshStandardMaterial({ color: 0xff8a00, metalness: 0.4, roughness: 0.4 });
    const r = ra.bitAF / Math.sqrt(3);
    const bg = new THREE.CylinderGeometry(r, r, ra.bitLen + 0.004, 6); bg.translate(0, (ra.bitLen + 0.004) / 2, 0);
    const bit = new THREE.Mesh(bg, bitMat);
    const [hx, hy, hz] = ra.head, yc = ra.bitLen + hy / 2;
    const hg = new THREE.BoxGeometry(hx, hy, hz); hg.translate(0, yc, 0);
    const ng = new THREE.CylinderGeometry(ra.neckR, ra.neckR * 0.92, ra.neckLen, 24); ng.rotateZ(Math.PI / 2); ng.translate(-(hx / 2 + ra.neckLen / 2), yc, 0);
    const sg = new THREE.CylinderGeometry(r, r, ra.shank + 0.002, 6); sg.rotateZ(Math.PI / 2); sg.translate(-(hx / 2 + ra.neckLen + ra.shank / 2), yc, 0);
    g.add(bit, new THREE.Mesh(hg, steel), new THREE.Mesh(ng, steel), new THREE.Mesh(sg, steel));
    g.traverse((o) => { if (o.isMesh) o.raycast = () => {}; });
    g.userData.bit = bit; g.visible = false;
    tool.group.add(g); tool.ra = g;
    return g;
  }

  // ------------------------------------------------------------ effects
  #buildFx(index) {
    if (this.fx.has(index)) return this.fx.get(index);
    const step = this.model.steps[index];
    const out = [];
    for (const f of step.tracks.fx) {
      if (f.type === 'bead' || f.type === 'line') {
        const pts = f.points.map((p) => new THREE.Vector3().fromArray(p));
        const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
        const segs = Math.max(8, pts.length * (f.type === 'bead' ? 3 : 6));
        const radial = f.type === 'bead' ? 10 : 6;
        const r = (f.type === 'bead' ? f.diameter : f.width) / 2;
        const geo = new THREE.TubeGeometry(curve, segs, r, radial, false);
        const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(f.colour), roughness: f.type === 'bead' ? 0.35 : 0.6, metalness: 0 });
        const mesh = new THREE.Mesh(geo, mat); mesh.raycast = () => {};
        mesh.userData = { fx: f, segs, radial };
        if (f.attach !== undefined) mesh.matrixAutoUpdate = false;
        out.push(mesh);
      } else if (f.type === 'gasket') {
        const { g, segs } = gasketGeometry(f.points, f.normal, f.section, f.width ?? f.section, f.closed !== false);
        const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: new THREE.Color(f.colour), roughness: GASKET.roughness, metalness: 0 }));
        mesh.raycast = () => {}; mesh.matrixAutoUpdate = false;
        mesh.userData = { fx: f, segs };
        out.push(mesh);
      } else if (f.type === 'cable') {
        out.push(this.#buildCable(f));
      } else if (f.type === 'prop') {
        // v2.3: presentation element (worktable, supports) — shown only while its step plays, never assembled
        const g = new THREE.Group(); g.userData = { fx: f };
        for (const b of f.boxes) {
          const m = new THREE.Mesh(new THREE.BoxGeometry(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]),
            // v3.1: pushed back in depth — a part resting on a prop (the thin bellmouth plate on its supports) never shows the prop
            // through itself on low-precision depth buffers
            new THREE.MeshStandardMaterial({ color: new THREE.Color(b.colour), roughness: b.rough ?? 0.85, metalness: b.metal ?? 0.05,
              polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 4 }));
          m.position.set((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2);
          m.raycast = () => {}; m.receiveShadow = true; g.add(m);
        }
        out.push(g);
      } else if (f.type === 'ziptie') {
        out.push(this.#buildZipTie(f));
      } else if (f.type === 'dims') {
        const g = new THREE.Group(); g.userData = { fx: f };
        const mat = new THREE.MeshBasicMaterial({ color: DIMS.colour, transparent: true, opacity: 1, depthWrite: false });
        for (const [a, b] of f.segments) g.add(segMesh(a, b, f.width / 2, mat));
        for (const [p, v] of f.arrows) {
          const c = new THREE.Mesh(new THREE.ConeGeometry(f.arrow * 0.3, f.arrow, 10), mat);
          const dir = new THREE.Vector3().fromArray(v).normalize();
          c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
          c.position.fromArray(p).addScaledVector(dir, -f.arrow / 2); c.raycast = () => {}; c.renderOrder = DIMS.renderOrder; g.add(c);
        }
        for (const L of f.labels) {
          const m = makeLabel(L.text, f.textH);
          const n = new THREE.Vector3().fromArray(L.normal), up = new THREE.Vector3().fromArray(L.up), right = new THREE.Vector3().fromArray(L.right);
          m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, n));
          m.position.fromArray(L.pos); g.add(m);
        }
        for (const r of f.refs) {
          const ring = new THREE.Mesh(new THREE.TorusGeometry(DIMS.refRadius, f.width * 0.7, 6, 24), mat);
          ring.position.fromArray(r); ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0));
          const dot = new THREE.Mesh(new THREE.SphereGeometry(f.width * 1.6, 8, 6), mat); dot.position.fromArray(r);
          for (const o of [ring, dot]) { o.raycast = () => {}; o.renderOrder = DIMS.renderOrder; g.add(o); }
        }
        g.userData.mats = [mat, ...g.children.filter((o) => o.material && o.material.map).map((o) => o.material)];
        if (f.attach !== undefined) g.matrixAutoUpdate = false;
        out.push(g);
      } else if (f.type === 'airflow') {
        const g = new THREE.Group(); g.userData = { fx: f, arrows: [] };
        const mat = new THREE.MeshBasicMaterial({ color: AIRFLOW.colour, transparent: true, opacity: 0, depthWrite: false });
        const L = f.length, hs = AIRFLOW.headShare;
        const shaft = new THREE.CylinderGeometry(AIRFLOW.shaftRadius, AIRFLOW.shaftRadius, L * (1 - hs), 8); shaft.translate(0, L * (1 - hs) / 2, 0);
        const head = new THREE.ConeGeometry(AIRFLOW.headRadius, L * hs, 12); head.translate(0, L * (1 - hs) + L * hs / 2, 0);
        // one stream per path: polyline with cumulative arc length; the arrows travel along it, tangent-aligned
        f.paths.forEach((P, c) => {
          const pts = P.map((p) => new THREE.Vector3().fromArray(p)), cum = [0];
          for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
          const H = cum[cum.length - 1], path = { pts, cum, H };
          const per = Math.ceil(H / f.spacing);
          for (let j = 0; j < per; j++) {
            const a = new THREE.Group(); a.add(new THREE.Mesh(shaft, mat), new THREE.Mesh(head, mat));
            a.traverse((o) => { if (o.isMesh) { o.raycast = () => {}; o.renderOrder = AIRFLOW.renderOrder; } });
            a.userData = { path, s0: j * f.spacing + (c % 2) * f.spacing / 2 };
            g.add(a); g.userData.arrows.push(a);
          }
        });
        g.userData.mat = mat;
        out.push(g);
      } else if (f.type === 'mandrels') {
        for (const it of f.items) {
          const g = new THREE.CylinderGeometry(0.00095, 0.00095, 0.024, 8); g.translate(0, 0.012, 0);
          const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xb8bcc2, metalness: 0.8, roughness: 0.3 }));
          m.raycast = () => {};
          m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3().fromArray(it.axis).normalize());
          m.userData = { fx: { type: 'mandrel', ...it } };
          out.push(m);
        }
      } else if (f.type === 'spinArrow') {
        const g = makeSpinArrow(f.radius, f.sense ?? -1);
        const ax = new THREE.Vector3().fromArray(f.axis).normalize();
        g.position.fromArray(f.centre);
        g.userData.baseQ = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), ax);
        g.quaternion.copy(g.userData.baseQ);
        g.userData.fx = f; g.userData.axis = ax;
        out.push(g);
      } else if (f.type === 'pressArrow') {
        const g = makePressArrow(f.length);
        g.position.fromArray(f.tip);
        g.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3().fromArray(f.axis).normalize());
        g.userData.fx = f; g.userData.tip = new THREE.Vector3().fromArray(f.tip); g.userData.axis = new THREE.Vector3().fromArray(f.axis).normalize();
        out.push(g);
      } else if (f.type === 'needle') {
        out.push(this.#buildNeedle(f));
      } else if (f.type === 'inspect') {
        out.push(this.#buildInspect(f));
      } else if (f.type === 'caulk') {
        out.push(this.#buildCaulk(f));
      } else if (f.type === 'coupler') {
        out.push(this.#buildCoupler(f));
      } else if (f.type === 'storage') {
        // v2.5: workshop storage — pallet rack (boxes) under the static stage root; the stored copies are built on first use
        const g = new THREE.Group(); g.userData = { fx: f };
        for (const b of f.boxes) {
          const m = new THREE.Mesh(new THREE.BoxGeometry(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]),
            new THREE.MeshStandardMaterial({ color: new THREE.Color(b.colour), roughness: b.rough ?? 0.8, metalness: b.metal ?? 0.05 }));
          m.position.set((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2);
          m.raycast = () => {}; m.receiveShadow = true; g.add(m);
        }
        out.push(g);
      } else if (f.type === 'decal') {
        const tex = new THREE.TextureLoader().load(this.base + 'decals/' + f.file, () => this.viewer.requestRender());
        tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
        const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: 0.55, metalness: 0,
          polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
        const m = new THREE.Mesh(new THREE.PlaneGeometry(f.width, f.height), mat);
        m.raycast = () => {};
        const n = new THREE.Vector3().fromArray(f.normal).normalize(), up = new THREE.Vector3().fromArray(f.up).normalize();
        const right = new THREE.Vector3().crossVectors(up, n);
        m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, n));
        m.userData = { fx: f, normal: n, centre: new THREE.Vector3().fromArray(f.centre) };
        if (f.attach !== undefined) { m.matrixAutoUpdate = false; m.userData.local = new THREE.Matrix4(); }
        out.push(m);
      }
    }
    for (const o of out) { o.visible = false; (o.userData.fx.type === 'storage' || o.userData.fx.static ? this.stageRoot : this.fxRoot).add(o); }   // v3.0: static props stay when the unit turns
    this.fx.set(index, out);
    return out;
  }

  /**
   * The female ILME connector (supply side). v4.1 (f.model): the supplied STEP model (connector/mhv-06-lg25.glb: housing, single
   * locking lever turning about its pivot pins, pins). v4.0 fallback (no model file): copies of the hood meshes at their CAD pose
   * under the build's matrices (mirrored at the mating face, the body shortened, the gland moved to its end) and two stainless
   * levers. Attached to the hood (follows it in every later step); keys = its rise to the mated pose, lever = lever angle.
   */
  #buildCoupler(f) {
    const g = new THREE.Group(); g.userData = { fx: f, local: new THREE.Matrix4(), levers: [] };
    g.matrixAutoUpdate = false;
    if (f.model && this.connector) {
      // v4.1: the supplied STEP model (connector frame → model frame at the mated pose: f.frame, row-major, metres); its lever
      // turns about its pivot pins (connector.json lever.pivot / axis) — keys f.lever [t, rad], 0 = locked (as modelled)
      const C = this.connector, F = new THREE.Group(); F.matrixAutoUpdate = false; F.matrix.set(...f.frame);
      const body = C.nodes.body.clone(), pins = C.nodes.pins ? C.nodes.pins.clone() : null;
      const pv = new THREE.Vector3().fromArray(C.info.lever.pivot);
      const hinge = new THREE.Group(); hinge.position.copy(pv); hinge.userData.sign = 1;
      const lever = C.nodes.lever.clone(); lever.position.sub(pv);
      hinge.add(lever); F.add(body, hinge); if (pins) F.add(pins);
      if (C.nodes.gland) {                                 // v4.2: the M25 cable gland in the entry (the supplied gland model scaled to M25)
        // v4.5: screwed in on its own axis (connector +Y through the entry centre): f.gland [t, offset m, angle rad, ease]
        const gp = new THREE.Group(); gp.add(C.nodes.gland.clone()); F.add(gp); g.userData.gland = gp;
      }
      g.add(F); g.userData.levers.push(hinge); g.userData.model = F;
      return g;
    }
    this.root.updateMatrixWorld(true);
    const S = new THREE.Matrix4(), P = new THREE.Matrix4(), rel = new THREE.Matrix4(), inv = new THREE.Matrix4(), M = new THREE.Matrix4();
    const N = new THREE.Matrix3(), v = new THREE.Vector3();
    for (const src of f.src) {
      const p = this.parts.get(src.node); if (!p) continue;
      S.set(...src.m);
      P.multiplyMatrices(p.A, p.L0);                                       // the node at its CAD pose, model frame
      inv.copy(p.obj.matrixWorld).invert();
      p.obj.traverse((m) => {
        if (!m.isMesh || !m.geometry.attributes.position) return;
        rel.multiplyMatrices(inv, m.matrixWorld);                           // the mesh within its node (pose independent)
        M.multiplyMatrices(S, P).multiply(rel);
        const src2 = m.geometry, A = src2.attributes.position, n = A.count, pos = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) { v.fromBufferAttribute(A, i).applyMatrix4(M); pos[3 * i] = v.x; pos[3 * i + 1] = v.y; pos[3 * i + 2] = v.z; }
        const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        if (src2.attributes.normal) {
          N.getNormalMatrix(M); const Q = src2.attributes.normal, nor = new Float32Array(n * 3);
          for (let i = 0; i < n; i++) { v.fromBufferAttribute(Q, i).applyMatrix3(N).normalize(); nor[3 * i] = v.x; nor[3 * i + 1] = v.y; nor[3 * i + 2] = v.z; }
          geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
        }
        const idx = src2.index ? Uint32Array.from({ length: src2.index.count }, (_, i) => src2.index.getX(i)) : Uint32Array.from({ length: n }, (_, i) => i);
        if (M.determinant() < 0) for (let i = 0; i + 2 < idx.length; i += 3) { const b = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = b; }   // mirrored: keep faces outward
        geo.setIndex(new THREE.BufferAttribute(idx, 1));
        if (!src2.attributes.normal) geo.computeVertexNormals();
        const b0 = m.userData.baseMaterial || m.material, b = Array.isArray(b0) ? b0[0] : b0;
        const mat = new THREE.MeshStandardMaterial({ color: src.colour ? new THREE.Color(src.colour) : b && b.color ? b.color.clone() : new THREE.Color(0x8a8d91),
          roughness: b && b.roughness !== undefined ? b.roughness : 0.6, metalness: src.colour ? 0.05 : b && b.metalness !== undefined ? b.metalness : 0.1 });
        const mesh = new THREE.Mesh(geo, mat); mesh.raycast = () => {}; mesh.castShadow = true; mesh.receiveShadow = true;
        g.add(mesh);
      });
    }
    const steel = new THREE.MeshStandardMaterial({ color: new THREE.Color(f.leverColour || '#c9ccd1'), metalness: 0.85, roughness: 0.32 });
    for (const L of f.levers || []) {
      const pivot = new THREE.Group(); pivot.position.fromArray(L.pivot); pivot.userData.sign = L.sign;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(L.size[0], L.len, L.size[1]), steel);
      bar.position.set(0, L.len / 2 - L.size[0] * 0.5, 0); bar.raycast = () => {}; bar.castShadow = true;
      const hook = new THREE.Mesh(new THREE.BoxGeometry(L.size[0], L.size[1] * 1.6, L.size[1] * 2.2), steel);   // the hook over the hood peg
      hook.position.set(0, L.len - L.size[0] * 0.5, -L.sign * L.size[1] * 0.6); hook.raycast = () => {};
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(L.size[1] * 0.9, L.size[1] * 0.9, L.size[1] * 2.6, 16), steel);
      pin.rotation.x = Math.PI / 2; pin.raycast = () => {};
      pivot.add(bar, hook, pin); g.add(pivot); g.userData.levers.push(pivot);
    }
    return g;
  }

  /** v2.5 gauge pointer (not in the CAD): thin blade + counterweight tail + hub, turning about the dial normal. */
  /** v2.6 step-1 inspection: per face of the orbit a group of orange tubes (bend lines) and rings (rivet heads). */
  #buildInspect(f) {
    const g = new THREE.Group(); g.userData = { fx: f, faces: [] };
    const up = new THREE.Vector3(0, 1, 0), a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3();
    for (const face of f.faces) {
      const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(f.colour), transparent: true, opacity: 0, depthWrite: false });
      const parts = [];
      for (const s of face.bends) {
        a.fromArray(s, 0); b.fromArray(s, 3); d.subVectors(b, a);
        const c = new THREE.CylinderGeometry(f.bendR, f.bendR, d.length(), 10, 1, false);
        c.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, d.clone().normalize()));
        c.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
        parts.push(c);
      }
      for (const r of face.rings) {
        const t = new THREE.TorusGeometry(f.ringR, INSPECT.ringTube, 8, 28);
        t.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(r[3], r[4], r[5]).normalize()));
        t.translate(r[0], r[1], r[2]);
        parts.push(t);
      }
      const m = new THREE.Mesh(parts.length ? mergeGeometries(parts) : new THREE.BufferGeometry(), mat);
      m.raycast = () => {}; m.renderOrder = 3; m.visible = false;
      m.userData = { t: face.t };
      g.add(m); g.userData.faces.push(m);
    }
    return g;
  }

  /** v4.2 step-1 caulking: one tube per joint (unit length along +Y, scaled by the drawing progress) and a bead at its growing end. */
  #buildCaulk(f) {
    const g = new THREE.Group(); g.userData = { fx: f, seams: [] };
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(f.colour), transparent: true, opacity: CAULK.opacity, depthWrite: false });
    const tube = new THREE.CylinderGeometry(f.r, f.r, 1, 10, 1, false); tube.translate(0, 0.5, 0);
    const bead = new THREE.SphereGeometry(f.r * CAULK.tip, 12, 8);
    const up = new THREE.Vector3(0, 1, 0);
    for (const s of f.seams) {
      const a = new THREE.Vector3(s[0], s[1], s[2]), b = new THREE.Vector3(s[3], s[4], s[5]), d = new THREE.Vector3().subVectors(b, a);
      const m = new THREE.Mesh(tube, mat), tip = new THREE.Mesh(bead, mat);
      m.position.copy(a); m.quaternion.setFromUnitVectors(up, d.clone().normalize());
      for (const o of [m, tip]) { o.raycast = () => {}; o.renderOrder = 3; o.visible = false; }
      m.userData = { t: [s[6], s[7]], len: d.length(), a, d, tip };
      g.add(m, tip); g.userData.seams.push(m);
    }
    g.userData.mat = mat;
    return g;
  }

  #buildNeedle(f) {
    const g = new THREE.Group(); g.userData = { fx: f };
    const mat = new THREE.MeshStandardMaterial({ color: NEEDLE.colour, roughness: NEEDLE.roughness, metalness: 0.1 });
    const w = f.width / 2, sh = new THREE.Shape();
    sh.moveTo(-f.tail, -w * 2.2); sh.lineTo(-f.tail * 0.35, -w * 2.6); sh.lineTo(0, -w); sh.lineTo(f.length, -w * 0.3);
    sh.lineTo(f.length, w * 0.3); sh.lineTo(0, w); sh.lineTo(-f.tail * 0.35, w * 2.6); sh.lineTo(-f.tail, w * 2.2); sh.closePath();
    const blade = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: f.thick, bevelEnabled: false }), mat);
    const hg = new THREE.CylinderGeometry(f.hub, f.hub, f.thick * 2.4, 20); hg.rotateX(Math.PI / 2); hg.translate(0, 0, f.thick * 1.2);
    const hub = new THREE.Mesh(hg, new THREE.MeshStandardMaterial({ color: NEEDLE.hub, metalness: 0.8, roughness: 0.3 }));
    const spin = new THREE.Group(); spin.add(blade, hub); g.add(spin);
    for (const m of [blade, hub]) m.raycast = () => {};
    const Z = new THREE.Vector3().fromArray(f.normal).normalize(), X = new THREE.Vector3().fromArray(f.zero).normalize();
    const Y = new THREE.Vector3().crossVectors(Z, X);
    g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
    g.position.fromArray(f.centre);
    g.userData.spin = spin;
    if (f.attach !== undefined) { g.matrixAutoUpdate = false; g.userData.local = new THREE.Matrix4().compose(g.position, g.quaternion, _s.set(1, 1, 1)); }
    return g;
  }

  /** v2.5: rigid offset of the whole unit (parts, effects, tools) — the stage (storage rack, stored copies) stays put. */
  #setCarrier(x, y, z) { this.#setCarrierMatrix(_mc.makeTranslation(x, y, z)); }

  /**
   * v3.0: rigid pose of the whole unit (model frame → stage frame) — the unit turned over in steps 20 and 21. Every child of
   * the model root except the static stage keeps its own base transform B and is set to C · B; parts whose keys are given in
   * the stage frame (stageUntil) are premultiplied by C⁻¹ in apply().
   */
  #setCarrierMatrix(C) {
    if (this.carrier.equals(C)) return;
    this.carrierBase = this.carrierBase || new Map();
    for (const o of this.root.children) {                  // children added later are taken at the current carrier pose
      if (o === this.stageRoot) continue;
      if (!this.carrierBase.has(o)) { o.updateMatrix(); this.carrierBase.set(o, _mc2.copy(this.carrierInv).multiply(o.matrix).clone()); }
      _mc2.multiplyMatrices(C, this.carrierBase.get(o)).decompose(o.position, o.quaternion, o.scale);
      o.updateMatrix(); o.matrixWorldNeedsUpdate = true;
    }
    this.carrier.copy(C); this.carrierInv.copy(C).invert();
    this.carrierOff.setFromMatrixPosition(C);
    this.viewer.requestRender();
  }

  /** v3.0: carrier pose of step `s` at time t from its 'carrier' fx (null when the step does not turn the unit). */
  #carrierAt(s, t, out) {
    const f = s.tracks.fx.find((x) => x.type === 'carrier');
    if (!f) return null;
    const k = f.keys;
    const [i, u0] = seg(k, t === Infinity ? k[k.length - 1][0] : t);
    const a = k[i], b = k[Math.min(i + 1, k.length - 1)], u = b[8] ? ease(u0) : u0;
    _v.set(a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u, a[3] + (b[3] - a[3]) * u);
    _q.set(a[4], a[5], a[6], a[7]); _q2.set(b[4], b[5], b[6], b[7]); _q.slerp(_q2, u);
    const P = f._pivot || (f._pivot = new THREE.Vector3().fromArray(f.pivot));
    // C = Tr(T) · Tr(P) · R(q) · Tr(-P)
    out.makeRotationFromQuaternion(_q);
    _v2.copy(P).applyMatrix4(out);
    out.setPosition(_v.x + P.x - _v2.x, _v.y + P.y - _v2.y, _v.z + P.z - _v2.z);
    return out;
  }
  get carrierObjs() { return this.root.children.filter((o) => o !== this.stageRoot).map((o) => [o]); }

  /**
   * v2.5 stored copies of the finished unit: every visible mesh of the unit as it is now (completed state, carrier at
   * rest) baked into the model frame, merged per material and drawn as one InstancedMesh per material (one instance per
   * storage slot). Interior parts (hidden behind the closed panels) and small fasteners are left out.
   */
  #buildStoredCopies(o, f, index) {
    const keep = this.carrier.clone();
    this.#setCarrier(0, 0, 0);
    this.root.updateMatrixWorld(true);
    const rootInv = new THREE.Matrix4().copy(this.root.matrixWorld).invert();
    const skip = new Set(f.skip || []);
    const prof = STORAGE.perProfile[(this.viewer.perf && this.viewer.perf.id) || 'high'] || {};
    const minR = prof.minPartRadius ?? STORAGE.minPartRadius;
    const shown = (m) => { for (let p = m; p && p !== this.root; p = p.parent) if (!p.visible) return false; return true; };
    const groups = new Map(); const M = new THREE.Matrix4(), N = new THREE.Matrix3(), v = new THREE.Vector3();
    const SKIP_FX = new Set(['dims', 'spinArrow', 'pressArrow', 'airflow', 'prop', 'storage', 'mandrel']);
    for (const [top] of this.carrierObjs) top.traverse((m) => {
      if (!m.isMesh || m.isInstancedMesh || m.userData.isXray) return;
      if (m.userData.part) {                              // parts by the model state (not the highlight state of the moment)
        const n = this.model.node(m.userData.part);
        if (!n || n.loose || (n.removed !== undefined && n.removed !== null && n.removed < index) || (n.step !== null && n.step > index)) return;
      } else if (!shown(m)) return;
      let fxo = m; while (fxo && !(fxo.userData && fxo.userData.fx) && fxo !== this.root) fxo = fxo.parent;
      if (fxo && fxo.userData && fxo.userData.fx && SKIP_FX.has(fxo.userData.fx.type)) return;
      if (m.userData.part && skip.has(m.userData.part)) return;
      if (Object.values(this.tools).some((tl) => { let p = m; while (p) { if (p === tl.group) return true; p = p.parent; } return false; })) return;
      M.multiplyMatrices(rootInv, m.matrixWorld);
      const src = m.geometry; if (!src.attributes.position) return;
      if (m.userData.part) {
        if (!src.boundingSphere) src.computeBoundingSphere();
        if (src.boundingSphere.radius * M.getMaxScaleOnAxis() < minR) return;
      }
      const mat0 = m.userData.baseMaterial || m.material, mat = Array.isArray(mat0) ? mat0[0] : mat0;
      const uv = !!(mat.map && src.attributes.uv), col = !!(mat.vertexColors && src.attributes.color);
      const P = src.attributes.position, n = P.count, pos = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { v.fromBufferAttribute(P, i).applyMatrix4(M); pos[3 * i] = v.x; pos[3 * i + 1] = v.y; pos[3 * i + 2] = v.z; }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      if (src.attributes.normal) {
        N.getNormalMatrix(M); const Q = src.attributes.normal, nor = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) { v.fromBufferAttribute(Q, i).applyMatrix3(N).normalize(); nor[3 * i] = v.x; nor[3 * i + 1] = v.y; nor[3 * i + 2] = v.z; }
        g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      }
      if (uv) { const U = src.attributes.uv, a = new Float32Array(n * 2); for (let i = 0; i < n; i++) { a[2 * i] = U.getX(i); a[2 * i + 1] = U.getY(i); } g.setAttribute('uv', new THREE.BufferAttribute(a, 2)); }
      if (col) { const C = src.attributes.color, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[3 * i] = C.getX(i); a[3 * i + 1] = C.getY(i); a[3 * i + 2] = C.getZ(i); } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); }
      const idx = src.index ? Uint32Array.from({ length: src.index.count }, (_, i) => src.index.getX(i)) : Uint32Array.from({ length: n }, (_, i) => i);
      const range = src.drawRange && Number.isFinite(src.drawRange.count) && src.drawRange.count < idx.length ? idx.subarray(src.drawRange.start, src.drawRange.start + src.drawRange.count) : idx;
      g.setIndex(new THREE.BufferAttribute(range.slice(), 1));
      if (!g.attributes.normal) g.computeVertexNormals();
      const key = `${mat.uuid}|${uv}|${col}`;
      if (!groups.has(key)) groups.set(key, { mat, geos: [] });
      groups.get(key).geos.push(g);
    });
    const slots = f.slots.slice(0, prof.copies ?? f.slots.length).map((p) => new THREE.Matrix4().makeTranslation(p[0], p[1], p[2]));
    const copies = new THREE.Group(); copies.name = 'stored-copies';
    let tris = 0;
    for (const { mat, geos } of groups.values()) {
      const merged = mergeGeometries(geos, false); if (!merged) continue;
      for (const g of geos) g.dispose();
      const mm = mat.clone(); mm.transparent = mat.transparent; mm.opacity = mat.opacity;
      const im = new THREE.InstancedMesh(merged, mm, slots.length);
      slots.forEach((S, i) => im.setMatrixAt(i, S));
      im.instanceMatrix.needsUpdate = true; im.raycast = () => {}; im.frustumCulled = false;
      if (mat.map) im.renderOrder = 1;
      copies.add(im); tris += (merged.index ? merged.index.count : merged.attributes.position.count) / 3;
    }
    o.add(copies); o.userData.copies = copies; o.userData.triangles = tris * slots.length;
    this.#setCarrierMatrix(keep);
  }

  /** v2.3 cable tie: band wrapped round the cable(s) and the support, pulled tight, tail cut off. */
  #buildZipTie(f) {
    const g = new THREE.Group(); g.userData = { fx: f };
    const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(f.colour), roughness: 0.55, metalness: 0 });
    const segs = f.segs || 48;
    const tube = (pts) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3().fromArray(p)), true, 'centripetal'), segs, f.band / 2, 4, true);
    const gl = tube(f.loose), gt = tube(f.tight);
    const band = new THREE.Mesh(gl, mat); band.raycast = () => {};
    band.userData = { A: gl.attributes.position.array.slice(), B: gt.attributes.position.array.slice(), u: NaN };
    const head = new THREE.Mesh(new THREE.BoxGeometry(...f.headSize), mat); head.raycast = () => {};
    head.position.fromArray(f.head); head.quaternion.fromArray(f.headQ);
    const tl = new THREE.BoxGeometry(f.band, 1, f.band * 0.45); tl.translate(0, 0.5, 0);
    const tail = new THREE.Mesh(tl, mat); tail.raycast = () => {};
    tail.position.fromArray(f.tail[0]); tail.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3().fromArray(f.tail[1]).normalize());
    g.add(band, head, tail); g.userData.band = band; g.userData.head = head; g.userData.tail = tail; g.userData.segs = segs;
    if (f.attach !== undefined) g.matrixAutoUpdate = false;
    return g;
  }

  #zipTieAt(o, t) {
    const f = o.userData.fx, [t0, t1, t2, t3] = f.t, U = o.userData;
    const c = (a, b) => Math.max(0, Math.min(1, (t - a) / Math.max(1e-6, b - a)));
    const wrap = t === Infinity ? 1 : c(t0, t1), tight = t === Infinity ? 1 : ease(c(t1, t2)), cut = t === Infinity || t >= t3;
    o.visible = wrap > 0;
    U.band.geometry.setDrawRange(0, Math.ceil(wrap * U.segs) * 4 * 6);
    U.head.visible = wrap >= 1;
    U.tail.visible = wrap >= 1;
    const b = U.band.userData;
    if (b.u !== tight) {
      b.u = tight; const arr = U.band.geometry.attributes.position.array;
      for (let i = 0; i < arr.length; i++) arr[i] = b.A[i] + (b.B[i] - b.A[i]) * tight;
      U.band.geometry.attributes.position.needsUpdate = true; U.band.geometry.computeBoundingSphere();
    }
    U.tail.scale.set(1, cut ? f.tail[3] : f.tail[2] + (f.tail[2] * 0.15) * tight, 1);
  }

  /**
   * v2.2 motor lead / v2.3 cable jacket: tube along the routed path. Its free end follows end-offset keys (or the
   * part holding it) with a smooth weight; v2.3: `rigid` (the whole tube follows), `base` keys (rigid translation
   * of the whole tube), `morph` (second path, same tube, blended over morph.t — the cable is laid out anew),
   * `trim` keys (length cut back from the free end — outer jacket stripped), `show` (hidden before), `core`
   * (stripped conductor + insulation slug pulled off) and `twist` (pair conductors twisted round their common axis).
   */
  #buildCable(f) {
    const V = (p) => new THREE.Vector3().fromArray(p);
    const pts = f.points.map(V);
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const len = curve.getLength();
    const segs = Math.max(16, Math.round(len * 1000 / CABLE.segMm)), radial = CABLE.radial;
    const geo = new THREE.TubeGeometry(curve, segs, f.diameter / 2, radial, false);
    const base = geo.attributes.position.array.slice();
    let baseB = null, endB = null, endDirB = null;
    if (f.morph) {
      const cB = new THREE.CatmullRomCurve3(f.morph.points.map(V), false, 'centripetal');
      baseB = new THREE.TubeGeometry(cB, segs, f.diameter / 2, radial, false).attributes.position.array.slice();
      endB = V(f.morph.points[f.morph.points.length - 1]); endDirB = cB.getTangentAt(1).normalize();
    }
    const w = new Float32Array(segs + 1);                  // follow weight per ring (smoothstep over the last `follow` m)
    for (let j = 0; j <= segs; j++) {
      const x = f.rigid ? 1 : Math.min(1, Math.max(0, (j / segs * len - (len - f.follow)) / f.follow)); w[j] = x * x * (3 - 2 * x);
    }
    const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(f.colour), roughness: f.rough ?? CABLE.roughness, metalness: 0 });
    const mesh = new THREE.Mesh(geo, mat); mesh.raycast = () => {};
    mesh.userData = { fx: f, segs, radial, len, base, baseB, endB, endDirB, w, off: new THREE.Vector3(NaN, 0, 0), bo: new THREE.Vector3(),
      mu: NaN, endDir: curve.getTangentAt(1).normalize(), end: pts[pts.length - 1].clone(), fOff: new THREE.Vector3() };
    if (f.ferrule) {
      const fr = f.ferrule;
      const metal = new THREE.MeshStandardMaterial({ color: new THREE.Color(fr.colour), metalness: CABLE.ferrule.metalness, roughness: CABLE.ferrule.roughness });
      const fm = new THREE.Group();
      let sleeve;
      if (fr.collar) {                                   // v2.5: insulated ferrule — collar on the wire-entry half, metal sleeve after it
        const C = fr.collar, Lc = fr.length * C.share, r = fr.od / 2;
        const cg = new THREE.CylinderGeometry(r * CABLE.collar.waist, r * CABLE.collar.flare, Lc, 16); cg.translate(0, Lc / 2, 0);
        const collar = new THREE.Mesh(cg, new THREE.MeshStandardMaterial({ color: new THREE.Color(C.colour), metalness: CABLE.collar.metalness, roughness: CABLE.collar.roughness }));
        const sg = new THREE.CylinderGeometry(r, r, fr.length - Lc, 12); sg.translate(0, (fr.length - Lc) / 2, 0);
        sleeve = new THREE.Mesh(sg, metal); sleeve.position.y = Lc;
        collar.raycast = () => {}; fm.add(collar); fm.userData.collar = collar;
      } else {
        const g = new THREE.CylinderGeometry(fr.od / 2, fr.od / 2, fr.length, 12); g.translate(0, fr.length / 2, 0);
        sleeve = new THREE.Mesh(g, metal);
      }
      sleeve.raycast = () => {}; fm.add(sleeve); fm.userData.sleeve = sleeve;
      fm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), mesh.userData.endDir);
      mesh.add(fm); mesh.userData.ferrule = fm;
      mesh.userData.fOff.fromArray(fr.offset ?? [0, 0, 0]);   // splice: centred between the pair
    }
    if (f.core) {
      const C = f.core;
      const core = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ color: new THREE.Color(C.colour), metalness: 0.7, roughness: 0.35 }));
      core.raycast = () => {}; mesh.add(core); mesh.userData.core = core; mesh.userData.coreKey = '';
      const sg = new THREE.CylinderGeometry(f.diameter / 2, f.diameter / 2, C.length, CABLE.radial); sg.translate(0, C.length / 2, 0);
      const slug = new THREE.Mesh(sg, new THREE.MeshStandardMaterial({ color: new THREE.Color(f.colour), roughness: CABLE.roughness, metalness: 0, transparent: true }));
      slug.raycast = () => {}; slug.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), mesh.userData.endDir);
      mesh.add(slug); mesh.userData.slug = slug;
    }
    if (f.cut) {                                          // v2.4: factory end of a lead, cut off (it drops and fades)
      const cg = new THREE.CylinderGeometry(f.diameter / 2, f.diameter / 2, f.cut.length, CABLE.radial); cg.translate(0, f.cut.length / 2, 0);
      const piece = new THREE.Mesh(cg, new THREE.MeshStandardMaterial({ color: new THREE.Color(f.colour), roughness: CABLE.roughness, metalness: 0, transparent: true }));
      piece.raycast = () => {}; piece.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), mesh.userData.endDir);
      mesh.add(piece); mesh.userData.cutPiece = piece;
    }
    return mesh;
  }

  /** v2.4: the factory end of a lead before / while it is cut off. */
  #cablePiece(o, t) {
    const f = o.userData.fx, U = o.userData, C = f.cut, P = U.cutPiece;
    const u = t === Infinity || C.t < 0 ? 1 : Math.max(0, Math.min(1, (t - C.t) / 0.7));
    P.visible = o.visible && u < 1;
    if (!P.visible) return;
    P.position.copy(U.tip).addScaledVector(U.endDir, C.offset).add(_v.set(0, -0.045 * u * u, 0));
    P.material.opacity = 1 - u * u;
  }

  /** Current end offset of a lead: keys, or the rigid motion of the part holding its end. */
  #cableOffset(o, t) {
    const f = o.userData.fx;
    if (f.attach && (t === Infinity || t >= f.attach.t)) {
      const e = this.followOf(f.attach.node).elements; return _v2.set(e[12], e[13], e[14]);
    }
    return keyVec(f.end, t, _v2);
  }

  #cableTail(o, t = o.userData.t) {
    const T = t ?? Infinity, f = o.userData.fx, U = o.userData;
    const off = this.#cableOffset(o, T);
    const bo = f.base ? keyVec(f.base, T, _v3) : _v3.set(0, 0, 0);
    const mu = f.morph ? (T === Infinity ? 1 : ease(Math.max(0, Math.min(1, (T - f.morph.t[0]) / Math.max(1e-6, f.morph.t[1] - f.morph.t[0]))))) : 0;
    if (U.off.equals(off) && U.bo.equals(bo) && U.mu === mu) return;
    U.off.copy(off); U.bo.copy(bo); U.mu = mu;
    const pos = o.geometry.attributes.position, arr = pos.array, ring = U.radial + 1;
    for (let j = 0; j <= U.segs; j++) {
      const w = U.w[j];
      for (let r = 0; r < ring; r++) {
        const i = (j * ring + r) * 3;
        const bx = U.baseB ? U.base[i] + (U.baseB[i] - U.base[i]) * mu : U.base[i];
        const by = U.baseB ? U.base[i + 1] + (U.baseB[i + 1] - U.base[i + 1]) * mu : U.base[i + 1];
        const bz = U.baseB ? U.base[i + 2] + (U.baseB[i + 2] - U.base[i + 2]) * mu : U.base[i + 2];
        arr[i] = bx + bo.x + off.x * w; arr[i + 1] = by + bo.y + off.y * w; arr[i + 2] = bz + bo.z + off.z * w;
      }
    }
    pos.needsUpdate = true; o.geometry.computeBoundingSphere();
    if (U.endB) U.end.copy(f.points[f.points.length - 1].length ? _v.fromArray(f.points[f.points.length - 1]) : U.end).lerp(U.endB, mu);
    U.tip = (U.tip || new THREE.Vector3()).copy(U.end).add(bo).add(off);
    if (U.ferrule) U.ferrule.position.copy(U.tip).add(U.fOff);
  }

  /** Stripped conductor of a lead: straight, or twisted with its pair partner round their common axis. */
  #cableCore(o, t) {
    const f = o.userData.fx, U = o.userData, C = f.core;
    const shown = t === Infinity || C.show < 0 || t >= C.show;
    const pull = t === Infinity || C.show < 0 ? 1 : Math.max(0, Math.min(1, (t - C.show) / C.slide));
    U.slug.visible = pull < 1 && (f.show === undefined || t >= f.show);
    if (U.slug.visible) { U.slug.position.copy(U.tip).addScaledVector(U.endDir, 0.015 * ease(pull)); U.slug.material.opacity = 1 - pull * pull; }
    U.core.visible = shown;
    if (!shown) return;
    const W = f.twist;
    const prog = !W ? 0 : t === Infinity || W.t[0] < 0 ? 1 : Math.max(0, Math.min(1, (t - W.t[0]) / Math.max(1e-6, W.t[1] - W.t[0])));
    const key = prog.toFixed(3);
    if (U.coreKey !== key) {
      U.coreKey = key;
      const d = U.endDir, L = C.length, n = 24, P = [];
      const c = W ? new THREE.Vector3().fromArray(W.c) : new THREE.Vector3();
      const r0 = c.length(), rad = c.clone().negate().normalize();
      for (let i = 0; i <= n; i++) {
        const s = L * i / n;
        if (!W || r0 < 1e-6) { P.push(d.clone().multiplyScalar(s)); continue; }
        const conv = Math.min(1, s / (0.3 * L)); const rr = r0 + (C.d / 2 - r0) * conv * conv * (3 - 2 * conv) * ease(prog);
        const ang = prog * W.turns * 2 * Math.PI * (s / L);
        P.push(c.clone().add(d.clone().multiplyScalar(s)).add(rad.clone().applyAxisAngle(d, ang).multiplyScalar(rr)));
      }
      U.core.geometry.dispose();
      U.core.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(P), 32, C.d / 2, 6, false);
    }
    U.core.position.copy(U.tip);
  }

  /** Effects of one step at time t (t = Infinity: completed state, for earlier steps / the overview). */
  #applyFx(index, t, pos = this.pos, kitOnly = false) {
    for (const o of this.#buildFx(index)) {
      const f = o.userData.fx;
      if (kitOnly) { if (!f.kit) { o.visible = false; continue; } }
      if (f.group && t === Infinity && this.#superseded(index, f.group, pos)) { o.visible = false; continue; }
      if (f.type === 'bead' || f.type === 'line') {
        const [t0, t1] = f.type === 'bead' ? f.grow : f.draw;
        const u = Math.max(0, Math.min(1, (t - t0) / Math.max(1e-6, t1 - t0)));
        o.visible = u > 0;
        o.geometry.setDrawRange(0, Math.ceil(u * o.userData.segs) * o.userData.radial * 6);
      } else if (f.type === 'gasket') {
        const [t0, t1] = f.grow;
        const u = Math.max(0, Math.min(1, (t - t0) / Math.max(1e-6, t1 - t0)));
        o.visible = u > 0;
        o.geometry.setDrawRange(0, Math.ceil(u * o.userData.segs) * 24);
      } else if (f.type === 'prop') {
        o.visible = t !== Infinity;                      // presentation only: never part of the completed state
      } else if (f.type === 'ziptie') {
        this.#zipTieAt(o, t);
      } else if (f.type === 'cable') {
        const g = f.grow, g0 = f.growFrom ?? 0;
        let u = !g || t === Infinity ? 1 : g0 + (1 - g0) * Math.max(0, Math.min(1, (t - g[0]) / Math.max(1e-6, g[1] - g[0])));
        if (f.trim) u = Math.min(u, 1 - keyNum(f.trim, t) / o.userData.len);
        o.visible = u > 0 && (f.show === undefined || t === Infinity || f.show < 0 || t >= f.show);
        o.geometry.setDrawRange(0, Math.ceil(u * o.userData.segs) * o.userData.radial * 6);
        o.userData.t = t;
        this.#cableTail(o, t);
        if (o.userData.core) this.#cableCore(o, t);
        if (o.userData.cutPiece) this.#cablePiece(o, t);
        const fr = o.userData.ferrule;
        if (fr) {
          const F = f.ferrule;
          const shown = t === Infinity || F.show < 0 || t >= F.show;
          fr.visible = shown && u >= 1 && o.visible;
          if (fr.visible) {
            const slide = t === Infinity || F.show < 0 ? 0 : Math.max(0, 1 - (t - F.show) / F.slide);
            fr.position.copy(o.userData.tip).add(o.userData.fOff).addScaledVector(o.userData.endDir, 0.012 * slide);
            const crimped = F.crimp !== null && F.crimp !== undefined && (t === Infinity || F.crimp < 0 || t >= F.crimp);
            const k = crimped ? F.odCrimped / F.od : 1;
            fr.userData.sleeve.scale.set(k, 1, k);                // v2.5: only the metal sleeve is crimped
          }
        }
      } else if (f.type === 'dims') {
        const [t0, t1] = f.t;
        const vis = t !== Infinity && t >= t0 && t <= t1;
        o.visible = vis;
        if (vis) { const a = Math.min(1, (t - t0) / DIMS.fade, (t1 - t) / DIMS.fade); for (const m of o.userData.mats) m.opacity = Math.max(0, a); }
      } else if (f.type === 'airflow') {
        const [t0, t1] = f.t;
        const vis = t !== Infinity && t >= t0 && t <= t1;
        o.visible = vis;
        if (vis) {
          const a = Math.min(1, (t - t0) / AIRFLOW.fade, (t1 - t) / AIRFLOW.fade);
          for (const ar of o.userData.arrows) {
            const { pts, cum, H } = ar.userData.path, s = (ar.userData.s0 + (t - t0) * f.speed) % H;
            let i = 1; while (i < cum.length - 1 && cum[i] < s) i++;
            const u = (s - cum[i - 1]) / Math.max(1e-9, cum[i] - cum[i - 1]);
            ar.position.lerpVectors(pts[i - 1], pts[i], u);
            // aim along the path a little ahead (smooth turns at the eye and the wheel exit)
            const ahead = Math.min(H, s + f.length * 0.5); let k = i; while (k < cum.length - 1 && cum[k] < ahead) k++;
            const v = _v.subVectors(pts[k], ar.position); if (v.lengthSq() > 1e-12) ar.quaternion.setFromUnitVectors(_Y, v.normalize());
            ar.visible = s < H - f.length;
          }
          o.userData.mat.opacity = AIRFLOW.opacity * Math.max(0, a);
        }
      } else if (f.type === 'mandrel') {
        const vis = t >= f.show && t < f.pull[1] && t !== Infinity;
        o.visible = vis;
        if (vis) {
          const pull = Math.max(0, Math.min(1, (t - f.pull[0]) / (f.pull[1] - f.pull[0])));
          o.position.fromArray(f.head).addScaledVector(new THREE.Vector3().fromArray(f.axis), 0.0025 * pull);
        }
      } else if (f.type === 'spinArrow') {
        const [t0, t1] = f.t;
        const vis = t !== Infinity && t >= t0 && t <= t1;          // only while the fastener is tightened
        o.visible = vis;
        if (vis) {
          const fade = Math.min(1, (t - t0) / SPIN_ARROW.fade, (t1 - t) / SPIN_ARROW.fade);
          o.userData.mat.opacity = SPIN_ARROW.opacity * Math.max(0, fade);
          // the arrow turns slowly in the tightening sense (motion cue; the drill itself stays still)
          const turn = (f.sense ?? -1) * (t - t0) * Math.PI * SPIN_ARROW.turnRatePi;
          o.quaternion.copy(o.userData.baseQ).multiply(_q.setFromAxisAngle(_v.set(0, 0, 1), turn));
        }
      } else if (f.type === 'pressArrow') {
        // v3.1: shown around the press, travels down with the button over its whole stroke (seated = CAD pose)
        const [t0, t1] = f.t, [p0, p1] = f.press;
        const vis = t !== Infinity && t >= t0 && t <= t1;
        o.visible = vis;
        if (vis) {
          o.userData.mat.opacity = PRESS_ARROW.opacity * Math.max(0, Math.min(1, (t - t0) / PRESS_ARROW.fade, (t1 - t) / PRESS_ARROW.fade));
          const u = Math.max(0, Math.min(1, (t - p0) / Math.max(1e-6, p1 - p0)));
          o.position.copy(o.userData.tip).addScaledVector(o.userData.axis, f.stroke * (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2));
        }
      } else if (f.type === 'inspect') {
        o.visible = t !== Infinity;                      // presentation only (the inspection step while it plays)
        for (const m of o.userData.faces) {
          const [t0, t1] = m.userData.t;
          const a = t === Infinity ? 0 : Math.max(0, Math.min(1, (t - t0) / f.fade, (t1 - t) / f.fade));
          m.visible = a > 0;
          if (a > 0) m.material.opacity = INSPECT.opacity * a * (1 - INSPECT.pulse * (0.5 - 0.5 * Math.cos(2 * Math.PI * INSPECT.pulseHz * (t - t0))));
        }
      } else if (f.type === 'caulk') {
        // v4.2: each joint grows once (t0 → t1) and stays lit, steady, until f.until; then all fade out together
        const live = t !== Infinity && t <= f.until + f.fadeOut;
        o.visible = live;
        if (live) {
          o.userData.mat.opacity = CAULK.opacity * Math.max(0, Math.min(1, (f.until + f.fadeOut - t) / f.fadeOut));
          for (const m of o.userData.seams) {
            const [t0, t1] = m.userData.t, u = Math.max(0, Math.min(1, (t - t0) / Math.max(1e-6, t1 - t0)));
            m.visible = t >= t0;
            m.scale.set(1, Math.max(1e-4, u * m.userData.len), 1);
            const tip = m.userData.tip; tip.visible = t >= t0 && u < 1;
            if (tip.visible) tip.position.copy(m.userData.a).addScaledVector(m.userData.d, u);
          }
        }
      } else if (f.type === 'coupler') {
        // v4.0 / v4.1: brought up under the hood, pushed on, lever closed — then it stays (completed state: mated, lever locked)
        if (t !== Infinity && t < f.keys[0][0] - 1e-6) { o.visible = false; continue; }
        o.visible = true;
        o.userData.local.makeTranslation(0, keyNum(f.keys, t), 0);
        const a = keyNum(f.lever, t);
        for (const L of o.userData.levers) L.rotation.x = L.userData.sign * a;
        if (f.gland && o.userData.gland) {                    // v4.5: the M25 gland body advancing and turning into the entry
          const [off, ang] = keyPair(f.gland, t);
          o.userData.gland.position.set(0, off, 0); o.userData.gland.rotation.set(0, ang, 0);
        }
      } else if (f.type === 'needle') {
        const k = f.keys; let a;
        if (t === Infinity || t >= k[k.length - 1][0]) a = k[k.length - 1][1];
        else { const [i, u] = seg(k, t); a = k[i][1] + (k[Math.min(i + 1, k.length - 1)][1] - k[i][1]) * u; }
        o.visible = true;
        o.userData.spin.rotation.z = a;
      } else if (f.type === 'storage') {
        const vis = t !== Infinity;                          // only while its step plays (the overview shows the unit alone)
        o.visible = vis;
        if (vis) {
          if (!o.userData.copies) this.#buildStoredCopies(o, f, index);
          const k = f.move, [i, u0] = seg(k, t), a = k[i], b = k[Math.min(i + 1, k.length - 1)], u = ease(u0);
          this.#setCarrier(a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u, a[3] + (b[3] - a[3]) * u);
        }
      } else if (f.type === 'decal') {
        const k = f.keys;
        let off = 0, press = 1;
        if (t !== Infinity && t < k[0][0] - 1e-6) { o.visible = false; continue; }   // v2.5: not shown before it is picked up
        if (t !== Infinity) {
          const [i, u0] = seg(k, t); const a = k[i], b = k[Math.min(i + 1, k.length - 1)]; const u = ease(u0);
          off = a[1] + (b[1] - a[1]) * u; press = a[2] + (b[2] - a[2]) * u;
        }
        o.visible = true;
        o.position.copy(o.userData.centre).addScaledVector(o.userData.normal, off);
        if (o.userData.local) o.userData.local.compose(o.position, o.quaternion, _s);
        o.userData.alpha = 0.8 + 0.2 * press;
        o.material.opacity = o.userData.alpha * this.decalAlpha;
      }
    }
  }

  /** v2.1: decals fade with the ghosted main body in x-ray steps (they would hide the parts inside). */
  setDecalAlpha(a) {
    if (a === this.decalAlpha) return;
    this.decalAlpha = a;
    for (const list of this.fx.values()) for (const o of list) {
      if (o.userData.fx && o.userData.fx.type === 'decal') o.material.opacity = (o.userData.alpha ?? 1) * a;
    }
    this.viewer.requestRender();
  }

  #hideFx(index) { for (const o of this.fx.get(index) || []) o.visible = false; }

  // ------------------------------------------------------------ public
  /** Set the static context of a navigation position (completed earlier work, hidden tools). */
  setPosition(pos) {
    this.pos = pos;
    this.#setCarrier(0, 0, 0);                      // v2.5: the unit back at its assembly position (storage step moves it)
    this.#resetMoved();
    for (const t of Object.values(this.tools)) t.group.visible = false;
    const N = this.model.stepCount;
    if (pos === -1) this.#applyKit();
    for (let k = 0; k < N; k++) {
      const done = pos === -2 || (pos >= 0 && k < pos);
      if (done) this.#applyFx(k, Infinity, pos);
      else if (pos === -1) this.#applyFx(k, Infinity, pos, true);   // v2.2: stickers stay on their parts in the kit
      else this.#hideFx(k);
    }
    this.#updateFollowers(pos);
    this.viewer.requestRender();
  }

  /** v2.2: a later step that re-emits an fx group (the motor leads) supersedes the earlier ones. */
  #superseded(k, group, pos) {
    const cur = pos === -2 ? this.model.stepCount : pos;
    const steps = this.groups || (this.groups = this.#groupSteps());
    const list = steps[group] || [];
    return list.some((j) => j > k && j <= cur);
  }

  #groupSteps() {
    const out = {};
    this.model.steps.forEach((s, i) => { for (const f of s.tracks.fx) if (f.group) (out[f.group] = out[f.group] || []).includes(i) || out[f.group].push(i); });
    return out;
  }

  /** v2.2: attached effects (and lead ends held by a part) follow the current rigid motion of their part. */
  #updateFollowers(pos) {
    const N = this.model.stepCount;
    for (let k = 0; k < N; k++) {
      const list = this.fx.get(k); if (!list) continue;
      for (const o of list) {
        if (!o.visible) continue;
        const f = o.userData.fx;
        if (f.attach !== undefined && typeof f.attach !== 'object') {
          const F = this.followOf(f.attach);
          if (o.userData.local) o.matrix.multiplyMatrices(F, o.userData.local); else o.matrix.copy(F);
          o.matrixWorldNeedsUpdate = true;
        }
        if (f.type === 'cable') this.#cableTail(o);
      }
    }
  }

  /**
   * Parts kit: every component at its starting point (first key of its installation track),
   * v2.1: offsets doubled for a clearer exploded view (KIT_SCALE), capped at KIT_MAX metres so
   * long approach paths (e.g. the impeller raised from below) do not dwarf the unit.
   */
  #applyKit() {
    const D = new THREE.Matrix4();
    for (const s of this.model.steps) {
      for (const tr of s.tracks.parts) {
        const n = this.model.node(tr.node);
        if (!n || this.model.steps.indexOf(s) !== n.step) continue;
        const p = this.parts.get(tr.node);
        if (tr.kit) {                                     // v2.2: explicit components-view position (used as is)
          D.makeTranslation(tr.kit[0], tr.kit[1], tr.kit[2]);
        } else {
          this.#delta(tr, 0, D);
          const e = D.elements, len = Math.hypot(e[12], e[13], e[14]);
          const k = len > 1e-6 ? Math.max(1, Math.min(UnitRig.KIT_SCALE, UnitRig.KIT_MAX / len)) : 1;
          e[12] *= k; e[13] *= k; e[14] *= k;
        }
        this.#setLocal(p, D); this.moved.add(tr.node);
        this.follow.set(tr.node, D.clone());
      }
    }
    for (const id of this.model.partIds) {              // v2.5: parts packed separately (never fitted): their own kit position
      const n = this.model.node(id);
      if (!n.loose || !n.kit) continue;
      D.makeTranslation(n.kit[0], n.kit[1], n.kit[2]);
      this.#setLocal(this.parts.get(id), D); this.moved.add(id); this.follow.set(id, D.clone());
    }
  }

  /** Pose of everything animated in step `index` at time t (seconds from the start of the step). */
  apply(index, t) {
    const s = this.model.steps[index];
    if (!s) return;
    const C = this.#carrierAt(s, t, _mcar);           // v3.0: the whole unit turned over (steps 20, 21)
    if (C) this.#setCarrierMatrix(C);
    const D = new THREE.Matrix4();
    for (const tr of s.tracks.parts) {
      const p = this.parts.get(tr.node); if (!p) continue;
      const F = this.follow.get(tr.node) || new THREE.Matrix4();
      this.#delta(tr, t, D, F);
      if (C && tr.stageUntil !== undefined && t <= tr.stageUntil) { D.premultiply(this.carrierInv); F.copy(D); }   // stage-frame keys
      this.#setLocal(p, D); this.moved.add(tr.node);
      this.follow.set(tr.node, F);
    }
    // several tracks may drive the same tool (one per fastener): the one working at t is applied last (shown)
    const on = (tr) => t >= tr.keys[0][0] - 1e-6 && t <= tr.keys[tr.keys.length - 1][0] + 1e-6;
    for (const tr of s.tracks.tools) if (!on(tr)) this.#toolPose(tr.tool, tr, t);
    for (const tr of s.tracks.tools) if (on(tr)) this.#toolPose(tr.tool, tr, t);
    this.#applyFx(index, t);
    this.#updateFollowers(index);
    this.viewer.requestRender();
  }

  /** Model-frame points the camera should keep in view for a step (tool working points included). */
  focusPoints(index) {
    const s = this.model.steps[index]; const pts = [];
    if (!s) return pts;
    for (const tr of s.tracks.tools) for (const k of tr.keys) pts.push(new THREE.Vector3(k[1], k[2], k[3]));
    return pts;
  }
}
UnitRig.IDENTITY = new THREE.Matrix4();
UnitRig.KIT_SCALE = KIT_VIEW.scale;       // v2.1: exploded (components) view displacement ×2 (standards.js)
UnitRig.KIT_MAX = KIT_VIEW.maxOffset;     // m
