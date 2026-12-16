import { TOOL_COLOUR_FIXES } from './standards.js';

/**
 * v4.4: colour fixes of the supplied tool models, applied when a model is loaded (the model files stay as supplied).
 *
 * MeshColliding_Tool: in the supplied cordless drill (drill.glb and tapdrill.glb: the same drill) the four plates on the
 * sides of the handle's foot, where the battery slides on (Drill_Part_25 … 28), have outer faces coplanar with the handle
 * shell (Drill_Part_31, x = ±22.2 mm): two surfaces in one plane. Three plates are orange like the shell, so nothing shows;
 * Drill_Part_26 is black — black and orange fight for the same pixels and the foot shows dark stripes (z-fighting) that
 * change with the view. The plate takes the colour of its three twins and of the shell around it (TOOL_COLOUR_FIXES): no
 * geometry moved or removed, no overlay, the rest of the tool unchanged. Vertex colours (COLOR_0) are replaced in place;
 * a mesh without vertex colours gets its material colour copied instead.
 */
export function applyToolColourFixes(root, id) {
  const fixes = TOOL_COLOUR_FIXES[id];
  if (!fixes) return 0;
  const byName = new Map();
  root.traverse((o) => { if (o.name && !byName.has(o.name)) byName.set(o.name, o); });
  const meshOf = (n) => { const o = byName.get(n); if (!o) return null; if (o.isMesh) return o; let m = null; o.traverse((x) => { if (!m && x.isMesh) m = x; }); return m; };
  let fixed = 0;
  for (const f of fixes) {
    const dst = meshOf(f.node), src = meshOf(f.colourOf);
    if (!dst || !src) continue;
    const cs = src.geometry.attributes.color, cd = dst.geometry.attributes.color;
    if (cs && cd) {
      const rgb = [cs.getX(0), cs.getY(0), cs.getZ(0)];
      const a = cd.clone();                              // own copy: never writes into a buffer shared with another mesh
      for (let i = 0; i < a.count; i++) a.setXYZ(i, rgb[0], rgb[1], rgb[2]);
      dst.geometry = dst.geometry.clone(); dst.geometry.setAttribute('color', a);
    } else if (src.material && dst.material && !Array.isArray(dst.material)) {
      dst.material = src.material;
    } else continue;
    dst.userData.colourFix = f.colourOf;
    fixed++;
  }
  return fixed;
}
