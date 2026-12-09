#!/usr/bin/env node
/**
 * workarea-models.mjs — light copies of the tutorial tool models for the WORK AREA view (v3.2).
 *
 *   npm run workarea:models      # reads public/assets/unit/tools/*.glb, writes public/assets/workarea/tools/*.glb + report
 *
 * The work area shows the tools at their places on the bench (13 drill / drivers, wrenches, screwdrivers…), seen from
 * 0.6 m and more: the CAD tessellation of the tutorial models (up to 148 000 triangles for one crimper) is far finer than
 * the view needs. Each model is simplified with meshoptimizer to a fixed ABSOLUTE error (millimetres, `ERROR_MM`), the same
 * method as tools/optimize-model.mjs (kept vertices are original vertices; attribute seams and open borders preserved).
 *
 * Two work-area-only changes, both from the bench photographs (WorkArea2 / WorkArea3):
 *   - the bench drill / drivers carry no socket: the adapter and deep socket of the tutorial drill are left out;
 *   - their colours are the photographed ones (yellow-green body, charcoal housing): the vertex colours of the supplied drill
 *     model are mapped (its red → `LIME`, its black → `CHARCOAL`); the geometry is the supplied drill's.
 * The tutorial's own models (assets/unit/tools) are never modified.
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.join(HERE, '..', 'public', 'assets', 'unit', 'tools');
const OUT_DIR = path.join(HERE, '..', 'public', 'assets', 'workarea', 'tools');
const ERROR_MM = 0.35;                       // ≈ 0.5 px at 0.6 m with the work area's 40° view, 900 px tall
// linear-space vertex colours (glTF COLOR_0 is linear)
const srgb = (h) => [0, 2, 4].map((i) => ((parseInt(h.slice(1 + i, 3 + i), 16) / 255) ** 2.2));
const LIME = srgb('#c4d42a');                 // the drill / drivers' yellow-green (WorkArea3)
const CHARCOAL = srgb('#33373b');
const RYOBI = [
  { from: [0.90, 0.09, 0.00], to: LIME, tol: 0.12 },
  { from: [0.00, 0.00, 0.00], to: CHARCOAL, tol: 0.03 },
];
const MODELS = [
  { id: 'drill', drop: /^(Adapter_|Deep_Socket)/, recolor: RYOBI },
  { id: 'tapdrill', recolor: RYOBI },
  { id: 'torquewrench' }, { id: 'ratchet' }, { id: 'wrench' }, { id: 'screwdriver' },
  { id: 'stripper' }, { id: 'crimper' }, { id: 'marker' }, { id: 'caulking' },
];

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const maxScale = (m) => Math.max(Math.hypot(m[0], m[1], m[2]), Math.hypot(m[4], m[5], m[6]), Math.hypot(m[8], m[9], m[10]));
const tris = (doc) => doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).reduce((s, p) => s + (p.getIndices() ? p.getIndices().getCount() / 3 : 0), 0);

fs.mkdirSync(OUT_DIR, { recursive: true });
const report = [];
for (const M of MODELS) {
  const src = path.join(SRC_DIR, `${M.id}.glb`);
  const doc = await io.read(src);
  const root = doc.getRoot();
  const before = tris(doc);
  if (M.drop) for (const n of root.listNodes()) if (M.drop.test(n.getName())) { n.listChildren().forEach((c) => c.dispose()); n.dispose(); }
  const meshScale = new Map();
  for (const n of root.listNodes()) { const m = n.getMesh(); if (m) meshScale.set(m, Math.max(meshScale.get(m) || 0, maxScale(n.getWorldMatrix()))); }
  let recoloured = 0;
  for (const mesh of root.listMeshes()) {
    if (!meshScale.has(mesh)) continue;                                   // only meshes still in the scene
    const errLocal = (ERROR_MM / 1000) / (meshScale.get(mesh) || 1);
    for (const prim of mesh.listPrimitives()) {
      const col = prim.getAttribute('COLOR_0');
      if (M.recolor && col) {
        const c = [0, 0, 0, 1];
        for (let i = 0; i < col.getCount(); i++) {
          col.getElement(i, c);
          const r = M.recolor.find((x) => Math.abs(c[0] - x.from[0]) <= x.tol && Math.abs(c[1] - x.from[1]) <= x.tol && Math.abs(c[2] - x.from[2]) <= x.tol);
          if (r) { col.setElement(i, [r.to[0], r.to[1], r.to[2], c[3] ?? 1].slice(0, col.getElementSize())); recoloured++; }
        }
      }
      const idxAcc = prim.getIndices(), posAcc = prim.getAttribute('POSITION');
      if (!idxAcc || !posAcc || prim.getMode() !== 4) continue;
      const indices = Uint32Array.from(idxAcc.getArray());
      const n = posAcc.getCount(), pos = new Float32Array(n * 3), el = [0, 0, 0];
      for (let i = 0; i < n; i++) { posAcc.getElement(i, el); pos.set(el, i * 3); }
      const [simp] = MeshoptSimplifier.simplify(indices, pos, 3, 0, errLocal, ['ErrorAbsolute']);
      if (simp.length === indices.length) continue;
      const [remap, unique] = MeshoptEncoder.reorderMesh(simp, true, false);
      for (const sem of prim.listSemantics()) {
        const acc = prim.getAttribute(sem), a = acc.getArray(), k = acc.getElementSize();
        const dst = new a.constructor(unique * k);
        for (let v = 0; v < remap.length; v++) { const r = remap[v]; if (r === 0xffffffff) continue; for (let q = 0; q < k; q++) dst[r * k + q] = a[v * k + q]; }
        prim.setAttribute(sem, doc.createAccessor().setType(acc.getType()).setArray(dst).setNormalized(acc.getNormalized()).setBuffer(acc.getBuffer()));
      }
      prim.setIndices(doc.createAccessor().setType('SCALAR').setArray((unique <= 65535 ? Uint16Array : Uint32Array).from(simp)).setBuffer(idxAcc.getBuffer()));
    }
  }
  for (const a of root.listAccessors()) if (a.listParents().length <= 1) a.dispose();
  for (const m of root.listMeshes()) if (!m.listParents().some((p) => p.propertyType === 'Node')) m.dispose();
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  const out = path.join(OUT_DIR, `${M.id}.glb`);
  await io.write(out, doc);
  const after = tris(await io.read(out));
  report.push({ id: M.id, source: `assets/unit/tools/${M.id}.glb`, trianglesBefore: before, trianglesAfter: after, errorMm: ERROR_MM,
    dropped: M.drop ? String(M.drop) : null, recolouredVertices: recoloured || null, kB: Math.round(fs.statSync(out).size / 1024) });
  console.log(`${M.id.padEnd(13)} ${String(before).padStart(7)} → ${String(after).padStart(6)} triangles${recoloured ? `, ${recoloured} vertex colours mapped` : ''}`);
}
fs.writeFileSync(path.join(OUT_DIR, 'models.json'), JSON.stringify({ generated: 'tools/workarea-models.mjs', errorMm: ERROR_MM,
  colours: { lime: '#c4d42a', charcoal: '#33373b' }, models: report }, null, 1) + '\n');
