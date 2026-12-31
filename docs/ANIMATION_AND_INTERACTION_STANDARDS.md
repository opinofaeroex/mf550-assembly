# Animation and Interaction Standards — Mist-Fit 550

**Status:** binding reference for all future work on the Mist-Fit 550 assembly viewer.
**Reference implementation:** v2.1, merged as `cc98332` (PR #9). Its animations, camera behaviour, collision rules,
tool interactions and operator interface are the **baseline**: every change must keep or exceed this quality.
**v2.2** (main-unit process update) extends it with the techniques marked *v2.2* below: bench sub-assemblies,
staged parts with holds, effects attached to parts, motor leads, new tools and indicators.
**v2.3** (main-unit refinement) adds the techniques marked *v2.3*: rotated bench sub-assemblies on a worktable,
cable ties, a jacketed cable with stripping and twisting, the torque wrench, the soft highlight, the outside step
label and the operator check line.

**Who reads this:**
- every developer, before changing an assembly step, an animation, a tool, the camera or the interface;
- every Claude Code session, before such changes. `CLAUDE.md` at the repository root makes this mandatory.

Everything below describes techniques that exist and work in the code today, with the file and function
that implement them. Nothing here is aspirational. When a new technique proves itself, add it (see § 12).

---

## Contents

1. [Architecture: where everything lives](#1-architecture-where-everything-lives)
2. [A. Animation philosophy](#2-a-animation-philosophy)
3. [B. Camera behaviour](#3-b-camera-behaviour)
4. [C. Mechanical accuracy and collisions](#4-c-mechanical-accuracy-and-collisions)
5. [D. Tool interaction](#5-d-tool-interaction)
6. [E. Assembly sequence](#6-e-assembly-sequence)
7. [F. User experience](#7-f-user-experience)
8. [Validation workflow (mandatory)](#8-validation-workflow-mandatory)
9. [Recipes](#9-recipes)
10. [Shared parameters](#10-shared-parameters)
11. [Publishing workflow](#11-publishing-workflow)
12. [Maintaining this standard](#12-maintaining-this-standard)

---

## 1. Architecture: where everything lives

The unit-installation tutorial is **data-driven**:
- Every motion, tool pose, effect and camera shot is computed **at build time** from the CAD and checked
  against it.
- The browser only **plays** the recorded tracks.

Do not add hand-animated motions in the browser; author them in the pipeline, where they are collision-checked.

```
STEP (grouped assembly) ─► pipeline/convert_step.py ─► GLB + converter assembly.json
                         └► pipeline/unit/analyse_unit.py ─► unit-analysis.json (axes, heads, sizes, contacts) + meshes
tool STEPs ─────────────► pipeline/unit/build_tools.py ─► public/assets/unit/tools/*.glb + tools.json
                                         │
pipeline/unit/steps_unit.py (the authored sequence)  ──►  pipeline/unit/build_unit.py (Step API, checks, camera shots)
pipeline/unit/standards.py  (shared parameters)      ──►       │
                                                              ▼
                     public/assets/unit/assembly.json  (steps + tracks + fx + camera shots + checks)
                     docs/unit-engineering-report.md   (generated: hardware, checks, camera table, open items)
                                                              │
public/js/unit/UnitSequencer.js  step clock, loop, manual navigation only
public/js/unit/UnitRig.js        applies part / tool tracks and effects (bead, line, mandrels, decals, spinArrow)
public/js/unit/UnitCamera.js     follows the camera shots on the step clock
public/js/unit/standards.js      shared run-time parameters
public/js/main.js                appearance (hidden / active / ghost), floor shadow, step card, UI wiring
```

**Data contract (`assembly.json → steps[i]`):**

| Field | Format | Meaning |
|---|---|---|
| `tracks.parts[]` | `{node, axis, pivot, keys:[[t, Tx,Ty,Tz, qx,qy,qz,qw, angle, ease]], hold?, kit?}` | Rigid **delta** on the CAD pose: `D = Tr(T)·R(q)·Tr(P)·Rot(axis, angle)·Tr(−P)`. The **last key is identity**, so every motion ends exactly at the CAD position. |
| `tracks.tools[]` | `{tool, keys:[[t, pos(3), quat(4)]], sub:{channel:[[t, value, ease]]}, socketScale, socketAF, bit, jaw}` | Pose of the tool's **working frame** (origin = working point, +Y into the tool). `sub` drives moving tool components: `trigger`, `nose`, `knob`, `plate`, `jaw`. |
| `tracks.fx[]` | `bead`, `line`, `mandrels`, `decal`, `spinArrow`; *v2.2:* `gasket`, `cable`, `dims`, `airflow` | Effects with their own timing (grow / draw / show / pull / press / `t:[t0,t1]`). *v2.2:* `attach` (node id) = the effect follows that part's rigid motion; `kit` = also shown in the components view; `group` = a later step's group supersedes the earlier one (motor leads). |
| `camera` | `{dir, xray, underside, wide, close, shots:[[t, tx,ty,tz, dx,dy,dz, radius, glide?]], shotKinds, shotBlocked, shotInside}` | Authored hints and the build-time camera shots (model frame, metres). *v2.6:* `glide` = 1: the move to that shot spans the whole interval since the previous one (slow orbit); `inspect` = timed highlight windows `[{t:[t0,t1], parts}]`; `callout: "fixed"` = step label anchored on screen. |
| `checks[]` | `{what, samples, clear, collisions}` | Every collision check of the step (shown in the engineering report). |
| *v2.6* `action`, `speechCues` | `"Install the … ."`, `[[sentence prefix, t]]` | The step's call to action (right-hand step list); narration sync cues (the sentence starts at step time t, § 7 F1). |
| `hardware[]`, `tools[]`, `flags[]` | | Hardware lines with measured sizes and status; tools used; open engineering items (not shown to the operator, see § 7). |

The parts tutorial (69 steps, `scene/Sequencer.js`, `scene/Explode.js`, `scene/CameraController.js`) is a separate,
older system. Its exploded view uses `CONFIG.explodeScale = 6` with `CONFIG.explodeSoftCap` (`public/js/config.js`).

---

## 2. A. Animation philosophy

**Rule A1 — Every animation is a real mechanical operation.**
- A component moves the way a person installs it: along its fastener axis, along the guides of its track, or
  straight up / down through a real opening.
- Tools perform the operation they are used for (§ 5).
- Nothing moves for effect.

**Rule A2 — End exactly at the CAD, start from a staging pose.**
- Tracks are written from a staging offset to the CAD pose. The last key of every part track is the identity
  delta, so the assembled state is the exact CAD geometry.
- `tests/smoke.cjs` [14] asserts a maximum residual of 0 m.
- Rotations finish on a whole turn. For hex parts a multiple of 60° is enough, because it looks identical and
  keeps wrench strokes and part rotation in step (`Step.to_json`).

**Rule A3 — Physically plausible paths and orientations.**

| Motion | Technique (`build_unit.py`) |
|---|---|
| Fastener insertion | `fastener()`: along its own axis from `length + gap` out. Hand start: straight insertion (55 % of the time) to the thread engagement, then 1.5 hand turns. |
| Clip nut | `fastener(kind="clip")`: slides along `slide` **riding a small offset along its own axis** (the spring legs over the sheet), then snaps home along the axis. |
| Rigid component / module | `place()`: authored path of straight segments, intermediate keys every 40 mm. An optional start tilt is removed along the path. |
| Placement alternatives | `choose_place()` (`steps_unit.py`): picks the first collision-free option from an ordered list (vertical first). |
| Sub-assembly | Relative motions first (impeller wheel up onto the motor shaft, inlet bellmouth up under it), checked mesh-to-mesh by `sub_assembly_checks()`. Then the group moves as one. |
| Hand-off between steps | A fastener started by hand in one step continues from that pose in the next (`Unit._carry`, `Step._carried`). There is no jump. |
| *v2.2* Bench sub-assembly | `Unit.bench_begin(names)` / `bench_end()`: the named parts are worked on at CAD + `BENCH.offset` (0.7 m above the open top). Their facts and collision meshes move there, so every operation (`place`, `fastener`, `drill`, `mark` …) runs unchanged, checked against the bench parts **and** the unit; keys stay deltas on the CAD pose. Then the whole group moves into the unit with `place()` (Phase 3: motor on its bracket, lowered in). |
| *v2.2* Staged parts and holds | `Step.stage(names, offset, tilt, approach)`: parts appear at a work position off the unit (door laid face down, connector insert below the L-connector). `Unit.finalize_holds()` gives every later step a constant `hold` track until the part moves again (the runtime shows untracked parts at their CAD pose); holds are not active parts. |
| *v2.2* Components-view position | `Step.kit(names, offset)`: explicit kit translation (used as is) where the first key is not a good exploded position (bench parts, the door clear of the filter modules). |

**Rule A4 — Vertical first, no gratuitous lateral moves.**
- Prefer straight up / down where the mechanism allows it:
  - base clip nuts rise 40 mm from below;
  - door clips rise onto their flange;
  - filter-clamp bolt brackets come down from above and then in;
  - the impeller assembly rises from below through the open base;
  - the HEPA filter is lowered.
- Use lateral motion only where the geometry requires it, for example filter modules sliding in along their
  tracks from the front.
- `clip_dir()` and the `choose_place()` option lists encode this order.

**Rule A5 — Smooth, controlled, readable timing.**
- **Opening.** Every step opens with a 1.5 s hold (`STEP.opening_hold`) on the overview shot before anything
  moves.
- **Durations.** Placement time scales with path length: 0.9 s + length / 260 mm/s, clamped to 1.2–3.2 s.
- **Easing.** Part tracks ease into their final key with ease-in-out cubic (`ease = 1` on the key). Intermediate
  path keys, spins and screw turns are linear (`ease = 0`), so rotation speed is constant. Tool-track segments are
  always eased (`UnitRig.#toolPose`), so every tool approach, hop and retract starts and stops softly.
- **Loop.** A step plays, holds 1.6 s (`LOOP.hold`), then repeats from its starting poses with the same
  objects. The sequence **never advances on its own** (`UnitSequencer.update`).

**Rule A6 — Do not fake what the data does not contain.**
- If the CAD or the supplied data lacks something (a hole, a torque, a tool model, wiring), do not invent it.
  Show the closest honest representation and record a flag (`Step.flag`), which goes to the engineering report.
  - A resized socket is labelled.
  - A placeholder bit is orange and labelled.
  - An unreachable screw turns in without a tool.
  - *v2.2:* a socket extension and a resized tap are labelled; unconfirmed electrical terminations stay
    unterminated (the motor leads not identical in both wiring diagrams are routed and parked, not connected).

---

## 3. B. Camera behaviour

**Rule B1 — Every step has its own camera plan, derived from its operations.** The camera is planned at build
time as a list of **shots** `[t, target, direction, radius]`. Each operation adds its own (`Step._shot`):

| Shot kind | Added by | Purpose | Minimum radius |
|---|---|---|---|
| `overview` | `_frame_shots()` at t = 0 | Components **at their starting points** and where they go (staging offsets included) | 95 mm |
| `wide` | `place()` start, `spin()` | The whole insertion path of a component / module | 120 mm |
| `detail` | `fastener()`, clips, `place()` at 62 % of the motion, `decal()` | The fastener entering its hole, the mounting interface | 62 mm |
| `tool` | `drill()`, `rivet()`, `wrench()`, `bead()`, `mark()` | The tool-to-component interaction | 120 mm |
| `result` | `_frame_shots()` after the last motion | Wider view of the completed operation | 95 mm |

**Rule B2 — Angles are chosen from the geometry, not by hand.** `_view_dir()` scores candidate directions:
- **Candidates:** every 30° of azimuth at elevations −55° … 70°, plus the step's preferred direction
  `camera.dir`.
- **Closeness to the preferred view:** angle / 30°.
- **Insertion axis seen from the side:**
  - target 50° from the axis, so the fastener is seen entering its hole;
  - 65° for tool shots, so the tool and the joint are both visible;
  - penalty |angle − target| / 25°.
- **Clear line of sight:** a thin cylinder (r = 4 mm) from the working point to the camera is collision-checked
  against the installed parts, +4 per occluder.
  - For tool shots it is also checked against **the tool body at its working pose** (`_tool_sight`).
  - In x-ray steps only the step's own parts count, because the rest is ghosted.
- **Camera never inside geometry:** a 12 mm sphere at the camera position (`_inside`), +50.

The result per shot (`shotBlocked`, `shotInside`) is in the data and in the camera table of the engineering report.

**Rule B3 — Zoom follows the operation.**
- The radius is the framing sphere: small fasteners close (≥ 62 mm), tools and brackets medium (≥ 120 mm),
  modules and the unit wide (their extent).
- At run time `viewer.fitDistance(radius, 1.12)` converts it to a distance for the actual viewport and step-card
  insets.
- Never frame a small part so tightly that its surroundings disappear: the v2.1 review raised the minimum radii
  for exactly that reason.

**Rule B4 — Smooth, professional run-time behaviour** (`UnitCamera.update`, every frame after the sequencer):
- The camera follows the shots on the **step clock**. It starts moving to the next shot at most 0.9 s (or
  70 % of the interval) before it is due.
- It blends target, direction (slerp) and distance (log-space) with exponential smoothing (3.2 /s).
- It **orbits about the target**, so it never cuts straight through the unit.
- Shots closer than 0.35 s are merged at build time, which avoids nervous camera moves.
- The animation never depends on the camera.

**Rule B5 — The operator is in charge.**
- Any user orbit, zoom or pan pauses the automatic camera (`pauseByUser`), and it never overrides the user.
- **Refocus** (`C`, the chip) or the next step resumes at the current shot.
- A loop restart returns to the first shot.

**Rule B6 — Authoring hints per step** (`camera` dict in `steps_unit.py`):

| Hint | Effect |
|---|---|
| `dir` | Preferred direction (target → camera). |
| `xray` | Ghost the rest of the unit (inside operations). |
| `underside` | Hides the floor shadow for views from below. It is also hidden in the components view. |
| `wide` | Frame the whole unit. |
| `close` | v2.0 static fallback framing. |

---

## 4. C. Mechanical accuracy and collisions

**Rule C1 — Collide against the real parts, never a bounding box.**
- `unitlib.World` holds the exact meshes of every installed part in an FCL collision manager. A part becomes an
  obstacle when its own motion has been recorded (`Step._install`).
- Real openings stay open: the impeller rises through the open base, plates enter through the filter opening.
  The unit's bounding box is used **only** to route tool hops around the outside (`_route`).
- Query geometry is cached per mesh (`World._geom`), which keeps a full build at about 25 s.

**Rule C2 — Every motion is sampled and recorded.** Tolerances are in `pipeline/unit/standards.py`:

| What | Samples | Tolerated |
|---|---|---|
| `place()` path | 36 along the path | Listed seating contacts in the last 6 samples only. |
| `fastener()` insertion | 20 | Its mating parts once the tip is within length + 2 mm (threads / holes modelled at nominal size). |
| Clip-nut slide | 40 + 6 snap | The mating sheet is **not** tolerated during the slide; only the final snap may touch it. |
| Tool working pose and retract sweep | Up to 130 mm along the axis | Nothing (1.5 mm tool tolerance). |
| Every tool-track segment | 8 per segment | Nothing (`_check_tool_path`). |
| Wrench stroke | Engaged, half-swung, swung, lifted, approach | Nothing. |
| Sub-assembly relative motions | 30 | Final seated contact only. |

Part penetration tolerance is 0.6 mm (coarse tessellation), tools 1.5 mm, caulking nozzle 1.2 mm.

**Rule C3 — No silent pass-through.** If no collision-free path exists:
1. **Find another valid approach.** Try another direction, ride offset, travel or option list (`clip_dir`,
   `choose_place`), a clearance height, or a route around the unit.
2. **Use another supplied tool or technique** that a mechanic would use:
   - the wrench instead of the drill where the drill body cannot reach;
   - the strain-relief hex turned from outside when the locknut has no swing room;
   - shorter wrench strokes in a narrow arc.
3. **If it is a CAD issue,** for example a screw whose hole is not modelled, keep the motion, record the check
   as not clear and **flag** it.
4. **Never widen `allow` sets to hide a collision.** Allowed contacts are only the documented mates at seating.
   A known CAD duplicate (Clip Nut (12)/(5) over (6)/(7)) is the one exception, and it is flagged.

**Rule C4 — Respect access.**
- Tools and components reach their location only through openings that exist.
- Tightening sense is right-hand: clockwise seen from the tool side (`sgn` in `fastener()`, `drill()`,
  `wrench()`).

Current state (v2.2): 161 checks, 158 clear. 18 of 19 tool paths and all 16 clip slides are clear. The three
not-clear checks are flagged CAD issues (see the engineering report): two bellmouth-plate screws without a modelled
hole, and the tap grazing two side-wall clearance holes that are about 0.5 mm off the screw axes.

---
**Rule C5 — Stage-frame holds (v4.1).** A part held in the stage frame while the unit turns over (`hold_in_stage`) gets a key of
the same pose in the CAD frame 1 ms after `stageUntil`: a segment is never interpolated between a stage-frame key and a CAD-frame
key (before v4.1 the step 19 plate swung through a vertical pose in front of the unit for 0.3 s).


## 5. D. Tool interaction

**Rule D1 — Common tool life cycle** (`_tool_pose_free`, `_clear_height`, `_hop_height`, `_route`, `_hop`):

1. **Roll.** Choose the roll about the working axis (12 candidates per hint) so that the tool clears the
   installed parts at the working pose **and along the whole straight retract** (0–130 mm).
2. **Approach** along the working axis from a clearance height. The first fastener starts at the operation's
   `first_clear` height or higher.
3. **Engage.**
   - Drill: stop 6 mm short, then the socket goes over the head.
   - Rivet gun: the nose sits 0.5 mm off the flange, then on it.
   - Wrench: the jaw is set to the measured hex + 0.3 mm before it appears.
4. **Operate** (operation-specific, below).
5. **Hop between fasteners.**
   - First try a straight hop at a clearance height, raising it in steps (+0 / 80 / 180 / 320 mm).
   - If no height works, route **around the unit** through one or two vertical edges or over the top of its
     box (margins of 140 / 220 / 320 mm).
   - The tool orientation is slerped along the route.
6. **Retract** along the axis to a clear height.

Every segment of the resulting track is collision-checked (§ 4).

**Rule D2 — Operation-specific behaviour (keep it specific):**

| Tool | Operation (as implemented) |
|---|---|
| **Drill + socket** (`drill`) | Socket resized radially to the measured hex and labelled. Engage, then the fastener turns home (4 turns, 0.3 s/turn) while **the drill body and socket stay still**. The orange **rotation arrow** shows the tightening. If no roll keeps the drill clear, hex heads fall back to the wrench (flagged). |
| **Rivet gun** (`rivet`) | Rivet inserted by hand first. Gun nose onto the flange, trigger and nose stroke, mandrel pulled and broken (`mandrels` fx). Rivets are worked **around the unit in angular order** (no back-and-forth through it). First two at full pace, then 0.6×. |
| **Adjustable wrench** (`wrench`) | Roll chosen so the **whole stroke** (engaged, half, swung, lifted, approach) is clear. 60° strokes, otherwise 45 / 30 / 25° with more strokes (flagged). Lift off, swing back, re-engage. Part rotation stays in step with the wrench. |
| **Caulking dispenser** (`bead`) | Nozzle follows the joint (48 keys) with a trailing tilt. Knob turns and plunger advances (`sub`). The bead grows along its path (`bead` fx) and stays applied in later steps. |
| **Marker** (`mark`) | A straight line from the head centre across its edge onto the clamped surface (`line` fx draws on). |
| **By hand** (`drive_with_hand`) | Only where no supplied tool can reach (checked) or none is needed. |
| *v2.2* **Drill + extension** (`drill(extension=…)`) | Drill body set back on a socket extension (generic Ø12 mm bar, labelled) where the body cannot reach: the motor-bracket bolt next to the front wall. Collision mesh includes the bar. |
| *v2.2* **Ratchet + deep socket** (`ratchet`) | Supplied Husky 3/8 in ratchet with the supplied deep socket (resized radially): slid on along the axis, short strokes, the handle swings back without lifting, slid off. Used where an open wrench has no swing room (L-connector locknut). |
| *v2.2* **Adjustable wrench, sideways / hold** (`wrench(approach="handle", hold=True, total_deg=…)`) | Slid onto flats along its handle where the axis is blocked (gauge stem through the box side opening); `hold` engages and holds a bolt head while the drill drives its nut (`release_wrench()`); `total_deg` = exact total turn (gauge ends dial-upright). |
| *v2.2* **Crimper** (`crimp`) | Ferrule slid onto the lead end; the open crimper (lower jaw and handle on their pins, `sub` channels `jaw` / `handle`) comes in along its handles until the die nest surrounds the ferrule, closes, opens, backs out. Roll chosen collision-free. Spliced pairs (`splices={lead: offset}`): both leads held side by side, one larger splice sleeve (`SPLICE`) centred between them, one crimp per pair. |
| *v2.2* **Tap drill** (`tap`) | Drill with the supplied tap (resized radially to the hole, labelled): align on the hole axis, cut through the sheet (tap turns, arrow clockwise), reverse out (arrow counter-clockwise), hop, retract. |
| *v2.2* **Caulking, other sealants** (`bead`, `bead_path`) | Colour per material (`SEALANT`: HT200 grey, silicone white) and the cartridge contents recoloured; `bead_path` follows a polyline with rounded corners, also on a staged part (`attach`, `xform`). |
| *v2.4* **Screwdriver** (`screwdriver(targets, turns, …)`) | Supplied screwdriver (`Vykrutka.STEP`, tip at the origin): approach along the screw axis, align, engage, the blade turns (`sub.driver`) with the orange `spinArrow`, retract; next screw. Each pose collision-checked (`screwdriver on …`). Used for the PE clamp screw and the four insert screws. |
| *v2.4* **Wire cutter / stripper** (`strip(ops, kind="cut" \| "strip" \| "cutstrip")`) | Generic model (not supplied — labelled *GENERIC*): comes in across the lead, jaws close (`sub.jaw`), the factory end is cut off (`cable.cut` drops and fades) and / or the insulation slug is pulled off along the lead (`core`); open, retract. GND keeps its end. |
| *v2.4* **Push-button terminals** (SQUICH) | Buttons are separate parts, staged lifted (`SQUICH.lift`, flagged) and pressed down (`press_dur`) right after their conductor is in; an unused terminal is closed empty. |
| *v2.5* **Removal** (`remove(names, path, dur, label)`) | An installed group taken out again (Fibre Bed Filter after the electrical test): from its CAD pose along a path of eased legs (lift, carry, set down), collision-checked against the unit with the group taken out of the collision world; node field `removed` hides it in later positions and in the overview. Parts that are never fitted (packed separately) are `Unit.loose` with an explicit components-view position. |
| *v2.5* **Gauge pointer** (`needle(...)`, fx group `gauge-needle`) | A pointer the CAD gauge does not have, attached to the gauge; a later step re-emits the group (rest at zero, reading with small fluctuations inside the green band of the level sticker). Motor-driven readings only while the motor turns (`spin(run_on=…)`, whole extra turns). |
| *v2.6* **Inspection orbit** (`inspect(start, faces, end)`, fx `inspect`) | A visual check of a whole part: the camera glides face to face (`glide` shots, 90° each) and stops while the voice says what to check there; the face's bends (`unitlib.bend_lines`: bend lines found in the CAD mesh) are drawn as orange tubes and its rivets get rings plus the part highlight (`camera.inspect`); the part itself keeps its normal look. |
| *v2.6* **Fasteners started together** (`fastener(..., shot=False)` + one `_shot`) | Several fasteners far apart (corners of the impeller guard) are started by hand in one view of the whole part instead of one close-up each (no corner-to-corner camera jumps); the drill then visits each one with its own tool shots. |
| *v2.5* **Workshop storage** (`storage(...)`, fx `storage`) | Presentation surroundings under a static stage root (never moved, never part of the product) and stored copies of the finished unit (one `InstancedMesh` per material, interior parts and small fasteners left out, fewer copies on the Raspberry Pi profiles); the unit itself is carried by a rigid offset of the whole model (parts, effects, tools) that every position change resets. |
| *v3.0* **Whole unit turned over** (`turn_unit(axis, deg, lift, pivot, props)`, fx `carrier`) | The unit is lifted clear of the floor, turned and set down as one rigid body — every part, effect and tool follows (`UnitRig.#setCarrierMatrix`: C · B on each child of the model root except the static stage). Corners of every installed part are checked against the floor and the static props through the motion. Shots during the turn are given in the stage frame (`stage_shot`); all other shots are computed in the CAD frame as usual and moved into the stage frame at build time (`to_json`). Parts that must stay put while the unit turns (the plate assembly on the worktable) keep stage-frame keys up to `stageUntil` (`hold_in_stage`); props that must not turn are `prop(..., static=True)` (under the stage root). A step that turns the unit over and back (steps 20–21) keeps the turning sense; the step after it starts upright. |
| *v3.1* **Drill with turning chuck and bit** (`drill(..., spin=True)`) | Where engineering asks to see the motorized fastening (step 21): chuck, adapter, socket and the placeholder bit turn about the tool axis (`sub` channels `chuck` / `adapter` / `socket` / `bit`, clockwise from the tool side) while the screw runs home; the drill **body** stays still and the orange arrow stays as the secondary indicator. The shortest extension (`STEP21.extensions`) for which every working pose and retract is collision-free is chosen per step; a screw no straight drill reaches is turned in by hand (flagged). Tool shots frame the bit at the screw **and** the drill body on its extension. |
| *v3.1* **Solid props** (`prop(..., solid=True, solid_xform=None)`) | A presentation element the parts rest on (worktable, wooden supports) becomes a collision obstacle for every motion and tool path of that step only (also in the turned-over frame of a carrier step, `solid_xform`); props are drawn with a depth offset so a thin part resting on them never shows them through itself. Supports are sized from the **measured** underside of what they carry (`BENCH.support_gap`). |
| *v3.0* **Pre-applied material** (`gasket(..., preapplied=True)`) | A strip that comes on the part as supplied (door gasket tape on the filter cover) is shown from the start of the step, never laid, and needs no shot or time. |
| *v3.0* **Timed x-ray start** (`camera.xrayFrom`) | The x-ray view begins at a time (the unit is first seen whole while it turns over); together with `xrayUntil` it gives an x-ray window. |
| *v2.4* **Bead outside a neighbour** (`bead_path(away=…, rel=(part,))`) | The nozzle leans away from a point (`CAULKING.lean_away`) and the dispenser is checked *relative to* a part that moves with the bead (`rel`) — e.g. the door silicone outside the Door Frame. Corner rounding small enough (`corner=2`) to keep the bead clear of a square corner. |

**Rule D3 — Indicators instead of unrealistic tool motion.** When moving the tool would misrepresent the
operation, show an indicator instead. The reference case:
- **Do not rotate the drill to show tightening.**
- The `spinArrow` fx is a 270° orange (#ff7a1a) torus arc with a cone head, about the fastener axis.
  - Its radius is the socket radius + 7 mm, and it sits 14 mm out from the head along the tool side.
  - It is visible **only between engagement and seating** (`t:[t0, t1]`), fading in and out over 0.15 s.
  - It turns slowly in the tightening sense (clockwise from the tool side).
- It is lightweight (MeshBasicMaterial, a few hundred triangles). It is oriented per fastener axis and never
  alters the CAD fastener geometry.
- New indicators follow the same pattern: an fx type built at build time, styled in `public/js/unit/standards.js`,
  timed to the operation, and hidden outside it.
- *v2.2* **Rotation of a running impeller**: the same orange arrow, large, about the shaft in the sense of rotation
  (backward-curved blades: counter-clockwise seen from above).
- *v2.2* **Airflow** (`airflow` fx): blue (#2f8fff) arrows travelling along the physical air path while the
  impeller runs (`spin(airflow=dict(paths, allow))`: in through the filters and the bellmouth into the eye, radially
  out of the wheel, then up around the motor — never through a solid part: each path is sphere-checked, only porous
  media / blade passages allowed) — never orange, so rotation and airflow cannot be confused.
- *v2.2* **Formed-in-place gaskets**: a sealant bead laid with the caulking gun (`bead_path`), in the colour engineering
  specifies for the animation (door gasket: black silicone, Ø = the CAD gap); the foam-strip `gasket` fx stays for
  strip gaskets.
- *v2.2* **Dimension call-outs** (`dims` fx, `Step.dims`): orange lines, arrowheads, a reference ring at the
  datum and inch labels, shown only while the decal / label they position is applied.
- *v2.5* **One label at a time** where the operation goes item by item (terminal numbers): each number from just before
  its item is worked until just after its lock, never all at once (`PINS.lead/hold/gap`).
- *v2.5* **Stickers** appear 0.4 s before they are applied (not waiting at their start position from the beginning of the step).
- *v2.4* **Labels on a part** (`dims(..., text_h=…)` with `attach`): smaller text and thinner lines for macro views —
  e.g. the terminal numbers 1–6 + PE on the insert, shown for the whole wiring step. Fractions in labels
  (`1.5 in`, `1/2 in min`). Dimensions that position a label stay until the labelled part is in place.

- *v3.1* **Push arrow** (`pressArrow` fx, `steps_unit.press_arrow`): a straight orange arrow on a button being pressed to its seated
  (CAD) pose; it appears 0.3 s before the press, travels down with the button over its whole stroke and fades 0.35 s after it is
  seated (`PRESS_ARROW` in `standards.py` / `standards.js`). Used for the six SQUICH actuator buttons of step 16.

**Rule D3c (v3.1) — Engineering reference views.** Where engineering supplies a camera reference (a screenshot of the wanted
view), recover its direction from the image (render-and-compare or re-projection of known points) and use it unchanged with
`Step.fixed_shot(t, target, radius, direction, glide=…)`: the direction is not re-scored, and the camera distance is limited
per shot (`camera.shotMax`, metres: `free_distance` along the direction − `CAMERA.limit_margin`) so the camera stays outside the
unit whatever the viewport does to the framing radius (`UnitCamera.shotState` takes the smaller of the fitted and the limited
distance). Enter it with a `glide` shot (slow orbit over the interval) after a hold of the previous view. Step 16, second
phase: `STEP16_PHASE2_VIEW` from *Connector_cameraPerspective*.

**Rule D3b (v2.5) — Timed views inside a step.** An operation may need the unit opened (x-ray) first and closed
afterwards (the impeller, then the gauge on the front): `camera.xrayUntil` ends the x-ray view and its highlight at a
time; a tool shot may carry an explicit reference view (`screwdriver(..., shot=dict(preferred=…))`) when engineering
supplies one; `camera.result = False` lets a step end on its own final view.

**Rule D4 — Realistic tool appearance.**
- Tools are the supplied CAD models with their original geometry; never replace them with generic shapes.
- Where the STEP has no colours, assign materials by **mechanical function**, as `styleRivetGun` does:
  - orange housing accents;
  - dark rubber grip and guard;
  - satin steel nose and screws;
  - dark battery.
- Keep them matte to satin (roughness ≥ 0.38). Avoid textures unless the model has UVs. Where one solid has
  regions of different function, split it with a per-vertex colour (the grip at tool-frame x < −60 mm).

---

## 6. E. Assembly sequence

**Rule E1 — Follow real dependencies.** A part can be installed only when:
- its mating parts exist;
- its access path is open;
- the parts it fastens into are present.

Example (Phase 3, v2.2 — engineering request; v2.1 had the bracket fastened first):
- The drive motor is mounted on the motor mounting bracket on the bench: motor up to the bracket, lock washers and
  bolts started by hand, impeller wheel onto the shaft, bolts tightened, tightening marks.
- The assembly is lowered into the unit onto the clip nuts of the bracket supports, then the bracket is fastened
  (drill with extension on all four bolts).
- The inlet bellmouth is not attached to the wheel: it goes in from below with its mounting-plate hardware (Phase 4).
- The motor leads are routed, crimped and terminated before Phase 4 (they pass through the L-connector).

**Rule E2 — One installation per part.**
- Every one of the 223 CAD components (v2.2: `MF-550-210-B_GROUPED_ASSEMBLY_03` + the connector insert) is
  installed in exactly one step. This is checked by the build (`parts never installed`) and by the tests.
- Parts that come pre-installed with the main body are shown with `show()` in step 1 (no motion) and listed as
  hardware there. Example: the ten back-panel closed-end rivets.
- They stay in the BOM.

**Rule E3 — Changing the order is an engineering change.** Before reordering:
1. List the dependencies: what each step fastens into, what blocks its path.
2. Rebuild and look at the checks.
3. Update texts, hardware lines and phase titles.

Animation, camera shots, visibility (hidden → active → installed), progress and navigation all follow the data
automatically. Do not change step titles without changing the operations.

**Rule E4 — Independent modules stay independent.** Stage Filter 1, Stage Filter 2 and the HEPA filter are each
installed as one module in their own step (tested).

---

## 7. F. User experience

**Rule F1 — Clarity for the operator.**
- **Step card:** phase, a concise instruction, hardware lines (`Name – size × length – Quantity: n` with their
  measured status) and the tools.
- **Spoken text** (`speech`): the same instruction in shorter, natural sentences.
- **Steps tab:** grouped by phase.
- *v2.4* **Concise texts and units.** Short imperative sentences; inch sizes as fractions (1/4 in, 3/8 in,
  1/2 in, 1.5 in), metric only where the size is not an inch size; the spoken text says the words ("half an inch").
- *v2.6* **Call to action.** Every step has one imperative line (`STEP_ACTIONS` in `steps_unit.py`, ≤ 100 characters)
  shown under its title in the step list: the main action and the requirement not to miss (size, count, orientation).
  The card and the voice give the full instruction.
- *v2.6* **Voice and picture in step.** Where the picture must wait for the voice (inspection faces, labels to read),
  `s.cue(prefix, t)` makes that sentence start at step time t (the recording's pause before it is lengthened) and
  the view stays until the sentence has been spoken (measured sentence length + `STEP.speech_tail`). Labels the
  operator must read stay in view at least `LABEL.read_hold`.
- *v2.6* **Step label.** It points at the step's parts; while those parts move fast (the spinning impeller) it is
  anchored on screen instead (`camera.callout = "fixed"`).
- *v2.4* **Natural voice.** Unit-tutorial texts are recorded with `npm run narration` (keys `unit-overview`,
  `unit-kit`, `unit-step-NN`); `npm run unit:build` prints a NOTE while a recording is missing or stale. Re-record
  before publishing a text change; add mispronounced words to `tools/narration/lexicon.json`.

**Rule F2 — No warning clutter.**
- No yellow or other attention colour in the operator UI. `--warn` is neutral grey (`app.css`).
- Open engineering items (`flags`) are **not** shown on the card or as badges. They live in the step data and in
  `docs/unit-engineering-report.md`.
- Genuine safety requirements are written into the **instruction text** in neutral form, for example "with the
  unit de-energised".

**Rule F3 — Visibility communicates state.**
- Parts of later steps are hidden. The current step's parts are highlighted.
- Inside operations use x-ray: the rest is ghosted and decals fade to 18 %.
- Earlier effects (beads, marks, decals) stay applied.

**Rule F4 — Exploded and components views.**
- **Parts tutorial:** ×6 pipeline vectors (2× v2.0) with a soft cap on the ~8 % longest, so the kit stays in the
  useful view.
- **Unit components view:** staging offsets ×2, capped at 0.75 m.
- In both, directions and relationships are unchanged.

**Rule F5 — Preserve the existing interaction model:**
- manual navigation only (*v2.4*: the one exception is the automatic restart after the final step — after its hold
  and once the narration has ended, the unit tutorial returns to its start; `CONFIG.animation.autoRestart`);
- PREVIOUS / NEXT;
- narration;
- gestures with either hand (*v2.8*; ☝ replay, *v2.9* ✋ palm up = pause / resume);
- collapsible side panel and (*v2.9*) collapsible step card;
- AR;
- BOM and Parts list synchronised with the 3D view.

**Rule F6 — Pause is exact (v2.9).** Pause / resume is one function, `App.togglePlayback(source)`, for the Pause
button, Space, the ✋ gesture and the AR Pause button. It freezes the step clock (`Sequencer.pause()` /
`UnitSequencer.pause()`: `update()` returns early), gives the camera `dt = 0` (unit shots and the parts-tutorial camera
tween hold), pauses the narration it was playing and resumes all three from the same frame. Any navigation ends a pause.
The production timing of a run is not paused (animation-only pause).

**Rule F7 — Terminology and thread callouts (v2.9).** One term per fastener family across text, speech, call to
action, hardware labels and report (*sheet metal screw* for the guard, bellmouth and plate screws). Thread sizes are
written as on the drawing (*#8-32 UNC*, *1/4 in NPT*) and spoken in words (*number 8-32 UNC*, *quarter inch NPT*);
`Step.tap(..., thread=...)` puts the thread in the tap tool label. Change text only — never geometry — for terminology.

**Rule F9b — Hardware panel position (v3.1).** The hardware panel floats on the **left** of the 3D view directly below the
step card (*HardwareRelocation_Interface* reference): `main.js #trackInsets` sets its top from the card's bottom and its
height from the room left in the view (it scrolls inside); a tall expanded card scrolls inside itself so the panel keeps up to
42 % of the view; the model is framed right of the left column. ≤ 860 px wide it becomes a strip along the bottom of the view.
Two or more lines switch to compact rows with a two-line size / description; an item installed at several locations has one
line per location and is counted once (*14 pcs · 1 item · 3 locations*).

**Rule F9 — Hardware and purchasing data (v3.0).** Every hardware item has one record in `assets/unit/hardware.json`
(`pipeline/unit/build_hardware.py`): name, category, identification, picture, CAD node ids, quantity per unit, related steps
and purchasing data copied from the authoritative list (`pipeline/unit/data/hardware-purchasing.csv`). The hardware panel
(`ui/HardwareTray.js`), the step card's *Hardware & purchasing*, the BOM data sheet and the work area read that record —
never a copy in a step script. Missing purchasing data is shown as **Not provided**; never guess a supplier, a vendor
P/N or a quantity, and never present a representative picture as the real part (it is labelled). The panel depends on
the navigation position only (never on the step clock), so loops, pause, the camera and 3D interaction leave it as it is.

**Rule F10 — Preparation is not a step (v3.0).** Work done before the numbered steps (the clip-nut preparation, the
work-area tour) lives in *Before you start* and the WORK AREA view: it never renumbers the steps, installs nothing and
never changes the step data or the 45-minute plan. *v3.1 (engineering change):* every clip nut is now **installed** in step
2 (*Install the clip nuts*: 8 base flange, 4 bracket supports, 2 upper door flange — one location after the other, each with
its own view; x-ray window only for the supports); the preparation counts them out by location for that step.

**Rule F11 — Work-area camera and narration (v3.1).** The WORK AREA opens with a glide (`overview.enter`) into the
*WorkAreaPerspective* camera (`workarea.json overview`, recovered from the screenshot: 0.55 px RMS); narrower views step back
along the same line (re-aimed when the view's size settles, until the user takes the camera); orbiting stays in front of the wall. Each section (overview, station, clip-nut preparation, review) has one
narration (`build_workarea.work_area_narration`, recorded as `wa-*` by `npm run narration`), played once on entering the section
by the work area's own `Narrator` (the assembly voice stays paused underneath); an item keeps its station's narration, a new
section stops the previous one, the tour waits for the voice before it changes section, and the bar has Pause / Replay / Mute /
volume. Mute is one setting for both voices (stored once; the assembly narration follows a change made in the work area). Narration texts come from the work-area and step data only — no safety instruction the process documents do not contain.

**Rule F12 — Work-area model from the photographs (v3.2).** Positions in the work area are read on the bench photographs in
the plane of the backboard, with the 4 ft (1.22 m) plywood sheet as the scale (`bench_model.py`: `p3()`, `p4()`, `p5()`), and
cross-checked against parts of known size; objects off the board are placed with their perspective and are approximate.
Primitives are drawn by `Shapes.js` (box, cylinder, prism, lathe, coil, tube, louvered bin, printed artwork, procedural
surfaces); the tutorial's tool models are reused through their light copies (`npm run workarea:models`), coloured as
photographed. What the photographs do not show is marked to confirm (`identify: false`), never invented. Budget on the High
profile: < 400 meshes, < 420 000 triangles (meshes sharing a material are merged per object); shadows and full-size textures on
the High profile only.

**Rule F13 — Production playback follows the plan (v4.0).** In *Unit Installation Production* a step plays for exactly
its planned time from `step-targets.json`: a whole number of animation passes at the speed that fills it (`n = round(plan /
pass)`, `speed = n·pass / plan` — never a frozen slow motion), then one automatic advance through `App.next`. No fallback
time is invented: a step without a planned time waits for NEXT. The production bar is the one place where elapsed time is
shown (F8 still holds for Training). **v4.2:** a pause by the operator (Pause, Space, ✋) stops the step clock AND the
session timer — elapsed and remaining freeze, the step keeps its remaining planned time; paused time is summed in the run
(`production_paused_sec`) and left out of the production time. Pauses made by the session itself (last step held for
Finish, saving) never stop the timer.

**v4.5 — F13 revised: continuous timing.** The production session timer counts on the wall clock from Start (a resumed unit: its
earlier sessions + this one) — a pause no longer freezes it; paused time is still summed (`pause_events`, `production_paused_sec`)
and shown apart. The planned-time playback counts the step's time minus its pauses (`ProductionSession.stepClock`, from
timestamps), so a paused step never advances.

**Rule F22 — Continuous step timer and its colour (v4.5).** In Production the *Step time* box starts when a step is entered and
counts on the wall clock — through a pause, a hidden tab, a re-render, a reload — and restarts only when another step begins or a
new session starts. It is the recorder's open visit (`RunRecorder` `continuous`, `ProductionSession.stepElapsed`): ONE timer, and
its value is the step's recorded actual time. Colour from `stepTimerState(actual, planned, warnShare)`: GREEN below `warnShare`
(0.8, `step_warning_share` in step-targets.json — the only place), ORANGE up to the planned time, RED beyond it, NEUTRAL without a
planned time; a pause never changes it by itself. (These three colours are an engineering request for this one box; F2 still
holds everywhere else.)

**Rule F23 — Pause reason on every resume (v4.5).** An operator pause (Pause, Space, ✋, AR Pause) opens a pause event in the run
(`production_pause_open`). Whatever ends it — Resume from any source, NEXT / PREVIOUS / step list / Replay / Restart (App
`#pauseGate`), Finish — first opens *Why was the assembly process paused?* with exactly the three `PAUSE_REASONS`; nothing resumes
until one is confirmed (the latest requested action then runs once); *Stay paused* / Escape keeps the pause. The closed event keeps
unit, session, step, paused / resumed timestamps, reason, duration and what ended it (`pause_events`). In WebXR the dialog lives in
the AR overlay (non-modal) and moves back when AR ends (`relocateReason`). Pauses made for the operator (AR hidden, WORK AREA:
`AUTO_SOURCES`) and by the session (last step held, saving) are not operator pauses.

**Rule F24 — Unit record history: RESUME UNIT and external completion (v4.5).** Pure functions in `runs/unitRecord.js`; every change
returns a new record and appends — nothing recorded is overwritten. RESUME UNIT (INCOMPLETE production units only) reopens the SAME
record in a new session at its first genuinely pending step (`resumeCheck` / `prepareResume`, `RunRecorder.resumeRecord`), with one
explicit click in Production; clear refusals otherwise. A PENDING step becomes COMPLETED – EXTERNAL only through the verification
dialog (confirmation checkbox, observations, CONFIRM EXTERNAL COMPLETION; `externalComplete`), with its own event (method *COMPLETED
OUTSIDE TRACKING APPLICATION*); tracked fields untouched, no time invented; corrections only with a reason (`correctExternal`).
Dashboard STATUS labels: COMPLETED – TRACKED (dot = F22 state), COMPLETED – EXTERNAL, PENDING.

**Rule F14 — Inspection inside the unit (v4.0).** An inspection of hidden joints (step 1 caulking) uses `Step.caulk_inspect`:
joints placed on the CAD edges from the reference photographs (tube centres in the inside corner), x-ray with the joined
parts kept solid (`camera.inspect[].keep`), one glide per inspection point, its sentence cued on arrival, the criteria
spoken while every joint is lit. Criteria only as supplied. **v4.2 — every joint ONCE:** a joint is drawn once (fx `caulk`:
the tube grows from one end to the other while its sentence is spoken) and then stays lit, steady, until the end of the
inspection — it is never lit, faded and lit again by an overview, a close-up and the criteria. Joints that one view shows
together are drawn on ONE view with no camera move between them (the four Filter Base edges from above); a close-up only
where a view from above cannot show the joints (the gauge box: from above the box for its top joints, sweeping below it for
its bottom joints); the criteria back on the overview with every joint still lit. `caulk_inspect` asserts that no joint is
drawn twice.

**Rule F16 — Step label off the work (v4.2).** Where the work enters a part from one side (step 15: the motor leads come
into the insert from above), the step label is placed on the other side of the parts (`camera.callout: "below"` — under
their projected box, leader up to them, kept inside the view), same text size, following the parts without drifting.

**Rule F17 — ✋ open palm (v4.2).** Pause / resume is the open palm shown to the camera, fingers up, with either hand (four
fingers extended, upright within 45°, palm plane within 50° of the camera axis — the plane is tested, not its side, so a
wrong left / right label never hides it; the v2.9 palm-up pose still counts). It fires after a 0.2 s hold (v4.4, was 0.4 s:
about 0.33–0.38 s in all at 30 / 15 / 8 Hz, was 0.53–0.63 s — the evidence must still rise above `fireLevel`, lead every other
gesture and neutral by `margin` in ≥ 2 frames, so a passing hand, a low-confidence palm or a thumb gesture never toggles),
toggles once per presentation and re-arms only after 0.45 s without it (a short loss of the landmarks neither fires nor re-arms). Feedback stays subtle: a "✋ PAUSED / RESUMED" toast and a small PAUSED badge over the
view while paused (every pause source).

**Rule F18 — AR placement (v4.2).** WebXR asks for `hit-test` and, optionally, `plane-detection` and `anchors`, and reports
what the session really enabled (never what was only asked for). A level surface (normal within 25° of vertical) shows a
PREVIEW — the assembly's bounding box at the current scale with its footprint — and "Place here"; a wall is refused with a
hint. Confirming sets the bounding-box bottom centre (the stage origin) on the surface at 1:1, facing the user, and creates
an anchor where offered (the model follows the anchor's corrections). Rotate (drag, ⟳ 45°), scale (pinch, 1:1 / 1:2 / 1:4),
move (two fingers), Reset (confirmed spot, 1:1, facing the user) and Reposition (anchor dropped, preview again). On iPhone /
iPad the USDZ asks ARKit for horizontal plane anchoring. Device behaviour is claimed only after a test on a real device.

**Rule F19 — Parts kit turntable and labels (v4.3).** The kit (position −1) turns about a vertical axis through the centre of
its bounding box, at constant speed (`KIT_TURN.period` 9 s per turn, eased in over 0.8 s), looping; the exploded layout is
never changed and no height changes (rotation about the vertical only). The turn waits while the user orbits the view. It
drives the `turn` group between the stage and the model root — in AR the anchored stage never moves with it. The main
components carry labels (`KIT_LABELS`): leader + label, on the outer side of the component (side changes only once it has
clearly crossed the centre), gliding to their place, never overlapping each other, inside the free part of the view. Steps
never turn. The Quick Look kit file loops the same turn with label boards readable from both sides.

**v4.4 — F19 revised: the kit's sequence and labels on top.** One looping sequence on the wall clock: the turn
(`KIT_TURN.speedDeg` 34°/s — 15 % slower than v4.3's 40°/s — with 0.8 s speed ramps, ending exactly at 360°), then FOUR
ISOMETRIC VIEWS (`KIT_TOUR`: azimuth 45 / 135 / 225 / 315°, elevation 30° — front, right, rear and left sides each seen twice;
2.0 s to the first, 1.8 s between, 3.5 s on each, 2.0 s back to the starting view), then the turn again. In the 3D view the
camera orbits the STILL kit about the kit's centre at the starting view's distance (kit centred and whole); only while the
automatic camera is on — an orbited view keeps the user's camera (the turn goes on, the tour waits for Refocus). In AR and in
the Quick Look file the viewer is not ours to move: the turntable presents the same four sides (`presentAngle`), one
direction. Labels: the leader dot on the TOP centre of the component's main body (`mainBox`: its parts' boxes grouped where
they touch, the largest group — an exploded-away part never drags the label off), computed once from the geometry in the
model frame and carried by the turn; the label straight above at a constant offset; under the bottom centre where another
labelled component stands right on top (`stackedUnder`: Stage Filter 1 under the filter stack); at the top right / left when
that place is taken; never overlapping, gliding; the same in AR (DOM overlay) and as Quick Look boards.

**Rule F21 — Summary table without a scroll box (v4.4).** The dashboard's run summary shows every step at once: no inner
scroll container (no `max-height` / `overflow-y` box — the page scrolls, never the table), compact rows (12 px text, 18 px
rows, 9.5 px phase rows and badges, 15 px checkboxes), names never cut (they wrap). Where the whole table is taller than the
window and the window is ≥ 1100 px wide, its rows flow into two side-by-side halves (CSS columns: one row per step, one
header per half, totals under the right half) — measured after each render and on resize (`fitSummary`); a narrow window
keeps one column. Rows always come from the data.

**Rule F20 — AR rotation relative to the anchor (v4.3).** Manual rotation in AR (⟳ 45°, one-finger drag) turns the placement
about the vertical through its anchor point in every position (steps and kit) — composed after the anchor's correction, so
there is no vertical displacement and no tilt; the kit's own turntable is separate from it.

**Rule F15 — Labels of travelling parts (v4.1).** When a step's parts are carried a long way (from the worktable), the step
label points at the INSTALLATION location (`camera.calloutAt`: `[t, x, y, z]` keys, model frame, eased), never at the moving
parts' bounding box; an anchored label keeps its side of the leader and changes side only near the viewport edges. It moves
from one location to the next once, after the previous part is seated (step 27).

**Rule D8 — Supplied component models (v4.1).** A component supplied as its own STEP (the female ILME connector) is converted
with the tool pipeline's reader (`build_tools.read_parts`, same tessellation) into its own GLB, split by geometry into its
moving parts (housing, lever, pins), re-framed at its mating face — never re-modelled or mirrored from another part. Its fit
against the mating part is measured at build time (step checks) and any mismatch between models from different sources is
flagged, not hidden.

**Rule D10 — The tool the step names (v4.3).** A step uses the supplied / named tool of the operation, at its size: the plate
screws of step 20 are driven with the step-18 tool (cordless drill + 1/4 in hex bit, placeholder bit), never with an
oversized socket; where the drill body cannot enter, the same bit is set back on a bit holder extension, and where there is
no straight access it goes through a COMPACT right-angle adapter of bit-holder size (`RIGHT_ANGLE`). The right-angle pose
search ranks first the samples where the adapter head, neck or drill body collide, then all colliding samples.

**Rule D11 — Extensions reach the chuck; the drill does not turn between screws (v4.4).** A socket / bit holder extension
(generic bar) runs from the socket or bit holder (47.5 mm) up INTO the chuck's nose (supplied drill: nose face at 82.5 mm,
`DRILL.chuck_nose_mm`, + the extension) — never a gap; the drill body is set back by the extension AND centred on the bar
(the supplied chuck's axis is 4 mm off the socket axis, `DRILL.chuck_axis_z_mm`), so bit, bar and chuck are in one line; the
socket set's adapter is not shown on an extension (the bar carries the drive). The collision mesh is the same. Right-angle
screws (D9) are driven in ONE track: the orientations are grouped (`_ra_plan` — per handle variant, the orientation that
serves the longest chain of screws with translation-only hops first); inside a group the tool only translates between screws
(slid out, straight hop — raised away from the work if needed — slid in), between two groups it turns ONCE, in the open,
on a checked path, never while a screw is driven; chuck and bit turn on cumulatively (never back during a hop).

**Rule D12 — Supplied tool models: coplanar surfaces (v4.4).** Where two parts of a supplied tool have faces in the same
plane with different colours (z-fighting: stripes that move with the view), the part takes the colour of the parts around
it on load (`TOOL_COLOUR_FIXES`, `toolFixes.js`) — no geometry moved or removed, no overlay, the model file unchanged; the
supplied drill's foot plate `Drill_Part_26` (the only black one of four, coplanar with the orange shell) is the first case.

**Rule D13 — A fitting screwed into a supplied component (v4.5).** Where a part is screwed into a supplied component model (the M25
cable gland body into the female ILME connector's M25 entry, step 16), it is authored at build time as keys on that component's fx
(`coupler.gland`: [t, offset along the entry axis, angle about it, ease]) — on the entry axis, straight to the thread start (eased),
then turning while it advances at the thread pitch (linear: constant turning speed), the total a whole multiple of 60° so it ends
exactly at its modelled pose; the thread length is measured on the model, the pitch is the standard thread's (`S.GLAND`); the orange
rotation arrow (tool-side convention: clockwise from the side the part comes from) shows the turning; the whole path is sampled
against the component (step check) and the component is framed so it stays visible. The runtime only interpolates the keys
(`UnitRig.keyPair`).

**Rule D9 — No straight access: right-angle attachment, never by hand (v4.2).** A fastener whose axis has an obstacle over
its head is driven with the same motorized tool fitted with a right-angle attachment (`Step.drill_right_angle`: generic
attachment — 1/4 in hex bit, gear head, neck, input shank, the supplied drill body turned across the work — labelled as
not supplied). Per fastener: slide in along the neck at the working height (or over the obstacle), lower onto the head,
drive home (chuck and bit turn, rotation arrow), lift, slide out. The pose (handle side × roll) is searched for the fewest
colliding samples of the working pose, the lift and the whole slide; the tool may touch only the fastener and the part under
its head — never the part the fastener threads into. What stays in collision is recorded (step checks) and flagged, with a
second check of the attachment without its bit where only the bit is in conflict.

**Rule D7 — Playback rate of a step (v4.0).** A step that must play faster than the standard motion timings (step 15: 2×)
sets `Step.rate`; durations stay in step time, the sequencer, Quick Look, the narration cues and production divide by the
rate. The same tool model as an earlier, correct operation is reused rather than a variant (v4.3: step 20 = step 18's drill
and 1/4 in hex bit — D10; no separately turning sub-parts with an extension bar).

**Rule F8 — Planned time, not elapsed time (v2.9).** The operator view (step card, AR panel) shows the step's planned
time and its window in the 45:00 cycle plan (`assets/unit/step-targets.json`, `planWindows()` in `analytics.js`), never
an elapsed time. Actual times are compared in the dashboard only.

---

## 8. Validation workflow (mandatory)

Run this for **every** change that touches steps, animation, tools, camera or the interface. Do not report a
change as done until it passes.

1. **Rebuild the step data:**
   ```bash
   npm run unit:build          # python3 pipeline/unit/build_unit.py — ≈ 25 s, needs only the repository
   ```
   - It prints `N steps, M checks (K not clear)`. K must not grow unless the new item is a flagged CAD issue.
   - Read the per-step table in `docs/unit-engineering-report.md` (checks and camera).
   - Inputs are all tracked in git:
     - `pipeline/unit/unit-analysis.json` (CAD facts);
     - `pipeline/unit/cache/*.npz` (collision meshes of the parts and tools);
     - `public/assets/unit/tools/tools.json`, `decals/decals.json`;
     - the published `public/assets/unit/assembly.json`, whose nodes and BOM are reused and whose steps are
       rebuilt (byte-identical when nothing changed).
   - The STEP files are needed only for a new CAD revision or new tools: `docs/unit-tutorial.md` § 2 lists the
     regeneration chain (convert, analyse, build tools, rectify decals, build).
2. **Run the automated tests:** `npm test` runs 187 checks (v2.6): sections [1]–[13] on the parts tutorial and [14] on
   the unit tutorial, including every v2.1 rule. `ONLY=unit npm test` runs section [14] alone. Add checks for
   new rules.
3. **Do the visual review:**
   ```bash
   npm run unit:review                              # all steps, 4 frames each → index.html contact sheet
   npm run unit:review -- --steps 5-11 --frames 6  # the steps you changed
   ```
   Look at every frame of every changed step. Answer each question:
   - Is the installation location visible?
   - Is the tool visible at its working point?
   - Is the movement understandable?
   - Is anything important hidden?
   - Is the camera not too close or too far, and never inside the unit?
   - Does nothing pass through anything?
4. **Prove a refactor changed nothing.** If a change is meant to leave the result as it was, capture a baseline
   **before** changing anything:
   ```bash
   npm run unit:review -- --out /tmp/base
   # … make the change …
   npm run unit:review -- --out /tmp/after --compare /tmp/base   # "scene state identical"
   ```
   The fingerprint covers every part, tool, effect and camera transform per frame. Pixels differ slightly between
   identical runs in software WebGL; fingerprints do not. Also compare the build output:
   `sha1sum public/assets/unit/assembly.json` before and after.
5. **Parts tutorial.** If the explode scale, model or camera settings change, run `npm run camera:plans`.
6. **Check the live site.** After deployment, compare live file hashes with the merged files and load the live
   app headless with no page errors (§ 11).

---

## 9. Recipes

**Add or change an installation step** (`pipeline/unit/steps_unit.py`):

```python
s = U.step(phase=3, phaseTitle=P3, title="Fasten the motor mounting bracket",
           text="Insert the four hex flange bolts … and tighten them with the drill and a 3/8 in socket.",
           speech="Insert the four hex flange bolts …, and tighten them with the drill.",
           camera=dict(dir=[0.8, 1.0, 0.55], xray=True))          # preferred view + hints (§ 3, B6)
for n in brk_bolts: s.fastener(n, "bolt", dur=0.9)                # along their axes, hand-started
s.drill(brk_bolts)                                                # roll, approach, engage, arrow, hop, retract
s.hw(brk_bolts, "bracket ends, into the clip nuts")               # hardware lines with measured sizes
```

Step API (`build_unit.py`, class `Step`):

| Category | Methods |
|---|---|
| Parts | `place`, `fastener` (`bolt` / `screw` / `nut` / `washer` / `rivet` / `clip`), `drive_with_hand`, `show`, `spin`; *v2.2:* `stage`, `kit`, `Unit.bench_begin` / `bench_end`; *v2.3:* `bench_begin(names, offset, rot, pivot)` (rotated bench work, e.g. a plate turned over) |
| Tools | `drill`, `rivet`, `wrench`, `bead`, `mark`; *v2.2:* `bead_path`, `ratchet`, `crimp`, `tap`, `release_wrench`; *v2.3:* `ratchet(..., tool="torquewrench", depth=)`, `bead_helix` (sealant wound on a thread) |
| Effects | `decal`; *v2.2:* `sticker`, `gasket`, `dims`, motor leads (`leads_begin`, `lead_keys`, `crimp`, `leads_fx`, `check_leads`); *v2.3:* `prop` (worktable, shown only while used), `ziptie` (wrap → tight → tail cut, attached), `cable` (jacket with `rigid` / `base` / `morph` / `trim` / `growFrom`; leads with `core` slug and `twist`), `gasket(width=, thickness=, closed=False)` tape strips |
| Step meta *(v2.3)* | `camera.highlight = "soft"` (labels on the active part stay readable), `camera.callout = "outside"` (step label beside the model), `meta["check"] = dict(icon="listen", text=…)` (operator check line with an icon in the step card); *v2.6:* `camera.callout = "fixed"`, `cue(prefix, t)`, `inspect(start, faces, end)` |
| Pacing and focus | `wait`, and the `focus` attribute (parts the step's camera frames when it has no motion of its own) |
| Records | `hw`, `flag` |

Use `clip_dir()` and `choose_place()` for direction choices. Rebuild and validate (§ 8).

**Add a tool:**
1. Convert its STEP with `build_tools.py`: working frame with origin at the working point and +Y into the tool;
   moving parts listed in `tools.json`.
2. Write a Step method that follows the § 5 D1 life cycle with `_tool_pose_free` / `_clear_height` / `_hop`
   / `_check_tool_path`, and adds a `tool` shot.
3. Add its parameters as a namespace in `pipeline/unit/standards.py`.

**Add an indicator** (like `spinArrow`):
1. Emit an fx with its timing at build time, converted to metres in `Step.to_json`.
2. Build and animate it in `UnitRig.#buildFx` / `#applyFx`.
3. Style it from `public/js/unit/standards.js`.
4. Make it visible only during the operation.

**Adjust a step's camera.** Prefer changing the authoring hints (`camera.dir`, `xray`, `underside`) or the shot
radii in `standards.py`. Do not hand-place camera positions. Review the frames (§ 8).

---

## 10. Shared parameters

Shared values live in two modules. Each holds exactly the v2.1 reference values; moving them there changed
nothing (byte-identical build output, identical scene fingerprints).

**`pipeline/unit/standards.py` (build time; mm, s):**

| Namespace | Contents |
|---|---|
| `STEP` | Opening hold 1.5 s, end hold 0.9 s. |
| `PLACE` | Duration law (0.9 + L/260, 1.2–3.2 s), key spacing 40 mm, tilt removal, samples, close-up timing and radius. |
| `FASTENER` | Gap 18 mm, engagement (≤ 6 mm or 45 % of length), insert / hand-turn shares, hand turns 1.5, samples, mate margin, close-up radius. |
| `CLIP` | Travel 30 mm, ride offsets, 41 slide + 6 snap samples, snap timing. |
| `COLLISION` | Tolerances: parts 0.6, tools 1.5, caulking 1.2 mm; tool-path samples. |
| `TOOL` | Roll steps, retract sweep, clearance-height steps, hop raises, route margins and slowdown. |
| `DRILL` | Clear heights, engage / spin timings, 0.3 s per turn, socket depth, socket radius. |
| `SPIN_ARROW` | Margin 7 mm, axial offset 14 mm, sense −1 (clockwise from the tool side). |
| `RIVET` | Pace, clear heights, nose / pull / release timings, shot radii. |
| `WRENCH` | Thickness, jaw play, 60° swing with fallbacks 45/30/25°, roll steps, stroke timings. |
| `CAULKING` | Segments, approach, nozzle tilt, knob / plunger. |
| `MARK` | Approach, segment timing, line width and colour. |
| `CAMERA` | Minimum radii per shot kind, candidate grid, scoring weights, line-of-sight and inside tests, merge window, overview / result framing. |
| *v2.6* `INSPECT`, `LABEL.read_hold`, `STEP.speech_tail`, `PINS.rise_ref` | Inspection orbit: face framing radius 400 mm, glide 1.6 s, minimum dwell 2.4 s, cue / highlight timing, bend tube r 4 mm, rivet ring r 6.6 mm, colour; label read hold 3.8 s; 0.2 s after a cued sentence; terminal numbers 15 mm above the wire face in the step-16 reference view. Runtime: `INSPECT` (opacity, ring tube, pulse). |
| *v2.5* `FERRULE.collar_share / collar_colour`, `PINS.lead / hold / gap` | Insulated ferrules (blue collar, half the length); terminal numbers one at a time. Runtime (`standards.js`): `CABLE.collar`, `MARKER_STYLE`, `NEEDLE`, `STORAGE` (rack colours, copies and part-size threshold per profile). |
| *v2.4* `STRIP.conductor_len / cut_len`, `STRIPPER`, `DRIVER`, `SQUICH`, `PINS`, `CAMERA.min_radius.macro`, `CAULKING.lean_away` | Jacket cutback 38.1 mm (1.5 in), factory end 5 mm (flagged); stripper jaw opening and timings; screwdriver approach, turns, s/turn and shot radius; button lift 2.5 mm (flagged) and press time; terminal-number text height and offsets; 34 mm macro shots (insert wiring); nozzle lean away from a neighbour. Faster `CRIMP` timings. |
| *v2.3* `ZIPTIE`, `STRIP`, `SPLICE`, `GASKET.tape_w / tape_t`, `SEALANT.gasket_d / joint_d` | Cable tie band / head / tail; outer jacket Ø and colour, conductor and strip lengths (0.50 in), core Ø and colour, slug slide, twist turns; splice sleeve; door gasket tape section (1 in × .187 in); silicone bead sizes. |
| *v2.2* `BENCH`, `CABLE`, `FERRULE`, `SPLICE`, `CRIMP`, `TAP`, `RATCHET`, `GASKET`, `SEALANT`, `DIMS`, `AIRFLOW` | Bench offset and kit position; 22 AWG lead size, bundle pitch, feed rate, follow length; ferrule; splice sleeve; crimper opening and timing; tapping feed; ratchet stroke; gasket section (CAD door gap); sealant colours (incl. the black silicone door gasket); dimension call-out style; airflow arrows, path profile and stream angles. Also `DRILL.extension_mm`, `DRILL.ext_r`, `WRENCH.approach_side`. |

**`public/js/unit/standards.js` (run time; m, s, rad):**

| Constant | Contents |
|---|---|
| `CAMERA_FOLLOW` | Smoothing 3.2 /s, lead 0.9 s / 70 %, padding 1.12, frame-time cap. |
| `SPIN_ARROW` | Colour, arc, tube and head proportions, fade, opacity, turn rate, render order. |
| `KIT_VIEW` | ×2, cap 0.75 m. |
| `XRAY` | Decal alpha 0.18. |
| `RIVET_GUN_STYLE` | Palette, roughness and metalness per solid, grip split. |
| `LOOP` | Hold 1.6 s. |
| *v2.2* `DIMS`, `AIRFLOW`, `CABLE`, `GASKET` | Call-out colours / font, airflow arrow style, lead tube and ferrule materials, gasket material. |

Operation-specific geometry stays in its operation: marker line shape, decal press keys, socket length of the
drill collision mesh. **Do not force unrelated operations into one generic motion.** Shared values are for things
that must be consistent across operations: timing feel, clearances, tolerances, camera rules and indicator style.

---

## 11. Publishing workflow

The workflow used for v2.0 and v2.1:

1. **Branch.** Inspect `git status` and `git log` first. Create a feature branch from up-to-date `main`. Never
   overwrite or discard existing user changes.
2. **Implement** following this standard. Validate (§ 8). Commit with a descriptive message ending with the
   attribution lines required by the session.
3. **Push.** Where the session cannot push (cloud sessions without repository credentials):
   1. Create the branch on GitHub (Branches → New branch).
   2. Hand the user a zip of the changed files to drag onto the branch's upload page.
   3. Commit there.
   4. Verify the uploaded tree hash equals the local commit's tree (`git rev-parse <commit>^{tree}`).
4. **Merge.** Open a PR with summary, tests and known limitations. Squash-merge only after validation. Keep the
   commit trailers. Never force-push.
5. **Verify the deployment.** GitHub Pages deploys `main` (`pages-build-deployment`). Compare live file hashes with
   the merged files. Load https://opinofaeroex.github.io/mf550-assembly/public/ headless: check the version,
   step count and data, and that there are no page errors.

Never claim a test or a deployment that was not actually run and verified.

---

## 12. Maintaining this standard

When a new technique proves itself, update this document in the same branch:
1. Name the rule.
2. Say what it does and which function implements it.
3. Add its parameters to `standards.py` / `standards.js`.
4. Add a test that enforces it.

Examples of proven techniques: a new tool life-cycle variant, a new indicator, a better camera scoring term.

When a rule has to be broken (a real mechanical exception), keep the rule. Document the exception in the step
(`flag`) and in the PR.

| Version | Change |
|---|---|
| 4.0 | Unit Installation Training / Production (F13: planned-time playback, automatic advance, Finish completed / incomplete, resume, dashboard mode); step 1 caulking inspection (F14, `caulk_inspect`, `inspect.keep`); step 15 insert + lock per terminal at 2× (D7, `Step.rate`); female ILME connector as a representative fx `coupler` attached to the hood; step 19 plate from the worktable in view (`place(shots=False)`, `place_times`); step 20 with the step-13 drill; AEROEX in-house supplier and items provided with another (`build_hardware.py`); clip nuts one item; tapping step removed (37 steps, plan 43:45). Tests: section [20] (`ONLY=v40`). |
| 4.5 | Production: continuous step timer with GREEN / ORANGE / RED (F22, `step_warning_share`), continuous session timer (F13 revised), pause reason on every resume and pause history (F23); RESUME UNIT and external completion with their history (F24, `runs/unitRecord.js`); step 16 M25 cable gland body screwed into the female connector (D13, `S.GLAND`, path check). Tests: section [25] (`ONLY=v45`) + calculation checks 18–22. |
| 4.4 | Parts kit: labels on top of their components (main body, stacked modules under), the turn 15 % slower, then four isometric views (camera orbit in 3D, turntable presentation in AR / Quick Look) — F19 revised; step 20: the bit holder extension runs into the chuck, coaxial (D11), the right-angle screws in one track with translation-only moves and one 30° turn between the two sides of access (D11); the drill's foot plate colour fix (D12); ✋ hold 0.4 → 0.2 s (F17); the summary table without a scroll box, compact, two halves on a short window (F21). Tests: section [24] (`ONLY=v44`). |
| 4.3 | Parts kit turntable and labels, in 3D, WebXR AR and Quick Look (F19); AR rotation about the anchor in every position (F20); step 1 — 11 filter-section caulked joints (F14); step 16 M25 cable gland (corrected names `CAD_RENAME`, the supplied gland scaled 25/20 once by `scale_gland.py`); step 20 with the step-18 tool and a compact right-angle adapter (D10); Production START mandatory and post-assembly verification on the dashboard. Tests: section [23] (`ONLY=v43`). |
| 4.2 | Step 1: every caulked joint drawn once (F14, fx `caulk`), the gauge box loop of six joints, 2× playback with the voice in sync (D7); step 15 label under the insert (F16, `callout: "below"`); step 16 M25 cable gland (supplied M20 gland × 1.25, D8); step 20 every plate screw driven by the drill — right-angle attachment where there is no straight access (D9); ✋ open palm shown to the camera (F17) and the production timer stopped by a pause (F13); AR surface detection, preview, confirm, anchors, rotate / reset, Quick Look plane anchoring (F18). Tests: section [22] (`ONLY=v42`). |
| 4.1 | Step 1 caulking on the Filter Base top edges and the gauge box joints (CaulkingTopEdges, fitted to the CAD; F14); step 19 plate start fixed (C5: CAD-frame key after `stageUntil`); step 16 female connector = the supplied `mhv_06_lg25.stp` (D8, `build_connector.py`, lever about its pivot pins); step 27 label anchored at the installation location (F15, `camera.calloutAt`); one in-house convention (supplier "AEROEX Manufacturing", In-house part) for 12 items; header without component data. Tests: section [21] (`ONLY=v41`). |
| 3.2 | WORK AREA measured on the six bench photographs (F12): rack, boards and paintwork, the bin wall bin by bin, 13 drills, the tools of the board, documents, right end, storage; `Shapes.js` (prisms, lathes, coils, tubes, louvered bins, printed artwork, procedural surfaces), light tool models (`npm run workarea:models`), merged meshes, profile-dependent shadows and textures. Tests: section [19] (`ONLY=v32`). |
| 3.1 | Clip nuts of steps 2, 11, 24 installed together in step 2 (39 steps; plan, hardware, narration and the work-area tray follow); hardware panel on the left below the step card (F9b); WORK AREA reference camera, glide entry and per-section narration with voice controls (F11); step 16 second phase in the *Connector_cameraPerspective* view (`fixed_shot`, `shotMax`, glide — D3c) and push arrows on the actuator buttons (seated pose = CAD, verified on the geometry); steps 19–20 solid worktable and supports sized from the measured plate underside; step 21 drill with turning chuck and bit on the shortest collision-free extension. Tests: section [18] (`ONLY=v31`). |
| 3.0 | Hardware and purchasing data (F9: one record per item, `hardware.json`, "Not provided", hardware panel + step card + BOM + work area); preparation outside the numbered steps (F10: clip-nut preparation, WORK AREA); whole unit turned over with a rigid carrier, stage-frame keys, static props and stage shots (steps 20–21); pre-applied gasket tape (step 25); timed x-ray start; step 15 bare conductors (1/4 in, no crimping) inserted in step 15, locked in step 16. Tests: section [17] (`ONLY=v30`). |
| 2.9 | Exact pause / resume (`App.togglePlayback`, `Sequencer.pause`, camera `dt = 0`) for button, Space, ✋ palm-up gesture (3D palm normal + tracker hand label, 0.6 s hold) and AR; collapsible step card (voice controls stay); terminology / thread rules F7 (`Step.tap(thread=)`); planned time in the operator view (F8); unit AR: WebXR panel with instruction, specs, planned time, Replay, Pause; AR Quick Look per position baked from the UnitRig tracks (`js/ar/UnitQuickLook.js`: every moving object sampled at 10 Hz, visibility as scale, parts end at the CAD pose — checked). |
| 2.1 (`cc98332`) | Reference implementation: per-operation camera shots, collision-free clips and tool paths, vertical-first motions, Phase 3 dependency order, pre-installed rivets, drill rotation arrow, rivet-gun materials, exploded views ×2, no yellow warnings. |
| Standards (after 2.1, app version unchanged) | This document; shared parameters moved to `standards.py` / `standards.js` (no visible change, verified); `tools/unit-review.cjs` (contact sheet + scene fingerprints); `CLAUDE.md`. |
| 2.3 | Main-unit refinement: rotated bench sub-assemblies on a worktable (`prop`), torque wrench (`build_torque_wrench.py`, CC-BY model + supplied socket), rotation-arrow sticker and back-panel labels (`extract_labels.py`), cable ties (`ziptie`), jacketed motor cable with hood, jacket / insulation stripping, twisted pairs and the 0.50 in minimum dimension, connector hood (approximate) and data tag in the CAD (`cad_extras.py`), door gasket tape + silicone, soft highlight (`Appearance.STATE.SOFT`), outside step label (`Callout`), operator check line with icon; tool visibility resolved active-track-last at run time. Unaffected steps keep identical part and tool tracks (compared against v2.2). |
| 2.2 | Main-unit process update: `_03` CAD (L-connector) + connector insert (`merge_cad.py`, `analyse_unit.py --keep`); bench sub-assembly, staging + holds, kit positions; effects attached to parts; motor leads (`cable` fx, group supersede, end follow), crimper, ratchet, tap drill, drill extension, wrench hold / sideways / exact turn; gasket, sealant colours, stickers, dimension call-outs, airflow indicator; removed operations shown with the main body. Engineering review: 230/3/60 wiring with spliced pairs, black silicone door gasket by caulking gun, filter labels extracted from the photograph (`extract_stickers.py`), airflow along the real air path. |
