#!/usr/bin/env python3
"""
build_workarea.py — v3.0 digital work area of the Mist-Fit 550 assembly bench  (npm run workarea:build)

Writes public/assets/workarea/workarea.json: the stations, tools, hardware locations and scene layout of the WORK AREA
view (js/workarea/WorkArea.js), modelled from the six supplied photographs of the bench (WorkArea1 … WorkArea6,
docs/work-area.md lists what was identified in each). Frame: metres, x along the bench (left → right as photographed),
y up (floor 0, bench top 0.90), z towards the operator (bench front edge +0.38, pegboard −0.39).

  stations[]  { id, name, summary, camera{target, position}, objects[], tools[], hardware[], steps[] }
  objects[]   { id, name, kind (tool | hardware | consumable | label | fixture | document | storage | ppe | prep),
                station, prims[] (box / cyl / helix / plane / tool GLB / unit-GLB part), info{…} }
  tools[]     { id, name, model (assets/unit/tools GLB or generic shape), station, location, steps[], purpose, note }
  prep        clip-nut preparation layout (from hardware.json: total and the quantity for each destination step)

Step associations are computed, not typed: tools from steps[].tools of assets/unit/assembly.json, hardware from
assets/unit/hardware.json. Anything the photographs do not show clearly is marked `identify: false` with a note
(never guessed): bin contents, the blue cylindrical tool at the right end, the label rolls' artwork.
"""
from __future__ import annotations

import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ASM = ROOT / "public/assets/unit/assembly.json"
HW = ROOT / "public/assets/unit/hardware.json"
OUT = ROOT / "public/assets/workarea/workarea.json"

TOP = 0.90            # bench top (m)
BACK = -0.39          # pegboard face (z)
FRONT = 0.38
PLY = "#d6b88c"; PLY_D = "#c9a774"; NAVY = "#1d2a44"; BLUE = "#1f3f73"; CARD = "#9a7a55"; CARD_L = "#b99a6e"


def box(size, pos, color, rot=(0, 0, 0), rough=0.8, metal=0.0, **k):
    return dict(shape="box", size=[round(v, 4) for v in size], pos=[round(v, 4) for v in pos], rot=list(rot), color=color, rough=rough, metal=metal, **k)


def cyl(r, h, pos, color, rot=(0, 0, 0), rough=0.6, metal=0.0, r2=None, seg=24, **k):
    return dict(shape="cyl", r=r, r2=r if r2 is None else r2, h=h, pos=[round(v, 4) for v in pos], rot=list(rot), color=color, rough=rough, metal=metal, seg=seg, **k)


def plane(size, pos, color, rot=(0, 0, 0), text=None, **k):
    return dict(shape="plane", size=list(size), pos=[round(v, 4) for v in pos], rot=list(rot), color=color, **({"text": text} if text else {}), **k)


def tool(tid, pos, rot=(0, 0, 0), scale=1.0):
    return dict(shape="tool", tool=tid, pos=[round(v, 4) for v in pos], rot=list(rot), scale=scale)


def helix(a, b, radius, turns, tube, color):
    return dict(shape="helix", a=list(a), b=list(b), radius=radius, turns=turns, tube=tube, color=color)


def main():
    A = json.loads(ASM.read_text()); H = json.loads(HW.read_text())
    items = {i["id"]: i for i in H["items"]}
    tool_steps = {}
    for k, s in enumerate(A["steps"], 1):
        for t in s.get("tools") or []:
            tool_steps.setdefault(t["id"], []).append(k)
    step_title = {k: s["title"] for k, s in enumerate(A["steps"], 1)}

    objects = []

    def obj(oid, name, kind, station, prims, **info):
        objects.append(dict(id=oid, name=name, kind=kind, station=station, prims=prims, info=info))

    # ---------------------------------------------------------------- the bench itself (fixtures)
    rack = [box((0.08, 2.75, 0.08), (x, 1.375, z), BLUE, rough=0.5, metal=0.3) for x in (-1.93, 1.93) for z in (-0.40, 0.40)]
    rack += [box((3.94, 0.12, 0.05), (0, TOP - 0.10, FRONT + 0.03), NAVY, rough=0.45, metal=0.25),            # bench beam (front)
             box((3.94, 0.12, 0.05), (0, 2.11, FRONT + 0.03), NAVY, rough=0.45, metal=0.25),                  # top beam (front)
             box((3.94, 0.12, 0.05), (0, 2.11, -0.43), NAVY, rough=0.45, metal=0.25),
             box((3.86, 0.03, 0.80), (0, TOP - 0.015, 0), PLY, rough=0.85),                                  # bench top (plywood)
             box((1.30, 0.004, 0.76), (1.20, TOP + 0.002, 0.0), CARD_L, rough=0.95),                         # cardboard on the right
             box((3.86, 1.15, 0.02), (0, TOP + 0.575, BACK - 0.01), PLY, rough=0.85),                         # pegboard / backboard
             box((0.02, 1.15, 0.62), (1.92, TOP + 0.575, -0.10), PLY_D, rough=0.85),                          # right side board
             box((3.86, 0.025, 0.86), (0, 2.18, 0), PLY_D, rough=0.85),                                       # top shelf deck
             box((3.86, 0.03, 0.80), (0, 0.10, 0), PLY_D, rough=0.9)]                                         # lower deck
    rack += [box((0.03, 0.004, 3.7), (0, 2.03, BACK + 0.03), "#ffd23f", rot=(0, 90, 0), emissive="#ffc21a", rough=0.5)]   # LED strip
    obj("bench", "Assembly bench (pallet-rack frame, plywood top and pegboard)", "fixture", None, rack,
        note="About 3.9 m long, 0.8 m deep, top at about 0.9 m — proportions from the photographs (not measured).")
    obj("air-hose", "Coiled air hose (yellow) along the top of the pegboard", "fixture", "power", [helix((-1.85, 2.0, BACK + 0.06), (1.85, 2.0, BACK + 0.06), 0.035, 46, 0.007, "#f4c20d")])

    # ---------------------------------------------------------------- station: power tools and charging (left)
    drills = []
    for r, z in enumerate((0.06, 0.20, 0.32)):
        for c in range(4):
            drills.append(dict(tool("drill", (-1.78 + c * 0.15 + r * 0.04, TOP + 0.16, z), rot=(-90, -60 + 8 * c, 0)), order="YXZ"))   # standing on the battery
    obj("drills", "Cordless drill / drivers (row on the bench)", "tool", "power", drills, tool="drill",
        note="Twelve drill / drivers stand on the bench in the photographs (yellow-green Ryobi); shown with the drill model used in the tutorial.")
    obj("chargers", "Battery chargers (2) and power bar", "fixture", "power",
        [box((0.12, 0.17, 0.07), (-1.36, 1.45, BACK + 0.04), "#202326", rough=0.6), box((0.12, 0.15, 0.07), (-1.18, 1.44, BACK + 0.04), "#202326", rough=0.6),
         box((0.05, 0.62, 0.04), (-1.72, 1.40, BACK + 0.03), "#c9ccd1", rough=0.4, metal=0.5)])
    obj("tapdrill", "Tapping: drill with tap (location not visible in the photographs)", "tool", "power",
        [dict(tool("tapdrill", (-1.24, TOP + 0.16, 0.30), rot=(-90, -40, 0)), order="YXZ")], tool="tapdrill", identify=False,
        note="The tap itself is not visible in the photographs — shown with the drills; confirm where the taps are kept.")
    obj("heat-gun", "Heat gun (blue), hanging on the left upright", "tool", "power",
        [cyl(0.03, 0.20, (-1.88, 1.05, 0.46), "#2152c4", rot=(0, 0, 90)), box((0.04, 0.12, 0.05), (-1.93, 0.96, 0.46), "#2152c4")],
        note="Not used in the 40 unit-installation steps.")
    obj("shop-vac", "Hand vacuum (left of the drills)", "fixture", "power",
        [cyl(0.06, 0.26, (-1.80, TOP + 0.13, -0.25), "#c8ced6", rough=0.2), cyl(0.05, 0.06, (-1.80, TOP + 0.29, -0.25), "#202326")])

    # ---------------------------------------------------------------- station: hardware bins (left centre)
    bins = []
    cols = [-1.12 + i * 0.077 for i in range(6)] + [-0.66 + i * 0.077 for i in range(6)]
    rows = [(1.42, "#c8302c"), (1.35, "#c8302c"), (1.28, "#1f4fbf"), (1.21, "#1f4fbf"), (1.14, "#1f4fbf"), (1.07, "#e2b913"), (1.00, "#e2b913")]
    for x in cols:
        for y, col in rows:
            bins.append(box((0.072, 0.058, 0.11), (x, y, BACK + 0.065), col, rough=0.55))
            bins.append(box((0.060, 0.012, 0.07), (x, y + 0.022, BACK + 0.07), "#8f969e", rough=0.6, metal=0.4))     # parts inside
    bins += [box((0.12, 0.08, 0.20), (x, TOP + 0.04, BACK + 0.11), "#1f4fbf", rough=0.55) for x in (-0.55, -0.42, -0.29)]
    bins += [plane((0.09, 0.025), (-0.55, TOP + 0.03, BACK + 0.212), "#ffffff", text=["REV D", "T-Bolts"]),
             plane((0.09, 0.025), (-0.29, TOP + 0.03, BACK + 0.212), "#ffffff", text=["Door Handles"])]
    obj("bins", "Hardware bins (red / blue / yellow, on rails)", "hardware", "hardware", bins, identify=False,
        note="Fasteners and fittings in about 90 small bins; the contents of each bin cannot be identified from the photographs, so no "
             "MF-550 item is assigned to a particular bin.")
    obj("cable-ties", "Cable ties and small parts (bench)", "consumable", "hardware",
        [box((0.10, 0.03, 0.07), (-0.12, TOP + 0.015, 0.05), "#e9e6dc", rough=0.8)], hardware=["cable-tie"], identify=False,
        note="Representative: the photographs do not show where the cable ties are kept.")

    # clip-nut preparation layout (proposed): three compartments, quantities from the hardware data — v3.1: one per installation
    # location (all 14 are installed in step 2: base flange, impeller bracket supports, upper door flange)
    prep = H["prep"]; groups = prep["groups"]
    tray_x0, tray_z = -1.05, 0.23
    prims = [box((0.62, 0.012, 0.20), (tray_x0 + 0.31, TOP + 0.006, tray_z), "#e7e9ec", rough=0.7)]
    clip_nodes = items["clip-nut"]["render"]["nodes"]
    slots = []
    for gi, g in enumerate(groups):
        cx = tray_x0 + 0.105 + gi * 0.205
        prims += [box((0.19, 0.03, 0.18), (cx, TOP + 0.021, tray_z), "#f6f7f8", rough=0.65),
                  plane((0.17, 0.035), (cx, TOP + 0.0375, tray_z + 0.07), "#1b242e", rot=(-90, 0, 0), text=[g.get("location") or f"Step {g['step']}", f"{g['qty']} clip nuts"], ink="#ffffff")]
        for k in range(g["qty"]):
            r, c = divmod(k, 4)
            p = (cx - 0.06 + c * 0.04, TOP + 0.045, tray_z - 0.035 + r * 0.045)
            prims.append(dict(shape="part", nodes=clip_nodes, pos=[round(v, 4) for v in p], rot=[0, 20 * (k % 3), 0], scale=1.0))
            slots.append(dict(step=g["step"], location=g.get("location"), pos=[round(v, 4) for v in p]))
    obj("clip-nut-prep", f"Clip-nut preparation tray — {prep['total']} clip nuts, separated by location", "prep", "hardware", prims,
        hardware=["clip-nut"], prep=True,
        note="Preparation layout proposed for this bench (not in the photographs): the clip nuts of the unit counted out before the "
             "assembly and separated by where they go (" + ", ".join(f"{g['qty']} {(g.get('location') or '').lower()}" for g in groups) + ") — all are "
             "installed in step " + ", ".join(sorted({str(g["step"]) for g in groups})) + ".")

    # ---------------------------------------------------------------- station: hand tools (pegboard centre)
    hand = []
    obj("torque-wrench", "Torque wrench (pegboard, upper left)", "tool", "handtools",
        [dict(tool("torquewrench", (-0.40, 1.72, BACK + 0.03)), fit="board", angle=62)], tool="torquewrench")
    obj("ratchet", "3/8 in ratchet with extension (pegboard)", "tool", "handtools",
        [dict(tool("ratchet", (-0.46, 1.56, BACK + 0.03)), fit="board", angle=55), cyl(0.006, 0.18, (-0.33, 1.50, BACK + 0.03), "#b8bcc2", rot=(0, 0, 40), metal=0.8, rough=0.3)],
        tool="ratchet")
    wr = []
    for i in range(9):
        L = 0.24 - i * 0.017
        x = 0.02 + i * 0.045; y = 1.70 - L / 2
        wr += [box((0.014, L, 0.004), (x, y, BACK + 0.012), "#c4c8ce", rough=0.3, metal=0.85), cyl(0.014, 0.006, (x, y + L / 2, BACK + 0.012), "#c4c8ce", rot=(90, 0, 0), metal=0.85, rough=0.3),
               box((0.016, 0.012, 0.005), (x, y + L * 0.18, BACK + 0.014), "#e0332b", rough=0.6)]
    obj("wrench-set", "Combination wrench set (pegboard)", "tool", "handtools", wr, note="Generic: no MF-550 step names these wrenches.")
    obj("adjustable-wrench", "Adjustable wrenches (pegboard)", "tool", "handtools",
        [dict(tool("wrench", (0.56, 1.58, BACK + 0.02)), fit="board", angle=0), dict(tool("wrench", (0.47, 1.17, BACK + 0.02), scale=0.9), fit="board", angle=-8)], tool="wrench")
    obj("screwdrivers", "Screwdrivers (pegboard)", "tool", "handtools",
        [dict(tool("screwdriver", (0.06, 1.26, BACK + 0.03)), fit="board", angle=0)]
        + [cyl(0.011, 0.11, (0.12 + i * 0.05, 1.30, BACK + 0.03), c, rough=0.5) for i, c in enumerate(("#e2672a", "#1b1d22", "#c93a2f", "#1b1d22", "#e2672a"))]
        + [cyl(0.003, 0.12, (0.12 + i * 0.05, 1.19, BACK + 0.03), "#b8bcc2", metal=0.9, rough=0.3) for i in range(5)], tool="screwdriver")
    pl = []
    for i, c in enumerate(("#2b5fc4", "#2b5fc4", "#1b1d22")):
        x = 0.14 + i * 0.12
        pl += [box((0.012, 0.11, 0.01), (x - 0.012, 1.02, BACK + 0.02), c, rot=(0, 0, 6)), box((0.012, 0.11, 0.01), (x + 0.012, 1.02, BACK + 0.02), c, rot=(0, 0, -6)),
               box((0.02, 0.05, 0.012), (x, 1.10, BACK + 0.02), "#9aa0a7", metal=0.8, rough=0.3)]
    obj("side-cutters", "Pliers and side cutters (pegboard)", "tool", "handtools", pl, tool="cutter",
        note="Side cutter: the tutorial cuts the cable-tie tails with a generic cutter (not supplied).")
    obj("stripper", "Wire stripper (pegboard)", "tool", "handtools", [dict(tool("stripper", (0.78, 1.08, BACK + 0.03)), fit="board", angle=8)], tool="stripper",
        note="The photographs show automatic wire strippers; the tutorial uses a GENERIC cutter / stripper model (not supplied).")
    obj("crimper", "Ratchet crimping pliers (pegboard)", "tool", "handtools", [dict(tool("crimper", (1.04, 1.42, BACK + 0.03)), fit="board", angle=-6)], tool="crimper",
        note="Not used in the unit installation since v3.0 (no ferrules, no crimping in step 15).")
    obj("rivet-gun", "Hand rivet gun (pegboard, lower right)", "tool", "handtools",
        [box((0.24, 0.025, 0.02), (0.98, 1.06, BACK + 0.03), "#1b1d22", rot=(0, 0, 25)), box((0.20, 0.022, 0.02), (1.00, 1.12, BACK + 0.03), "#e6c21a", rot=(0, 0, 5)),
         cyl(0.012, 0.05, (0.87, 1.11, BACK + 0.03), "#9aa0a7", rot=(0, 0, 90), metal=0.8)], tool="rivetgun", identify=False,
        note="The photographs show a manual hand riveter; the tutorial animates the supplied cordless blind-rivet gun model (step 28) — confirm which tool is used.")
    obj("marker-basket", "Markers and pens (basket)", "tool", "handtools",
        [box((0.16, 0.07, 0.07), (-0.10, 1.40, BACK + 0.045), "#6b7078", rough=0.7), dict(tool("marker", (-0.13, 1.45, BACK + 0.045)), fit="board", angle=-6),
         dict(tool("marker", (-0.08, 1.46, BACK + 0.05)), fit="board", angle=10)],
        tool="marker")
    obj("snips", "Tin snips and scissors (pegboard)", "tool", "handtools",
        [box((0.02, 0.16, 0.01), (x, 1.47, BACK + 0.02), "#d4552a", rot=(0, 0, a)) for x, a in ((0.90, 12), (0.92, -12), (1.15, 10), (1.17, -10))],
        note="Not named in the 40 unit-installation steps.")
    obj("tape-measure", "Tape measure (bench)", "tool", "handtools", [box((0.07, 0.07, 0.035), (0.22, TOP + 0.035, 0.18), "#f3c623", rough=0.5)],
        note="Not named in the steps; the decal positions in step 27 are given as dimensions.")

    # ---------------------------------------------------------------- station: labels, decals and documents (centre right)
    rolls = [cyl(0.035, 0.05, (0.62 + i * 0.07, 1.76, BACK + 0.05), "#f2f2ef", rot=(0, 0, 90)) for i in range(3)]
    rolls += [box((0.006, 0.006, 0.0), (0, 0, 0), "#000")][:0]
    rolls += [plane((0.045, 0.40), (0.62 + i * 0.07, 1.54, BACK + 0.085), c) for i, c in enumerate(("#f6f1e8", "#f7e7c9", "#d7322b"))]
    rolls += [cyl(0.006, 0.30, (0.69, 1.76, BACK + 0.05), "#202326", rot=(0, 0, 90))]
    obj("label-rolls", "Label rolls on a rod (warning / caution labels)", "label", "labels", rolls, identify=False,
        note="Rolls of printed warning and caution labels; their exact artwork cannot be read in the photographs — the MF-550 labels "
             "of steps 17 and 28 are listed with their purchasing data in the hardware panel.")
    obj("decal-sheets", "AEROEX / MIST-FIT front decal sheets", "label", "labels",
        [plane((0.46, 0.12), (1.18, TOP + 0.08, -0.20), "#f3f3f1", rot=(-12, 0, 0), text=["AEROEX", "MIST-FIT"], ink="#5d636b"),
         plane((0.46, 0.12), (1.20, TOP + 0.08, -0.17), "#f3f3f1", rot=(-12, 0, 0), text=["AEROEX", "MIST-FIT"], ink="#5d636b")],
        hardware=["decal-aeroex", "decal-mistfit", "decal-mf550"])
    obj("data-tags", "Black metal data tags (bench edge, below the pegboard)", "label", "labels",
        [box((0.10, 0.002, 0.05), (0.10 + i * 0.12, TOP + 0.002, BACK + 0.06), "#2a2c30", rough=0.4, metal=0.6) for i in range(6)],
        hardware=["data-tag"], note="Dark plates lying along the pegboard; identified as the data tags from their size and colour — confirm.")
    docs = [plane((0.21, 0.28), (-0.82, 1.74, BACK + 0.002), "#fbfbf8", text=["Private Label", "Companies"]),
            plane((0.26, 0.20), (-0.05, 1.80, BACK + 0.002), "#eef3fb", text=["Staples", "(list)"]),
            plane((0.26, 0.20), (0.66, 1.86, BACK + 0.002), "#fbfbf8", text=["Unit drawing"]),
            plane((0.20, 0.28), (0.98, 1.80, BACK + 0.002), "#fbfbf8", text=["Motor to", "Unit List"]),
            plane((0.20, 0.27), (1.30, 1.30, BACK + 0.002), "#fbfbf8", text=["Stickers for", "the box", "(Elliott units)"]),
            plane((0.18, 0.30), (1.55, 1.62, BACK + 0.002), "#f6f6f2", text=["Calendar"])]
    obj("documents", "Work documents on the pegboard", "document", "labels", docs,
        note="Lists and drawings pinned to the board (motor-to-unit list, private-label rules, box stickers, a unit drawing).")
    obj("tape-dispenser", "Packaging tape dispenser", "tool", "labels",
        [cyl(0.05, 0.05, (1.22, 1.52, BACK + 0.06), "#e8e1d0", rot=(90, 0, 0)), box((0.04, 0.12, 0.05), (1.22, 1.45, BACK + 0.05), "#2152c4")],
        note="Not named in the 40 unit-installation steps.")

    # ---------------------------------------------------------------- station: sealing and finishing (right end)
    obj("caulking-gun", "Caulking gun (right end of the bench)", "tool", "sealing",
        [dict(tool("caulking", (1.50, TOP + 0.04, 0.12)), fit="bench", angle=12)], tool="caulking", hardware=["sealant-ht200", "black-silicone"],
        note="The cartridge gun lies at the right end of the bench in the photographs; sealant cartridges (HT 200, black silicone) are "
             "not visible — representative.")
    obj("blue-tool", "Blue cylindrical air tool (right end)", "tool", "sealing",
        [cyl(0.03, 0.22, (1.73, TOP + 0.11, -0.12), "#2152c4"), cyl(0.032, 0.04, (1.73, TOP + 0.24, -0.12), "#f3c623")], identify=False,
        note="Not identified from the photographs — confirm what it is and whether the unit installation uses it.")
    obj("alcohol", "Isopropyl alcohol spray bottle", "consumable", "sealing",
        [cyl(0.04, 0.20, (1.66, TOP + 0.10, 0.02), "#f4f6f8", rough=0.3), cyl(0.012, 0.05, (1.66, TOP + 0.225, 0.02), "#2152c4")],
        note="Not named in the steps (surface cleaning before sealant or labels is not specified).")
    obj("parts-boxes", "White parts boxes and yellow bin with hardware", "hardware", "sealing",
        [box((0.26, 0.08, 0.18), (1.30, TOP + 0.04, -0.15), "#f2f2f2", rough=0.8), box((0.22, 0.12, 0.16), (1.44, TOP + 0.10, -0.20), "#f2f2f2", rot=(0, 0, -18)),
         box((0.18, 0.07, 0.12), (1.02, TOP + 0.035, -0.22), "#f3c623", rough=0.55)], identify=False,
        note="Boxed hardware; contents not identifiable from the photographs.")
    obj("ppe", "Face shield and respirators (right board)", "ppe", "sealing",
        [box((0.20, 0.16, 0.02), (1.90, 1.62, 0.02), "#f3c623", rot=(0, 90, 0)), cyl(0.04, 0.05, (1.88, 1.42, 0.12), "#e9ebee", rot=(0, 0, 90)),
         cyl(0.04, 0.05, (1.88, 1.42, -0.02), "#e9ebee", rot=(0, 0, 90))], note="Personal protective equipment kept at the bench.")

    # ---------------------------------------------------------------- station: storage (top shelf, under the bench)
    stacks = []
    for (x, w, h, lbl) in ((-1.05, 0.90, 0.42, "Rear Pads"), (-0.30, 0.80, 0.22, None), (0.75, 1.00, 0.46, "Side Pads"), (1.55, 0.70, 0.36, "Front Pads")):
        stacks.append(box((w, h, 0.70), (x, 2.195 + h / 2, -0.02), CARD, rough=0.95))
        if lbl: stacks.append(plane((0.09, 0.06), (x - w / 2 + 0.25, 2.11, FRONT + 0.057), "#f7f7f5", text=[lbl]))
    obj("packaging", "Packaging pads on the top shelf (rear, side, front pads)", "storage", "storage", stacks,
        note="Corrugated pads used for packing finished units; shelf tags read Rear Pads, Side Pads and Front Pads.")
    mot = []
    for i in range(7):
        for j in range(2):
            x = -1.55 + i * 0.46; y = 0.12 + 0.17 + j * 0.34
            mot += [box((0.42, 0.33, 0.40), (x, y, 0.0), "#b9925f", rough=0.95), plane((0.16, 0.20), (x, y, 0.201), "#f4f2ec", text=["TECHTOP", "motor"])]
    obj("motor-stock", "Motor stock under the bench (TECHTOP boxes)", "storage", "storage", mot,
        note="Boxed three-phase motors (TECHTOP labels) stored under the bench; the MF-550 uses the CFM motorized impeller instead.")

    # ---------------------------------------------------------------- stations, tools, hardware
    STATIONS = [
        ("power", "Power tools and charging", "Cordless drill / drivers lined up on the bench, chargers and power bar on the board.", (-1.45, 1.15, 0.05), (-1.25, 1.55, 1.45)),
        ("hardware", "Hardware bins and clip-nut preparation", "Fasteners in the bin wall; the clip nuts of the unit counted out and separated by location on the bench in front.", (-0.68, 1.12, 0.02), (-0.55, 1.50, 1.40)),
        ("handtools", "Hand tools (pegboard)", "Torque wrench, ratchet, wrenches, screwdrivers, pliers, strippers, crimper and rivet gun on the pegboard.", (0.30, 1.38, -0.30), (0.40, 1.55, 1.25)),
        ("labels", "Labels, decals and documents", "Label rolls, the front decal sheets, the data tags and the work documents.", (0.95, 1.35, -0.25), (1.05, 1.55, 1.15)),
        ("sealing", "Sealing and finishing (right end)", "Caulking gun, cleaning alcohol, boxed hardware and protective equipment.", (1.52, 1.10, -0.05), (1.10, 1.55, 1.25)),
        ("storage", "Storage: packaging and motor stock", "Packaging pads on the top shelf, boxed motors under the bench.", (0.0, 1.20, 0.0), (0.2, 1.75, 4.2)),
    ]
    TOOLS = [
        ("drill", "Cordless drill + socket", "drills", "power", "Drives the bolts and screws (sockets resized to each hex) — and turns the taps"),
        ("tapdrill", "Drill with tap", "tapdrill", "power", "Taps the clamp-bracket holes (#8-32 UNC) and the gauge hole (1/4 in NPT)"),
        ("torquewrench", "Torque wrench + 10 mm socket", "torque-wrench", "handtools", "Tightens the four motor mounting bolts"),
        ("ratchet", "3/8 in ratchet + deep socket", "ratchet", "handtools", "Tightens the L-connector locknut from inside"),
        ("wrench", "Adjustable wrench", "adjustable-wrench", "handtools", "Holds the clamp bolt heads; tightens the pressure gauge"),
        ("screwdriver", "Phillips screwdriver", "screwdrivers", "handtools", "PE clamp screw and the four connector-insert screws"),
        ("cutter", "Side cutter", "side-cutters", "handtools", "Cuts the cable-tie tails"),
        ("stripper", "Wire cutter / stripper", "stripper", "handtools", "Cuts the factory ends and strips 1/4 in from the motor leads"),
        ("crimper", "Ratchet crimping pliers", "crimper", "handtools", "Not used in the unit installation since v3.0"),
        ("rivetgun", "Rivet gun", "rivet-gun", "handtools", "Sets the two closed-end rivets of the data tag"),
        ("marker", "Marker", "marker-basket", "handtools", "Draws the tightening marks on the motor bolts"),
        ("caulking", "Caulking gun", "caulking-gun", "sealing", "HT 200 bead on the L-connector thread; black silicone on the door gasket"),
    ]
    tools = []
    for tid, name, oid, st, purpose in TOOLS:
        steps = tool_steps.get(tid, [])
        o = next(x for x in objects if x["id"] == oid)
        tools.append(dict(id=tid, name=name, object=oid, station=st, location=o["name"], steps=steps, purpose=purpose,
                          model=(f"assets/unit/tools/{tid}.glb" if tid not in ("cutter",) else None), note=o["info"].get("note")))
        o["info"]["steps"] = steps; o["info"]["purpose"] = purpose
    # hardware locations: fasteners in the bins (bin not identified), labels at the labels station, sealants at the right end
    hw_loc = []
    for it in H["items"]:
        if it["category"] in ("Fastener", "Cable entry", "Electrical") or it["id"] == "cable-tie": st, where = "hardware", "Hardware bins (bin not identified in the photographs)"
        elif it["category"] == "Label / decal": st, where = "labels", "Labels, decals and documents"
        elif it["id"] in ("sealant-ht200", "black-silicone", "gasket-tape"): st, where = "sealing", "Sealing and finishing (cartridges not visible in the photographs)"
        else: continue
        if it["id"] == "clip-nut": where = "Hardware bins; counted out on the clip-nut preparation tray"
        if it["id"] == "gasket-tape": where = "Supplied on the filter cover (already applied)"
        hw_loc.append(dict(id=it["id"], station=st, location=where))
    SHORT = dict(power="Power tools", hardware="Hardware", handtools="Hand tools", labels="Labels", sealing="Sealing", storage="Storage")
    stations = []
    for sid, name, summary, tgt, pos in STATIONS:
        objs = [o["id"] for o in objects if o["station"] == sid]
        tl = [t["id"] for t in tools if t["station"] == sid]
        hw = [h["id"] for h in hw_loc if h["station"] == sid]
        steps = sorted({s for t in tools if t["station"] == sid for s in t["steps"]} | {s for h in hw for s in items[h]["relatedSteps"]})
        stations.append(dict(id=sid, name=name, short=SHORT[sid], summary=summary, camera=dict(target=list(tgt), position=list(pos)), objects=objs, tools=tl, hardware=hw, steps=steps))
    narration = work_area_narration(stations, tools, H["prep"], objects)
    out = dict(version=1, generated="pipeline/workarea/build_workarea.py",
               source="Six photographs of the MF-550 assembly bench (WorkArea1-6, Aeroex, 2026-12-07) — see docs/work-area.md",
               frame="metres; x along the bench (left to right as photographed), y up (floor 0, bench top 0.90), z towards the operator",
               # v3.1: the opening view = the WorkAreaPerspective reference (camera recovered from the screenshot: the six rack-upright
               # end points re-projected with 0.55 px RMS at the viewer's 40° vertical field of view); entered with a smooth glide
               overview=dict(target=[0.0, 1.25, 0.0], position=[-4.733, 1.268, 3.894], fov=40, refAspect=2.055,
                             enter=dict(position=[-6.2, 2.35, 6.1], dur=2.2)),
               narration=narration,
               stations=stations, tools=tools, hardwareLocations=hw_loc, prep=dict(H["prep"], slots=slots, object="clip-nut-prep", station="hardware"),
               steps=[dict(step=k, title=step_title[k],
                           tools=[t["id"] for t in tools if k in t["steps"]],
                           hardware=[x["id"] for x in next(s for s in H["steps"] if s["step"] == k)["items"]]) for k in sorted(step_title)],
               objects=objects)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n")
    print(f"{len(stations)} stations, {len(objects)} objects ({sum(len(o['prims']) for o in objects)} shapes), {len(tools)} tools -> {OUT.relative_to(ROOT)}")


def _steps_words(steps):
    """'step 7' / 'steps 4 and 7' / 'steps 13, 18 and 19' (spoken)."""
    steps = list(steps)
    if not steps: return ""
    if len(steps) == 1: return f"step {steps[0]}"
    return "steps " + ", ".join(str(x) for x in steps[:-1]) + f" and {steps[-1]}"


def work_area_narration(stations, tools, prep, objects):
    """v3.1: spoken introduction of each work-area section (WorkArea.js plays one per section, tools/narration records them).
    Every sentence comes from the work-area data, the step data or docs/work-area.md — what the photographs do not show is said
    to be confirmed, never invented; no safety instruction is added that the process documents do not contain."""
    T = {t["id"]: t for t in tools}
    def tool_line(tid, what):
        t = T[tid]; return f"{what} {_steps_words(t['steps'])}." if t["steps"] else ""
    groups = prep["groups"]
    loc = ", ".join(f"{g['qty']} for the {g['location'].lower()}" for g in groups[:-1]) + f", and {groups[-1]['qty']} for the {groups[-1]['location'].lower()}"
    step_of_prep = ", ".join(sorted({str(g["step"]) for g in groups}))
    st = {}
    st["power"] = " ".join(x for x in [
        "Station one: power tools and charging.",
        "The cordless drill drivers stand on the bench, with the two chargers and the power bar on the board beside them.",
        tool_line("drill", "The cordless drill with a socket or bit drives the bolts and screws in"),
        tool_line("tapdrill", "The drill with a tap cuts the threads in"),
        "Where the taps are kept is not visible in the photographs, so confirm their place before you start.",
    ] if x)
    st["hardware"] = " ".join(x for x in [
        "Station two: hardware bins and clip nut preparation.",
        "The fasteners of the unit are kept in the bin wall. Which bin holds which fastener is not readable in the photographs, so check the bin labels.",
        f"In front of the bins, the {prep['total']} clip nuts of one unit are counted out by location: {loc}.",
        f"All of them are installed together in step {step_of_prep}, before the rest of the assembly.",
    ] if x)
    st["handtools"] = " ".join(x for x in [
        "Station three: the hand tools on the pegboard.",
        tool_line("torquewrench", "The torque wrench tightens the four motor mounting bolts in"),
        tool_line("ratchet", "The ratchet with the deep socket tightens the L-connector locknut in"),
        tool_line("screwdriver", "The Phillips screwdriver tightens the P E clamp screw and the connector insert screws in"),
        tool_line("stripper", "The wire cutter and stripper prepares the motor leads in"),
        tool_line("cutter", "The side cutter trims the cable tie tails in"),
        tool_line("wrench", "The adjustable wrench is used in"),
        tool_line("marker", "The marker draws the tightening marks in"),
        tool_line("rivetgun", "The rivet gun sets the data tag rivets in"),
        "The crimping pliers are no longer used: the conductors go into the insert without crimping.",
    ] if x)
    lab = next(s_ for s_ in stations if s_["id"] == "labels")
    st["labels"] = " ".join(x for x in [
        "Station four: labels, decals and documents.",
        "Here you find the label rolls, the front panel decal sheets, the black metal data tags and the work documents.",
        f"The labels and decals are applied in {_steps_words(lab['steps'])}." if lab["steps"] else "",
        "The artwork of the label rolls is not readable in the photographs: use the labels listed with each step.",
    ] if x)
    st["sealing"] = " ".join(x for x in [
        "Station five, at the right end: sealing and finishing.",
        tool_line("caulking", "The caulking gun applies the H T two hundred sealant on the L-connector thread and the black silicone on the door gasket, in"),
        "The isopropyl alcohol, the boxed hardware and the protective equipment, a face shield and respirators, are kept at this end of the bench.",
        "The blue cylindrical tool here is not identified yet.",
    ] if x)
    st["storage"] = " ".join([
        "Station six: storage.",
        "The packaging pads, rear, side and front, are stored on the top shelf.",
        "The boxed motors under the bench are motor stock; the Mist-Fit five fifty uses the motorized impeller instead.",
    ])
    return dict(
        overview=("This is the Mist-Fit five fifty assembly bench. From left to right: the power tools, the hardware bins, the hand tools on the "
                  "pegboard, the labels and documents, and the sealing and finishing end. Packaging is kept above and motor stock below. "
                  "Play the tour, or select a station."),
        prep=(f"Before you start, count out the {prep['total']} clip nuts of one unit and separate them by location: {loc}. "
              f"This only prepares them. All of them are installed together in step {step_of_prep}."),
        review=(f"Every tool is at its place, the hardware is within reach, and the clip nuts are counted out for step {step_of_prep}. "
                "Start the unit installation when you are ready."),
        stations=st,
        sources="workarea.json (stations, tools and their steps from assembly.json, hardware.json, the prep groups) and docs/work-area.md "
                "§ 5 (items to confirm); no safety or handling instruction is added beyond the step instructions")


if __name__ == "__main__":
    main()
