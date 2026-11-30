#!/usr/bin/env python3
"""
build_hand_tools.py — screwdriver (supplied) and wire cutter / stripper (generic) for the unit tutorial (v2.4)
=============================================================================================================

screwdriver  Vykrutka.STEP (supplied, SolidWorks 2023): Phillips screwdriver, Ø3 mm blade, 103 mm blade length.
             Used on the PE clamp screw and the four fixing screws of the connector insert. The whole screwdriver
             turns about its blade axis (moving part "driver", spin about +Y).
stripper     NOT SUPPLIED (engineering v2.4: "generic cutter/stripper, labelled"): a plain combination wire
             cutter / stripper built here from primitives — two crossed levers on a pivot, a 22 AWG stripping notch
             at the jaw tip, cutting edges, red handle grips. Only its function is shown; it is labelled
             "generic — not supplied" on screen (tools list) and in the engineering report.

Tool frame as every tool (tools.json): origin = working point (screwdriver tip / stripping notch), +Y = from the
working point back into the tool. Stripper: the wire passes through the notch along the tool Z axis; the jaws open
by turning the lower lever about the pivot (moving part "jaw", spin about Z).

Usage: python3 pipeline/unit/build_hand_tools.py Vykrutka.STEP public/assets/unit/tools
"""
import json
import shutil
import subprocess
import sys
from pathlib import Path

import numpy as np
import trimesh

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

# screwdriver STEP frame (mm): blade axis along Y, tip at y = 106.2 (Phillips point), centred at x -22.49, z 9.51
DRIVER_TIP = np.array([-22.49, 106.2, 9.51])
DRIVER_COLOURS = {"blade": (176, 181, 188), "handle": (196, 34, 30), "grip": (28, 29, 31)}
PIVOT_Y = 22.0                         # stripper pivot above the notch (mm)
OPEN_DEG = 14.0                        # stripper jaw opening used by the animation (tools.json)


def _gltfpack(raw, dst):
    gp = shutil.which("gltfpack") or str(HERE.parents[1] / "node_modules/.bin/gltfpack")
    try:
        subprocess.run([gp, "-i", str(raw), "-o", str(dst), "-cc", "-kn", "-km"], check=True, capture_output=True); raw.unlink()
    except Exception as e:  # pragma: no cover
        print(f"gltfpack failed ({e}); keeping uncompressed"); raw.rename(dst)


def _coloured(m, rgb):
    m = m.copy(); m.visual = trimesh.visual.ColorVisuals(m, face_colors=np.tile([*rgb, 255], (len(m.faces), 1))); return m


def _save(name, scene, whole_mm, out, meta_entry):
    np.savez_compressed(HERE / "cache" / f"tool_{name}.npz", V=whole_mm.vertices.astype(np.float32), F=whole_mm.faces.astype(np.int32))
    raw = out / f"{name}.raw.glb"; scene.export(raw)
    dst = out / f"{name}.glb"; _gltfpack(raw, dst)
    meta = json.load(open(out / "tools.json"))
    bb = np.array(scene.bounds)
    meta["tools"][name] = dict(file=dst.name, **meta_entry, boundsM=[[round(float(x), 4) for x in bb[0]], [round(float(x), 4) for x in bb[1]]])
    json.dump(meta, open(out / "tools.json", "w"), indent=1)
    print(f"{name}: {dst.stat().st_size / 1024:.0f} kB, bounds {np.round(bb, 3).tolist()}")


def screwdriver(step_path, out):
    import build_tools as BT
    parts = BT.read_parts(Path(step_path), 0.05)
    # tool frame: origin at the tip, +Y up the blade into the handle, X = STEP +X
    T = np.eye(4); T[:3, :3] = np.array([[1, 0, 0], [0, -1, 0], [0, 0, -1]], float); T[:3, 3] = -T[:3, :3] @ DRIVER_TIP
    scene = trimesh.Scene(); allm = []
    for k, (name, m) in enumerate(parts.items()):
        m = m.copy(); m.apply_transform(T)
        lo, hi = m.bounds
        kind = "blade" if (hi[0] - lo[0]) < 3.5 else ("handle" if m.volume > 8000 else "grip")
        allm.append(m.copy())
        mm = _coloured(m, DRIVER_COLOURS[kind]); mm.apply_scale(0.001)
        scene.add_geometry(mm, node_name=f"Driver_{k}", geom_name=f"Driver_{k}")
    whole = trimesh.util.concatenate(allm)
    tip = whole.vertices[np.argmin(whole.vertices[:, 1])]
    assert np.linalg.norm(tip[[0, 2]]) < 0.3 and abs(tip[1]) < 0.3, tip
    nodes = [f"Driver_{k}" for k in range(len(parts))]
    _save("screwdriver", scene, whole, out, dict(
        source="Vykrutka.STEP", note="Phillips screwdriver (supplied model), Ø3 mm blade",
        movingParts={"driver": {"nodes": nodes, "kind": "spin", "axis": [0.0, 1.0, 0.0], "pivot": [0.0, 0.0, 0.0]}}))


def _prism(poly_xy, z0, z1):
    """Extrude a 2-D polygon (mm, x/y) between z0 and z1."""
    from shapely.geometry import Polygon
    m = trimesh.creation.extrude_polygon(Polygon(poly_xy), z1 - z0); m.apply_translation([0, 0, z0]); return m


def _lever(sign):
    """One lever of the stripper (jaw on the +x side for sign = 1 below the pivot, its handle crossing to -x above it).
    The jaws meet on the plane x = 0; the 22 AWG stripping notch is at the origin."""
    s = sign
    jaw = [(0, -10), (s * 2.5, -11), (s * 6.5, -5), (s * 8.0, PIVOT_Y - 7), (s * 4.0, PIVOT_Y - 2), (0, PIVOT_Y - 2)]
    jaw = jaw if s > 0 else jaw[::-1]
    z0, z1 = (0.0, 3.5) if s > 0 else (-3.5, 0.0)               # the two levers lie on each other at the pivot
    parts = [_prism(jaw, z0, z1)]
    boss = trimesh.creation.cylinder(radius=8.0, height=3.5, sections=32); boss.apply_translation([0, PIVOT_Y, (z0 + z1) / 2])
    parts.append(boss)
    arm = [(s * 6.0, PIVOT_Y + 3), (-s * 3.0, PIVOT_Y + 30), (-s * 10.5, 150), (-s * 4.5, 150), (s * 0.5, PIVOT_Y + 32), (s * -2.0, PIVOT_Y + 3)]
    arm = arm if s > 0 else arm[::-1]
    parts.append(_prism(arm, z0, z1))
    steel = trimesh.util.concatenate(parts)
    # dipped grip: tapered, rounded in plan (more points), thicker than the steel
    import math
    L0, L1 = 58.0, 154.0
    outer = [(-s * (3.6 + 6.4 * (y - L0) / (L1 - L0) + 1.2 * math.sin(math.pi * (y - L0) / (L1 - L0))), y) for y in np.linspace(L0, L1, 9)]
    inner = [(-s * (2.6 + 1.2 * (y - L0) / (L1 - L0)), y) for y in np.linspace(L1, L0, 9)]
    poly = outer + inner
    grip = _prism(poly if s > 0 else poly[::-1], z0 - 2.2, z1 + 2.2)
    return steel, grip


def stripper(out):
    scene = trimesh.Scene(); allm = []
    for s, nm in ((1, "Upper"), (-1, "Lower")):
        steel, grip = _lever(s)
        allm += [steel.copy(), grip.copy()]
        for part, rgb, tag in ((steel, (150, 154, 160), "Steel"), (grip, (178, 28, 30), "Grip")):
            m = _coloured(part, rgb); m.apply_scale(0.001)
            scene.add_geometry(m, node_name=f"{nm}{tag}", geom_name=f"{nm}{tag}")
    whole = trimesh.util.concatenate(allm)
    _save("stripper", scene, whole, out, dict(
        source="generic (built by build_hand_tools.py) — NOT SUPPLIED",
        note="generic wire cutter / stripper (not supplied, engineering v2.4): cuts the lead ends and strips the insulation",
        movingParts={"jaw": {"nodes": ["LowerSteel", "LowerGrip"], "kind": "spin", "axis": [0.0, 0.0, 1.0], "pivot": [0.0, PIVOT_Y / 1000, 0.0]}},
        openDeg=OPEN_DEG))


def main():
    out = Path(sys.argv[2])
    screwdriver(sys.argv[1], out)
    stripper(out)


if __name__ == "__main__":
    main()
