"""
bench_model.py — v3.2 3D model of the MF-550 assembly bench, measured on the six bench photographs (WorkArea1 … WorkArea6).

Called by build_workarea.py; every object is a list of primitives for js/workarea/Shapes.js. Frame (unchanged since v3.0, the
WorkAreaPerspective camera depends on it): metres, x along the bench (left → right as photographed), y up (floor 0, bench top
0.90), z towards the operator (backboard face −0.39).

HOW THE PHOTOGRAPHS ARE MEASURED (docs/work-area.md § 7)
  The backboard is two plywood sheets: the left one is a standard 4 ft (1.22 m) sheet — its width in the photographs gives the
  scale in the plane of the board (WorkArea3: 959 px/m, WorkArea4: 909 px/m, WorkArea2: 514 px/m). Positions on the board are
  read in that plane from the board's left edge (x = −1.89, the left sheet's seam at −0.67) and from the bench line (y = 0.90).
  Cross-checks: a hanging bin is 0.104 m wide (4-1/8 in louvered bin), a battery charger 0.113 × 0.198 m, a letter sheet
  0.216 × 0.279 m — all within 1 cm. Objects on the bench and under it are placed from the same photographs with their
  perspective; they are approximate (± 5 cm). Nothing here is a measured engineering dimension.
"""
from __future__ import annotations

import math

TOP = 0.90            # bench top
BEAM_B = 2.22         # underside of the top beams: the backboard is visible up to the coiled hose at ≈ 2.17 m in WorkArea2, 3 and 4
DECK = 2.37           # top-shelf deck (top face 2.38)
BACK = -0.39          # backboard face
FRONT = 0.40          # bench front edge (beam centre line)
BX0, SEAM = -1.89, -0.67   # backboard left edge, seam between the two sheets
UPR = 1.93            # rack uprights (v3.0 frame; the overview camera was recovered against them)

NAVY = "#1b2740"; STEEL = "#b9bec4"; CHROME = "#d3d7dc"; BLACK = "#17191c"; CHAR = "#33373b"
LIME = "#c4d42a"; YEL = "#f2c21b"; RED = "#d42a22"; ORANGE = "#ec4b26"; BLUE_BIN = "#1f45c2"; YEL_BIN = "#f0c419"
PLY = dict(k="plywood", tile=[1.2, 0.6])


def r4(v): return [round(float(x), 4) for x in v]


def box(size, pos, color, rot=(0, 0, 0), rough=0.8, metal=0.0, **k):
    return dict(shape="box", size=r4(size), pos=r4(pos), rot=list(rot), color=color, rough=rough, metal=metal, **k)


def cyl(r, h, pos, color, rot=(0, 0, 0), rough=0.6, metal=0.0, r2=None, seg=20, **k):
    return dict(shape="cyl", r=r, r2=r if r2 is None else r2, h=h, pos=r4(pos), rot=list(rot), color=color, rough=rough, metal=metal, seg=seg, **k)


def plane(size, pos, color="#ffffff", rot=(0, 0, 0), **k):
    return dict(shape="plane", size=r4(size), pos=r4(pos), rot=list(rot), color=color, **k)


def art(size, pos, a, rot=(0, 0, 0)):
    """Printed or painted artwork (Shapes.js drawArt): a dict with k = text | aeroex | a-logo | flags | stencil | sheet | …"""
    return dict(shape="plane", size=r4(size), pos=r4(pos), rot=list(rot), color="#ffffff", art=a)


def prism(profile, depth, pos, color, rot=(0, 0, 0), rough=0.6, metal=0.0, **k):
    return dict(shape="prism", profile=[r4(p) for p in profile], depth=depth, pos=r4(pos), rot=list(rot), color=color, rough=rough, metal=metal, **k)


def lathe(profile, pos, color, rot=(0, 0, 0), rough=0.5, metal=0.0, seg=20, **k):
    return dict(shape="lathe", profile=[r4(p) for p in profile], pos=r4(pos), rot=list(rot), color=color, rough=rough, metal=metal, seg=seg, **k)


def tube(path, r, color, rough=0.6, metal=0.0, **k):
    return dict(shape="tube", path=[r4(p) for p in path], r=r, color=color, rough=rough, metal=metal, **k)


def coil(path, radius, pitch, t, color, **k):
    return dict(shape="coil", path=[r4(p) for p in path], radius=radius, pitch=pitch, tube=t, color=color, rough=0.45, **k)


def torus(R, r, pos, color, rot=(0, 0, 0), rough=0.4, metal=0.0, arc=360, **k):
    return dict(shape="torus", R=R, r=r, pos=r4(pos), rot=list(rot), color=color, rough=rough, metal=metal, arc=arc, **k)


def sphere(r, pos, color, sc=None, rough=0.5, **k):
    return dict(shape="sphere", r=r, pos=r4(pos), color=color, rough=rough, **({"sc": sc} if sc else {}), **k)


def tool(tid, pos, rot=(0, 0, 0), scale=1.0, **k):
    return dict(shape="tool", tool=tid, pos=r4(pos), rot=list(rot), scale=scale, **k)


def binp(size, pos, color, fill=None):
    """Louvered stacking bin (hollow, sloped side walls, low front lip) and its contents."""
    out = [dict(shape="bin", size=r4(size), pos=r4(pos), color=color, rough=0.55)]
    if fill:
        w, h, d = size
        col, rough, metal = FILL[fill]
        out.append(box((w * 0.86, h * 0.34, d * 0.72), (pos[0], pos[1] - h * 0.26, pos[2] - d * 0.08), col, rough=rough, metal=metal))
    return out


FILL = {"steel": ("#9aa1a8", 0.45, 0.7), "zinc": ("#c3c8cc", 0.4, 0.75), "brass": ("#c9a443", 0.4, 0.75), "black": ("#24272b", 0.6, 0.3),
        "white": ("#eeeeea", 0.6, 0.0), "orange": ("#f07c2a", 0.6, 0.0), "yellow": ("#f3c623", 0.6, 0.0), "red": ("#cf2f2a", 0.6, 0.0),
        "mixed": ("#b04a3c", 0.55, 0.3)}


# board-plane readings of the photographs (see the module docstring)
def p3(px, py):   # WorkArea3 (left half)
    return BX0 + (px - 290) / 959, TOP + (1465 - py) / 959


def p4(px, py):   # WorkArea4 (centre)
    return SEAM + (px - 640) / 909, TOP + (1445 - py) / 909


def p5(px, py):   # WorkArea5 (right half, seen at an angle: x interpolated between the motor list and the board's right end)
    return 0.925 + (px - 1115) * (1.89 - 0.925) / (1790 - 1115), TOP + (1355 - py) / 805


def on_board(x, y, dz=0.0):
    return (x, y, BACK + dz)


# ---------------------------------------------------------------------------------------------------------------- tools
def wrench_comb(x, ytop, L, w):
    """Ratcheting combination wrench hanging ring-end up: shank, box ring, open jaw, red tape band (WorkArea4)."""
    t = 0.004; z = BACK + 0.012
    return [box((w * 0.55, L - w * 1.8, t), (x, ytop - L / 2, z), CHROME, rough=0.22, metal=0.9),
            torus(w * 0.5, w * 0.16, (x, ytop - w * 0.5, z), CHROME, rough=0.22, metal=0.9),
            prism([(-w * 0.55, 0), (w * 0.55, 0), (w * 0.55, -w * 0.9), (w * 0.18, -w * 0.9), (w * 0.18, -w * 0.45), (-w * 0.18, -w * 0.45), (-w * 0.18, -w * 0.9), (-w * 0.55, -w * 0.9)],
                  t, (x, ytop - L + w * 0.9, z), CHROME, rough=0.22, metal=0.9),
            box((w * 0.62, 0.012, t + 0.002), (x, ytop - L * 0.28, z), RED, rough=0.6)]


def screwdriver(x, ytop, L, handle, accent=None, angle=0.0, tip="#9aa1a8", hl=None):
    """Screwdriver hanging handle up: two-colour handle (lathe), round shaft; `angle` = tilt from vertical (deg)."""
    hl = hl or L * 0.45
    a = math.radians(angle); dx, dy = math.sin(a), -math.cos(a)
    z = BACK + 0.016
    hx, hy = x + dx * hl / 2, ytop + dy * hl / 2
    out = [lathe([(0.0, -hl / 2), (0.011, -hl / 2), (0.014, -hl * 0.3), (0.0145, hl * 0.25), (0.012, hl / 2), (0.0, hl / 2)], (hx, hy, z), handle, rot=(0, 0, angle), rough=0.5)]
    if accent:
        out.append(cyl(0.0148, hl * 0.22, (x + dx * hl * 0.35, ytop + dy * hl * 0.35, z), accent, rot=(0, 0, angle), rough=0.5))
    sl = L - hl
    out.append(cyl(0.0032, sl, (x + dx * (hl + sl / 2), ytop + dy * (hl + sl / 2), z), tip, rot=(0, 0, angle), rough=0.3, metal=0.85))
    return out


def pliers(x, ytop, L, grip, grip2=None, kind="lineman", spread=7):
    """Pliers / cutters hanging head up: steel jaws (prism), two splayed handles with coloured grips."""
    z = BACK + 0.014; jaw = L * 0.32; out = []
    jw = 0.022 if kind == "lineman" else 0.018
    tipw = 0.006 if kind == "needle" else jw * 0.7
    out.append(prism([(-jw / 2, 0), (jw / 2, 0), (tipw / 2, jaw), (-tipw / 2, jaw)], 0.01, (x, ytop - jaw, z), "#8f969c", rough=0.3, metal=0.85))
    out.append(cyl(0.006, 0.012, (x, ytop - jaw, z), "#6d7378", rot=(90, 0, 0), metal=0.8))
    hl = L - jaw
    for s, col in ((-1, grip), (1, grip2 or grip)):
        a = s * spread
        cx, cy = x + math.sin(math.radians(a)) * hl / 2, ytop - jaw - math.cos(math.radians(a)) * hl / 2
        out.append(dict(cyl(0.0075, hl, (cx, cy, z), col, rot=(0, 0, -a), r2=0.0062, rough=0.55)))
    return out


def hex_key_t(x, ytop, L, col):
    z = BACK + 0.016
    return [cyl(0.011, 0.09, (x, ytop, z), col, rot=(0, 0, 90), rough=0.5), cyl(0.003, L, (x, ytop - L / 2, z), "#6d7378", metal=0.8, rough=0.35)]


# ---------------------------------------------------------------------------------------------------------------- the bench
def bench_objects(obj, items, prep, step_of, label_steps):
    """All work-area objects. `obj(id, name, kind, station, prims, **info)`; `prep` = hardware.json prep record; `step_of(title)` →
    step number; `label_steps` = the steps that apply MF-550 labels (from hardware.json)."""
    # ------------------------------------------------------------ rack, boards, shelf (fixtures)
    up = dict(k="teardrop", tile=[0.076, 0.0508])
    rack = [box((0.076, 3.45, 0.076), (x, 1.725, z), "#26508f", rough=0.5, metal=0.25, tex=up) for x in (-UPR, UPR) for z in (-0.40, FRONT)]   # uprights rise above the stacks (WorkArea1)
    rack += [box((0.14, 0.008, 0.12), (x, 0.004, z), "#26508f", rough=0.5, metal=0.25) for x in (-UPR, UPR) for z in (-0.40, FRONT)]   # base plates
    for x in (-UPR, UPR):                                        # end-frame bracing (visible below the bench and above the shelf)
        rack += [box((0.03, 0.03, 0.72), (x, y, 0.0), "#26508f", rough=0.5, metal=0.25) for y in (0.14, 3.30)]
        for (y0, y1) in ((0.14, 0.80), (2.45, 3.30)):
            L = math.hypot(0.72, y1 - y0); ang = math.degrees(math.atan2(y1 - y0, 0.72))
            rack.append(box((0.026, 0.026, L), (x, (y0 + y1) / 2, 0.0), "#26508f", rot=(ang, 0, 0), rough=0.5, metal=0.25))
    W = 2 * UPR - 0.076
    beams = [box((W, 0.127, 0.05), (0, 0.8175, FRONT + 0.005), NAVY, rough=0.45, metal=0.25),          # bench beam (front): top under the plywood
             box((W, 0.127, 0.05), (0, 0.8175, -0.42), NAVY, rough=0.45, metal=0.25),
             box((W, 0.14, 0.05), (0, BEAM_B + 0.07, FRONT + 0.005), NAVY, rough=0.45, metal=0.25),   # top beam (front)
             box((W, 0.14, 0.05), (0, BEAM_B + 0.07, -0.42), NAVY, rough=0.45, metal=0.25)]
    top = [box((SEAM - BX0, 0.019, 0.80), ((BX0 + SEAM) / 2, TOP - 0.0095, 0.0), "#d8b582", rough=0.85, tex=dict(PLY, seed=11)),   # bench top: two sheets
           box((1.89 - SEAM, 0.019, 0.80), ((SEAM + 1.89) / 2, TOP - 0.0095, 0.0), "#d8b582", rough=0.85, tex=dict(PLY, seed=12)),
           box((0.004, 0.0195, 0.80), (SEAM, TOP - 0.0095, 0.0), "#6b4f32", rough=0.9),
           # hardboard sheet laid on the right part of the bench, left edge cut on the slant (WorkArea2 / WorkArea4)
           dict(prism([(0.27, 0.39), (1.87, 0.39), (1.87, -0.40), (0.52, -0.40)], 0.004, (0, TOP + 0.002, 0), "#b58b5c", rot=(-90, 0, 0), rough=0.9),
                tex=dict(k="hardboard", tile=[0.6, 0.6]))]
    BH = DECK - TOP                                        # backboard: bench top to the shelf deck
    board = [box((SEAM - BX0, BH, 0.012), ((BX0 + SEAM) / 2, TOP + BH / 2, BACK - 0.006), "#d8b582", rough=0.85, tex=dict(PLY, seed=3)),
             box((1.89 - SEAM, BH, 0.012), ((SEAM + 1.89) / 2, TOP + BH / 2, BACK - 0.006), "#d8b582", rough=0.85, tex=dict(PLY, seed=4)),
             box((0.003, BH, 0.004), (SEAM, TOP + BH / 2, BACK + 0.001), "#7a5a38", rough=0.9),
             box((0.012, BEAM_B - TOP, 0.64), (-1.884, (TOP + BEAM_B) / 2, -0.07), "#d2ad78", rough=0.85, tex=dict(PLY, seed=5)),     # end boards
             box((0.012, BEAM_B - TOP, 0.64), (1.884, (TOP + BEAM_B) / 2, -0.07), "#c89a6a", rough=0.85, tex=dict(PLY, seed=6))]
    shelf = [box((W, 0.019, 0.86), (0, DECK, 0.0), "#caa676", rough=0.85, tex=dict(PLY, seed=7)),
             box((W - 0.02, 0.006, 0.012), (0, BEAM_B - 0.008, FRONT - 0.04), "#fff2c8", emissive="#ffc670", glow=1.6, rough=0.5)]   # LED strip
    mat = [box((0.95, 0.012, 0.62), (1.15, 0.006, 0.88), "#2b2e31", rough=0.95)]                     # anti-fatigue mat (WorkArea6)
    # artwork on the beams (WorkArea2 / WorkArea6: front-plane readings) and the shelf tags
    bz = FRONT + 0.0305
    deco = [art((0.13, 0.05), (-1.44, 0.8175, bz), dict(k="text", lines=["MAV"], color="#2f5fae", font="wide", weight=900)),
            art((0.09, 0.07), (-1.215, 0.8175, bz), dict(k="text", lines=["ARO"], color="#3b8ed8", font="wide", weight=900, italic=True, stroke="#0d1a33")),
            art((0.34, 0.09), (-0.965, 0.8175, bz), dict(k="text", lines=["MIST-FIT", "MF-550"], color="#2a3550", font="wide", weight=900)),
            art((0.10, 0.06), (-0.515, 0.8175, bz), dict(k="text", lines=["100"], color="none", stroke="#30589a", strokeW=0.07, font="wide")),
            art((0.50, 0.07), (-0.015, 0.8175, bz), dict(k="text", lines=["MAVERICK"], color="#2c5596", font="wide", weight=900, spacing=0.04)),
            art((0.50, 0.07), (0.575, 0.8175, bz), dict(k="text", lines=["MAVERICK"], color="#2c5596", font="wide", weight=900, spacing=0.04)),
            art((0.30, 0.07), (1.62, 0.8175, bz), dict(k="aeroex-c")),
            art((0.07, 0.03), (1.82, 0.8175, bz), dict(k="flags"))]
    for x in (-0.66, 0.92, 1.05, 1.30):                                                              # barcode stickers on the bench beam
        deco.append(art((0.075, 0.038), (x, 0.83, bz + 0.001), dict(k="barcode-label")))
    for x, y in ((-1.05, BEAM_B + 0.09), (0.62, BEAM_B + 0.08), (0.80, BEAM_B + 0.06)):                                         # remnants of old labels, top beam
        deco.append(box((0.07, 0.05, 0.002), (x, y, bz), "#8d9096", rough=0.9))
    for x, lbl in ((-0.60, "Rear Pads"), (0.38, "Side Pads"), (1.55, "Front Pads")):
        deco.append(art((0.07, 0.065), (x, BEAM_B + 0.075, bz + 0.001), dict(k="handnote", lines=lbl.split())))
    obj("bench", "Assembly bench (pallet-rack bay, plywood top and backboard)", "fixture", None, rack + beams + top + board + shelf + mat + deco,
        note="A 12 ft pallet-rack bay: blue teardrop uprights, navy box beams, plywood bench top and backboard (two sheets), plywood end "
             "boards, LED strip under the top shelf. Dimensions read on the photographs with the 4 ft plywood sheet as the scale "
             "(not measured).")

    # ------------------------------------------------------------ backboard paintwork (fixture)
    paint = [art((0.30, 0.085), on_board(*p3(707, 877), 0.002), dict(k="aeroex")),                    # AEROEX USA (WorkArea3)
             art((0.07, 0.026), on_board(*p3(957, 872), 0.002), dict(k="flags")),
             art((0.29, 0.07), on_board(*p3(1310, 847), 0.002), dict(k="aeroex-c")),
             art((0.36, 0.06), on_board(*p3(1300, 905), 0.0015), dict(k="stencil", lines=["CSP  22  3"], mirror=True, color="rgba(60,58,56,.33)")),
             art((0.03, 0.05), on_board(*p3(1125, 885), 0.002), dict(k="text", lines=["2"], color="#2f6fd0", font="wide")),
             art((0.03, 0.05), on_board(*p3(1487, 885), 0.002), dict(k="text", lines=["2"], color="#2f6fd0", font="wide")),
             art((0.07, 0.026), on_board(*p4(505, 818), 0.002), dict(k="flags")),
             art((0.32, 0.25), on_board(*p4(1335, 567), 0.002), dict(k="a-logo")),                     # the big A and MAVERICK (WorkArea4)
             art((0.46, 0.055), on_board(*p4(1322, 725), 0.002), dict(k="text", lines=["MAVERICK"], color="#2f62b8", font="wide", weight=900, spacing=0.05)),
             art((0.07, 0.025), on_board(*p4(1302, 947), 0.002), dict(k="text", lines=["555"], color="#2a3550", font="wide")),
             art((0.10, 0.042), on_board(*p4(1822, 840), 0.002), dict(k="text", lines=["225"], color="#2f62b8", font="wide", italic=True)),
             art((0.15, 0.07), on_board(*p4(1900, 905), 0.0015), dict(k="stencil", lines=["CSP", "EXTR  USA"], mirror=True, color="rgba(60,58,56,.42)")),
             art((0.17, 0.07), on_board(*p4(2080, 905), 0.0015), dict(k="stencil", lines=["MILL 480", "CSP"], mirror=True, color="rgba(60,58,56,.42)")),
             art((0.28, 0.06), on_board(*p4(1670, 1036), 0.002), dict(k="aeroex-c")),
             art((0.07, 0.04), on_board(*p4(1560, 1090), 0.002), dict(k="text", lines=["227"], color="#2f62b8", font="wide", italic=True)),
             art((0.07, 0.026), on_board(*p4(1738, 1083), 0.002), dict(k="flags")),
             art((0.03, 0.045), on_board(*p4(1810, 1083), 0.002), dict(k="text", lines=["2"], color="#2f62b8", font="wide")),
             art((0.32, 0.04), on_board(*p4(1528, 1378), 0.002), dict(k="text", lines=["MAVERICK"], color="#1f2228", font="wide", weight=900, spacing=0.05)),
             art((0.30, 0.05), on_board(*p4(1190, 1414), 0.002), dict(k="text", lines=["ARO-4000"], color="#2f62b8", font="wide", italic=True, weight=900)),
             # the black "A" on the right end board (WorkArea5), on its inner face
             art((0.28, 0.22), (1.877, 1.76, 0.06), dict(k="a-logo"), rot=(0, -90, 0))]
    obj("board-paint", "Backboard paintwork (AEROEX, MAVERICK, ARO-4000 marks)", "fixture", None, paint,
        note="Company marks painted on the plywood, and the crate stencils of the reused plywood.")

    # ------------------------------------------------------------ air hose and cords (fixtures)
    hose = [coil([(-1.84, 1.36, -0.02), (-1.86, 1.75, -0.18), (-1.80, 2.17, -0.33), (-1.30, 2.12, -0.33), (-0.95, 2.11, -0.33), (-0.70, 2.17, -0.33)], 0.042, 0.095, 0.006, YEL),
            coil([(-0.36, 2.17, -0.33), (0.20, 2.10, -0.33), (0.80, 2.12, -0.33), (1.40, 2.10, -0.33), (1.82, 2.17, -0.30), (1.86, 1.90, 0.02), (1.86, 1.45, 0.22), (1.84, 1.08, 0.24)],
                 0.045, 0.11, 0.006, YEL),
            tube([(1.84, 1.08, 0.24), (1.80, 0.95, 0.18), (1.70, 0.93, 0.05), (1.62, 0.935, -0.01)], 0.005, YEL),
            cyl(0.008, 0.04, (1.60, 0.935, -0.015), "#c9a443", rot=(0, 0, 90), metal=0.8, rough=0.35),       # brass coupler
            tube([(-1.84, 1.36, -0.02), (-1.84, 1.32, 0.0)], 0.005, YEL)]
    cords = [tube([(-0.62, BEAM_B, -0.34), (-0.60, 2.03, -0.33), (-0.57, 1.97, -0.32), (-0.53, 2.03, -0.32), (-0.55, BEAM_B, -0.34)], 0.0045, BLACK, rough=0.7),
             tube([(1.00, BEAM_B, -0.30), (0.99, 2.0, -0.28), (1.05, 1.92, -0.27), (1.11, 1.99, -0.28), (1.08, BEAM_B, -0.30)], 0.0045, BLACK, rough=0.7),
             tube([(-1.82, BEAM_B, -0.36), (-1.81, 1.75, -0.34), (-1.79, 1.30, -0.33), (-1.78, 1.00, -0.31)], 0.006, "#2f5fbf", rough=0.5)]   # blue line on the left board
    obj("air-hose", "Coiled air hose (yellow) along the top of the board and down the right end", "fixture", "power", hose + cords,
        note="Recoil air hose: along the top of the backboard in two runs, down the left board and down the right end to the air "
             "tool on the bench (brass coupler). Black power cords hang from the shelf.")

    # ------------------------------------------------------------ station 1: power tools and charging
    drills = []
    rows = [(-0.17, (-1.80, -1.68, -1.56, -1.44)), (-0.02, (-1.76, -1.64, -1.52, -1.40)), (0.13, (-1.72, -1.60, -1.48)), (0.24, (-1.22, -1.10))]
    k = 0
    for z, xs in rows:                                   # 13 drill / drivers standing on their batteries, chucks to the right (WorkArea3)
        for x in xs:
            # the supplied drill's frame: chuck axis = −y (it drives downwards in the tutorial), handle along −z → stood on its
            # battery: Rx −90° then Ry ≈ 80° (chuck to the right, a little towards the operator); tip at x, body to its left
            drills.append(tool("drill", (x + 0.11, TOP + 0.16, z), rot=(-90, 74 + 6 * ((k * 5) % 4), 0), order="YXZ")); k += 1
    obj("drills", "Cordless drill / drivers (13, standing on the bench)", "tool", "power", drills, tool="drill",
        note="Thirteen yellow-green 18 V drill / drivers stand on their batteries at the left of the bench (WorkArea2 / WorkArea3). "
             "Shown with the supplied drill model of the tutorial, simplified, without its socket, in the photographed colours.")
    obj("tapdrill", "Tapping: drill with tap (location not visible in the photographs)", "tool", "power",
        [tool("tapdrill", (-1.36 + 0.11, TOP + 0.16, 0.13), rot=(-90, 80, 0), order="YXZ")], tool="tapdrill", identify=False,
        note="The tap itself is not visible in the photographs — shown with the drills; confirm where the taps are kept.")
    xs1, y1 = p3(654, 735); xs2, _ = p3(845, 737)
    ch = []
    for x in (xs1, xs2):                                  # two battery chargers mounted on the board, cords to the outlet
        ch += [box((0.113, 0.198, 0.07), (x, y1, BACK + 0.035), "#1f2224", rough=0.55), art((0.105, 0.19), (x, y1, BACK + 0.0705), dict(k="charger")),
               box((0.08, 0.05, 0.02), (x, y1 - 0.07, BACK + 0.08), "#2a2d30", rough=0.5)]
    ox, oy = p3(492, 760)
    ch += [box((0.07, 0.115, 0.012), (ox, oy, BACK + 0.006), "#efefe9", rough=0.6), art((0.068, 0.112), (ox, oy, BACK + 0.0125), dict(k="outlet")),
           tube([(xs1, y1 + 0.10, BACK + 0.03), (xs1 - 0.03, y1 + 0.14, BACK + 0.02), (ox + 0.02, oy + 0.03, BACK + 0.02), (ox + 0.005, oy + 0.02, BACK + 0.02)], 0.0035, BLACK),
           tube([(xs2, y1 + 0.10, BACK + 0.03), (xs2 - 0.05, y1 + 0.15, BACK + 0.02), (xs1 + 0.04, y1 + 0.16, BACK + 0.02), (ox + 0.01, oy + 0.06, BACK + 0.02), (ox, oy - 0.03, BACK + 0.02)], 0.0035, BLACK)]
    px_, py_ = p3(329, 728)                               # aluminium power bar, vertical at the left edge of the board
    ch += [box((0.05, 0.72, 0.035), (px_ + 0.02, py_, BACK + 0.0175), "#c9ccd1", rough=0.35, metal=0.6),
           art((0.048, 0.71), (px_ + 0.02, py_, BACK + 0.0355), dict(k="outlet-strip", n=12))]
    ch += [tube([(px_ + 0.02, py_ - 0.25, BACK + 0.04), (px_ + 0.06, py_ - 0.32, BACK + 0.06), (-1.80, TOP + 0.10, -0.25), (-1.74, TOP + 0.02, -0.20)], 0.003, "#f4f4f4")]   # white USB cable
    obj("chargers", "Battery chargers (2), outlet and power bar", "fixture", "power", ch,
        note="Two 18 V battery chargers on the board beside a duplex outlet, and a 12-outlet aluminium power bar at the left edge.")
    gun = [cyl(0.028, 0.17, (-1.93 + 0.04, 0.46, 0.48), "#2457c5", rot=(0, 0, 90), rough=0.45),       # heat gun hanging on the left upright
           cyl(0.02, 0.05, (-1.93 - 0.08, 0.46, 0.48), "#9aa1a8", rot=(0, 0, 90), metal=0.8, rough=0.35),
           prism([(-0.02, 0), (0.025, 0), (0.035, -0.12), (0.0, -0.12)], 0.04, (-1.93 + 0.07, 0.44, 0.48), "#2457c5"),
           box((0.012, 0.03, 0.02), (-1.93 + 0.04, 0.42, 0.48), RED)]
    obj("heat-gun", "Heat gun (blue), hanging on the left upright", "tool", "power", gun, note="Not used in the unit-installation steps.")
    vac = [box((0.085, 0.06, 0.12), (-1.83, TOP + 0.03, -0.17), LIME, rough=0.5),
           lathe([(0.0, 0.0), (0.06, 0.0), (0.058, 0.08), (0.045, 0.24), (0.03, 0.30), (0.0, 0.30)], (-1.83, TOP + 0.06, -0.17), "#4d535a", rough=0.25, opacity=0.85),
           cyl(0.016, 0.10, (-1.83, TOP + 0.41, -0.17), BLACK, r2=0.01)]
    obj("shop-vac", "Hand vacuum (left end of the bench)", "fixture", "power", vac)
    cord = []
    for i in range(6):                                     # yellow extension cord, coiled and hung on the left front upright (WorkArea1 / 2)
        cord.append(torus(0.085, 0.006, (-UPR + 0.005 + 0.012 * i, 1.30 - i * 0.012, FRONT + 0.07), "#e8c21a", rot=(0, 90, -14 + i * 6), rough=0.5))
    cord += [tube([(-UPR, 1.38, FRONT + 0.07), (-UPR + 0.02, 1.0, FRONT + 0.08), (-UPR + 0.04, 0.5, FRONT + 0.1), (-UPR + 0.05, 0.02, FRONT + 0.15)], 0.006, "#e8c21a"),
             box((0.02, 0.06, 0.04), (-UPR, 1.40, FRONT + 0.05), "#202326")]
    obj("ext-cord", "Extension cord (yellow), coiled on the left upright", "fixture", "power", cord)
    tub = [cyl(0.085, 0.15, (-1.72, TOP + 0.075, -0.30), "#f1f0ea", open=True, rough=0.6), cyl(0.0855, 0.05, (-1.72, TOP + 0.09, -0.30), "#c8302c", open=True, rough=0.6),
           cyl(0.014, 0.16, (-1.70, TOP + 0.18, -0.30), "#2f5fbf", rot=(10, 0, 8)), cyl(0.012, 0.15, (-1.75, TOP + 0.17, -0.31), BLACK, rot=(-8, 0, -12))]
    obj("tub", "Tub with tools (left end, behind the drills)", "fixture", "power", tub)

    # ------------------------------------------------------------ station 2: hardware bins (WorkArea3, transcribed bin by bin)
    bins = []
    pz = BACK + 0.006
    for (x0, x1) in ((p3(420, 0)[0], p3(1020, 0)[0]), (p3(1020, 0)[0], p3(1670, 0)[0])):            # two louvered panels
        bins.append(box((x1 - x0 - 0.004, 0.50, 0.012), ((x0 + x1) / 2, 1.215, pz), "#141618", rough=0.6))
        bins += [box((x1 - x0 - 0.004, 0.006, 0.016), ((x0 + x1) / 2, y, pz + 0.006), "#202326", rough=0.6) for y in (1.455, 1.38, 1.305, 1.23, 1.155, 1.08)]
    S = (0.104, 0.074, 0.135)
    right_cols = [-1.075, -0.962, -0.849, -0.736, -0.623, -0.510]
    right = [("R R R O R O", "- steel - orange white black"), ("R R R B R R", "steel steel steel steel - -"),
             ("B B B B B B", "- - steel steel steel black"), ("B B B B B B", "steel steel steel zinc steel steel"),
             ("B Y B Y B B", "steel black steel black steel steel")]
    left_cols = [-1.709, -1.606, -1.503, -1.393, -1.285, -1.175]
    left = [("R R R R R R", "steel yellow red white - -"), ("R B R R R R", "- white steel - - steel"), ("B R B B B B", "steel white steel brass brass brass")]
    C = {"R": RED, "O": ORANGE, "B": BLUE_BIN, "Y": YEL_BIN}
    ys = [1.405, 1.330, 1.255, 1.180, 1.105]
    for cols, layout in ((right_cols, right), (left_cols, left)):
        for r, (cs, fs) in enumerate(layout):
            for x, c, f in zip(cols, cs.split(), fs.split()):
                bins += binp(S, (x, ys[r], pz + 0.008 + S[2] / 2), C[c], None if f == "-" else f)
    SY = (0.104, 0.092, 0.19)                             # larger yellow bins, lower left (two rows, the lower one on the bench)
    for x, f in zip(left_cols, ("steel", "steel", "black", "steel", "steel", "zinc")):
        bins += binp(SY, (x, 1.118, pz + 0.008 + SY[2] / 2), YEL_BIN, f)
    for x, f in zip(left_cols[1:], ("black", "steel", "steel", "steel", "steel")):
        bins += binp(SY, (x, TOP + SY[1] / 2, pz + 0.03 + SY[2] / 2), YEL_BIN, f)
    SB = (0.155, 0.13, 0.27)                              # four big blue bins on the bench, labelled
    for x, f, lbl in ((-0.983, "black", ["REV D", "T-Bolts"]), (-0.830, "black", None), (-0.663, "black", None), (-0.494, "mixed", ["Door Handles"])):
        bins += binp(SB, (x, TOP + SB[1] / 2, pz + 0.01 + SB[2] / 2), BLUE_BIN, f)
        if lbl: bins.append(art((0.11, 0.032), (x, TOP + 0.03, pz + 0.01 + SB[2] + 0.0025), dict(k="text", lines=lbl, bg="#f4f3ee", color="#22272e", weight=600, font="sans")))
    bins += [cyl(0.009, 0.10, (-1.19, 1.468, pz + 0.02), RED, rot=(0, 0, 90)), cyl(0.009, 0.13, (-0.62, 1.468, pz + 0.02), RED, rot=(0, 0, 90)),   # red tools lying on the panels
             cyl(0.0025, 0.07, (-1.105, 1.468, pz + 0.02), STEEL, rot=(0, 0, 90), metal=0.8), cyl(0.0025, 0.08, (-0.52, 1.468, pz + 0.02), STEEL, rot=(0, 0, 90), metal=0.8)]
    obj("bins", "Hardware bins (red / blue / yellow, on two louvered panels)", "hardware", "hardware", bins, identify=False,
        note="Two louvered panels with 54 hanging bins (red, blue, yellow), five larger yellow bins and four large blue bins on the bench (REV D T-Bolts, Door "
             "Handles) — transcribed bin by bin from WorkArea3. The contents of each bin cannot be identified from the photographs, "
             "so no MF-550 item is assigned to a particular bin.")
    obj("cable-ties", "Cable ties and small parts (bench)", "consumable", "hardware",
        [box((0.10, 0.03, 0.07), (-0.30, TOP + 0.015, 0.02), "#e9e6dc", rough=0.8)], hardware=["cable-tie"], identify=False,
        note="Representative: the photographs do not show where the cable ties are kept.")

    # clip-nut preparation layout (proposed, not in the photographs). v4.0: the clip nuts of the unit lie together in ONE position
    # (one compartment, the total) — they are one hardware item, installed together in step 2
    groups = prep["groups"]
    tray_x0, tray_z = -0.95, 0.20
    clip_nodes = items["clip-nut"]["render"]["nodes"]
    slots = []
    per_row = 5 if len(groups) == 1 else 4
    comp_w = 0.04 * per_row + 0.06
    prims = [box((comp_w * len(groups) + 0.03 * len(groups), 0.012, 0.20), (tray_x0 + (comp_w + 0.03) * len(groups) / 2, TOP + 0.006, tray_z), "#e7e9ec", rough=0.7)]
    for gi, g in enumerate(groups):
        cx = tray_x0 + (comp_w + 0.03) * (gi + 0.5)
        label = [f"{g['qty']} clip nuts", "Step " + str(g["step"])] if len(groups) == 1 else [g.get("location") or f"Step {g['step']}", f"{g['qty']} clip nuts"]
        prims += [box((comp_w, 0.03, 0.18), (cx, TOP + 0.021, tray_z), "#f6f7f8", rough=0.65),
                  plane((comp_w - 0.02, 0.035), (cx, TOP + 0.0375, tray_z + 0.07), "#1b242e", rot=(-90, 0, 0), text=label, ink="#ffffff")]
        rows = (g["qty"] + per_row - 1) // per_row
        for k in range(g["qty"]):
            r, c = divmod(k, per_row)
            p = (cx - 0.02 * (per_row - 1) + c * 0.04, TOP + 0.045, tray_z - 0.035 + (r - (rows - 1) / 2) * 0.04 + 0.01)
            prims.append(dict(shape="part", nodes=clip_nodes, pos=r4(p), rot=[0, 20 * (k % 3), 0], scale=1.0))
            slots.append(dict(step=g["step"], location=g.get("location"), pos=r4(p)))
    obj("clip-nut-prep", f"Clip-nut preparation tray — the {prep['total']} clip nuts of one unit together", "prep", "hardware", prims,
        hardware=["clip-nut"], prep=True,
        note="Preparation layout proposed for this bench (not in the photographs): the " + str(prep["total"]) + " clip nuts of the unit counted out "
             "together in one place before the assembly — all are installed in step " + ", ".join(sorted({str(g["step"]) for g in groups})) + ".")

    # ------------------------------------------------------------ station 3: hand tools on the backboard (WorkArea4)
    hx, hy = p4(455, 665); ex, ey = p4(840, 870)
    tw = [dict(tool("torquewrench", ((hx + ex) / 2, (hy + ey) / 2, BACK + 0.022), scale=1.25), fit="board", angle=118)]
    x2, y2 = p4(325, 900)
    L = math.hypot(x2 - hx, y2 - hy); a = math.degrees(math.atan2(y2 - hy, x2 - hx))
    tw += [cyl(0.0065, L, ((hx + x2) / 2, (hy + y2) / 2, BACK + 0.02), CHROME, rot=(0, 0, a - 90), metal=0.9, rough=0.25),
           cyl(0.011, 0.035, (x2, y2, BACK + 0.02), CHROME, rot=(0, 0, a - 90), metal=0.9, rough=0.25)]
    # second, smaller torque wrench (black handle, yellow band) with its extension
    h2x, h2y = p4(565, 770); e2x, e2y = p4(770, 935); x3, y3 = p4(465, 920)
    L2 = math.hypot(e2x - h2x, e2y - h2y); a2 = math.degrees(math.atan2(e2y - h2y, e2x - h2x))
    mx = lambda f: (h2x + (e2x - h2x) * f, h2y + (e2y - h2y) * f)
    tw += [cyl(0.008, L2 * 0.45, (*mx(0.22), BACK + 0.02), CHROME, rot=(0, 0, a2 - 90), metal=0.9, rough=0.25),
           cyl(0.014, L2 * 0.55, (*mx(0.70), BACK + 0.022), BLACK, rot=(0, 0, a2 - 90), rough=0.6),
           cyl(0.0145, 0.018, (*mx(0.48), BACK + 0.022), YEL, rot=(0, 0, a2 - 90), rough=0.5),
           box((0.03, 0.022, 0.02), (h2x, h2y, BACK + 0.02), CHROME, rot=(0, 0, a2), metal=0.9, rough=0.25)]
    L3 = math.hypot(x3 - h2x, y3 - h2y); a3 = math.degrees(math.atan2(y3 - h2y, x3 - h2x))
    tw += [cyl(0.005, L3, ((h2x + x3) / 2, (h2y + y3) / 2, BACK + 0.018), CHROME, rot=(0, 0, a3 - 90), metal=0.9, rough=0.25)]
    obj("torque-wrench", "Torque wrenches (2) with extensions (board, upper left)", "tool", "handtools", tw, tool="torquewrench",
        note="Two click-type torque wrenches hang on the left sheet, each with a long extension in its drive (WorkArea3 / WorkArea4). "
             "The larger one is shown with the tutorial's torque-wrench model.")
    rx, ry = p4(1429, 1250)
    obj("ratchet", "3/8 in ratchet (board, lower row)", "tool", "handtools",
        [dict(tool("ratchet", (rx, ry, BACK + 0.022)), fit="board", angle=180)], tool="ratchet",
        note="A small ratchet hangs in the lower row of the board (WorkArea4); shown with the tutorial's Husky ratchet model.")
    wr = [box((0.39, 0.012, 0.012), (p4(1180, 0)[0], p4(0, 775)[1] + 0.005, BACK + 0.012), STEEL, metal=0.8, rough=0.3)]
    for px, L in zip((1012, 1066, 1120, 1170, 1216, 1252, 1294, 1330, 1358), (0.205, 0.19, 0.18, 0.165, 0.15, 0.14, 0.13, 0.12, 0.105)):
        x, _ = p4(px, 0); wr += wrench_comb(x, p4(0, 778)[1], L, 0.016 + L * 0.06)
    obj("wrench-set", "Ratcheting combination wrench set (9, board)", "tool", "handtools", wr, note="Not named in the unit-installation steps.")
    ax1, ay1 = p4(1399, 898); ax2, ay2 = p4(1543, 1267)
    obj("adjustable-wrench", "Adjustable wrenches (board)", "tool", "handtools",
        [dict(tool("wrench", (ax1, ay1, BACK + 0.02), scale=1.12), fit="board", angle=180), dict(tool("wrench", (ax2, ay2, BACK + 0.02), scale=0.85), fit="board", angle=180)],
        tool="wrench")
    sd = []
    for px, py0, L, h, acc, ang in ((1060, 976, 0.26, "#e2672a", "#1b1d22", 0), (1250, 980, 0.26, "#e2672a", "#1b1d22", 4), (1275, 995, 0.19, "#c93a2f", "#1b1d22", 0),
                                    (1308, 1015, 0.22, "#1b1d22", None, 2), (1350, 1035, 0.17, "#c93a2f", "#1b1d22", -28), (1390, 976, 0.29, "#1b1d22", "#c93a2f", 0)):
        x, y = p4(px, py0); sd += screwdriver(x, y, L, h, acc, ang)
    gx, gy = p4(1352, 1000)
    sd.append(dict(tool("screwdriver", (gx, gy - 0.10, BACK + 0.02)), fit="board", angle=180))
    tx, ty = p4(1122, 995); sd += hex_key_t(tx, ty, 0.20, "#f28a1f")
    ax, ay = p4(1450, 780); sd += screwdriver(ax, ay, 0.13, "#2f5fbf", "#c93a2f", 0)                # blue / red awl
    sx, sy = p4(985, 1220); sd += screwdriver(sx, sy, 0.17, "#e2672a", "#1b1d22", -80)              # short one, lying sideways
    obj("screwdrivers", "Screwdrivers, T-handle hex key and awl (board)", "tool", "handtools", sd, tool="screwdriver")
    pl = []
    for px, py0, L, g1, g2, kind in ((1100, 1186, 0.17, "#2b5fc4", BLACK, "cutter"), (1230, 1205, 0.13, "#2b5fc4", RED, "cutter"),
                                    (1340, 1170, 0.21, "#2b5fc4", RED, "lineman"), (1672, 1105, 0.21, "#2b5fc4", RED, "needle")):
        x, y = p4(px, py0); pl += pliers(x, y, L, g1, g2, kind)
    obj("side-cutters", "Pliers and side cutters (board, lower row)", "tool", "handtools", pl, tool="cutter",
        note="Diagonal and side cutters, lineman's and long-nose pliers. The tutorial cuts the cable-tie tails with a generic cutter.")
    stx, sty = p4(1732, 1240)
    strip = [prism([(-0.022, 0), (0.022, 0), (0.016, 0.06), (-0.016, 0.06)], 0.02, (stx, sty + 0.02, BACK + 0.016), "#f28a1f", rough=0.5),
             dict(cyl(0.012, 0.11, (stx - 0.012, sty - 0.04, BACK + 0.016), "#2b5fc4", rot=(0, 0, 12), r2=0.009)),
             dict(cyl(0.012, 0.11, (stx + 0.014, sty - 0.04, BACK + 0.016), "#f28a1f", rot=(0, 0, -10), r2=0.009))]
    obj("stripper", "Automatic wire stripper (board)", "tool", "handtools", strip, tool="stripper",
        note="The photographs show an automatic wire stripper (blue / orange); the tutorial uses a GENERIC cutter / stripper model (not supplied).")
    cx_, cy_ = p4(2062, 943)
    obj("crimper", "Ratchet crimping pliers (board, upper right)", "tool", "handtools", [dict(tool("crimper", (cx_, cy_, BACK + 0.025)), fit="board", angle=0)], tool="crimper",
        note="Not used in the unit installation since v3.0 (no ferrules, no crimping in step 15).")
    hx_, hy_ = p4(1825, 1145)
    rg = [cyl(0.014, 0.07, (hx_, hy_, BACK + 0.025), BLACK, rot=(0, 0, 90), rough=0.45), cyl(0.006, 0.025, (hx_ - 0.045, hy_, BACK + 0.025), STEEL, rot=(0, 0, 90), metal=0.8),
          prism([(0, 0.012), (0.20, -0.07), (0.20, -0.09), (0, -0.01)], 0.016, (hx_ + 0.02, hy_, BACK + 0.025), BLACK, rough=0.5),
          prism([(0.13, -0.06), (0.22, -0.10), (0.215, -0.118), (0.125, -0.078)], 0.019, (hx_ + 0.02, hy_, BACK + 0.026), "#f2c21b", rough=0.5),
          prism([(0.01, -0.012), (0.035, -0.14), (0.018, -0.145), (-0.008, -0.015)], 0.016, (hx_ + 0.02, hy_, BACK + 0.025), BLACK, rough=0.5),
          prism([(0.028, -0.10), (0.036, -0.16), (0.020, -0.163), (0.012, -0.10)], 0.019, (hx_ + 0.02, hy_, BACK + 0.026), "#f2c21b", rough=0.5)]
    obj("rivet-gun", "Hand rivet gun (board, lower right)", "tool", "handtools", rg, tool="rivetgun", identify=False,
        note="The photographs show a manual hand riveter (black, yellow grips); the tutorial animates the supplied cordless blind-rivet "
             "gun model (step " + str(step_of("Rivet the data tag and apply the back-panel labels")) + ") — confirm which tool is used.")
    bx_, by_ = p3(1765, 1000)
    mk = [box((0.19, 0.12, 0.075), (bx_, by_, BACK + 0.0375), "#7a7f86", rough=0.7), art((0.06, 0.03), (bx_ - 0.05, by_ - 0.02, BACK + 0.0755), dict(k="flags")),
          dict(tool("marker", (bx_ - 0.04, by_ + 0.07, BACK + 0.04)), fit="board", angle=-8), dict(tool("marker", (bx_ + 0.0, by_ + 0.075, BACK + 0.045)), fit="board", angle=8)]
    for i, c in enumerate(("#6a3fb5", "#2b5fc4", "#1b1d22", "#d0302a", "#e6e6e6")):
        mk.append(cyl(0.005, 0.15, (bx_ + 0.03 + i * 0.012, by_ + 0.06, BACK + 0.04 + (i % 2) * 0.012), c, rot=(0, 0, -6 + i * 4)))
    mk += [box((0.08, 0.05, 0.02), (bx_ - 0.05, by_ + 0.12, BACK + 0.05), "#e2577a", rot=(0, 0, -15), rough=0.6),   # snack bag, sticky notes
           box((0.05, 0.05, 0.01), (bx_ + 0.06, by_ + 0.10, BACK + 0.06), "#f3ef7a", rot=(-10, 0, 8))]
    obj("marker-basket", "Markers and pens (basket)", "tool", "handtools", mk, tool="marker")
    sn = []
    for px, py0, col, L, ang in ((1795, 900, BLACK, 0.17, 6), (1810, 905, "#e2672a", 0.14, -8), (1895, 925, STEEL, 0.10, 20), (1985, 900, BLACK, 0.26, 18)):
        x, y = p4(px, py0)
        for s in (-1, 1):
            sn.append(cyl(0.007, L * 0.55, (x + s * 0.012, y - L * 0.55 / 2, BACK + 0.016), col, rot=(0, 0, ang + s * 8), rough=0.55))
        sn.append(prism([(-0.008, 0), (0.008, 0), (0.002, L * 0.45), (-0.002, L * 0.45)], 0.006, (x, y - L * 0.02, BACK + 0.016), "#9aa1a8", rot=(0, 0, 180 + ang), metal=0.85, rough=0.3))
    obj("snips", "Tin snips, offset shears and scissors (board)", "tool", "handtools", sn, note="Not named in the unit-installation steps.")
    misc = []
    bx2, by2 = p4(1465, 1000)                                  # blue bottle brush
    misc += [cyl(0.018, 0.17, (bx2, by2 - 0.08, BACK + 0.03), "#2a62c8", rough=0.95), cyl(0.0025, 0.08, (bx2, by2 + 0.04, BACK + 0.03), STEEL, metal=0.8)]
    pbx, pby = p4(1030, 1300)                                  # paint brush, green handle
    misc += [cyl(0.009, 0.13, (pbx, pby + 0.07, BACK + 0.02), "#7ccf2e"), box((0.05, 0.035, 0.012), (pbx, pby - 0.01, BACK + 0.02), STEEL, metal=0.8, rough=0.35),
             box((0.05, 0.06, 0.01), (pbx, pby - 0.055, BACK + 0.02), "#b9a58a", rough=0.95)]
    dx_, dy_ = p4(1610, 1205)                                  # cut-off wheel (abrasive disc)
    misc += [cyl(0.055, 0.003, (dx_, dy_, BACK + 0.01), "#5a2e28", rot=(90, 0, 0), rough=0.9, seg=32), cyl(0.012, 0.0035, (dx_, dy_, BACK + 0.012), "#c9a443", rot=(90, 0, 0), metal=0.7)]
    sqx, sqy = p4(1195, 1000)                                  # purple plastic squeegee
    misc += [prism([(-0.05, 0), (0.05, 0), (0.05, 0.045), (-0.05, 0.065)], 0.004, (sqx, sqy - 0.02, BACK + 0.024), "#7b3fc4", rough=0.4, rot=(0, 0, -12))]
    pkx, pky = p4(1180, 1110)                                  # putty knife
    misc += [cyl(0.012, 0.10, (pkx, pky + 0.03, BACK + 0.02), "#1b1d22"), box((0.04, 0.07, 0.0015), (pkx, pky - 0.06, BACK + 0.02), STEEL, metal=0.85, rough=0.35)]
    tmx, tmy = p4(1130, 1455)
    misc += [box((0.075, 0.075, 0.038), (tmx, TOP + 0.038, BACK + 0.10), "#f3c623", rot=(0, 15, 0), rough=0.5), box((0.03, 0.03, 0.04), (tmx + 0.03, TOP + 0.02, BACK + 0.11), BLACK)]
    obj("tape-measure", "Tape measure (bench)", "tool", "handtools", misc[-2:],
        note=f"Not named in the steps; the decal positions in step {step_of('Apply the front panel decals')} are given as dimensions.")
    obj("board-misc", "Brushes, cut-off wheel, squeegee and putty knife (board)", "fixture", "handtools", misc[:-2],
        note="Bottle brush, paint brush, abrasive cut-off wheel, a purple plastic squeegee and a putty knife; not named in the steps.")

    # ------------------------------------------------------------ station 4: labels, decals, documents
    rods = [box((0.38, 0.016, 0.016), (p4(1650, 0)[0], p4(0, 796)[1], BACK + 0.04), BLACK, rough=0.5),
            box((0.016, 0.03, 0.04), (p4(1480, 0)[0], p4(0, 796)[1], BACK + 0.02), BLACK), box((0.016, 0.03, 0.04), (p4(1822, 0)[0], p4(0, 796)[1], BACK + 0.02), BLACK)]
    ry_ = p4(0, 796)[1]
    for px, w, r, st, py_end, paper in ((1555, 0.055, 0.046, "orange", 1120, "#f7f5ee"), (1627, 0.045, 0.040, "yellow", 1235, "#f6f4ea"), (1700, 0.04, 0.034, "red", 1245, "#f4efe8")):
        x = p4(px, 0)[0]; yend = p4(0, py_end)[1]
        rods += [cyl(r, w, (x, ry_, BACK + 0.04), paper, rot=(0, 0, 90), rough=0.7), cyl(0.012, w + 0.002, (x, ry_, BACK + 0.04), "#c8b48a", rot=(0, 0, 90))]
        rods.append(art((w * 0.9, ry_ - yend), (x, (ry_ + yend) / 2 - 0.02, BACK + 0.04 + r + 0.002), dict(k="label-strip", style=st, n=max(3, int((ry_ - yend) / 0.06)))))
    obj("label-rolls", "Label rolls on a rod (warning / caution labels)", "label", "labels", rods, identify=False,
        note="Three rolls of printed warning and caution labels on a black rod, strips hanging down; their exact artwork cannot be read "
             "in the photographs — the MF-550 labels (steps " + " and ".join(str(k) for k in label_steps) + ") are listed with their purchasing data in the hardware panel.")
    dsx, dsy = 0.87, TOP + 0.085
    obj("decal-sheets", "AEROEX / MIST-FIT front decal sheets", "label", "labels",
        [art((0.44, 0.16), (dsx, dsy, BACK + 0.035), dict(k="decal-sheet"), rot=(-14, 0, 0)), art((0.44, 0.16), (dsx + 0.035, dsy - 0.005, BACK + 0.055), dict(k="decal-sheet", model="MF-10"), rot=(-12, 0, 0))],
        hardware=["decal-aeroex", "decal-mistfit", "decal-mf550"])
    obj("data-tags", "Black metal data tags (bench edge, below the board)", "label", "labels",
        [box((0.085, 0.002, 0.045), (x, TOP + 0.001, BACK + 0.04), "#2a2c30", rough=0.35, metal=0.6, rot=(0, (i % 3 - 1) * 2, 0)) for i, x in enumerate((-0.33, -0.20, -0.05, 0.10, 0.25, 0.40))],
        hardware=["data-tag"], note="Dark plates lying along the board; identified as the data tags from their size and colour — confirm.")
    def sheet(px, py, size, a, src=p4, dz=0.002, pins=None, clip=False):
        x, y = src(px, py); out = [art(size, (x, y, BACK + dz), a)]
        if pins: out += [sphere(0.005, (x + sx * size[0] * 0.45, y + size[1] * 0.46, BACK + dz + 0.004), pins) for sx in (-1, 1)]
        if clip: out += [box((0.06, 0.018, 0.012), (x, y + size[1] / 2 - 0.004, BACK + dz + 0.006), BLACK, rough=0.4)]
        return out
    docs = (sheet(1020, 682, (0.19, 0.285), dict(k="sheet", title="Private Label Companies", kind="list"), src=p3, clip=True)
            + sheet(1660, 667, (0.30, 0.235), dict(k="sheet", title="Staples", kind="table", cols=6, rows=18, head="rgba(60,120,200,.55)", band="rgba(120,170,230,.25)"), src=p3)
            + sheet(1707, 632, (0.29, 0.245), dict(k="sheet", title="", kind="drawing"), pins="#2a62c8")
            + sheet(1990, 682, (0.22, 0.29), dict(k="sheet", title="Motor to Unit List", kind="table", cols=5, rows=16, italicTitle=True))
            + sheet(1255, 595, (0.22, 0.26), dict(k="sheet", title="KPO Logistics", kind="photo"), src=p5)
            + sheet(1367, 797, (0.28, 0.46), dict(k="calendar", month="December 2026"), src=p5, dz=0.003)
            + sheet(1173, 1096, (0.21, 0.30), dict(k="sheet", title="Stickers to be placed on the box", kind="form", blocks=4, blue=True), src=p5)
            + sheet(1987, 1198, (0.16, 0.22), dict(k="sheet", title="", kind="drawing"))
            + sheet(1320, 1140, (0.21, 0.24), dict(k="sheet", title="", kind="drawing"), src=p5)
            + sheet(1493, 1060, (0.27, 0.21), dict(k="sheet", title="", kind="drawing"), src=p5)
            + [box((0.07, 0.07, 0.0008), (0.15, TOP + 0.0006, -0.30), "#a8e3a0", rot=(0, 10, 0), rough=0.9)])
    obj("documents", "Work documents on the board", "document", "labels", docs,
        note="Lists and drawings pinned to the board: private-label rules, staples list, a unit drawing, the motor-to-unit list, a "
             "logistics sheet, the box-sticker sheet for Elliott units, drawings, and the calendar.")
    tdx, tdy = p5(1210, 895)
    obj("tape-dispenser", "Packaging tape dispenser (board)", "tool", "labels",
        [cyl(0.05, 0.05, (tdx, tdy + 0.02, BACK + 0.06), "#e8e1d0", rot=(90, 0, 0), rough=0.4), cyl(0.038, 0.052, (tdx, tdy + 0.02, BACK + 0.06), "#c9b88f", rot=(90, 0, 0)),
         prism([(-0.03, -0.05), (0.08, -0.02), (0.08, 0.0), (-0.03, -0.03)], 0.03, (tdx, tdy, BACK + 0.06), "#2457c5", rough=0.45),
         cyl(0.014, 0.09, (tdx + 0.07, tdy - 0.07, BACK + 0.06), "#2457c5", rot=(0, 0, 30)), cyl(0.016, 0.04, (tdx + 0.10, tdy - 0.11, BACK + 0.06), "#e8e1d0", rot=(0, 0, 30))],
        note="Not named in the unit-installation steps.")

    # ------------------------------------------------------------ station 5: sealing and finishing (right end, WorkArea5 / WorkArea6)
    obj("caulking-gun", "Caulking gun (right end of the bench, by the air hose)", "tool", "sealing",
        [dict(tool("caulking", (1.50, TOP + 0.035, -0.02)), fit="bench", angle=-8)], tool="caulking", hardware=["sealant-ht200", "black-silicone"],
        note="A black cartridge gun lies at the right end of the bench, next to the end of the yellow air hose (brass coupler); shown "
             "with the tutorial's dispenser model. Sealant cartridges (HT 200, black silicone) are not visible — representative.")
    obj("blue-tool", "Blue cylindrical tool (right end)", "tool", "sealing",
        [cyl(0.03, 0.20, (1.62, TOP + 0.10, -0.22), "#2457c5", rot=(0, 0, 62)), cyl(0.031, 0.035, (1.67, TOP + 0.13, -0.22), "#f3c623", rot=(0, 0, 62)),
         cyl(0.022, 0.03, (1.54, TOP + 0.055, -0.22), BLACK, rot=(0, 0, 62))], identify=False,
        note="Not identified from the photographs — confirm what it is and whether the unit installation uses it.")
    obj("alcohol", "Isopropyl alcohol spray bottle", "consumable", "sealing",
        [lathe([(0.0, 0.0), (0.042, 0.0), (0.044, 0.02), (0.044, 0.17), (0.03, 0.2), (0.016, 0.22), (0.0, 0.22)], (1.69, TOP, -0.05), "#f4f6f8", rough=0.3),
         art((0.07, 0.09), (1.69, TOP + 0.10, -0.05 + 0.0445), dict(k="text", lines=["ISOPROPYL", "ALCOHOL"], bg="#f4f6f8", color="#1f4fbf", weight=800)),
         cyl(0.015, 0.03, (1.69, TOP + 0.235, -0.05), "#2457c5"), box((0.02, 0.05, 0.03), (1.69, TOP + 0.255, -0.035), "#2457c5", rot=(20, 0, 0))],
        note="Not named in the steps (surface cleaning before sealant or labels is not specified).")
    clean = [lathe([(0.0, 0.0), (0.04, 0.0), (0.04, 0.18), (0.02, 0.21), (0.0, 0.21)], (1.78, TOP, -0.12), "#22489a", rough=0.35),
             cyl(0.055, 0.12, (1.60, TOP + 0.055, -0.31), "#f6f6f3", rot=(90, 0, 70), rough=0.95),            # paper towel roll
             box((0.12, 0.03, 0.10), (1.48, TOP + 0.015, -0.31), BLACK, rough=0.9, rot=(0, 20, 0)),             # gloves
             box((0.008, 0.40, 0.30), (1.86, TOP + 0.20, 0.02), "#b48c5e", rough=0.9, rot=(0, 0, 6), tex=dict(k="cardboard", tile=[0.4, 0.4])),
             box((0.008, 0.34, 0.26), (1.835, TOP + 0.17, -0.20), "#a98257", rough=0.9, rot=(0, 0, 9), tex=dict(k="cardboard", tile=[0.4, 0.4])),
             art((0.30, 0.20), (1.33, TOP + 0.003, 0.12), dict(k="sheet", title="", kind="drawing"), rot=(-90, 0, 8))]
    obj("cleaning", "Spray bottle, paper towels, gloves and flattened boxes (right end)", "fixture", "sealing", clean)
    pb = [box((0.26, 0.09, 0.18), (1.33, TOP + 0.045, -0.24), "#f4f4f2", rough=0.8), box((0.26, 0.012, 0.18), (1.33, TOP + 0.16, -0.33), "#f4f4f2", rot=(-62, 0, 0), rough=0.8),
          box((0.22, 0.10, 0.16), (1.36, TOP + 0.05, -0.06), "#f2f2f0", rough=0.8), box((0.16, 0.09, 0.12), (1.13, TOP + 0.045, -0.30), "#b48c5e", rough=0.9, tex=dict(k="cardboard", tile=[0.4, 0.4]))]
    pb += binp((0.15, 0.065, 0.11), (1.05, TOP + 0.0325, -0.17), YEL_BIN, "black")
    obj("parts-boxes", "White parts boxes and small yellow bin with hardware", "hardware", "sealing", pb, identify=False,
        note="Boxed hardware; contents not identifiable from the photographs.")
    fsx, fsy = p5(1683, 460)
    rx1, ry1 = p5(1550, 775)
    ppe = [torus(0.085, 0.007, (fsx, fsy + 0.01, BACK + 0.09), BLACK, rot=(90, 0, 0), arc=360),                       # face shield: headgear,
           cyl(0.10, 0.05, (fsx, fsy - 0.035, BACK + 0.10), "#f3c623", open=True, arc=180, rot=(-25, -90, 0), rough=0.45, side="double"),   # yellow brim,
           cyl(0.10, 0.19, (fsx, fsy - 0.15, BACK + 0.135), "#dfe8ee", r2=0.105, open=True, arc=180, rot=(-25, -90, 0), rough=0.05, opacity=0.3, side="double"),   # clear visor, tilted out
           tube([(rx1, ry1 + 0.12, BACK + 0.01), (rx1 - 0.04, ry1 + 0.04, BACK + 0.04), (rx1, ry1 - 0.18, BACK + 0.03)], 0.004, BLACK)]
    for dx in (0.0, 0.10):                                       # two half-face respirators with their cartridges
        ppe += [sphere(0.05, (rx1 + dx, ry1, BACK + 0.06), "#d9dcdf", sc=[1.2, 0.85, 0.7]), cyl(0.028, 0.03, (rx1 + dx - 0.05, ry1 - 0.01, BACK + 0.08), "#eceeef", rot=(0, 0, 90)),
                cyl(0.028, 0.03, (rx1 + dx + 0.05, ry1 - 0.01, BACK + 0.08), "#eceeef", rot=(0, 0, 90))]
    ppe += sheet(1640, 600, (0.18, 0.22), dict(k="sheet", title="", kind="list"), src=p5)
    obj("ppe", "Face shield and respirators (right end of the board)", "ppe", "sealing", ppe, note="Personal protective equipment kept at the bench.")
    hx3, hy3 = p5(1760, 840)
    fh = [box((0.20, 0.27, 0.10), (hx3, hy3, BACK + 0.05), "#16181b", rough=0.6, opacity=0.92),
          box((0.17, 0.30, 0.025), (hx3 + 0.01, hy3 + 0.09, BACK + 0.04), "#f3f3f0", rough=0.8)]
    for i, c in enumerate(("#e85a9c", "#f2c21b", "#34a6e0", "#7bc043", "#f28a1f")):
        fh.append(box((0.012, 0.02, 0.026), (hx3 + 0.10, hy3 + 0.20 - i * 0.03, BACK + 0.04), c))
    obj("file-holder", "Wall file holder with manuals (right end)", "document", "sealing", fh, note="Black mesh file holder with manuals and data sheets.")

    # ------------------------------------------------------------ station 6: storage (top shelf, under the bench)
    def stack(x0, x1, z0, z1, h, rot=0.0, seed=1):
        w, d = x1 - x0, z1 - z0
        y0 = DECK + 0.0095
        return [box((w, h, d), ((x0 + x1) / 2, y0 + h / 2, (z0 + z1) / 2), "#6b4f35", rough=0.95, rot=(0, 0, rot), tex=dict(k="corrugated", tile=[0.25, 0.05], seed=seed)),
                box((w * 0.98, 0.003, d * 0.98), ((x0 + x1) / 2 + math.sin(math.radians(-rot)) * h / 2, y0 + h + 0.0015, (z0 + z1) / 2), "#8b6a48", rough=0.95, rot=(0, 0, rot), tex=dict(k="cardboard", tile=[0.4, 0.4]))]
    st = (stack(-1.63, -0.94, -0.42, 0.08, 0.70, seed=1) + stack(-1.00, -0.42, -0.02, 0.42, 0.27, seed=2) + stack(-0.22, 0.50, -0.42, 0.42, 0.68, seed=3)
          + stack(0.50, 1.30, -0.35, 0.42, 0.55, seed=4) + stack(1.15, 1.86, -0.42, 0.0, 0.80, rot=-6, seed=5)
          + [box((0.006, 0.86, 0.66), (-1.82, DECK + 0.01 + 0.43, -0.05), "#c59f72", rot=(0, 0, -9), rough=0.9, tex=dict(k="cardboard", tile=[0.4, 0.4]))])
    obj("packaging", "Packaging: flattened box blanks on the top shelf (rear, side, front pads)", "storage", "storage", st,
        note="Stacks of flattened corrugated blanks and pads used for packing finished units; the shelf tags read Rear Pads, Side "
             "Pads and Front Pads.")
    mot = []
    BW, BH, BD = 0.30, 0.245, 0.30
    plan = [(-1.40, 3, 2), (-1.09, 1, 2), (-0.78, 2, 2), (-0.47, 3, 1), (0.38, 3, 2), (0.69, 2, 2), (1.00, 3, 2), (1.31, 3, 1)]
    for i, (x, nfront, nback) in enumerate(plan):
        for zrow, n in ((0.22, nfront), (-0.12, nback)):
            for j in range(n):
                xx = x + ((i + j) % 3 - 1) * 0.012
                mot += [box((BW, BH, BD), (xx, BH / 2 + j * BH, zrow), "#b48c5e", rough=0.92, rot=(0, ((i + j) % 3 - 1) * 2, 0), tex=dict(k="cardboard", tile=[0.4, 0.4]))]
                if zrow > 0: mot.append(art((BW * 0.98, BH * 0.96), (xx, BH / 2 + j * BH, zrow + BD / 2 + 0.002), dict(k="techtop", model="BLA0022DP-C")))
    open_box = [box((0.30, 0.49, 0.30), (1.60, 0.245, 0.20), "#b48c5e", rough=0.92, tex=dict(k="cardboard", tile=[0.4, 0.4])),
                box((0.30, 0.006, 0.15), (1.60, 0.56, 0.38), "#a98257", rot=(-50, 0, 0), rough=0.9), box((0.30, 0.006, 0.15), (1.60, 0.56, 0.02), "#a98257", rot=(50, 0, 0), rough=0.9),
                art((0.26, 0.08), (1.60, 0.30, 0.352), dict(k="text", lines=["THIS SIDE UP"], color="#22201c", font="wide", weight=900)),
                cyl(0.03, 0.08, (1.55, 0.53, 0.18), BLACK), cyl(0.03, 0.08, (1.64, 0.53, 0.18), BLACK)]
    def motor(x, y, z, rot=0):
        return [cyl(0.075, 0.20, (x, y, z), "#6f757b", rot=(90, rot, 0), rough=0.45, metal=0.5),
                cyl(0.079, 0.06, (x, y, z + 0.11), "#2b2e31", rot=(90, rot, 0), rough=0.6),
                cyl(0.06, 0.004, (x, y, z + 0.142), "#c9ccd0", rot=(90, rot, 0), rough=0.6),
                box((0.08, 0.05, 0.08), (x, y + 0.09, z - 0.02), "#2b2e31", rough=0.6),
                box((0.13, 0.02, 0.16), (x, y - 0.08, z), "#5d6268", rough=0.5, metal=0.4)]
    loose = motor(-1.09, BH + 0.09, 0.22) + motor(-0.03, 0.09, 0.20) + motor(-0.16, 0.09, 0.20)
    for i in range(4):                                    # black fan housings, stacked
        loose += [cyl(0.13, 0.11, (0.19, 0.06 + i * 0.07, 0.15), "#1c1e21", r2=0.09, open=True, rough=0.6)]
    loose += [cyl(0.20, 0.56, (-1.66, 0.28, 0.16), "#1e2023", r2=0.21, rough=0.5),                     # trash can with its black bag
              torus(0.21, 0.022, (-1.66, 0.56, 0.16), "#121315", rot=(90, 0, 0), rough=0.3),
              sphere(0.18, (-1.66, 0.56, 0.16), "#141517", sc=[1.0, 0.3, 1.0], rough=0.25)]
    obj("motor-stock", "Motor stock under the bench (TECHTOP boxes, loose motors)", "storage", "storage", mot + open_box + loose,
        note="Boxed three-phase motors (TECHTOP labels) stacked under the bench, a few loose motors and fan housings, a trash can; the "
             "MF-550 uses the CFM motorized impeller instead.")
    return slots
