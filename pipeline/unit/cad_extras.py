"""
cad_extras.py — placements and sizes of the parts added to the unit CAD by merge_cad.py (v2.3, v2.4)
=============================================================================================

Plain data shared by merge_cad.py (geometry) and steps_unit.py (animation). Model frame: mm, Y up,
front = +X, back panel outer face x = -378.6; seen from behind the unit, the viewer's left is -Z.

Measured on the supplied photographs (perspective-rectified with homographies fitted to parts whose CAD
positions are known — back panel rivets, the data-tag screws, the motor mounting bolts; residuals < 1 mm),
NOT drawing values — every value below is flagged in the engineering report.
"""

BACK_FACE_X = -378.6

# ---- v2.4: connector hood = the supplied ILME TMAV 06 L25 hood + M20 cable gland (TMAV-06-L25_M20-Gland_Assembly.stp,
# three solids: hood, gland body, gland nut). Hood frame: z = hood axis (open end z -0.5, gland nut top z 115.5),
# axis at (68.5, 223.0); long side (79 mm, locking pegs at its ends) along x, broad faces normal to y.
# CableDisposition / StickerPlug photographs: the hood hangs at the lower left of the back panel with a broad face
# against the panel (the locking pegs left and right) — so hood x runs along the panel (model z), hood y is normal to
# the panel (model x) and the hood axis is vertical (model y), gland up. Open end at the photographed height.
HOOD = dict(name="Connector Hood", axis_local=(68.5, 223.0, -0.5), axis_x=-404.5, axis_z=-17.6, y_open=-204.0,
            R=((0, 1, 0), (0, 0, 1), (1, 0, 0)),          # rows: model x, y, z from hood x, y, z
            gland_z=(75.0, 122.75),                         # gland body + nut, hood frame (cable passes along the axis); v4.3: M25 —
                                                            # the supplied gland (77.3–115.5) scaled 25/20 about its seat (86.5)
            rgb=(0.14, 0.15, 0.16), gland_rgb=(0.010, 0.010, 0.011))
HOOD["y_top"] = HOOD["y_open"] + (HOOD["gland_z"][1] - HOOD["axis_local"][2])   # top of the gland nut
HOOD_PARTS = (HOOD["name"], "M20 Cable Gland Body", "M20 Cable Gland Nut")       # supplied CAD names (v4.3: shown as M25, steps_unit.CAD_RENAME)

# ---- v2.4: ILME CSHM 06 insert with its six SQUICH actuator buttons as separate bodies (supplied
# Electrical_Connector_cshm_06.step: 7 solids — insert body with the male contacts and fixing screws, six
# buttons). Seated in the hood: its four fixing screws (35.75 / 78.85, 15.18 / 42.18 — 43.1 x 27.0 mm) on the
# hood's four bosses (46.5 / 90.5, 209.5 / 236.5 — 44 x 27 mm, size "44.27"), flange top (z -4.4) on the boss
# faces (z 8.5): insert -> hood frame translation below (checked: 0.1 mm clear of the hood).
CONNECTOR = dict(centre_local=(57.3, 28.68, 0.6), in_hood=(68.5 - 57.3, 223.0 - 28.68, 12.9))
CONNECTOR_RGB = (0.62, 0.64, 0.66)                         # grey thermoplastic insert
BUTTON_RGB = (0.92, 0.30, 0.02)                            # orange actuator buttons (linear RGB)
# Terminal numbering — from the photographs on the supplied wiring drawing (MF550_MF1050_MF1950_MF560_MF750,
# rev A): seen on the wire side, contacts 1-2-3 in one row and 4-5-6 in the other, 1 and 4 at the end with the
# PE screw terminal (the model's PE screw is at +x). Insert frame (x, y) of the wire cavities:
TERMINALS = {"1": (64.0, 23.93), "2": (57.3, 23.93), "3": (50.6, 23.93),
             "4": (64.0, 33.43), "5": (57.3, 33.43), "6": (50.6, 33.43)}
PE_SCREW = dict(head=(73.25, 28.68, 1.8), axis=(1, 0, 0))   # PE clamp screw, insert frame (driven from +x)
FIX_SCREWS = ((35.75, 15.18), (78.85, 15.18), (35.75, 42.18), (78.85, 42.18))   # heads at z -7.95 (mating side)
BUTTON_TOP_Z = 20.6                                        # buttons closed (CAD pose); wire face z 15.1


def _np():
    import numpy as np
    return np


def hood_matrix():
    """4x4: hood frame -> model frame (mm)."""
    np = _np(); H = HOOD; R = np.array(H["R"], float); a = np.array(H["axis_local"], float)
    M = np.eye(4); M[:3, :3] = R; M[:3, 3] = np.array([H["axis_x"], H["y_open"], H["axis_z"]]) - R @ a
    return M


def insert_matrix():
    """4x4: insert frame (supplied model) -> model frame (mm), insert seated in the hood."""
    np = _np(); T = np.eye(4); T[:3, 3] = CONNECTOR["in_hood"]
    return hood_matrix() @ T


def insert_point(p):
    np = _np(); return (insert_matrix() @ np.array([*p, 1.0]))[:3]


# ---- Data tag (Aeroex nameplate): BackSticker photographs + work instruction ("rivet data tag to unit").
# v2.4: riveted (engineering) — two rivets (copies of the CAD's own back panel closed-end rivet) in the tag holes
# where the CAD has back panel pan head machine screws (10)/(11) (left out of the tutorial: CAD discrepancy).
# Size measured 100.4 x 50.4 mm.
DATA_TAG = dict(name="Data Tag", centre=(-0.7, 214.4), width=100.4, height=50.4, thickness=0.8,
                hole_d=4.5, holes=((46.434, 215.151), (-46.434, 215.151)), rgb=(0.012, 0.012, 0.013))

# ---- L-connector group: black (engineering v2.3), industrial satin black (linear RGB)
L_CONNECTOR_PARTS = ("NPTA12_L_body_with_seal", "NPTA12_o_ring", "NPTA12_sealing_nut", "NPTA12_locknut")
L_CONNECTOR_RGB = (0.010, 0.010, 0.011)

# ---- v2.4: CAD parts the tutorial leaves out (engineering: the CAD contradicts the real unit) — kept in the
# model file, never shown: the six bellmouth nuts (the bellmouth is held by six machine screws, no nuts) and the
# two back panel screws at the data tag holes (the tag is riveted there).
EXCLUDED = {"Hex Flange Nut", "Hex Flange Nut (1)", "Hex Flange Nut (2)", "Hex Flange Nut (3)", "Hex Flange Nut (4)",
            "Hex Flange Nut (5)", "Pan Head Machine Screw (10)", "Pan Head Machine Screw (11)",
            # v2.5: the six bellmouth hex flange bolts are replaced by the machine screw model of step 21 (BM_SCREWS)
            "Hex Flange Bolt (7)", "Hex Flange Bolt (8)", "Hex Flange Bolt (9)", "Hex Flange Bolt (11)", "Hex Flange Bolt (12)",
            "Hex Flange Bolt (13)"}
# v2.5 (engineering): the bellmouth is fastened with the same machine screw model as the bellmouth plate (step 21,
# CAD "Self-Tapping Pan Head Screw"): one copy of that prototype per bolt position, bearing face of the head on the
# bearing face of the removed bolt's flange, same axis
BM_SCREW_SOURCE = "Self-Tapping Pan Head Screw (10)"
BM_BOLT_SLOTS = ("Hex Flange Bolt (7)", "Hex Flange Bolt (8)", "Hex Flange Bolt (9)", "Hex Flange Bolt (11)",
                 "Hex Flange Bolt (12)", "Hex Flange Bolt (13)")
BM_SCREWS = tuple("Bellmouth Machine Screw" + ("" if k == 0 else f" ({k})") for k in range(6))
# bearing faces (mm, model frame; measured on the v2.4 CAD — unit-analysis.json: head end + shank start along the axis).
# All six bolts and the source screw stand head down (shank towards +y).
BM_SOURCE_BEARING = (-360.331, -117.539 + 3.002, 76.2)
BM_BOLT_BEARINGS = {"Hex Flange Bolt (7)": (-47.078, -123.161 + 7.124, 0.0), "Hex Flange Bolt (8)": (-111.828, -123.161 + 7.124, -112.15),
                    "Hex Flange Bolt (9)": (-111.828, -123.161 + 7.124, 112.15), "Hex Flange Bolt (11)": (-241.328, -123.161 + 7.124, -112.15),
                    "Hex Flange Bolt (12)": (-306.078, -123.161 + 7.124, 0.0), "Hex Flange Bolt (13)": (-241.328, -123.161 + 7.124, 112.15)}
# v2.6 (engineering): the impeller guard is secured with four machine screws at its corners — the same screw model
# (copies of BM_SCREW_SOURCE), driven from above through the guard's corner holes (Ø4.76 mm clearance) into the
# Filter Base corner tabs under them (Ø3.45 mm pilot holes, coaxial in the CAD), head on the guard (top face y 118.25).
# Hole centres measured on the CAD meshes (circle fit of the hole walls of both parts).
GUARD_SCREWS = tuple("Impeller Guard Machine Screw" + ("" if k == 0 else f" ({k})") for k in range(4))
GUARD_TOP_Y = 118.25
GUARD_HOLES = ((-54.340, 150.812), (-54.340, -150.812), (-324.215, -150.812), (-324.215, 150.812))   # (x, z), front first
TAG_RIVET_SOURCE = "Closed-End Rivet (22)"                # a back panel rivet: its geometry is copied
TAG_RIVETS = ("Data Tag Rivet", "Data Tag Rivet (1)")      # at DATA_TAG["holes"][0], [1]
BUTTON_NAMES = {t: f"Actuator Button {t}" for t in TERMINALS}
