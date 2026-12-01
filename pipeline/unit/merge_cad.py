#!/usr/bin/env python3
"""
merge_cad.py — the unit CAD used from v2.2 (one STEP for the regeneration chain)
=================================================================================

Inputs (supplied files, not tracked in git):
  MF-550-210-B_GROUPED_ASSEMBLY_03.step   the current grouped assembly: the cable strain relief and its nut
                                          are replaced by the L_Connector group (NPTA12 L body with seal,
                                          sealing nut, locknut, O-ring); every other part is unchanged
  MF-550-210-B_GROUPED_ASSEMBLY.step      previous revision: source of the Impeller Guard solid, whose
                                          geometry is EMPTY in _03 (0 solids, 0 faces — an export defect)
  cshm_06.stp                             the supplied electrical connector insert (6 poles + PE). It is
                                          NOT part of _03, so its position is not defined by the CAD:
                                          it is placed below the L-connector outlet (CONNECTOR below),
                                          a documented assumption flagged in the engineering report

Output: one STEP with the _03 structure + the guard solid + the connector insert as a top-level part
"CSHM 06 Connector Insert". The insert keeps its real geometry and dimensions (rigid placement only).

v2.3 (engineering refinement), placements and sizes in cad_extras.py:
  * the insert sits inside the connector hood at the lower left of the back panel (CableDisposition photos)
  * "Connector Hood": connector_cover_approx.step (APPROXIMATE faceted model, dimensions assumed), scaled to
    the photographed envelope so that it encloses the insert; its cable gland keeps a round section
  * "Data Tag": 0.8 mm plate with two holes under the back panel screws (10)/(11), size from the photos
  * the four L-connector parts are coloured black (face colours, so the converter keeps them)

v2.4 (engineering): the supplied manufacturer models replace the approximations —
  * Electrical_Connector_cshm_06.step: insert body + six SQUICH actuator buttons (separate parts "Actuator Button n",
    named after the terminal they close, numbering from the wiring drawing photographs — cad_extras.TERMINALS)
  * TMAV-06-L25_M20-Gland_Assembly.stp: the connector hood (hood + M20 gland body + nut, one part "Connector Hood"),
    long side along the back panel; the insert is seated on its four screw bosses (cad_extras.CONNECTOR)
  * two data tag rivets: copies of the CAD's back panel closed-end rivet geometry in the tag holes
  * the six bellmouth nuts and the two back panel screws at the data tag holes are removed (cad_extras.EXCLUDED)
v2.5: the six bellmouth hex flange bolts are replaced by copies of the step-21 machine screw (add_bellmouth_screws)
v2.6: four copies of the same screw secure the impeller guard at its corner holes (add_guard_screws)

Usage:
  python3 pipeline/unit/merge_cad.py _03.step OLD.step Electrical_Connector_cshm_06.step OUT.step TMAV-06-L25_M20-Gland_Assembly.stp
then the usual chain (docs/unit-tutorial.md § 2): convert_step.py OUT.step, analyse_unit.py OUT.step, build.
"""
from __future__ import annotations

import re
import json, sys

import numpy as np
from pathlib import Path
from OCP.BRepAlgoAPI import BRepAlgoAPI_Cut
from OCP.BRepBuilderAPI import BRepBuilderAPI_MakeFace, BRepBuilderAPI_MakePolygon, BRepBuilderAPI_MakeSolid, BRepBuilderAPI_Sewing
from OCP.BRepPrimAPI import BRepPrimAPI_MakeBox, BRepPrimAPI_MakeCylinder
from OCP.gp import gp_Ax2, gp_Dir, gp_Pnt, gp_Trsf
from OCP.TopoDS import TopoDS
from OCP.IFSelect import IFSelect_RetDone
from OCP.OCP.collections import Sequence_TDF_Label as Seq
from OCP.Quantity import Quantity_Color, Quantity_TOC_RGB
from OCP.STEPCAFControl import STEPCAFControl_Reader, STEPCAFControl_Writer
from OCP.STEPControl import STEPControl_AsIs, STEPControl_Reader
from OCP.TCollection import TCollection_ExtendedString
from OCP.TDataStd import TDataStd_Name
from OCP.TDF import TDF_Label
from OCP.TDocStd import TDocStd_Document
from OCP.TopAbs import TopAbs_FACE, TopAbs_SHELL, TopAbs_SOLID
from OCP.TopExp import TopExp_Explorer
from OCP.TopLoc import TopLoc_Location
from OCP.XCAFDoc import XCAFDoc_ColorSurf, XCAFDoc_DocumentTool, XCAFDoc_ShapeTool

CONNECTOR_NAME = "CSHM 06 Connector Insert"
# Placement of the insert, the hood and the data tag: cad_extras.py (shared with steps_unit.py)
import os as _os
sys.path.insert(0, _os.path.dirname(_os.path.abspath(__file__)))
from cad_extras import (BUTTON_NAMES, BUTTON_RGB, CONNECTOR_RGB, DATA_TAG, HOOD, L_CONNECTOR_PARTS, L_CONNECTOR_RGB,  # noqa: E402
                        BACK_FACE_X, BM_BOLT_BEARINGS, BM_BOLT_SLOTS, BM_SCREW_SOURCE, BM_SCREWS, BM_SOURCE_BEARING, EXCLUDED, GUARD_HOLES, GUARD_SCREWS, GUARD_TOP_Y, HOOD_PARTS, TAG_RIVET_SOURCE, TAG_RIVETS, TERMINALS,
                        hood_matrix, insert_matrix)


def read_doc(path):
    doc = TDocStd_Document(TCollection_ExtendedString("XmlXCAF"))
    r = STEPCAFControl_Reader(); r.SetNameMode(True); r.SetColorMode(True); r.SetLayerMode(False)
    if r.ReadFile(path) != IFSelect_RetDone: raise SystemExit(f"cannot read {path}")
    r.Transfer(doc)
    return doc, XCAFDoc_DocumentTool.ShapeTool_s(doc.Main())


def name(lab):
    a = TDataStd_Name()
    return a.Get().ToExtString() if lab.FindAttribute(TDataStd_Name.GetID_s(), a) else ""


def labels(st):
    s = Seq(); st.GetShapes(s)
    return [s.Value(i) for i in range(1, s.Length() + 1)]


def nfaces(shape):
    e = TopExp_Explorer(shape, TopAbs_FACE); n = 0
    while e.More(): n += 1; e.Next()
    return n


def instances_of(st, proto_name):
    """(instance label, parent assembly label) of every component referring to a prototype name."""
    out = []
    for lab in labels(st):
        if not XCAFDoc_ShapeTool.IsAssembly_s(lab): continue
        kids = Seq(); XCAFDoc_ShapeTool.GetComponents_s(lab, kids)
        for i in range(1, kids.Length() + 1):
            k = kids.Value(i); ref = TDF_Label()
            if XCAFDoc_ShapeTool.GetReferredShape_s(k, ref) and name(ref) == proto_name: out.append((k, lab, ref))
    return out


def trsf_matrix(loc):
    t = loc.Transformation(); m = np.eye(4)
    for i in range(3):
        for j in range(4): m[i, j] = t.Value(i + 1, j + 1)
    return m


def colour_faces(st, ct, lab, rgb):
    """Colour every face of a prototype (sub-shape labels): the converter reads face colours."""
    col = Quantity_Color(*rgb, Quantity_TOC_RGB)
    ct.SetColor(lab, col, XCAFDoc_ColorSurf)
    e = TopExp_Explorer(XCAFDoc_ShapeTool.GetShape_s(lab), TopAbs_FACE); n = 0
    while e.More():
        sub = st.AddSubShape(lab, e.Current())
        if not sub.IsNull(): ct.SetColor(sub, col, XCAFDoc_ColorSurf); n += 1
        e.Next()
    return n


def data_tag_solid():
    D = DATA_TAG; t = D["thickness"]; zc, yc = D["centre"]
    box = BRepPrimAPI_MakeBox(gp_Pnt(BACK_FACE_X - t, yc - D["height"] / 2, zc - D["width"] / 2), t, D["height"], D["width"]).Shape()
    for z, y in D["holes"]:
        cyl = BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(BACK_FACE_X - t - 1, y, z), gp_Dir(1, 0, 0)), D["hole_d"] / 2, t + 2).Shape()
        box = BRepAlgoAPI_Cut(box, cyl).Shape()
    return box


def add_top_part(st, ct, root, shape, name, rgb, T=None, face_rgb=None):
    """A shape as a new top-level part (prototype + one instance under the root); face_rgb(face) -> rgb overrides."""
    lab = st.AddShape(shape, False)
    TDataStd_Name.Set_s(lab, TCollection_ExtendedString(name))
    nf = colour_faces(st, ct, lab, rgb)
    if face_rgb:
        e = TopExp_Explorer(shape, TopAbs_FACE)
        while e.More():
            c = face_rgb(e.Current())
            if c is not None:
                sub = st.AddSubShape(lab, e.Current())
                if not sub.IsNull(): ct.SetColor(sub, Quantity_Color(*c, Quantity_TOC_RGB), XCAFDoc_ColorSurf)
            e.Next()
    comp = st.AddComponent(root, lab, TopLoc_Location(T) if T is not None else TopLoc_Location())
    TDataStd_Name.Set_s(comp, TCollection_ExtendedString(name + ":1"))
    print(f"{name}: added under the root assembly ({nf} faces coloured)")
    return lab


def list_solids(shape):
    out = []; e = TopExp_Explorer(shape, TopAbs_SOLID)
    while e.More(): out.append(e.Current()); e.Next()
    return out


def volume(sh):
    from OCP.BRepGProp import BRepGProp
    from OCP.GProp import GProp_GProps
    p = GProp_GProps(); BRepGProp.VolumeProperties_s(sh, p); return p.Mass()


def centre(sh):
    from OCP.BRepGProp import BRepGProp
    from OCP.GProp import GProp_GProps
    p = GProp_GProps(); BRepGProp.VolumeProperties_s(sh, p); c = p.CentreOfMass(); return np.array([c.X(), c.Y(), c.Z()])


def trsf_of(M):
    T = gp_Trsf(); T.SetValues(*map(float, M[0]), *map(float, M[1]), *map(float, M[2])); return T


def add_hood(st, ct, root, path):
    """v2.4: the ILME TMAV 06 L25 hood and its M20 cable gland (supplied assembly: hood, gland body, gland nut) as three
    parts placed by cad_extras.hood_matrix() — grey hood, black gland."""
    r = STEPControl_Reader()
    if r.ReadFile(path) != IFSelect_RetDone: raise SystemExit(f"cannot read {path}")
    r.TransferRoots(); sols = list_solids(r.OneShape()); assert len(sols) == 3, len(sols)
    sols.sort(key=lambda sh: centre(sh)[2])                        # hood, gland body, gland nut (up the axis)
    for sh, nm, rgb in zip(sols, HOOD_PARTS, (HOOD["rgb"], HOOD["gland_rgb"], HOOD["gland_rgb"])):
        T = trsf_of(hood_matrix()); T.Multiply(sh.Location().Transformation())   # the solid's own assembly placement
        add_top_part(st, ct, root, sh.Located(TopLoc_Location()), nm, rgb, T)


CT = [None]
TAG_RIVET_RGB = (0.55, 0.56, 0.58)                         # bare aluminium rivet heads (BackSticker photo)


def add_tag_rivets(st, root):
    """v2.4: data tag riveted — two new instances of the CAD's own back panel closed-end rivet prototype, moved
    from that rivet's hole to the tag holes and out by the tag thickness (head on the tag)."""
    inst = [(k, ref) for k, _, ref in instances_of(st, TAG_RIVET_SOURCE)]
    assert len(inst) == 1, TAG_RIVET_SOURCE
    k, proto = inst[0]
    L = XCAFDoc_ShapeTool.GetLocation_s(k)
    from OCP.Bnd import Bnd_Box
    from OCP.BRepBndLib import BRepBndLib
    b = Bnd_Box(); BRepBndLib.Add_s(XCAFDoc_ShapeTool.GetShape_s(proto).Moved(L), b)
    lo, hi = b.CornerMin(), b.CornerMax()
    c = np.array([(lo.X() + hi.X()) / 2, (lo.Y() + hi.Y()) / 2, (lo.Z() + hi.Z()) / 2])
    assert hi.X() - lo.X() > 2 and abs(lo.X() - (BACK_FACE_X - 2)) < 3, ("rivet axis not along x at the back panel", lo.X(), hi.X())
    from OCP.BRepBuilderAPI import BRepBuilderAPI_Copy
    for nm, (z, y) in zip(TAG_RIVETS, DATA_TAG["holes"]):
        S = gp_Trsf(); S.SetTranslation(gp_Pnt(0, 0, 0), gp_Pnt(-DATA_TAG["thickness"], y - c[1], z - c[2]))
        shape = BRepBuilderAPI_Copy(XCAFDoc_ShapeTool.GetShape_s(proto)).Shape()
        add_top_part(st, CT[0], root, shape, nm, TAG_RIVET_RGB, TopLoc_Location(S).Multiplied(L).Transformation())
        print(f"{nm}: copy of {TAG_RIVET_SOURCE} at z {z:.1f}, y {y:.1f} (head on the tag)")


def proto_rgb(st, proto):
    """Surface colour of a prototype (label colour, else the colour of its first coloured face)."""
    from OCP.XCAFDoc import XCAFDoc_ColorSurf, XCAFDoc_ColorGen
    ct = CT[0]; c = Quantity_Color()
    for kind in (XCAFDoc_ColorSurf, XCAFDoc_ColorGen):
        if ct.GetColor(XCAFDoc_ShapeTool.GetShape_s(proto), kind, c): return (c.Red(), c.Green(), c.Blue())
    e = TopExp_Explorer(XCAFDoc_ShapeTool.GetShape_s(proto), TopAbs_FACE)
    while e.More():
        for kind in (XCAFDoc_ColorSurf, XCAFDoc_ColorGen):
            if ct.GetColor(e.Current(), kind, c): return (c.Red(), c.Green(), c.Blue())
        e.Next()
    return (0.62, 0.64, 0.67)


def add_bellmouth_screws(st, root):
    """v2.5: one copy of the step-21 machine screw prototype per bellmouth bolt position — the head's bearing face on the
    removed bolt's flange bearing face, same axis (bearing points in cad_extras, measured on the v2.4 CAD)."""
    inst = [(k, ref) for k, _, ref in instances_of(st, BM_SCREW_SOURCE)]
    assert len(inst) == 1, BM_SCREW_SOURCE
    k, proto = inst[0]
    L = XCAFDoc_ShapeTool.GetLocation_s(k)
    from OCP.Bnd import Bnd_Box
    from OCP.BRepBndLib import BRepBndLib
    b = Bnd_Box(); BRepBndLib.Add_s(XCAFDoc_ShapeTool.GetShape_s(proto).Moved(L), b)
    lo, hi = b.CornerMin(), b.CornerMax()
    assert abs((lo.X() + hi.X()) / 2 - BM_SOURCE_BEARING[0]) < 0.05 and abs(lo.Y() - (BM_SOURCE_BEARING[1] - 3.002)) < 0.05, \
        ("source screw not where it was measured", lo.X(), lo.Y())
    rgb = proto_rgb(st, proto)
    from OCP.BRepBuilderAPI import BRepBuilderAPI_Copy
    for nm, slot in zip(BM_SCREWS, BM_BOLT_SLOTS):
        S = gp_Trsf(); S.SetTranslation(gp_Pnt(*BM_SOURCE_BEARING), gp_Pnt(*BM_BOLT_BEARINGS[slot]))
        shape = BRepBuilderAPI_Copy(XCAFDoc_ShapeTool.GetShape_s(proto)).Shape()
        add_top_part(st, CT[0], root, shape, nm, rgb, TopLoc_Location(S).Multiplied(L).Transformation())
        print(f"{nm}: copy of {BM_SCREW_SOURCE} at {slot} (bearing face y {BM_BOLT_BEARINGS[slot][1]:.3f})")


def add_guard_screws(st, root):
    """v2.6: four copies of the same machine screw prototype in the impeller guard's corner holes — turned over (the
    prototype stands head down), head's bearing face on the guard's top face, shank down into the Filter Base tab."""
    inst = [(k, ref) for k, _, ref in instances_of(st, BM_SCREW_SOURCE)]
    assert len(inst) == 1, BM_SCREW_SOURCE
    k, proto = inst[0]
    L = XCAFDoc_ShapeTool.GetLocation_s(k)
    rgb = proto_rgb(st, proto)
    from OCP.BRepBuilderAPI import BRepBuilderAPI_Copy
    from OCP.gp import gp_Ax1
    src = gp_Pnt(*BM_SOURCE_BEARING)
    for nm, (x, z) in zip(GUARD_SCREWS, GUARD_HOLES):
        F = gp_Trsf(); F.SetRotation(gp_Ax1(src, gp_Dir(1, 0, 0)), np.pi)          # head up, shank pointing down (-y)
        S = gp_Trsf(); S.SetTranslation(src, gp_Pnt(x, GUARD_TOP_Y, z))
        shape = BRepBuilderAPI_Copy(XCAFDoc_ShapeTool.GetShape_s(proto)).Shape()
        loc = TopLoc_Location(S).Multiplied(TopLoc_Location(F)).Multiplied(L)
        add_top_part(st, CT[0], root, shape, nm, rgb, loc.Transformation())
        print(f"{nm}: copy of {BM_SCREW_SOURCE} turned over at x {x:.3f}, z {z:.3f} (bearing face y {GUARD_TOP_Y:.2f})")


def main():
    p03, pold, pconn, out, phood = sys.argv[1:6]
    doc, st = read_doc(p03)
    doc_old, st_old = read_doc(pold)          # keep the document alive: its shapes are used below

    # 1. Impeller Guard: geometry from the previous revision (same instance placement checked)
    new = instances_of(st, "Impeller Guard"); old = instances_of(st_old, "Impeller Guard")
    assert len(new) == 1 and len(old) == 1, (len(new), len(old))
    (ki, _, proto), (ko, _, proto_old) = new[0], old[0]
    assert nfaces(XCAFDoc_ShapeTool.GetShape_s(proto)) == 0, "Impeller Guard is not empty in _03 any more: no merge needed"
    mi, mo = trsf_matrix(XCAFDoc_ShapeTool.GetLocation_s(ki)), trsf_matrix(XCAFDoc_ShapeTool.GetLocation_s(ko))
    assert np.abs(mi - mo).max() < 1e-6, "guard instance placement differs between revisions"
    st.SetShape(proto, XCAFDoc_ShapeTool.GetShape_s(proto_old))
    print(f"Impeller Guard: {nfaces(XCAFDoc_ShapeTool.GetShape_s(proto))} faces from the previous revision")

    # 2. v2.4: CSHM 06 insert (body) + six actuator buttons, seated in the hood (real geometry, rigid placement)
    r = STEPControl_Reader()
    if r.ReadFile(pconn) != IFSelect_RetDone: raise SystemExit(f"cannot read {pconn}")
    r.TransferRoots(); solids = list_solids(r.OneShape())
    assert len(solids) == 7, f"expected insert body + 6 buttons, got {len(solids)} solids"
    solids.sort(key=lambda sh: -volume(sh))
    ct = XCAFDoc_DocumentTool.ColorTool_s(doc.Main())
    free = Seq(); st.GetFreeShapes(free)
    root = [free.Value(i) for i in range(1, free.Length() + 1) if XCAFDoc_ShapeTool.IsAssembly_s(free.Value(i))][0]
    T = trsf_of(insert_matrix())
    add_top_part(st, ct, root, solids[0], CONNECTOR_NAME, CONNECTOR_RGB, T)
    for sh in solids[1:]:
        cx, cy = centre(sh)[:2]
        term = min(TERMINALS, key=lambda k: abs(TERMINALS[k][0] - cx) * 10 + abs(TERMINALS[k][1] - cy))
        assert abs(TERMINALS[term][0] - cx) < 0.5, (term, cx, cy)
        add_top_part(st, ct, root, sh, BUTTON_NAMES[term], BUTTON_RGB, T)

    # 3. v2.3: L-connector black; connector hood (approximate); data tag
    for pn in L_CONNECTOR_PARTS:
        protos = [ref for _, _, ref in instances_of(st, pn)]
        assert protos, f"{pn} not found"
        for ref in protos: print(f"{pn}: {colour_faces(st, ct, ref, L_CONNECTOR_RGB)} faces black")
    add_hood(st, ct, root, phood)
    add_top_part(st, ct, root, data_tag_solid(), DATA_TAG["name"], DATA_TAG["rgb"])
    CT[0] = ct; add_tag_rivets(st, root)
    add_bellmouth_screws(st, root)
    add_guard_screws(st, root)                 # v2.6
    # 4. v2.4: CAD parts the real unit does not have (engineering) — removed from the merged model
    for pn in sorted(EXCLUDED):
        inst = instances_of(st, pn)
        assert len(inst) == 1, (pn, len(inst))
        k, _, proto = inst[0]
        st.RemoveComponent(k)
        assert st.RemoveShape(proto, True), f"{pn}: prototype still referenced"
        print(f"{pn}: removed (cad_extras.EXCLUDED)")
    # v2.5: a hardware group left without components (Hardware_BellmouthMountingPlate) is removed as well
    st.UpdateAssemblies()
    empty = []
    for lab in labels(st):
        if not XCAFDoc_ShapeTool.IsAssembly_s(lab): continue
        kids = Seq(); XCAFDoc_ShapeTool.GetComponents_s(lab, kids)
        if kids.Length() == 0 and name(lab): empty.append(name(lab))
    for gname in empty:
        inst = instances_of(st, gname)
        for k, _, _ in inst: st.RemoveComponent(k)
        st.UpdateAssemblies()
        lab = [l for l in labels(st) if name(l) == gname and XCAFDoc_ShapeTool.IsAssembly_s(l)]
        ok = bool(lab) and st.RemoveShape(lab[0], False)
        print(f"{gname}: empty group removed ({len(inst)} instance, shape removed: {ok})")
    st.UpdateAssemblies()

    w = STEPCAFControl_Writer(); w.SetNameMode(True); w.SetColorMode(True); w.SetLayerMode(False)
    w.Transfer(doc, STEPControl_AsIs)
    if w.Write(out) != IFSelect_RetDone: raise SystemExit("STEP write failed")
    print("written", out)


if __name__ == "__main__":
    main()
