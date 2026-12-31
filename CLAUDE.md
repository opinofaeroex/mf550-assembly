# CLAUDE.md — Mist-Fit 550 assembly viewer

Instructions for every Claude Code session working in this repository. They apply to all branches and all future
sessions.

## Before any change to steps, animations, tools, camera or the interface

1. **Read [`docs/ANIMATION_AND_INTERACTION_STANDARDS.md`](docs/ANIMATION_AND_INTERACTION_STANDARDS.md) first.**
   It is the binding standard. The v2.1 implementation (`cc98332`) is the quality baseline: never go back to
   simpler, less realistic animations or generic camera moves.
2. **Inspect before modifying.** Check:
   - `git status` and `git log`;
   - the current branch;
   - the code you are about to touch (`pipeline/unit/`, `public/js/unit/`, `public/js/main.js`).

   Do not overwrite existing user changes. Work on a new feature branch from up-to-date `main`.
3. **Reuse the established techniques** instead of inventing new ones:
   - the Step API in `pipeline/unit/build_unit.py`;
   - shared parameters in `pipeline/unit/standards.py` (build time) and `public/js/unit/standards.js` (run time);
   - collision-checked paths;
   - per-operation camera shots;
   - the tool life cycle;
   - indicators such as the orange rotation arrow.

   Keep operation-specific behaviour specific.
4. **Validate** with standards § 8 before reporting anything as done:
   1. rebuild `build_unit.py`, then read the checks and the camera table in `docs/unit-engineering-report.md`;
   2. run `npm test`;
   3. run `npm run unit:review` on the changed steps and look at every frame;
   4. for refactors, add `--compare <baseline>` and compare the `assembly.json` hash.
5. **Update the standard** in the same branch when a new technique proves itself (standards § 12). Add a test for it.

## Hard rules

- **Mechanics.** No component or tool may pass through solid structure. If no clean path exists:
  1. find another real approach or supplied tool;
  2. otherwise flag it (`Step.flag`).

  Never widen collision `allow` sets to hide it.
- **Ending poses.** Every motion ends exactly at the CAD pose.
- **Missing data.** Never invent data the CAD or the supplied documents do not contain (sizes, torques, holes,
  wiring, tool models): show the honest closest representation and flag it.
- **Sequence.** It follows real dependencies. Every fitted component (228 of 231 in v2.6; the filter clamp and its knobs
  are packed separately: `Unit.loose`) is installed exactly once (a part taken out again uses `Step.remove()`);
  pre-installed parts use `show()`.
- **Operator UI.** No warning colours or clutter. Engineering flags go to the engineering report; genuine safety
  requirements go into the instruction text.
- **Manual control.** Preserve it: navigation is manual only (the v2.4 automatic restart after the final step is the
  one exception), and the user can always override the camera.
- **Narration.** After changing a unit-tutorial text, run `npm run narration` so the natural voice matches.
- **Dashboard and run timing (v2.7, README § 11).** Never invent production data: no sample runs, serial numbers,
  target times or chart values in shipped code or assets (test records live in the tests only). Step definitions come
  from `assets/unit/assembly.json`; targets only from `assets/unit/step-targets.json`; calculations only in
  `public/js/runs/analytics.js` (shared with any backend). Timing hooks stay on the central navigation (Sequencer
  `change`) — animation loops must never create time. Keep the API base URL in `CONFIG.dashboard`; no credentials.
  v2.8: the operator view shows the run as a dot only — never an elapsed time; durations are seconds in records,
  analytics and the API and minutes (v2.9: m:ss) only on screen; the cycle target (v2.9: 45:00) is the single `cycle_target_sec` value; a run
  is completed only by an explicit click (gestures and NEXT open the window, never confirm it).
- **Gestures (v2.8).** Both hands are equal: one `GestureTrigger` for every hand, symmetric classifier rules, the
  handedness label is display only. Every gesture action goes through the central `App.next()` / `App.prev()` /
  `seq.replay()`. One camera at a time: the camera overlay's stream is shared (`useSource`), never a second stream.
  v2.9: ✋ palm up goes through `App.togglePlayback()` like the Pause button, Space and AR Pause; the palm rule alone
  uses the tracker's raw hand label (`h.label`, it must match the landmark geometry — never the swapped display label).
- **Cycle plan and deletion (v2.9).** The 45-minute plan lives only in `assets/unit/step-targets.json` (40 planned
  step times that add up to `cycle_target_sec` — the analytics test fails otherwise; docs/cycle-plan-45min.md). The
  operator view shows planned times only. *Delete unit* deletes the selected record only, after a confirmation, through
  `DataService.delete()`; never add a bulk delete. A run deleted while timed must be stopped with `RunRecorder.discard()`.
- **AR (v2.9).** Every unit step must work in WebXR (AR panel, controls) and in AR Quick Look (`UnitQuickLook`: the
  step's motion is baked from the UnitRig tracks — never hand-animate a USDZ). Run `ONLY=unitar npm test` after AR,
  sequencer, rig or overlay changes.
- **Hardware and purchasing (v3.0).** One record per hardware item in `assets/unit/hardware.json`
  (`npm run unit:hardware`); purchasing data only from `pipeline/unit/data/hardware-purchasing.csv` (Aeroex's supplier
  match) — missing values stay null and show as *Not provided*; never guess suppliers, part numbers or quantities. The
  hardware panel depends on the step only. Preparation (clip nuts, work area) is never a numbered step and installs nothing.
- **Work area (v3.0).** `assets/workarea/workarea.json` from `npm run workarea:build`, modelled from the six bench
  photographs (docs/work-area.md); reuse the tutorial's tool models; what the photographs do not show is marked to
  confirm, never invented. Run `ONLY=v30 npm test` after changes to the hardware data, the tray, the work area or steps 15–25.
- **v3.1.** All 14 clip nuts are installed in step 2 (39 steps) — never split them again without an engineering request. The
  hardware panel sits on the left below the step card (standards F9b). Engineering reference views are used unchanged through
  `Step.fixed_shot` with a distance limit (D3c). Props a part rests on are `solid=True` in that step. Work-area narration
  (`wa-*`) is built from data (F11): re-record with `npm run narration` after changing `build_workarea.py`. Run
  `ONLY=v31 npm test` after changes to steps 2, 11, 16, 19–21, the hardware panel or the work area.
- **v3.2.** The work area is measured on the bench photographs (`pipeline/workarea/bench_model.py`, docs/work-area.md § 7):
  read new positions in the board plane with the 1.22 m plywood sheet as the scale, keep the v3.0 frame (the overview camera
  depends on it). Shapes, printed artwork and procedural surfaces are drawn by `js/workarea/Shapes.js`; tool models in the
  work area are the light copies of `npm run workarea:models` (re-run after changing a tutorial tool GLB). Keep the scene under
  400 meshes / 420 000 triangles on the High profile. Run `ONLY=v32 npm test` after changes to the work area.
- **v4.0.** 37 steps. Two sections of the unit installation: *Training* (default) and *Production* (`?mode=production`,
  `js/production/ProductionSession.js`). Production plays each step for exactly its planned time from
  `assets/unit/step-targets.json` (whole animation passes at a fitted speed) and advances through `App.next` — never a
  hardcoded or invented duration: a step without a planned time is reported and waits for NEXT. Production runs use the
  same RunRecorder / store / dashboard (`mode: 'production'`, `production` session fields); a run finished before its last
  step is saved `incomplete`, never `completed`. The plan may add up to less than `cycle_target_sec` (43:45 of 45:00 —
  nothing reallocated). Parts Assembly is not offered to operators (`tutorials.parts.hidden`; tests use the `mf550.dev`
  flag). A step may play faster than real time (`Step.rate`, step 15 = 2×: narration cues, Quick Look and production use
  step time / rate). In-house AEROEX components and items provided with another one are declared in
  `build_hardware.py` (`IN_HOUSE`, `PROVIDED_WITH`) — never guessed. Step 1's caulked joints (`caulk_points`) come from
  Caulking_Reference1/2. The female ILME connector is a representative fx `coupler` (hood geometry mirrored), attached to
  the hood. Run `ONLY=v40 npm test` after changes to these.
- **v4.1.** Step 1's caulked joints are the Filter Base top edge against the four walls and the gauge box joints
  (CaulkingTopEdges_UnitBodyAssembly, fitted to the CAD by solving the reference camera from the top rim corners) — inspected
  from above inside the unit. The female ILME connector is the supplied STEP `mhv_06_lg25.stp`
  (`pipeline/unit/build_connector.py` → `assets/unit/connector/`, fx `coupler` with `model` + `frame`; lever swung about its
  pivot pins). Every AEROEX in-house part uses one convention: supplier "AEROEX Manufacturing", classification "In-house
  part" (`IN_HOUSE`, `IN_HOUSE_CLASS`). A step whose parts travel far may point its label at the installation location
  (`camera.calloutAt` keys; the label keeps its side). Parts held in the stage frame while the unit turns (`hold_in_stage`)
  get a CAD-frame key right after `stageUntil` — the runtime never interpolates across the two frames. The header shows no
  component data. Run `ONLY=v41 npm test` after changes to these.
- **v4.2.** Step 1 caulking: every joint is drawn once (fx `caulk`, `Step.caulk_inspect` asserts it), the gauge box has six
  joints with the walls (one loop), the step plays at `rate` 2 with its narration cues in real time (`words × rate`). Step 15's
  label uses `camera.callout = "below"`. The female connector GLB has a `gland` node (supplied M20 gland × 1.25,
  `build_connector.py`). Step 20 drives every plate screw: `Step.drill_right_angle` (generic right-angle attachment,
  `standards.RIGHT_ANGLE`, tool track `rightAngle`) where no straight drill reaches. ✋ = open palm shown to the camera
  (`palmOpen` in `GestureClassifier.js`, 0.4 s hold — v4.4: 0.2 s, `rearmMs.palm`); a pause stops the production timer
  (`ProductionSession`, `production_paused_sec`). WebXR asks for optional `plane-detection` / `anchors` and reports
  `xr.features`; preview, `confirm()`, `rotateBy()`, `reset()`. Run `ONLY=v42 npm test` after changes to these.
- **v4.3.** The parts kit turns on `viewer.turn` (group between the stage and the model root; `KitView.js`, `KIT_TURN` /
  `KIT_LABELS` in `unit/standards.js`) with four DOM labels (non-overlapping) — identity on every step; the Quick Look kit file
  gets the turn and label boards from `KitView.quickLookRig`. Step 1 has 21 caulked joints (filter section: `caulk_points`,
  `CAULK_SECTION_VIEW`, `CAULK_BELOW_*`). Corrected part names: `steps_unit.CAD_RENAME` (published name, CAD name in
  `cadSource`; `build_unit` restores the CAD names on input); the M25 gland geometry was scaled once by `scale_gland.py`
  (refuses a second run). Step 20 uses the step-18 bit (`drill(..., bit="placeholder-hex")`) and the compact
  `RIGHT_ANGLE` adapter; `drill_right_angle` first minimises colliding samples of head / neck / body. Production: START locks
  navigation (`App.#prodLocked`, `ProductionSession.navigable`); finishing opens `run.verification`
  (`runs/verification.js`), confirmed on the dashboard (checkbox column, validator on BACK TO ASSEMBLY) before the next unit.
  Run `ONLY=v43 npm test` after changes to these.
- **v4.4.** The kit runs one sequence on the wall clock (`KitView.update`: `kitTimeline()` — the turn at `KIT_TURN.speedDeg`
  34°/s, then the `KIT_TOUR` views): in 3D the camera orbits the still kit (only while `cameraCtl.mode === 'auto'`,
  `kitView.cameraCtl` is set in `main.js`), in AR / Quick Look the turntable presents the views (`presentAngle`). Labels are
  anchored on the top centre of each component's `mainBox` (bottom centre when `stackedUnder`), places above / below / right /
  left. A drill extension bar runs into the chuck (`DRILL_EXT` in `unit/standards.js`, `DRILL.chuck_nose_mm` /
  `chuck_axis_z_mm` in the build — keep both in step); right-angle screws are planned by `Step._ra_plan` (one track,
  orientation groups, `_ra_move` checks hops and turns). Tool colour fixes on load: `TOOL_COLOUR_FIXES` + `unit/toolFixes.js`
  (tutorial and work area). ✋ hold 0.2 s (`holdMs.palm`). The dashboard summary has no scroll box (`fitSummary` splits it
  into two halves on a short window). Run `ONLY=v44 npm test` after changes to these.
- **v4.5.** Production times every step **continuously** (`RunRecorder` `continuous`: wall clock from the step's entry, pauses
  included, continued after a reload) — the production bar's step timer reads that visit (`ProductionSession.stepElapsed`): never a
  second timer. Colour from `stepTimerState()` (`analytics.js`) with the one share `step_warning_share` (step-targets.json, 0.8);
  no planned time = neutral. The session timer is continuous too (F13 revised). Every operator pause gets a reason on resume —
  exactly the three of `PAUSE_REASONS` (`runs/unitRecord.js`); App routes Resume, navigation, Replay, Restart and Finish through
  `ProductionSession.askReason` (`#pauseGate`); automatic pauses (`AUTO_SOURCES`) need none. RESUME UNIT reopens the SAME record
  (`prepareResume`, `RunRecorder.resumeRecord`); external completion (`externalComplete` / `correctExternal`) appends events and
  never touches tracked data. Step 16: the M25 cable gland body is screwed into the female connector (coupler fx `gland` keys,
  `S.GLAND`, path check) — never call it M20. Run `ONLY=v45 npm test` after changes to these.
- **Git.** Never force-push, discard work or merge into `main` before validation. Never claim tests or a
  deployment that were not actually run and verified.

## Useful commands

```bash
npm start                                                   # serve the app locally
npm run unit:build                                          # rebuild unit step data from the repo (≈ 25 s)
npm test                                                    # calculation checks + end-to-end checks (ONLY=unit: section 14, ONLY=dashboard: 15, ONLY=unitar: 16, ONLY=v30: 17, ONLY=v31: 18, ONLY=v32: 19, ONLY=v40: 20 … ONLY=v45: 25)
npm run unit:hardware                                       # v3.0 hardware.json + pictures (after a step or purchasing-list change)
npm run workarea:build                                      # v3.0 work area data
npm run unit:review -- --steps 5-11                         # frames + contact sheet of selected steps
npm run unit:review -- --out /tmp/after --compare /tmp/base # prove a refactor changed nothing
npm run camera:plans                                        # parts tutorial: after explode / model / camera changes
```

Live app: https://opinofaeroex.github.io/mf550-assembly/public/ (GitHub Pages from `main`).
