#!/usr/bin/env python3
"""
build_connector.py — the supplied female ILME connector (supply side) as a GLB for step 16 (v4.1)
==================================================================================================

Source: mhv_06_lg25.stp (TraceParts / ILME, STEP AP214, one product, surface model of 559 shells, one colour). The
geometry is tessellated without changing its shape or proportions (BRepMesh, 0.15 mm deflection) and re-framed:

  connector frame   origin = centre of the mating face (STEP z = 0), +Y = into the hood towards its M25 cable entry
                    (STEP +Z), +X = STEP +X (the lever's pivot axis, the long 61 mm side), +Z = STEP -Y; metres.

Nodes, split by geometry (never by guess):
  body   the hood: every shell inside the housing envelope (|x| <= 30.5, |y| <= 21.5 mm, z >= 0 in the STEP)
  lever  the single locking lever: its two cam plates with the hook profile, the centre plates and the grip bar
  pins   the two pivot pins on the long sides (|x| > 36.5 mm, circle r 4.5 mm about STEP (y 0, z 7.5))

The lever is modelled LOCKED in the STEP (grip bar beside the mated housing). Its pivot (pins' axis) and the open angle at
which the mating housing's pegs pass the cam plates freely (offline sweep, see FEMALE in standards.py) go to connector.json.

Usage: python3 pipeline/unit/build_connector.py <mhv_06_lg25.stp> public/assets/unit/connector
"""
from __future__ import annotations

import json
import shutil
import subprocess
import sys
from pathlib import Path

import numpy as np
import trimesh

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_tools import read_parts          # noqa: E402  (the same STEP reader / tessellation as the tool models)

DEFLECTION = 0.15
PIVOT_STEP = (0.0, 0.0, 7.5)               # mm, STEP frame: centre of the pivot pins (measured: circle r 4.5 mm at |x| = 37)
COLOURS = {"body": (167, 175, 180), "lever": (29, 31, 34), "pins": (184, 188, 194)}   # STEP grey; black lever, steel pins (photo)
# STEP (mm) -> connector frame (m): x' = x, y' = z, z' = -y
R = np.array([[1.0, 0, 0], [0, 0, 1.0], [0, -1.0, 0]])


def classify(parts):
    out = {"body": [], "lever": [], "pins": []}
    for name, m in parts.items():
        lo, hi = m.bounds
        if lo[2] >= -0.01 and abs(lo[0]) <= 30.6 and abs(hi[0]) <= 30.6 and hi[1] <= 21.6 and lo[1] >= -21.6:
            out["body"].append(m)
        elif lo[0] > 36.4 or hi[0] < -36.4:
            out["pins"].append(m)
        else:
            out["lever"].append(m)
    return {k: trimesh.util.concatenate(v) for k, v in out.items() if v}


def main():
    src, out = Path(sys.argv[1]), Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    parts = classify(read_parts(src, DEFLECTION))
    scene = trimesh.Scene(); framed = {}
    T = np.eye(4); T[:3, :3] = R
    for name, m in parts.items():
        m = m.copy(); m.apply_transform(T); framed[name] = m.copy()
        m.apply_scale(0.001)
        m.visual = trimesh.visual.ColorVisuals(m, face_colors=np.tile([*COLOURS[name], 255], (len(m.faces), 1)))
        scene.add_geometry(m, node_name=name, geom_name=name)
    raw = out / "mhv-06-lg25.raw.glb"; scene.export(raw)
    dst = out / "mhv-06-lg25.glb"
    gp = shutil.which("gltfpack") or str(Path(__file__).resolve().parents[2] / "node_modules/.bin/gltfpack")
    try:
        subprocess.run([gp, "-i", str(raw), "-o", str(dst), "-cc", "-kn", "-km"], check=True, capture_output=True)
        raw.unlink()
    except Exception as e:  # pragma: no cover
        print(f"[connector] gltfpack failed ({e}); keeping uncompressed"); raw.rename(dst)
    cache = Path(__file__).resolve().parent / "cache"; cache.mkdir(exist_ok=True)       # connector frame, mm: build checks
    np.savez_compressed(cache / "connector_female.npz", **{f"{k}_V": v.vertices.astype(np.float32) for k, v in framed.items()},
                        **{f"{k}_F": v.faces.astype(np.int32) for k, v in framed.items()})
    bb = np.array(scene.bounds)
    piv = R @ np.asarray(PIVOT_STEP, float) * 0.001
    meta = dict(file=dst.name, source=src.name, model="ILME MHV 06 LG25 (hood with single locking lever, M25 entry)",
                frame="origin = centre of the mating face, +Y = into the hood (cable entry), +X = lever pivot axis; metres",
                nodes={k: dict(faces=int(len(v.faces))) for k, v in framed.items()},
                lever=dict(pivot=[round(float(x), 6) for x in piv], axis=[1.0, 0.0, 0.0], locked=0.0,
                           note="modelled locked in the STEP; positive angle about +X raises the grip bar along the hood"),
                boundsM=[[round(float(x), 5) for x in bb[0]], [round(float(x), 5) for x in bb[1]]])
    json.dump(meta, open(out / "connector.json", "w"), indent=1)
    print(f"[connector] {', '.join(f'{k}: {len(v.faces)} faces' for k, v in framed.items())} -> {dst} ({dst.stat().st_size / 1024:.0f} kB)")


if __name__ == "__main__":
    main()
