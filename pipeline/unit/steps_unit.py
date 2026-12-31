"""
steps_unit.py — the authored installation sequence (v2.0, refined in v2.1, main-unit process update v2.2)

Order = the manufacturing workflow of the v2.0 brief (phases 1–9), with the additions the
CAD requires (all hardware present in MF-550-210-B_GROUPED_ASSEMBLY is installed somewhere;
nothing is invented). Deviations / open items are recorded as `flag(...)` on the step.
Camera `dir` = direction from the target towards the camera (model frame, Y up, front = +X).
v2.1: base clip nuts pushed up from below; the 10 back-panel rivets are pre-installed with the main
body (shown from step 1, no install operation); Phase 3 = bracket first, impeller + motor raised from
below into the fitted bracket, then the motor fastening that depends on it.
v2.2 (MF-550-210-B_GROUPED_ASSEMBLY_03): L-connector (NPTA12) instead of the cable strain relief; motor built
on its bracket on the bench, then lowered into the unit and fastened (drill + extension on all four bolts);
nine motor leads routed through the L-connector, ferrules crimped, connector insert wired (pending terms
left open, see WIRING); filter stickers; access-door clip nuts, gasket and silicone; tapping of the
clamp-bracket holes; wrench hold on the clamp bolts; connector engagement; rotation + airflow indicators;
fibre bed filter; gauge tightened with the wrench before its box cover. Back-panel screws and the back,
filter-base and leg rivets are part of the main body as delivered (shown from step 1).
"""
from __future__ import annotations

import math
from pathlib import Path

import numpy as np

from unitlib import bend_lines, delta_matrix, frame_quat, ID_Q, quat_axis_angle, quat_to_mat, unit
import standards as S

FRONT, BACK, TOP = (1, 0, 0), (-1, 0, 0), (0, 1, 0)
NO_BIT = ("Driver bit not supplied: a placeholder 1/4 in hex bit (labelled) is shown in the drill — "
          "drive type of the pan-head screws is not modelled in the CAD")


CLIP_CHECK = ("After installation, inspect each clip nut: it must be fully seated, aligned with its hole, tightly attached and firmly "
              "holding its position, with no looseness.")
CLIP_CHECK_SPEECH = "Then check each clip nut: fully seated, aligned with its hole, and firmly holding its position."

# v2.3: rotation arrow sticker on Motor Mounting Bracket-1 (Marks&Arrow photograph, rectified with the four motor bolts)
ARROW_STICKER = dict(centre=(-112.7, -2.3), w=26.0, h=77.0)
# v2.4 connector labels (StickerPlug1 / StickerPlug2, extract_labels.py --v24): on the flat parts of the hood's broad faces
# (model y = hood z - 203.5). The WARNING label 44 x 23 mm on the outer face; the 230/3/60 label (100 x 32 mm, text along
# the connector axis) scaled evenly by 0.62 to the 62 mm flat height of the panel-side face (engineering v2.4)
# v2.6: perspectiveElectricalConnector reference — terminals 4, 5 and 6 are wired in this view (front row towards the
# camera, PE end on the left, terminal 6 on the right; about 30 deg round from the model's +x, 30 deg above the insert)
REF_PINS = ("4", "5", "6")
STEP16_REF_VIEW = (0.75, 0.5, 0.433)
STEP16_REF_TARGET = (57.3, 28.68, 4.0)          # insert frame (mm): centre of the insert, below the wire face
STEP16_REF_RADIUS = 46.0
# v3.1: Connector_cameraPerspective (engineering reference for the second phase of step 16): the camera direction recovered from
# the reference screenshot by render-and-compare (button silhouettes: azimuth 32° from +x towards +z, elevation 31°) and the
# whole insert framed (the reference camera stood ~0.235 m from the insert centre)
STEP16_PHASE2_VIEW = (0.727, 0.515, 0.454)
STEP16_PHASE2_RADIUS = 62.0
STEP17_VIEW = (-0.5, -1.0, 0.06)   # v2.5: CameraViewStep17 — from below the insert, slightly out from the back panel
# v2.9: the WARNING label image is cropped to the label itself (side edges and the grey hood border removed, 400 x 215 px):
# applied flat at the image's own proportions, 42.8 x 23.0 mm (height unchanged)
# v4.0: WARNING on the female (supply-side) connector just below the mating face, 230/3/60 across both halves (centred on the
# mating face) — FemaleConnector_MistFit550_UnitAssembly / StickerPlug photographs; words = spoken length of the sentence (s)
PLUG_LABELS = {"plug-warning": dict(side=-1, y=-204.0 - 22.5, off=21.5 + 0.2, up=(0, 1, 0), w=42.8, h=23.0,   # v4.1: centred on the
                                    cue="Apply the WARNING label", words=6.85),                     # MHV 06 hood face (45 mm)
               "plug-prewired": dict(side=1, y=-204.0, off=23.0 + 0.2, up=(0, 0, 1), w=62.0, h=32.0 * 0.62,
                                     cue="Then apply the electrical configuration label", words=14.91)}


def worktable(y_top, z_c, x_c=-176.6, half=(260.0, 210.0), floor=-316.8):
    """Presentation worktable beside the unit (boxes, mm): top at y_top, centred at (x_c, z_c), legs to the floor."""
    hx, hz = half; t = 30.0; leg = 40.0
    top = dict(min=[x_c - hx, y_top - t, z_c - hz], max=[x_c + hx, y_top, z_c + hz], colour="#8c9298", rough=0.55, metal=0.35)
    legs = [dict(min=[x - leg / 2, floor, z - leg / 2], max=[x + leg / 2, y_top - t, z + leg / 2], colour="#3a3e44")
            for x in (x_c - hx + 30, x_c + hx - 30) for z in (z_c - hz + 30, z_c + hz - 30)]
    return [top] + legs


def bellmouth_supports(y_top, offset, pivot, y_under=None):
    """Two support blocks on the worktable under the long edges of the turned-over bellmouth plate (throat clear).
    v3.1: their top is the measured underside of the plate on the worktable (y_under, CAD mesh) minus BENCH.support_gap — the
    plate rests on them without the supports reaching into the thin sheet (it showed through the plate before)."""
    y_plate = (y_under - S.BENCH.support_gap) if y_under is not None else pivot[1] + offset[1] - 0.4
    z0 = offset[2]; x0 = pivot[0] + offset[0]
    return [dict(min=[x0 - 100, y_top, z0 + z1], max=[x0 + 100, y_plate, z0 + z2], colour="#6d4a2c", rough=0.9, metal=0.0)
            for z1, z2 in ((125.0, 152.0), (-152.0, -125.0))]


def bracket_web_top(U, x, z):
    """Top surface of the bracket web at (x, z) (ray cast on the CAD mesh)."""
    import trimesh
    from trimesh.ray.ray_triangle import RayMeshIntersector
    m = U.world.mesh["Motor Mounting Bracket"]
    m = trimesh.Trimesh(m.vertices, m.faces, process=False)
    loc, _, _ = RayMeshIntersector(m).intersects_location([[x, 200.0, z]], [[0, -1.0, 0]], multiple_hits=True)
    return float(max(p[1] for p in loc)) if len(loc) else 102.0


# v2.3 back-panel labels (photo-measured, BackSticker photographs): id -> (z centre, y centre, width, height) mm
BACK_LABELS = {"motor-info": (-0.6, 171.4, 94.6, 33.5), "warning-disconnect": (-35.1, 136.6, 62.0, 36.0),
               "caution-disconnect": (27.6, 136.0, 62.5, 37.0)}


def quat_to_mat_(rot):
    from unitlib import quat_axis_angle, quat_to_mat
    return quat_to_mat(quat_axis_angle(unit(rot[0]), math.radians(rot[1])))


def strands_at(path, P, r=11.0):
    """Centres of the cable passes within r of P (one per pass) and the tangent of the first pass."""
    path = np.asarray(path, float); d = np.linalg.norm(path - P, axis=1)
    idx = np.nonzero(d < r)[0]
    passes = np.split(idx, np.nonzero(np.diff(idx) > 3)[0] + 1) if len(idx) else []
    cs = [path[g[np.argmin(d[g])]] for g in passes if len(g)]
    k = passes[0][np.argmin(d[passes[0]])]
    tg = unit(path[min(k + 1, len(path) - 1)] - path[max(k - 1, 0)])
    return cs, tg


def crimp_ring(r=38.0, drop=42.0):
    """Crimping positions of the six lead ends (singles + first lead of each pair) round the cable end."""
    keys = list(SINGLES) + [a for a, _ in SPLICES]
    out = {}
    for i, k in enumerate(keys):
        a = math.radians(-90 + 360.0 * i / len(keys))
        out[k] = J_WORK + np.array([r * math.cos(a), -drop, r * math.sin(a)])
    return out


def clip_dir(U, name, prefer=None, travel=S.CLIP.travel, allow=()):
    """Slide-on direction of a clip nut: the first direction perpendicular to its bolt axis along which it
    slides on collision-free WITHOUT the mating sheet allowed (v2.1: riding a small offset along its axis,
    as fastener(kind='clip') does), preferring vertical (from below first) then `prefer`."""
    p = U.A[name]; a = unit(p["axis"]); head = np.asarray(p["head"])
    cands = [np.array(v, float) for v in ((0, -1, 0), (0, 1, 0), (1, 0, 0), (-1, 0, 0), (0, 0, 1), (0, 0, -1))]
    cands = [c for c in cands if abs(c @ a) < 0.2]
    if prefer is not None:
        cands.sort(key=lambda c: (-float(c @ unit(prefer)) if abs(c[1]) < 0.5 else -2.0 - float(c @ unit(prefer))))
    mesh = U.world.mesh[name]
    best = None
    for d in cands:
        for trav in (travel, 22.0, 16.0):
            for o in S.CLIP.ride_offsets:
                worst = 0.0
                for s in np.linspace(0, 1, S.CLIP.slide_samples)[:-1]:
                    hit = U.world.hits(mesh, delta_matrix(d * trav * (1 - s) + a * o, ID_Q, head, a, 0), allow=set(allow))
                    worst = max([worst, *hit.values()]) if hit else worst
                if worst == 0.0: return dict(slide=d, travel=trav)
                if best is None or worst < best[0]: best = (worst, d, trav)
    return dict(slide=best[1], travel=best[2])


def choose_place(U, names, options, allow=(), pivot=None, tilt_rate=None, tilt_from=0.0):
    """First (path, tilt) option whose sampled motion is collision-free; else the least colliding one."""
    from build_unit import Step  # noqa
    import trimesh
    mesh = trimesh.util.concatenate([U.world.mesh[n] for n in names])
    A = U.A
    bb = np.array([A[n]["bbox"] for n in names]); P = (bb[:, :3].min(0) + bb[:, 3:].max(0)) / 2
    if pivot is not None: P = np.asarray(pivot, float)
    rate = tilt_rate or S.PLACE.tilt_removal_rate
    from build_unit import slerp  # noqa
    from unitlib import quat_axis_angle, quat_to_mat
    best = None
    for path, tilt in options:
        pts = [np.asarray(p, float) for p in path] + [np.zeros(3)]
        seg = [np.linalg.norm(pts[k + 1] - pts[k]) for k in range(len(pts) - 1)]; total = sum(seg)
        qs = quat_axis_angle(tilt[0], math.radians(tilt[1])) if tilt else ID_Q
        worst = 0.0
        for s in np.linspace(0, 1, 30)[:-4]:
            d = s * total; k = 0
            while k < len(seg) - 1 and d > seg[k]: d -= seg[k]; k += 1
            o = pts[k] + (pts[k + 1] - pts[k]) * (0 if seg[k] == 0 else min(1, d / seg[k]))
            q = slerp(qs, ID_Q, min(1, max(0.0, s - tilt_from) * rate)) if tilt else ID_Q
            T = o + P - quat_to_mat(q) @ P
            hit = U.world.hits(mesh, delta_matrix(T, q, P, (0, 1, 0), 0), allow=set(allow))
            if hit: worst += sum(hit.values())
        if worst == 0: return path, tilt
        if best is None or worst < best[0]: best = (worst, path, tilt)
    return best[1], best[2]


def sub_assembly_checks(U, wheel, motor, bm):
    """Relative motions inside the impeller sub-assembly (wheel up onto the shaft, bellmouth up under the
    wheel) checked mesh-to-mesh; only the final seated contact (depth 0) is allowed."""
    import trimesh
    from trimesh.collision import CollisionManager
    out = []
    for moving, fixed, label, travel in ((wheel, motor, "impeller wheel onto the motor shaft", 95.0),
                                         (bm, wheel + motor, "inlet bellmouth under the impeller", 190.0)):
        cm = CollisionManager()
        for n in fixed: cm.add_object(n, U.world.mesh[n])
        mm = trimesh.util.concatenate([U.world.mesh[n] for n in moving])
        worst = {}
        for dy in np.linspace(-travel, -0.5, 30):
            T = np.eye(4); T[1, 3] = dy
            hit, names, data = cm.in_collision_single(mm, transform=T, return_names=True, return_data=True)
            if hit:
                d = max(c.depth for c in data)
                if d > 0.05:
                    for n in names: worst[n] = max(worst.get(n, 0), round(float(d), 2))
        out.append(dict(what=label, samples=30, clear=not worst, collisions=worst))
    return out


CONNECTOR = "CSHM 06 Connector Insert"
L_PARTS = ["NPTA12_L_body_with_seal", "NPTA12_o_ring", "NPTA12_sealing_nut", "NPTA12_locknut"]

# --------------------------------------------------------------------------- v2.2 wiring data
# Wiring reference: MF550_MF1050_MF1950_MF560_MF750 (1).pdf, "MIST COLLECTOR 3 PHASES WIRING" (Aeroex, rev A).
# Nine motor conductors are drawn: Black, Grey, Red, Blue, Orange, Brown (windings), GND (green) and two
# White (thermal switch). Their termination differs between the two supply variants of the drawing:
#   230/3/60: Black+Grey -> 1, Red+Blue -> 2, Orange+Brown -> 3, pin 4 not in use, White -> 5, White -> 6, GND -> PE
#   460/3/60: Black -> 1, Blue -> 2, Brown -> 3, Orange+Grey+Red joined -> 4, White -> 5, White -> 6, GND -> PE
# Engineering confirmed (v2.2 review): this unit is 230/3/60 and the paired winding leads are joined by a splice.
WIRING = "230/3/60"
LEAD_COLOUR = {"Black": "#1b1b1d", "Grey": "#8b8f95", "Red": "#c62a2a", "Blue": "#2059c4", "Orange": "#ee7d1c",
               "Brown": "#6a4128", "White 5": "#f3f3f0", "White 6": "#f3f3f0", "GND": "#2f9a3e"}
TERMINATED = {"GND": "PE", "White 5": "5", "White 6": "6",                 # identical in both diagrams
              "Black": "1", "Grey": "1", "Red": "2", "Blue": "2", "Orange": "3", "Brown": "3"}   # 230/3/60
SPLICES = (("Black", "Grey"), ("Red", "Blue"), ("Orange", "Brown"))       # one splice per pair (first lead carries it)
SINGLES = ("White 5", "White 6", "GND")                                    # single conductors (v3.0: no ferrules)
# the two leads of a pair arrive side by side (along the contact row, world z — seen side by side from the wiring
# side), touching: ±(od / 2 + 0.05) mm
PAIR_SIDE = {a: -1 for a, _ in SPLICES} | {b: 1 for _, b in SPLICES}
# v2.4: terminal numbering from the photographs on the wiring drawing (cad_extras.TERMINALS; flagged) — the cavities
# in the supplied model (wire side, insert frame); the PE clamp (screw terminal at +x) takes GND from above
import cad_extras as CX                  # v2.3/v2.4: insert / hood / data tag placements (shared with merge_cad.py)
_LOCAL = dict(CX.TERMINALS, PE=(70.8, 28.68))
WIRE_FACE_Z = 15.1                        # insert frame: wire face (cavity entries)
ENTRY_Z = {**{k: WIRE_FACE_Z + 1.0 for k in CX.TERMINALS}, "PE": 14.0}
BUTTONS = [CX.BUTTON_NAMES[k] for k in sorted(CX.TERMINALS)]
HOOD_ALL = list(CX.HOOD_PARTS)


def _cavity(pin):
    """Cavity entry of a terminal (insulation end of its lead, conductor inside), model frame, insert in the hood."""
    lx, ly = _LOCAL[pin]
    return CX.insert_point((lx, ly, ENTRY_Z[pin]))


def _pair_offset(k):
    """Side offset of a spliced lead from the centre of its terminal (0 for single leads)."""
    return np.array([0.0, 0.0, PAIR_SIDE.get(k, 0) * (S.CABLE.od / 2 + 0.05)])


def _lead_target(k):
    return _cavity(TERMINATED[k]) + _pair_offset(k)


# v3.0: terminals in wiring order (number, conductors); terminal 4 is not used (230/3/60)
TERMINAL_GROUPS = (("1", ("Black", "Grey")), ("2", ("Red", "Blue")), ("3", ("Orange", "Brown")), ("4", ()), ("5", ("White 5",)), ("6", ("White 6",)))


def terminal_shot(s, pin, t):
    """v2.6/v3.0: macro view of a terminal while it is worked; terminals 4-6 share one steady reference view (taken at the first of
    them worked in the step — terminal 4 is not used in step 15)."""
    if pin == "PE" or pin not in REF_PINS:
        s._shot(t, _cavity(pin) + T_W, radius=40, kind="macro", preferred=(-0.2, 1.0, 0.5))
    elif not getattr(s, "_ref_view", False):
        s._ref_view = True
        s._shot(t, CX.insert_point(STEP16_REF_TARGET) + T_W, radius=STEP16_REF_RADIUS, kind="macro", preferred=STEP16_REF_VIEW)


def press_arrow(s, bn, t0, t1, up):
    """v3.1: orange push arrow above an actuator button while it is pressed down to its seated (CAD) position: the arrow sits on
    the lifted button and travels down with it, so the complete stroke and the end of the engagement are clearly seen."""
    bb = np.asarray(s.u.A[bn]["bbox"], float); up = unit(np.asarray(up, float))
    top = (bb[:3] + bb[3:]) / 2 + up * (float(up @ (bb[3:] - bb[:3])) / 2 + S.SQUICH.lift + S.PRESS_ARROW.gap) + T_W
    s.fx.append(dict(type="pressArrow", tip=list(map(float, top)), axis=list(map(float, -up)), length=S.PRESS_ARROW.length,
                     stroke=S.SQUICH.lift, press=[round(t0, 3), round(t1, 3)],
                     t=[round(t0 - S.PRESS_ARROW.lead, 3), round(t1 + S.PRESS_ARROW.hold, 3)]))


def pin_label(s, pin, t0, t1):
    """v2.5: one terminal number at a time (dims fx attached to the insert), shown from t0 to t1."""
    lx, ly = _LOCAL[pin]
    tag = (86.5, ly) if pin == "PE" else (lx, 8.0 if ly < 28.68 else 49.4)      # beyond the insert edge, outside the buttons
    ref = pin in REF_PINS                        # v2.6: terminals 4-6 in the reference view — the number faces that view
    a = CX.insert_point((lx, ly, WIRE_FACE_Z + 0.5)); b = CX.insert_point((tag[0], tag[1], WIRE_FACE_Z + (S.PINS.rise_ref if ref else S.PINS.rise)))
    nrm = np.array([0.0, 1.0, 0.0]); up = unit(np.array([0.2, 0.0, -0.5]))      # upright in the step's top view
    if ref:
        nrm = unit(np.array(STEP16_REF_VIEW)); up = unit(np.array([0.0, 1.0, 0.0]) - nrm[1] * nrm)
    s.fx.append(dict(type="dims", colour=S.DIMS.colour, width=0.35, arrow=0.0, textH=S.PINS.text_h, segments=[[list(map(float, a)), list(map(float, b - (b - a) * 0.18))]],
                     arrows=[], labels=[dict(pos=list(map(float, b)), text=pin, right=list(map(float, np.cross(up, nrm))), up=list(map(float, up)), normal=list(map(float, nrm)))],
                     refs=[], t=[round(t0, 3), round(t1, 3)], attach=s.u.ids[CONNECTOR]))


def _smooth(points, step=2.0):
    """Centripetal Catmull-Rom through the points, resampled every `step` mm (lead centrelines)."""
    P = [np.asarray(p, float) for p in points]
    P = [P[0] * 2 - P[1]] + P + [P[-1] * 2 - P[-2]]
    out = []
    for i in range(1, len(P) - 2):
        p0, p1, p2, p3 = P[i - 1], P[i], P[i + 1], P[i + 2]
        t0 = 0; t1 = t0 + np.linalg.norm(p1 - p0) ** 0.5; t2 = t1 + np.linalg.norm(p2 - p1) ** 0.5; t3 = t2 + np.linalg.norm(p3 - p2) ** 0.5
        n = max(2, int(np.linalg.norm(p2 - p1) / step))
        for t in np.linspace(t1, t2, n, endpoint=False):
            a1 = (t1 - t) / (t1 - t0) * p0 + (t - t0) / (t1 - t0) * p1
            a2 = (t2 - t) / (t2 - t1) * p1 + (t - t1) / (t2 - t1) * p2
            a3 = (t3 - t) / (t3 - t2) * p2 + (t - t2) / (t3 - t2) * p3
            b1 = (t2 - t) / (t2 - t0) * a1 + (t - t0) / (t2 - t0) * a2
            b2 = (t3 - t) / (t3 - t1) * a2 + (t - t1) / (t3 - t1) * a3
            out.append((t2 - t) / (t2 - t1) * b1 + (t - t1) / (t2 - t1) * b2)
    out.append(P[-2])
    return out


# --------------------------------------------------------------------------- v2.3 motor cable (jacket + nine leads)
# The motor's own cable (black outer jacket, nine 22 AWG leads inside) runs from the lead-exit boss of the motor along
# the bracket (cable tie on the bracket tab — ZipTie photo), down to the L-connector, through it and out of the sealing
# nut; outside it is laid out to a work position behind the unit for the preparation (hood threaded on, jacket and
# insulation stripped, crimps, insert wired, hood fitted), then coiled on the back panel with two cable ties
# (CableDisposition photos) with the connector hanging at the lower left. Shapes: control points (mm), smoothed.
E_EXIT = np.array([-261.08, 89.96, 0.0])              # centre of the motor's lead-exit face (CAD)
TAB = np.array([-318.5, 96.3, 0.0])                    # cable on the bracket tab (T-tab, x -323…-314, z ±7; ZipTie photo)
NUT_EXIT = np.array([-397.5, -30.0, 0.0])
# v2.4: the jacket ends inside the hood 15 mm above the insert's wire face — the leads exposed by the 1.5 in cutback
# (less the factory ends cut off and the 1/4 in strip, v3.0) reach every terminal from there
J_FINAL = np.array([CX.HOOD["axis_x"], CX.insert_point((57.3, 28.68, WIRE_FACE_Z + 1.0))[1] + 15.0, CX.HOOD["axis_z"]])
J_WORK = np.array([-565.0, -110.0, 0.0])               # cable end laid out behind the unit for its preparation
T_W = J_WORK - J_FINAL                                 # work pose = final pose + T_W (insert, buttons, hood, jacket end)
HOOD_PARK = T_W + np.array([0.0, 190.0, 0.0])          # hood slid up the cable while the end is prepared
HOOD_START = T_W + np.array([0.0, -125.0, 0.0])        # hood offered up from below the cable end
INS_LEN = {k: S.STRIP.conductor_len - S.STRIP.strip_len - (0.0 if k == "GND" else S.STRIP.cut_len) for k in LEAD_COLOUR}   # insulated mm
PANEL_X = CX.BACK_FACE_X - S.STRIP.jacket_od / 2 - 1.0 # coil centreline against the back panel
_INSIDE = [E_EXIT, E_EXIT + (-14, 1, 0), (-300, 94.5, 0), TAB, (-331, 90, 0), (-336.5, 64, 0), (-346, 49.5, 0), (-358, 44.5, 0),
           (-366, 43.7, 0), (-384, 43.7, 0), (-393.2, 40.8, 0), (-396.1, 32.0, 0), (-396.1, 8.0, 0), (-396.1, -6.0, 0), NUT_EXIT]
# v2.4: the hanging cable is as long as the coiled one (no stretch when it is laid out anew) and hangs straight for
# 300 mm above the cable end, so the hood can be parked well above the work (top view of the insert)
_HANG = [(-399.5, -110, 0), (-424, -186, 0), (-470, -201, 0), (-500, -142, 0), (-510, -30, 0), (-522, 110, 0), (-536, 178, 0),
         (-552, 200, 0), (-565, 176, 0), (-565, 90, 0), (-565, 20, 0), (-565, -60, 0), J_WORK, J_WORK - (0, S.STRIP.conductor_len, 0)]
# coil on the panel (photo coordinates z, y — CableDisposition2, rectified): two turns, the second one inside
# v2.5 (ZipTieLocation photograph): the cable comes down from the L-connector into the left side of the coil (outer turn),
# comes back over the top into the junction below the L-connector, goes round again inside (inner turn), comes back into the
# junction once more and leaves it down to the connector, riding over the two passes below the junction (lift, mm off the
# panel) — at the junction the three passes run side by side, touching, through cable tie 1 (no hairpin, no pass through
# another). Points (z, y[, lift]); turns sized so the cable keeps its length (no stretch from the hanging shape).
_J = (-4.15, 4.15, 12.45)          # z of the three passes through the junction (8.3 mm apart: touching)
_COIL = ([(-1.5, -38, 9), (_J[0], -46), (_J[0], -58), (-8, -72), (-13, -86.3), (-6.8, -103), (10.1, -124.1), (40.8, -140.4),
          (81.1, -135.6), (111.8, -114.5), (125.3, -81.9), (119.5, -46.3), (96.5, -18.5), (61.9, -9), (29.3, -14.4), (12, -24)]   # outer turn
         + [(_J[1], -46), (_J[1], -58), (3.5, -72), (0, -86.3), (4.3, -100.9), (19.7, -118.3), (48.5, -129.8), (83.1, -123.1),
            (105.1, -103.9), (113.7, -76.1), (108, -47.3), (88.8, -26.9), (60, -20.6), (32.9, -27), (19, -33)]   # inner turn
         + [(_J[2], -46), (_J[2], -55), (11.5, -59, 5), (6, -63, 8.5), (-1, -65.5, 9), (-8, -66.5, 11), (-13, -68, 14)])   # out, over both
# cable tie 1 round the three passes at the junction (about 25 mm below the sealing nut, as photographed), cable tie 2 round
# both turns at the lower right of the coil
TIE1 = (_J[1], -52.0); TIE2 = (109.0, -104.0)


def bundle(P, C, sep, r=16.0, w1=7.0, w2=18.0):
    """v2.5: the cable passes near C (two or three) made parallel and touching (centre distance `sep`, side by side in the
    plane of the coil) over ±w1 mm of their length, blended back to their own path by ±w2 mm (smoothstep); x kept."""
    P = np.array(P, float); d = np.linalg.norm(P - C, axis=1)
    idx = np.nonzero(d < r)[0]
    passes = np.split(idx, np.nonzero(np.diff(idx) > 3)[0] + 1)
    assert 2 <= len(passes) <= 3, f"bundle at {C}: {len(passes)} passes"
    k = [int(g[np.argmin(d[g])]) for g in passes]
    tg = [unit(P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]) for i in k]
    sg = [1.0 if float(tg[0] @ t) >= 0 else -1.0 for t in tg]
    m = unit(sum(s_ * t for s_, t in zip(sg, tg))); m[0] = 0.0; m = unit(m)
    n = unit(np.cross(np.array([1.0, 0, 0]), m))
    order = sorted(range(len(k)), key=lambda j: float((P[k[j]] - C) @ n))
    lat = {j: (r_ - (len(k) - 1) / 2) * sep for r_, j in enumerate(order)}
    L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]
    out = P.copy()
    for j, i in enumerate(k):
        for q in range(len(P)):
            s_ = L[q] - L[i]
            if abs(s_) >= w2: continue
            u = 1.0 if abs(s_) <= w1 else (w2 - abs(s_)) / (w2 - w1); wgt = u * u * (3 - 2 * u)
            T = C + n * lat[j] + m * s_ * sg[j]; T[0] = P[q][0]
            out[q] = P[q] * (1 - wgt) + T * wgt
    return out


def _panel(zy, dx=0.0): return np.array([PANEL_X - dx, zy[1], zy[0]])


def jacket_paths(n_out=320):
    """(route path ending at the cable end before stripping, coiled path ending inside the hood, index of the tab).
    Both share the inside part point for point; the outside parts have the same point count (morph)."""
    inside = _smooth([np.asarray(p, float) for p in _INSIDE], step=3.0)
    k_tab = int(np.argmin([np.linalg.norm(p - TAB) for p in inside]))
    hang = _smooth([NUT_EXIT] + [np.asarray(p, float) for p in _HANG], step=3.0)
    coil = [_panel(q[:2], q[2] if len(q) > 2 else 0.0) for q in _COIL] + \
           [(CX.HOOD["axis_x"] + 3, CX.HOOD["y_top"] + 16, CX.HOOD["axis_z"] + 2),
            (CX.HOOD["axis_x"], CX.HOOD["y_top"] + 2, CX.HOOD["axis_z"]), J_FINAL + (0, 24, 0), J_FINAL, J_FINAL - (0, S.STRIP.conductor_len, 0)]
    loop = _smooth([NUT_EXIT] + [np.asarray(p, float) for p in coil], step=3.0)
    loop = resample(loop, n_out)
    loop = list(bundle(loop, _panel(TIE2), S.STRIP.jacket_od + 0.3))          # v2.5: both turns touching at tie 2
    return inside + resample(hang, n_out)[1:], inside + list(loop)[1:], k_tab


def bench_jacket():
    """Short piece shown on the worktable: motor exit -> bracket tab -> the rest of the cable hanging off the bracket."""
    return _smooth([E_EXIT, E_EXIT + (-14, 1, 0), (-300, 94.5, 0), TAB, (-336, 92, 0), (-352, 70, 0), (-357, 30, 0), (-358, -20, 0)], step=3.0)


def trim_end(P, L):
    """The path without its last L mm (the jacket cut back at the cable end)."""
    P = np.asarray(P, float); Ls = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]
    keep = Ls <= Ls[-1] - L
    end = np.array([np.interp(Ls[-1] - L, Ls, P[:, j]) for j in range(3)])
    return list(P[keep]) + [end]


def resample(P, n):
    P = np.asarray(P, float); L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]
    return [np.array([np.interp(x, L, P[:, j]) for j in range(3)]) for x in np.linspace(0, L[-1], n)]


def lead_rest():
    """The nine leads at the cable end (work configuration): 3 x 3 bundle hanging straight from the jacket end."""
    slots = [(a, b) for a in (-1, 0, 1) for b in (-1, 0, 1)]
    out = {}
    for k, (a, b) in zip(LEAD_COLOUR, slots):
        o = np.array([a * S.CABLE.pitch, 0.0, b * S.CABLE.pitch])
        L = INS_LEN[k]
        out[k] = [J_WORK + o + (0, 0.5, 0), J_WORK + o - (0, L / 3, 0), J_WORK + o - (0, 2 * L / 3, 0), J_WORK + o - (0, L, 0)]
    return out


def check_path(s, label, pts, r, allow_fn=None, step=4.0):
    """Collision samples (spheres) along a cable centreline against the installed parts (standards § 5)."""
    import trimesh
    sph = trimesh.creation.icosphere(subdivisions=1, radius=r)
    P = np.asarray(pts, float); L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]
    worst = {}; n = 0
    for x in np.arange(0, L[-1], step):
        q = np.array([np.interp(x, L, P[:, j]) for j in range(3)]); Mx = np.eye(4); Mx[:3, 3] = q; n += 1
        for nm, d in s.u.world.hits(sph, Mx, allow=set(allow_fn(q) if allow_fn else ()), tol=0.25).items(): worst[nm] = max(worst.get(nm, 0), d)
    s.checks.append(dict(what=f"motor cable ({label})", samples=n, clear=not worst, collisions={a: round(b, 2) for a, b in sorted(worst.items(), key=lambda kv: -kv[1])[:4]}))
    return worst


def _jacket_allow(q):
    al = set()
    if np.linalg.norm(q - E_EXIT) < 9: al.add("Impeller Drive Motor")                  # leaving the motor's lead exit
    if q[0] < -358 and -9 < q[1] < 62 and abs(q[2]) < 20: al |= set(L_PARTS) | {"Back Panel"}   # through the L-connector
    if np.linalg.norm(q[[0, 2]] - J_FINAL[[0, 2]]) < 12 and q[1] < CX.HOOD["y_top"] + 3: al |= set(HOOD_ALL)   # through the gland into the hood
    return al


# parts the air passes through (porous media and perforated baffles) — the airflow paths may cross them
AIR_POROUS = {"Mesh Filter Media", "Perforated Filter Baffle", "Perforated Filter Baffle (1)", "Perforated Filter Baffle (2)",
              "Pleated Filter Element"}


def airflow_paths(mp):
    """Air streams about the impeller axis (through the motor centre), from the profile in standards.AIRFLOW."""
    c = np.array([mp[0], 0.0, mp[2]])
    out = []
    for a in S.AIRFLOW.angles:
        u = np.array([math.cos(math.radians(a)), 0.0, math.sin(math.radians(a))])
        out.append(_smooth([c + u * r + np.array([0.0, y, 0.0]) for r, y in S.AIRFLOW.profile], step=8.0))
    return out


# v2.6: general call to action per step (shown under the title in the step list) — the main action in one short line, with the
# requirement the operator must not miss (size, orientation, count); the step card and the voice give the full instruction
M_ = 0.001                                         # mm -> m (fx with _si: values already in metres)

STEP_ACTIONS = {
    "Inspect the main body": "Inspect the bends and rivets from every side, then the caulking inside the unit.",
    "Install the clip nuts": "Snap on all 14 clip nuts: 8 on the base flange, 4 on the bracket supports, 2 on the upper door.",
    "Seal and fit the L-connector": "Seal the L-connector thread with HT200 and push it through the cable entry hole, outlet down.",
    "Tighten the L-connector locknut": "Tighten the L-connector locknut from inside with the ratchet, outlet pointing down.",
    "Set the motorized impeller on the worktable": "Set the motorized impeller on the worktable, inlet down. Do not take it apart.",
    "Install the motorized impeller in the motor mounting bracket": "Fit the bracket on the motor flange and start the four M6 bolts with lock washers by hand.",
    "Tighten the motor mounting bolts": "Tighten the four motor bolts to the approved torque, one at a time.",
    "Mark the motor mounting bolts": "Draw a red tightening mark across each motor bolt, washer and bracket.",
    "Apply the rotation arrow sticker": "Apply the rotation arrow sticker on the bracket, counter-clockwise seen from above.",
    "Tie the motor cable to the bracket tab": "Tie the motor cable to the bracket tab with a cable tie and cut the tail.",
    "Install the motor assembly in the unit": "Lower the motor assembly onto its supports over the four clip nuts (step 2).",
    "Route the motor cable through the L-connector": "Feed the motor cable through the L-connector and hand-tighten the sealing nut.",
    "Fasten the motor mounting bracket": "Fasten the bracket with four hex flange bolts, drill and 3/8 in socket.",
    "Fit the connector hood and cut back the outer jacket": "Slide the connector hood onto the cable and cut back 1.5 in of outer jacket.",
    "Prepare the motor leads, insert and lock each terminal": "Strip 1/4 in, twist the pairs; insert each terminal's conductors and lock it at once. No crimping.",
    "Fit the connector hood and mate the female connector": "Fasten the hood over the insert, mate the female connector, apply the WARNING and 230/3/60 labels.",
    "Install the impeller guard": "Install the impeller guard and secure it with four sheet metal screws.",
    "Assemble the inlet bellmouth on its mounting plate": "Fasten the inlet bellmouth to its mounting plate with six sheet metal screws.",
    "Turn the unit over and install the bellmouth plate assembly": "Turn the unit over (base up), then lower the plate assembly onto the support track.",
    "Fasten the bellmouth plate and turn the unit upright": "Drive the eight sheet metal screws from the top (drill, 6 in extension), then turn the unit upright.",
    "Install Stage Filter 1": "Label Stage Filter 1 (MF55-F001, arrow up) and slide it fully into its track.",
    "Install Stage Filter 2": "Label Stage Filter 2 (MF55-F002, arrow up) and slide it in above Stage Filter 1.",
    "Apply the black silicone to the door gasket": "The gasket tape is already on: run a bead of black silicone along its inner edge.",
    "Install and fasten the filter cover": "Fasten the filter cover with four bolts and bonded sealed washers.",
    "Apply the front panel decals": "Apply the AEROEX, MIST-FIT and MF-550 decals at the dimensions shown.",
    "Rivet the data tag and apply the back-panel labels": "Rivet the data tag, then apply the motor information, WARNING and CAUTION stickers.",
    "Position the filter clamp bolt brackets": "Position the two brackets (supplied tapped) inside the side panels, holes aligned.",
    "Fasten the filter clamp bolt brackets": "Fasten each bracket with two screws, then tighten the two clamp bolts.",
    "Coil the motor cable and secure it with two cable ties": "Coil the spare motor cable on the back panel and secure it with two cable ties.",
    "Tap the gauge mounting hole": "Tap the gauge mounting hole to 1/4 in NPT, square to the panel, and clear the chips.",
    "Install the pressure gauge and its box cover": "Tighten the pressure gauge in its hole, dial upright, and fasten the box cover.",
    "Apply the level sticker and check the pressure gauge": "Apply the level sticker on the gauge dial and check the needle rests at zero.",
    "Install the Fibre Bed Filter": "Lower the Fibre Bed Filter into the top compartment, gasket down, seated evenly.",
    "Electrical system verification": "Run the approved electrical test: free rotation, no rubbing, needle in the green band.",
    "Remove the Fibre Bed Filter": "With the motor off, lift the Fibre Bed Filter out and set it on the worktable.",
    "Final assembly overview": "Check that every component, fastener, mark, gasket and label is in place.",
    "Move the unit to workshop storage": "Move the unit onto the storage rack, back panel to the aisle, in line with the row.",
}


# v2.6 step 1 — inspection orbit: views (direction, model frame), spoken sentence (cue prefix) and its measured length (s, Kokoro
# Heart at the narration speed, tools/narration) per face, in orbit order (+z side, back, -z side, front), then the closing view
INSPECT_START = 2.95                              # s: "Step 1. Inspect the main body from every side." is spoken first
INSPECT_FACES = (
    dict(key="+z", dir=(0.26, 0.42, 0.97), cue="On each side", words=6.17),
    dict(key="-x", dir=(-0.97, 0.42, 0.26), cue="At the back", words=3.37),
    dict(key="-z", dir=(-0.26, 0.42, -0.97), cue="Then the other side", words=1.94),
    dict(key="+x", dir=(0.97, 0.42, -0.26), cue="At the front", words=4.54),
)
INSPECT_VIEW0 = (1.0, 0.5, 0.85)                  # the step's opening / closing three-quarter view (front and +z side)


def inspection_faces(U, rivets):
    """(start, faces, end) for Step.inspect: per face the rivets whose head looks out of it and the bend lines that bound it
    (Unit Body + Back Panel), the camera square on (15 deg towards the next corner) and the whole body framed."""
    bb = np.asarray(U.A["Unit Body"]["bbox"], float); C = (bb[:3] + bb[3:]) / 2; xm = C[0]
    lines = [l for n in ("Unit Body", "Back Panel") for l in bend_lines(U.world.mesh[n], min_len=S.INSPECT.min_bend)]

    def face_of_rivet(n):
        a = np.asarray(U.A[n]["axis"], float); k = int(np.argmax(np.abs(a))); return ("+" if a[k] > 0 else "-") + "xyz"[k]

    def faces_of_line(p0, p1):
        d = np.abs(np.subtract(p1, p0)); k = int(np.argmax(d)); m = (np.asarray(p0) + np.asarray(p1)) / 2
        fx = "+x" if m[0] > xm else "-x"; fz = "+z" if m[2] > 0 else "-z"
        return {1: {fx, fz}, 0: {fz}, 2: {fx}}[k]
    faces = []
    for f in INSPECT_FACES:
        faces.append(dict(dir=f["dir"], target=C, cue=f["cue"], words=f["words"],
                          rivets=sorted(n for n in rivets if face_of_rivet(n) == f["key"]),
                          bends=[l for l in lines if f["key"] in faces_of_line(*l)]))
    view0 = dict(dir=INSPECT_VIEW0, target=C, radius=S.INSPECT.radius * 1.12)
    return view0, faces, view0


def gland_plan():
    """v4.5: the M25 cable gland body's screw-in, from the model (connector frame, mm): thread length below its seat, turns at the
    M25 x 1.5 pitch rounded to a whole multiple of 60 deg, its largest radius (rotation arrow)."""
    import json
    Z = np.load(Path(__file__).resolve().parent / "cache" / "connector_female.npz")
    info = json.load(open(Path(__file__).resolve().parents[2] / "public/assets/unit/connector/connector.json"))
    seat = info["gland"]["seatY"] * 1000.0
    V = Z["gland_V"].astype(float)
    thread = seat - float(V[:, 1].min())
    turns = round(thread / S.GLAND.pitch_mm * 6.0) / 6.0
    return dict(seat=seat, thread=thread, travel=thread + S.GLAND.gap_mm, turns=turns, r_max=float(np.hypot(V[:, 0], V[:, 2]).max()),
                hex_y=float(V[np.hypot(V[:, 0], V[:, 2]) > 16.5][:, 1].mean()) if (np.hypot(V[:, 0], V[:, 2]) > 16.5).any() else seat + 12.0)


def female_connector(s, U, T_W):
    """v4.1: the female ILME connector (supply side) — the SUPPLIED STEP model mhv_06_lg25.stp (ILME MHV 06 LG25, hood with a
    single locking lever; build_connector.py → assets/unit/connector) — brought up under the hood with its lever open, pushed on
    until the mating faces meet, then its lever swung down to the locked pose it is modelled in. fx 'coupler' attached to the hood
    (it follows the connector in every later step). Frame: connector +X (lever pivot axis, long side) = model +z, connector +Y (into
    the female hood) = model -y, connector +Z = model +x (the grip bar lies on the -x side, the 230/3/60 label's +x face stays
    free). Keys: [t, rise (m, 0 = mated)], lever [t, angle (rad about the pivot pins, 0 = locked)].
    v4.5: first, at the work position below the hood, the M25 cable gland body is screwed into the connector's M25 cable entry —
    aligned on the entry axis, straight in to the thread start, then turning clockwise (seen from the cable side) while it advances
    at the M25 x 1.5 pitch, ending exactly at its modelled seated pose (keys gland [t, offset (m along connector +Y, 0 = seated),
    angle (rad about connector +Y, 0 = modelled), ease into the key]); the orange rotation arrow shows the turning."""
    F, G = S.FEMALE, S.GLAND
    HOOD = CX.HOOD["name"]; y0 = CX.HOOD["y_open"]; ax, az = CX.HOOD["axis_x"], CX.HOOD["axis_z"]
    mm = lambda v: round(float(v) * M_, 6)
    frame = [0, 0, 1, mm(ax), 0, -1, 0, mm(y0), 1, 0, 0, mm(az), 0, 0, 0, 1]          # row-major: connector frame -> model frame
    to_model = lambda yc, rise: np.array([ax, y0 - yc + rise, az]) + T_W                 # a point on the connector axis (mm)
    gp = gland_plan()
    # ---- v4.5: the M25 cable gland body into the entry (connector at its approach pose under the hood)
    tg = s.t + 0.2
    s.cue("Screw the M25 cable gland body", tg - 0.3)
    s._shot(tg - 0.2, to_model(gp["seat"] - 15.0, F.approach), radius=88, kind="detail", preferred=(-0.85, -0.35, 0.6))
    a0 = 2 * math.pi * gp["turns"]
    t_eng = tg + G.hold + G.approach; t_seat = t_eng + gp["turns"] * G.s_per_turn
    gl = [[round(tg - 0.3, 3), mm(gp["travel"]), a0, 0], [round(tg + G.hold, 3), mm(gp["travel"]), a0, 0],
          [round(t_eng, 3), mm(gp["thread"]), a0, 1], [round(t_seat, 3), 0.0, 0.0, 0]]          # straight in (eased), then turning (linear)
    s._shot(t_eng - 0.3, to_model(gp["seat"], F.approach), radius=62, kind="detail", preferred=(-0.85, -0.45, 0.55))
    s.fx.append(dict(type="spinArrow", centre=list(map(float, to_model(gp["hex_y"], F.approach))), axis=[0.0, -1.0, 0.0], sense=S.SPIN_ARROW.sense,
                     radius=float(gp["r_max"] + G.arrow_margin), t=[round(t_eng, 3), round(t_seat, 3)], turns=gp["turns"]))
    s.gland_plan = dict(gp, t=[tg - 0.3, tg + G.hold, t_eng, t_seat])
    # ---- the connector brought up, pushed on, lever closed (v4.1) — once the gland is seated and its sentence has been spoken
    t0 = max(t_seat + G.seat_hold + 0.3, tg - 0.3 + G.words + S.STEP.speech_tail)
    s.cue("Then mate the female connector", t0 - 0.3)
    c = np.array([ax, y0 - 30.0, az]) + T_W
    s._shot(t0 - 0.2, c, radius=95, kind="detail", preferred=(-0.85, -0.12, 0.6))
    keys = [[round(tg - 0.3, 3), F.approach], [round(t0, 3), F.approach], [round(t0 + 1.4, 3), F.align], [round(t0 + 2.2, 3), 0.0]]
    a = math.radians(F.lever_open_deg)
    lev = [[round(tg - 0.3, 3), a], [round(t0 + 2.4, 3), a], [round(t0 + 3.2, 3), 0.0]]
    s.fx.append(dict(_si=True, type="coupler", attach=U.ids[HOOD], kit=True, keys=[[k_[0], mm(k_[1])] for k_ in keys], lever=lev, gland=gl,
                     model="mhv-06-lg25", frame=frame, label="female ILME connector MHV 06 LG25 (supplied STEP model) with the M25 cable gland body"))
    s._shot(t0 + 2.3, c, radius=80, kind="detail", preferred=(-0.85, 0.1, 0.6))
    s.t = t0 + 3.2 + 0.3 + 1.5                                       # its sentence is spoken before the WARNING label
    return s


def female_connector_checks(s, U):
    """v4.1: the supplied female connector at its mated pose against the hood (unit CAD): the housing 0.3 mm below the mating face
    (the two mating faces touch), and the lever at its locked pose — maximum penetration in mm via sampled surface points inside the
    hood's closed envelope. Recorded as step checks; returns short descriptions for the flag."""
    import trimesh
    Z = np.load(Path(__file__).resolve().parent / "cache" / "connector_female.npz")
    HOOD = CX.HOOD["name"]; ax, y0, az = CX.HOOD["axis_x"], CX.HOOD["y_open"], CX.HOOD["axis_z"]
    R = np.array([[0, 0, 1.0], [0, -1.0, 0], [1.0, 0, 0]]); T = np.array([ax, y0, az])
    hood = U.world.mesh[HOOD]
    hull = hood.convex_hull
    out = {}
    for part, off in (("body", -0.3), ("lever", 0.0)):
        m = trimesh.Trimesh(Z[f"{part}_V"], Z[f"{part}_F"], process=False)
        P, _ = trimesh.sample.sample_surface_even(m, 60000, seed=1)
        W = P @ R.T + T + (0, off, 0)
        inside = hull.contains(W)
        depth = 0.0
        if inside.any():
            d = trimesh.proximity.signed_distance(hood, W[inside])
            depth = float(max(0.0, d.max()))
        clear = depth < 0.05
        s.checks.append(dict(what=f"female connector {part} vs hood (mated{', 0.3 mm gap' if off else ', locked'})", samples=int(len(W)),
                             clear=clear, collisions={} if clear else {HOOD: round(depth, 2)}))
        out[part] = "clear" if clear else f"{depth:.1f} mm into the hood wall (sampled)"
    # v4.2: the M25 gland screwed into the female hood's entry (connector frame): its thread in the Ø25 bore, its seat on the boss —
    # sampled points of the gland against the female hood's own surface (deeper than 0.1 mm inside = an intersection)
    G = trimesh.Trimesh(Z["gland_V"], Z["gland_F"], process=False); B = trimesh.Trimesh(Z["body_V"], Z["body_F"], process=False)
    P, _ = trimesh.sample.sample_surface_even(G, 20000, seed=2)
    near = P[np.linalg.norm(P - (0.0, 58.0, 0.0), axis=1) < 30.0]
    depth = float(max(0.0, trimesh.proximity.signed_distance(B, near).max())) if len(near) else 0.0
    clear = depth < 0.1
    s.checks.append(dict(what="M25 cable gland vs female connector hood (screwed into the M25 entry)", samples=int(len(near)), clear=clear,
                         collisions={} if clear else {"ILME MHV 06 LG25": round(depth, 2)}))
    out["gland"] = "clear (thread in the Ø25 bore, seat on the Ø36 boss)" if clear else f"{depth:.1f} mm into the hood (sampled)"
    # v4.5: the screw-in path — the gland body at 24 poses from its start (thread tip 8 mm out) to seated, turned as it advances:
    # sampled points of the gland against the connector body (deeper than 0.1 mm inside = an intersection; the seat touches last)
    gp = getattr(s, "gland_plan", None) or gland_plan()
    P2, _ = trimesh.sample.sample_surface_even(G, 12000, seed=3)
    worst, poses = 0.0, 24
    for k in range(poses):
        d = gp["travel"] * (1.0 - k / (poses - 1))
        ang = 2 * math.pi * gp["turns"] * min(1.0, d / gp["thread"]) if d <= gp["thread"] else 2 * math.pi * gp["turns"]
        c_, s_ = math.cos(ang), math.sin(ang)
        Q = np.c_[c_ * P2[:, 0] + s_ * P2[:, 2], P2[:, 1] + d, -s_ * P2[:, 0] + c_ * P2[:, 2]]
        nq = Q[np.linalg.norm(Q - (0.0, 58.0, 0.0), axis=1) < 30.0]
        if len(nq): worst = max(worst, float(max(0.0, trimesh.proximity.signed_distance(B, nq).max())))
    clear2 = worst < 0.1
    s.checks.append(dict(what=f"M25 cable gland body screwed into the female connector's M25 entry (path: {poses} poses, {gp['turns']:.2f} turns over "
                              f"{gp['thread']:.2f} mm)", samples=int(len(P2) * poses), clear=clear2,
                         collisions={} if clear2 else {"ILME MHV 06 LG25": round(worst, 2)}))
    out["gland_path"] = "clear" if clear2 else f"{worst:.1f} mm into the connector body (sampled)"
    return out


# v4.3 (Aeroex engineering): the gland of the motor-cable connector hood is an M25 cable gland (the supplied model, named M20 in
# TMAV-06-L25_M20-Gland_Assembly.stp, is scaled 25/20 about its seat by scale_gland.py) — corrected names in the published model,
# BOM, labels, hardware and narration; the CAD names stay in each node's cadSource. Body and nut are one gland.
CAD_RENAME = {"M20 Cable Gland Body": "M25 Cable Gland Body", "M20 Cable Gland Nut": "M25 Cable Gland Nut"}

CAULK_R = S.CAULK_INSPECT.tube_r


def caulk_points(U):
    """v4.1 step 1: the caulked joints inside the main body, read on CaulkingTopEdges_UnitBodyAssembly (seen from above, into the
    open top) and fitted to the CAD (camera pose solved from the top rim corners of that picture; every marked line falls within a
    few pixels of these edges): A = the top edge of the Filter Base angle frame where it meets the Unit Body all round — left side
    wall, front panel, back panel and right side wall (the fourth side is hidden in the reference view; same joint, engineering
    2026-12) — and B = the gauge box enclosure's joints on the front panel and the left side wall. v4.2 (caulkingEdgesMissing):
    ALL SIX joints of the gauge box with the two walls — on the side wall its top edge, its vertical edge at the back and its bottom
    edge; on the front panel its top edge, its vertical edge and its bottom edge (the three marked in red were missing) — one closed
    loop round the box. Tube centres sit CAULK_R in the inside corner. v4.2: every joint is drawn ONCE (Step.caulk_inspect): the four
    Filter Base edges one after the other in ONE overview from above (no camera move between them), then the gauge box loop in a
    close-up that sweeps from above the box (top edges, vertical edges) to below it (bottom edges), then the criteria on the overview
    with every joint still lit."""
    fb = U.world.mesh["Filter Base"].vertices
    y = float(fb[:, 1].max()) + CAULK_R                                  # top of the Filter Base angle frame (horizontal leg)
    zl = float(fb[:, 2].min()) + CAULK_R; zr = float(fb[:, 2].max()) - CAULK_R      # left / right side walls (inner faces)
    xb = float(fb[:, 0].min()) + CAULK_R; xf = float(fb[:, 0].max()) - CAULK_R      # back panel / front panel (inner faces)
    left, right = [((xb, y, zl), (xf, y, zl))], [((xf, y, zr), (xb, y, zr))]
    front, back = [((xf, y, zl), (xf, y, zr))], [((xb, y, zr), (xb, y, zl))]
    gb = np.asarray(U.A["Gauge Box Enclosure"]["bbox"], float)               # [x0 y0 z0 x1 y1 z1] mm, in the front-left corner
    gxf = float(gb[3]) - CAULK_R; gzl = float(gb[2]) + CAULK_R + 0.5         # front panel / side wall faces it is joined to
    gxb = float(gb[0]) - CAULK_R                                             # v4.2: behind its back face (on the side wall)
    gy = float(gb[4]) + CAULK_R; gyb = float(gb[1]) - CAULK_R; gz = float(gb[5]) + CAULK_R   # above its top / below its bottom
    gauge_top = [((gxb, gy, gzl), (gxf, gy, gzl)),                        # top edge on the side wall
                 ((gxf, gy, gzl), (gxf, gy, gz)),                         # top edge on the front panel
                 ((gxf, gy, gz), (gxf, gyb, gz))]                         # vertical edge on the front panel
    gauge_low = [((gxf, gyb, gz), (gxf, gyb, gzl)),                       # v4.2: bottom edge on the front panel
                 ((gxf, gyb, gzl), (gxb, gyb, gzl)),                      # v4.2: bottom edge on the side wall
                 ((gxb, gyb, gzl), (gxb, gy, gzl))]                       # v4.2: vertical edge on the side wall (back of the box)
    # v4.3 (newCaulking1-4): the joints of the filter section, read on the four supplied pictures and fitted to the CAD (camera poses
    # solved from the bottom rim corners of newCaulking3 / newCaulking4, rms 3-4 px; every marked line within a few pixels of these
    # edges): the Filter Element Track's top edges (newCaulking2, 4) and bottom edges (newCaulking1, 3, 4) against the Track Mount Leg
    # webs on both side walls and against the back panel, the Bellmouth Support Track's bottom edges (newCaulking3, 4) on the same
    # three walls, and the Track Mount Leg along each side wall (newCaulking3, 4: the inside corner under the leg's shelf, where its
    # outer plate lies against the side wall) — 11 joints
    ft, bt = U.world.mesh["Filter Element Track"].vertices, U.world.mesh["Bellmouth Support Track"].vertices
    lg, bpv = U.world.mesh["Track Mount Leg (1)"].vertices, U.world.mesh["Back Panel"].vertices
    web = float(lg[(lg[:, 1] > -250) & (lg[:, 1] < -200), 2].min())          # leg web inner face (z, right side; mirrored left)
    plate = float(lg[lg[:, 1] < -295, 2].min())                              # leg outer plate inner face (against the side wall)
    shelf = float(lg[(lg[:, 2] > web + 1) & (lg[:, 2] < plate - 0.5) & (lg[:, 1] > -288), 1].min())  # underside of the leg's shelf
    xs, ns = np.unique(np.round(bpv[(bpv[:, 0] < -370) & (bpv[:, 0] > bpv[:, 0].min() + 0.3), 0], 1), return_counts=True)
    bpx = float(xs[ns.argmax()])                                             # back panel inner face (most vertices: the sheet's holes)
    assert abs(web - 175.2) < 0.3 and abs(plate - 187.8) < 0.3 and abs(shelf + 283.8) < 0.3 and abs(bpx + 377.9) < 0.3, (web, plate, shelf, bpx)
    r = CAULK_R; xbk = bpx + r
    ftop = float(ft[:, 1].max()) + r; fbot = float(ft[:, 1].min()) - r; fx1 = float(ft[:, 0].max())    # above the top / below the bottom
    bbot = float(bt[:, 1].min()) - r; bx1 = float(bt[:, 0].max()) - r                                   # below the bellmouth track
    zw = web - r; zp = plate - r; yl = shelf - r; lx1 = float(lg[:, 0].max()) - r
    run = lambda y, z, x1: ((xbk, y, z), (x1, y, z))                         # along a side wall, from the back panel to the front
    across = lambda y: ((xbk, y, zw), (xbk, y, -zw))                         # along the back panel, right to left
    track_top = [((fx1, ftop, -zw), (xbk, ftop, -zw)), across(ftop)[::-1], run(ftop, zw, fx1)]  # left wall, back panel, right wall
    below_right = [(run(bbot, zw, bx1)[1], run(bbot, zw, bx1)[0]), across(bbot),               # bellmouth support track
                   (run(fbot, zw, fx1)[1], run(fbot, zw, fx1)[0]), across(fbot),               # filter element track, bottom
                   (run(yl, zp, lx1)[1], run(yl, zp, lx1)[0])]                                  # track mount leg (1)
    below_left = [run(bbot, -zw, bx1), run(fbot, -zw, fx1), run(yl, -zp, lx1)]
    w = CAULK_WORDS
    ov = dict(target=(-189.0, 110.0, 0.0), dir=CAULK_OVERVIEW_DIR, radius=CAULK_OVERVIEW_R)   # all four edges in one view
    gc = (-27.0, -32.0, -136.0)                                                       # the gauge box, from inside the unit
    pts = [dict(view=ov, seams=[], cue="Next, check the caulking inside", words=w[0]),
           dict(view=None, seams=left, cue="Along the left side wall", words=w[1]),
           dict(view=None, seams=front, cue="Along the front panel", words=w[2]),
           dict(view=None, seams=right, cue="Along the right side wall", words=w[3]),
           dict(view=None, seams=back, cue="Along the back panel", words=w[4]),
           dict(view=dict(target=gc, dir=(-0.75, 0.35, 0.55), radius=70.0), seams=gauge_top, cue="Around the gauge box", words=w[5],
                then=dict(view=dict(target=gc, dir=(-0.70, -0.45, 0.55), radius=70.0), seams=gauge_low)),
           # v4.3: the filter section — through the filter opening in the front panel (the track's top edges), then from below on
           # each side (newCaulking4 / newCaulking3 directions: bellmouth support track, track bottom edges, track mount leg)
           dict(view=CAULK_SECTION_VIEW, seams=track_top, cue="In the filter section", words=w[6]),
           dict(view=CAULK_BELOW_RIGHT, seams=below_right, cue="From below", words=w[7]),
           dict(view=CAULK_BELOW_LEFT, seams=below_left, cue="Then the same joints", words=w[8]),
           dict(view=ov, seams=[], cue="Every caulked joint", words=w[9])]
    return pts


CAULK_OVERVIEW_DIR = (-0.12, 0.99, 0.0)          # v4.2: from above, the camera over the open top — every inner corner in view
CAULK_OVERVIEW_R = 205.0
# v4.3: the filter section views — through the filter opening in the front panel, slightly above the track (newCaulking2), and from
# below through the open bottom toward each side wall (directions of the fitted newCaulking4 / newCaulking3 cameras)
CAULK_SECTION_VIEW = dict(target=(-200.0, -205.0, 0.0), dir=(1.0, 0.14, 0.0), radius=170.0)
CAULK_BELOW_RIGHT = dict(target=(-200.0, -225.0, 70.0), dir=(0.68, -0.57, -0.46), radius=185.0)
CAULK_BELOW_LEFT = dict(target=(-200.0, -225.0, -70.0), dir=(0.50, -0.65, 0.57), radius=185.0)
# v4.0 / v4.1 / v4.2: the caulking sentences of step 1 (criteria exactly as supplied: smooth and properly applied, dry, free of scalps
# and visible irregularities, continuous and covering the required edges — no other criterion); v4.2 order: the four Filter Base
# edges on the overview, then the gauge box (all six joints), then the criteria
CAULK_SPEECH = (
    "Next, check the caulking inside the unit: along the top edges of the filter base, around the gauge box, and in the filter section.",
    "Along the left side wall.",
    "Along the front panel.",
    "Along the right side wall.",
    "Along the back panel.",
    "Around the gauge box, along its top, vertical and bottom edges on the front panel and the side wall.",
    "In the filter section, along the top edges of the filter element track, on both side walls and the back panel.",
    "From below, along the bottom edges of the bellmouth support track and the filter element track, and along the track mount leg, on the right side wall and the back panel.",
    "Then the same joints on the left side wall.",
    "Every caulked joint must be smooth and properly applied, dry, free of scalps and visible irregularities, and continuous over the whole required edge.")
# their spoken lengths (s), measured on the Kokoro Heart recording at the narration speed (manifest cueStarts, as INSPECT_FACES):
# the camera stays on each inspection point until its sentence has been spoken
CAULK_WORDS = (8.04, 1.51, 1.37, 1.56, 1.34, 5.95, 6.87, 10.0, 2.12, 9.67)
CAULK_KEEP = ("Unit Body", "Filter Base", "Impeller Bracket Support", "Impeller Bracket Support (1)", "Gauge Box Enclosure", "Gauge Mounting Panel",
              "Filter Element Track", "Bellmouth Support Track", "Track Mount Leg", "Track Mount Leg (1)")   # v4.3: the filter section


def define(U):
    body = U.group("MAIN BODY")
    imp = U.group("Impeller")
    wheel = [n for n in imp if n.startswith(("Impeller Blade", "Impeller Shroud", "Impeller Back Plate"))]
    motor_side = [n for n in imp if n not in wheel]
    nuts_base = U.group("Nuts_Base")
    mb_hw = U.group("Hardware_M_mountingBracket")
    washers = [n for n in mb_hw if "Washer" in n]
    motor_bolts = [n for n in mb_hw if "Bolt" in n]
    bm_screws = list(CX.BM_SCREWS)                                 # v2.5: the step-21 machine screw model (cad_extras.BM_SCREWS)
    guard_screws = list(CX.GUARD_SCREWS)                           # v2.6: impeller guard corner screws (same model)
    door_hw = U.group("HardwareDoor_Filters")
    door_bolts = sorted(n for n in door_hw if "Bolt" in n and "Washer" not in n); door_washers = sorted(n for n in door_hw if "Washer" in n)
    fcb_hw = U.group("FilterClampBoltBracket_Hardware")
    fcb_brackets = [n for n in fcb_hw if "Bracket" in n]; fcb_screws = [n for n in fcb_hw if "Screw" in n]
    top = [n for n, p in U.A.items() if p["group"] is None]
    brk_bolts = ["Hex Flange Bolt", "Hex Flange Bolt (1)", "Hex Flange Bolt (2)", "Hex Flange Bolt (5)"]
    brk_clips = ["Clip Nut (13)", "Clip Nut (14)", "Clip Nut (16)", "Clip Nut (17)"]
    plate_screws = sorted(n for n in top if n.startswith("Self-Tapping"))
    door_clips = ["Clip Nut (12)", "Clip Nut (5)"]
    door_clips_low = ["Clip Nut", "Clip Nut (1)"]                 # v2.3: pre-installed with the main body (engineering)
    gauge_screws = ["Pan Head Machine Screw (12)", "Pan Head Machine Screw (6)"]
    rivets = sorted(n for n in top if n.startswith("Closed-End Rivet"))
    tag_rivets = list(CX.TAG_RIVETS)                                 # v2.4: the data tag is riveted (engineering)
    by_contact = lambda pair: [r for r in rivets if set(pair) <= set(U.A[r].get("contacts", []))]
    door_rivets = by_contact(("Access Door", "Door Frame"))
    back_rivets = by_contact(("Back Panel", "Unit Body")) + by_contact(("Back Panel", "Filter Base"))
    fb_rivets = [r for r in by_contact(("Filter Base", "Unit Body")) if r not in back_rivets]
    leg_rivets = by_contact(("Track Mount Leg", "Unit Body")) + by_contact(("Track Mount Leg (1)", "Unit Body"))
    gauge_rivets = by_contact(("Gauge Box Enclosure", "Unit Body"))
    pre_rivets = [f"Closed-End Rivet ({k})" for k in (22, 23, 35, 24, 39, 37, 26, 27, 25, 36)]
    assert all(r in rivets for r in pre_rivets), "pre-installed rivet missing from the CAD"
    back_rivets = [r for r in back_rivets if r not in pre_rivets]
    used_rivets = set(pre_rivets + door_rivets + back_rivets + fb_rivets + leg_rivets + gauge_rivets)
    assert used_rivets == set(rivets), f"rivets not assigned: {sorted(set(rivets) - used_rivets)}"
    # v2.2: delivered with the main body (their install steps are removed): visible from step 1, no motion
    delivered = back_rivets + fb_rivets + leg_rivets + gauge_rivets  # v2.4: the gauge box rivets also come with the main body
    body_now = [n for n in body if n not in door_clips_low + ["Gauge Box Cover"]]
    door = ["Door Frame", "Access Door"] + door_rivets               # v2.2: door rivets already set (door sub-assembly)

    fbf = U.group("HepaFilter")
    for n, off in CLAMP_LOOSE.items(): U.loose[n] = off                  # v2.5: packed with the filter, never fitted (storage photograph)
    U.labels.update({"HepaFilter": "Fibre Bed Filter", CONNECTOR: CONNECTOR})
    for w in door_washers: U.labels[w] = "Bonded Sealed Washer"
    for b_ in bm_screws: U.labels[b_] = "Sheet Metal Screw"                    # v2.9 terminology (CAD Self-Tapping Pan Head Screw)
    for g_ in guard_screws: U.labels[g_] = "Impeller Guard Sheet Metal Screw"
    for p_ in plate_screws: U.labels[p_] = "Self-Tapping Sheet Metal Screw"     # v2.9: step 21, pan head (CAD name unchanged)

    P1, P2, P3, P4, P5, P6, P7, P8, P9 = (
        "Main body preparation", "Clip nuts and cable entry", "Motor, impeller and motor cable",
        "Impeller protection and bellmouth", "Mechanical filters and filter cover", "Exterior identification and filter clamping",
        "Cable and pressure gauge", "Fibre bed filter and electrical verification", "Final check and storage")   # v2.5

    # ---------------------------------------------------------------- PHASE 1
    s = U.step(phase=1, phaseTitle=P1, title="Inspect the main body",
               text="Inspect the fully assembled, painted main body from every side: every bend straight, square and free of cracks or "
                    "dents, every rivet seated flat and tight, every face closed and the paint complete. All closed-end rivets of the main "
                    "body (gauge box included) and the two lower clip nuts of the filter opening are already installed. "
                    "Then check the caulking inside the unit along the highlighted joints: the top edges of the filter base along both side "
                    "walls, the front panel and the back panel, the gauge box joints on the front panel and the side wall (its top, vertical and "
                    "bottom edges), and in the filter section the top and bottom edges of the filter element track and the bottom edges of the "
                    "bellmouth support track on both side walls and the back panel, and the track mount legs along both side walls. Every caulked "
                    "joint must be smooth and properly applied, dry, free of scalps and visible irregularities, and continuous over the whole "
                    "required edge.",
               speech="Inspect the main body from every side. "
                      "On each side, check that the bends are straight and undamaged, and that every rivet is seated flat and tight. "
                      "At the back, check the back panel rivets along both edges. "
                      "Then the other side, the same way. "
                      "At the front, check the corner bends, the bottom bend and the gauge box rivets. " + " ".join(CAULK_SPEECH),
               camera=dict(dir=[1, 0.5, 0.85], wide=True))
    s.rate = S.STEP1.rate                                            # v4.2: played at twice the speed, narration in sync
    s.show(body_now + pre_rivets + delivered + door_clips_low)
    s.hw(pre_rivets + back_rivets + fb_rivets + leg_rivets + gauge_rivets, "main body — installed with the main body")
    s.hw(door_clips_low, "lower door flange — installed with the main body")
    # v2.6: inspection orbit — side, back, other side, front: the camera stops at each face while the voice says what to check
    # there; its bends (bend lines found in the CAD meshes) and its rivets are highlighted in orange
    # v4.2: the opening sentence is spoken in real time — the first face's cue lands where the recording can reach it
    # (INSPECT_START + the camera's arrival lead at rate 1; at 2x the glide is twice as fast in real time, so it starts later)
    s.t = max(INSPECT_START, (INSPECT_START + S.INSPECT.move - S.INSPECT.cue_before) * s.rate - (S.INSPECT.move - S.INSPECT.cue_before))
    view0, faces, _ = inspection_faces(U, [r for r in pre_rivets + delivered if r.startswith("Closed-End Rivet")])
    s.inspect(view0, faces, view0)
    # v4.0 / v4.1: then the caulking inside the unit (CaulkingTopEdges_UnitBodyAssembly): inspection points with the joints lit
    s.caulk_inspect(caulk_points(U), CAULK_KEEP, view0)
    s.focus = ["Unit Body", "Back Panel"]
    s.flag("Inspection (engineering v2.6): bends = the bend lines of the Unit Body and Back Panel sheet metal found in the CAD meshes "
           "(non-planar strips >= 40 mm), rivets = the 38 closed-end rivets installed with the main body; no acceptance criteria "
           "(bend angle tolerance, rivet pull-through) were supplied — visual check only")
    s.flag("v4.1 (engineering): caulking inspection inside the main body — joints marked on CaulkingTopEdges_UnitBodyAssembly and fitted "
           "to the CAD: the top edge of the Filter Base angle frame against the Unit Body all round (side walls, front and back panel; the "
           "right-hand side is hidden in that view and included as the same joint) and the gauge box enclosure's joints on the front panel "
           "and the side wall; criteria as supplied (smooth and properly applied, dry, free of scalps and visible irregularities, continuous "
           "over the required edge) — bead size and sealant not specified")
    s.flag("v4.2 (engineering, caulkingEdgesMissing): all six joints of the gauge box enclosure with the side wall and the front panel "
           "(top, vertical and bottom edge on each wall — the vertical edge at the back of the box and both bottom edges were missing); "
           "every joint drawn once (no repeated highlight), the four Filter Base edges in one overview from above, the gauge box in one "
           "close-up sweeping from above to below it; step 1 plays at twice the speed (Step.rate 2), the narration at its normal speed "
           "in sync")
    s.flag("v4.3 (engineering, newCaulking1-4): 11 more caulked joints in the filter section, read on the four supplied pictures and "
           "fitted to the CAD (camera poses solved from the bottom rim corners, every marked line within a few pixels of a CAD edge): the "
           "Filter Element Track's top and bottom edges and the Bellmouth Support Track's bottom edges against both Track Mount Leg webs and "
           "the back panel, and each Track Mount Leg along its side wall — drawn as marked, in the inside corner under the leg's shelf where "
           "its outer plate lies against the side wall (the leg-to-wall seam itself is above the shelf, not visible); the track top edges "
           "seen through the filter opening, the rest from below on each side")

    # ---------------------------------------------------------------- PHASE 2
    # v3.1 (engineering): every clip nut of the unit is installed in this one step, before the rest of the assembly — the
    # 8 base-flange nuts (v3.0 step 2), the 4 impeller-bracket-support nuts (v3.0 step 11) and the 2 upper door nuts (v3.0
    # step 24). Same parts, same slide-on directions and collision checks; one location after the other, each with its own
    # view (base from below, bracket supports in x-ray, upper door flange from the front).
    CLIP_LOC = (("base", nuts_base, (0.55, -0.75, 0.55)), ("supports", brk_clips, (0.85, 1.0, 0.75)), ("door", door_clips, (1.0, 0.3, 0.55)))
    # voice and picture in step (standards F1): step times at which the narration reaches the bracket-support and door sentences,
    # and its end — measured on the Kokoro Heart recording at the narration speed (tools/narration, manifest cueStarts + 0.15 s)
    CLIP_SPEECH = dict(supports=15.0, door=21.0, end=35.4)
    s = U.step(phase=2, phaseTitle=P2, title="Install the clip nuts",
               text="Install all 14 clip nuts now, before the rest of the assembly. "
                    "Base flange (8): from below, push each clip nut straight up onto the bottom edge of the base flange at its mounting hole, "
                    "threaded side facing out, until it snaps into the hole. "
                    "Impeller bracket supports (4): press a clip nut onto each of the four support holes, two on each support. "
                    "Upper door flange (2): press a clip nut onto each of the two upper door bolt holes, threaded side facing out (the two lower "
                    "ones come installed with the main body). " + CLIP_CHECK,
               speech="Install all fourteen clip nuts now, before the rest of the assembly. "
                      "From below, push the eight base clip nuts straight up onto the bottom edge of the base flange, one at each mounting hole, until each snaps in. "
                      "Next, press four clip nuts onto the two impeller bracket supports, two on each support. "
                      "Last, press two clip nuts onto the upper door flange, at the two upper door bolt holes. The two lower ones are already installed. "
                      + CLIP_CHECK_SPEECH,
               camera=dict(dir=list(CLIP_LOC[0][2]), underside=True))
    dup = {"Clip Nut (12)": "Clip Nut (6)", "Clip Nut (5)": "Clip Nut (7)"}     # duplicated in the CAD (flagged)
    centre = lambda names: np.mean([U.A[n]["head"] for n in names], axis=0)
    for loc, names, view in CLIP_LOC:
        s.camera["dir"] = list(view)                                 # the preferred view of this location (shots below)
        s.camera["xray"] = loc == "supports"                         # inside the unit: the rest is ghosted (window below)
        if loc == "supports":
            s.t = max(s.t + 0.3, CLIP_SPEECH["supports"]); s.camera["xrayFrom"] = round(s.t, 3)
            s.cue("Next, press four", s.t)
            s._shot(s.t, centre(names), radius=260, kind="wide", preferred=view)
            s.wait(1.1)
            for n in names: s.fastener(n, "clip", dur=0.8, **clip_dir(U, n))
            s.wait(0.8); s.camera["xrayUntil"] = round(s.t, 3)
        elif loc == "door":
            s.t = max(s.t + 0.3, CLIP_SPEECH["door"])
            s.cue("Last, press two", s.t)
            s._shot(s.t, centre(names), radius=260, kind="wide", preferred=view)
            s.wait(1.1)
            for n in names: s.fastener(n, "clip", dur=0.9, allow={dup[n]}, **clip_dir(U, n, prefer=FRONT, allow={dup[n]}))
            s.wait(1.0)
        else:
            for k, n in enumerate(sorted(names, key=lambda n: math.atan2(U.A[n]["centre"][2], U.A[n]["centre"][0] + 189))):
                s.fastener(n, "clip", slide=(0, -1, 0), travel=40.0, dur=1.1 if k < 2 else 0.8)
            s.wait(1.2)
    s.camera.update(dir=list(CLIP_LOC[0][2]), xray=True)            # x-ray only inside the window (xrayFrom … xrayUntil)
    # the finished clip nuts stay in view while the check is spoken (the whole unit, from the front three-quarter view)
    allc = nuts_base + brk_clips + door_clips
    s._shot(s.t + 0.2, centre(allc), radius=float(np.ptp(np.array([U.A[n]["head"] for n in allc]), axis=0).max()) * 0.62, kind="wide", preferred=(1.0, 0.45, 0.85))
    s.t = max(s.t, CLIP_SPEECH["end"] - S.STEP.end_hold - S.CAMERA.result_at)
    # v4.0: the 14 clip nuts are ONE hardware item of the step (total quantity, one line): the locations are named in its text
    s.hw(nuts_base + brk_clips + door_clips, "all 14 together: base flange 8, impeller bracket supports 4, upper door flange 2")
    s.focus = nuts_base + brk_clips + door_clips
    s.flag("v3.1 (engineering): the clip nuts of v3.0 steps 2 (base flange, 8), 11 (impeller bracket supports, 4) and 24 (upper door "
           "flange, 2) are installed together in this step, before the rest of the assembly — same parts, slide-on directions and checks")
    s.flag("Clip Nut (12) / (5) overlap Clip Nut (6) / (7) of the main body at the same holes (duplicate in the CAD) — both are shown")
    s.flag("Clip Nut and Clip Nut (1) (lower door flange) are installed with the main body (engineering v2.3): shown from step 1, not animated")

    LC = ["NPTA12_L_body_with_seal", "NPTA12_o_ring", "NPTA12_sealing_nut"]
    s = U.step(phase=2, phaseTitle=P2, title="Seal and fit the L-connector",
               text="Hold the black L-connector (O-ring and sealing nut fitted) outside the back panel. With the caulking gun, apply HT200 sealant around its thread, behind the O-ring — not in the hole. Push it through the cable entry hole, outlet pointing down, and leave the sealing nut loose.",
               speech="Hold the L-connector outside the back panel, with its O-ring and sealing nut fitted. With the caulking gun, apply H T two hundred sealant around its thread, behind the O-ring, not in the hole. Push it through the cable entry hole, outlet pointing down, and leave the sealing nut loose.",
               camera=dict(dir=[-0.3, 0.3, 1.0]))                   # v2.4: lateral view on the thread and the sealant
    L_OFF = np.array([-130.0, 0.0, 0.0])
    s.stage(LC, offset=L_OFF, approach=(-60, 0, 90), dur=1.4, label="L-connector held outside the back panel")
    Tq = s._group_pose(LC, L_OFF, None)[:2]
    face_x = U.A["Back Panel"]["bbox"][0]
    s.bead_helix(p0=(face_x + 1.8, 43.701, 0.0), axis=(1, 0, 0), radius=10.7, length=7.0, turns=1.3, dur=3.6, bead_d=S.SEALANT.ht200_d,
                 label="HT200 on the L-connector thread", colour=S.SEALANT.ht200, sealant=S.SEALANT.ht200,
                 product="Caulking dispenser with WEICON Flex 310 M HT 200 (grey MS-polymer sealant, silicone-free)",
                 attach="NPTA12_L_body_with_seal", xform=Tq, start=(0, 1, 0), shot=((face_x + 5, 43.7, 0.0), 80, (1, 0, 0)))
    s.place(LC, path=[L_OFF], dur=1.8, final_allow={"Back Panel"}, label="L-connector through the cable entry hole")
    s.hw(LC, "back panel, cable entry")
    s.flag("HT200 is taken as WEICON Flex 310 M HT 200 (grey, silicone-free MS polymer); applied round the L-connector thread as the work "
           "instruction says (grey caulking to the thread) — bead size not specified: 3 mm, 1.3 turns behind the O-ring")
    s.flag("The O-ring and the sealing nut come fitted on the L-connector body (supplied configuration): no separate O-ring operation (engineering v2.3). "
           "Thread designation, sealing range and tightening torque are not in the CAD")

    s = U.step(phase=2, phaseTitle=P2, title="Tighten the L-connector locknut",
               text="From inside the unit, run the locknut onto the L-connector thread by hand until it seats against the back panel, then tighten it with the socket wrench (ratchet) while the L-connector outlet stays pointing down.",
               speech="From inside the unit, run the locknut onto the L-connector thread by hand until it seats. Then tighten it with the socket wrench, keeping the outlet pointing down.",
               camera=dict(dir=[-0.85, 0.45, 0.6], xray=True))
    n = "NPTA12_locknut"
    s.fastener(n, "nut", side=FRONT, gap=30, engage=3.0, hand_turns=2)
    s.drive_with_hand(n, turns=1, dur=0.8)
    s.ratchet(n, side=(1, 0, 0), total_deg=120)
    s.hw([n], "inside the back panel, on the L-connector thread")

    # ---------------------------------------------------------------- PHASE 3 — motorized impeller into its bracket (worktable)
    # v2.3 (engineering): the drive motor comes fitted to the impeller wheel by the manufacturer (TMK 250-2-34 motorized
    # impeller): it is NOT assembled here. It stands on a worktable beside the unit; Motor Mounting Bracket-1 is set
    # on it and bolted (torque wrench), marked, labelled (rotation arrow) and the motor cable is tied to the bracket
    # tab; then the assembly is lifted into the unit.
    bm = [n for n in imp if n == "Impeller Inlet Bellmouth"]
    motor_only = [n for n in motor_side if n not in bm]
    mot_imp = motor_only + wheel
    bench = ["Motor Mounting Bracket"] + mot_imp + washers + motor_bolts
    TBL = np.array([0.0, 40.0, 600.0])                       # worktable beside the unit (right side seen from the front)
    SHROUD_Y = U.A["Impeller Shroud"]["bbox"][1]             # impeller inlet rim stands on the worktable
    table = worktable(SHROUD_Y + TBL[1], TBL[2])
    ax, az = ARROW_STICKER["centre"]; wy = bracket_web_top(U, ax, az)
    U.bench_begin(bench, offset=TBL)
    s = U.step(phase=3, phaseTitle=P3, title="Set the motorized impeller on the worktable",
               text="The drive motor comes fitted in the impeller by the manufacturer (motorized impeller TMK 250-2-34) — do not take it apart. Set the motorized impeller on the worktable beside the unit, inlet down, motor flange up.",
               speech="The drive motor comes fitted in the impeller by the manufacturer, so do not take it apart. Set the motorized impeller on the worktable beside the unit, inlet down, motor flange up.",
               camera=dict(dir=[0.85, 0.5, 0.75]))
    s.prop(table)
    s.place(mot_imp, path=[(0, 110, 0)], dur=1.8, label="motorized impeller set on the worktable")
    s.focus = mot_imp
    KX = S.BENCH.kit_x
    s.kit(mot_imp, (KX, 120, 0))
    s.flag("The worktable is a presentation element (not part of the unit); its size and height are generic")

    s = U.step(phase=3, phaseTitle=P3, title="Install the motorized impeller in the motor mounting bracket",
               text="Lower Motor Mounting Bracket-1 onto the motor flange with its four centre holes over the four threaded holes of the motor. Place an external tooth lock washer over each hole and start the four M6 motor mounting bolts by hand.",
               speech="Lower the motor mounting bracket onto the motor flange, with its four centre holes over the threaded holes of the motor. Place a lock washer over each hole and start the four motor mounting bolts by hand.",
               camera=dict(dir=[0.75, 1.0, 0.5]))
    s.prop(table)
    s.place(["Motor Mounting Bracket"], path=[(0, 150, 0)], dur=1.8, final_allow=set(motor_only), label="bracket onto the motor flange")
    for n in washers: s.fastener(n, "washer", side=TOP, gap=25, dur=0.7)
    for n in motor_bolts: s.fastener(n, "bolt", dur=0.9)
    s.hw(["Motor Mounting Bracket"], "on the motor flange"); s.hw(washers, "motor mounting holes, under the bolt heads"); s.hw(motor_bolts, "bracket into the drive motor")
    s.kit(["Motor Mounting Bracket"], (KX, 330, 0)); s.kit(washers, (KX, 385, 0)); s.kit(motor_bolts, (KX, 440, 0))
    s.flag("Motor bolts M6 x 1.0 x 12 mm with star lock washers per the work instruction (Mistfit 550 230_460.xlsx); the CAD models hex bolts with external tooth lock washers")

    s = U.step(phase=3, phaseTitle=P3, title="Tighten the motor mounting bolts",
               text="Tighten each motor mounting bolt with the torque wrench to the approved torque specification, one bolt at a time, then check that every bolt is secure and its lock washer is seated.",
               speech="Tighten each motor mounting bolt with the torque wrench to the approved torque specification, one at a time. Then check that every bolt is secure and its lock washer is seated.",
               camera=dict(dir=[0.7, 1.0, 0.45], close=True))
    s.prop(table)
    for n in motor_bolts:
        s.ratchet(n, side=(0, 1, 0), total_deg=90, swing=30, tool="torquewrench", hints=((1, 0, 0), (0, 0, 1), (-1, 0, 0), (0, 0, -1)), depth=3.5,
                  label="Torque wrench (Sketchfab model, CC-BY-4.0 — not a supplied engineering model) + 10 mm deep socket (resized from the supplied 9/16 in model)")
        s.wait(0.25)
    s.hw(motor_bolts, "bracket into the drive motor")
    s.flag("Tightening torque is not specified in the supplied data: the instruction refers to the approved torque specification — engineering to supply the value")

    s = U.step(phase=3, phaseTitle=P3, title="Mark the motor mounting bolts",
               text="After tightening, draw a red tightening mark from each bolt across its lock washer onto the bracket, pointing away from the motor, so that any loosening is visible.",
               speech="After tightening, draw a red mark from each bolt across its lock washer onto the bracket, so any loosening can be seen.",
               camera=dict(dir=[0.6, 1.0, 0.5], close=True))
    s.prop(table)
    mc = np.asarray(U.A["Impeller Drive Motor"]["centre"], float)
    s.mark(motor_bolts, dir_hint=lambda n: (np.asarray(U.A[n]["head"], float) - mc) * (1, 0, 1))   # v2.4: every line radially outward
    s.hw(motor_bolts, "tightening marks")
    s.flag("Tightening marks as in the Marks&Arrow / ImpellerMountingPlate photographs (red line across the bolt and washer onto the bracket)")

    s = U.step(phase=3, phaseTitle=P3, title="Apply the rotation arrow sticker",
               text="Apply the yellow rotation arrow sticker on the bracket next to the motor, on the side opposite the motor cable, arrow pointing in the direction of rotation (counter-clockwise seen from above). Press it flat.",
               speech="Apply the yellow rotation arrow sticker on the bracket next to the motor, on the side opposite the cable, with the arrow pointing in the direction of rotation. Press it flat.",
               camera=dict(dir=[0.35, 1.0, 0.2], close=True))
    s.prop(table)
    s._shot(0.0, np.array([ax, wy, az]) + TBL, radius=200, kind="overview", preferred=(0.35, 1.0, 0.2))
    s._shot(s.t, np.array([ax, wy, az]) + TBL, radius=110, kind="detail", preferred=(0.3, 1.0, 0.15))
    s.sticker("rotation-arrow", "rotation-arrow.png", (ax, wy + 0.15, az), (0, 1, 0), (0, 0, 1), ARROW_STICKER["w"], ARROW_STICKER["h"],
              attach="Motor Mounting Bracket", dur=2.0)
    s._shot(s.t, np.array([ax, wy, az]) + TBL, radius=160, kind="result", preferred=(0.35, 1.0, 0.25))
    s.flag("Rotation arrow sticker: artwork extracted from the Marks&Arrow photograph (extract_labels.py); size 26 x 77 mm and position "
           "(x -112.7, z -2.3 on the bracket web, beside the motor, opposite the cable) measured on that photograph with the four motor bolts as "
           "references (±2 mm); it points in the impeller's rotation sense (counter-clockwise seen from above)")

    s = U.step(phase=3, phaseTitle=P3, title="Tie the motor cable to the bracket tab",
               text="Lay the motor cable from the motor's cable gland along the bracket into the tab of the bracket cut-out. Wrap a small cable tie round the cable and the tab, pull it tight so the cable is held firmly, and cut off the tail of the tie.",
               speech="Lay the motor cable from the motor along the bracket to the tab in the bracket cut-out. Wrap a small cable tie round the cable and the tab, pull it tight, and cut off the tail.",
               camera=dict(dir=[0.15, 1.0, 0.75], close=True))
    s.prop(table)
    bj = bench_jacket(); t0 = s.t
    s.cable("motor cable", bj, S.STRIP.jacket_od, S.STRIP.jacket_colour, "jacket", "motor cable (outer jacket, nine leads inside)",
            grow=[round(t0, 3), round(t0 + 1.6, 3)], rigid=True, attach=dict(node=U.ids["Motor Mounting Bracket"], t=0.0, base=[0.0, 0.0, 0.0]))
    s._shot(t0, TAB + TBL, radius=95, kind="detail", preferred=(0.2, 1.0, 0.6))
    s.t = t0 + 1.9
    tab_pts = [TAB + (-4.0, 4.5, -2.5), TAB + (-4.0, 4.5, 2.5), TAB + (4.0, 4.5, -3.5), TAB + (4.0, 4.5, 3.5)]   # tab section (web plane)
    s.ziptie([TAB], [S.STRIP.jacket_od / 2], tangent=(1, 0, 0), up=(0, 1, 0), extra=tab_pts, label="cable tie: motor cable to the bracket tab",
             attach="Motor Mounting Bracket", head_dir=(0, -1, 0))
    s._shot(s.t, TAB + TBL, radius=150, kind="result", preferred=(0.25, 1.0, 0.7))
    s.flag("Motor cable tie at the bracket tab as in the ZipTie and ElectricalConnection photographs and the work instruction (\"use small tie strap "
           "to secure wire to tab on bracket and cut end of tie strap off\"); tie size not specified — generic 2.5 mm nylon tie")
    U.bench_end()

    s = U.step(phase=3, phaseTitle=P3, title="Install the motor assembly in the unit",
               text="Lift the motor assembly from the worktable and lower it straight down through the filter base opening, impeller first, until the bracket ends rest on the supports over the four clip nuts installed in step 2.",
               speech="Lift the motor assembly from the worktable, and lower it straight down through the filter base opening, impeller first, until the bracket rests on the supports over the four clip nuts.",
               camera=dict(dir=[0.85, 1.0, 0.75], xray=True))
    s.prop(table)
    s.wait(0.6)                                                   # v3.1: the four clip nuts are already on the supports (step 2)
    path, tilt = choose_place(U, bench, [([TBL, TBL + (0, 470, 0), (0, 470, 0)], None), ([TBL, TBL + (0, 520, 0), (0, 520, 0)], None),
                                         ([TBL, TBL + (0, 470, 0), (0, 470, 0), (0, 30, 0)], None)], allow=set(brk_clips))
    s.place(bench, path=path, tilt=tilt, dur=4.2, label="motor assembly lifted from the worktable into the unit",
            final_allow=set(brk_clips) | {"Filter Base", "Impeller Bracket Support", "Impeller Bracket Support (1)"})
    s.focus = bench + brk_clips

    # v2.3 order (engineering): the motor cable is routed before the bracket is fastened
    route, loop, k_tab = jacket_paths()
    Lr = float(np.sum(np.linalg.norm(np.diff(np.asarray(route), axis=0), axis=1)))
    L_tab = float(np.sum(np.linalg.norm(np.diff(np.asarray(route[:k_tab + 1]), axis=0), axis=1)))
    s = U.step(phase=3, phaseTitle=P3, title="Route the motor cable through the L-connector",
               text="From the bracket tab, feed the motor cable (black outer jacket with the nine motor leads inside) down to the L-connector, through its bore and elbow and out of the sealing nut below it, and lay the cable end out behind the unit. Then hand-tighten the sealing nut around the cable.",
               speech="From the bracket tab, feed the motor cable down to the L-connector, through its elbow and out of the sealing nut, and lay the cable end out behind the unit. Then hand-tighten the sealing nut around the cable.",
               camera=dict(dir=[-0.75, 0.45, 0.75], xray=True))
    t0 = s.t; dur = (Lr - L_tab) / S.CABLE.feed_mm_per_s
    s.cable("motor cable", route, S.STRIP.jacket_od, S.STRIP.jacket_colour, "jacket", "motor cable (outer jacket, nine leads inside)",
            grow=[round(t0, 3), round(t0 + dur, 3)], growFrom=round(L_tab / Lr, 4))
    s._shot(t0, (-330, 70, 0), radius=110, kind="wide", axis=(1, 0, 0))
    s._shot(t0 + dur * 0.25, (-385, 30, 0), radius=85, kind="detail", axis=(0, 1, 0))
    s._shot(t0 + dur * 0.6, (-470, -40, 0), radius=190, kind="wide", axis=(1, 0, 0))
    s.t = t0 + dur + 0.3
    check_path(s, "routed", route, S.STRIP.jacket_od / 2 - 0.25, _jacket_allow)
    s._carried("NPTA12_sealing_nut"); s.drive_with_hand("NPTA12_sealing_nut", turns=1, dur=1.0)
    s.focus = ["Impeller Drive Motor"] + L_PARTS
    s.flag(f"Motor cable: outer jacket Ø{S.STRIP.jacket_od:.0f} mm assumed (contains the nine Ø1.6 mm leads with a 1 mm wall; cable type not "
           "specified); routing from the motor's lead exit over the bracket tab to the L-connector as in the ElectricalConnection photograph, "
           "collision-checked; the cable end is laid out behind the unit for its preparation")

    s = U.step(phase=3, phaseTitle=P3, title="Fasten the motor mounting bracket",
               text="Insert the four hex flange bolts through the bracket into the clip nuts and tighten each one with the drill, a 3/8 in socket and an extension.",
               speech="Insert the four hex flange bolts through the bracket into the clip nuts, and tighten each one with the drill and an extension.",
               camera=dict(dir=[0.8, 1.0, 0.55], xray=True))
    for n in brk_bolts: s.fastener(n, "bolt", dur=0.9)
    s.drill(brk_bolts, extension=S.DRILL.extension_mm)
    s.hw(brk_bolts, "bracket ends, into the clip nuts")
    s.flag(f"The drill reaches the bolt next to the front wall only with a socket extension (about {S.DRILL.extension_mm / 25.4:.0f} in): "
           "not in the supplied tools — a generic bar is shown (labelled)")

    # ---- motor cable end: hood, jacket cut back, lead ends cut, stripped, twisted, crimped (work position behind the unit)
    HOOD = CX.HOOD["name"]
    s = U.step(phase=3, phaseTitle=P3, title="Fit the connector hood and cut back the outer jacket",
               text="Slide the connector hood onto the motor cable from its end, M25 cable gland first, and push it up out of the way. Cut the black outer jacket around 1.5 in from the end and pull it off to expose the nine motor leads.",
               speech="Slide the connector hood onto the motor cable from its end, M25 cable gland first, and push it up out of the way. Then cut the outer jacket around, one and a half inches from the end, and pull it off to expose the nine motor leads.",
               camera=dict(dir=[-0.85, 0.25, 0.6]))
    s.stage(HOOD_ALL, offset=HOOD_PARK, approach=HOOD_START - HOOD_PARK, dur=2.4, label="connector hood threaded onto the cable")
    s.kit(HOOD_ALL, (-720.0, -60.0, 120.0))
    t_trim = s.t + 0.3; L_cut = S.STRIP.conductor_len
    s.cable("motor cable", route, S.STRIP.jacket_od, S.STRIP.jacket_colour, "jacket", "motor cable (outer jacket, nine leads inside)",
            trim=[[0.0, 0.0], [round(t_trim, 3), 0.0], [round(t_trim + 1.4, 3), L_cut]])
    s._shot(t_trim, J_WORK - (0, 22, 0), radius=62, kind="detail", axis=(1, 0, 0))
    rest = lead_rest()
    cut_leads = [k for k in LEAD_COLOUR if k != "GND"]
    core0 = dict(length=S.STRIP.strip_len, d=S.STRIP.core_d, colour=S.STRIP.core_colour, slide=S.STRIP.slug_slide)
    s.leads_begin({k: dict(colour=LEAD_COLOUR[k], points=rest[k], label=f"{k} lead", stagger=0.0,
                           extra=dict(show=round(t_trim + 0.1, 3), follow=INS_LEN[k], core=dict(core0, show=1e6),   # v2.5: GND insulated too
                                      **({} if k == "GND" else dict(cut=dict(t=1e6, length=S.STRIP.cut_len, offset=S.STRIP.strip_len)))))
                   for k in LEAD_COLOUR})
    dx = np.array([-(S.CABLE.pitch * 1.5 + 9.0), 0, 0])
    s.dims([dict(a=J_WORK, b=J_WORK - (0, L_cut, 0), line=J_WORK + dx, normal=(-1, 0, 0), up=(0, 0, -1), text="1.5 in")],
           t_trim + 0.2, t_trim + 4.6, text_h=8.0)
    s.t = t_trim + 4.8
    s.leads_fx()
    s.focus = [HOOD]
    s.flag("Connector hood: ILME TMAV 06 L25 hood with M25 cable gland (supplied TMAV-06-L25_M20-Gland_Assembly.stp, three parts), "
           "long side along the back panel as in the CableDisposition / StickerPlug photographs")
    s.flag("v4.3 (engineering): the hood's cable gland is an M25 cable gland body + nut (the supplied model's part names gave a wrong size) — renamed in the "
           "model, BOM, labels, hardware and narration (CAD names kept as cadSource) and the supplied gland scaled 25/20 about its seat "
           "on the hood boss (scale_gland.py): its thread Ø25 fills the hood's M25 entry (bore Ø25.6); purchasing as instructed: the "
           "record supplied for the gland (NEDCO, supplier #49, EWDEATEMPWR11725, ERP CS-840) — its ERP description still reads "
           "M20 (182.120S M20 GLAND 8-14MM): confirm the M25 gland part number and update the ERP record")
    s.flag("Outer jacket cut back 1.5 in (engineering v2.4); jacket cutting tool not supplied — the cut is shown without a tool")

    # v3.0 (engineering): no ferrules and no crimping — the leads are cut, stripped 1/4 in and the winding pairs twisted.
    # v4.0 (engineering): each terminal is locked IMMEDIATELY after its conductors are in (button pressed down; GND: PE screw
    # tightened), terminal by terminal — the v3.2 step 16 (all locks at the end) is merged here; the step plays at 2x (rate)
    s = U.step(phase=3, phaseTitle=P3, title="Prepare the motor leads, insert and lock each terminal",
               text="With the cutter / stripper, cut the factory end off each lead except GND, then strip 1/4 in of insulation from every lead, GND included. Twist each winding pair (Black + Grey, Red + Blue, Orange + Brown). Do not crimp. Hold the insert below the cable end, wire side up, orange buttons up. Terminal by terminal, push the bare conductors fully into the hole and lock that terminal at once by pressing its orange button down: Black + Grey → 1, Red + Blue → 2, Orange + Brown → 3, button 4 closed empty (not used), White → 5 and 6. Lay GND into the PE clamp and tighten its screw with the screwdriver. Tug each lead to check it holds.",
               speech="With the cutter and stripper, cut the factory end off each lead except ground, then strip a quarter of an inch from every lead. Twist each winding pair: black with grey, red with blue, orange with brown. Do not crimp. Hold the insert below the cable end, orange buttons up. Terminal by terminal, push the conductors in and lock that terminal at once: press its orange button down. Black and grey into one, red and blue into two, orange and brown into three, close button four empty, then the white leads into five and six. Lay the ground lead into the P E clamp and tighten its screw. Tug each lead to check it holds.",
               camera=dict(dir=[-0.85, 0.25, 0.55], close=True, highlight="soft", callout="below"))   # v4.2: label under the insert
    s.rate = S.STEP15.rate                                            # v4.0: played at 2x (playback speed of the whole step)
    s.leads_reset_time()
    for k in cut_leads: U.leads[k]["extra"]["core"] = dict(core0, show=1e6); U.leads[k]["extra"]["cut"] = dict(t=1e6, length=S.STRIP.cut_len, offset=S.STRIP.strip_len)
    U.leads["GND"]["extra"]["core"] = dict(core0, show=1e6)              # v2.5: GND insulated until it is stripped
    # fan the lead ends out round the cable end so each can be worked on, one at a time
    fan = {}
    for i, k in enumerate(LEAD_COLOUR):
        a = math.radians(90 + 360.0 * i / len(LEAD_COLOUR))
        fan[k] = J_WORK + np.array([12.0 * math.cos(a), -INS_LEN[k] * 0.78, 12.0 * math.sin(a)]) - rest[k][-1]
    t0 = s.t
    for k in LEAD_COLOUR: s.lead_keys(k, [(t0, np.zeros(3)), (t0 + 0.9, fan[k])])
    s._shot(t0, J_WORK - (0, 18, 0), radius=55, kind="detail", axis=(1, 0, 0))
    s.t = t0 + 1.1
    order = ["Black", "Grey", "Red", "Blue", "Orange", "Brown", "White 5", "White 6"]
    s.strip([(k, "cutstrip") for k in order] + [("GND", "strip")], fan, hints=((-1, 0, 0), (0, 0, 1), (0, 0, -1), (1, 0, 0)))
    tip_w = rest["White 5"][-1] + fan["White 5"]; dn = unit(tip_w - (J_WORK + (0, -1, 0)))
    s.dims([dict(a=tip_w, b=tip_w + dn * S.STRIP.strip_len, line=tip_w + np.cross(dn, (0, 0, 1)) * 5.0, normal=(-1, 0, 0), up=(0, 1, 0), text="1/4 in")],
           s.t - 1.6, s.t + 1.6, text_h=4.0)
    # pairs side by side (the second lead next to the first), then the bare conductors twisted
    t1 = s.t + 0.2
    pair_off = {}
    for a_, b_ in SPLICES:
        side = np.array([0, 0, S.CABLE.od + 0.1])
        pair_off[a_] = fan[a_]; pair_off[b_] = rest[a_][-1] + fan[a_] + side - rest[b_][-1]
        s.lead_keys(b_, [(t1, fan[b_]), (t1 + 1.0, pair_off[b_])])
        c = side / 2
        U.leads[a_]["extra"]["twist"] = dict(t=[round(t1 + 1.2, 3), round(t1 + 2.4, 3)], c=list(c), turns=S.STRIP.twist_turns)
        U.leads[b_]["extra"]["twist"] = dict(t=[round(t1 + 1.2, 3), round(t1 + 2.4, 3)], c=list(-c), turns=S.STRIP.twist_turns)
    for k in SINGLES: pair_off[k] = fan[k]
    s._shot(t1 + 0.3, J_WORK - (0, 18, 0), radius=45, kind="detail", axis=(1, 0, 0))
    s.t = t1 + 2.7
    s.check_leads("cut, stripped and twisted, at the cable end", offsets=pair_off)
    # the insert to its work position below the cable end, its actuator buttons lifted (terminals open)
    INS = [CONNECTOR] + BUTTONS
    LIFT = np.array([0.0, S.SQUICH.lift, 0.0])           # insert frame +z = model +y (insert axis vertical)
    s.stage([CONNECTOR], offset=T_W, approach=(-60, -70, 0), dur=1.4, label="connector insert to its work position")
    t_in = s.t; s.t -= 1.4
    s.stage(BUTTONS, offset=T_W + LIFT, approach=(-60, -70, 0), dur=1.4, label="actuator buttons (supplied lifted: terminals open)")
    s.t = t_in
    s.kit(INS, (-720.0, -200.0, 120.0))
    # v2.5: each terminal number is shown on its own; v4.0: its conductors go in and its button is pressed down at once
    s._shot(s.t, CX.insert_point((57.3, 28.68, 18.0)) + T_W, radius=40, kind="macro", preferred=(-0.2, 1.0, 0.5))
    s.t += 0.4
    for pin, grp in TERMINAL_GROUPS:
        t_id = s.t; t = t_id + S.PINS.lead
        bn = CX.BUTTON_NAMES[pin]
        for k in grp:
            tgt = _cavity(TERMINATED[k]) + T_W + _pair_offset(k) - rest[k][-1]
            w0 = U.leads[k]["end"][-1][1:4]
            s.lead_keys(k, [(t, w0), (t + 0.9, tgt + np.array([0, 9.0, 0])), (t + 1.5, tgt)])
        terminal_shot(s, pin, t_id)
        tb = (t + 1.5 + S.STEP15.lock_after) if grp else t                # terminal 4 (not used): closed empty
        pd = S.STEP15.press_dur                                            # step clock: the press stays readable at 2x
        s._key(bn, tb, T_W + LIFT); s._key(bn, tb + pd, T_W)
        press_arrow(s, bn, tb, tb + pd, (0, 1, 0))
        pin_label(s, pin, t_id, tb + pd + S.PINS.hold)
        s.t = tb + pd + S.PINS.hold + S.PINS.gap
    t_id = s.t; t = t_id + S.PINS.lead                                     # GND into the PE clamp, its screw tightened at once
    tgt = _cavity("PE") + T_W - rest["GND"][-1]
    s.lead_keys("GND", [(t, U.leads["GND"]["end"][-1][1:4]), (t + 0.9, tgt + np.array([0, 9.0, 0])), (t + 1.5, tgt)])
    terminal_shot(s, "PE", t_id)
    s.t = t + 1.5 + S.STEP15.lock_after
    pe_head = CX.insert_point(CX.PE_SCREW["head"]) + T_W; pe_out = CX.insert_matrix()[:3, :3] @ np.array(CX.PE_SCREW["axis"], float)
    # the PE screw is tightened in the reference view (the whole connection in view, the screwdriver in from the PE end)
    s.screwdriver([dict(head=pe_head, out=pe_out, r=3.5, label="PE clamp screw",
                        shot=dict(target=CX.insert_point(STEP16_REF_TARGET) + T_W, radius=STEP16_PHASE2_RADIUS * S.STEP16.tool_radius_share,
                                  preferred=STEP16_PHASE2_VIEW, kind="tool", fixed=True))], hints=((0, 1, 0), (1, 0, 0)))
    pin_label(s, "PE", t_id, s.t + 0.2)
    s.leads_fx()
    s.hw(INS, "in the connector hood at the cable end (motor leads), each terminal locked as its conductors go in")
    s.focus = INS
    s.flag("Work instruction: \"cut ends off all wires except ground wire and restrip ends of cut wires\" — the length of the factory ends "
           f"is not specified ({S.STRIP.cut_len:.0f} mm shown); cutting and stripping with a GENERIC cutter / stripper (not supplied, "
           "engineering v2.4). v3.0 (engineering): stripped length 1/4 in (half of the 0.50 in shown before) — confirm against the "
           "insert manufacturer's strip length")
    s.flag("v3.0 (engineering): no ferrules, no splices and no crimping — each twisted pair goes into its terminal as bare conductors; "
           "the pair twist is not in the work instruction (engineering request) — confirm the terminal's two-conductor capacity")
    s.flag("v4.0 (engineering): each terminal is locked immediately after its conductors are in (SQUICH button pressed down; GND: PE clamp "
           f"screw tightened) — the former step 16 is merged into this step, which plays at {S.STEP15.rate:g}x; the button lift height is not in "
           f"the model ({S.SQUICH.lift} mm shown); terminal 4 (not used) is closed empty; PE clamp screw torque not specified; the tug check "
           "is an instruction (not animated)")
    s.flag("v2.5 (engineering): the GND lead keeps its insulation until it is stripped with the cutter / stripper (its factory end is not cut "
           "off, per the work instruction)")
    s.flag("CSHM 06 insert (supplied Electrical_Connector_cshm_06.step): terminal numbering from the photographs on the supplied wiring "
           "drawing — contacts 1-2-3 in one row, 4-5-6 in the other, 1 and 4 at the PE end (the model itself carries no markings) — confirm")
    s.flag("Wiring per the 230/3/60 diagram of the supplied drawing (supply variant confirmed by engineering): Black+Grey → 1, Red+Blue → 2, "
           "Orange+Brown → 3 (twisted pairs), 4 not used, White → 5, White → 6, GND → PE (screw clamp)")

    # v4.0 (engineering, FemaleConnector_MistFit550_UnitAssembly photograph): after the insert screws, the female ILME connector
    # (supply side) is mated from below and its locking lever closed; then the WARNING label goes on the female connector and the
    # electrical configuration label (230/3/60) across both connector halves, as photographed
    s = U.step(phase=3, phaseTitle=P3, title="Fit the connector hood and mate the female connector",
               text="Slide the connector hood down the cable, align it over the wired insert and push it on until the insert seats on the four screw bosses. Tighten the four insert screws with the screwdriver, then tighten the M25 cable gland on the jacket. "
                    "Screw the M25 cable gland body into the cable entry of the female ILME connector (supply side, MHV 06), turning it clockwise until it seats. "
                    "Mate the female connector from below and close its locking lever. "
                    "Apply the WARNING label (high voltage: do not disconnect the plug while the machine is on) to the female connector, then the electrical configuration label (prewired to 230/3/60, rewire to 460/3/60 per the provided instructions) across both connector halves.",
               speech="Slide the connector hood down the cable, align it over the wired insert, and push it on until the insert seats. Tighten the four insert screws with the screwdriver, then tighten the M25 cable gland on the jacket. "
                      "Screw the M25 cable gland body into the cable entry of the female connector until it seats. "
                      "Then mate the female connector from below and close its locking lever. "
                      "Apply the WARNING label to the female connector: high voltage, do not disconnect the plug while the machine is on. "
                      "Then apply the electrical configuration label across both halves: this mist collector is prewired to 230 volts, three phase, 60 hertz; follow the provided instructions to rewire to 460 volts.",
               camera=dict(dir=[-0.85, 0.2, 0.6], highlight="soft"))
    s.leads_reset_time()
    ALIGN = T_W + np.array([0.0, 45.0, 0.0])
    t0 = s.t
    for n in HOOD_ALL:
        s._track(n); s._key(n, 0, HOOD_PARK); s._key(n, t0, HOOD_PARK)
        s._key(n, t0 + 1.8, ALIGN); s._key(n, t0 + 2.3, ALIGN); s._key(n, t0 + 3.5, T_W)
    s._shot(t0, CX.insert_point((57.3, 28.68, 30.0)) + T_W + (0, 40, 0), radius=120, kind="wide", preferred=(-0.85, 0.2, 0.6))
    s._shot(t0 + 2.0, CX.insert_point((57.3, 28.68, 20.0)) + T_W, radius=85, kind="detail", preferred=(-0.85, 0.2, 0.6))
    hm = s._group_mesh(HOOD_ALL)
    s._check("hood over the insert (relative to the insert)", hm, [delta_matrix((0, y, 0), ID_Q, (0, 0, 0), (0, 1, 0), 0) for y in np.linspace(45, 0.5, 16)],
             allow={"Back Panel"} | set(L_PARTS))
    s.t = t0 + 3.7
    # v2.5: the CameraViewStep17 reference — from below the insert, looking up at its mating face and the screwdriver
    face = CX.insert_point((57.3, 28.68, -7.95)) + T_W
    s.screwdriver([dict(head=CX.insert_point((x, y, -7.95)) + T_W, out=(0, -1, 0), r=2.75, label=f"insert screw {i + 1}",
                        shot=(dict(target=face, radius=60, preferred=STEP17_VIEW) if i == 0 else False))
                   for i, (x, y) in enumerate(CX.FIX_SCREWS)], hints=((1, 0, 0), (0, 0, 1)))
    s.t += 0.85 + 1.5                                # v2.6 / v4.0: the hood and screw sentences end before the female connector
    female_connector(s, U, T_W)                      # v4.1: the supplied MHV 06 model mated from below, its lever closed
    for sid, L in PLUG_LABELS.items():                         # v4.0: WARNING on the female connector, 230/3/60 across both halves
        side = L["side"]; C = np.array([CX.HOOD["axis_x"] + side * L["off"], L["y"], CX.HOOD["axis_z"]])
        # v2.5: then a view square enough to the face the label goes on (the +x face is 160 mm from the back panel: close, oblique)
        if side < 0: s._shot(s.t - 0.3, C + T_W, radius=55, kind="detail", preferred=(-1.0, 0.12, -0.3))
        else: s._shot(s.t - 0.3, C + T_W, radius=46, kind="macro", preferred=(0.7, 0.1, 0.7))   # v4.0: wider (both halves); the back panel 160 mm away limits how square
        s.cue(L["cue"], s.t - 0.3)                   # v2.6: the voice explains the label while it is applied and read
        s.sticker(sid, f"{sid}.png", C, (side, 0, 0), L["up"], L["w"], L["h"], attach=HOOD, dur=1.8)
        # the camera stays on the label until its sentence has been spoken (the next view's move starts 0.9 s before it)
        s.t += max(S.LABEL.read_hold, L["words"] - 0.7)
    s.hw(HOOD_ALL, "over the connector insert, on the cable end")
    s.flag("Insert fixing screws: the insert's four screws (43.1 × 27.0 mm in the supplied model) on the hood's four bosses (44 × 27 mm, "
           "size \"44.27\") — 0.45 mm off each boss axis in the supplied models; tightening torque and gland torque not specified")
    s.flag("Connector labels (StickerPlug1 / StickerPlug2, FemaleConnector_MistFit550_UnitAssembly photographs): v4.0 — the WARNING label on "
           "the supply-side (female) connector half and the 230/3/60 electrical configuration label across both halves, as photographed; "
           "the 230/3/60 label is shown at the reduced size of v2.4 (label drawing not supplied)")
    fc = female_connector_checks(s, U)
    s.flag("v4.1 (engineering): female ILME connector (supply side) = the supplied STEP model mhv_06_lg25.stp (ILME MHV 06 LG25, TraceParts "
           "surface model, tessellated at 0.15 mm, geometry and proportions unchanged; build_connector.py) and no insert; v4.2 "
           "(Missingterminal_FemaleConnector): the supplied model has the M25 entry but no cable gland — the black M25 cable gland is the "
           f"supplied gland model (file TMAV-06-L25_M20-Gland_Assembly.stp, body + nut) scaled to M25 and screwed into the entry ({fc['gland']}); "
           f"v4.5: it is screwed in by hand in this step — aligned on the entry axis, turning clockwise while it advances at the M25 x 1.5 pitch "
           f"(standard cable-gland thread; the model has no thread geometry) — path {fc['gland_path']}; "
           "representative — no M25 gland model or part number supplied; the supply cable through it is not modelled; mated from below in free air "
           f"at the work position (no collision check against the unit there). Checked against the hood (TMAV 06 L25, from the unit CAD): "
           f"housing {fc['body']}; lever at its locked pose {fc['lever']}. The supplied hood has oblong pegs (4.8 × 8.2 mm) while the MHV "
           "lever's cam plates are drawn for the ILME peg, so the cam engagement is shown as a swing of the lever about its pivot pins "
           f"from {S.FEMALE.lever_open_deg:.0f}° open (pegs pass freely) to its modelled locked pose — confirm the matching ILME part numbers")

    # ---------------------------------------------------------------- PHASE 4
    s = U.step(phase=4, phaseTitle=P4, title="Install the impeller guard",
               text="Lower the impeller guard onto the four corner tabs above the motor bracket and align its corner holes with the tab holes. "
                    "Secure it with four sheet metal screws, one at each corner, each tightened with the drill.",
               speech="Lower the impeller guard onto the four corner tabs above the motor bracket, and align its corner holes with the holes in the tabs. "
                      "Then secure it with four sheet metal screws, one at each corner, and tighten each one with the drill.",
               camera=dict(dir=[0.9, 1.0, 0.7], xray=True))
    # v2.6 (engineering): position, align, then four sheet metal screws (same model as the bellmouth screws) driven with the drill
    s.place(["Impeller Guard"], path=[(0, 420, 0)], dur=2.4, label="impeller guard down onto the corner tabs")
    s.t += 0.4                                                     # aligned on the tabs: corner holes over the tab holes
    # the four screws are started by hand in one view of the whole guard (no corner-to-corner camera jumps)
    s._shot(s.t - 0.4, U.A["Impeller Guard"]["centre"], radius=190, kind="detail", preferred=(0.9, 1.0, 0.7))
    for n in guard_screws: s.fastener(n, "screw", dur=0.7, shot=False)
    s.drill(guard_screws, af=6.35, depth=1.5, turns=4, hints=((0, 0, 1), (0, 0, -1), (1, 0, 0), (-1, 0, 0)), bit="placeholder-hex")
    s.hw(["Impeller Guard"], "on the four Filter Base corner tabs")
    s.hw(guard_screws, "impeller guard corners to the Filter Base corner tabs")
    s.focus = ["Impeller Guard"] + guard_screws
    s.flag("Impeller guard screws (engineering v2.6; called sheet metal screws since v2.9): four screws, same model as the bellmouth screws (CAD Self-Tapping Pan "
           "Head Screw), added to the CAD at the guard's four corner holes (Ø4.76 mm), head on the guard, into the Filter Base corner "
           "tabs below (Ø3.45 mm pilot holes, coaxial in the CAD); thread form and tightening torque not specified")
    s.flag(NO_BIT)

    # v2.3 (engineering): the inlet bellmouth is first fitted to its mounting plate (worktable, plate turned over, machine
    # screws from the flange side), then the plate assembly goes into the unit and is fastened
    bmg = ["Bellmouth Mounting Plate"] + bm + bm_screws
    P_bm = np.array(U.A["Bellmouth Mounting Plate"]["centre"], float)
    TBL_B = np.array([0.0, 123.4, 600.0])
    U.bench_begin(bmg, offset=TBL_B, rot=((1, 0, 0), 180.0), pivot=P_bm)
    s = U.step(phase=4, phaseTitle=P4, title="Assemble the inlet bellmouth on its mounting plate",
               text="On the worktable, lay the bellmouth mounting plate upside down on two supports. Set the inlet bellmouth into it from above, throat down through the plate, flange on the plate. Fasten it with the six sheet metal screws, tightened with the drill. Check that the bellmouth is centred and seated flat.",
               speech="On the worktable, lay the bellmouth mounting plate upside down on two supports. Set the inlet bellmouth into it from above, throat down through the plate. Fasten it with the six sheet metal screws, tightened with the drill. Check that the bellmouth is centred and seated flat.",
               camera=dict(dir=[0.7, 1.0, 0.6]))
    # v3.1: the supports stand under the measured underside of the plate (bench pose); table and supports are solid obstacles
    y_under = float(U.world.mesh["Bellmouth Mounting Plate"].bounds[0][1])
    supports = bellmouth_supports(SHROUD_Y + TBL[1], TBL_B, P_bm, y_under)
    s.prop(table, label="worktable", solid=True)
    s.prop(supports, label="wooden supports", solid=True)
    s.place(["Bellmouth Mounting Plate"], path=[(0, 120, 0)], dur=1.6, label="plate laid upside down on the supports")
    s.place(bm, path=[(0, 150, 0)], dur=1.8, final_allow={"Bellmouth Mounting Plate"}, label="bellmouth set into the plate")
    for n in bm_screws: s.fastener(n, "screw", dur=0.7)
    s.drill(bm_screws, af=6.35, depth=1.5, turns=4, hints=((1, 0, 0), (0, 0, 1)), bit="placeholder-hex")
    s.hw(bm + bm_screws, "bellmouth flange to mounting plate (on the worktable)")
    s.kit(["Bellmouth Mounting Plate"], (0, -470, 0)); s.kit(bm, (0, -600, 0)); s.kit(bm_screws, (0, -690, 0))
    s.flag("Six sheet metal screws (v2.9 terminology), no nuts (engineering v2.4/v2.5; \"blunt machine screws\" in the work instruction): the CAD's six hex flange "
           "bolts and nuts are removed from the model and the same screw model as the bellmouth plate screws (step 20, CAD "
           "Self-Tapping Pan Head Screw) is placed at each bolt position, head on the flange's bearing face (CAD discrepancy: the holes were "
           "drawn for 1/4 in bolts); what the screws thread into (tapped plate or bellmouth flange) is not modelled — confirm the screw part")
    s.flag(NO_BIT)
    U.bench_end()

    # v3.0 (engineering): the whole unit is turned over (base up) BEFORE the bellmouth plate assembly goes in, so the plate is
    # lowered onto the support track and its screws are driven from the top; the unit is turned upright again after step 21
    FLIP_AXIS = (1.0, 0.0, 0.0)                              # about its front-back axis: front stays at the front
    body_bb = np.asarray(U.A["Unit Body"]["bbox"], float); P_UNIT = (body_bb[:3] + body_bb[3:]) / 2
    R_FLIP = quat_to_mat(quat_axis_angle(FLIP_AXIS, math.pi))
    # lift so the unit's corners clear the floor while it turns (largest distance of a body corner from the turning axis)
    r_turn = max(math.hypot(y - P_UNIT[1], z - P_UNIT[2]) for y in (body_bb[1], body_bb[4]) for z in (body_bb[2], body_bb[5]))
    FLIP_LIFT = round(r_turn - (P_UNIT[1] - body_bb[1]) + 25.0, 1)
    FLIP_VIEW = (1.0, 0.34, 0.2)                             # stage frame: from the front (the turn is seen face on), slightly above
    STEP19_VIEW = (1.0, 0.5, 0.42)                           # v4.0: from the front, above, on the worktable side: unit and table in view
    s = U.step(phase=4, phaseTitle=P4, title="Turn the unit over and install the bellmouth plate assembly",
               text="Lift the unit, turn it over 180° so the base faces up, and set it down. Then lift the plate assembly straight up off the worktable, pass it in through the front filter opening and lower it onto the bellmouth support track, bellmouth into the impeller inlet.",
               speech="Lift the unit, turn it over so the base faces up, and set it down. Then lift the plate assembly straight up off the worktable, pass it in through the front filter opening, and lower it onto the bellmouth support track, with the bellmouth into the impeller inlet.",
               camera=dict(dir=[0.9, -0.55, -0.7], xray=True))
    s.prop(table + supports, static=True)                    # the same supports as in step 19 (measured height)
    # v4.0: the worktable with the plate assembly on it stays in view from the start (the plate is picked up from it, not brought in
    # from outside the view): framed between the unit and the worktable
    TBL_C = np.array([-176.6, SHROUD_Y + TBL[1], TBL[2]])     # worktable top centre (stage frame)
    BOTH = (P_UNIT + TBL_C) / 2 + (0, 60, 0); BOTH_R = float(np.linalg.norm(TBL_C - P_UNIT)) / 2 + 330.0
    s.stage_shot(0.0, BOTH, STEP19_VIEW, BOTH_R, kind="overview")
    t_turn0 = s.t
    s.turn_unit(FLIP_AXIS, 180.0, FLIP_LIFT, pivot=P_UNIT, label="unit turned over", props=table + supports)
    t_turn1 = s.t
    s.stage_shot(t_turn1 - 0.6, BOTH, STEP19_VIEW, BOTH_R)
    # Operation B: the plate assembly waits on the worktable (stage frame) while the unit turns, then — the unit upside down — it
    # keeps its worktable orientation (bellmouth down = bellmouth up in the unit): lifted straight up, carried to the front,
    # in through the front filter opening and lowered onto the support track. In the CAD frame that is a pure translation.
    B_T = TBL_B + P_bm - R_FLIP @ P_bm; B_q = quat_axis_angle(FLIP_AXIS, math.pi)          # the worktable pose (bench_begin)
    S0 = P_UNIT + R_FLIP @ (B_T - P_UNIT)                    # the same pose in the CAD frame of the turned-over unit (translation only)
    for n in bmg: s._track(n); s._key(n, 0, B_T, B_q); s._key(n, t_turn1, B_T, B_q)
    s.hold_in_stage(bmg, t_turn1)
    # v4.1: the same worktable pose again, now in the CAD frame of the turned-over unit, 1 ms after the stage-frame hold — the runtime
    # never interpolates between a stage-frame key and a CAD-frame key (before v4.1 the plate swung through a vertical pose at the
    # unit's front between the end of the turn and the pick-up: BellmouthPlate_StartingPosition)
    for n in bmg: s._key(n, t_turn1 + 0.001, S0, ID_Q)
    s.t = t_turn1 + 0.001
    # v3.1: the static worktable and wooden supports are obstacles for the plate assembly's path into the unit — in the CAD frame
    # of the turned-over unit (stage = flip about P_UNIT): it must leave the supports straight up and never pass through them
    X_FLIP = np.eye(4); X_FLIP[:3, :3] = R_FLIP; X_FLIP[:3, 3] = P_UNIT - R_FLIP @ P_UNIT
    s.fx_count = len(s.fx); s.prop(table + supports, label="worktable and supports (turned frame)", solid=True, solid_xform=X_FLIP)
    s.fx = s.fx[:s.fx_count]                                 # collision only: the visible props are the static ones above
    LIFT_B = 230.0                                           # straight up off the worktable (stage up = CAD -y while turned over)
    def _bm_path(dy, dx):
        return [S0, S0 + (0, -LIFT_B, 0), (480, S0[1] - LIFT_B, S0[2]), (480, dy, 0), (dx, dy, 0), (dx, 0, 0)]
    opts = [(_bm_path(dy, dx), None) for dy in (-84, -80, -76, -88) for dx in (-4, -7, -10, -14)]
    path, _ = choose_place(U, bmg, opts, allow={"Clip Nut (6)", "Clip Nut (7)"}, pivot=P_bm)
    s.t += 0.3
    # v4.0: picked up from the worktable and carried slowly to the front filter opening of the turned-over unit (table and unit in
    # view), then in through the opening and down onto the support track (close view, x-ray from the opening on)
    t_pick = s.t
    s.place(bmg, path=path, pivot=P_bm, dur=S.STEP19.carry_dur, shots=False, label="bellmouth plate assembly into the turned-over unit",
            final_allow={"Bellmouth Support Track", "Clip Nut (6)", "Clip Nut (7)"} | set(wheel))
    tv = s.place_times                                       # path points: table, lifted, in front, at the opening, inside, seated
    s.stage_shot(t_pick, BOTH, STEP19_VIEW, BOTH_R)          # held while it is lifted and carried
    s.camera["xrayFrom"] = round(tv[3] - 0.2, 3)             # v3.0: the unit is seen whole until the plate reaches the opening
    plate_c = np.asarray(U.A["Bellmouth Mounting Plate"]["centre"], float)
    s._shot(tv[3] - 0.6, plate_c + (120, 0, 0), radius=300, kind="wide", preferred=(0.9, -0.45, -0.55), ignore=bmg)
    s._shot(tv[4] + 0.2, plate_c, radius=230, kind="detail", preferred=(0.9, -0.6, -0.6), ignore=bmg)
    s.focus = bmg
    s.flag(f"v3.0 (engineering): the unit is turned over 180° about its front-back axis before the plate assembly goes in (lifted "
           f"{FLIP_LIFT:.0f} mm so its corners clear the floor while it turns — lift height and handling method not specified); the motor "
           "cable and connector are shown turning rigidly with the unit (cable slack not simulated)")

    s = U.step(phase=4, phaseTitle=P4, title="Fasten the bellmouth plate and turn the unit upright",
               text="With the unit still upside down, start the eight self-tapping pan head sheet metal screws by hand through the plate into the support track, from the top. "
                    "Drive all eight with the cordless drill and the 1/4 in hex bit of step 18: the four middle screws with the bit on a {EXT} in bit holder extension (the drill body cannot enter the base opening), the four screws beside the back panel and the front angle with the same bit in a compact right-angle adapter (no straight access). "
                    "Then lift the unit, turn it back upright and set it down.",
               speech="With the unit still upside down, start the eight self tapping sheet metal screws by hand from the top, through the plate into the support track. "
                      "Drive all eight with the cordless drill and the quarter inch hex bit, as in step eighteen: the four middle screws with the bit on a {EXT_WORDS} inch bit holder extension, and the four screws beside the back panel and the front angle with the same bit in a compact right angle adapter. "
                      "Then lift the unit, turn it back upright, and set it down.",
               camera=dict(dir=[0.9, -0.6, -0.6], xray=True, result=False))
    s.carrier = dict(pivot=list(map(float, P_UNIT)), keys=[[0.0, 0.0, 0.0, 0.0, *map(float, quat_axis_angle(FLIP_AXIS, math.pi)), 0]])
    for n in plate_screws: s.fastener(n, "screw", dur=0.8, shot=False)  # started by hand from the top (CAD: from below)
    s._shot(s.t - 0.6, U.A["Bellmouth Mounting Plate"]["centre"], radius=230, kind="wide", preferred=(0.55, -1.0, -0.35))
    # v3.1 (engineering): the screws are driven with the cordless drill (the motorized fastening tool of the work area) — approach,
    # align, engage, the chuck and bit turn while the screw runs home, retract, next screw. The drill body cannot enter the base
    # opening, so it is set back on the shortest socket extension (generic bar, labelled) for which every working pose and the
    # retract sweep are collision-free (checked per screw); a screw no extension reaches is still turned in by hand (flagged).
    hints21 = ((1, 0, 0), (0, 0, 1), (1, 0, 1), (1, 0, -1), (-1, 0, 0), (0, 0, -1))
    def drill_free(n, ext):
        P = s.u.A[n]; side = unit(np.asarray(P["axis"], float)); last = s._last(n)
        side = unit(np.asarray(last[1:4], float)) if np.linalg.norm(last[1:4]) > 0.05 else side
        eng = np.asarray(P["head"], float) - side * S.STEP21.socket_depth + np.asarray(last[1:4], float)
        _, hit = s._tool_pose_free("drill", eng, side, {n} | set(P.get("contacts", [])), hints21, mesh=s._drill_mesh(S.STEP21.af, ext))
        return not hit
    ext, reach = None, []
    for e in S.STEP21.extensions:
        ok = [n for n in plate_screws if drill_free(n, e)]
        if len(ok) > len(reach): ext, reach = e, ok
        if len(ok) == len(plate_screws): break
    by_hand = [n for n in plate_screws if n not in reach]
    if reach:
        # v4.0 (engineering): the drill's movement of step 13 (align, engage, the screw runs home with the rotation arrow, hop,
        # retract); v4.3 (engineering): with the STEP-18 tool — the 1/4 in hex bit (placeholder) — on a bit holder extension
        s.drill(reach, af=S.STEP21.af, depth=S.STEP21.socket_depth, turns=S.STEP21.turns, hints=hints21, extension=ext or 0.0,
                fallback=False, bit="placeholder-hex")
    words = {76.2: "three", 152.4: "six", 228.6: "nine", 304.8: "twelve"}
    for k_ in ("text", "speech"):                            # v4.3: the extension the collision check chose, in the text and voice
        s.meta[k_] = s.meta[k_].replace("{EXT}", f"{(ext or 0) / 25.4:.0f}").replace("{EXT_WORDS}", words.get(round(ext or 0, 1), f"{(ext or 0) / 25.4:.0f}"))
    # v4.2: the screws with no straight line of access are driven with the SAME drill fitted with a right-angle attachment (generic,
    # not supplied) — slid in under the obstacle, lowered onto the screw, driven home, lifted and slid out (no screw by hand);
    # v4.3: a COMPACT right-angle adapter (bit-holder size, S.RIGHT_ANGLE) with the same 1/4 in hex bit
    if by_hand:
        s.t += 0.3
        s.drill_right_angle(by_hand, under="Bellmouth Mounting Plate")
    s.hw(plate_screws, "plate to bellmouth support track, from the top of the turned-over unit")
    s.t += 0.4
    s.stage_shot(s.t, P_UNIT + (0, FLIP_LIFT / 2, 0), FLIP_VIEW, 520)
    s.camera["xrayUntil"] = round(s.t, 3)                    # the unit is seen whole again while it is turned upright
    s.turn_unit(FLIP_AXIS, 180.0, FLIP_LIFT, pivot=P_UNIT, label="unit turned upright")
    s.stage_shot(s.t + 0.4, P_UNIT, FLIP_VIEW, 520, kind="result")
    s.focus = plate_screws
    if reach:
        s.flag(f"v4.3 (engineering): {len(reach)} of 8 plate screws driven with the step-18 tool — cordless drill and 1/4 in hex bit "
               "(placeholder: no bit model supplied; the 3/8 in socket of v4.0 was the wrong, oversized tool and is removed)"
               + (f", on a {ext / 25.4:.0f} in bit holder extension (generic, not supplied — the drill body cannot enter the base opening)" if ext else "")
               + "; the drive type of the pan heads is not modelled; turns to seat and torque not specified")
        s.flag(NO_BIT)
    if by_hand:
        bad = [c["what"].replace("right-angle drill on ", "") for c in s.checks if c["what"].startswith("right-angle drill on") and not c["clear"]]
        rest_ok = all(c["clear"] for c in s.checks if c["what"].startswith("right-angle head, neck and drill body"))
        s.flag(f"v4.2 (engineering): {len(by_hand)} of 8 plate screws cannot be reached by a straight drill from the base opening (their axis "
               "passes through the back panel flange / filter element track — screws (10), (6) — or the spring nut angle — screws (4), (9); "
               "checked for every extension up to 12 in): they are driven with the same cordless drill fitted with a RIGHT-ANGLE DRILL "
               "ATTACHMENT — v4.3: a COMPACT right-angle adapter of bit-holder size (head 22 mm, neck Ø20 mm; the v4.2 attachment was "
               "oversized) carrying the same 1/4 in hex bit as step 18 (generic model — not supplied, no dimensions supplied): "
               "slid in along the neck at the working height, lowered onto the screw, driven home (chuck and bit turn, rotation arrow), "
               "lifted and slid out; no screw is turned in by hand; turns to seat and torque not specified"
               + (f". Not clear: {', '.join(bad)} — in the CAD the support-track flange lies 23 mm over these heads with no access hole (the "
                  "screws' own insertion paths pass through it, flagged below), so the BIT passes through the flange where the screw does"
                  + ("; the attachment's head, neck and the drill body are clear on the whole path" if rest_ok else "")
                  + " — confirm the access hole / hole positions" if bad else "; every pose, lift and slide is clear of the installed parts"))
    blocked = []
    for n in plate_screws:
        c = [x for x in s.checks if x["what"] == f"screw {n}" and not x["clear"]]
        if c: blocked.append(n)
    if blocked: s.flag(f"Insertion path of {', '.join(blocked)} passes through the support-track flange in the CAD (no access hole modelled) — confirm")
    only_track = [n for n in plate_screws if "Bellmouth Mounting Plate" not in U.A[n].get("contacts", [])]
    if only_track: s.flag(f"{', '.join(only_track)} touch only the support track in the CAD, not the plate — confirm hole positions")
    s.flag("v3.0 (engineering): the unit is turned upright again at the end of this step (Stage Filter 1 slides in with the unit upright)")

    # ---------------------------------------------------------------- PHASE 5
    for k, (g, label, sid, part) in enumerate((("StageFilter1_MechanicalFilter", "Stage Filter 1", "sticker-mf55-f001", "Filter Frame Half (1)"),
                                               ("StageFilter2_MechanicalFilter", "Stage Filter 2", "sticker-mf55-f002", "Filter Frame Half (3)"))):
        s = U.step(phase=5, phaseTitle=P5, title=f"Install {label}",
                   text=(f"Apply the {'1st' if k == 0 else '2nd'} stage filter label (Part # MF55-F00{k + 1}) centred on the front face of {label}, arrow pointing up. "
                         + (f"Slide {label} (mechanical filter module) into its track through the front opening, frame edges in the guides, and push it fully home." if k == 0 else
                            f"Slide {label} into the track above Stage Filter 1 through the front opening and push it fully home.")),
                   speech=(f"Apply the {'first' if k == 0 else 'second'} stage filter label, centred on the front, arrow up. Then slide {label} into its track through the front opening and push it fully home."),
                   camera=dict(dir=[1, 0.25, 0.75], highlight="soft"))     # v2.3: labels readable on the active module
        fa = {"Filter Element Track", "Unit Body", "Spring Nut Angle", "Filter Base", "Bellmouth Support Track"}
        path, tilt = choose_place(U, U.group(g), [([(430, dy, 0), (dx, dy, 0)], None) for dy in (0, 3, 6, 9, 12, -3, -6) for dx in (60, 20)])
        # the label is applied with the module at its starting point, then the module slides in (the label moves with it)
        fb = U.A[part]["bbox"]; face_x = fb[3]; yc = (fb[1] + fb[4]) / 2; T0 = np.asarray(path[0], float)
        s._shot(s.t, np.array([face_x, yc, 0]) + T0, radius=95, kind="detail", preferred=(1, 0.15, 0.1))
        for n in U.group(g): s._track(n); s._key(n, 0, T0); s._key(n, s.t + 2.6, T0)
        s.dims(sticker_dims(face_x, fb), s.t, s.t + 2.6, attach=part, ref=None)
        f_dims = s.fx[-1]
        s.sticker(sid, f"{sid}.png", (face_x + 0.25, yc, 0.0), (1, 0, 0), (0, 1, 0), STICKER_W, STICKER_H, attach=part, dur=2.0)
        s.t += 0.6
        s.place(U.group(g), path=path, tilt=tilt, dur=3.0, label=f"{label} module", final_allow=fa)
        f_dims["t"][1] = round(s.t + 0.6, 3)                 # v2.4: measurements stay until the filter is fully installed
        s.hw([], "")
        if k == 0:
            s.flag("Filter labels: artwork extracted from the PaperStickersLayers photograph as instructed by engineering (perspective-rectified, "
                   "print kept, paper cleaned — pipeline/unit/extract_stickers.py); size 102 × 34 mm and the centred position measured from that "
                   "photograph (±3 mm) — no drawing values supplied")

    # v3.1: the access door clip nuts (v3.0 step 24) are installed with all the other clip nuts in step 2
    door_off = np.array([360.0, 0.0, 0.0]); flip = ((0, 1, 0), 180.0)
    # v3.0 (engineering): the filter cover comes with its door gasket tape already applied — only the black silicone is applied here
    s = U.step(phase=5, phaseTitle=P5, title="Apply the black silicone to the door gasket",
               text="Lay the filter cover face down. The 1 in rubber gasket tape is already applied around the filter opening: do not apply tape. With the caulking gun, run a bead of black silicone along the tape's inner edge, outside the door frame, and over the corner joints.",
               speech="Lay the filter cover face down. The one inch gasket tape is already applied around the filter opening, so do not apply tape. With the caulking gun, run a bead of black silicone along the tape's inner edge, outside the door frame, and over the corners.",
               camera=dict(dir=[1, 0.6, 0.5]))
    s.stage(door, offset=door_off, tilt=flip, approach=(0, 160, 0), dur=1.6, label="filter cover laid face down")
    Tq = s._group_pose(door, door_off, flip)[:2]
    for k, (p0, p1) in enumerate(door_tape_strips()):
        s.gasket([p0, p1], normal=(-1, 0, 0), attach="Access Door", xform=Tq, label=f"door gasket tape {k + 1} (pre-applied)", width=S.GASKET.tape_w,
                 thickness=S.GASKET.tape_t, closed=False, preapplied=True)
    s.t += 0.4
    inner = door_tape_inner_edge()
    s.bead_path(inner, normal=(-1, 0, 0), dur=5.0, bead_d=S.SEALANT.joint_d, label="black silicone along the tape's inner edge",
                colour=S.SEALANT.gasket, sealant=S.SEALANT.gasket, product="Caulking gun (supplied model) with black silicone sealant (type not specified)",
                attach="Access Door", xform=Tq, corner=2.0, shot=(np.mean(inner, axis=0), 230, (-1, 0, 0)),
                away=np.mean(inner, axis=0), rel=("Door Frame",))
    s.kit(door, (880.0, 230.0, 0.0))                     # components view: in front of and above the filter modules (their labels stay visible)
    s.hw(door_rivets, "access door to door frame — already set")
    s.flag("v3.0 (engineering): the door gasket tape is part of the supplied filter cover (already applied) — shown on the cover from the "
           "start of this step, never laid; rubber gasket tape .187 in x 1 in (4.76 x 25.4 mm) per the work instruction (Mistfit 550 "
           "230_460.xlsx), long sides with the short sides butted against them; the CAD door gap is 7.2 mm (thicker than the tape) and the "
           "short sides leave only 16 mm of door beside the opening, so the tape overlaps the opening outline there — confirm the tape position")
    s.flag("Silicone on the pre-applied tape (engineering): black bead along the tape's inner edge and over the corner joints; silicone product and "
           f"bead size not specified (Ø{S.SEALANT.joint_d:.1f} mm shown)")

    s = U.step(phase=5, phaseTitle=P5, title="Install and fasten the filter cover",
               text="Turn the filter cover over and fit it over the filter opening, gasket against the body. Fit a bonded sealed washer on each of the four hex flange bolts, insert them through the access door into the clip nuts and tighten with the drill and a 3/8 in socket.",
               speech="Turn the filter cover over and fit it over the filter opening, gasket against the body. Fit a bonded sealed washer on each of the four door bolts, insert them into the clip nuts, and tighten them with the drill.",
               camera=dict(dir=[1, 0.3, 0.55]))
    s.place(door, path=[door_off, (300, 0, 0), (60, 0, 0)], tilt=flip, tilt_rate=2.2, dur=3.2, label="filter cover over the opening",
            final_allow={"Unit Body", "Spring Nut Angle", "Clip Nut", "Clip Nut (1)", "Clip Nut (6)", "Clip Nut (7)", "Clip Nut (12)", "Clip Nut (5)"})
    pairs = []
    for b in door_bolts:
        w = min(door_washers, key=lambda w: np.linalg.norm(np.asarray(U.A[w]["centre"])[1:] - np.asarray(U.A[b]["centre"])[1:]))
        pairs.append((b, w))
    for b, w in pairs:
        s.fastener(w, "washer", side=FRONT, gap=22, dur=0.7)
        s.fastener(b, "bolt", dur=0.9)
    s.drill(door_bolts, hints=((0, -1, 0), (0, 0, 1)))
    s.hw(door_washers + door_bolts, "access door, 4 positions")
    s.flag("Each Bonded Sealed Washer sits under its bolt head in the CAD, so it is fitted on the bolt first; its Ø5.56 mm bore (smaller than "
           "the Ø6.35 mm bolt) is the bonded rubber sealing lip")

    # ---------------------------------------------------------------- PHASE 6
    s = U.step(phase=6, phaseTitle=P6, title="Apply the front panel decals",
               text="Clean the upper front panel. Apply the AEROEX logo with rule, then MIST-FIT, then MF-550 at the dimensions shown, measured from the top left corner of the front panel, pressing out any air.",
               speech="Clean the upper front panel, then apply the AEROEX logo, the MIST FIT name and the MF five fifty label at the dimensions shown, measured from the top left corner of the front panel.",
               camera=dict(dir=[1, 0.15, 0.0], decals=True))
    s._shot(0.0, (0, 245, 15), radius=205, kind="overview", preferred=(1, 0.15, 0.0))     # the upper front panel and its datum
    for d in ("aeroex-logo", "mist-fit", "mf-550"):
        t = s.t
        s.dims(decal_dims(U, d), t, t + 2.0 + S.DIMS.lead + 0.8, ref=DATUM)
        s.t += S.DIMS.lead
        dd = U.decals[d]; lo = np.array([0, dd["yBottom"], dd["zRight"]]); hi = np.array([0, DATUM[1], DATUM[2]])
        s.decal(d, dur=2.0, frame=((lo + hi) / 2, float(np.linalg.norm(hi - lo)) / 2 + 22))
        s.t += 0.8
    s.flag("Decal positions are measured on the supplied photograph (perspective-rectified, ~0.6 px/mm, ±2 mm ≈ ±0.08 in): the inch "
           "dimensions shown are those measurements, not drawing values — supply the decal drawing to confirm")

    s = U.step(phase=6, phaseTitle=P6, title="Rivet the data tag and apply the back-panel labels",
               text="Hold the Aeroex data tag over its two holes on the back panel and rivet it with two closed-end rivets and the rivet gun. Apply the motor information sticker under the data tag, then the orange WARNING sticker (left) and the yellow CAUTION sticker (right) under it, pressing out any air.",
               speech="Hold the Aeroex data tag over its two holes on the back panel and rivet it with two rivets and the rivet gun. Then apply the motor information sticker under the data tag, the orange warning sticker on the left and the yellow caution sticker on the right under it.",
               camera=dict(dir=[-1, 0.15, 0.05], highlight="soft"))           # v2.3: tag artwork readable while active
    TAG = CX.DATA_TAG["name"]
    s._shot(0.0, (CX.BACK_FACE_X, 180.0, 0.0), radius=120, kind="overview", preferred=(-1, 0.15, 0.05))
    s.place([TAG], path=[(-70, 0, 0)], dur=1.4, final_allow={"Back Panel"}, label="data tag onto the back panel")
    s.fx.append(dict(type="decal", id="data-tag", file="data-tag.png", centre=[CX.BACK_FACE_X - CX.DATA_TAG["thickness"] - 0.05, CX.DATA_TAG["centre"][1], CX.DATA_TAG["centre"][0]],
                     normal=[-1.0, 0.0, 0.0], up=[0.0, 1.0, 0.0], width=CX.DATA_TAG["width"], height=CX.DATA_TAG["height"], attach=U.ids[TAG], kit=True, keys=[[0, 0, 1]]))
    for n in tag_rivets: U.A[n]["contacts"] = sorted(set(U.A[n].get("contacts", [])) | {TAG})
    s.rivet(tag_rivets, hints=((0, 0, -1),))                  # v2.5: gun turned 90° to the right (grip to the operator's right) — rivet seen
    for sid, (zc, yc, w, h) in BACK_LABELS.items():
        s.sticker(sid, f"{sid}.png", (CX.BACK_FACE_X - 0.25, yc, zc), (-1, 0, 0), (0, 1, 0), w, h, attach="Back Panel", dur=1.6)
    s.hw([TAG] + tag_rivets, "back panel, above the cable entry")
    s.focus = [TAG] + tag_rivets
    s.flag("Data tag, motor information sticker, WARNING and CAUTION stickers: artwork extracted from the NewStickers1 photograph "
           "(extract_labels.py --v24, sharper than v2.3; the unit-specific serial number is left blank); sizes and positions measured on the "
           "BackSticker photographs with the back panel rivets as references (±1.5 mm) — supply the label drawings to confirm")
    s.flag("Data tag riveted (engineering v2.4, work instruction \"rivet data tag to unit\"): two rivets copied from the CAD's back panel "
           "closed-end rivet; the CAD's back panel pan head machine screws (10)/(11) at the tag holes are removed from the model (CAD "
           "discrepancy); tag thickness 0.8 mm assumed")

    # v4.0 (engineering): the filter clamp bolt brackets come TAPPED (#8-32 UNC) — the v3.2 tapping step is removed. They are
    # picked up from the worktable (laid leg flat, holes up, as before) and fitted directly.
    TBL_Y = SHROUD_Y + TBL[1]                                                # worktable top
    brk_place = {}
    for i, b in enumerate(fcb_brackets):
        scr = [n for n in fcb_screws if b in U.A[n].get("contacts", [])]
        a_ = unit(U.A[scr[0]]["axis"]); rot = ((1, 0, 0), -90.0 if a_[2] > 0 else 90.0)
        C = np.array(U.A[b]["centre"], float)
        Rb = quat_to_mat_(rot); ext = np.ptp(np.array(U.A[b]["bbox"]).reshape(2, 3), axis=0)
        h = float(np.abs(Rb @ ext)[1])
        O = np.array([-176.6 + (i - 0.5) * 150.0, TBL_Y + h / 2 + 0.5, TBL[2]]) - C
        brk_place[b] = (O, rot, C)

    s = U.step(phase=6, phaseTitle=P6, title="Position the filter clamp bolt brackets",
               text="Take the two filter clamp bolt brackets (supplied tapped, #8-32 UNC) from the worktable and fit them at the top of the side panels, leg inside the side panel, threaded holes over the side panel holes.",
               speech="Take the two filter clamp bolt brackets from the worktable. They come already tapped. Fit them at the top of the side panels, leg inside the side panel, with the threaded holes over the side panel holes.",
               camera=dict(dir=[0.6, 0.7, 1.0]))
    s.prop(table)
    seated = []
    for b in fcb_brackets:
        O, rot, C = brk_place[b]; zs = 1 if U.A[b]["centre"][2] > 0 else -1
        opts = [([O, O + (0, 420, 0), (0, 420, 0), (0, 140, 0)], rot), ([O, O + (0, 420, 0), (0, 420, zs * 40), (0, 140, zs * 40), (0, 0, zs * 40)], rot)]
        path, tilt = choose_place(U, [b], opts, pivot=C, tilt_rate=1.4)
        s.place([b], path=path, tilt=tilt, tilt_rate=1.4, pivot=C, dur=2.6, final_allow={"Unit Body"})
        seated.append((s.t, np.asarray(U.A[b]["centre"], float)))
    # v4.1: the step label points at the INSTALLATION location of the bracket being fitted (its CAD position at the top of the side
    # panel), not at the moving bracket — it stays there while the bracket is carried from the worktable, then moves once (0.8 s,
    # eased) to the second bracket's location after the first is seated (camera.calloutAt: [t, x, y, z] m, model frame)
    (t1, c1), (_t2, c2) = seated
    s.camera["calloutAt"] = [[0.0, *[round(float(v) * M_, 5) for v in c1]], [round(t1, 3), *[round(float(v) * M_, 5) for v in c1]],
                             [round(t1 + 0.8, 3), *[round(float(v) * M_, 5) for v in c2]]]
    s.kit(fcb_brackets, (0, 420, 0))
    s.hw(fcb_brackets, "top of the side panels")
    s.flag("v4.0 (engineering): the filter clamp bolt brackets are supplied with their two holes tapped (#8-32 UNC) — the tapping step "
           "(v2.3–v3.2) is removed; they start on the worktable, leg flat, holes up")
    s.flag("Left side wall: the clearance holes of Pan Head Machine Screw (8) / (9) are about 0.5 mm off the screw axes in the CAD — confirm the hole positions")

    s = U.step(phase=6, phaseTitle=P6, title="Fasten the filter clamp bolt brackets",
               text="Fasten each bracket with two pan head machine screws through the side panel. Insert the two clamp bolts from below the bracket flange and run on their hex nuts; hold each bolt head with the wrench and tighten its nut with the drill and the 9/16 in deep socket over the bolt.",
               speech="Fasten each bracket with two pan head screws. Insert the clamp bolts from below the bracket flange and run on their nuts. Hold each bolt head with the wrench and tighten the nut with the drill.",
               camera=dict(dir=[0.6, 0.7, 1.0]))
    for n in fcb_screws: s.fastener(n, "screw", dur=0.7)
    s.drill(fcb_screws, af=6.35, depth=1.5, turns=4, hints=((0, -1, 0), (1, 0, 0)), bit="placeholder-hex")
    for n in ("Filter Clamp Hex Bolt", "Filter Clamp Hex Bolt (1)"):
        s.fastener(n, "bolt", engage=0.0, gap=30, dur=1.0, allow={"Filter Clamp Bolt Bracket", "Filter Clamp Bolt Bracket (1)"})
    for n in ("Hex Nut", "Hex Nut (1)"):
        s.fastener(n, "nut", side=TOP, gap=28, engage=4.0)
    for bolt, nut in (("Filter Clamp Hex Bolt", "Hex Nut (1)"), ("Filter Clamp Hex Bolt (1)", "Hex Nut")):
        s.wrench(bolt, side=(0, -1, 0), bolt=True, hold=True, approach="handle", hints=((0, 0, -1), (0, 0, 1), (1, 0, 0), (-1, 0, 0)))
        s.drill([nut])
        s.release_wrench()
    s.hw(fcb_screws + ["Filter Clamp Hex Bolt", "Filter Clamp Hex Bolt (1)", "Hex Nut", "Hex Nut (1)"], "filter clamp bolt brackets")
    s.flag(NO_BIT)

    # ---------------------------------------------------------------- PHASE 7
    s = U.step(phase=7, phaseTitle=P7, title="Coil the motor cable and secure it with two cable ties",
               text="Bring the wired connector to the lower left of the back panel and coil the spare motor cable on the back panel in two turns as shown. Secure it with two cable ties wrapped round the cable — one where the cable from the L-connector meets the coil, one at the lower right of the coil — pull them tight and cut the tails.",
               speech="Bring the wired connector to the lower left of the back panel and coil the spare motor cable in two turns. Secure it with two cable ties wrapped round the cable, one where the cable from the L-connector meets the coil and one at the lower right of the coil. Pull them tight and cut the tails.",
               camera=dict(dir=[-1, 0.2, 0.25]))
    s.leads_reset_time()
    t0 = s.t; D = 4.2
    # v2.4: the connector moves exactly with the cable end — same eased parameter as the jacket morph (runtime ease), dense
    # linear keys for the hood, the insert, its buttons and the leads' base offset
    CON = HOOD_ALL + [CONNECTOR] + BUTTONS
    sm = lambda u: 4 * u ** 3 if u < 0.5 else 1 - (-2 * u + 2) ** 3 / 2      # = the runtime's ease() (UnitRig.js)
    us = np.linspace(0, 1, 25)
    for n in CON:
        s._track(n); s._key(n, 0, T_W); s._key(n, t0, T_W)
        for u in us[1:]: s._key(n, t0 + D * u, T_W * (1 - sm(u)), ease=0)
    s._check("wired connector to the lower left of the back panel", s._group_mesh(CON),
             [delta_matrix(T_W * (1 - sm(u)), ID_Q, (0, 0, 0), (0, 1, 0), 0) for u in np.linspace(0, 1, 30)], final_allow={"Back Panel"}, n_final=4)
    s._install(CON)
    s.cable("motor cable", route, S.STRIP.jacket_od, S.STRIP.jacket_colour, "jacket", "motor cable (outer jacket, nine leads inside)",
            trim=[[0.0, S.STRIP.conductor_len]], morph=dict(points=[list(map(float, p)) for p in loop], t=[round(t0, 3), round(t0 + D, 3)]))
    for k in LEAD_COLOUR:
        U.leads[k]["extra"]["base"] = [[round(t0 + D * u, 3), *map(float, -T_W * sm(u))] for u in us]
    s.leads_fx()
    s._shot(t0, (CX.BACK_FACE_X - 40, -60.0, 40.0), radius=170, kind="wide", preferred=(-1, 0.2, 0.25))
    s.t = t0 + D + 0.4
    check_path(s, "coiled on the back panel", trim_end(loop, S.STRIP.conductor_len), S.STRIP.jacket_od / 2 - 0.25, _jacket_allow)
    # v2.5: the coiled jacket never passes through itself (passes side by side or riding over one another)
    from scipy.spatial import cKDTree
    C_ = np.asarray(trim_end(loop, S.STRIP.conductor_len), float); pairs = [(i, j) for i, j in cKDTree(C_).query_pairs(S.STRIP.jacket_od - 0.25) if abs(i - j) > 6]
    s.checks.append(dict(what="coiled cable: no pass through another (jacket Ø8 mm)", samples=len(C_), clear=not pairs,
                         collisions=({"motor cable": round(S.STRIP.jacket_od - min(float(np.linalg.norm(C_[i] - C_[j])) for i, j in pairs), 2)} if pairs else {})))
    for tie, lab in ((TIE1, "cable tie 1: where the cable meets the coil"), (TIE2, "cable tie 2: lower right of the coil")):
        cs, tg = strands_at(loop, _panel(tie))
        gap = min(float(np.linalg.norm(a - b)) for i, a in enumerate(cs) for b in cs[i + 1:])
        s.checks.append(dict(what=f"{lab}: closes round {len(cs)} cable passes, side by side ({gap:.1f} mm apart)", samples=1,
                             clear=len(cs) >= 2 and S.STRIP.jacket_od - 0.3 <= gap <= S.STRIP.jacket_od + 1.0, collisions={}))
        s.ziptie(cs, [S.STRIP.jacket_od / 2] * len(cs), tangent=tg, up=(-1, 0, 0), label=lab, head_dir=(-1, 0, 0),
                 shot=(70, (-1, 0.2, 0.1)))
    s.hw(HOOD_ALL + [CONNECTOR], "cable end, lower left of the back panel")
    s.focus = [HOOD]
    s.flag("Cable coil (two turns) and the connector position measured on the CableDisposition photographs (rectified on the back panel, "
           "±5 mm); v2.5: the two cable tie positions from the ZipTieLocation photograph (proportions of the coil, ±8 mm), the two passes "
           "brought together at each tie; tie size not specified — generic 2.5 mm nylon ties")
    s.flag("The mating supply-side connector housing (with the locking lever) is not in the supplied data: the connection to the supply and "
           "the lock are not animated (separate-body connector model pending)")

    gauge = "Pressure Gauge"; GZ, GY = -138.478, -32.499
    s = U.step(phase=7, phaseTitle=P7, title="Tap the gauge mounting hole",
               text="Through the front of the gauge box, tap the gauge mounting hole in the gauge mounting panel to a 1/4 in NPT thread (the gauge entrance thread) with the drill and the 1/4 in NPT tap, keeping the tap square to the panel, then reverse it out and clear the chips.",
               speech="Through the front of the gauge box, tap the gauge mounting hole with the drill and the quarter inch NPT tap, for the gauge's quarter inch NPT entrance thread, keeping the tap square to the panel. Then reverse it out and clear the chips.",
               camera=dict(dir=[0.9, 0.25, -0.9]))
    s.tap([dict(part="Gauge Mounting Panel", entry=np.array([-38.74, GY, GZ]), axis=np.array([-1.0, 0.0, 0.0]), depth=0.91, through=[])],
          hints=((0, 1, 0), (0, 0, -1), (0, -1, 0)), diameter=13.5, thread="1/4 in NPT")
    s.focus = ["Gauge Mounting Panel"]
    s.flag("Gauge entrance thread 1/4 in NPT (engineering v2.9; consistent with the measured mounting hole Ø11.1 mm = 7/16 in, the tap "
           "drill of a 1/4-18 NPT thread, and the gauge stem Ø13.5 mm) — the supplied tap model is shown resized to Ø13.5 mm")

    s = U.step(phase=7, phaseTitle=P7, title="Install the pressure gauge and its box cover",
               text="Fit the pressure gauge into the tapped gauge mounting hole from the front. Through the side opening of the gauge box, put the wrench on the flats of the gauge stem and tighten the gauge, dial upright. Then fit the gauge box cover over the side opening and fasten it with its two pan head machine screws.",
               speech="Fit the pressure gauge into the tapped hole from the front. Through the side opening of the gauge box, tighten it with the wrench on the flats of its stem, dial upright. Then fit the gauge box cover and fasten it with its two screws.",
               camera=dict(dir=[0.9, 0.25, -0.9]))
    U.A[gauge].update(axis=[1.0, 0.0, 0.0], head=[-26.0, GY, GZ], tip=[-38.0, GY, GZ], length=12.0, across_flats=[13.56], contacts=["Gauge Mounting Panel", "Gauge Box Enclosure", "Unit Body"])
    TOT = 90.0
    tr = s._track(gauge, axis=(1, 0, 0), pivot=(0.0, GY, GZ))
    s._key(gauge, 0, (140, 0, 0), ang=math.radians(TOT)); s._key(gauge, s.t, (140, 0, 0), ang=math.radians(TOT))
    s._shot(s.t, (-10, GY, GZ), radius=90, kind="wide", axis=(1, 0, 0))
    s._key(gauge, s.t + 1.8, (0, 0, 0), ang=math.radians(TOT), ease=1)
    s._check("place Pressure Gauge", s.u.world.mesh[gauge], [delta_matrix((140 * (1 - u), 0, 0), ID_Q, (0, GY, GZ), (1, 0, 0), math.radians(TOT)) for u in np.linspace(0, 1, 30)],
             final_allow={"Gauge Mounting Panel", "Gauge Box Enclosure", "Unit Body"}, n_final=6)
    s.t += 1.8; s._install([gauge])
    s.wrench(gauge, side=(1, 0, 0), total_deg=TOT, swing_deg=45, approach="handle", centre=(-32.0, GY, GZ),
             hints=((0, 0, -1), (0, -1, 0), (0, 1, 0)))
    s.place(["Gauge Box Cover"], path=[(0, 0, -120)], dur=1.6, final_allow={"Unit Body", "Gauge Box Enclosure"})
    for n in gauge_screws: s.fastener(n, "screw", dur=0.8)
    s.drill(gauge_screws, af=6.35, depth=1.5, turns=4, hints=((0, -1, 0), (1, 0, 0)), bit="placeholder-hex")
    s.needle(gauge, GAUGE_FACE, (1, 0, 0), GAUGE_ZERO, [(0.0, 0.0)], kit=True)   # v2.5: pointer at rest (not in the CAD gauge)
    s.hw(["Gauge Box Cover"] + gauge_screws, "gauge box side opening")
    s.flag("Gauge tubing / pressure connection is not in the CAD — engineering confirmation; the gauge is turned 90° by its stem flats "
           "(13.6 mm across, measured) to finish dial-upright — tightening torque not specified"); s.flag(NO_BIT)
    s.flag("v2.3 (engineering): gauge installation moved before the electrical verification, right after the cable is secured")

    s = U.step(phase=7, phaseTitle=P7, title="Apply the level sticker and check the pressure gauge",
               text="Apply the level sticker on the gauge dial, centred on the pointer, white to green to red from the zero mark. Then, before the electrical test, check the pressure gauge: it is tight in its hole, the dial is upright and readable through the gauge box, and the needle rests at zero with the unit off.",
               speech="Apply the level sticker on the gauge dial, centred on the pointer, white, then green, then red from the zero mark. Then, before the electrical test, check the pressure gauge. It is tight in its hole, the dial is upright and readable, and the needle rests at zero with the unit off.",
               camera=dict(dir=[0.95, 0.2, -0.5]))
    s.meta["check"] = dict(icon="look", text="Level sticker on the dial; gauge tight, dial upright and readable, needle at zero with the unit off.")
    s._shot(0.0, (-20.0, GY, GZ), radius=150, kind="overview", preferred=(0.95, 0.2, -0.5))
    s.t = 1.2
    s._shot(s.t - 0.4, (GAUGE_FACE[0], GY, GZ), radius=48, kind="detail", preferred=(1.0, 0.12, -0.18))
    s.sticker("gauge-level", "gauge-level.png", (GAUGE_FACE[0] - 1.05, GY, GZ), (1, 0, 0), (0, 1, 0), 53.0, 53.0, attach=gauge, dur=2.0)
    s.wait(3.5)
    s.focus = [gauge]
    s.flag("v2.5 (engineering): level sticker on the gauge dial, from the StickerLevel_Gaudge photograph — band layout (white / green / red, "
           "angles and radii) and colours measured on the photograph and the sticker re-drawn at 20 px/mm (the photograph is 163 px, too "
           "small to use as the texture; extract_labels.py --gauge); the dial's printed logo is not part of the sticker and is not shown")
    s.flag("v2.4 (engineering): gauge check before the electrical test — the gauge reading range and its pressure connection are not in the "
           "supplied data (text only); v2.5: the pointer is not in the CAD gauge model — a pointer after the photograph is shown")

    # ---------------------------------------------------------------- PHASE 8 (v2.5: the Fibre Bed Filter goes in BEFORE the electrical test)
    s = U.step(phase=8, phaseTitle=P8, title="Install the Fibre Bed Filter",
               text="Lower the Fibre Bed Filter module, gasket down, into the top compartment and seat it evenly on the filter base.",
               speech="Lower the fibre bed filter, gasket down, into the top compartment and seat it evenly on the filter base.",
               camera=dict(dir=[0.9, 1.0, 0.8]))
    s.place(fbf, path=[(0, 460, 0)], dur=3.0, label="Fibre Bed Filter module", final_allow={"Filter Base", "Unit Body"})
    s.flag("v2.5 (engineering): Fibre Bed Filter installed before the electrical verification (moved from after it)")

    s = U.step(phase=8, phaseTitle=P8, title="Electrical system verification",
               text="Carry out the approved electrical test procedure. Run the motor briefly: the impeller must turn freely in the direction of the arrow (counter-clockwise seen from above), drawing air in below the impeller and up through the unit. Listen carefully while it runs: it should rotate smoothly, without abnormal friction or rubbing noise. With the motor running, the gauge needle must rise into the green band and stay there.",
               speech="Carry out the approved electrical test procedure. Run the motor briefly. The impeller must turn freely in the direction of the arrow, counter-clockwise seen from above, drawing air in below the impeller and up through the unit. Listen carefully while it runs: it should turn smoothly, without any rubbing or friction noise. With the motor running, the gauge needle must rise into the green band and stay there.",
               camera=dict(dir=[0.9, 0.9, 0.7], xray=True, callout="fixed"))   # v2.6: the step label stays put while the impeller spins
    s.meta["check"] = dict(icon="listen", text="Listen while the impeller runs: smooth rotation, no abnormal friction or rubbing noise.")
    mp = U.A["Impeller Drive Motor"]["centre"]
    s._shot(s.t + 2.6, (mp[0], 20.0, mp[2]), radius=330, kind="wide")     # the whole air path, filters to the top
    s.spin(wheel, pivot=(mp[0], 0, mp[2]), axis=(0, 1, 0), turns=14, dur=6.0,
           arrow=dict(centre=(mp[0], -40.0, mp[2]), radius=150.0),
           airflow=dict(paths=airflow_paths(mp), allow=AIR_POROUS | set(wheel)), run_on=GAUGE_RUN)
    # v2.5: then the gauge while the motor keeps running — the pointer rises into the green band and fluctuates slightly there
    t_g = s.t + 0.2
    s.camera["xrayUntil"] = round(t_g - 0.3, 3)                      # the unit closed again: the gauge is read from the front
    s._shot(t_g, (GAUGE_FACE[0], GY, GZ), radius=52, kind="detail", preferred=(1.0, 0.12, -0.18))
    s.needle(gauge, GAUGE_FACE, (1, 0, 0), GAUGE_ZERO, gauge_reading(t_g + 0.9, GAUGE_RUN - 1.2))
    s.t += GAUGE_RUN
    s.focus = wheel + ["Impeller Drive Motor", gauge]
    s.flag("Impeller rotation: backward-curved centrifugal wheel (8 blades, tips trailing) — it turns counter-clockwise seen from above "
           "(positive about the vertical axis), the sense that gives its rated flow. Air enters from below through the stage filters and the "
           "inlet bellmouth into the eye, leaves the wheel radially and rises around the motor through the impeller guard to the Fibre Bed "
           "Filter (engineering: the air must flow up). Confirm against the motor's direction arrow; no test procedure, current or "
           "acceptance criteria were supplied")

    s.flag("v2.5 (engineering): after the impeller animation the gauge pointer rises into the green band and fluctuates slightly (about "
           "±2°) round its operating position while the motor keeps running — the operating pressure itself is not specified (green band "
           "of the level sticker only)")

    s = U.step(phase=8, phaseTitle=P8, title="Remove the Fibre Bed Filter",
               text="With the motor off, lift the Fibre Bed Filter straight up out of the top compartment, clear of the clamp bolts, and set it down on the worktable.",
               speech="With the motor off, lift the fibre bed filter straight up out of the top compartment, clear of the clamp bolts, and set it down on the worktable.",
               camera=dict(dir=[0.85, 1.0, 0.75]))
    s.prop(table)
    s.needle(gauge, GAUGE_FACE, (1, 0, 0), GAUGE_ZERO, [(0.0, 0.0)])            # motor off: pointer back at zero
    fb = np.array([U.A[n]["bbox"] for n in fbf]); fb_lo, fb_hi = fb[:, :3].min(0), fb[:, 3:].max(0)
    tb = table[0]; y_set = tb["max"][1] - fb_lo[1] + 0.5
    x_set = (tb["min"][0] + tb["max"][0]) / 2 - (fb_lo[0] + fb_hi[0]) / 2; z_set = (tb["min"][2] + tb["max"][2]) / 2 - (fb_lo[2] + fb_hi[2]) / 2
    LIFT_F = 470.0                                                    # filter bottom clear above the top of the clamp bolts
    s.remove(fbf, [(0, LIFT_F, 0), (x_set, LIFT_F, z_set), (x_set, y_set, z_set)], dur=4.6, label="Fibre Bed Filter out of the unit, onto the worktable")
    s._shot(s.t - 0.6, ((fb_lo + fb_hi) / 2) + (x_set, y_set, z_set), radius=260, kind="result", preferred=(0.85, 0.8, 0.75))
    s.wait(0.8)
    s.focus = fbf
    s.flag("v2.5 (engineering): after the electrical verification the Fibre Bed Filter is taken out again and set aside; the filter clamp and "
           "its two knobs are not fitted (the stored units in the StorageMistFit photograph show the clamp bolts only) — they are packed with the "
           "filter (components view only)")

    s = U.step(phase=9, phaseTitle=P9, title="Final assembly overview",
               text="The Mist-Fit 550 is complete. Check that every component, fastener, tightening mark, gasket and label is in place and that the filter cover is secure. The Fibre Bed Filter, the filter clamp and its knobs stay off the unit for storage.",
               speech="The Mist-Fit five fifty is complete. Check that every component, fastener, tightening mark, gasket and label is in place, and that the filter cover is secure. The fibre bed filter, the filter clamp and its knobs stay off the unit for storage.",
               camera=dict(dir=[1, 0.5, 0.85], wide=True))
    s.wait(4.0)
    s.focus = [n for n in U.A if n not in fbf and n not in CLAMP_LOOSE]

    # v2.5 (engineering, StorageMistFit photograph): the finished unit goes to its storage place in the workshop
    s = U.step(phase=9, phaseTitle=P9, title="Move the unit to workshop storage",
               text="Move the completed unit to its storage place in the workshop: lift it onto the storage rack beside the other finished units, back panel facing the aisle, square and in line with the row.",
               speech="Move the completed unit to its storage place in the workshop. Lift it onto the storage rack beside the other finished units, with the back panel facing the aisle, square and in line with the row.",
               camera=dict(dir=[-0.75, 0.38, -0.55], wide=True, noShadow=True, result=False))
    boxes, slots, path = storage_layout(U)
    t0 = 0.9
    move = [[0.0, 0, 0, 0], [t0, 0, 0, 0]]
    tt = t0
    for (p0, p1), d in zip(zip(path[:-1], path[1:]), STORE_SEG_DUR):
        tt += d; move.append([round(tt, 3), *p1])
    # left out of the stored copies: parts inside the closed body (behind the door and panels) and the insert inside the hood
    interior = [n for n, p in U.A.items() if p["bbox"][0] > -378.5 and p["bbox"][3] < -1.0 and p["bbox"][1] > -315.0 and p["bbox"][4] < 95.0
                and p["bbox"][2] > -187.0 and p["bbox"][5] < 187.0] + [CONNECTOR] + BUTTONS
    s.storage(boxes, slots, move, skip=interior)
    check_storage(s, U, boxes, slots, path)
    s._shot(0.0, (-650.0, 120.0, 700.0), radius=1350, kind="overview", preferred=(-0.55, 0.45, -0.7))
    s._shot(t0 + STORE_SEG_DUR[0] + 0.4, (-700.0, 380.0, 350.0), radius=1250, kind="overview", preferred=(-0.6, 0.42, -0.68))
    s._shot(tt + 0.2, (STORE_DX - 250.0, STORE_DECK - 316.76 + 300.0, 1150.0), radius=1650, kind="result", preferred=(-0.75, 0.38, -0.55))
    s.t = tt + 1.8
    s.focus = [n for n in U.A if n not in fbf and n not in CLAMP_LOOSE]
    s.flag("v2.5 (engineering): workshop storage after the StorageMistFit photograph — pallet rack (orange step beams, galvanised uprights, "
           "wooden deck with a green edge) and five more finished units in a row, back panels facing the aisle; rack and spacing dimensions "
           "approximate (from the photograph: deck about 760 mm high, units 56 mm apart); the handling method (two people, lift table or "
           "fork truck) is not specified — the unit is shown lifted, carried and set down")

    # v2.6: the general call to action of every step (right-hand step list): the main action, one line, imperative
    for st in U.steps:
        st.meta["action"] = STEP_ACTIONS[st.meta["title"]]
    assert len(STEP_ACTIONS) == len(U.steps), "a call to action without its step (title changed?)"
    return U


# --------------------------------------------------------------------------- v2.2 geometry helpers
STICKER_W, STICKER_H = 102.0, 34.0
DATUM = (0.3, 316.8, 189.3)        # top-left corner of the front panel seen from the front (x = 0 face)


def _inch(mm): return f"{mm / 25.4:.2f} in"


def decal_dims(U, did):
    """Vertical: front-panel top edge to the decal's top edge; horizontal: the panel's left edge (z = +189.3) to the
    decal's left edge — the decal's measured position (decals.json)."""
    d = U.decals[did]; x = 0.3
    zl, yt = d["zLeft"], d["yTop"]
    zv = DATUM[2] - 13.0                                  # vertical dimension lines along the left margin
    return [dict(a=(x, DATUM[1], zl), b=(x, yt, zl), line=(x, 0, zv), normal=(1, 0, 0), up=(0, 0, 1), text=_inch(DATUM[1] - yt)),
            dict(a=(x, yt, DATUM[2]), b=(x, yt, zl), line=(x, yt + 4.5, 0), normal=(1, 0, 0), up=(0, 1, 0), text=_inch(DATUM[2] - zl), below=True)]


def sticker_dims(face_x, fb):
    """Same convention on the filter front face (CAD frame, attached to the filter): datum = its top-left corner seen
    from the front."""
    x = face_x + 0.3; top = fb[4]; left = 171.45; zl = STICKER_W / 2; yt = (fb[1] + fb[4]) / 2 + STICKER_H / 2
    return [dict(a=(x, top, zl), b=(x, yt, zl), line=(x, 0, zl + 10), normal=(1, 0, 0), up=(0, 0, 1), text=_inch(top - yt)),
            dict(a=(x, yt, left), b=(x, yt, zl), line=(x, top + 7, 0), normal=(1, 0, 0), up=(0, 1, 0), text=_inch(left - zl))]


def door_tape_strips():
    """Gasket tape strips on the door's back face (x = 7.188), centrelines: the two long (top / bottom) strips across the door,
    then the two short ones between them (filter opening y -259 … -139, z ±173; door y -283.7 … -113.8, z ±188.9)."""
    w = S.GASKET.tape_w; x = 7.188; zf = 188.9 - 1.0
    yt = -139.0 + w / 2; yb = -258.3 - w / 2; zs = zf - w / 2
    return [((x, yt, zf), (x, yt, -zf)), ((x, yb, -zf), (x, yb, zf)),
            ((x, -139.0 - 0.3, zs), (x, -258.3 + 0.3, zs)), ((x, -258.3 + 0.3, -zs), (x, -139.0 - 0.3, -zs))]


DOOR_FRAME_OUTLINE = (-257.47, -140.0, 161.13)      # Door Frame on the door's back face (CAD bbox): y min, y max, z half-width


# --------------------------------------------------------------------------- v2.5 gauge pointer, packed parts, storage
GAUGE_FACE = (15.4, -32.499, -138.478)   # pointer pivot just above the dial face (x 14.22, ray-cast on the CAD gauge), dial centre
GAUGE_ZERO = (0.0, 0.0, 1.0)             # the pointer at rest points to 9 o'clock seen from the front (StickerLevel photograph)
GAUGE_RUN = 5.0                          # s the motor keeps running after the impeller animation while the gauge is read
GAUGE_GREEN = (39.0, 117.5)              # green band, degrees clockwise from the zero mark (photograph)
GAUGE_READING = 72.0                     # operating position shown (in the green band; the operating pressure is not specified)
CLAMP_LOOSE = {"Filter Clamp": (0.0, 1000.0, 0.0), "Filter Clamp Knob": (0.0, 1040.0, 0.0), "Filter Clamp Knob (1)": (0.0, 1040.0, 0.0)}
STORE_DECK = 760.0                       # mm: rack deck top above the floor (photograph, approximate)
STORE_DX, STORE_PITCH, STORE_N = -1300.0, 480.0, 6     # unit offset to the rack row, slot pitch along the row, units in the row
STORE_SEG_DUR = (1.6, 2.8, 1.1)          # s: lift, carry, set down


def gauge_reading(t0, dur, rate=20.0):
    """Pointer keys [(t, angle rad)] (runtime rotation: negative = clockwise seen from the front): at rest until t0, rises with a
    small overshoot to GAUGE_READING, then fluctuates slightly round it (two incommensurate sines, slowly varying amplitude, kept
    inside the green band) until t0 + dur."""
    keys = [(0.0, 0.0), (t0, 0.0)]
    rise = 1.4
    for k in range(1, int(rise * rate) + 1):
        u = k / (rise * rate); e = 1 - (1 - u) ** 3
        keys.append((t0 + u * rise, -math.radians(GAUGE_READING * e + 4.0 * math.sin(math.pi * u) * u)))
    t = t0 + rise
    while t < t0 + dur - 1e-6:
        t = min(t0 + dur, t + 1.0 / rate); s = t - t0 - rise
        amp = 1.0 + 0.6 * math.sin(2 * math.pi * 0.23 * s + 0.7)
        d = amp * (1.4 * math.sin(2 * math.pi * 2.1 * s) + 0.8 * math.sin(2 * math.pi * 3.37 * s + 1.3))
        a = min(max(GAUGE_READING + d, GAUGE_GREEN[0] + 4), GAUGE_GREEN[1] - 4)
        keys.append((t, -math.radians(a)))
    return keys


def storage_layout(U):
    """Pallet rack (boxes, mm) with the row of stored units: slot 0 (nearest the camera end) is this unit's, slots 1-5 the copies."""
    y_f = min(p["bbox"][1] for p in U.A.values())                     # floor under the unit
    y_d = y_f + STORE_DECK
    xf, xb = STORE_DX - 429.4 - 30.0, STORE_DX - 429.4 - 30.0 + 1070.0   # aisle edge of the deck (backs of the units 30 mm in), back edge
    z0, z1 = -212.0 - 80.0, (STORE_N - 1) * STORE_PITCH + 212.0 + 80.0
    beam = dict(colour="#d9531e", rough=0.5, metal=0.3); up = dict(colour="#a8afb7", rough=0.45, metal=0.55)
    boxes = [dict(min=[xf, y_d - 19.0, z0], max=[xb, y_d, z1], colour="#c7a36a", rough=0.9, metal=0.0),           # wooden deck
             dict(min=[xf, y_d - 19.0, z0], max=[xf + 12.0, y_d + 0.6, z1], colour="#2f7d4e", rough=0.6, metal=0.0),  # green edge
             dict(min=[xf - 50.0, y_d - 110.0, z0], max=[xf, y_d, z1], **beam), dict(min=[xb, y_d - 110.0, z0], max=[xb + 50.0, y_d, z1], **beam)]
    for xa, xc in ((xf - 50.0, xf + 26.0), (xb - 26.0, xb + 50.0)):
        for za, zc in ((z0 - 76.0, z0), (z1, z1 + 76.0)):
            boxes.append(dict(min=[xa, y_f, za], max=[xc, y_d + 1150.0, zc], **up))                              # uprights
    for za, zc in ((z0 - 60.0, z0 - 16.0), (z1 + 16.0, z1 + 60.0)):
        for y in (y_f + 150.0, y_d - 320.0):
            boxes.append(dict(min=[xf + 26.0, y - 15.0, za], max=[xb - 26.0, y + 15.0, zc], **up))                 # frame ties
    slots = [[STORE_DX, STORE_DECK, STORE_PITCH * k] for k in range(1, STORE_N)]
    path = [[0.0, 0.0, 0.0], [0.0, STORE_DECK + 40.0, 0.0], [STORE_DX, STORE_DECK + 40.0, 0.0], [STORE_DX, STORE_DECK, 0.0]]
    return boxes, slots, path


def check_storage(s, U, boxes, slots, path, n=40):
    """The carried unit (bounding box of the finished unit) against the rack boxes and the stored units, along its path."""
    keep = [p for nm, p in U.A.items() if nm not in U.loose and U.A[nm]["group"] != "HepaFilter"]
    lo = np.min([p["bbox"][:3] for p in keep], axis=0); hi = np.max([p["bbox"][3:] for p in keep], axis=0)
    obst = [(np.array(b["min"]), np.array(b["max"]), "rack") for b in boxes] + [(lo + np.array(o), hi + np.array(o), "stored unit") for o in slots]
    worst = {}
    P = [np.array(p, float) for p in path]
    for k in range(len(P) - 1):
        for u in np.linspace(0, 1, n):
            o = P[k] + (P[k + 1] - P[k]) * u; a, b = lo + o, hi + o
            for mn, mx, nm in obst:
                pen = np.minimum(b, mx) - np.maximum(a, mn)
                if (pen > 0.5).all(): worst[nm] = max(worst.get(nm, 0.0), float(pen.min()))
    s.checks.append(dict(what="unit carried onto the storage rack (clear of the rack and the stored units)", samples=n * (len(P) - 1),
                         clear=not worst, collisions={k: round(v, 2) for k, v in worst.items()}))


def door_tape_inner_edge():
    """Path of the silicone bead along the inner edge of the tape. v2.4: the bead runs OUTSIDE the Door Frame outline
    (clear by its radius + 0.15 mm) — between the frame and the tape, over the tape's inner edge (1 – 1.4 mm gap).
    The bead's corners are rounded by 2 mm only, so they stay clear of the frame's (square) corners as well."""
    e = S.SEALANT.joint_d / 2 + 0.15; x = 7.188
    yb, yt, zf = DOOR_FRAME_OUTLINE
    y1, y0, z0 = yt + e, yb - e, zf + e
    return [np.array(p) for p in ((x, y1, z0), (x, y1, -z0), (x, y0, -z0), (x, y0, z0))]


def door_gasket_rect():
    """Gasket centreline on the access door's back face (x = 7.2): 0.5 mm outside the filter opening of the body
    (y -259 … -139, z ±173, measured by ray casts on the body's front face), section centred 3.6 mm in."""
    s = S.GASKET.section; e = 0.5 + s / 2; x = 7.188
    y0, y1, z0 = -259.0 - e, -139.0 + e, 173.0 + e
    return [np.array(p) for p in ((x, y1, z0), (x, y1, -z0), (x, y0, -z0), (x, y0, z0))]


def tap_entry(U, screw, bracket):
    """Where the tap meets the bracket leg (ray along the screw axis) and the leg thickness (mm)."""
    import trimesh
    from trimesh.ray.ray_triangle import RayMeshIntersector
    p = U.A[screw]; a = unit(p["axis"]); head = np.asarray(p["head"], float)
    m = trimesh.Trimesh(U.world.mesh[bracket].vertices, U.world.mesh[bracket].faces, process=False)
    I = RayMeshIntersector(m)
    hits = []
    for off in ((0, 0), (1.0, 0), (-1.0, 0), (0, 1.0), (0, -1.0)):        # just outside the Ø3.3 hole wall
        u, v = (np.array([1.0, 0, 0]), np.array([0, 1.0, 0])) if abs(a[2]) > 0.5 else (np.array([0, 0, 1.0]), np.array([0, 1.0, 0]))
        o = head + a * 30 + (u * off[0] + v * off[1]) * 2.2
        loc, ri, ti = I.intersects_location([o], [-a], multiple_hits=True)
        if len(loc): hits.append(sorted(float((L - head) @ -a) for L in loc))
    ds = [h for h in hits if len(h) >= 2]
    near, far = (min(h[0] for h in ds), max(h[-1] for h in ds)) if ds else (0.0, 2.0)
    return head - a * near, round(far - near, 2)
