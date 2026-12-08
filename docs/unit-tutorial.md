# Unit installation tutorial — technical implementation report (v2.0, refined in v2.1, v2.2, v2.3, v2.4, v2.5 and v2.6)

The v2.0 tutorial shows how the **complete Mist-Fit 550 unit** is installed, starting from the assembled and
painted main body. Since v2.5 it covers 40 steps in 9 phases (ending with the unit in workshop storage) — 39 since v3.1, when the clip nuts of steps 2, 11 and 24 were combined in step 2, with tool operations, sealants, gaskets, wiring,
cable preparation, tightening marks, labels and decals.
It is an extension of the existing application. The original 69-step parts tutorial is unchanged; the header
switch (*Unit installation · Parts assembly*) or `?tutorial=parts` opens it.

Engineering data, open items and validation results: **[unit-engineering-report.md](unit-engineering-report.md)**.
Rules every future change must follow: **[ANIMATION_AND_INTERACTION_STANDARDS.md](ANIMATION_AND_INTERACTION_STANDARDS.md)**.

## v2.6 — targeted inspection and assembly improvements

Same pipeline and data format; new optional fields (`step.action`, `step.speechCues`, `camera.inspect`, `camera.callout =
"fixed"`, a 9th shot element *glide*), one new fx type (`inspect`), all backwards compatible. Compared step by step with
`main`: only steps 1, 16, 17, 18 and 37 change (39 and 40 only list the four new screws in their focus); every step gains
its call to action.

**CAD (`merge_cad.py`, `cad_extras.py`).** Four copies of the same machine screw prototype (*Self-Tapping Pan Head Screw
(10)*, the bellmouth screws' model) are added as *Impeller Guard Machine Screw* … (3), turned head up, head bearing face
on the guard's top face (y 118.25) at its four corner holes (Ø4.76 mm, circle fit on the CAD mesh, `GUARD_HOLES`). The
Filter Base has a corner tab under each of them with a coaxial Ø3.45 mm pilot hole: the screws thread into the tabs.
231 parts (228 fitted, 3 packed separately).

| Step | Operation | What changed |
|---|---|---|
| 1 | Inspect the main body | Inspection orbit (`Step.inspect`): opening three-quarter view, then the camera glides (`glide` shots, the move spans the whole interval) to the +z side, the back, the −z side and the front, 90° each, and closes on the opening view. At each face its **bends** (bend lines of the Unit Body / Back Panel found in the CAD meshes, `unitlib.bend_lines`: the long non-planar strips, inner and outer surface merged) are drawn as orange tubes and its **rivets** get an orange ring and the part highlight (`camera.inspect` windows); the body itself is no longer tinted. The face's sentence starts as the camera arrives and the camera stays until it has been spoken. 28.6 s. |
| 16 | Wire the insert | Terminals 4, 5 and 6 in one steady view after the *perspectiveElectricalConnector* reference (`STEP16_REF_VIEW` (0.75, 0.5, 0.433): front row towards the camera, PE end on the left, terminal 6 on the right; found by rendering candidate views against the image); their numbers stand upright facing that view (`PINS.rise_ref`). Terminals 1–3 keep the top view; wiring and positions unchanged. |
| 17 | Hood over the insert | Each label stays in view until its sentence has been spoken (`LABEL.read_hold`, or longer for the measured sentence); the voice now says what each label says (WARNING: high voltage, do not disconnect the plug while the machine is on; voltage label: prewired for 230 V, three phase, 60 Hz). 30.8 s. |
| 18 | Impeller guard | Guard lowered onto the corner tabs and aligned, the four screws started by hand in one view of the whole guard (`fastener(shot=False)`), then the drill (placeholder hex bit, as in step 19) approaches, engages and tightens each one with the rotation arrow, hopping from corner to corner. 4 insertion + 4 drill + 1 drill-path checks, all clear. |
| 37 | Electrical verification | The step label is anchored on screen (`camera.callout = "fixed"`, `Callout.js`): no leader to the spinning impeller; the motor animation is unchanged. |
| all | Step list | `STEP_ACTIONS`: one imperative line per step under its title in the right-hand list, then the hardware and tools as before. |

**Narration sync (`Step.cue`, `tools/narration`).** `s.cue(prefix, t)` records that the sentence starting with `prefix`
must begin at step time `t`; `export-script.mjs` passes the cues and the app's start delay (0.15 s); `generate.py`
lengthens the pause before that sentence so the recording reaches it then (a warning if the voice is already late) and
stores `cueStarts` = [prefix, start, end] in the manifest. Steps 1 and 17 use cues; 3 recordings re-recorded; the 4
recordings of the v2.4 step names that v2.5 left in the repository are removed.

**Runtime.** `UnitCamera`: glide shots. `UnitRig`: fx `inspect` (merged tubes + rings per face, fade and a gentle
pulse, `INSPECT` in `standards.js`). `main.js`: `#inspectPhase()` re-applies the highlight when the face changes.
`Callout.js`: `place = 'fixed'`. `BomPanel.js`: `.sa` call-to-action line.

**Regeneration (v2.6).** As v2.5, with `/tmp/cad6` and `/tmp/unit6`:

```bash
python3 pipeline/unit/merge_cad.py MF-550-210-B_GROUPED_ASSEMBLY_03.step MF-550-210-B_GROUPED_ASSEMBLY.step \
        Electrical_Connector_cshm_06.step /tmp/cad6/MF-550-210-B_GROUPED_ASSEMBLY.step TMAV-06-L25_M20-Gland_Assembly.stp
python3 pipeline/convert_step.py /tmp/cad6/MF-550-210-B_GROUPED_ASSEMBLY.step --out /tmp/unit6
cp /tmp/unit6/MF-550-210-B_GROUPED_ASSEMBLY.glb public/assets/unit/
python3 pipeline/unit/analyse_unit.py /tmp/cad6/MF-550-210-B_GROUPED_ASSEMBLY.step --keep
python3 pipeline/unit/build_unit.py /tmp/unit6/assembly.json      # then npm run unit:build
npm run narration
```

**Validation.** `npm run unit:build`: 40 steps, 189 checks, 187 clear (the 2 flagged CAD items unchanged since v2.2);
deterministic. `npm test`: see the PR. Review frames of every changed step inspected.

## v2.5 — targeted assembly improvements

Same pipeline and data format; new optional fields, fx types and node fields, all backwards compatible. Steps the brief
did not touch keep their v2.4 tracks (compared step by step with `main`; the only differences there are the stickers of
steps 9, 22 and 23, which now appear just before they are applied instead of waiting at their start position).

**CAD (`merge_cad.py`, `cad_extras.py`).** The six bellmouth *Hex Flange Bolt*s are removed (`EXCLUDED`) and six copies
of the step-21 machine screw prototype (*Self-Tapping Pan Head Screw (10)*) are placed as *Bellmouth Machine Screw* … (5),
head bearing face on the removed bolt's flange bearing face (`BM_BOLT_BEARINGS`, measured on the v2.4 CAD); the emptied
group *Hardware_BellmouthMountingPlate* is removed. Still 227 parts.

**Sequence (40 steps).**

| Step | Operation | What changed |
|---|---|---|
| 8 (and every marker use) | Marker | Orange of the other tools (`MARKER_STYLE`, vertex colours on the original geometry), dark tip. |
| 14–15 | Cable end | The GND lead keeps its insulation until the cutter / stripper strips it (`strip` op, no end cut). All six crimp terminals are insulated ferrules: blue collar on the wire-entry half, metal sleeve (only the sleeve is crimped) — engineering example photograph. |
| 16 | Wire the insert | Terminal numbers one at a time (`PINS.lead/hold/gap`): number → conductor(s) in → that terminal's button pressed (lock) → next; 4 (unused) closed empty; PE with the screwdriver. |
| 17 | Hood over the insert | Screwdriver shot from the CameraViewStep17 reference (`STEP17_VIEW`, from below the insert); then one view per label face (the +x face is 160 mm from the back panel: close, oblique). |
| 19 | Bellmouth on its plate | Six *Bellmouth Machine Screw*s, drill with the placeholder bit. |
| 28 | Data tag | Rivet gun rolled 90° to the right (`rivet(hints=((0, 0, -1),))`: grip to the operator's right). |
| 32 | Coil | Coil re-laid after the ZipTieLocation photograph (`_COIL`, `_J`): entry down the left of the coil, each turn back over the top into the junction, exit down to the connector riding over the two passes below the junction; tie 1 round the three passes at the junction, tie 2 round both turns (`bundle()`); build checks *no pass through another* and *closes round N passes*. Cable length unchanged (1209 mm coiled vs 1219 mm hanging). |
| 34–35 | Gauge | Pointer fx (`needle`, group `gauge-needle`) from step 34; step 35 applies the level sticker (`extract_labels.py --gauge`: band measured on the photograph, re-drawn at 20 px/mm). |
| 36 | Install the Fibre Bed Filter | Moved before the electrical test. |
| 37 | Electrical verification | Impeller animation unchanged; then the motor keeps running (`spin(run_on=…)`, whole extra turns), the x-ray view ends (`camera.xrayUntil`) and the pointer rises into the green band and fluctuates (`gauge_reading()`). |
| 38 | Remove the Fibre Bed Filter | New (`Step.remove()`): lifted straight up, carried to the worktable and set down (collision-checked); node field `removed`. The filter clamp and knobs are never fitted (`Unit.loose`, node fields `loose`, `kit`): components view only. |
| 39 | Final assembly overview | Text: the Fibre Bed Filter, clamp and knobs stay off the unit for storage. |
| 40 | Move the unit to workshop storage | New (`Step.storage()`, fx `storage`): pallet rack after the StorageMistFit photograph, five stored copies of the finished unit, the unit carried onto the free slot (runtime carrier offset), `camera.noShadow`, `camera.result = False`. |

**Runtime.** `UnitRig.js`: `styleMarker()`; two-part ferrules; decals hidden before their first key; `needle` fx;
`storage` fx under a static stage root, the whole unit moved by a carrier offset (`#setCarrier`, reset on every
position change); stored copies built once from the completed unit — interior parts and small fasteners left out,
merged per material, one `InstancedMesh` per material (high: 5 copies ≈ 0.73 M triangles; balanced: 3; low: 2,
`STORAGE.perProfile`); `#applyKit` places loose parts. `main.js`: loose / removed parts hidden (overview = the stored
unit), `camera.xrayUntil`, `camera.noShadow`. `AssemblyModel.partsInstalledBefore()` leaves removed parts out.

**Regeneration (v2.5).**

```bash
python3 pipeline/unit/merge_cad.py MF-550-210-B_GROUPED_ASSEMBLY_03.step MF-550-210-B_GROUPED_ASSEMBLY.step \
        Electrical_Connector_cshm_06.step /tmp/cad5/MF-550-210-B_GROUPED_ASSEMBLY.step TMAV-06-L25_M20-Gland_Assembly.stp
python3 pipeline/convert_step.py /tmp/cad5/MF-550-210-B_GROUPED_ASSEMBLY.step --out /tmp/unit5
cp /tmp/unit5/MF-550-210-B_GROUPED_ASSEMBLY.glb public/assets/unit/
python3 pipeline/unit/analyse_unit.py /tmp/cad5/MF-550-210-B_GROUPED_ASSEMBLY.step --keep
python3 pipeline/unit/extract_labels.py --gauge public/assets/unit/decals          # level sticker of the gauge
python3 pipeline/unit/build_unit.py /tmp/unit5/assembly.json      # first build after a CAD change; then npm run unit:build
npm run narration
```

**Validation.** `npm run unit:build`: 40 steps, 180 checks, 178 clear (the 2 flagged CAD items unchanged since v2.2);
deterministic. `npm test`: see the PR. Review frames of every new or changed step inspected.

## v2.4 — complete assembly workflow improvements

Same pipeline and data format; new optional fields and fx, all backwards compatible. Steps the brief did not touch
keep their v2.3 tracks (compared step by step with `main`; the only differences there are the connector parts that
hang on the cable until it is coiled, the longer cable feed of step 12 — the cable hangs lower so the insert can be
wired from above — and the final overview framing). Open engineering items: [engineering report](unit-engineering-report.md).

**CAD (`merge_cad.py`, `cad_extras.py`).** 227 parts.

* **Connector hood** — `TMAV-06-L25_M20-Gland_Assembly.stp` (ILME TMAV 06 L25 + M20 gland body + gland nut, three
  parts) replaces the v2.3 approximate hood. `hood_matrix()` maps the hood frame (cable axis z, gland up) to the
  model frame, long side along the back panel.
* **Connector insert** — `Electrical_Connector_cshm_06.step`: insert body + six separate *Actuator Button 1–6*
  (SQUICH push buttons, orange). `insert_matrix()` = hood ∘ (11.2, 194.32, 12.9) mm. Terminal positions (insert
  frame, from the drawing photographs): 1-2-3 at y 23.93 (x 64.0 / 57.3 / 50.6), 4-5-6 at y 33.43, PE screw at the
  +x end.
* **Data tag rivets** — two copies of the CAD's closed-end rivet (22) at the tag holes.
* **Removed (CAD discrepancies, flagged)** — the six *Hex Flange Nut*s under the bellmouth plate and *Pan Head
  Machine Screw (10)/(11)* under the data tag (`EXCLUDED`; components and their prototypes removed).

**Sequence (39 steps).**

| Step | Operation | What changed |
|---|---|---|
| 1 | Inspect the main body | Gauge-box rivets now pre-installed with the body (the v2.3 step *Rivet the gauge box enclosure* is removed; geometry kept). |
| 3 | Seal and fit the L-connector | Lateral camera (`camera.dir` from the side, bead shot axis +x) — the sealing on the thread is visible. |
| 8 | Mark the motor mounting bolts | Every mark runs **radially outward** from the bolt pattern (`mark(dir_hint=…)`). |
| 14 | Fit the connector hood and cut back the outer jacket | TMAV hood + gland slid on; jacket cut back **1.5 in** (38.1 mm) with an orange dimension. |
| 15 | Prepare and crimp the motor leads | Generic cutter / stripper (`stripper` tool, not supplied): factory end cut off (not GND), **1/2 in** stripped (`cutstrip`), slug pulled; pairs twisted; ferrules / splices crimped (moved here from v2.3 step 16). |
| 16 | Wire the impeller connector insert | Top view; terminal numbers **1–6 + PE** as orange labels attached to the insert at the drawing positions; buttons supplied lifted (2.5 mm, flagged), each pressed down after its conductor (button 4 closed empty); GND clamped under the PE screw with the supplied **screwdriver** (`spinArrow`). |
| 17 | Fit the connector hood over the insert | Hood slid down and seated (relative collision check hood ↔ insert); the four insert screws tightened with the screwdriver from below; WARNING and 230/3/60 labels (`StickerPlug1/2`) on the hood's broad faces. |
| 19 | Assemble the inlet bellmouth on its mounting plate | Six **machine screws** (no nuts), drill on each screw axis + orange arrow. |
| 20 | Install the bellmouth plate assembly | Plate lifted **straight up** 230 mm off the worktable before it is turned over (`place(..., tilt_from=…)`). |
| 22–23 | Stage filters | Label dimensions stay until the filter is fully in. |
| 25 | Door gasket tape and silicone | Bead path outside the Door Frame outline (radius + 0.15 mm, corners rounded 2 mm); nozzle leans away (`bead_path(away=…, rel=…)`, relative check against the frame: clear). |
| 28 | Rivet the data tag and apply the back-panel labels | Two rivets with the rivet gun; labels re-extracted from `NewStickers1.jpg` (`extract_labels.py --v24`). |
| 32 | Coil the motor cable | Hood, gland, insert and buttons follow the cable end with the same eased motion as the jacket (dense keys) — no stretch. |
| 35 | Check the pressure gauge | New: tight, dial upright and readable, needle at zero with the unit off (`look` icon) — before the electrical test. |
| all | Texts | Shorter operator texts; inch fractions (1/4 in, 3/8 in, 1/2 in, 1.5 in); spoken texts say "half an inch", "one and a half inches". |

**Runtime.** `UnitRig.js`: `cable.cut` (the factory end drops away and fades), generic `movingParts` for the new
tools (screwdriver `driver` spin, stripper `jaw`). `UnitSequencer.js`: `autoRestart` / `canRestart` — after the final
step and its hold the tutorial returns to its start; while the narration is still speaking the finished final step
is held (no loop) and the restart follows when it ends. `main.js`: `look` check icon; `CONFIG.animation.autoRestart`.
`narrationScript.js`: `unitNarrationKey()` — keys `unit-overview`, `unit-kit`, `unit-step-NN`.

**Natural voice.** `tools/narration/export-script.mjs` appends the 41 unit positions (exact text the app narrates)
to the parts tutorial's 72; `npm run narration` records only new or changed texts (Kokoro-82M, *Heart*). The lexicon
gains `centred` (misaki dropped the r). `build_unit.py` prints a NOTE when a unit recording is missing or stale.

**Regeneration (v2.4 additions).**

```bash
python3 pipeline/unit/merge_cad.py MF-550-210-B_GROUPED_ASSEMBLY_03.step MF-550-210-B_GROUPED_ASSEMBLY.step \
        Electrical_Connector_cshm_06.step /tmp/cad4/MF-550-210-B_GROUPED_ASSEMBLY.step TMAV-06-L25_M20-Gland_Assembly.stp
python3 pipeline/convert_step.py /tmp/cad4/MF-550-210-B_GROUPED_ASSEMBLY.step --out /tmp/unit4
cp /tmp/unit4/MF-550-210-B_GROUPED_ASSEMBLY.glb public/assets/unit/
python3 pipeline/unit/analyse_unit.py /tmp/cad4/MF-550-210-B_GROUPED_ASSEMBLY.step --keep
python3 pipeline/unit/build_hand_tools.py Vykrutka.STEP public/assets/unit/tools        # screwdriver + generic stripper
python3 pipeline/unit/extract_labels.py --v24 NewStickers1.jpg StickerPlug1.jpg StickerPlug2.jpg public/assets/unit/decals
python3 pipeline/unit/build_unit.py /tmp/unit4/assembly.json      # first build after a CAD change; then npm run unit:build
npm run narration                                                 # records new / changed texts only
```

**Validation.** `npm run unit:build`: 39 steps, 177 checks, 175 clear (the 2 flagged CAD items unchanged since
v2.2); deterministic (identical `assembly.json` sha1 on rebuild). `npm test`: see the PR. Review frames of every new
or changed step inspected; narration reviewed with `tools/narration/verify.py` (speech recognition).

## v2.3 — main-unit assembly refinement

Same pipeline and data format; new optional fields and fx types, all backwards compatible. Every operation that
the brief did not touch keeps its v2.2 animation (tracks compared step by step). Open engineering items are in the
[engineering report](unit-engineering-report.md).

**CAD additions (`cad_extras.py`, `merge_cad.py`).** 225 parts (223 + 2):

* **Connector Hood** — `connector_cover_approx.step` (approximate faceted model reconstructed from a photograph),
  largest shell only, sewn into a solid, scaled non-uniformly to the photographed envelope so that it encloses the
  CSHM 06 insert (body 1.30 × 2.10, cable gland round, Ø×1.40). Flagged as approximate.
* **Data Tag** — 100.4 × 50.4 × 0.8 mm plate with two Ø4.5 mm holes under back panel screws (10)/(11), size and
  position from the BackSticker photographs.
* The four L-connector parts are coloured black (face colours, kept by the converter).
* The CSHM 06 insert now sits inside the hood at the lower left of the back panel (CableDisposition photographs).

**Sequence (40 steps).**

| Step | Operation | What changed |
|---|---|---|
| 2, 11, 25 | Clip nuts | Text ends with the seating / alignment / holding check. Clip Nut / Clip Nut (1) pre-installed (step 1). |
| 3 | Seal and fit the L-connector | Black body; O-ring and sealing nut come fitted (they move with the body, no O-ring operation); HT200 wound in a helix onto the **thread** with the caulking gun while the body is held outside the unit (bead attached to the body). |
| 5 | Set the motorized impeller on the worktable | Motor + impeller wheel as one manufacturer sub-assembly on a worktable (`prop` fx) beside the unit. Bench sub-assemblies may now be **rotated** (`bench_begin(..., rot, pivot)`). |
| 6 | Install the motorized impeller in the motor mounting bracket | Bracket lowered onto the motor; lock washers + bolts started by hand. |
| 7 | Tighten the motor mounting bolts | **Torque wrench** (Sketchfab model + supplied deep socket) on each bolt in turn, socket depth checked against the bracket; the text refers to the *approved torque specification* — no value is shown. |
| 8–10 | Marks, arrow sticker, cable tie | Red tightening marks; yellow rotation-arrow sticker (26 × 77 mm, `extract_labels.py`); motor cable (black jacket, rigid on the bracket) tied to the bracket tab: the tie wraps, is pulled tight and its tail cut (`ziptie` fx). |
| 11–13 | Into the unit, route, fasten | Assembly lifted into the unit; the cable is routed through the L-connector (**before** the bracket is fastened — reordered); then the bracket bolts. |
| 14 | Hood on, jacket stripped | Hood threaded onto the cable; outer jacket cut and slid off (`trim`), the nine leads appear. |
| 15 | Leads stripped, pairs twisted | Insulation slugs pulled off (`core`), copper shown only afterwards; orange **0.50 in min** dimension; winding pairs twisted (`twist`). |
| 16 | Crimp | Ferrules (GND, White, White) and one splice per twisted pair — 6 crimps with the supplied crimper. |
| 17 | Wire the insert | As v2.2; the step label is placed **beside** the model (`camera.callout = 'outside'`); connector lock flagged *pending*. |
| 18 | Hood over the insert | Hood slid down the cable over the wired insert. |
| 20–22 | Bellmouth | Bellmouth fitted to its plate on the worktable (plate turned over) with the six **machine screws**; plate assembly installed; plate fastened. |
| 23–24 | Stage filters | `camera.highlight = 'soft'`: lighter tint, no x-ray overlay — labels stay readable. |
| 26 | Door gasket | Four rubber tape strips (25.4 × 4.76 mm, long sides first) then a black silicone bead along the tape's inner edge and over the corner joints. |
| 29 | Back panel | Data tag fastened with the two screws; motor information, WARNING and CAUTION labels (`extract_labels.py`, serial number blank). |
| 30–32 | Filter clamp bolt brackets | Tapped on the worktable (bench, ±90° about x), then positioned and fastened. |
| 33 | Cable coil | Cable coiled on the back panel (jacket `morph`), connector to its photographed position, two cable ties. |
| 34–36 | Gauge, verification | Gauge hole tapped; gauge + box cover; electrical verification with a **listen** check (`meta.check`, icon in the step card). |

**Runtime.** `UnitRig.js`: `prop` fx (worktable, transient); `ziptie` fx (wrap / tight / cut, attached);
`cable` fx with `rigid`, `base` keys, `morph`, `trim`, `show`, `growFrom`, `core` (copper + insulation slug) and
`twist`; gasket strips with a rectangular section; tool visibility resolved active-track-last (several tracks of one
tool in a step). `Appearance.js`: `SOFT` state. `Callout.js`: `outside` placement. `main.js`: soft highlight,
callout placement and the step-check line. New torque wrench tool (`tools/torquewrench.glb`).

**Regeneration (v2.3 additions).**

```bash
python3 pipeline/unit/merge_cad.py MF-550-210-B_GROUPED_ASSEMBLY_03.step MF-550-210-B_GROUPED_ASSEMBLY.step cshm_06.stp \
        /tmp/cad3/MF-550-210-B_GROUPED_ASSEMBLY.step connector_cover_approx.step      # 5th argument: the hood
python3 pipeline/convert_step.py /tmp/cad3/MF-550-210-B_GROUPED_ASSEMBLY.step --out /tmp/unit3
cp /tmp/unit3/MF-550-210-B_GROUPED_ASSEMBLY.glb public/assets/unit/
python3 pipeline/unit/analyse_unit.py /tmp/cad3/MF-550-210-B_GROUPED_ASSEMBLY.step --keep
python3 pipeline/unit/extract_labels.py BackSticker1.jpg BackSticker2.jpg MarksArrow.jpg public/assets/unit/decals
python3 pipeline/unit/build_torque_wrench.py torque_wrench/scene.gltf public/assets/unit/tools Drill_with_9-16_Deep_Socket.step
python3 pipeline/unit/build_unit.py /tmp/unit3/assembly.json      # first build after a CAD change; then npm run unit:build
```

**Validation.** `npm run unit:build`: 40 steps, 174 checks, 172 clear (2 flagged CAD items, unchanged from v2.2).
`npm test`: see the PR. `npm run unit:review` frames of every new or changed step were inspected.

## v2.2 — main-unit assembly process update

Same pipeline, runtime modules and data format (new optional fields and fx types). Engineering items still open
are listed in the [engineering report](unit-engineering-report.md) and in the PR.

**CAD (`MF-550-210-B_GROUPED_ASSEMBLY_03`).** Compared with the previous assembly, the only change is the cable
entry: `1_Cable Strain Relief` + `2_Strain Relief Nut` are **replaced** by the `L_Connector` group —
`NPTA12_L_body_with_seal` (90° elbow), `NPTA12_o_ring`, `NPTA12_sealing_nut`, `NPTA12_locknut` — at the same hole,
outlet pointing down. All 218 other parts are identical (names, groups, positions). The _03 export has an
**empty Impeller Guard** (0 solids), and the supplied connector insert `cshm_06.stp` is **not** in _03.
`pipeline/unit/merge_cad.py` therefore writes one STEP: _03 + the guard solid of the previous revision (same
placement, asserted) + the insert as a top-level part `CSHM 06 Connector Insert` (real geometry, rigid placement
below the L-connector outlet — an assumed position, flagged). `analyse_unit.py --keep` keeps the previous facts and
collision meshes of the 218 unchanged parts (re-reading the same geometry otherwise changes last digits), so only
the five new parts are new data. 223 parts.

**Sequence (33 steps).** Changes, in order:

| Step | Operation | What it does |
|---|---|---|
| 3 | Seal and fit the L-connector | HT200 bead (WEICON Flex 310 M HT 200: grey, silicone-free MS polymer; cartridge contents grey) around the Ø21.4 mm hole, O-ring onto the body, body through the hole. |
| 4 | Tighten the L-connector locknut | Inside: locknut by hand, then the supplied **ratchet + deep socket** (27 mm A/F, resized) — the adjustable wrench has no swing room there (checked). |
| 5–9 | Motor on its bracket (bench) | `Unit.bench_begin`: bracket set out 0.7 m above the unit; motor offered up from below; lock washers + bolts started; impeller wheel onto the shaft; bolts tightened (drill, arrows); tightening marks (attached to the bolts). |
| 10 | Install the motor assembly in the unit | Bracket clip nuts, then the whole assembly lowered straight down through the filter base opening (collision-checked). |
| 11 | Fasten the motor mounting bracket | Drill on all four bolts individually, orange arrows, with a 6 in extension (not supplied: generic bar, labelled) — the bolt next to the front wall is otherwise out of reach. |
| 12 | Route the motor leads | Nine 22 AWG leads (Ø1.6 mm) from the lead-exit boss of the motor, 3 × 3 bundle through the L-connector bore and elbow, out of the sealing nut (hand-tightened); fed in at 95 mm/s, collision-checked. |
| 13 | Crimp ferrules and splices | Crimper (supplied): sleeve slid on, crimper in along its handles, jaw + handle close / open, out — ferrules on GND, White, White; one splice on each winding pair (Black + Grey, Red + Blue, Orange + Brown; generic 2 × 22 AWG splice, flagged) — 6 crimps. |
| 14 | Wire the connector insert | Insert brought to a work position 45 mm below its seat; splices pushed into 1, 2, 3, ferrules into 5, 6 and PE; terminal 4 empty (230/3/60). |
| 18 | Install the inlet bellmouth | The bellmouth is held by the six plate bolts (not by the wheel; its flange does not pass between the bracket supports), so it is raised from below here. |
| 19–20 | Stage filters | Labels (Part # MF55-F001 / F002, extracted from the PaperStickersLayers photograph by `extract_stickers.py`, 102 × 34 mm, centred) pressed on at the staging point; they move with the filters (attached) and stay on in the components view. Dimension call-outs show their position. |
| 21 | Access door clip nuts | All four: Clip Nut (12) / (5) at the top, **Clip Nut / Clip Nut (1)** at the bottom (now animated). The door rivets come set with the door. |
| 22 | Silicone door gasket | Door laid face down (staged, flipped); one continuous **black silicone** bead (Ø7.2 mm = the CAD door gap) laid with the supplied caulking gun around the filter-opening outline (0.5 mm outside the measured opening); it moves with the door (attached). |
| 23 | Install and fasten the filter cover | Door turned over and fitted; **Bonded Sealed Washers** (renamed; the Ø5.56 mm bore is the bonded rubber lip) and bolts. |
| 24 | Front panel decals | Orange dimension call-outs in inches from the top-left corner of the front panel (REF ring) for each decal — photo-measured values (±0.08 in), flagged. |
| 25 | Brackets + thread tapping | Brackets positioned; their four Ø3.30 mm holes tapped from outside through the side-panel holes (drill + supplied tap resized to Ø4.09 mm, arrows forward / reverse). |
| 26 | Fasten the brackets | Screws (drill, placeholder bit); clamp bolts from below; each bolt head **held by the wrench** under the flange while the drill drives its nut over the bolt. |
| 27 | Connect the impeller connector | The wired insert rises 45 mm into its seat; the terminated leads follow it. |
| 28 | Verification | Impeller turning counter-clockwise seen from above (backward-curved blades), large orange rotation arrow, separate **blue airflow arrows along the air path**: up through the stage filters and the bellmouth into the eye, radially out of the wheel, up around the motor through the impeller-guard openings (six streams, sphere-checked). |
| 29 | Fibre Bed Filter | Renamed from HEPA everywhere (title, text, narration, BOM label). |
| 31 | Gauge + box cover | Gauge in from the front; the adjustable wrench slid on the stem flats through the box side opening turns it 90° to dial-upright; then the gauge box cover (exploded in the kit) and its screws. |

Removed operations: *Install the back panel screws*, *Rivet the back panel*, *Rivet the filter base*, *Rivet the
track mount legs* — those 2 screws and 24 rivets are shown with the main body from step 1 (never animated).

**Wiring (230/3/60, confirmed by engineering).** The wiring PDF draws nine motor conductors and terminates them
differently per supply: 230/3/60 — Black+Grey → 1, Red+Blue → 2, Orange+Brown → 3, pin 4 not used; 460/3/60 —
Black → 1, Blue → 2, Brown → 3, Orange+Grey+Red joined → 4; both — White → 5, White → 6, GND → PE. This unit is
230/3/60 and the paired leads are joined by splice: each pair arrives side by side, one crimped splice holds both
stripped ends and is pushed into the terminal like a ferrule (splice type and size not supplied: generic, flagged).
The insert's contact numbering and PE terminal position remain assumptions accepted by engineering (no markings in
the model). `WIRING`, `TERMINATED` and `SPLICES` in `steps_unit.py` hold this.

**Runtime (`UnitRig.js`).** Effects with `attach` follow their part's rigid motion (`followOf(node)`, set from the
track's translation + rotation, not its spin) in every step and in the components view; `cable` fx: tube with a
feed (`grow`), an end that follows end-offset keys or the part holding it (smoothstep over the last 85 mm,
vertices updated only when the offset changes), ferrule or splice sleeve (`ferrule.kind = 'splice'`, `offset` = centre of the pair); the latest step's lead `group`
supersedes earlier ones; `gasket`, `dims`, `airflow` fx (arrows travel along polyline `paths`); tracks with `kit` positions; drill extension bar; caulking sealant colour.
`main.js`: hold tracks are not active parts.

**Validation.** `npm run unit:build`: 33 steps, 161 checks, 158 clear (3 flagged CAD items). `npm test`: see the PR.
`npm run unit:review` frames of every changed step were inspected.

## v2.1 — camera, mechanical accuracy and sequence refinements

v2.1 refines the v2.0 tutorial in place (same pipeline, same runtime modules, same step data format plus
two optional fields). What changed and how:

**Automatic camera — per-operation shots (`build_unit.py` → `UnitCamera.js`).**

* At build time every operation records camera *shots* `[t, target, direction, radius]` in the model frame:
  * an opening **overview** of the step: the components at their starting points and where they go;
  * a **wide** view of every rigid placement (whole path), then a **close-up** of its mounting interface;
  * a **close-up** of every fastener as it is inserted;
  * a **tool** view of every drill / rivet-gun / wrench / marker / caulking operation;
  * a wider **result** view at the end.
* **Direction.** Candidates cover the sphere (elevations −55° … 70°, every 30° of azimuth) plus the step's
  preferred direction. Each is scored by:
  * closeness to the step's preferred view;
  * the insertion axis seen from the side (50°; 65° for tool views, so the tool and the joint are both seen);
  * a clear line of sight. A thin cylinder from the working point to the camera is collision-checked against
    the installed parts and, for tool views, against the tool body at its working pose. In x-ray steps only the
    step's own parts count, because the rest is ghosted.
  * a heavy penalty if the camera position is inside geometry (sphere test).
* **Zoom.** The radius is the framing sphere, with a minimum per kind: 62 mm for fasteners, 120 mm for tool
  operations and placements, the step's extent for overview and result. At run time
  `viewer.fitDistance(radius)` turns it into a distance, so the zoom adapts to the viewport and step card.
* **Run time.** `UnitCamera.update()` runs every frame (after the sequencer):
  * it blends target, direction and distance between consecutive shots on the step clock;
  * it smooths the result by orbiting about the target (direction slerp, log-distance), so it never cuts
    straight through the unit;
  * it pauses when the user orbits, zooms or pans, and never overrides them;
  * Refocus (or the next step) resumes at the current shot; a loop restart returns to the first shot.
  * The animation never depends on the camera.
* **Underside steps.** Base clip nuts, impeller lift and bellmouth set `camera.underside`, which hides the floor
  shadow. So does the components view, whose parts are staged below the base.

**Collision-aware motion (`build_unit.py`).** The main body is checked as its real parts (exact meshes in
FCL), not as a box, so access openings stay open.

* **Clip nuts.** They slide on with the mating sheet *not* tolerated. A small ride offset along the clip axis
  is searched (the spring legs over the sheet); only the final snap may touch the sheet (CAD clip/sheet
  interference). v2.0 tolerated the sheet for the whole slide.
* **Tools.**
  * The roll about the working axis must keep the whole straight retract along the axis clear (sampled up to
    130 mm), not only the working pose.
  * Hops between fasteners rise to a clearance height, or are routed around the unit (outside its box, via
    one or two vertical edges or over the top) when a straight hop would cross it.
  * Every segment of every tool track is sampled and recorded. Rivets are worked around the unit in angular
    order.
* **Wrench.** The roll must keep the whole stroke clear (engaged, swung, lifted off, approach).
  * One bracket bolt next to the front wall has only a 28° clear arc. It gets 25° strokes and is flagged.
  * The strain-relief locknut has no clear swing inside the chamber (233 mm wrench: a single ~10° gap). It is
    seated by hand and held, while the strain-relief hex is turned from outside. This is flagged.
* **Vertical first.**
  * Base clip nuts rise 40 mm straight up onto the bottom edge of the base flange.
  * The door clip nuts rise onto their flange.
  * The filter clamp bolt brackets come down from above, then in 40 mm.
  * The impeller rises from below (next point).

**Phase 3 order.** Position the motor mounting bracket → fasten it → lock washers → **impeller and drive motor**
→ motor bolts → tighten → mark.

* The bracket is now fitted first, with nothing in the way. Its overview shows it above its supports, then a
  close-up of the interface.
* The motor can then only come from below. The base is open (checked: the impeller assembly rises 640 mm
  straight up without touching anything).
  * Below the unit, the wheel slides up onto the motor shaft, then the inlet bellmouth rises under it. Both
    relative motions are checked mesh-to-mesh.
  * The assembly is then raised into the fitted bracket.
* The motor bolts thread into the motor, so inserting, tightening and marking them must follow it. They are
  the last three steps of the phase.

**Pre-installed rivets.**

* Closed-End Rivet (22), (23), (35), (24), (39), (37), (26), (27), (25), (36) join the back panel to the unit
  body. They are installed with the main body.
* They are visible at their CAD positions from step 1, listed as pre-installed hardware on step 1 and in the
  BOM, and never animated.
* *Rivet the back panel* now sets only the three back-panel/filter-base rivets. The rivet gun is still used in
  5 steps.

**Drill.**

* The drill travels to each fastener, aligns the socket and engages. Its body and socket then stay still.
* The fastener turns clockwise seen from the tool side, i.e. the right-hand tightening sense; v2.0 had the
  sign reversed for some.
* An orange curved arrow (`spinArrow` fx: 270° torus arc and cone, `MeshBasicMaterial` #ff7a1a, a few hundred
  triangles) around the fastener axis is visible only between engagement and seating. It fades in and out and
  turns slowly in the tightening sense.
* Hex parts end on a multiple of 60° instead of a whole turn (identical look), so wrench strokes and part
  rotation stay in step.

**Rivet gun materials (`UnitRig.js`).** The supplied model keeps its geometry and gets materials per solid:

* orange housing; the dark rubber grip is told apart from the housing by a per-vertex colour, because they are
  one solid;
* dark guard, battery and trigger;
* satin steel nose and screws.

No textures are needed or loaded (the model has no UVs), and roughness is ≥ 0.38 everywhere (not glossy).

**Exploded views ×2.**

* **Parts tutorial.** `explodeScale` goes from 3 to 6 (`config.js`). The 17 longest of 208 vectors (> 0.8 m
  at ×6) are soft-capped (`explodeSoftCap`, growth × 0.25 beyond 0.8 m, same direction), so the kit stays in
  the useful view; the other 191 are exactly 2× v2.0. The precomputed camera plans were regenerated.
* **Unit components view.** Staging offsets are doubled (`UnitRig.KIT_SCALE`), capped at 0.75 m
  (`KIT_MAX`, never shorter than v2.0). 111 of the 183 staged components are exactly 2×. The other 72 already
  start more than 0.375 m away on long approach paths (for example the impeller assembly from below, the HEPA
  filter and the stage filter modules) and are capped.

**Operator UI.**

* Yellow is gone: `--warn` is neutral grey, and the step note, *check* badges and conflict status are neutral.
* Open engineering items (`flags`) are no longer shown on the operator card. They stay in the step data and in
  the engineering report.
* Safety instructions are part of the step text (e.g. "with the unit de-energised").
* Decals fade with the ghosted body in x-ray steps.

## 1. Sources

| Input | Used for |
|---|---|
| `MF-550-210-B_GROUPED_ASSEMBLY.step` (AP242, Inventor) | Geometry, names, hierarchy, transforms and quantities. This is the primary reference. |
| `Drill_with_9-16_Deep_Socket.step` | Cordless drill, 1/4 in hex→square adapter and 9/16 in 6-point deep socket. |
| `RivetGun.stp` | ACCUBIRD cordless blind-rivet gun. |
| `Caulking_Dispenser_Complete.step` | Screw-driven cartridge dispenser with WEICON HT300 (red) silicone. |
| `Marker.STEP` | Sharpie Fine Point Retractable. |
| `Wrench.stp` | Adjustable wrench, about 233 mm. Not in the brief's list, but supplied, and used where it is the right tool. |
| `MISTFIT550_Decals.png` (photograph of the finished unit) | Front-panel decals and their positions. |

The STEP files carry **no part numbers, descriptions or BOM data**; only the material "Steel" is present.
So every hardware size is measured from the geometry and labelled with its verification status (see the report).

## 2. Pipeline (`pipeline/unit/`)

| Script | Output |
|---|---|
| `pipeline/convert_step.py` (existing, unchanged) | `public/assets/unit/MF-550-210-B_GROUPED_ASSEMBLY.glb` plus the converter `assembly.json`: 220 parts in 12 groups, node per component. |
| `analyse_unit.py` | `unit-analysis.json`. Per part: world bounding box. Per fastener: axis, head and tip points, cylinder diameters along the axis, hex widths across flats, length, and the parts it touches (exact B-rep distance < 0.25 mm). Also coarse meshes for the collision checks. |
| `build_tools.py` | `public/assets/unit/tools/*.glb` plus `tools.json`. Each tool keeps its geometry and proportions. It is re-framed so its working point (socket opening, rivet-gun nose, nozzle tip, marker tip, wrench jaw) is the origin and +Y points back into the tool. The moving components stay separate nodes, with their pivots and axes: socket, adapter and chuck; trigger and nose; knob screw, pressure plate and plunger; jaw and worm. |
| `rectify_decals.py` | `public/assets/unit/decals/*.png` plus `decals.json`. A homography is fitted to 8 points on the front face whose CAD positions are known: the 4 door bolts, the 2 top corners of the face and the 2 top corners of the door, with residuals under 3 px. The cream paint is removed and the result is split into the three decals. The artwork is not redrawn. |
| `unitlib.py`, `pathcheck.py` | Quaternion / delta-transform maths, and the collision world (python-fcl via trimesh) plus a ray-cast helper. |
| `steps_unit.py` | **The authored sequence**: phases, steps, operator text, spoken text, the components and hardware of each step, the tools and the flags. |
| `build_unit.py` | Resolves every action into time-keyed tracks, checks every motion and tool pose for collisions, and writes `public/assets/unit/assembly.json` and `docs/unit-engineering-report.md`. |

To rebuild the step data after changing `steps_unit.py`, `build_unit.py` or `standards.py`, run
`npm run unit:build`. It needs only the repository: the collision meshes are tracked in `pipeline/unit/cache/`,
and the published `assembly.json` supplies nodes and BOM.

To rebuild after a CAD change (needs the STEP files):

```bash
# v2.2: one STEP from _03 + the guard of the previous revision + the connector insert
python3 pipeline/unit/merge_cad.py MF-550-210-B_GROUPED_ASSEMBLY_03.step MF-550-210-B_GROUPED_ASSEMBLY.step cshm_06.stp \
        /tmp/cad/MF-550-210-B_GROUPED_ASSEMBLY.step
python3 pipeline/convert_step.py /tmp/cad/MF-550-210-B_GROUPED_ASSEMBLY.step --out /tmp/unit
cp /tmp/unit/MF-550-210-B_GROUPED_ASSEMBLY.glb public/assets/unit/
python3 pipeline/unit/analyse_unit.py /tmp/cad/MF-550-210-B_GROUPED_ASSEMBLY.step --keep
python3 pipeline/unit/build_tools.py <folder with the tool STEP files> public/assets/unit/tools [--only crimper,ratchet,tapdrill]
python3 pipeline/unit/rectify_decals.py MISTFIT550_Decals.png public/assets/unit/decals
python3 pipeline/unit/build_unit.py /tmp/unit/assembly.json
```

## 3. Step data and animation architecture

The animation logic lives in the data. The runtime only plays it back.

* **Step record** in `assembly.json → steps[]` has these fields:
  * `phase`, `phaseTitle`, `title`, `text` (operator instruction) and `speech`;
  * `nodes`: the components installed in the step;
  * `hardware[]`: name, quantity, type, size, length, drive, verification status and items to confirm;
  * `tools[]`, `flags[]`, `camera {dir, xray, close, wide}`, `focus`, `duration` and `checks[]`;
  * `tracks {parts, tools, fx}`.
* **Part track.** Keys are `[t, T(3), q(4), angle, ease]`. Each key is a rigid *delta* applied to the part's CAD
  pose: `D = Tr(T)·R(q)·Tr(P)·Rot(axis, angle)·Tr(−P)`. `axis` and `pivot` are the fastener axis and head point.
  * The last delta of every part is the identity, so parts end **exactly** at their CAD position and orientation
    (this is tested).
  * Total spins are whole turns.
  * A fastener started by hand in one step and tightened in the next carries its pose over between the steps.
* **Tool track.** Keys are `[t, position(3), quaternion(4)]`, the pose of the tool's working frame.
  * `sub` channels drive the moving components: socket, adapter and chuck rotation; trigger and nose stroke;
    knob rotation with plate travel; jaw opening and worm rotation.
  * The drill track also carries `socketScale` (the measured hex divided by 9/16 in) or
    `bit: "placeholder-hex"`.
  * A tool is visible only between its first and last key.
* **Effects:**
  * `bead`: a tube that grows along the joint path, in the cartridge's red;
  * `line`: the tightening mark;
  * `mandrels`: rivet mandrels that are pulled and break off;
  * `decal`: a textured plane that approaches and is pressed onto the panel.
* **Order of operations used by the tracks:**
  * washers before their bolts; bolts and screws approach along their own axis from the head side; nuts approach
    from the free end;
  * hand start (a few turns), then tool engagement, the drive turns, and retraction;
  * the tightening mark only after tightening.

Runtime (`public/js/unit/`):

| Module | Role |
|---|---|
| `UnitRig.js` | Applies part, tool and effect tracks in the model frame (the GLB root), loads the tool GLBs and decal textures, keeps completed work (beads, marks, decals) visible in later steps, and lays out the components at their starting points (the "components" position). |
| `UnitSequencer.js` | Same interface and events as `scene/Sequencer.js` (`change`, `stepstart`, `animstate`, `idle`, `loop`). Each step plays once and then loops after a hold. It never advances by itself and never duplicates objects. |
| `UnitCamera.js` | Same interface as `scene/CameraController.js`. It frames the step's components, their starting poses and every tool working point from the authored view direction. A user orbit pauses it until *Refocus* or the next step. |

Reused unchanged:

* the viewer, appearance states (installed / active / hidden / x-ray ghost), callouts, BOM and parts list;
* narration (browser voice; no recordings exist yet for the new texts), the gesture pipeline and AR;
* performance profiles, the dashboard and the benchmark.

`main.js` selects the tutorial (`?tutorial=` > saved choice > default `unit`) and swaps only the
sequencer, the camera controller and the appearance rule.

## 4. Path and tool validation

`build_unit.py` adds each part to an FCL collision world when its own motion has been recorded. Every later
motion is then sampled along its whole path against what is already installed:

* contacts with mating parts are allowed once a fastener's tip reaches them;
* clip nuts may straddle the flange they slide onto;
* tolerance is 0.6 mm for parts and 1.5 mm for tools.

Tools are checked at their working pose. The roll about the working axis is chosen so that the tool body clears
the unit. Where no roll clears, the fastener is tightened with the supplied adjustable wrench instead
(hex heads only); otherwise the case is flagged.

Results (v2.1, stricter rules above): 198 checks, 196 clear; every tool path (16) and every clip-nut slide
(14) is clear. The 2 that are not clear are two self-tapping screws whose insertion path runs through the
support-track flange in the CAD (no access hole modelled); they are flagged.

Paths found this way (not assumed):

* The **bellmouth mounting plate** enters through the front filter opening, rises slightly set back from the
  front wall, then slides forward into its slot.
* The **stage filters** slide in from the front.
* The **HEPA filter** is lowered from above; the **impeller / motor** rises from below into the fitted
  bracket (v2.1).
* The **motor bracket** is lowered with its clip nuts on the supports.
* The **bellmouth flange nuts** go on before their bolts, because they sit under the impeller shroud.

## 5. Interface changes (v2.0)

* **Larger 3D view.** The side panel is 340 px wide (was 400 px). It can be **collapsed to a 36 px strip** with
  its toggle or the `[` key; the choice is remembered. On phones it remains the bottom sheet.
* **Steps by default.** The unit tutorial opens the panel on **Steps**, grouped by phase, with each step's
  hardware and tools (v2.1: no *check* badge). BOM and Parts list stay one click away.
* **Step card.** Shows the phase, the instruction, and hardware lines in the
  `Name – size × length – Quantity: n` format with their status. It also lists the tools (v2.1: open
  engineering items are no longer shown on the card).
* **Gestures** (`gesture/GestureTrigger.js`). Time-based and smoothed:
  * evidence is an exponential average (τ = 110 ms), weighted by confidence (handedness score × thumb
    verticality);
  * a gesture fires after leading for 120 ms in at least 2 frames: about 0.27 s at 15 Hz and 0.25 s at 8 Hz,
    against 0.33 s and 0.63 s before;
  * re-arming needs 0.25 s of neutral, plus a 0.6 s cooldown;
  * thumbs-up and thumbs-down must lead each other by a margin;
  * low-confidence frames are ignored;
  * still right hand only; manual navigation is unchanged.

## 6. Tests performed

`npm test` runs sections [1]–[13] (the parts tutorial, pinned with `mf550.tutorial = parts`) and the new
section [14], which checks:

* the tutorial loads; Steps is the default tab; the switch is present;
* every one of the 220 components is installed in exactly one step;
* every part ends exactly at its CAD pose, and hand-offs between steps are continuous;
* the three filter modules are independent;
* hardware quantities equal the CAD counts, and every hardware line has a status;
* ≥ 97 % of the collision checks are clear and the rest are flagged;
* all five supplied tools are animated, with three socket sizes;
* the drill is visible only while used and its socket sits on the bolt head while turning;
* the silicone bead grows and persists;
* steps loop with no duplicated objects and never advance on their own;
* the decals are applied and kept;
* the side panel collapses (the 3D view widens);
* the camera pauses on user input and resumes on the next step;
* there are no page errors;
* *v2.4:* 227 components; Phase 3 order; insert wired from above with the terminal numbers at the drawing
  positions, buttons supplied lifted and pressed, PE screw and insert screws with the screwdriver; 1.5 in cutback,
  cutter / stripper before the crimper; hood + gland; connector labels; bellmouth without nuts, lifted before it is
  turned; filter label dimensions; door silicone outside the frame; cable / connector synchronised in the coil;
  data-tag rivets; gauge check before the electrical test; no gauge-box rivet step; inch-fraction notation;
  automatic restart (and no restart while the narration speaks); the unit tutorial plays its natural-voice recordings
  (section [12] checks all 41 files).

v2.1 adds:

* the base clip nuts start 40 mm straight below their seats, with an underside camera;
* the 10 pre-installed rivets are installed at step 1, never animated and get no rivet-gun operation, while the
  gun is still used in 5 steps;
* the Phase 3 order;
* no drill rotation channel, the drill body fixed during tightening, and the orange arrow visible only during
  tightening;
* every tool path and clip slide is collision-free;
* every step has its own shot plan, no camera is inside geometry, and the zoom range is checked;
* at run time the camera follows the shots, is never overridden while paused, returns on Refocus and on a loop
  restart;
* the rivet-gun materials;
* the unit components view at ×2;
* no yellow warning colour, note or badge.

Section [2] checks the parts-tutorial ×6 vectors and the soft cap.

The trigger test checks:

* single frames and 0.13 s blips never fire;
* a long hold fires exactly once, with its latency measured at 15 Hz and at 8 Hz;
* the opposite gesture is ignored until neutral;
* a one-frame drop-out is tolerated and low-confidence frames are ignored.

## 7. Known limitations

* Items without supplied engineering data are recorded as *requires engineering confirmation* (v2.1: in the
  hardware status lines and the engineering report, no longer as a warning note on the card):
  * torque values;
  * thread designations and grades;
  * guard fasteners;
  * wiring and the electrical test procedure;
  * the marking convention;
  * silicone specification;
  * the gauge connection.
  They are listed per step in the report.
* **No cables in the CAD.** The electrical steps show the cable entry and the motor; they do not invent wiring.
* **Missing tool models.** No 10 mm, 3/8 in or 7/16 in socket models were supplied: the supplied 9/16 in socket
  is resized radially to each measured hex and labelled. No screwdriver bit was supplied: an orange placeholder
  1/4 in hex bit is shown and labelled. The eight bellmouth-plate screws cannot be reached by the supplied drill
  (checked), so they are shown turning in without a tool and flagged.
* **Decal resolution.** The decals come from a photograph at about 0.6 px/mm. A vector original can replace the
  three PNGs one for one.
* **Paint colour.** The CAD colours are used for the model (grey); the photo shows a cream finish.
* **Pi profiles.** Lighter model tiers (Raspberry Pi profiles) are built for the parts tutorial only; the unit
  tutorial loads the full model.
* **Narration.** Uses the browser voice; natural-voice recordings for the new texts can be generated with the
  existing `tools/narration` workflow.
