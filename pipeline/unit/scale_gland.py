#!/usr/bin/env python3
"""
scale_gland.py — v4.3 (Aeroex engineering): the cable gland of the motor-cable connector hood (TMAV 06 L25) is an M25 gland,
not M20. The supplied model (TMAV-06-L25_M20-Gland_Assembly.stp: "M20 Cable Gland Body" + "M20 Cable Gland Nut") is the only
gland geometry supplied, so — as for the female connector's gland in v4.2 — it is scaled 25/20 about its SEAT (the body's flange
on the hood boss, y = -117 mm, on the gland axis): the thread (Ø20 → Ø25) then fills the hood's M25 entry (bore Ø25.6) and the
flange still sits on the boss. Body and nut are one gland (the nut screws onto the body) and are scaled together.

Updates, once (a marker in the mesh cache makes the script refuse to scale twice):
  pipeline/unit/cache/meshes.npz          the two part meshes (mm) used by the collision checks
  pipeline/unit/unit-analysis.json        their bounding boxes and centres
  public/assets/unit/MF-550-210-B_GROUPED_ASSEMBLY.glb
                                          the transform of each part's mesh node (the dequantisation node under the part node:
                                          T(S)·1.25·T(-S) applied — the compressed geometry itself is untouched)
  public/assets/unit/assembly.json        node bboxes / centroids / volumes / axial sizes, BOM envelopes and volumes
The display names (M25 Cable Gland Body / Nut) are set by the build (steps_unit.CAD_RENAME); the CAD instance names are kept in
each node's `cadSource`.

  python3 pipeline/unit/scale_gland.py
"""
from __future__ import annotations

import json
import struct
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
NPZ = HERE / "cache" / "meshes.npz"
ANALYSIS = HERE / "unit-analysis.json"
GLB = ROOT / "public/assets/unit/MF-550-210-B_GROUPED_ASSEMBLY.glb"
ASM = ROOT / "public/assets/unit/assembly.json"
PARTS = ("M20 Cable Gland Body", "M20 Cable Gland Nut")
K = 25.0 / 20.0
MARK = "META::gland_m25"


def main():
    M = dict(np.load(NPZ, allow_pickle=True))
    if MARK in M: raise SystemExit("scale_gland: the gland is already M25 (marker in meshes.npz) — nothing done")
    body, hood = M["V::M20 Cable Gland Body"].astype(float), M["V::Connector Hood"].astype(float)
    seat_y = float(hood[:, 1].max())                                       # the hood's top = the body flange's seat
    thread = body[body[:, 1] < seat_y - 1.0]
    S = np.array([(thread[:, 0].min() + thread[:, 0].max()) / 2, seat_y, (thread[:, 2].min() + thread[:, 2].max()) / 2])
    assert abs(seat_y + 117.0) < 0.3 and float(body[body[:, 1] > seat_y + 0.5, 1].min()) >= seat_y - 0.2, seat_y
    print(f"seat S = {S.round(2)} mm, scale {K}")
    for n in PARTS:
        M[f"V::{n}"] = ((M[f"V::{n}"].astype(float) - S) * K + S).astype(M[f"V::{n}"].dtype)
    M[MARK] = np.array([K, *S])
    np.savez_compressed(NPZ, **M)

    A = json.load(open(ANALYSIS))
    for n in PARTS:
        p = A["parts"][n]
        b = np.array(p["bbox"], float).reshape(2, 3); p["bbox"] = [round(float(v), 3) for v in ((b - S) * K + S).ravel()]
        p["centre"] = [round(float(v), 3) for v in (np.array(p["centre"], float) - S) * K + S]
    json.dump(A, open(ANALYSIS, "w"), indent=1)

    raw = GLB.read_bytes()
    jlen = struct.unpack("<I", raw[12:16])[0]
    J = json.loads(raw[20:20 + jlen]); rest = raw[20 + jlen:]
    Sm = S / 1000.0
    for node in J["nodes"]:
        cad = (node.get("extras") or {}).get("cad", "")
        if not any(cad.startswith(n) for n in PARTS): continue
        T = np.array(node["translation"], float); Sl = Sm - T                 # the seat in the part node's frame
        for c in node["children"]:
            ch = J["nodes"][c]
            t = np.array(ch.get("translation", [0, 0, 0]), float); s = np.array(ch.get("scale", [1, 1, 1]), float)
            ch["translation"] = [float(v) for v in Sl + K * (t - Sl)]
            ch["scale"] = [float(v) for v in s * K]
        print(f"GLB node {node['name']} ({cad}) mesh node scaled about {Sl.round(4)}")
    js = json.dumps(J, separators=(",", ":")).encode()
    js += b" " * ((4 - len(js) % 4) % 4)
    total = 12 + 8 + len(js) + len(rest)
    GLB.write_bytes(raw[:8] + struct.pack("<I", total) + struct.pack("<I", len(js)) + b"JSON" + js + rest)

    asm = json.load(open(ASM))
    Sm_ = S / 1000.0
    for n in asm["nodes"]:
        if n["name"] not in PARTS and n.get("cadSource", "").rsplit("-", 1)[0] not in PARTS: continue
        for k in ("bboxMin", "bboxMax", "centroid"):
            n[k] = [round(float(v), 6) for v in (np.array(n[k], float) - Sm_) * K + Sm_]
        n["volumeMm3"] = round(n["volumeMm3"] * K ** 3, 3)
        if n.get("axial"): n["axial"]["lengthMm"] = round(n["axial"]["lengthMm"] * K, 3); n["axial"]["diameterMm"] = round(n["axial"]["diameterMm"] * K, 3)
    for row in asm["bom"] + asm.get("partsList", []):
        if row["name"] not in PARTS and row.get("cadSource") not in PARTS: continue
        if row.get("envelopeMm"): row["envelopeMm"] = [round(v * K, 2) for v in row["envelopeMm"]]
        if row.get("volumeMm3"): row["volumeMm3"] = round(row["volumeMm3"] * K ** 3, 2)
    json.dump(asm, open(ASM, "w"), separators=(",", ":"))
    print("done: meshes.npz, unit-analysis.json, GLB, assembly.json")


if __name__ == "__main__":
    main()
