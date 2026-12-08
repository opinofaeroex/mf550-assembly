#!/usr/bin/env python3
"""
build_hardware.py — v3.0 central hardware data of the unit-installation tutorial  (npm run unit:hardware)

One authoritative record per hardware item (fasteners, cable entry, electrical, labels, consumables and the purchased /
fabricated components the operator handles), reused by the hardware tray, the step card's "Hardware & purchasing" section,
the BOM details and the work-area tour:

  public/assets/unit/hardware.json
    items[]  { id, name, category, spec, nodes[] (CAD node ids), image, imageKind (cad | artwork | representative),
               quantityPerUnit, relatedSteps[], stepQty{step: qty}, purchasing{ supplier, supplierNumber, vendorPartNumber,
               erpStock, erpDescription, uom, qtyPerUom, erpStatus, match, note } | null, workArea (station id), render{…} }
    steps[]  { step (1-based), items[ { id, qty, use, isNew } ] }
    prep     the clip-nut preparation (total, per destination step) computed from the step allocations

Inputs (all in the repository):
  pipeline/unit/data/hardware-purchasing.csv   — the AUTHORITATIVE purchasing data: the "Supplier match" sheet of
      Mist-Fit-550_Hardware-by-Step_with-Suppliers.xlsx (matched against ERP__Suppliers.xlsx, supplied by Aeroex
      2026-12-07). Never edited by hand here: a missing supplier stays null and is shown as "Not provided".
  public/assets/unit/assembly.json              — step titles, CAD node ids and the measured hardware lines (sizes)
  the step allocation below (STEPS)             — which items each of the 39 steps uses, how many and how

Quantities come from the CAD (counted nodes / measured hardware lines) and the authored sequence; the script checks
that every allocation of an item with CAD nodes adds up to its CAD count and that the clip nuts add up to 14.
"""
from __future__ import annotations

import csv
import json
import re
from collections import OrderedDict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ASM = ROOT / "public/assets/unit/assembly.json"
CSV = ROOT / "pipeline/unit/data/hardware-purchasing.csv"
OUT = ROOT / "public/assets/unit/hardware.json"

# ------------------------------------------------------------------------------------------------- item catalogue
# id: (display name, category, purchasing key = "item" column of the CSV, CAD node names to show / count, image, station)
#   image: ("cad", view) = rendered from the CAD nodes (tools/render-hardware.cjs); ("artwork", file) = the label artwork
#   used on the 3D model (assets/unit/decals); ("representative", shape) = a simple generated picture (no CAD model)
CAT = OrderedDict([
    ("clip-nut", ("Clip nut (1/4-20 U-type)", "Fastener", "Clip Nut", ["Clip Nut*@1,10,23"], ("cad", "clip"), "hardware")),
    ("npta12-body", ("L-connector body with seal (NPTA12)", "Cable entry", "L-connector body with seal (NPTA12)", ["NPTA12_L_body_with_seal"], ("cad", "iso"), "hardware")),
    ("npta12-oring", ("O-ring (NPTA12)", "Cable entry", "O-ring (NPTA12)", ["NPTA12_o_ring"], ("cad", "top"), "hardware")),
    ("npta12-nut", ("Sealing nut / cable gland (NPTA12)", "Cable entry", "Sealing nut / cable gland (NPTA12)", ["NPTA12_sealing_nut"], ("cad", "iso"), "hardware")),
    ("npta12-locknut", ("Locknut (NPTA12)", "Cable entry", "Locknut (NPTA12)", ["NPTA12_locknut"], ("cad", "top"), "hardware")),
    ("sealant-ht200", ("Sealant WEICON Flex 310 M HT 200", "Consumable", "Sealant WEICON Flex 310 M HT 200", [], ("representative", "cartridge-grey"), "sealing")),
    ("motorized-impeller", ("Motorized impeller", "Component", "Motorized impeller (purchased fan unit)",
                            ["Impeller Drive Motor", "Impeller Shroud", "Impeller Back Plate", "Impeller Blade*"], ("cad", "iso"), "components")),
    ("motor-bracket", ("Motor mounting bracket", "Component", "Motor Mounting Bracket", ["Motor Mounting Bracket"], ("cad", "iso"), "components")),
    ("lock-washer", ("External tooth lock washer (M6)", "Fastener", "External Tooth Lock Washer", ["External Tooth Lock Washer*"], ("cad", "top"), "hardware")),
    ("motor-bolt", ("Motor mounting hex bolt (M6 × 12)", "Fastener", "Motor Mounting Hex Bolt", ["Motor Mounting Hex Bolt*"], ("cad", "bolt"), "hardware")),
    ("label-rotation-arrow", ("Rotation arrow sticker (yellow)", "Label / decal", "Rotation arrow sticker (yellow)", [], ("artwork", "rotation-arrow.png"), "labels")),
    ("cable-tie", ("Cable tie, small (natural nylon)", "Consumable", "Cable tie, small (natural nylon)", [], ("representative", "cable-tie"), "hardware")),
    ("hex-flange-bolt", ("Hex flange bolt (1/4-20 × 3/4)", "Fastener", "Hex Flange Bolt", ["Hex Flange Bolt*"], ("cad", "bolt"), "hardware")),
    ("connector-hood", ("Connector hood (TMAV 06)", "Electrical", "Connector Hood", ["Connector Hood"], ("cad", "iso"), "hardware")),
    ("m20-gland-body", ("M20 cable gland body", "Electrical", "M20 Cable Gland Body", ["M20 Cable Gland Body"], ("cad", "iso"), "hardware")),
    ("m20-gland-nut", ("M20 cable gland nut", "Electrical", "M20 Cable Gland Nut", ["M20 Cable Gland Nut"], ("cad", "iso"), "hardware")),
    ("cshm-insert", ("CSHM 06 connector insert", "Electrical", "CSHM 06 Connector Insert", ["CSHM 06 Connector Insert", "Actuator Button*"], ("cad", "insert"), "hardware")),
    ("label-plug-warning", ("WARNING label — high voltage, do not disconnect the plug", "Label / decal",
                            "WARNING label (high voltage: do not disconnect the plug while the machine is on)", [], ("artwork", "plug-warning.png"), "labels")),
    ("label-230", ("230/3/60 label", "Label / decal", "230/3/60 label", [], ("artwork", "plug-prewired.png"), "labels")),
    ("impeller-guard", ("Impeller guard", "Component", "Impeller Guard", ["Impeller Guard"], ("cad", "iso"), "components")),
    ("guard-screw", ("Sheet metal screw — impeller guard (#8 × 3/8)", "Fastener", "Impeller Guard Sheet Metal Screw", ["Impeller Guard Machine Screw*"], ("cad", "bolt"), "hardware")),
    ("bellmouth-plate", ("Bellmouth mounting plate", "Component", "Bellmouth Mounting Plate", ["Bellmouth Mounting Plate"], ("cad", "iso"), "components")),
    ("bellmouth", ("Impeller inlet bellmouth", "Component", "Impeller Inlet Bellmouth", ["Impeller Inlet Bellmouth"], ("cad", "iso"), "components")),
    ("bm-screw", ("Sheet metal screw — bellmouth (#8 × 3/8)", "Fastener", "Sheet Metal Screw", ["Bellmouth Machine Screw*"], ("cad", "bolt"), "hardware")),
    ("plate-screw", ("Self-tapping sheet metal screw — plate (#8 × 3/8)", "Fastener", "Self-Tapping Sheet Metal Screw",
                     ["Self-Tapping Pan Head Screw*@20"], ("cad", "bolt"), "hardware")),
    ("stage-filter-1", ("Stage Filter 1 (mechanical filter module)", "Component", "Stage Filter 1 (mechanical filter module)", ["@StageFilter1_MechanicalFilter"], ("cad", "iso"), "components")),
    ("label-f001", ("Filter label MF55-F001 (1st stage)", "Label / decal", "Filter label MF55-F001 (1st stage)", [], ("artwork", "sticker-mf55-f001.png"), "labels")),
    ("stage-filter-2", ("Stage Filter 2 (mesh filter module)", "Component", "Stage Filter 2 (mesh filter module)", ["@StageFilter2_MechanicalFilter"], ("cad", "iso"), "components")),
    ("label-f002", ("Filter label MF55-F002 (2nd stage)", "Label / decal", "Filter label MF55-F002 (2nd stage)", [], ("artwork", "sticker-mf55-f002.png"), "labels")),
    ("filter-cover", ("Filter cover (access door on its frame)", "Component", "Filter cover (access door riveted to the door frame)", ["Access Door", "Door Frame"], ("cad", "front"), "components")),
    ("gasket-tape", ("Door gasket tape, 1 in (pre-applied on the cover)", "Consumable", "Rubber gasket tape, 1 in wide", [], ("representative", "tape-roll"), "sealing")),
    ("black-silicone", ("Black silicone sealant", "Consumable", "Black silicone sealant", [], ("representative", "cartridge-black"), "sealing")),
    ("bonded-washer", ("Bonded sealed washer (1/4 × 5/8)", "Fastener", "Bonded Sealed Washer", ["Door Bolt Washer*"], ("cad", "top"), "hardware")),
    ("decal-aeroex", ("AEROEX logo decal", "Label / decal", "AEROEX logo with rule decal", [], ("artwork", "aeroex-logo.png"), "labels")),
    ("decal-mistfit", ("MIST-FIT decal", "Label / decal", "MIST-FIT decal", [], ("artwork", "mist-fit.png"), "labels")),
    ("decal-mf550", ("MF-550 decal", "Label / decal", "MF-550 decal", [], ("artwork", "mf-550.png"), "labels")),
    ("data-tag", ("Data tag (Aeroex)", "Label / decal", "Data Tag (Aeroex)", ["Data Tag"], ("artwork", "data-tag.png"), "labels")),
    ("data-tag-rivet", ("Data tag rivet (closed-end)", "Fastener", "Data Tag Rivet (closed-end)", ["Data Tag Rivet*"], ("cad", "bolt"), "hardware")),
    ("label-motor-info", ("Motor information sticker", "Label / decal", "Motor information sticker", [], ("artwork", "motor-info.png"), "labels")),
    ("label-warning-orange", ("WARNING sticker (orange)", "Label / decal", "WARNING sticker (orange)", [], ("artwork", "warning-disconnect.png"), "labels")),
    ("label-caution", ("CAUTION sticker (yellow)", "Label / decal", "CAUTION sticker (yellow)", [], ("artwork", "caution-disconnect.png"), "labels")),
    ("clamp-bracket", ("Filter clamp bolt bracket", "Component", "Filter Clamp Bolt Bracket", ["Filter Clamp Bolt Bracket*"], ("cad", "iso"), "components")),
    ("pan-head-screw", ("Pan head machine screw (8-32 × 1/4)", "Fastener", "Pan Head Machine Screw", ["Pan Head Machine Screw*@30,33"], ("cad", "bolt"), "hardware")),
    ("clamp-bolt", ("Filter clamp hex bolt (3/8-16 × 1-1/2)", "Fastener", "Filter Clamp Hex Bolt", ["Filter Clamp Hex Bolt*"], ("cad", "bolt"), "hardware")),
    ("hex-nut", ("Hex nut (3/8-16)", "Fastener", "Hex Nut", ["Hex Nut*"], ("cad", "top"), "hardware")),
    ("pressure-gauge", ("Pressure gauge (0–5 in WC, 1/4 in NPT)", "Component", "Pressure Gauge", ["Pressure Gauge"], ("cad", "front"), "components")),
    ("gauge-box-cover", ("Gauge box cover", "Component", "Gauge Box Cover", ["Gauge Box Cover"], ("cad", "iso"), "components")),
    ("label-level", ("Level sticker (gauge dial)", "Label / decal", "Level sticker (gauge dial)", [], ("artwork", "gauge-level.png"), "labels")),
    ("fibre-bed-filter", ("Fibre Bed Filter (MF55-F005)", "Component", "Fibre Bed Filter", ["@HepaFilter"], ("cad", "iso"), "components")),
    ("filter-clamp", ("Filter clamp (packed separately)", "Component", "Filter Clamp", ["Filter Clamp"], ("cad", "iso"), "components")),
    ("filter-clamp-knob", ("Filter clamp knob (packed separately)", "Component", "Filter Clamp Knob", ["Filter Clamp Knob*"], ("cad", "front"), "hardware")),
])

# identification where the step data has no measured size line (artwork sizes as applied in the tutorial, module sizes from the CAD)
SPEC = {
    "sealant-ht200": "Grey MS-polymer sealant, silicone-free (named in step 3) · caulking dispenser",
    "motorized-impeller": "Drive motor, impeller shroud, back plate and 8 blades (purchased unit) · motor sticker: TMK 250-2-34",
    "label-rotation-arrow": "26 × 77 mm",
    "cable-tie": "Small natural nylon tie — size not specified",
    "label-plug-warning": "42.8 × 23.0 mm",
    "label-230": "62.0 × 19.8 mm",
    "stage-filter-1": "Module 370.5 × 345.1 × 50.8 mm (CAD): 2 frame halves, 4 retaining bars, 3 perforated baffles, 12 blind rivets",
    "label-f001": "102 × 34 mm",
    "stage-filter-2": "Module 370.5 × 345.1 × 50.8 mm (CAD): 2 frame halves, 4 retaining bars, mesh media, 16 blind rivets",
    "label-f002": "102 × 34 mm",
    "filter-cover": "Access door riveted to the door frame, door gasket tape already applied",
    "gasket-tape": "25.4 × 4.76 mm (1 × 0.187 in) rubber tape — part of the supplied filter cover",
    "black-silicone": "Black silicone sealant, caulking gun — product not specified",
    "decal-aeroex": "314.8 × 32.2 mm",
    "decal-mistfit": "315.2 × 47.8 mm",
    "decal-mf550": "128.8 × 22.8 mm",
    "data-tag": "100.4 × 50.4 mm",
    "label-motor-info": "94.6 × 33.5 mm",
    "label-warning-orange": "62.0 × 36.0 mm",
    "label-caution": "62.5 × 37.0 mm",
    "label-level": "53 × 53 mm",
    "pressure-gauge": "1/4 in NPT entrance thread (step 32)",
    "fibre-bed-filter": "Module 364 × 362 × 210 mm (CAD): 2 housing halves, pleated element, filter gasket, 10 blind rivets",
    "filter-clamp": "Packed separately with the unit — not fitted in the 39 steps",
    "filter-clamp-knob": "Packed separately with the unit — not fitted in the 39 steps",
}

# ------------------------------------------------------------------------------------------------- step allocation
# step (1-based): [(item, qty, use, new)] — new = first needed (kitted) in that step; quantities from the CAD and the sequence.
N, Y = False, True
STEPS = {
    2: [("clip-nut", 8, "Base flange: snap onto the 8 mounting holes from below, threaded side out", Y),
        ("clip-nut", 4, "Impeller bracket supports: 2 on each support", Y),
        ("clip-nut", 2, "Upper door flange: the 2 upper door bolt holes, threaded side out", Y)],
    3: [("npta12-body", 1, "Push through the cable entry hole", Y), ("npta12-oring", 1, "On the thread, against the body", Y),
        ("npta12-nut", 1, "Left loose", Y), ("sealant-ht200", 1, "One bead round the thread, behind the O-ring", Y)],
    4: [("npta12-locknut", 1, "Tighten from inside with the ratchet", Y)],
    5: [("motorized-impeller", 1, "Set on the worktable, inlet down", Y)],
    6: [("motor-bracket", 1, "Onto the motor flange", Y), ("lock-washer", 4, "Under each bolt head", Y), ("motor-bolt", 4, "Start by hand", Y)],
    7: [("motor-bolt", 4, "Tighten (fitted in step 6)", N)],
    8: [("motor-bolt", 4, "Mark (fitted in step 6)", N)],
    9: [("label-rotation-arrow", 1, "On the bracket, counter-clockwise seen from above", Y)],
    10: [("cable-tie", 1, "Motor cable to the bracket tab; cut the tail", Y)],
    11: [("clip-nut", 4, "On the bracket supports (installed in step 2): the bracket rests over them", N)],
    13: [("hex-flange-bolt", 4, "Bracket into the clip nuts — drill, 3/8 in socket", Y)],
    14: [("connector-hood", 1, "Slide onto the cable, gland first", Y), ("m20-gland-body", 1, "On the hood", Y), ("m20-gland-nut", 1, "On the hood", Y)],
    15: [("cshm-insert", 1, "Bare conductors into the open terminals (buttons up)", Y)],
    16: [("cshm-insert", 1, "Press each button down to lock; PE screw", N)],
    17: [("connector-hood", 1, "Over the wired insert; four insert screws", N), ("m20-gland-body", 1, "Tighten on the jacket", N),
         ("label-plug-warning", 1, "On the hood face", Y), ("label-230", 1, "On the other hood face", Y)],
    18: [("impeller-guard", 1, "Onto the four corner tabs", Y), ("guard-screw", 4, "One per corner — drill", Y)],
    19: [("bellmouth-plate", 1, "Upside down on the supports", Y), ("bellmouth", 1, "Into the plate, throat down", Y), ("bm-screw", 6, "Flange to plate — drill", Y)],
    20: [("bellmouth-plate", 1, "Plate assembly (step 19) into the turned-over unit", N), ("bellmouth", 1, "Into the impeller inlet", N)],
    21: [("plate-screw", 8, "From the top of the turned-over unit — drill on a 6 in extension (4), by hand (4)", Y)],
    22: [("stage-filter-1", 1, "Slide into its track", Y), ("label-f001", 1, "Centred on the front, arrow up", Y)],
    23: [("stage-filter-2", 1, "Slide in above Stage Filter 1", Y), ("label-f002", 1, "Centred on the front, arrow up", Y)],
    24: [("filter-cover", 1, "Laid face down", Y), ("gasket-tape", 1, "Already applied on the cover — do not apply tape", N),
         ("black-silicone", 1, "One bead along the tape's inner edge and corners", Y)],
    25: [("filter-cover", 1, "Over the filter opening (step 24)", N), ("bonded-washer", 4, "One on each bolt", Y),
         ("hex-flange-bolt", 4, "Through the door into the clip nuts — drill, 3/8 in socket", Y)],
    26: [("decal-aeroex", 1, "Upper front panel, at the dimensions", Y), ("decal-mistfit", 1, "Upper front panel", Y), ("decal-mf550", 1, "Upper front panel", Y)],
    27: [("data-tag", 1, "Back panel, above the cable entry", Y), ("data-tag-rivet", 2, "Rivet gun", Y), ("label-motor-info", 1, "Under the data tag", Y),
         ("label-warning-orange", 1, "Under the motor sticker, left", Y), ("label-caution", 1, "Under the motor sticker, right", Y)],
    28: [("clamp-bracket", 2, "Tap two holes each to #8-32 UNC", Y)],
    29: [("clamp-bracket", 2, "Position inside the side panels", N)],
    30: [("pan-head-screw", 4, "Two per bracket", Y), ("clamp-bolt", 2, "From below the bracket flange", Y), ("hex-nut", 2, "Run on, tighten with the drill", Y)],
    31: [("cable-tie", 2, "Round the coil: junction and lower right", Y)],
    33: [("pressure-gauge", 1, "Into the tapped hole, dial upright", Y), ("gauge-box-cover", 1, "Over the side opening", Y), ("pan-head-screw", 2, "Box cover", Y)],
    34: [("label-level", 1, "On the gauge dial, centred on the pointer", Y)],
    35: [("fibre-bed-filter", 1, "Lower in, gasket down", Y)],
    37: [("fibre-bed-filter", 1, "Lift out after the test", N)],
}
PACKED = [("filter-clamp", 1), ("filter-clamp-knob", 2)]          # packed separately with the unit (never fitted)


def num(v):
    try:
        f = float(v)
        return int(f) if f.is_integer() else f
    except (TypeError, ValueError):
        return None


def main():
    A = json.loads(ASM.read_text())
    by_name = {n["name"]: n for n in A["nodes"]}
    groups = {}
    for n in A["nodes"]:
        groups.setdefault(n["name"], n)

    def resolve(pattern):
        """CAD node ids for a name, 'Name*' (all instances 'Name', 'Name (k)') or '@Group' (every part under that assembly)."""
        if pattern.startswith("@"):
            g = next((n for n in A["nodes"] if n["name"] == pattern[1:]), None)
            if not g: raise SystemExit(f"group {pattern} not in the CAD")
            out, stack = [], list(g.get("children") or [])
            idx = {n["id"]: n for n in A["nodes"]}
            while stack:
                c = idx[stack.pop()]
                if c["kind"] == "part": out.append(c["id"])
                stack.extend(c.get("children") or [])
            return sorted(out, key=lambda x: int(x[1:]))
        only = None
        if "@" in pattern[1:]:                                   # 'Name*@s1,s2': the instances installed in those steps (0-based)
            pattern, st = pattern.split("@", 1); only = {int(x) for x in st.split(",")}
        if pattern.endswith("*") and only is not None:
            base = pattern[:-1]
            rx = re.compile(r"^" + re.escape(base) + r"( \(\d+\)| \d+)?$")
            return [n["id"] for n in A["nodes"] if n["kind"] == "part" and rx.match(n["name"]) and n.get("step") in only]
        if pattern.endswith("*"):
            base = pattern[:-1]
            rx = re.compile(r"^" + re.escape(base) + r"( \(\d+\)| \d+)?$")
            return [n["id"] for n in A["nodes"] if n["kind"] == "part" and rx.match(n["name"])]
        n = by_name.get(pattern)
        if not n: raise SystemExit(f"CAD node {pattern!r} not found")
        return [n["id"]]

    # measured hardware lines of the steps (sizes): first line per name
    hw = {}
    for s in A["steps"]:
        for h in s.get("hardware") or []:
            hw.setdefault(h["name"], h)

    purch = {}
    with CSV.open(encoding="utf-8") as f:
        for r in csv.DictReader(f):
            purch[r["item"]] = r

    def render_nodes(iid, patterns, ids):
        """Nodes drawn in the item's picture: a whole module / group, else one instance of a fastener family."""
        if any(p.startswith("@") for p in patterns) or iid in ("motorized-impeller", "cshm-insert", "filter-cover"): return ids
        return ids[:1]

    items = []
    for iid, (name, cat, key, nodes, image, station) in CAT.items():
        ids = [x for p in nodes for x in resolve(p)]
        r = purch.get(key)
        if r is None: raise SystemExit(f"no purchasing row for {key!r} (CSV item names are authoritative)")
        in_erp = r["vendor"] not in ("", "Not in ERP")
        p = None
        if in_erp:
            p = dict(supplier=r["vendor"], supplierNumber=num(r["supplier_no"]), vendorPartNumber=r["vendor_pn"], erpStock=r["erp_stock"],
                     erpDescription=r["erp_description"], uom=r["erp_uom"] or None, qtyPerUom=num(r["qty_per_uom"]),
                     erpStatus=r["erp_status"] or None, match=r["match"], note=r["basis"])
        # identification: the measured size of the step data where the CAD has it
        cad_name = {"plate-screw": "Self-Tapping Sheet Metal Screw", "guard-screw": "Impeller Guard Sheet Metal Screw", "bm-screw": "Sheet Metal Screw",
                    "data-tag-rivet": "Data Tag Rivet", "bonded-washer": "Bonded Sealed Washer"}.get(iid, key)
        h = hw.get(cad_name) or next((hw[b] for b in (re.sub(r"[*@].*$|^@", "", x) for x in nodes) if b in hw), None)
        spec = SPEC.get(iid) or " · ".join(x for x in ([h.get("size"), h.get("length"), h.get("drive")] if h else []) if x and x != "—") or None
        kind, arg = image
        img = f"assets/unit/decals/{arg}" if kind == "artwork" else f"assets/unit/hardware/{iid}.png"
        steps = sorted(k for k, lst in STEPS.items() for (i, *_rest) in lst if i == iid)
        sq = {str(k): sum(q for (i, q, *_r) in STEPS[k] if i == iid) for k in steps}
        new_total = sum(q for k, lst in STEPS.items() for (i, q, _u, new) in lst if i == iid and new)
        new_total += sum(q for i, q in PACKED if i == iid)
        items.append(dict(id=iid, name=name, category=cat, purchasingKey=key, spec=spec, nodes=ids, image=img, imageKind=kind,
                          quantityPerUnit=new_total, relatedSteps=steps, stepQty=sq, purchasing=p, workArea=station,
                          packedSeparately=any(i == iid for i, _ in PACKED),
                          render=(dict(view=arg, nodes=render_nodes(iid, nodes, ids)) if kind == "cad" else dict(shape=arg) if kind == "representative" else None)))
    # checks: an item with CAD nodes (not a group) is allocated exactly as many times as the CAD has instances
    bad = []
    for it in items:
        if it["imageKind"] == "cad" and it["id"] in ("lock-washer", "motor-bolt", "hex-flange-bolt", "guard-screw", "bm-screw", "bonded-washer",
                                                     "data-tag-rivet", "clamp-bolt", "hex-nut", "clamp-bracket", "filter-clamp-knob"):
            if len(it["nodes"]) != it["quantityPerUnit"]: bad.append(f"{it['id']}: CAD {len(it['nodes'])} vs allocated {it['quantityPerUnit']}")
    clip = next(i for i in items if i["id"] == "clip-nut")
    if clip["quantityPerUnit"] != 14: bad.append(f"clip nuts: {clip['quantityPerUnit']} (expected 14 = 8 + 4 + 2)")
    if bad: raise SystemExit("hardware allocation does not match the CAD:\n  " + "\n  ".join(bad))
    steps = []
    for k in range(1, len(A["steps"]) + 1):
        steps.append(dict(step=k, title=A["steps"][k - 1]["title"],
                          items=[dict(id=i, qty=q, use=u, isNew=new) for (i, q, u, new) in STEPS.get(k, [])]))
    # v3.1: one group per installation location (all 14 clip nuts are installed in step 2: base flange, bracket supports, door)
    prep = dict(item="clip-nut", total=clip["quantityPerUnit"],
                groups=[dict(step=k, qty=q, title=A["steps"][k - 1]["title"], location=u.split(":")[0])
                        for k, lst in sorted(STEPS.items()) for (i, q, u, new) in lst if i == "clip-nut" and new])
    if sum(g["qty"] for g in prep["groups"]) != prep["total"]: raise SystemExit("clip-nut preparation groups do not add up to the total")
    out = dict(version=1, generated="pipeline/unit/build_hardware.py",
               source=dict(purchasing="pipeline/unit/data/hardware-purchasing.csv — 'Supplier match' of Mist-Fit-550_Hardware-by-Step_with-Suppliers.xlsx "
                                      "(ERP__Suppliers.xlsx, Aeroex, 2026-12-07); authoritative — missing entries are shown as 'Not provided'",
                           quantities="CAD node counts and the authored 39-step sequence (assets/unit/assembly.json)"),
               items=items, steps=steps, packed=[dict(id=i, qty=q) for i, q in PACKED], prep=prep)
    OUT.write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n")
    n_p = sum(1 for i in items if i["purchasing"])
    print(f"{len(items)} hardware items ({n_p} with supplier and vendor P/N, {len(items) - n_p} not provided), "
          f"{sum(len(s['items']) for s in steps)} step lines -> {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
