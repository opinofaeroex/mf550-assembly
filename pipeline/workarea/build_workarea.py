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
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from bench_model import bench_objects  # noqa: E402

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

    # ---------------------------------------------------------------- v3.2: the bench, measured on the photographs (bench_model.py)
    title_step = {t: k for k, t in step_title.items()}
    label_steps = sorted({k for it in H["items"] if it["category"] == "Label / decal" and re.search(r"warning|caution", it.get("name") or "", re.I)
                          for k in it["relatedSteps"]})                     # the warning / caution labels (like the rolls on the rod)
    slots = bench_objects(obj, items, H["prep"], lambda t: title_step[t], label_steps)

    # ---------------------------------------------------------------- stations, tools, hardware
    STATIONS = [   # v3.2: camera targets on the measured positions
        ("power", "Power tools and charging", "Cordless drill / drivers lined up on the bench, chargers and power bar on the board.", (-1.48, 1.18, -0.05), (-1.10, 1.58, 1.40)),
        ("hardware", "Hardware bins and clip-nut preparation", "Fasteners in the bin wall; the clip nuts of the unit counted out together on one tray on the bench in front.", (-1.02, 1.15, -0.05), (-0.80, 1.52, 1.40)),
        ("handtools", "Hand tools (pegboard)", "Torque wrench, ratchet, wrenches, screwdrivers, pliers, strippers, crimper and rivet gun on the pegboard.", (0.12, 1.33, -0.32), (0.22, 1.52, 1.20)),
        ("labels", "Labels, decals and documents", "Label rolls, the front decal sheets, the data tags and the work documents.", (0.80, 1.42, -0.30), (0.85, 1.58, 1.20)),
        ("sealing", "Sealing and finishing (right end)", "Caulking gun, cleaning alcohol, boxed hardware and protective equipment.", (1.50, 1.25, -0.15), (1.00, 1.62, 1.25)),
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
               source="Six photographs of the MF-550 assembly bench (WorkArea1-6, Aeroex) — measured in v3.2, see docs/work-area.md § 7",
               frame="metres; x along the bench (left to right as photographed), y up (floor 0, bench top 0.90), z towards the operator",
               # v3.1: the opening view = the WorkAreaPerspective reference (camera recovered from the screenshot: the six rack-upright
               # end points re-projected with 0.55 px RMS at the viewer's 40° vertical field of view); entered with a smooth glide
               overview=dict(target=[0.0, 1.25, 0.0], position=[-4.733, 1.268, 3.894], fov=40, refAspect=2.055,
                             enter=dict(position=[-6.2, 2.35, 6.1], dur=2.2)),
               narration=narration,
               # v3.2: lighting of the photographs (WorkArea.js #lights): ceiling light, warm LED strip under the top shelf
               lighting=dict(hemi=0.7, key=1.5, fill=0.4, led=2.4, ledX=[-1.25, 0.0, 1.25], ledY=2.17, ledZ=0.05),
               room=dict(wallZ=-0.75),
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


def _num_word(n):
    words = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen".split()
    return words[n] if 0 <= n < len(words) else str(n)


def work_area_narration(stations, tools, prep, objects):
    """v3.1: spoken introduction of each work-area section (WorkArea.js plays one per section, tools/narration records them).
    Every sentence comes from the work-area data, the step data or docs/work-area.md — what the photographs do not show is said
    to be confirmed, never invented; no safety instruction is added that the process documents do not contain."""
    T = {t["id"]: t for t in tools}
    def tool_line(tid, what):
        t = T[tid]; return f"{what} {_steps_words(t['steps'])}." if t["steps"] else ""
    groups = prep["groups"]
    step_of_prep = ", ".join(sorted({str(g["step"]) for g in groups}))
    # v4.0: the clip nuts are one item in one position (all installed together in step 2)
    together = f"the {_num_word(prep['total'])} clip nuts of one unit, counted out together on one tray"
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
        f"In front of the bins lie {together}.",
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
        prep=(f"Before you start, count out the {_num_word(prep['total'])} clip nuts of one unit and keep them together on the tray. "
              f"This only prepares them. All of them are installed together in step {step_of_prep}."),
        review=(f"Every tool is at its place, the hardware is within reach, and the clip nuts are counted out for step {step_of_prep}. "
                "Start the unit installation when you are ready."),
        stations=st,
        sources="workarea.json (stations, tools and their steps from assembly.json, hardware.json, the prep groups) and docs/work-area.md "
                "§ 5 (items to confirm); no safety or handling instruction is added beyond the step instructions")


if __name__ == "__main__":
    main()
