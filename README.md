# Mist-Fit 550 — WebAR Assembly Instructions

**Live app:** https://opinofaeroex.github.io/mf550-assembly/ · **Version 4.5** (Production: a continuous step timer that keeps counting through a pause, green / orange / red against the planned time; a required pause reason on every resume with a pause history; step 16: the M25 cable gland body screwed into the female connector; RESUME UNIT for incomplete units; steps confirmed as completed outside the tracking application — see [§ 0.v45](#0v45-whats-new-in-version-45); v4.4: parts kit: labels on top of their components, a slower turn, then four isometric views; step 20: extension into the chuck, the right-angle tool moving between screws without turning; the drill's striped foot fixed; ✋ pause / resume twice as quick to hold; the dashboard's summary table shows all 37 steps at once — see [§ 0.v44](#0v44-whats-new-in-version-44); v4.3: parts kit turning with component labels, also in AR; step 1 caulking of the filter section; step 16 M25 cable gland; step 20 with the step-18 bit and a compact right-angle adapter; Production: START mandatory and a post-assembly verification of every unit on the dashboard — see [§ 0.v43](#0v43-whats-new-in-version-43); v4.2: step 1 caulking with every joint drawn once, the whole gauge box and 2× playback, step 15 label clear of the cable entry, step 16 M25 cable gland, step 20 all eight screws driven by the drill, ✋ open-palm pause / resume that also stops the production timer, AR surface detection with preview, anchors, rotate and reset — see [§ 0.v42](#0v42-whats-new-in-version-42); v4.1: step 1 caulking on the Filter Base top edges, step 19 plate start fixed, step 16 female connector from the supplied ILME STEP model, AEROEX in-house labels, step 27 label anchored, header without component data — [§ 0.v41](#0v41-whats-new-in-version-41); v4.0: Unit Installation Training and **Unit Installation Production** with a 45:00 timer and planned-time playback, caulking inspection, step 15 locks each terminal at once, female ILME connector, AEROEX in-house hardware, 37 steps — see [§ 0.v40](#0v40-whats-new-in-version-40); v3.2: [§ 0.v32](#0v32-whats-new-in-version-32); v3.1: [§ 0.v31](#0v31-whats-new-in-version-31); v3.0: hardware panel with supplier and vendor part numbers, clip-nut preparation, WORK AREA view of the assembly bench, steps 15 / 16 / 20 / 21 / 25 corrected — see [§ 0.v30](#0v30-whats-new-in-version-30); v2.9: 45-minute cycle plan, ✋ palm-up pause / resume, every unit step in AR, delete one unit in the dashboard, collapsible step card, terminology and label fixes — see [§ 0.v29](#0v29-whats-new-in-version-29); v2.8: [§ 0.v28](#0v28-whats-new-in-version-28); v2.7: [§ 0.v27](#0v27-whats-new-in-version-27) and [§ 11](#11-assembly--performance-dashboard); v2.6: [§ 0.v26](#0v26-whats-new-in-version-26); v2.5: [§ 0.v25](#0v25-whats-new-in-version-25); v2.4: [§ 0.v24](#0v24-whats-new-in-version-24); v2.3: [§ 0.v23](#0v23-whats-new-in-version-23); v2.2: [§ 0.0](#00-whats-new-in-version-22); v2.1: [§ 0](#0-whats-new-in-version-21); unit installation tutorial: [§ 0.00](#000-whats-new-in-version-20)) · by **AEROEX Technologies**

Interactive, browser-based assembly instructions for the **Mist-Fit 550**, generated directly from its
CAD model (internal identifier `MF-550-210-B`): animated exploded view, an automatic camera that
moves close to the components of every step, step-by-step assembly sequence explained by voice, a
Bill of Materials synchronised with the 3D view, hands-free navigation with a thumbs up / down of either hand
(also over the camera overlay), assembly timing with an Assembly & Performance Dashboard, and an augmented-reality
mode for phones and tablets.

![Overview](docs/screenshots/01-overview.png)

| Exploded view | Sub-assembly step (context ghosted) |
|---|---|
| ![Exploded](docs/screenshots/02-exploded.png) | ![Step](docs/screenshots/03-subassembly-step.png) |

| Selection, BOM data sheet, X-ray | Phone layout |
|---|---|
| ![Details](docs/screenshots/04-selection-details.png) | ![Mobile](docs/screenshots/05-mobile.png) |

*Screenshots show version 1.0; v1.4 adds the AEROEX symbol in the header and the natural voice; v1.1 replaces the Play button with **PREVIOUS STEP / NEXT STEP**, adds the narration bar to the step card and uses a 3× exploded distance; v1.2 adds component names, the **Gestures** panel and the status chip; v1.3 shows the name **Mist-Fit 550**, a BOM without item numbers, the AR status dot and the close-up camera.*

---

> **Development standard.** Before changing steps, animations, tools, the camera or the interface, read
> [docs/ANIMATION_AND_INTERACTION_STANDARDS.md](docs/ANIMATION_AND_INTERACTION_STANDARDS.md). v2.1 is the quality
> baseline; [CLAUDE.md](CLAUDE.md) makes the standard mandatory for Claude Code sessions.

## 0.v45 What's new in version 4.5

**Production timer, pause tracking and incomplete-unit management.** Training is unchanged.

* **Continuous step timer (Production).** A *Step time* box in the production bar starts when a step is entered and counts on
  the wall clock (timestamps, not frame or interval counters): it keeps counting while the process is **PAUSED** (the pause is
  part of the step's time), never goes back to zero on Resume, survives a hidden tab, a re-render and a page reload, and restarts
  only when the next step begins or a new session starts. It is the step's recorded actual time — one timer: the production
  recorder times a step visit from its entry (`RunRecorder` `continuous`), and the dashboard's ACTUAL is the same value.
  Colour: **GREEN** within the planned time (also while paused), **ORANGE** from **80 %** of it, **RED** beyond it until the step
  is completed, **neutral** when the step has no planned time (none is invented). The 80 % is one value, `step_warning_share`
  in `assets/unit/step-targets.json` (`stepTimerState()` in `analytics.js`). The planned-time playback still advances after
  the planned time of *playing* — a paused step never advances. The session timer counts continuously too (pauses included;
  v4.2 froze it), the paused time is summed apart.
* **Mandatory pause reason.** Resuming a pause — Resume button, Space, ✋, AR, and a NEXT / PREVIOUS / step list / Replay /
  Finish that would end it — first asks **"Why was the assembly process paused?"** with exactly three options: *Problem with a
  part*, *Hardware missing*, *QC inspection* (keys 1–3). Nothing resumes until one is confirmed; *Stay paused* / Escape keeps
  the pause; the step, its timer and the animation frame stay as they were. In AR the question appears inside the AR overlay.
  Every pause is stored in the unit record (`pause_events`): unit, session, step number and description, pause and resume
  timestamps, reason, duration, what ended it — several per step. A pause still open when the page reloads stays open.
  Automatic pauses (AR hidden, WORK AREA) are not operator pauses and need no reason.
* **Step 16 — the M25 cable gland body.** Before the female ILME connector is mated, the M25 cable gland body is screwed into
  its M25 cable entry: on the entry axis, straight to the thread start, then turning clockwise (seen from the cable side,
  orange rotation arrow) while it advances 11.25 mm at the M25 × 1.5 pitch — 7.5 turns — and stopping exactly at its seat; the
  connector is framed so it stays clearly visible. The screw-in path is collision-checked at 24 poses (clear: thread in the
  bore, seat on the boss last). Step text and natural voice updated; the gland is never called M20 (only the supplied file
  name keeps that string). Same animation in Training, Production, AR and Quick Look.
* **RESUME UNIT** (dashboard, beside DELETE UNIT, only for an **INCOMPLETE** production unit). Production opens with *Resume
  unit* (one explicit click) and continues the **same** unit record — no copy — in a new session, at its first genuinely pending
  step: steps completed in the app or confirmed outside it stay completed (steps the last verification found not done are
  reopened). Step statuses, verification, observations, pauses and history are kept (the earlier verification and finish
  summary go to their histories); the earlier production time and this session's time are recorded apart
  (`production_sessions`). A unit that cannot be resumed — completed, deleted, another session in progress, another unit
  awaiting verification, nothing left to do — is refused with a clear message.
* **External completion.** In the dashboard's STATUS column a step reads **COMPLETED – TRACKED** (with its step-timer colour),
  **COMPLETED – EXTERNAL** or **PENDING**. On a finished INCOMPLETE unit, PENDING opens a verification: unit, step number and
  description, a confirmation checkbox, observations, the operator (optional) and **CONFIRM EXTERNAL COMPLETION** — a click alone
  never completes a step. A distinct event is stored (`step_events`: unit, step, previous and new status, method *COMPLETED
  OUTSIDE TRACKING APPLICATION*, confirmation, observations, operator, timestamp); the tracked history is untouched and no time
  is invented. An external completion can be corrected back to PENDING only with a reason and a confirmation (history kept).
  RESUME UNIT skips externally completed steps; when nothing is left pending a new (optional) verification can confirm the unit
  COMPLETE.
* **Dashboard.** Planned, actual (⏸ = includes pauses), variance and step state per step; TOTAL counts tracked and external
  steps apart; a **Unit history** panel lists the production sessions, every pause with its reason (totals per reason) and the
  status changes.

## 0.v44 What's new in version 4.4

**Parts kit visualization, tool animation refinement, gesture optimization and dashboard enhancement.** Everything else is
unchanged.

* **Parts kit (Step 0) — labels on top.** Each label's leader dot sits on the **top centre** of its component, computed once
  from the component's geometry (the bounding box of its main body in the model frame — parts exploded far from the rest, such
  as the impeller's inlet bellmouth, do not drag it off) and carried by the turn, the views and AR; the label stands straight
  above it at a constant offset (as in Places_Labels_MainUnit_AR_Assembly): **Fibre Bed Filter** on top of its box, **Stage
  Filter 2** on top of the filter stack, **Stage Filter 1** just under the stack (Stage Filter 2 sits right on it — detected
  from the geometry), **Motorized Impeller** on top of the impeller (at its top right where that place is taken by another
  label). Labels never overlap and glide to their place; the same labels in the AR overlay and as Quick Look boards.
* **Parts kit — the sequence.** The turn is **15 % slower**: 34°/s at full speed instead of 40°/s (measured 34.4°/s on the
  wall clock in the test run; one 360° turn in 11.4 s instead of 9.0 s, with 0.8 s speed ramps so it ends exactly where it
  started). After it, **four isometric views** — front-right, rear-right, rear-left, front-left (azimuth 45 / 135 / 225 /
  315°, elevation 30°: front, rear, left and right sides each seen twice): 2.0 s to the first view, 1.8 s between views, 3.5 s
  on each, 2.0 s back to the starting view — then the turn again (a 34.8 s loop). In the 3D view the camera orbits the still
  kit about its centre at one distance (kit centred and whole, labels on); if you take the view (orbit), the camera stays
  yours — the turn goes on and the views wait for Refocus. In AR and in the Quick Look file the viewer cannot be moved, so the
  turntable presents the same four sides in turn.
* **Step 20 — the extension reaches the drill.** The bit holder extension was 30 mm short of the drill's chuck. It now runs
  from the bit holder into the chuck's nose (no gap; the bar ends 0.3 mm inside it), and the drill body is centred on it (the
  supplied chuck's axis lies 4 mm off the socket axis): bit, extension and chuck in one line. Only the extension changed;
  the socket set's adapter is not shown on an extension. The same applies to the socket extension of step 13.
* **Step 20 — no head turning between screws.** The four right-angle screws are driven in one track. Between two screws the
  drill keeps its working orientation and only **translates** (slid out, a straight move, slid in under the next screw); the
  screws reached from the same side share one orientation — three of them here — and the drill turns **once**, by 30°, in
  the open, before the last screw (it is reached from a slightly different side), never while driving. Chuck and bit turn on
  with the rotation arrows on each drive; the head, neck and drill body are clear on the whole path (only the bit through
  the CAD flange, flagged as before).
* **The drill's striped foot (MeshColliding_Tool).** In the supplied cordless drill one of the four plates on the sides of
  the handle's foot (`Drill_Part_26`) is black while its outer face lies in the plane of the orange handle shell: black and
  orange fought for the same pixels (z-fighting) and the foot showed moving stripes. The plate now takes the colour of its
  three twin plates and of the shell, when the model is loaded (cordless drill, tap drill, work-area copies) — no geometry
  moved or removed, no overlay, the model file unchanged.
* **✋ open palm 50 % quicker.** The hold before pause / resume is **0.2 s** (was 0.4 s): it answers in 0.37 / 0.33 / 0.38 s at
  30 / 15 / 8 Hz (was 0.57 / 0.53 / 0.63 s). One toggle per palm, re-arm after 0.45 s without it, either hand, the confidence
  and lead checks are unchanged — a 0.25 s passing palm or a low-confidence palm never toggles, 👍 👎 ☝ are unaffected.
  Training and Production (the production timer stops and restarts with it).
* **Dashboard — all 37 steps at once.** The run summary table has no scroll box any more: 12 px text, 18 px rows, thin phase
  rows, smaller badges and 15 px checkboxes — the whole table is 856 px tall on a full-HD window (1920 × 960). On a shorter
  window (e.g. 1366 × 657) its rows flow into two halves side by side (one header each, totals under the right half; 462 px);
  a narrow window keeps one column and the page scrolls (never the table). Names are never cut, statuses stay aligned, the
  checkboxes and observations work as before, and the rows are built from the data.

## 0.v43 What's new in version 4.3

**Parts kits, assembly accuracy and production validation.** Everything else is unchanged.

* **Parts kit (Step 0) — turning, labelled, in AR.** The exploded kit turns about a vertical axis through the centre of its
  bounding box — one smooth 360° turn every 9 s, eased in, looping, the exploded layout unchanged (a rotation about the
  vertical keeps every height). It waits while you orbit the view and goes on 1.2 s after. The four main components of the
  BOM_partSection reference carry a label with a leader — **Stage Filter 1**, **Stage Filter 2**, **Fibre Bed Filter**,
  **Motorized Impeller** — that stays outside its component, glides to its place while the kit turns, never overlaps
  another label and stays inside the free part of the view (display only: the BOM is unchanged). The turntable is a group
  between the stage and the model (`viewer.turn`): in WebXR AR the stage is the anchored placement, so the kit turns about
  its own centre while the anchored stage does not move (no drift); the labels are shown in the AR overlay. On iPhone /
  iPad the Quick Look file of the kit turns in a 9 s loop with a label board above each component (readable from both
  sides). The steps never turn (identity, labels hidden).
* **AR rotation in every step.** ⟳ (45°) and the one-finger drag turn the placed unit about the vertical through its anchor
  point in every step and in the kit (the rotation is composed after the anchor's correction: no vertical displacement, no
  tilt). Checked under WebXR emulation only — **validate on supported iOS and Android devices** (see § 9).
* **Step 1 — the filter section's caulking (newCaulking1–4).** Eleven more joints, read on the four pictures and fitted to the
  CAD (camera poses solved from the bottom rim corners, every marked line within a few pixels of a CAD edge): the Filter
  Element Track's top and bottom edges and the Bellmouth Support Track's bottom edges against both Track Mount Leg webs and
  the back panel, and each Track Mount Leg along its side wall. Each joint is drawn once, like the first ten: the track's top
  edges seen through the filter opening in the front panel, the rest from below on each side. Three new sentences in the
  natural voice; 2× kept (82 s).
* **Step 16 — M25 cable gland.** The connector hood's gland is an **M25 Cable Gland Body** (and nut — one gland) — renamed in
  the model, the BOM and parts list, the labels, the step texts, the narration and the hardware panel (Training and
  Production; the CAD names are kept as `cadSource` for traceability). The supplied gland model is scaled 25/20 about its seat
  on the hood boss (`pipeline/unit/scale_gland.py`), so its thread fills the hood's M25 entry. Purchasing as instructed: the
  gland's supplied record (NEDCO, supplier #49, EWDEATEMPWR11725, ERP CS-840) — its ERP description still reads M20 (flagged:
  confirm the M25 part number). The female connector's gland is unchanged.
* **Step 20 — the step-18 tool.** The 3/8 in socket and the large right-angle attachment are removed. The four middle screws
  are driven with the step-18 cordless drill and 1/4 in hex bit, the bit on a 6 in bit holder extension (the drill body
  cannot enter the base opening); the four blocked screws with the same bit in a **compact right-angle adapter** (head 22 mm,
  neck Ø20 mm — generic, not supplied). Drill, adapter head, neck and body are clear of the unit on every path (only the bit
  passes the support-track flange where the CAD has no access hole — flagged as before). Text, tools and voice updated.
* **Production — START is mandatory.** Before START nothing moves the position: NEXT / PREVIOUS, the arrow keys, the hand
  gestures, the AR buttons, the step list, the progress bar, the kit toggle and `#step=` links are locked (one hint). START
  starts one session (repeated clicks are ignored) and its timer. Training is not locked.
* **Post-assembly verification (dashboard).** Finishing a production unit opens its verification, saved with the unit's
  record (`run.verification`); the next unit can start only once it is confirmed ("Verify unit in Dashboard").
  On the dashboard unit page a **Verified** checkbox column sits beside each step's status:
  * **Completed unit:** every step checked by default ("Check all"); a step may be unchecked only with an observation, and
    one unchecked step makes the unit **INCOMPLETE** (the session's "completed" is kept as `original_status`).
  * **Incomplete unit (finished early):** each pending step is confirmed as not done ("Select all pending"); a problems
    field; CONFIRM INCOMPLETE ASSEMBLY. A pending step is never marked completed.
  * The operator confirms (name optional). **BACK TO ASSEMBLY** validates first: while a required checkbox is unchecked (or
    an unchecked step has no observation, or the operator has not confirmed) it is blocked — the rows are highlighted, the
    reason is listed and every selection is kept. Once valid it saves the verification (unit id, status, per-step results,
    step and general observations, session data, timestamps, operator) through the existing persistence (this device's
    store, or the API's PUT), and opens the assembly view on its initial production screen with a clean state. No record is
    ever deleted.

## 0.v42 What's new in version 4.2

**Assembly animation refinement, gesture control and AR placement.** Everything else is unchanged.

* **Step 1 — every caulked joint once, the whole gauge box, 2×.** Each joint is now drawn ONCE — an orange tube grows along
  the edge while its sentence is spoken — and then stays lit, steady, until the end of the inspection (before, the
  overview, each close-up and the criteria lit the same joints again). The four Filter Base top edges are drawn one after
  the other in one overview from above (no camera move between them). The gauge box now has all six joints with the walls
  — on the side wall its top edge, its vertical edge at the back and its bottom edge; on the front panel its top edge, its
  vertical edge and its bottom edge (the three marked in red on *caulkingEdgesMissing* were missing) — drawn as one loop in a
  close-up that sweeps from above the box (top joints) to below it (bottom joints). The criteria are spoken on the overview
  with every joint lit. Step 1 plays at twice the speed (`Step.rate`, nothing skipped); the natural voice keeps its normal
  speed and its cues, so the step now takes 57.5 s instead of 69.9 s (the narration sets the limit).
* **Step 15 — label off the cable entry.** The step label is placed under the insert (the motor leads enter it from above),
  leader up to the insert, same text size, following it without drifting.
* **Step 16 — the cable gland.** The supplied MHV 06 LG25 model has the M25 cable entry but no gland. The black gland is the
  supplied M20 gland of `TMAV-06-L25_M20-Gland_Assembly.stp` (body + nut) scaled 25/20 to the M25 thread and screwed into
  the entry (measured clear of the hood). Representative — no M25 gland model or part number was supplied (flagged).
* **Step 20 — every screw with the drill.** The four screws beside the back panel and the front angle (no straight line of
  access) are driven with the same cordless drill fitted with a **right-angle drill attachment** and a 1/4 in hex bit
  (generic, not supplied): slid in, lowered onto the screw, driven home with chuck and bit turning, lifted and slid out. No
  screw is turned in by hand. Screws (4) and (9) are clear on the whole path; at (10) and (6) the CAD's support-track flange
  lies 23 mm over the head with no access hole (the screws' own insertion paths pass through it — already flagged), so the
  bit passes where the screw does; the attachment and the drill are clear (flagged, step checks).
* **✋ Open palm = pause / resume (Training and Production).** Show an open palm to the camera, fingers up, with either hand:
  it toggles in about half a second (always under 1 s), once per presentation; it re-arms only after the hand has left, and
  a short loss of the hand landmarks neither toggles nor re-arms it. The v2.9 palm-up pose still works. A subtle PAUSED
  badge stays over the view while paused, and "✋ PAUSED / RESUMED" confirms the gesture. In Production a pause (✋, Pause,
  Space) now also stops the session timer: elapsed and remaining freeze, the step keeps its remaining planned time, and the
  paused time is stored in the run and left out of the production time.
* **AR placement.** WebXR (Android / ARCore): the hit test runs against detected planes (plane detection and anchors are
  requested as optional features, and the session reports what it really enabled); a level surface shows a preview — the
  assembly's bounding box at real size with its footprint — and **Place here**; a wall is refused with a hint. Confirming
  puts the bounding-box bottom centre on the surface at 1:1, facing you, held by an XRAnchor where the browser offers one.
  ⟳ turns 45°, ↺ Reset returns to the confirmed spot at 1:1 facing you, Reposition previews again; drag / pinch / two
  fingers still rotate, scale and move. iPhone / iPad: the Quick Look USDZ asks ARKit for horizontal plane anchoring.
  Tested under WebXR emulation (IWER) only — behaviour on real phones still has to be checked on devices.

## 0.v41 What's new in version 4.1

**Precision refinement of steps 1, 16, 19 and 27, the in-house hardware data and the header.** Everything else is unchanged.

* **Step 1 — caulking on the Filter Base top edges.** The joints marked on *CaulkingTopEdges_UnitBodyAssembly* were fitted to
  the CAD (the reference camera solved from the top rim corners; every marked line falls within a few pixels of a CAD edge):
  the top edge of the Filter Base angle frame where it meets the Unit Body — left and right side walls, front and back panel
  (the right-hand side is hidden in the reference view and included as the same joint) — and the gauge box's joints on the
  front panel and the side wall. Seven inspection points seen from above inside the unit (overview, left, front, gauge box,
  right, back, criteria), each joint lit as an orange tube in its inside corner; nothing else is highlighted. Criteria as in
  the brief: smooth and properly applied, dry, free of scalps and visible irregularities, continuous over the whole required
  edge.
* **Step 19 — plate start.** The plate assembly rests on the wooden supports on the worktable from the first frame and is
  picked up only after the unit has turned. The frame *BellmouthPlate_StartingPosition* showed a 0.3 s glitch: the runtime
  interpolated between a stage-frame key (worktable, while the unit turns) and the first CAD-frame key, so the plate swung
  through a vertical pose in front of the unit. A CAD-frame key of the same pose now follows the stage-frame hold (standard C5).
* **Step 16 — the supplied female connector.** `mhv_06_lg25.stp` (ILME MHV 06 LG25, hood with a single locking lever, M25
  entry) is converted by `pipeline/unit/build_connector.py` with the tool pipeline's STEP reader (geometry and proportions
  unchanged: 76 × 81.3 × 66 mm) into `assets/unit/connector/mhv-06-lg25.glb` (housing, lever, pivot pins). It is brought up
  under the hood with its lever open 55° (the angle at which the hood's pegs pass the cam plates freely, measured), pushed on
  until the mating faces meet, and its lever swung down to the locked pose it is modelled in. The WARNING label sits centred
  on its face. Measured against the hood: housing clear; the lever's inner cam plates 1.1 mm into the hood wall at the locked
  pose (the two models come from different sources — flagged). The STEP has no cable gland or insert (not shown).
* **Hardware data.** One convention for every AEROEX in-house part: supplier **"AEROEX Manufacturing"**, classification
  **In-house part** — the 8 components of v4.0 and now the 230/3/60 label (step 16), the MF55-F001 / F002 filter labels
  (steps 21, 22) and the WARNING label (step 26). Only the female connector stays "Not provided" (model MHV 06 LG25 shown).
* **Step 27 label.** It moved with the brackets' bounding box while they were carried from the worktable and flipped sides at
  the screen centre. It now points at the installation location of the bracket being fitted (`camera.calloutAt`), keeps its
  side, and moves once to the second bracket after the first is seated (standard F15).
* **Header.** No component count or other component data in the top bar (it stays in the BOM, the hardware panel, the step
  card and the details panel).
* Tests: section [21] (`ONLY=v41`).

## 0.v40 What's new in version 4.0

**Two sections — Unit Installation Training and Unit Installation Production — and a refined, 37-step sequence.**

* **Unit Installation Production** (header switch, or `?mode=production`): a bar under the header with **Start**, the
  timer (elapsed, remaining of the **45:00** target, *over target* once exceeded — it keeps counting), the current step
  and its planned time, and **Finish**. Start opens a new production run and plays step 1; every step plays its existing
  animation for exactly its **planned time from the dashboard's cycle plan** (`assets/unit/step-targets.json` — the only
  source): the animation is repeated a whole number of times at the speed that fills the planned time (step 1: one pass at
  0.84×, step 15: 14 passes at 1.01×), then the session moves on by itself (no NEXT). Pause stops the step clock, not the
  session timer. A step without a planned time is reported and never timed automatically (NEXT moves on). Finish saves
  the run through the same RunRecorder, store and dashboard as every unit (`mode: 'production'` and the session: start,
  finish, wall-clock time, target, exceeded): **completed** when the last step is reached with every step before it done,
  otherwise **incomplete** (*finished early* — never shown as completed). A reload resumes the session (its own mode only),
  the timer continuing from Start. Code: `public/js/production/ProductionSession.js`.
* **Unit Installation Training** is the former *Unit installation* (unchanged; it still times its own runs). **Parts
  Assembly is no longer offered** (no switch, never from a saved choice); its code stays only for the regression tests of
  the shared viewer features. The header no longer shows the steps / phases indicators.
* **Step 1 — caulking inspection.** After the outside orbit the camera goes inside the main body: the caulked joints read
  on *Caulking_Reference1 / 2* (filter base to both side walls and to the front panel round the front bracket foot; the
  gauge box enclosure on the front panel) are lit as orange tubes on the CAD edges at five inspection points (overview,
  left + gauge box, front + bracket, right, criteria); the joined walls stay solid, the rest is x-rayed. Criteria exactly
  as supplied: smooth and properly applied, dry, free of imperfections such as scalps or irregularities, continuous.
* **Step 15** inserts each terminal's conductors and locks that terminal **at once** (button pressed down; GND: PE screw
  tightened) — the former step 16 is merged; the step plays at **2×** (`steps[].rate`, also in AR Quick Look and the
  narration cues).
* **Step 16** (former 17): after the insert screws the **female ILME connector** (supply side) is brought up from below and
  pushed on, its two levers closed; then the WARNING label on the female half and the 230/3/60 electrical configuration
  label across both halves (*FemaleConnector_MistFit550_UnitAssembly*). The connector is a representative model built
  from the supplied TMAV hood geometry (flagged); it stays on the hood in every later step.
* **Step 19** (former 20): the plate assembly waits on the worktable in view while the unit turns, then is carried slowly
  (9 s) to the front opening and into the turned-over unit. **Step 20** (former 21) uses the **step-13 tool** (cordless
  drill, 3/8 in socket, 6 in extension) with its movement.
* **Hardware:** the 8 components developed and manufactured by AEROEX show **"Developed by AEROEX Manufacturing"**; the
  motor information sticker carries the motorized impeller's supplier and vendor P/N (provided with the motor); the
  14 clip nuts are one item (×14) in step 2 and one position on the work-area tray; the female connector is listed
  (supplier "Not provided").
* **Tapping removed:** the filter clamp bolt brackets come tapped — the tapping step is deleted (37 steps). The plan keeps
  every other planned time: step 15 = 3:30 + 3:00 = 6:30, total **43:45** within the 45:00 target.
* Tests: section [20] (`ONLY=v40`).

## 0.v32 What's new in version 3.2

**The WORK AREA rebuilt from the six bench photographs (WorkArea1 … WorkArea6), measured.** Everything else is unchanged.

* **Measured, not estimated.** The left sheet of the plywood backboard is a standard 4 ft (1.22 m) sheet: its width in the
  close-up photographs gives the scale in the plane of the board (959 px/m in WorkArea3, 909 px/m in WorkArea4); every item
  on the board is placed from there (cross-checks: a hanging bin 0.104 m, a charger 0.113 × 0.198 m, a letter sheet — within
  1 cm). The board and the top shelf are taller than in v3.0 (the coiled hose runs at ≈ 2.17 m; top beam underside 2.22 m).
* **The bench as it is.** Teardrop pallet-rack uprights with their bracing, navy beams with their MAVERICK / ARO / MIST-FIT
  / AEROEX lettering and barcode stickers, plywood bench top and backboard (grain, knots, the seam, the crate stencils), the
  painted AEROEX, "A" and MAVERICK marks, the hardboard sheet on the right of the bench, plywood end boards, the LED strip,
  dark corrugated blank stacks on the top shelf, TECHTOP motor boxes, loose motors and fan housings under the bench, the
  anti-fatigue mat, a painted block wall and a concrete floor.
* **Stations as photographed.** 13 drill / drivers standing on their batteries (the supplied drill model, without socket, in
  the photographed yellow-green), chargers, outlet and 12-outlet power bar, hand vacuum, extension cord and heat gun; the bin
  wall transcribed bin by bin (63 bins on two louvered panels and on the bench, REV D T-Bolts, Door Handles); two torque
  wrenches with extensions, the 9-piece ratcheting wrench set, screwdrivers, T-handle key, pliers and cutters, automatic
  stripper, crimper, hand riveter, snips, brushes, cut-off wheel, label rolls with their strips, the documents and the
  calendar; at the right end the face shield, respirators, file holder, boxes, alcohol and cleaning supplies, the air hose
  coming down to the cartridge gun.
* **Light and fast.** Tool models are light copies of the tutorial's (`npm run workarea:models`, 0.35 mm meshoptimizer
  target: 477 000 → 39 000 triangles); meshes that share a material are merged per object. 1.18 M → 0.18 M triangles and
  1 372 → 295 meshes; shadows, the environment reflections and full-size textures on the *High quality* profile only.
* Unchanged: stations, tools and their steps, the clip-nut tray, the overview camera (*WorkAreaPerspective*), the narration.
* Tests: section [19] (`ONLY=v32`).

## 0.v31 What's new in version 3.1

**Work-area camera and narration, all clip nuts in one step, the hardware panel on the left, and corrections to steps 16,
19 / 20 and 21.** Everything else is unchanged.

* **Clip nuts in one step (39 steps).** *Install the clip nuts* (step 2) installs all 14 before the rest of the assembly:
  8 on the base flange (from below), 4 on the impeller bracket supports (x-ray window) and 2 on the upper door flange —
  the same parts, slide-on directions and collision checks as before, one location after the other, each with its own
  view and its own sentence of the narration. Step 11 now only lowers the motor assembly over the four clip nuts; the old
  step 24 is gone, so the later steps move up by one. Hardware (one line per location, counted once), the 45-minute plan
  (step 2 = 1:15, still 45:00 in total; step 11 kept at 0:45 — to review), the clip-nut tray of the work area (by location)
  and the narration follow.
* **Hardware panel on the left** (*HardwareRelocation_Interface*): a floating panel directly below the step card,
  aligned with it, with the picture, quantity, name, size / description, supplier and vendor P/N; a tall step card scrolls
  inside so the panel keeps its room; compact rows from two lines; a strip along the bottom of the view on portrait
  tablets and phones.
* **Work area.** Opens with a glide into the *WorkAreaPerspective* camera (recovered from the screenshot); the orbit stays
  in front of the wall. Each section — overview, the six stations, the clip-nut preparation, the review — is introduced by
  the natural voice (9 new recordings, texts built from the work-area data, nothing invented), once per section, the
  previous voice stopped on a new section, the tour waiting for the voice; Pause / Replay / Mute / volume in the bar.
* **Step 16.** Terminals 1–3 keep their top view; for terminals 4–6 and the PE screw the camera glides into the
  *Connector_cameraPerspective* view (its distance is limited so the camera stays outside the back panel). Each actuator
  button is pressed over its whole stroke to its seated position with an orange push arrow — the seated position is the
  CAD pose: the supplied insert model gives the buttons no lower position (their legs bear on the wire face, checked).
* **Steps 19–20.** The wooden supports are sized from the measured underside of the bellmouth plate (0.5 mm gap) and drawn
  so they never show through the thin plate; the worktable and supports are now collision obstacles for the plate,
  bellmouth, screws and drill in step 19 and for the plate assembly's path in the turned-over unit in step 20 (all clear).
* **Step 21.** The cordless drill (6 in socket extension, generic) approaches, engages and drives the four screws it can
  reach with its chuck and bit turning, then retracts; the four under the back panel flange and the spring nut angle have
  no straight access in the CAD and are turned in by hand (flagged: a right-angle attachment is needed).
* Tests: section [18] (`ONLY=v31`), and the 40-step checks updated to 39.

## 0.v30 What's new in version 3.0

**Hardware identification and purchasing data, the clip-nut preparation, a digital work area and five corrected steps
of the unit installation.** All existing features (both tutorials, the 40 unit steps and the 69 parts steps, BOM,
exploded views, automatic camera, narration, gestures, AR, dashboard) are unchanged apart from what is listed here.

* **Hardware panel** (`js/ui/HardwareTray.js`, top right of the 3D view beside the view tools; a strip along the bottom on
  tablets and phones). For every unit step it shows the hardware the operator selects, handles or installs: a picture
  (the item's own CAD geometry rendered by `tools/render-hardware.cjs`, the label artwork for labels, or a picture marked
  *Representative image* where no model exists — sealant cartridges, cable tie, gasket tape), the name, the quantity,
  the identification (measured size), the **supplier with its ERP supplier number** and the **vendor part number**.
  More than two items switch to compact rows. It depends only on the step — loops, pause / resume, camera moves and
  3D interaction never change it; steps without hardware hide it. A card selects the item's parts in 3D (and the BOM
  data sheet shows the same purchasing data). The header collapses it to one line (remembered).
* **Step card — "Hardware & purchasing"**: one line per item (quantity, name, what it is used for, supplier #,
  vendor P/N, ERP stock number; "Not provided" where the purchasing list has nothing; Medium / Low ERP matches carry
  "ERP match to confirm"), then the tools.
* **One authoritative record per item** — `assets/unit/hardware.json`, built by `npm run unit:hardware`
  (`pipeline/unit/build_hardware.py` + the picture renderer) from `pipeline/unit/data/hardware-purchasing.csv`, the
  *Supplier match* sheet of `Mist-Fit-550_Hardware-by-Step_with-Suppliers.xlsx` (matched against Aeroex's
  `ERP__Suppliers.xlsx`, 2026-12-07). 51 items: 38 with supplier and vendor P/N, 13 *Not provided* (sheet-metal parts,
  Stage Filter 1, five labels). Nothing is guessed or completed; quantities come from the CAD and the sequence (checked:
  every fastener family adds up to its CAD count; clip nuts 14 = 8 + 4 + 2).
* **Before you start** (overview and components view of the unit installation; an unnumbered first row of the step
  list): *Work area tour* and *Prepare the clip nuts*. The preparation counts out the unit's 14 clip nuts and separates
  them by the step that installs them — 8 for step 2, 4 for step 11, 2 for step 24 — on a tray in the work area, with
  the real clip-nut geometry. It installs nothing; the steps keep their numbers and still install the clip nuts.
* **WORK AREA** (top bar; `js/workarea/WorkArea.js`, data `assets/workarea/workarea.json` from
  `pipeline/workarea/build_workarea.py`): a 3D model of the assembly bench from the six supplied photographs — bench,
  pegboard, hardware bins, the tools at their places (the tutorial's own tool models where they exist), labels and
  documents, sealing station, packaging above and motor stock below — with a guided tour: overview → six stations →
  each tool / hardware location highlighted with its name, purpose, steps and purchasing data → clip-nut preparation →
  review → *Start the unit installation*. Play / pause / resume / replay, previous / next station, overview, exit (Esc);
  orbit, zoom and click any object; *Highlight a step* marks that step's tools and hardware; a step chip opens the step.
  The assembly viewer is suspended (and the step paused) while it is open. What the photographs do not show clearly is
  marked *To confirm* (bin contents, the blue tool at the right end, label-roll artwork, the tap location, manual vs
  cordless rivet gun) — see [docs/work-area.md](docs/work-area.md).
* **Step 15 — no crimping.** *Prepare the motor leads and insert them into the insert*: cut the factory ends,
  strip **1/4 in** (half of the 0.50 in shown before; text, call-out, narration), twist the pairs, then push each bare
  conductor into its open terminal (buttons up) — no ferrules, no splices, no crimper. **Step 16** — *Lock the connector
  insert terminals*: each orange button pressed down, PE screw, tug test.
* **Step 20 — the unit is turned over first.** The whole unit is lifted, turned 180° about its front-back axis (base
  up) and set down — a rigid *carrier* of every part, effect and tool (fx `carrier`; collision-checked against the floor
  and the worktable) — while the bellmouth plate assembly waits on the worktable; only then is it lifted straight up,
  carried in through the front filter opening and lowered onto the support track.
* **Step 21 — screws from the top.** With the unit upside down the eight sheet metal screws go in from the top (views
  from above, orange rotation arrows; the supplied screwdriver cannot reach them — checked, flagged), then the unit is
  turned upright again so Stage Filter 1 slides in upright in step 22.
* **Step 25 — black silicone only.** The door gasket tape comes already applied on the filter cover (shown from the start,
  never laid); only the black silicone bead is applied.
* Narration re-recorded for steps 15, 16, 20, 21, 25. The 45-minute plan keeps its values; the five renamed steps keep
  their v2.9 planned times (to be reviewed in `assets/unit/step-targets.json`).

## 0.v29 What's new in version 2.9

Advanced interaction, production time management, dashboard and AR for the unit installation (40 steps). The existing
pipeline, sequencer, RunRecorder, DataService and WebXR / Quick Look code are extended; nothing was rebuilt.

* **Step 17 warning label.** The supplied label picture is cropped to the label itself (grey side, top and bottom
  margins removed: 440 × 230 → 400 × 215 px) and applied flat on the hood face at its real size (42.8 × 23.0 mm).
* **Sheet metal screws (steps 18, 19, 21).** Text, narration, call to action, step-card hardware (*Sheet Metal Screw*,
  *Impeller Guard Sheet Metal Screw*, *Self-Tapping Sheet Metal Screw*) and the engineering report use one term. No
  geometry changed (the CAD node names keep their identifiers).
* **Thread callouts.** Step 29: tap to **#8-32 UNC** (text, tap tool label, narration: *number 8-32 UNC*). Step 33: tap
  the gauge mounting hole to **1/4 in NPT** (*quarter inch NPT*). The tap tool labels no longer say *thread to confirm*.
  The 5 changed recordings were re-generated with the same Kokoro voice (`npm run narration`: 5 recorded, 109 unchanged).
* **✋ Open palm facing up = pause / resume.** Either hand, held about 0.6 s (debounced: a palm kept up never toggles
  twice; it fires again only after a neutral pose). The step animation stops at the exact frame, the camera holds, the
  narration pauses; the same gesture (or Resume / Space) continues from the same frame. The palm is recognised from the
  3D hand landmarks (≥ 3 extended fingers, palm normal within 40° of straight up, using the tracker's own hand label so
  the *swap* option cannot invert it); an open hand facing the camera — the neutral pose — never pauses. The Pause
  button and **Space** do the same (fallback without a camera). In the unit installation only the animation pauses: the
  production time of the run keeps counting.
* **Collapsible, smaller step card.** Title 15 px, text 12.5 px (tablet 14 / 12). A chevron collapses the card to a
  bar (step number, title, voice and Pause controls stay); the 3D view then uses the full width; the choice is
  remembered.
* **45-minute cycle plan.** `cycle_target_sec: 2700` and a planned time for every step, adding up to exactly 45:00 —
  [docs/cycle-plan-45min.md](docs/cycle-plan-45min.md) (table below). Step card: *Planned time 1:15 · plan 20:15 →
  21:30 of the 45:00 cycle* (plan only, no elapsed time in the operator view). Dashboard: durations as minutes:seconds,
  *Target cycle time 45:00*, a new **Cycle plan vs actual** panel (planned cycle, actual elapsed, remaining, schedule
  status, progress, plan / actual timeline) and a *Planned* column.
* **Delete one unit (dashboard).** *Delete unit* next to the unit selector removes the **selected** unit only, after a
  confirmation that names it and says it cannot be undone (Cancel has the focus; Escape cancels; no bulk delete). Uses
  the existing persistence (this device's IndexedDB, or `DELETE /api/assemblies/:id`); counts, KPIs and charts are
  recalculated; a failure removes nothing and says so. A deleted run still being timed in the assembly view stops there
  at once (BroadcastChannel) and is never saved again.
* **Every unit step in AR.** Android (WebXR): tap to place at 1:1, 1:2 / 1:4 or pinch, rotate, move, re-place; the AR
  panel shows step N / 40, the title, the instruction, components / tools and the planned time; PREVIOUS / NEXT,
  **Replay**, **Pause / Resume**, mute; tracking-lost and system-ended sessions are explained. iPhone / iPad (Safari has
  no WebXR): **AR Quick Look per position** — a USDZ generated on the device with the step's own motion (parts, tools,
  effects) sampled from the same tracks, looping on the floor at 1:1. See [§ 7](#7-augmented-reality).

**45-minute allocation by phase** (per step: [docs/cycle-plan-45min.md](docs/cycle-plan-45min.md)):

| Phase | Steps | Planned | Share |
|---|---|---|---|
| 1 · Main body preparation | 1 | 1:15 | 2.8 % |
| 2 · Base hardware and cable entry | 2–4 | 2:30 | 5.6 % |
| 3 · Motor, impeller and motor cable | 5–17 | 16:30 | 36.7 % |
| 4 · Impeller protection and bellmouth | 18–21 | 5:15 | 11.7 % |
| 5 · Mechanical filters and filter cover | 22–26 | 5:45 | 12.8 % |
| 6 · Exterior identification and filter clamping | 27–31 | 5:45 | 12.8 % |
| 7 · Cable and pressure gauge | 32–35 | 3:30 | 7.8 % |
| 8 · Fibre bed filter and electrical verification | 36–38 | 3:00 | 6.7 % |
| 9 · Final check and storage | 39–40 | 1:30 | 3.3 % |
| **Total** | **40** | **45:00** | **100 %** |

| Collapsed step card (full-width 3D view) | Dashboard: cycle plan vs actual (test records) |
|---|---|
| ![Collapsed](docs/screenshots/68-v29-step-card-collapsed.png) | ![Plan](docs/screenshots/69-v29-cycle-plan.png) |

| Delete unit confirmation | ✋ palm up: animation paused |
|---|---|
| ![Delete](docs/screenshots/70-v29-delete-unit.png) | ![Pause](docs/screenshots/71-v29-palm-pause.png) |

## 0.v28 What's new in version 2.8

Production-oriented update of the unit installation (40 steps), its gestures and the dashboard. Nothing was rebuilt:
the same RunRecorder, central navigation, MediaPipe pipeline and dashboard are extended. Details: [§ 11](#11-assembly--performance-dashboard),
[Gesture recognition](#gesture-recognition--how-it-works).

* **Background timing, green dot only.** The run indicator in the header is a dot: grey = no run timed, **green** = the
  assembly is being timed, green ring with a tick = the run was completed and saved (until the next one starts). No
  elapsed time, clock, minutes or seconds appear anywhere in the assembly view; the recorder keeps measuring every step
  in the background exactly as in v2.7 (visible, active time; idle and rapid-navigation rules unchanged). Replaying the
  current step (Replay, P, ☝) is no longer counted as a new visit, and a hand seen by gesture tracking counts as
  operator activity (hands-free work is not idle).
* **Step 40 → Assembly Run window → confirm → save → restart.** Step 40 is the last step of the unit installation (the
  69-step parts assembly is a separate tutorial, unchanged and not timed). On step 40, NEXT becomes **FINISH RUN**;
  it, the → key or a thumbs up (either hand) opens the existing run window in *finish* mode: serial number, steps
  completed / pending, **Confirm completion** (a click — a gesture can never confirm). The completed record must be
  stored before anything else happens (a failed save keeps the run in progress with *Retry*; double clicks and repeated
  gestures save one record). Then the workflow returns to its starting position (overview, same reset as Restart) and
  the window offers **Start next unit**; the next run gets a new id when step 1 is shown. History is never touched.
* **Gestures with either hand.** 👍 thumbs up = next, 👎 thumbs down = previous, and new **☝ index finger up = replay the
  current step animation** — with the left or the right hand (the classifier is symmetric; handedness is only shown).
  Both hands showing the same gesture = one action; two different gestures at once = nothing; holding a gesture never
  repeats it; a hand leaving the picture re-arms like a neutral pose. ☝ needs a deliberate 0.4 s hold.
* **Gestures in the camera overlay.** The overlay's own camera stream is analysed (no second camera, no conflict): the
  hand skeleton is drawn on the camera picture, under the 3D model, with the same toasts (*NEXT STEP ACTIVATED · left
  hand*). Gestures return to their own camera when the overlay closes. WebXR AR gives the page no camera picture:
  gestures pause there and resume afterwards (unchanged).
* **Cleaner dashboard footer.** *Targets: … (assets/unit/step-targets.json)* and *Step time: …* are no longer shown
  (still logged to the browser console for developers).
* **Dashboard in minutes.** Every duration (KPIs, table, axes, tooltips, data tables) is shown in minutes with one
  decimal (`seconds / 60`); seconds stay the unit of the records, the calculations and the API.
* **Target cycle time 3 h.** `cycle_target_sec: 10800` in `assets/unit/step-targets.json` (one central value) is the
  overall target of every run: *Target cycle time 180.0 min*, last build ± variance, TOTAL row. It is never split over
  the steps; step targets stay per step (none approved yet).
* **Bottleneck = the longest step.** The completed step with the highest actual duration (ties → lower step number),
  with its minutes and — where a step target exists — target, variance and %. *Insufficient Data* without a completed
  step.
* **New charts.** *Step duration by unit* (grouped bars: one group per step in workflow order, one bar per unit, unit
  legend with stable colours, up to 8 units, step view by phase, horizontal scroll, dashed step targets) replaces
  *Build duration by date & timestamp*. *Units developed vs time per unit* (two plots on one date axis — minutes per
  unit with the 180-min target line above, units completed per day below; days without production kept) replaces
  *Step time trend across runs*. A dual-axis chart was deliberately not used: two y-scales on one plot invent
  correlations (dataviz rule), so each measure has its own axis.

| Assembly Run window on step 40 (green dot in the header) | Dashboard v2 (test records in a test browser — not shipped data) |
|---|---|
| ![Finish](docs/screenshots/65-v28-finish-run.png) | ![Dashboard](docs/screenshots/66-v28-dashboard.png) |

| Gestures over the camera overlay (fake camera and scripted hands in the test browser) |
|---|
| ![Overlay gestures](docs/screenshots/67-v28-overlay-gestures.png) |

## 0.v27 What's new in version 2.7

**Assembly & Performance Dashboard** (`dashboard.html`, header button *Dashboard*) and **assembly run timing** for the
unit installation (40 steps). Full description, data model, API contract and limitations: [§ 11](#11-assembly--performance-dashboard).

* **Run timing.** A run starts automatically when step 1 of the unit installation is shown and ends only with
  **Complete run** (header chip → run panel, with the unit serial number). Each step's time is the visible, active
  time on it (idle over 5 min and hidden-page time are left out); animation loops never count. Runs are recorded on
  the device (IndexedDB) and, when an API base URL is configured, sent to the assembly API.
* **Dashboard.** Unit selector, date and history range; four KPI cards (last build time ± variance, target cycle time,
  bottleneck step, units built on the date); the active run / post-assembly summary table (every workflow step,
  target, actual, variance, status, TOTAL row); *Build duration by date & timestamp* (stacked bars, one segment per
  step, click a bar to select its run) and *Step time trend across runs* (lines with dashed targets), both with
  interactive legends, tooltips and data-table twins. Loading, empty and error states; desktop, laptop and tablet.
* **No invented data.** No backend existed: the dashboard reads the runs recorded on the device, or a backend that
  implements the documented API. No target times exist yet: `assets/unit/step-targets.json` is empty, so targets,
  variances and bottlenecks show *Not set* / *No target* / *Insufficient Data* until engineering fills it in.

| Dashboard (test runs and test targets in a test browser — not shipped data) | Run panel in the assembly view |
|---|---|
| ![Dashboard](docs/screenshots/62-v27-dashboard.png) | ![Run panel](docs/screenshots/64-v27-run-panel.png) |

| Charts: stacked step times per run, step trend with targets (test data) |
|---|
| ![Charts](docs/screenshots/63-v27-dashboard-charts.png) |

## 0.v26 What's new in version 2.6

Targeted inspection and assembly improvements of the **unit installation** tutorial. **40 steps in 9 phases,
231 components** (228 fitted, 3 packed separately). Details:
[docs/unit-tutorial.md § v2.6](docs/unit-tutorial.md#v26--targeted-inspection-and-assembly-improvements).

* **Step 1 — inspection orbit.** The camera glides round the main body and stops at each face (side, back, other
  side, front) while the voice says what to check there. The face's **bends** (found in the CAD sheet metal) are
  traced in orange and its **rivets** are ringed and highlighted; all 38 rivets are covered once. 28.6 s.
* **Step 18 — impeller guard.** The guard is lowered onto its four corner tabs and aligned, then **four machine
  screws** (the bellmouth screw model, added to the CAD at the guard's corner holes) are started by hand and
  tightened one by one with the drill and the rotation arrow.
* **Step 16 — terminals 4, 5 and 6** are wired in one steady view after the *perspectiveElectricalConnector*
  reference; their numbers face that view.
* **Step 17 — connector labels.** Each label stays in view until the voice has said what it says (WARNING: high
  voltage, do not disconnect the plug while the machine is on; voltage label: prewired for 230/3/60).
* **Electrical verification.** The step label stays anchored on screen while the impeller spins.
* **Step list.** A short call to action under every step title (for example *Install the impeller guard and secure
  it with four machine screws.*), then the hardware and tools as before.
* **Voice in step with the picture.** Narration cues: the recording's pause before a sentence is lengthened so the
  sentence starts as its view arrives (steps 1 and 17).

| Step 1 — inspection (bends and rivets of the face in view) | Step 18 — guard screws with the drill | Step 16 — reference view, terminals 4–6 |
|---|---|---|
| ![Inspection](docs/screenshots/56-v26-inspection.png) | ![Guard screws](docs/screenshots/57-v26-guard-screws.png) | ![Step 16](docs/screenshots/61-v26-step16-reference.png) |

| Step 17 — label held while it is read | Electrical verification — anchored label | Step list — calls to action |
|---|---|---|
| ![Label](docs/screenshots/59-v26-sticker-hold.png) | ![Label anchored](docs/screenshots/58-v26-label-anchored.png) | ![Actions](docs/screenshots/60-v26-step-actions.png) |

## 0.v25 What's new in version 2.5

Targeted improvements of the **unit installation** tutorial. **40 steps in 9 phases, 227 components** (224 fitted,
3 packed separately). Details: [docs/unit-tutorial.md § v2.5](docs/unit-tutorial.md#v25--targeted-assembly-improvements);
open engineering items: [docs/unit-engineering-report.md](docs/unit-engineering-report.md).

* **Tools and wiring.** The marker is orange like the other tools. Step 15: the green GND lead keeps its insulation
  until the cutter / stripper strips it; every ferrule is an **insulated ferrule** — blue collar on the wire-entry
  half, metal sleeve (crimped) on the other (engineering example photograph). Step 16: the terminal numbers appear
  **one at a time** — number, conductor in, orange button pressed (lock), next terminal.
* **Step 17.** The screws are tightened in the reference view (from below the insert, *CameraViewStep17*), then the
  camera turns to each hood face as its label goes on.
* **Step 19.** The six bellmouth screws are the **machine screw model of step 21** (CAD merge: the hex flange bolts are
  replaced), driven with the drill bit. **Step 28.** Rivet gun turned 90° to the right so the rivets stay in view.
* **Step 32.** Cable coil re-laid after the *ZipTieLocation* photograph: cable tie 1 closes round the three passes at
  the junction below the L-connector, tie 2 round both turns at the lower right; no pass goes through another.
* **Gauge.** Step 35 applies the **level sticker** (white / green / red band measured on *StickerLevel_Gaudge*); a
  pointer is added (not in the CAD gauge). In the electrical test the pointer rises into the **green band** and
  fluctuates slightly while the motor keeps running.
* **End of the workflow.** Fibre Bed Filter installed **before** the electrical test, **removed** again afterwards
  (onto the worktable); the filter clamp and knobs are not fitted (packed with the filter, as in the storage
  photograph); final check; **new step 40**: the unit is carried onto the workshop storage rack next to five more
  finished units (*StorageMistFit*).

| Step 15 — insulated ferrules | Step 16 — one terminal at a time | Step 17 — reference view |
|---|---|---|
| ![Ferrules](docs/screenshots/47-v25-ferrules.png) | ![Terminal](docs/screenshots/48-v25-terminal-number.png) | ![Step 17](docs/screenshots/49-v25-step17-view.png) |

| Step 32 — cable ties round the cable | Step 35 — level sticker | Step 37 — needle in the green band |
|---|---|---|
| ![Ties](docs/screenshots/50-v25-cable-ties.png) | ![Level](docs/screenshots/51-v25-level-sticker.png) | ![Gauge](docs/screenshots/52-v25-gauge-green.png) |

| Step 38 — Fibre Bed Filter removed | Step 40 — workshop storage | Marker |
|---|---|---|
| ![FBF](docs/screenshots/53-v25-fbf-removed.png) | ![Storage](docs/screenshots/54-v25-storage.png) | ![Marker](docs/screenshots/55-v25-marker.png) |

## 0.v24 What's new in version 2.4

Complete assembly workflow improvements of the **unit installation** tutorial. **39 steps in 9 phases, 227
components, natural voice.** Details: [docs/unit-tutorial.md § v2.4](docs/unit-tutorial.md#v24--complete-assembly-workflow-improvements);
open engineering items: [docs/unit-engineering-report.md](docs/unit-engineering-report.md).

* **Natural voice in the unit tutorial.** Every position (overview, components, 39 steps) is narrated with the same
  pre-recorded Kokoro voice (*Heart*) as the parts tutorial — 41 new recordings; the browser voice is only the fallback.
* **Automatic restart.** After the final step has played (and its narration has finished) the tutorial returns to
  its start by itself (`CONFIG.animation.autoRestart`).
* **New CAD.** ILME TMAV 06 L25 hood with M20 cable gland (supplied `TMAV-06-L25_M20-Gland_Assembly.stp`, replaces
  the approximate hood); CSHM 06 insert with its six orange SQUICH actuator buttons as separate parts
  (`Electrical_Connector_cshm_06.step`); data tag riveted with two rivets. The six bellmouth nuts and the two back
  panel screws under the data tag are removed (CAD discrepancies, flagged).
* **Cable end (steps 14–17).** Hood slid on; jacket cut back **1.5 in** (orange dimension); factory ends cut and
  **1/2 in** stripped with a generic cutter / stripper (labelled *not supplied*), pairs twisted, ferrules and splices
  crimped — one step; insert wired from a top view with the **terminal numbers 1–6 and PE** at the positions of
  the wiring drawing, each orange button pressed down after its conductor, GND clamped with the supplied
  **screwdriver**; hood slid over the insert and its four screws tightened with the screwdriver; WARNING and
  230/3/60 connector labels on the hood.
* **Mechanical fixes.** Step 3 seen from the side; all four tightening marks point outward; bellmouth fastened with
  **six machine screws** (drill on each screw axis + orange arrow, no nuts); plate assembly lifted off the worktable
  before it is turned over; stage filter label dimensions stay until the filter is in; door silicone runs outside
  the door frame; cable and connector move together when the cable is coiled.
* **Gauge check** before the electrical test (look icon); the gauge-box rivet step is removed (rivets come
  pre-installed with the main body).
* **Concise texts** in inch fractions (1/4 in, 3/8 in, 1/2 in, 1.5 in); metric only where the size is not an inch size.

| Step 3 — L-connector from the side | Step 8 — marks outward | Step 14 — jacket cut back 1.5 in |
|---|---|---|
| ![Lateral](docs/screenshots/35-v24-lconnector-side.png) | ![Marks](docs/screenshots/36-v24-marks-outward.png) | ![Jacket](docs/screenshots/37-v24-jacket-1-5in.png) |

| Step 15 — cut and strip | Step 16 — terminal numbers, buttons | Step 17 — hood screws, screwdriver |
|---|---|---|
| ![Strip](docs/screenshots/38-v24-cut-strip.png) | ![Pins](docs/screenshots/39-v24-pin-numbers.png) | ![Hood](docs/screenshots/40-v24-hood-screwdriver.png) |

| Step 19 — six machine screws, drill | Step 20 — lifted before turning | Step 25 — silicone outside the frame |
|---|---|---|
| ![Bellmouth](docs/screenshots/41-v24-bellmouth-drill.png) | ![Lift](docs/screenshots/42-v24-plate-lift.png) | ![Door](docs/screenshots/43-v24-door-bead.png) |

| Step 28 — data tag riveted | Step 32 — cable and connector coiled | Step 35 — gauge check |
|---|---|---|
| ![Tag](docs/screenshots/44-v24-data-tag-rivets.png) | ![Coil](docs/screenshots/45-v24-cable-coil.png) | ![Gauge](docs/screenshots/46-v24-gauge-check.png) |

## 0.v23 What's new in version 2.3

An engineering refinement of the **unit installation** (main-unit assembly) process. **40 steps in 9 phases, 225
components.** Details: [docs/unit-tutorial.md § v2.3](docs/unit-tutorial.md#v23--main-unit-assembly-refinement);
open engineering items: [docs/unit-engineering-report.md](docs/unit-engineering-report.md).

* **Clip nuts.** Every clip-nut step ends with the check *fully seated, aligned with the hole, firmly holding its
  position*. Clip Nut and Clip Nut (1) come with the main body (shown from step 1, not animated).
* **L-connector.** Black; supplied with its O-ring and sealing nut fitted (no O-ring operation). HT200 is wound onto
  its **thread** with the caulking gun before it goes through the hole.
* **Motorized impeller on a worktable.** The motor + impeller (manufacturer sub-assembly) stands on a worktable beside
  the unit; Motor Mounting Bracket-1 is fitted onto it there. Each bolt is tightened with a **torque wrench** to the
  *approved torque specification* (no value invented), then marked; the yellow **rotation-arrow sticker** goes on
  the bracket and the motor cable is **tied to the bracket tab**. The assembly is then lifted into the unit.
* **Cable before the bracket.** The cable is routed through the L-connector *before* the bracket is fastened.
* **Cable preparation in the correct order.** Nine leads inside a black outer jacket: connector hood threaded on →
  jacket stripped → leads stripped (**0.50 in min**, orange dimension) → winding pairs twisted → ferrules and splices
  crimped → insert wired (step label beside the model) → hood fitted over the insert.
* **Bellmouth.** *Machine screws*; the bellmouth is fitted to its mounting plate on the worktable first, then the
  plate assembly goes into the unit.
* **Filters and door.** A soft highlight keeps the filter part-number labels readable. Door gasket: **rubber tape**
  (1 in × .187 in) first, then black silicone along its inner edge and over the joints.
* **Brackets, back panel, cable, gauge.** Filter clamp bolt brackets tapped on the worktable, then fitted. Back
  panel: data tag (serial number left blank), motor information, WARNING and CAUTION labels from the photographs.
  Cable coiled on the back panel and secured with **two cable ties**. Gauge hole tapped, gauge installed before the
  electrical verification.
* **Electrical verification.** A *listen* check with an icon: smooth rotation, no abnormal friction or rubbing noise.
* **Pending.** The connector lock is not animated: the separate-body connector model was not supplied. The connector
  hood is an approximate model (flagged).

| Motorized impeller on the worktable, torque wrench | Rotation-arrow sticker | Cable tie on the bracket tab |
|---|---|---|
| ![Torque](docs/screenshots/23-v23-torque-wrench.png) | ![Arrow](docs/screenshots/24-v23-arrow-sticker.png) | ![Tie](docs/screenshots/25-v23-tab-tie.png) |

| Leads stripped, 0.50 in min | Insert wired (label beside the model) | Hood over the insert |
|---|---|---|
| ![Strip](docs/screenshots/26-v23-strip.png) | ![Insert](docs/screenshots/27-v23-insert.png) | ![Hood](docs/screenshots/28-v23-hood.png) |

| Bellmouth on its plate (worktable) | Gasket tape, then silicone | Back-panel labels |
|---|---|---|
| ![Bellmouth](docs/screenshots/29-v23-bellmouth-plate.png) | ![Tape](docs/screenshots/30-v23-gasket-tape.png) | ![Labels](docs/screenshots/31-v23-back-labels.png) |

| Cable coiled, two cable ties | Brackets tapped on the worktable | Listen check |
|---|---|---|
| ![Coil](docs/screenshots/32-v23-cable-coil.png) | ![Tap](docs/screenshots/33-v23-bracket-tap.png) | ![Listen](docs/screenshots/34-v23-listen-check.png) |

## 0.0 What's new in version 2.2

A precision update of the **unit installation** (main-unit assembly) process, built on the v2.1 techniques.
33 steps in 9 phases. Details: [docs/unit-tutorial.md § v2.2](docs/unit-tutorial.md#v22--main-unit-assembly-process-update);
open engineering items: [docs/unit-engineering-report.md](docs/unit-engineering-report.md).

* **New CAD revision.** `MF-550-210-B_GROUPED_ASSEMBLY_03`: the cable strain relief is replaced by the L-connector
  (NPTA12 body with seal, O-ring, sealing nut, locknut). The supplied **CSHM 06 connector insert** is integrated as
  its own part (its position is not in the CAD: assumed below the L-connector, flagged).
* **Cable entry.** HT200 sealant (grey) instead of silicone; the locknut inside is tightened with the supplied
  ratchet and deep socket.
* **Motor on its bracket first.** The motor, lock washers, bolts and impeller are assembled, tightened and marked on
  the bench, then lowered into the unit; all four bracket bolts are driven by the drill (with an extension) and the
  orange rotation arrow.
* **Motor leads and connector (230/3/60).** Nine 22 AWG leads routed through the L-connector. With the supplied
  crimper: ferrules on GND and the two white leads, and one splice on each winding pair (Black + Grey, Red + Blue,
  Orange + Brown). Everything is pushed into the insert: pairs to 1 / 2 / 3, white leads to 5 / 6, GND to PE,
  terminal 4 empty. The insert engages in its seat in Phase 7.
* **Filters and door.** Part-number labels on both stage filters, extracted from the supplied photograph (attached
  in every view); all four door clip nuts; the door gasket is a bead of black silicone laid with the supplied caulking
  gun; *Bonded Sealed Washer*; the door stands clear of the filters in the components view.
* **Clamp brackets.** Screw holes tapped with the drill and the (resized) supplied tap; clamp bolt heads held with
  the wrench while the drill drives the nuts.
* **Decals.** Orange dimension call-outs in inches from the top reference point (photo-measured values, flagged).
* **Verification.** Impeller rotation arrow (counter-clockwise from above: backward-curved wheel) plus a separate
  blue airflow indicator along the real air path: up through the stage filters and the inlet bellmouth into the
  eye, radially out of the wheel, then up around the motor through the impeller guard.
* **Fibre Bed Filter** replaces "HEPA filter" everywhere; the gauge is tightened with the wrench before its box cover.
* **Removed operations.** Back panel screws and the back / filter-base / leg rivets come with the main body (visible
  from step 1).

| Motor on its bracket (bench) | Crimping ferrules and splices | Connector engagement |
|---|---|---|
| ![Bench](docs/screenshots/13-v22-bench-motor.png) | ![Crimp](docs/screenshots/14-v22-crimp.png) | ![Connector](docs/screenshots/15-v22-connector.png) |

| Door gasket + silicone | Decal dimensions (inches) | Rotation + upward airflow |
|---|---|---|
| ![Gasket](docs/screenshots/16-v22-gasket.png) | ![Dims](docs/screenshots/17-v22-decal-dims.png) | ![Airflow](docs/screenshots/18-v22-airflow.png) |

| Tapping the bracket holes | Wrench holds the bolt, drill drives the nut | Gauge tightened through the box side |
|---|---|---|
| ![Tap](docs/screenshots/19-v22-tapping.png) | ![Hold](docs/screenshots/20-v22-wrench-hold.png) | ![Gauge](docs/screenshots/21-v22-gauge-wrench.png) |

Components view: the access door stands in front of and above the filter modules, whose labels stay attached.

![Components](docs/screenshots/22-v22-components.png)

## 0. What's new in version 2.1

A refinement of the v2.0 unit installation tutorial. It is built on the same architecture; nothing was removed.
Details: [docs/unit-tutorial.md § v2.1](docs/unit-tutorial.md#v21--camera-mechanical-accuracy-and-sequence-refinements).

* **Camera that follows the operation.** Every step has its own camera plan, computed from the CAD and stored
  in the step data. Each operation's shots go:
  1. an overview of the components and where they go;
  2. the approach;
  3. a close-up of every fastener with its tool;
  4. a wider result view.

  Each direction is checked so that nothing hides the working point (installed parts and the tool body) and
  the camera never sits inside geometry. The zoom follows the operation: about 6 cm framing for small
  fasteners, 12 cm for tools and brackets, the whole module for filters. Moving the view yourself pauses it;
  **Refocus** (`C`) resumes it.
* **Collision-free motions.** Every clip-nut slide, every component path and every tool path is collision-checked
  against the main body's real parts, not a bounding box, so openings stay open.
  * **Clip nuts.** The eight base clip nuts now rise straight up from below, seen from underneath.
  * **Tools.** Drill and rivet gun choose a roll that keeps the whole retract clear, and hop between
    fasteners around the unit, not through it.
  * **Wrench.** Its full stroke is checked.
  * **Residual items.** Two CAD issues remain: two screws whose hole is not modelled. They are listed in the
    [engineering report](docs/unit-engineering-report.md).
* **Phase 3 reordered.** The motor mounting bracket comes first (positioned, fastened, lock washers).
  * The impeller and drive motor then rise from below into it.
  * Motor bolts, tightening and marks follow, because the bolts thread into the motor.
* **Pre-installed rivets.** The ten back-panel rivets — Closed-End Rivet (22), (23), (35), (24), (39), (37), (26),
  (27), (25), (36) — come with the main body: shown from step 1, kept in the BOM, never animated. The rivet gun
  is still used for the other 34 rivets.
* **Drill.** The drill no longer rotates. It travels to each bolt and engages. An **orange curved arrow**
  around the fastener axis shows the clockwise tightening, only while the bolt turns.
* **Rivet gun.** Orange housing, dark rubber grip and guard, satin steel nose; original geometry, no textures to
  download.
* **Exploded views ×2.**
  * **Parts tutorial.** `explodeScale` goes from 3 to 6; the 17 longest of 208 vectors are soft-capped so the
    kit stays in view.
  * **Unit components view.** Offsets are doubled, capped at 0.75 m.
* **No yellow warnings.** Open engineering items are no longer shown as warning notes or badges on the operator
  card; they stay in the [engineering report](docs/unit-engineering-report.md). Safety instructions remain in
  the step text, and status colours are neutral.

| Base clip nuts from below | Drill + rotation arrow | Rivet gun materials | Exploded view ×2 |
|---|---|---|---|
| ![Nuts](docs/screenshots/09-v21-base-nuts.png) | ![Arrow](docs/screenshots/10-v21-drill-arrow.png) | ![Rivet](docs/screenshots/11-v21-rivet-gun.png) | ![Exploded](docs/screenshots/12-v21-exploded.png) |

## 0.00 What's new in version 2.0

A second tutorial, **Unit installation**, shows how the complete Mist-Fit 550 is installed. It starts from the
assembled and painted main body and runs 32 steps in 9 phases. It is built from the grouped CAD assembly
`MF-550-210-B_GROUPED_ASSEMBLY`.

* **Components.** Every component and fastener is brought in along a collision-checked path and seated exactly
  at its CAD position. Stage Filter 1, Stage Filter 2 and the HEPA filter are installed as independent modules.
* **Supplied tools.** The tools perform the operations: the drill with a socket sized to each measured hex, the
  rivet gun with pulled mandrels, the caulking dispenser laying a silicone bead, the marker drawing tightening
  marks, and the adjustable wrench.
* **Decals.** The front-panel decals come from the reference photograph.
* **Hardware specifications.** Every hardware line shows the size measured from the CAD and its verification
  status. Everything the supplied data does not specify is flagged for engineering confirmation:
  [docs/unit-engineering-report.md](docs/unit-engineering-report.md).
* **Interface.** Larger 3D view with a collapsible side panel. The new tutorial opens on its **Steps**.
* **Gestures.** Faster, smoothed gesture recognition: about 0.25 s instead of 0.33–0.63 s.

The original 69-step **Parts assembly** stays available from the header switch (or `?tutorial=parts`).
Implementation, architecture, tests and limitations: [docs/unit-tutorial.md](docs/unit-tutorial.md).

| Unit overview | Drill + resized socket | Rivet gun |
|---|---|---|
| ![Unit](docs/screenshots/06-unit-overview.png) | ![Drill](docs/screenshots/07-unit-drill-socket.png) | ![Rivet](docs/screenshots/08-unit-rivet-gun.png) |

## 0.0 What's new in version 1.5

Version 1.5 makes the same application run efficiently on a **Raspberry Pi 5** (primary target) and
a **Raspberry Pi 4** (reduced quality) with Chromium, without removing any function: every
component keeps its name, BOM row, selection, highlight and exploded-view animation. Deployment,
Chromium GPU checks and kiosk set-up: **[docs/raspberry-pi.md](docs/raspberry-pi.md)**. Audit,
bottlenecks and before/after measurements: **[docs/performance-audit.md](docs/performance-audit.md)**.

| Change | What it does |
|---|---|
| **Performance profiles** | *High quality* (desktop), *Balanced* (Pi 5), *Low performance* (Pi 4), chosen automatically from the WebGL renderer (V3D 7 → Balanced, V3D 4 or software rendering → Low) or under **Help → Display quality** / `?profile=`. A profile sets the model detail, resolution, MSAA, frame cap, CAD edges, camera resolution and gesture analysis rate (`public/js/perf/Profiles.js`). `?profile=legacy` reproduces version 1.4 for before/after comparisons on the same device. |
| **Lighter models** | `tools/optimize-model.mjs` simplifies each mesh to a fixed absolute error target (meshoptimizer): **0.2 mm** → 95 k triangles (−80 %), **0.45 mm** → 69 k (−85 %), from 469 k; measured, component bounding boxes move by at most 0.15 / 0.54 mm. Node tree, names, BOM ids (`nid`), transforms, hierarchy, instancing and materials are verified identical; every remaining vertex is an original CAD vertex. Renders differ from the full model on ≤ 0.03 % (Balanced) / ≤ 0.24 % (Low) of pixels. |
| **On-demand rendering** | A frame is drawn only when the camera, a component, a highlight, the floor lift or the viewport changed. A still view draws nothing; the looping step animation draws only while parts move (53 % of frames). |
| **Frame cap** | 30 fps on Balanced / Low: an even cadence on a 60 Hz display and CPU time left for the browser, the BOM and hand tracking. |
| **Precomputed camera plans** | The automatic camera's 60-direction sight-line analysis per step ran on the device (7.7 s of main-thread work, up to 33 ms per frame, after every load). It is now computed once (`tools/precompute-camera.cjs` → `assets/model/camera-plans.json`, 39 kB) and looked up; same views as before (tested), with a fingerprint check and the runtime planner as fallback. |
| **Less work per frame** | Only moved components recompute transforms; the floor lift comes from bounds measured once instead of two bounding-box passes over the model per frame; callouts are re-projected only when a frame is drawn; the camera controller no longer allocates per frame. |
| **Start-up** | CAD edges are built in idle slices (and only for the profile's scope) instead of one blocking pass; the hidden loader and its endless spinner leave the page. |
| **Hand tracking in a Web Worker** | MediaPipe inference runs off the main thread (main-thread cost per analysed frame 46 ms → 2 ms in the same test); at most one frame in flight; analysis rate per profile (15 / 12 / 8 Hz). Falls back to the main thread automatically. |
| **Camera** | Camera-overlay resolution and frame rate per profile (1280 × 720 @ 30 → 640 × 480 @ 24 on a Pi 4). |
| **Monitoring** | Development dashboard (**Ctrl + Shift + P** or `?perf=1`, hidden otherwise): frame rate, frame time, draw calls, triangles, meshes, JS heap, camera / gesture rates and costs, model load time, long tasks, WebGL renderer and whether it is hardware accelerated. Software rendering is also announced to the user. |
| **On-device benchmark** | `?bench` runs a scripted real-time sequence and reports per phase the drawn frame rate, frame-time percentiles, stalls and long tasks (copy / download as JSON). Run it with `&profile=legacy` and `&profile=balanced` on the Pi for a before/after comparison. |

Measured in headless Chromium (x86 server; method and full tables in the audit — not Raspberry Pi
numbers):

| | v1.4 | v1.5 Balanced | v1.5 Low |
|---|---|---|---|
| Triangles per frame | 468,766 | 94,748 | 69,080 |
| Draw calls per frame | 455 | 281 | 228 |
| Software-rasterised frame (GPU-load proxy) | 1,123 ms | 343 ms | 84 ms |
| Camera planning after load (main thread) | 7,724 ms | 14 ms | 30 ms |
| Long tasks during start-up (total / longest) | 764 / 425 ms | 365 / 155 ms | 421 / 146 ms |
| Frames drawn while the view is still | 100 % | 0 % | 0 % |
| Frames drawn during the step loop | 100 % | 53 % | 53 % |
| Hand tracking on the main thread per analysed frame | 46 ms | 2 ms | 3 ms |

```bash
npm run model:tiers     # regenerate the Balanced / Low models after the GLB changed
npm run camera:plans    # regenerate the camera plans after the model / camera settings changed
```

---

## 0.1 What's new in version 1.4

| Feature | Behaviour |
|---|---|
| **Natural voice** | Every position (overview, parts kit, 69 steps, completion) is narrated by a **neural text-to-speech voice**: *Heart*, US English, from the open **Kokoro-82M** model. The 72 recordings are pre-generated MP3 files (7.7 min, 2.8 MB) served by GitHub Pages, so there are no API keys and no speech service at runtime. |
| **Spoken script** | The voice no longer reads the card's title *and* instruction (which say the same thing twice). It says the operation once, phrased to be heard (`public/js/audio/spokenScript.js`), e.g. *"Step 35. Fit the first of three perforated filter baffles to the filter frame half sub-assembly."* Component, quantity, target, direction and repeat notes come from the same step facts as the card (`ui/text.js stepFacts`), and the tests check that both match for all 69 steps. Nothing is invented: no torques, tools or safety statements. |
| **Pronunciation** | A separate pronunciation layer keeps the on-screen names untouched. Spoken aliases (`SPOKEN_ALIASES`, e.g. *Mist-Fit 550* → "Mist-Fit five fifty") and an IPA lexicon for the natural voice (`tools/narration/lexicon.json`: *Mist-Fit*, *bellmouth*, *enclosure*). |
| **Synchronisation** | Unchanged contract: the narration starts when you enter a step, stops at once when you leave it, plays once per step (the looping animation never restarts it) and never advances the step. Buttons, keys, AR overlay and gestures share the same navigation path. Rapid navigation can never play an outdated recording: each start carries a token, and late downloads are aborted or dropped. |
| **Controls** | Play / Pause / **Resume from the same point**, Replay, Mute (`M`, remembered). Under ⚙: voice (natural voice, or one of the browser's voices; remembered — a browser voice picked before v1.4 is not carried over, so returning visitors hear the natural voice), **speed** 0.8–1.25× (pitch kept, applied live) and **volume** (remembered; on iPhone/iPad the hardware buttons control it). |
| **Performance** | One audio element for the session. The current recording (~40 kB) is fetched into memory first, then the **next step's recording is preloaded** in the background at low priority. At most 10 recordings are kept in memory. The manifest is fetched once. |
| **Fallback** | If a recording is missing, the network fails, the browser can't play MP3 or a recording is out of date, the browser's own voice (Web Speech API) reads the same script and a one-line notice explains why. Without either voice, a notice says so and the written instructions remain. Nothing in the 3D view, AR, gestures or navigation depends on the voice. |
| **AEROEX branding** | The supplied AEROEX symbol now appears in the header (before **Mist-Fit 550**, which stays the product name), on the loading screen, and as the favicon / home-screen icon. The original files are kept unchanged in `public/assets/brand/original/`. |

### Text-to-speech provider evaluation

The narration needs about 6,000 characters (72 positions), so any provider's free tier would cover it. The deciding factors were quality, pronunciation control, licensing and the static-hosting constraint.

| | Google Cloud TTS (Chirp 3: HD) | Azure AI Speech (neural / HD) | ElevenLabs | **Kokoro-82M (chosen)** |
|---|---|---|---|---|
| Naturalness | Very high, conversational | High | Very high | High (top-ranked open model) |
| Pronunciation control | IPA / X-SAMPA, speed, pause markup | Full SSML + lexicons | Pronunciation dictionaries | Inline IPA per word (misaki G2P) |
| Cost for this script | Free tier (1 M chars / month); **billing account required** | Free tier (0.5 M chars / month) | Commercial use from **$5 / month** | Free |
| Commercial licence | Yes | Yes | Paid plans only | **Apache-2.0** |
| Account / credentials | Google Cloud project + key | Azure subscription + key | Account + key | **None** |
| GitHub Pages | Pre-generated audio | Pre-generated audio | Pre-generated audio | Pre-generated audio |

**Decision:** Kokoro-82M, voice *Heart* (`af_heart`), US English. Samples of four Kokoro voices were compared, and *Heart* was chosen for its warm, clear, professional delivery. It needs no account, no billing and no secret, can be regenerated by anyone with the repository, and its licence allows commercial use. Google's Chirp 3: HD voices are the closest match to a navigation-assistant voice and would be the upgrade path. `generate.py` writes the same manifest format, so the player would not change, but it needs a Google Cloud project with billing and a key kept out of the repository (for example a GitHub Actions secret).

**Hosting: pre-generated audio (option A), not a backend (option B).** The text changes only when the assembly data changes, so recording once is cheaper, faster, more consistent and more reliable than synthesising on demand. No credentials exist anywhere in the app or the repository, and nothing runs besides GitHub Pages. A backend would add hosting, cost, latency and a key to protect, for no benefit.

### Natural voice — how it is produced

```
assembly.json ─► spokenScript.js ─► export-script.mjs ─► generate.py ──────────────────────► public/assets/narration/
 (step facts)     (natural phrasing)   (72 positions)     misaki G2P + lexicon.json (IPA)       manifest.json
                                                          Kokoro-82M · voice af_heart · 0.92×    en-US-heart/*.mp3
                                                          pauses: 0.30 s after "Step N.", 0.45 s between sentences
                                                          loudness −17 LUFS, look-ahead limiter −1.5 dBFS
                                                          MP3 mono 24 kHz 48 kbit/s
```

* **Files:** `public/assets/narration/en-US-heart/step-03-fit-the-pan-head-machine-screws.mp3` and so on, plus
  `overview.mp3`, `parts-kit.mp3` and `complete.mp3`. `manifest.json` lists for every key the file, the exact
  spoken text, the duration, the size and a content hash.
* **Text check:** the app plays a recording only if its text in the manifest equals the script it wants to
  speak. If the assembly data changes and the audio is not regenerated, those steps fall back to the
  browser voice instead of saying something else.
* **Quality review:** `npm run narration:verify` transcribes every file with an independent speech recogniser
  (NVIDIA Parakeet-TDT 0.6B v2) and measures loudness, peaks and pace → [`docs/narration-review.md`](docs/narration-review.md).
  Current result:
  * **Word accuracy:** 96.6 %. The remaining differences are spelling only ("sub-assembly" / "subassembly",
    "in closure" for *enclosure*), plus "bellmouth support" heard as "bell mouse support": the *th* runs into
    the *s*, as in natural speech.
  * **Loudness:** all files at −17.5 ± 0.2 LUFS.
  * **Pace:** median 165 words/min including pauses.

  This review found two real issues, both fixed in `lexicon.json`:
  * the product name, which was heard as "Misfit 550";
  * "bellmouth", which was read like "Plymouth".

  A human listening pass on the target devices is still recommended.

### Updating the narration

1. Change the data or the wording (`public/js/audio/spokenScript.js`), or add a pronunciation to
   `tools/narration/lexicon.json`.
2. Re-record. Only changed positions are regenerated; files that are no longer used are deleted:

   ```bash
   pip install -r tools/narration/requirements.txt && python3 -m spacy download en_core_web_sm   # once
   npm run narration                          # ≈ 6 min on 2 CPU cores for all 72; seconds for a few
   npm run narration -- --only step-08 --force
   npm run narration:verify -- --asr <folder of sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8>        # optional review
   ```

   The Kokoro model files (~350 MB) are downloaded once from the kokoro-onnx GitHub release and checked by
   SHA-256. Requirements: Python 3.10+, Node 18+ (to export the script with the app's own modules), and
   ffmpeg.
3. Run `npm test` and commit `public/assets/narration/`.

**Costs and external services:** none at runtime and none for generation (local, open model). GitHub Pages
serves the files with the rest of the site (about 40 kB per step). No API key or credential exists in the
code, the repository, the browser or the network requests.

### AEROEX branding assets

| File | Use |
|---|---|
| `public/assets/brand/original/images.png` | Supplied AEROEX symbol, white on black (447 × 447), unchanged |
| `public/assets/brand/original/Logo.jpg` | Supplied AEROEX symbol, black on white (200 × 200), unchanged; kept for light backgrounds |
| `public/assets/brand/aeroex-symbol-white.png` | Web copy of `images.png`: same pixels, black background made transparent, trimmed to the symbol (309 × 246, proportions kept). Used in the header (28 px high, 24 px on phones) and on the loading screen. |
| `favicon-32.png`, `favicon.ico`, `apple-touch-icon.png` (180), `icon-192.png` | Downscaled from `images.png` (the symbol on its black square), for browser tabs and home screens |

The horizontal AEROEX Technologies logo (with the wordmark) was not part of the supplied files. The
interface therefore uses the symbol only, without imitating the wordmark. To add it later, place the file in
`public/assets/brand/` and use it in the header's `.brand` block.

---

## 0.2 What's new in version 1.3

| Feature | Behaviour |
|---|---|
| **AR straight from Chrome** | The **View in AR** button checks what this browser and device can really do and shows it with a status dot: 🟢 *supported* (starts WebXR AR immediately — Chrome on an ARCore Android phone), 🟡 *needs permission* (camera blocked for the site, or the page is embedded without AR permission — the dialog says what to allow and offers *Try AR again*), ⚪ *unavailable* (the button reads **AR options** and the dialog says why: desktop computer, no ARCore, not HTTPS…), 🔵 *active* while an AR session or the camera overlay runs. AR is never shown as available when the session cannot start. |
| **Camera overlay (not AR)** | Fallback for browsers without immersive AR (desktop Chrome with a webcam, phones without ARCore): the camera picture is shown behind the 3D model. It is labelled *“Camera overlay — not AR”*: there is no tracking and the model is not anchored to the room. Navigation, narration, BOM and the automatic camera keep working. |
| **One camera at a time** | WebXR AR, the camera overlay and gesture tracking never open the camera together: gesture tracking pauses when AR or the overlay starts and resumes when they end (if gesture control is still on). |
| **Automatic close-up camera** | On every step the 3D camera moves smoothly to the components that step installs, chosen from the geometry (see below). Orbit, pan or zoom at any time: the automatic camera then pauses (*“Auto camera paused — Refocus”*) until the next step or until you press **Refocus** / <kbd>C</kbd>. The target button in the view tools turns it on / off (remembered). |
| **Mist-Fit 550** | The interface shows the product name **Mist-Fit 550** (tab title, header, overview, details, AR files). The STEP source file name is no longer displayed anywhere; internal identifiers (`MF-550-210-B`, part numbers, file names) are unchanged. |
| **Simpler BOM** | The hierarchical ITEM numbers (1.1.1, 1.1.2 …) are gone from the BOM, parts list, step card, details and 3D balloons. Components are identified by their names (part numbers below them); the tree indentation still shows the structure. Internally every row keeps its item key, parent link and part number, so selection, highlighting, steps and camera targets are unchanged. |
| **Smoother animation** | Fix: animation phases now start from where the previous phase left the parts. Each loop cycle moves the step's parts out *and* back in, and PREVIOUS STEP removes a part without first snapping it back. |

### How the automatic camera works

`public/js/scene/CameraController.js` — one plan per step, computed from data, never hand-placed:

1. **Components** — the nodes listed in `assembly.json` for the step (`steps[k].nodes`) and their parts' meshes.
   Nothing is guessed: no step without components exists, and none needs a manual target.
2. **Focus region** — the components at their final (CAD) position plus the last part of their approach path
   (≤ 22 cm or 1.2 × their size) so the looping motion is visible; never smaller than a 7 cm sphere, so small
   hardware keeps its context. Several components → one region that contains them all (zooms out as needed).
3. **Viewpoint** — 60 candidate directions are scored by *sight lines* from the components' surface to the
   camera, tested against the triangles of all parts that are drawn solid at that step (ghosted parts do not
   block), by a view *across* the install direction, by a natural elevation (≈ 30° above) and by the
   smallest turn from the current view. So the camera moves round to reveal hidden mounting points and looks
   from below for parts fitted from below.
4. **Distance** — fits the region into the part of the view that the step card does not cover.
5. **Motion** — the camera orbits to the new view (0.9–1.6 s, ease-in-out; instant with *reduced motion*)
   and then follows the model while it settles; it never changes the step.

Plans are evaluated a few milliseconds per frame in the background (current step first, then its
neighbours, then all), so the 3D view never stutters. Tunables: `CONFIG.camera` in `public/js/config.js`.
The review of all 69 steps is in [`docs/camera-review.md`](docs/camera-review.md): every step has a target
from its own components; **6 steps (10, 15, 29, 54, 64, 65)** fit parts *inside* the housing, so no outside
view has a clear line of sight — they are framed and the x-ray highlight shows the parts; they are listed
there for manual review.

### Browser and device requirements (v1.3)

| Device / browser | 3D viewer + automatic camera | AR | Camera overlay | Gestures |
|---|---|---|---|---|
| Android phone / tablet with ARCore, **Chrome** 81+ | ✓ | **WebXR** (floor placement, 1:1) | ✓ | ✓ (paused during AR) |
| Android without ARCore / other browsers | ✓ | ✗ — reason shown | ✓ | ✓ |
| **Desktop Chrome / Edge** (Windows, macOS, Linux) | ✓ | ✗ — computers have no AR tracking | ✓ with a webcam | ✓ |
| iPhone / iPad, Safari | ✓ | **AR Quick Look** (USDZ) | ✓ | ✓ |
| iPhone / iPad, Chrome | ✓ | Quick Look when iOS allows it, otherwise reason shown | ✓ | ✓ |

All camera features need HTTPS (the GitHub Pages site is HTTPS).

---

## 0.3 What's new in version 1.2

| Feature | Behaviour |
|---|---|
| **New STEP file** | The app is converted from `MF-550-210-B_MIST_FIT_550_FINAL_NAMED.STEP`. Its geometry is identical to the earlier export, its 220 solids now carry descriptive names (46 distinct, e.g. *Blind Rivet*, *Unit Body*, *Impeller Drive Motor*). The names appear in the BOM, step card, balloons, details and narration; part numbers stay in their own column. See [§ 2.1](#21-the-new-step-file-v12). |
| **Short instructions** | Every step has a short title and a one-line instruction, generated from the data (`public/js/ui/text.js`), e.g. *Step 18 – Install the Access Door: "Fit the access door to the door frame."* The components line shows quantity, name, part number and BOM item. The voice says exactly the title and the instruction — no part numbers read aloud, no torques, tools or safety statements (not in the data). |
| **Looping step animation** | While you stay on a step, its motion repeats (hold → parts move back out → assemble again). The loop never changes the step and never restarts the narration; the narration plays once when you enter a step (or when you press Replay). |
| **Right-hand gesture navigation** | Open **Gestures** (top bar) → **Enable gesture control**. Show a **right-hand thumbs up 👍** for NEXT STEP or a **thumbs down 👎** for PREVIOUS STEP. Hold it briefly (≈ 0.3 s); each gesture acts once; return your hand to neutral (open hand, or hand out of view) before the next one. The left hand is ignored. Gestures, buttons, keys and the AR overlay call the same `App.next()` / `App.prev()`. |
| **Gesture feedback** | Gesture panel with camera / hand / gesture status, a hold meter, an optional mirrored camera preview with the tracked hand, a status chip on the 3D view, and a short toast *👍 NEXT STEP ACTIVATED* / *👎 PREVIOUS STEP ACTIVATED* that does not block the model. |

### Gesture recognition — how it works

* **Technology: MediaPipe Hand Landmarker** (`@mediapipe/tasks-vision` 1.2.3, Apache-2.0) — 21 hand
  landmarks and a left/right classification per hand, in the browser (WebAssembly + WebGL), 15 analysed
  frames per second. The library and the 7.5 MB model are downloaded **only when you enable gesture
  control** (from jsDelivr and Google's model storage). The video never leaves the device.
  *Evaluated alternatives:* a YOLO detector would need a custom-trained thumbs-up/down model and has no
  handedness output; OpenCV adds nothing MediaPipe does not already do (camera, preprocessing) — neither
  is used.
* **Classification** (`public/js/gesture/GestureClassifier.js`) uses several landmarks, never one:
  ≥ 3 of the 4 fingers curled (3D world landmarks), thumb extended and straight, thumb within 65° of
  vertical, and the thumb tip the highest (up) / lowest (down) point of the hand. v2.8 adds **☝ index finger
  up** (replay the step animation): index extended and straight, middle / ring / pinky curled, index within 40° of
  vertical and its tip the highest point. Thresholds were tuned on real Hand Landmarker output
  (`tests/fixtures/hand-landmarks.json`: `thumb_up`, `pointing_up`, `fist`, `victory`, open hand).
* **Either hand (v2.8), mirroring-safe:** every rule uses only the image vertical, so a left and a right hand — and
  a mirrored or a non-mirrored camera — classify the same. Up to two hands are analysed per frame; both showing the
  same gesture feed ONE observation (one action), two different gestures at once count as neutral. The handedness
  label (MediaPipe ≥ 1.2 labels the *subject's* hands for the raw, non-mirrored frames; *Swap left / right labels*
  for cameras that mirror) is only displayed. Until v2.7 the left hand was ignored.
* **One action per gesture** (`public/js/gesture/GestureTrigger.js`, v2.0 time-based): the smoothed evidence of one
  gesture must lead every other gesture and neutral for ≈ 0.12 s (☝: 0.4 s) → one NEXT / PREVIOUS / replay → locked
  until the hand has been neutral (or out of the picture) for 0.25 s and 0.6 s have passed. Holding a gesture never
  repeats it; one trigger serves both hands.
* **Camera overlay (v2.8):** `GestureController.useSource(video)` analyses the overlay's live video instead of opening
  a second camera; the landmarks are drawn on the camera picture (`#overlay-hands`), the toasts name the hand. The own
  camera is reopened when the overlay closes.
* **Configuration:** `CONFIG.gestures` in `public/js/config.js` (URLs, frame rate, confidence, trigger and
  classifier thresholds).
* **Camera lifecycle** (`public/js/gesture/CameraManager.js`, `GestureController.js`): the camera starts
  only after you press *Enable gesture control* (browser permission prompt), and is released when you
  disable it, when the page goes to the background, and **during a WebXR AR session** (ARCore needs the
  camera; tracking resumes automatically afterwards). On iPhone/iPad, AR Quick Look is a separate app:
  tracking pauses while it is open.
* **Fallbacks:** permission denied, no camera, camera busy, no HTTPS, library/model not loadable,
  unsupported browser → a clear message in the panel; NEXT / PREVIOUS, narration and animation keep working.

| Gesture control | Works with |
|---|---|
| Desktop | Chrome / Edge 90+, Firefox 115+, Safari 16.4+ with a webcam (HTTPS or localhost) |
| Android | Chrome 90+ (front camera; the rear camera when the camera overlay is on). Not while a WebXR AR session runs (camera in use by ARCore) |
| iPhone / iPad | Safari 16.4+ (front camera). Paused while AR Quick Look is open |
| Performance | GPU (WebGL) inference, CPU fallback; ≈ 15 analysed frames/s; the 3D view keeps its own frame rate |

**Self-hosting MediaPipe** (offline / intranet): copy `vision_bundle.mjs` and the `wasm/` folder of
`@mediapipe/tasks-vision@1.2.3` and `hand_landmarker.task` into `public/vendor/mediapipe/` and set
`visionBundle`, `wasmBase` and `model` in `CONFIG.gestures` to `./vendor/mediapipe/…`.

---

## 0.4 What's new in version 1.1

| Feature | Behaviour |
|---|---|
| **Manual step navigation** | The app never advances on its own. **NEXT STEP** / **PREVIOUS STEP** (transport bar, AR overlay, `→` / `←`) move along the track *Overview → Parts kit → Step 1 … Step 69*. PREVIOUS is disabled on the overview, NEXT on the final step. You can navigate while an animation or a narration is running: the running animation is replaced (never queued) and the narration is cancelled. The former Play/autoplay mode and `?autoplay` were removed. |
| **Voice narration** | Every position has a spoken explanation (`public/js/audio/narrationScript.js`): operation, components and quantities, install direction, BOM item / part number / quantity, the step's purpose in the assembly structure (which sub-assembly it builds and in which step that sub-assembly is installed) and the documented geometry notes. It starts automatically when you enter a step; changing step stops it immediately. **Play / Pause / Resume** (one button, `Space`), **Replay** (`P`, replays narration *and* the step animation), **Mute / Unmute** (`M`, remembered), voice and speed selector (⚙). The end of the narration never changes the step. *(Since v1.2 the voice says only the short step title and instruction.)* |
| **3× exploded view** *(6× since v2.1)* | Every displacement vector — hardware, parts and sub-assemblies — is multiplied by `explodeScale = 3` (`public/js/config.js`; v2.1: 6, with a soft cap on the longest vectors). Directions, removal order and assembly relationships are unchanged; the assembled state is still the exact CAD position. The camera frames the larger exploded view beside the step card. |
| **iOS AR Quick Look** | Choose **this step** (loops the current step's motion, consistent with manual navigation) or the **full sequence**; both use the 3× vectors and are generated on the device. |

### Voice technology — what it is and what it is not

*(v1.1–v1.3. Since v1.4 the narration is a pre-recorded natural voice ([§ 0.1](#01-whats-new-in-version-14)); the Web
Speech API described here is the fallback, and the alternative voice under ⚙.)*

The narration uses the **Web Speech API** (`speechSynthesis`) of the browser: no API key, no
server, no audio files, works offline with installed voices. Voice quality therefore depends on the browser:

| Browser | Voices used (best one is chosen automatically) |
|---|---|
| **Microsoft Edge** (Windows, macOS, Android) | Microsoft online **"Natural" voices** (e.g. *Microsoft Jenny Online (Natural)*). These are neural TTS voices run by Microsoft and supplied through the browser; they are labelled "Natural (neural)" in the voice panel. |
| Google Chrome | Google network voices (*Google US English*) or the operating-system voices. |
| Safari (macOS / iOS) | Apple system voices; downloadable *Enhanced / Premium* voices are preferred when installed (Settings › Accessibility › Spoken Content). |
| Firefox | Operating-system voices. |

Only voices the browser itself marks "Natural"/"Neural" are described as neural; all others are shown as
"standard voice supplied by your browser or operating system". This app does **not** call a cloud neural
TTS service. A cloud service (Azure/Google/ElevenLabs) or pre-generated neural audio would need API
credentials or a recording workflow plus binary audio files in the repository; the narration scripts in
`narrationScript.js` are ready to be fed to such a service if required later.

Behaviour details: speech is spoken sentence by sentence (avoids the Chrome cut-off on long texts and
gives reliable pause/resume — resume restarts the interrupted sentence); a generation token discards
events of cancelled utterances, so narrations can never overlap; browsers block speech until the first
click/tap on the page — the bar then shows *"Tap Play to hear the instructions"* and the narration starts
on the next interaction. Without the Web Speech API the controls are disabled and the written
instructions in the step card remain the reference.

### State management

`public/js/state/AppState.js` holds the UI state (`position`, `animating`, `narration`, `muted`, `voice`,
`selection`). The Sequencer (position/animation), the Narrator (voice) and the selection publish into it;
the navigation buttons, narration controls and AR overlay render from it, so every control shows the
same truth. All listeners are bound once at start-up.

---

## 1. Quick start

Requirements: **Node.js ≥ 18** (only to serve the files; the app itself has no runtime npm dependencies).

```bash
npm start                # → http://localhost:8080
```

Any static web server works (`python3 -m http.server -d public 8080`, nginx, IIS, GitHub Pages, S3…).
Opening `public/index.html` from the file system does **not** work: browsers block module/GLB loading from `file://`.

Useful URLs:

| URL | Effect |
|---|---|
| `/` | Assembled overview |
| `/#step=29` | Deep link to assembly step 29 (the URL updates while you navigate, so steps can be shared) |

Keyboard: `→` / `←` (or `PageDown` / `PageUp`) next / previous step · `Space` play / pause / resume narration · `M` mute · `P` replay · `E` exploded view · `R` back to overview · `F` frame · `G` ghost not-yet-installed parts · `I` isolate selection · `Esc` clear selection.

---

## 2. What was found in the STEP file

### 2.1 The new STEP file (v1.2)

| Check | Result |
|---|---|
| File | `MF-550-210-B_MIST_FIT_550_FINAL_NAMED.STEP`, 73.55 MB, AP214, SolidWorks 2022 (same header as the earlier export) |
| Compared with `MF-550-210-B.STEP` | **Same model.** 769,206 entities in both, all identical — geometry, topology, colours, placements — except the names of the 220 `MANIFOLD_SOLID_BREP` solids |
| Names | Descriptive component names instead of SolidWorks paths: 46 distinct names for 53 part numbers (each part number maps to exactly one name; e.g. all `099MHM-0001` → *Blind Rivet*, `SCHAUFEL0…7.STP` → *Impeller Blade*) |
| Hierarchy / part numbers | **Not in the new file** (it is still one multi-body part, and the component paths were replaced by the names). They are taken from the earlier export through `pipeline/structure-map.json`, which `pipeline/structure_map.py` only writes after proving that both files are the same model |
| Sub-assembly names | Not in either file. Sub-assemblies are labelled after their largest part (*Access Door sub-assembly*, *Unit Body assembly* …) and marked as derived in the BOM details |
| Result | Same GLB (byte-identical, 0.87 MB), same 69-step sequence and exploded-view vectors; `assembly.json` gains a `label` on every node, BOM row and step, and `meta.structureSource` records the provenance. No geometry was added, removed or moved |

### 2.2 Original analysis (v1.0)

| Item | Finding |
|---|---|
| File | `MF-550-210-B.STEP`, 73.6 MB, ISO 10303-21, **AP214** (`AUTOMOTIVE_DESIGN`), written by **SolidWorks 2022** |
| Units | inch (`CONVERSION_BASED_UNIT` 0.0254 m) → converted to metres |
| Product structure | **One `PRODUCT`, no `NEXT_ASSEMBLY_USAGE_OCCURRENCE`.** The assembly was exported as a single multi-body part ("Save Assembly as Part") containing **220 `MANIFOLD_SOLID_BREP` bodies** |
| Hierarchy | **Recoverable.** SolidWorks wrote the full component path into every body name, e.g. `M05SAB-2101-XB-1/M05SBB-0022-XC-1/099MHM-0012-3-solid1` = sub-assembly › sub-sub-assembly › part file + instance number + body number. Parsing these names rebuilds **16 assemblies** (5 main sub-assemblies, up to 4 levels deep) and **220 part instances** |
| Part numbers / quantities | Component file names (`M05SUB-2021-XI`, `099MHM-0012`, …) → 53 distinct components; quantities counted per parent and per product |
| Names without part number | 17 components have descriptive or vendor file names (`Pressure Gage New`, `Strain relief`, `Mesh Media Camfil MF-550`, `SCHAUFEL0.STP`, …). They are listed with their CAD name and the flag *“No part number in CAD data”* |
| Purchased unit | `Drawing_DKHR250-2SW.078.5DF_IE_N63-25041+Q51-22503.STP` (fan with motor, impeller blades…) is an imported vendor assembly. It is handled as **one purchased unit**: installed in one step, not exploded internally; its internal parts are still listed in the BOM |
| Colours | Face colours (`STYLED_ITEM`, 16 colours) — kept per face |
| **Not in the STEP** | Descriptions, materials, revisions, mates/constraints, **assembly order**. Shown as *“Not in STEP file”* — never invented. Real values can be merged from an ERP/PDM export (§ 4.4) |

---

## 3. Project structure

```
mf550-webar/
├── public/                         ← deployable web app (static files only)
│   ├── index.html
│   ├── css/app.css
│   ├── js/
│   │   ├── main.js                 app bootstrap & wiring (single data flow)
│   │   ├── config.js               explodeScale (6 since v2.1), narration settings, asset paths (v1.1)
│   │   ├── state/AppState.js       observable UI state store                                 (v1.1)
│   │   ├── audio/Narrator.js       narration: natural voice first, browser voice as fallback  (v1.4)
│   │   ├── audio/RecordedVoice.js  plays the pre-recorded MP3s: preload, cache, stale guard   (v1.4)
│   │   ├── audio/BrowserVoice.js   Web Speech API engine (fallback / chosen browser voice)    (v1.4)
│   │   ├── audio/spokenScript.js   natural spoken script + spoken-only aliases               (v1.4)
│   │   ├── audio/narrationScript.js script + recording keys of every position                (v1.1)
│   │   ├── data/AssemblyModel.js   assembly.json access: tree, BOM, steps
│   │   ├── scene/Viewer.js         renderer, camera, orbit controls, lighting, floor
│   │   ├── scene/ModelLoader.js    GLB (meshopt) loading, node ↔ BOM linking
│   │   ├── scene/Explode.js        exploded-view offsets (CAD position + f · explodeScale · vector)
│   │   ├── scene/Sequencer.js      step state machine (manual NEXT / PREVIOUS, animations)
│   │   ├── scene/Appearance.js     active / ghost / selected materials, X-ray, CAD edges
│   │   ├── scene/Picker.js         3D picking (mouse, touch, XR rays)
│   │   ├── scene/Callout.js        technical-drawing balloons (component names)
│   │   ├── scene/CameraController.js automatic close-up camera for every step                  (v1.3)
│   │   ├── perf/Profiles.js        High / Balanced / Low / legacy profiles, GPU detection        (v1.5)
│   │   ├── perf/PerfMonitor.js     development dashboard (Ctrl+Shift+P, ?perf=1)                 (v1.5)
│   │   ├── perf/Bench.js           on-device benchmark (?bench)                                  (v1.5)
│   │   ├── ui/BomPanel.js          indented BOM, parts list, step list, search
│   │   ├── ui/NarrationControls.js play/pause/resume, replay, mute, voice settings           (v1.1)
│   │   ├── ui/Details.js           component data sheet
│   │   ├── ui/text.js              short step titles / instructions (card, step list, AR, voice) (v1.2)
│   │   ├── ui/GesturePanel.js      Gesture Control panel, status chip, preview, feedback toast   (v1.2)
│   │   ├── gesture/
│   │   │   ├── CameraManager.js    camera on request only; released for AR / background         (v1.2)
│   │   │   ├── HandTracker.js      MediaPipe Hand Landmarker (lazy-loaded), handedness mapping   (v1.2)
│   │   │   ├── WorkerHandTracker.js same contract, inference in a Web Worker; main-thread fallback (v1.5)
│   │   │   ├── hand-worker.js      the worker (classic worker: MediaPipe's WASM glue needs importScripts) (v1.5)
│   │   │   ├── GestureClassifier.js thumbs up / down / neutral from the 21 landmarks             (v1.2)
│   │   │   ├── GestureTrigger.js   stabilisation, one action per gesture, cooldown, neutral      (v1.2)
│   │   │   └── GestureController.js camera → tracker → right hand → classifier → trigger events  (v1.2)
│   │   └── ar/
│   │       ├── ARSupport.js        AR capability detection: supported / needs permission / unavailable (v1.3)
│   │       ├── CameraOverlay.js    camera picture behind the 3D view — fallback, not AR          (v1.3)
│   │       ├── WebXRSession.js     markerless WebXR AR (hit-test, gestures, DOM overlay)
│   │       └── QuickLook.js        iOS AR Quick Look (USDZ of the current step or full sequence)
│   ├── vendor/three/               three.js r187 (MIT), minified, only the modules used
│   ├── assets/narration/                                                                       (v1.4)
│   │   ├── manifest.json           voice, format, and per position: file, exact text, duration, hash
│   │   └── en-US-heart/*.mp3       72 recordings (overview, parts-kit, step-01 … step-69, complete)
│   ├── assets/brand/               AEROEX symbol (web copy), favicons; original/ = supplied files  (v1.4)
│   └── assets/model/
│       ├── MF-550-210-B.glb               0.87 MB, meshopt-compressed, 1 node per component (High quality)
│       ├── MF-550-210-B.balanced.glb      0.2 mm simplification target, same node tree (Balanced)     (v1.5)
│       ├── MF-550-210-B.low.glb           0.45 mm simplification target, same node tree (Low)         (v1.5)
│       ├── model-tiers.json               tier → file, tolerance, triangles                            (v1.5)
│       ├── model-tiers-report.json        per-mesh simplification report (generated)                   (v1.5)
│       ├── camera-plans.json              precomputed automatic-camera plans (both ghost options)      (v1.5)
│       └── assembly.json                  hierarchy, BOM, explode vectors (1×, from the pipeline), 69-step sequence
├── pipeline/
│   ├── convert_step.py             STEP → GLB + assembly.json (OpenCascade)
│   ├── structure_map.py            proves two STEP exports are the same model; maps names ↔ paths (v1.2)
│   ├── structure-map.json          verified map for MF-550-210-B_MIST_FIT_550_FINAL_NAMED.STEP    (v1.2)
│   ├── disassembly.py              ray-cast disassembly analysis (explode + sequence)
│   ├── config.json                 tessellation / instancing / explode / sequence settings
│   └── requirements.txt
├── tools/
│   ├── serve.mjs                   zero-dependency static server (HTTP/HTTPS, correct MIME types)
│   ├── build-usdz.cjs              pre-builds the animated USDZ (headless browser)
│   ├── optimize-model.mjs          Balanced / Low model tiers (meshoptimizer, verified identity)   (v1.5)
│   ├── precompute-camera.cjs       camera-plans.json from the runtime planner (headless browser)  (v1.5)
│   ├── unit-review.cjs             unit tutorial review: frames, contact sheet, scene fingerprints
│   ├── perf/                       measurement harnesses (docs/performance-audit.md)              (v1.5)
│   └── narration/                                                                              (v1.4)
│       ├── export-script.mjs       spoken script of every position (uses the app's modules)
│       ├── generate.py             records the narration with Kokoro-82M → MP3 + manifest
│       ├── lexicon.json            pronunciation overrides (IPA) for the natural voice
│       ├── verify.py               speech-recognition, loudness and pace review
│       └── requirements.txt
├── tests/smoke.cjs                 end-to-end checks incl. emulated WebXR session and gestures
├── tests/fixtures/hand-landmarks.json  real MediaPipe landmarks of public test images (v1.2)
├── docs/camera-review.md          camera targets of all 69 steps (generated)                  (v1.3)
├── docs/narration-review.md       transcription / loudness / pace review of the recordings    (v1.4)
├── docs/performance-audit.md      audit, bottlenecks, before/after measurements                (v1.5)
├── docs/raspberry-pi.md           Raspberry Pi deployment, Chromium GPU check, kiosk, tuning     (v1.5)
└── docs/screenshots/
```

---

## 4. STEP → web conversion pipeline

Browsers cannot read STEP. The pipeline converts it **once, offline** with OpenCascade
Technology (the CAD kernel behind FreeCAD/CadQuery) and the app only loads the results.

### 4.1 Install & run

```bash
python3 -m pip install -r pipeline/requirements.txt     # cadquery-ocp, numpy, trimesh, embreex, rtree
npm install                                              # dev tools: gltfpack, playwright, iwer (tests)

# v1.2 — the named STEP file + the verified structure map (hierarchy and part numbers):
python3 pipeline/convert_step.py path/to/MF-550-210-B_MIST_FIT_550_FINAL_NAMED.STEP \
        --structure-map pipeline/structure-map.json --out public/assets/model
npm run build:usdz       # optional: pre-build public/assets/model/<product>-assembly.usdz (full sequence)

# only when a new pair of exports has to be mapped (refuses unless the geometry is identical):
python3 pipeline/structure_map.py NEW_NAMED.STEP --structure-from OLD_WITH_PATHS.STEP -o pipeline/structure-map.json
```

Without `--structure-map`, a STEP whose bodies have descriptive names is converted as a flat list of
named parts (no sub-assemblies, no part numbers); a STEP with a real product structure (NAUO) or with
SolidWorks component paths in the body names is converted with its hierarchy as before.

The full conversion of this file takes ≈ 35 s on 2 CPU cores. Without `gltfpack` on the PATH the
script uses `npx gltfpack`; with `--no-compress` it writes an uncompressed GLB (4.2 MB).

### 4.2 What the pipeline does

1. **Read** the STEP into an XCAF document (names + colours). Two input styles are supported:
   *true assemblies* (product structure, instance transforms) and *multi-body parts with
   SolidWorks component paths in body names* (this file). Both end up in the same component tree.
2. **Geometric properties** per solid with OCCT: exact B-rep bounding box, volume, centroid,
   principal moments/axes of inertia.
3. **Instancing.** Bodies with the same component name are compared via a rigid (Kabsch) fit of
   their B-rep vertices; if every vertex matches within 0.001 mm they share one mesh and get a
   node transform. Result: 220 instances → **53 unique meshes** (167 instances reuse geometry).
   Mirrored or different geometry is never merged.
4. **Tessellation** (BRepMesh, chord deviation 0.02–0.6 mm relative to part size, 20° angular),
   per-face colours kept as materials. 141 k unique / 469 k rendered triangles.
5. **Disassembly analysis** (§ 5) → exploded-view vectors and the assembly sequence.
6. **Export**: glTF 2.0 binary, metres, Y-up, one named node per component (`extras.nid` links
   the node to `assembly.json`), then **gltfpack** (`-kn -ke -cc`, 16-bit positions ≈ 0.01 mm)
   for meshopt compression: **73.6 MB STEP → 0.87 MB GLB**.

Geometry fidelity is verified in `npm test`: every part's bounding box in the browser matches the
exact B-rep box from OpenCascade within a 0.75 mm tolerance — measured maximum **0.25 mm**
(tessellation chord error + quantisation).

### 4.3 Configuration (`pipeline/config.json`)

| Key | Meaning |
|---|---|
| `tessellation.*` | Mesh density (relative chord deviation, min/max mm, angular deviation) |
| `instancing.maxVertexDeviationMm` | Tolerance for sharing geometry between instances |
| `treatAsUnit.patterns` | Regex for sub-assemblies handled as purchased units (default: imported `*.STP/STEP` files) |
| `partNumberPattern` | Which CAD names count as part numbers |
| `explode.*` | Distances (fraction of parent size, fastener pull-out factor, stacking gap) |
| `disassembly.*` | Rays per item, contact tolerance, allowed blocked fraction, hardware size threshold |

### 4.4 Adding real BOM data (descriptions, materials, revisions)

The STEP file carries none of these. Export them from SolidWorks/PDM/ERP as CSV and merge by part number:

```bash
python3 pipeline/convert_step.py MF-550-210-B.STEP --bom-csv bom_export.csv
```

```csv
PartNumber,Description,Material,Revision
M05SUB-2021-XI,Housing wrap,Steel sheet 16 ga,C
```

Only columns that exist are used; unmatched components keep the *“Not in STEP file”* placeholder.

---

## 5. How the exploded view and the assembly sequence are derived

A STEP file contains **no assembly order and no mates**. Instead of animating parts along arbitrary
directions, the pipeline performs an *assembly-by-disassembly* analysis on the real geometry, for
every assembly level of the hierarchy:

1. Each child (part or rigid sub-assembly) is represented by its tessellated CAD geometry in CAD position.
2. **Structural parts.** Rays are cast from ~300 points sampled on each part along ±X, ±Y, ±Z
   (Embree ray engine, 167 k rays in ~3 s). Hits on other parts that are still present block that
   direction. A greedy disassembly repeatedly removes the parts that have a collision-free direction
   (preferring outward and upward), smallest first.
3. **Hardware** (axisymmetric parts detected from their inertia tensor, and parts < 6 % of the parent size)
   is pulled out along its own axis, head first, and is installed right after the last part it touches
   (detected from hole-edge geometry inside its envelope).
4. **Assembly order = reverse of the removal order.** Sub-assemblies are built bottom-up before they
   are installed into their parent; identical sub-assemblies (e.g. 2 × `M05SAF-0001-XD`) are built in
   shared steps.
5. **Exploded distances** clear the parent envelope along the removal direction and are stacked so
   parts leaving in the same direction keep their order. In the assembled state every component is at
   its **exact CAD transform** (`npm test` checks a maximum offset of 0).
6. **Display scale (v1.1).** `assembly.json` keeps these vectors exactly as computed (1×). The viewer
   multiplies all of them by `CONFIG.explodeScale` (`public/js/config.js`; 3 in v1.1–v2.0, **6 since v2.1**,
   with `explodeSoftCap` shortening only the ~8 % of vectors longer than 0.8 m) — hardware, parts and
   sub-assemblies consistently — so directions and stacking order are preserved (all offsets scale
   together) and `f = 0` is still the CAD position. Change the one constant to tune the separation; the
   pipeline parameters in `pipeline/config.json` stay the collision-checked base. Hardware pull-out paths
   were collision-checked over the 1× distance; beyond it a fastener may visually pass near other parts.

Result for MF-550-210-B: **69 steps** (11 base placements, 25 component installs, 27 hardware steps,
6 sub-assembly installs).

**Transparency.** 25 steps carry a *Geometry check* note shown in the step card:
- *Hardware with no free axial path* — rivets, clinch studs/nuts or threaded parts modelled with
  interference (deformed or pressed in, so physically they have no free path). Shown head-first.
- *Enclosed* — the filter modules and the fan cannot leave the housing without passing through a
  panel that belongs to the housing sub-assembly (in reality a door/panel is opened). Shown along the
  most open direction.

The order is a geometrically valid proposal, **not** the released work instruction. To impose your
own sequence, reorder `steps` in `assembly.json` (each step lists its `nodes`) — the app needs no code change.

---

## 6. Application architecture

```
             assembly.json ─┐                          ┌─► ExplodeController (positions × explodeScale)
 GLB ─► ModelLoader ─► nodes ├─► Sequencer.pos ─────────┼─► Appearance (active / ghost / X-ray)
   NEXT / PREVIOUS ─────────►│   (single source of truth)├─► BomPanel (current row), step card,
                            │                           │   progress bar, callout, AR overlay
                            │                           └─► Narrator (stop previous → speak this step)
 user click / BOM row ──────┴─► Selection ──────────────────► Appearance, BomPanel, Details, callout
                 AppState ◄── position · animating · narration · muted · voice · selection ──► controls
```

* **One source of truth.** The exploded factor of every component is a pure function of the
  sequencer position: steps < k assembled, step k animating, steps > k exploded. BOM highlight, 3D
  highlight, step card and AR overlay are all derived from the same position, so they cannot drift
  apart (verified for all 69 steps in `npm test`).
* **Navigation track** (manual only): assembled overview → exploded parts kit (reverse-order cascade)
  → steps 1…69. NEXT / PREVIOUS, click on the progress bar or the step list, deep links, restart to
  the overview, exploded-view toggle, animation speed 0.5–3×. Nothing advances automatically.
* **Narration**: on every position change the previous narration is cancelled at once and the new
  script starts after a 150 ms debounce (rapid clicking never queues several narrations).
* **Context ghosting**: while a sub-assembly is being built, everything outside it is translucent;
  parts not yet installed are ghosted; the current step is orange; an **X-ray overlay** keeps active
  or selected parts visible through enclosing panels.
* **Performance**: shared geometry, shared material variants (state changes swap references only),
  meshopt + quantised GLB, edges built once per unique mesh, no post-processing (WebXR compatible).

---

## 7. Augmented reality

| Device / browser | AR method | Experience |
|---|---|---|
| **Android** phone/tablet with ARCore (Google Play Services for AR), **Chrome** ≥ 83 (other Chromium browsers with WebXR AR, e.g. Samsung Internet) | **WebXR** `immersive-ar` + `hit-test` + `dom-overlay` | Full: floor/table detection, tap to place at **real size 1:1**, 1-finger rotate, 2-finger move & pinch scale (5–300 %, quick 1:1/1:2/1:4 button), PREVIOUS / NEXT, narration play/pause and mute, explode toggle in AR, tap a part → BOM data in the overlay, re-place button. Gesture control pauses during the AR session (ARCore uses the camera) and resumes afterwards. With the 3× exploded view the parts kit spans several metres at 1:1 — use 1:2 or 1:4 indoors |
| **Meta Quest** Browser (passthrough) | WebXR `immersive-ar` + `hit-test` | Place with the controller trigger; same sequencer. (No DOM overlay on Quest: use the controller to place, the step runs from the page) |
| **iPhone / iPad**, Safari (iOS 12+) | **AR Quick Look** (ARKit) | Apple does not support WebXR in Safari. The app generates a USDZ on the device: **the current step** (its motion loops — use it to stay step-by-step) or the **full sequence** (≈ 97 s); ARKit handles placement, scaling and rotation. Narration, BOM and NEXT / PREVIOUS stay in the web page |
| Desktop browsers | — | Full 3D viewer with narration and automatic camera. **AR options** explains why there is no AR here and offers the **camera overlay (not AR)**, the link and USDZ downloads (current step / full sequence) |

**Unit installation in AR (v2.9).** All 40 steps are available in AR:

| | Android, WebXR (Chrome + ARCore) | iPhone / iPad, AR Quick Look (Safari) |
|---|---|---|
| Start | *View in AR* on any step (capability check first: secure page, WebXR `immersive-ar`, camera permission, embedding policy — the button says what is missing) | *AR options* → **Prepare step N** → **Open step N in AR** (two taps: Safari opens Quick Look only from a tap) |
| Placement / scale | Floor found by hit-test, tap to place at **1:1**, 1:2 / 1:4 button, pinch 5–300 %, 1-finger rotate, 2-finger move, ⊕ re-place | ARKit: placed on the floor at 1:1, pinch / rotate / move by Quick Look |
| Steps | PREVIOUS / NEXT in the AR bar (every step without leaving the session); NEXT is disabled on step 40 — the run is finished in the page | One file per position: close Quick Look, NEXT STEP in Safari, open the next step |
| Animation | The step's own animation (same sequencer and tracks as the 3D viewer); **Replay**; **Pause / Resume** (exact frame) | The step's motion — parts, tools and their moving components, appearing effects — sampled from the same tracks (10 per second) and looped; moving parts end at their CAD pose (checked) |
| Instructions / specs | AR panel: step N / 40, title, instruction, components (sizes, quantities, status), tools, planned time; *Hide* / *Instructions* | In the page (Quick Look is a separate system viewer) |
| Errors | Camera blocked / unsupported device → explained with what to do; tracking lost → *move your phone slowly*; session ended by the system → back in the viewer at the same step with a message; hidden / blurred session → paused, resumed when visible | File generation failed → message, the viewer keeps working |

Not available in AR: hand gestures (WebXR gives the page no camera picture — the on-screen Pause and arrows replace
them), the run window (finish a run after leaving AR) and, in Quick Look, effects that change shape (a growing bead, the
coiling cable — shown in their final shape) and the narration. The unit USDZ files are 25–45 MB and take a few seconds
to generate on a phone.

**AR test procedure (v2.9, per release).** Automated: `ONLY=unitar npm test` (WebXR emulation: placement, all 40 steps,
controls, pause / resume, scale, tracking-lost and system-end handling; simulated iPhone: Quick Look dialog and a step
USDZ generated and checked). On hardware, before release:

1. Android with ARCore, Chrome, the HTTPS address: *View in AR* on step 18 → allow the camera → the reticle appears on
   the floor → tap: the unit stands on the floor at 1:1 and the guard installation plays; the AR panel shows *Step 18 /
   40*, the instruction, the sheet metal screws and *Planned time 1:15*.
2. NEXT / PREVIOUS through steps 18–22, Replay, Pause (the animation and voice stop) / Resume (continue from there),
   1:2 / 1:4, pinch, rotate, ⊕ re-place; cover the camera for a few seconds (tracking-lost hint), pull down the
   notification shade (pauses, resumes), Exit.
3. iPhone / iPad, Safari: step 29 → AR options → Prepare → Open in AR: the brackets are tapped in a loop on the floor at
   1:1; repeat for the overview (finished unit). Note the generation time and any Quick Look error.
4. Deny the camera once (Android): the AR button turns to *AR: allow camera* with the fix described; allow it and retry.

Tracking method: markerless plane detection (ARCore/ARKit). Marker-based libraries (AR.js, MindAR)
were not used: they need a printed target, give less stable scale and add dependencies; WebXR gives
true metric scale, which matters for a 0.43 × 0.70 × 0.44 m product.

### Testing AR on a phone

WebXR and Quick Look require a **secure context** (HTTPS, or `localhost`):

* **Android, quickest:** USB debugging → `adb reverse tcp:8080 tcp:8080` → open `http://localhost:8080` in Chrome on the phone.
* **Local HTTPS:** create a trusted certificate, e.g. `mkcert -install && mkcert -cert-file certs/cert.pem -key-file certs/key.pem 192.168.1.20 localhost` (install the mkcert root CA on the phone), then `npm run start:https` and open `https://192.168.1.20:8080`.
* **Deploy:** copy `public/` to any HTTPS static host (GitHub Pages, Netlify, S3/CloudFront, IIS…).
  Make sure `.usdz` is served as `model/vnd.usdz+zip` and `.glb` as `model/gltf-binary` (`tools/serve.mjs` does this).

### Browser compatibility (3D viewer)

Needs ES modules, import maps and WebGL 2: current Chrome/Edge, Firefox ≥ 108, Safari ≥ 16.4
(desktop & iOS). Tested headless in Chromium (desktop 1366 × 820 and Pixel 7 emulation). Responsive layout:
sidebar on desktop, bottom sheet on phones.

---

## 8. Tests

```bash
npm install && npx playwright install chromium   # first time
npm test
```

The natural-voice recordings really play in headless Chromium (autoplay allowed by a launch flag); an
in-page spy on the audio element logs every play / pause / end with its recording key. Headless Chromium
has no speech voices, so the Web Speech API (fallback voice) is replaced by a deterministic in-page mock that
logs every speak / start / end / cancel (the app code is unchanged). Headless Chromium renders in software, which
the app would detect as *Low performance*; sections 1–12 therefore pin the *High quality* profile (full model,
v1.4 visuals) and section 13 tests the profiles. Section 14 tests the unit tutorial (v2.0, extended in v2.1, v2.2,
v2.3, v2.4, v2.5 and v2.6); section 15 tests the run timing and dashboard (v2.7, v2.8, v2.9), section 16 the unit installation in AR (v2.9: WebXR emulation and a simulated iPhone with Quick Look), section 17 the v3.0 hardware identification, purchasing data, clip-nut preparation, unit turn-over and work area (`ONLY=v30`), section 18 the v3.1 changes (`ONLY=v31`), section 19 the v3.2 work area (`ONLY=v32`), section 20 the v4.0 changes (`ONLY=v40`), section 21 the v4.1 refinement (`ONLY=v41`), section 22 the v4.2 changes (`ONLY=v42`), section 23 the v4.3 changes (`ONLY=v43`), section 24 the v4.4 changes (`ONLY=v44`), and `tests/analytics.test.mjs` runs 24 calculation checks first. **374 checks in v4.4** (24 + 350; v4.4 adds the 9 checks of section 24 — step 20: the right-angle screws in one track, translation-only moves inside an orientation group, one 30° turn, steady while driving, arrows in sync, clear path; the bit holder extension into the chuck, coaxial, no gap; the drill foot colour fix (only that part differs from the supplied file, also in the work area); the kit turn 15 % slower (measured); the four isometric views (camera orbit about the kit centre, kit in view, back to the start, AR / Quick Look presentation, never against the user's orbit); labels on top of their components (Stage Filter 1 under its stack), never overlapping; ✋ 0.2 s hold and its response at 30 / 15 / 8 Hz, thumbs unchanged; the summary table without a scroll box at 1920 × 960, 1366 × 657 and 820 px — and updates sections 7, 22 and 23). **365 checks in v4.3** (24 + 341; v4.3 adds the 16 checks of section 23 — step 1: the 11 filter-section joints on the CAD edges, each once, with their three views and sentences; step 16: the M25 names everywhere, the purchasing record, the scaled gland; step 20: the step-18 bit, the bit holder extension and the compact right-angle adapter, clear paths, text and voice; the parts kit turning with four non-overlapping labels, waiting while the view is orbited, its Quick Look loop with label boards, identity on the steps; the kit in WebXR AR under the anchored stage and ⟳ about the anchor in a step; Production locked before START for every input, one session per Start; the verification: incomplete unit — BACK TO ASSEMBLY blocked with highlighted rows and kept selections, Select all pending, saved, the clean production screen; completed unit — checked by default, an unchecked step needs an observation and makes the unit INCOMPLETE; Training unlocked — and the 2 verification checks of the calculations (§ 17), and updates sections 8, 14, 15, 20, 21 and 22). **347 checks in v4.2** (22 + 325; v4.2 adds the 20 checks of section 22 — step 1: ten joints each drawn once, the gauge box loop of six, the overview / close-up camera, 2× with the voice in sync, the joint growing in the app; step 15 label under the insert in every view; step 16 gland in the data and the model; step 20: all eight screws driven by the drill, the right-angle attachment in the app; the PAUSED / RESUMED badge; the ✋ open palm on real landmarks and its trigger timing (activation, one toggle, landmark loss, re-arm); production: ✋ stops and restarts the session timer; AR under emulation: surface detection, preview, Place here, anchor, rotate, reset, reposition; the Quick Look plane anchoring — and updates sections 8, 14, 20 and 21). **327 checks in v4.1** (22 + 305; v4.1 adds the 10 checks of section 21 — the step 1 joints on the Filter Base top edges and the gauge box only, seen from above, criteria as in the brief; the in-house labels in the data and the panels; the supplied female connector (converted extents, nodes, lever open / locked, fit checks); the step 19 plate at rest until picked up and never faster than 0.5 m/s; the step 27 leader on the installation location without side changes; the header without component data — and updates sections 14, 17 and 20). **317 checks in v4.0** (22 + 295; v4.0 adds the 21 checks of section 20 — caulking inspection points, joints and criteria, step 15 lock order and 2× playback, the female connector and the label order of step 16, the plate carried from the worktable, the step-13 drill in step 20, in-house / provided-with hardware data, the clip nuts as one item, the tapping step removed and the 43:45 plan, the header and section switch, and Unit Installation Production end to end: Start, automatic advance at the planned times, planned-time playback, pause, over target, Finish (completed / incomplete), reload resume, the dashboard, a step without a planned time — and updates sections 14–19 for the 37 steps). **276 checks in v3.0** (22 + 254; v3.0 adds the 13 checks of section 17 — hardware tray and purchasing rows for every hardware step, *Not provided* for missing data, the clip-nut preparation entry, the step 15 / 16 texts without crimping, the unit turned over in steps 20–21 and upright again, the silicone-only gasket, the WORK AREA guided tour and its controls, the step filter — and updates the unit checks for the new step titles). 263 checks in v2.9 (22 + 241; v2.9 adds: the 45:00 plan file and m:ss display, plan / elapsed / remaining / schedule calculations, ✋ palm-up classifier, 0.6 s trigger and pause / resume end to end with exact frame, Space / Resume and the swap option, unit pause with the run clock running, terminology / thread texts, the planned time and smaller type on the step card, collapse, the plan panel, Delete unit — confirmation, cancel / Escape, double click, in-progress run stopped, failure, API mode — and the 11 AR checks). 234 checks in v2.8 (19 + 215; v2.8 adds: cycle target, the brief's bottleneck example, minutes, recorder completion rules, left hand, both hands, opposite gestures, ☝ replay, gestures on the camera overlay with one camera, the Step 40 finish flow, minutes in the dashboard, the new charts, the footer). 221 checks in v2.7 (14 + 207). 187 checks in v2.6 (v2.6 adds: the inspection orbit and its highlights, voice cues of
steps 1 and 17, the impeller guard screws and drill, the anchored step label, the step-16 reference view, the calls to
action). 180 checks in v2.5 (v2.5 adds: marker, GND insulation, insulated ferrules, terminal numbers
one at a time, step 17 views, bellmouth machine screws, rivet-gun roll, coil and cable ties, level sticker and gauge
reading, the new step order, FBF / clamp visibility, the storage step). 171 checks in v2.4 (v2.4 adds: the 41 unit recordings and their playback, lateral L-connector
view, outward marks, terminal numbers at the drawing positions, actuator buttons, screwdriver and cutter / stripper,
1.5 in cutback, hood + gland and connector labels, bellmouth without nuts and lifted before turning, filter label
dimensions, door silicone outside the frame, cable / connector synchronisation, data-tag rivets, gauge check, text
notation and the automatic restart). 157 checks in v2.2 (145 in v2.1; v2.2 adds the CAD revision, removed operations, HT200 + ratchet, bench
sub-assembly, motor leads + crimper + pending terminations, connector engagement, filter labels, door clip nuts /
gasket / silicone / kit position, decal dimensions, tapping, wrench hold, rotation + airflow indicators, Fibre Bed
Filter naming and the gauge order):

* **Viewer & data** — loads without errors; geometry of all 220 parts within tolerance of the B-rep (max 0.25 mm measured).
* **Exploded view ×6 (v2.1)** — all 208 displacement vectors keep their direction; 191 are exactly 6× the
  pipeline vectors (2× v2.0), the 17 longest follow the soft cap; measured scene offsets equal the displayed vectors; every component back at its
  exact CAD position after the final step; per-step USDZ export for Quick Look.
* **Synchronisation** — positions, highlight, BOM row, step card and spoken script (same component, quantity,
  target, direction, repeat note) for all 69 steps.
* **Manual navigation** — buttons and boundaries, disabled NEXT on the final step, **no automatic advance**
  after the animation and the narration have finished, natural-voice recording played once while the step
  loops, PREVIOUS during an animation, 6 rapid clicks (no recording ever starts for a step already left),
  a deliberately slow download for a step the user has left is never played.
* **Natural voice (v1.4)** — auto-start with the recording whose text equals the step's script, pause →
  resume from the same point, live speed 1.25× and volume 60 % (remembered, no restart), replay from 0,
  mute (stops at once, nothing on later steps), unmute, next-step preload without interruption, keyboard,
  natural voice selected by default with browser voices as alternatives, switching engines without overlap,
  a browser voice chosen in v1.1–v1.3 does not replace the natural voice, blocked-until-gesture, works without Web Speech, no audio and no speech → controls disabled.
* **Browser-voice fallback (v1.4)** — recordings unreachable → notice + Web Speech voice with the v1.1–v1.3
  behaviour (sentence pause/resume, replay, once per step, best voice); a single missing file (HTTP 404)
  falls back for that step only; no recordings and no speech → explicit message, navigation unaffected.
* **Recordings (v1.4)** — 72 entries for 72 positions with exactly the spoken script; every MP3 served as
  `audio/mpeg`, decodes with its listed duration; voice / loudness metadata; real playback of a recording
  runs in real time to its end.
* **WebXR AR** under the Immersive Web Emulation Runtime — hit-test, placement, NEXT + narration +
  scaling inside AR, clean exit; the gesture camera is released during the session and resumes after it.
* **New STEP integration (v1.2)** — source file and verified structure map, all 220 parts named, BOM shows
  names, instruction length limits, no part numbers read aloud (card text and, since v1.4, the spoken script:
  ≤ 30 words, no "(1/2)" marks).
* **Gestures (v1.2)** — classifier on **real MediaPipe landmarks** of public test images (thumbs up, thumbs
  down, tilted ±25°, left hand, fist, pointing, victory, open hand); trigger state machine (one frame never
  fires, a held gesture fires once, re-arm only after neutral); handedness mapping incl. mirrored input;
  end-to-end with Chromium's fake camera and a scripted tracker: right thumbs up / down navigate exactly
  once and stop the previous narration, left hand ignored, swap option, gesture during an animation,
  boundaries, button and gesture share `App.next()`, disable releases the camera, permission denied and no
  camera API leave the buttons working.
* **Automatic camera (v1.3)** — targets for all 69 steps from `steps[k].nodes`; ≥ 8 different viewpoints;
  first / single part / fasteners / large part / sub-assembly / motor area / spread rivets / final step: every
  component inside the uncovered view; smooth orbit (no jumps); a full loop cycle goes out and back, PREVIOUS
  without snap-back; orbit and zoom pause it, Refocus and the next step resume it; it follows button, key and
  gesture navigation; narration still once per step; on/off toggle remembered.
* **AR in Chrome (v1.3)** — capability states for Android Chrome with / without ARCore, camera denied,
  embedded page, desktop Chrome, iPhone, non-HTTPS; unsupported browser shows *AR options* with the reason;
  camera overlay with Chromium's fake camera (labelled *not AR*, gestures paused and resumed); WebXR session
  shows *AR active* and hands the camera to the device.
* **Branding & BOM (v1.3)** — *Mist-Fit 550* in title, header, overview and details; neither `MF-550-210-B` nor
  the STEP file name in any visible text, tooltip or dialog; no hierarchical item numbers in the BOM, parts
  list, step card, details or balloons; 78 internal item keys, parent links and part numbers intact; BOM row
  selection, highlight and *Go to step* work. v1.4: AEROEX symbol in the header (proportions identical to the
  artwork, before the product title) and on the loading screen; favicon / touch icons load; originals kept.
* **Performance (v1.5)** — automatic profile from the WebGL renderer (Pi 5 / Pi 4 / llvmpipe / SwiftShader /
  desktop / Mali / small CPUs); the Balanced and Low models have the identical node tree (names, BOM ids,
  transforms, materials) with component bounds within the stated tolerance; precomputed camera plans equal
  the runtime planner for 6 steps × both ghost options, and a plan file for another model is ignored;
  `?profile=balanced` / `low` apply model, pixel ratio, MSAA, frame cap, edges, blur, gesture rate and camera
  size; on-demand rendering (no draws while still, a BOM selection draws, an animation draws every frame);
  **no stale transforms**: every world matrix at 6 poses equals a full recomputation, and the analytic floor
  lift equals the bounding-box lift; async (worker) hand tracking keeps one frame in flight and drops late
  results; the dashboard is hidden until Ctrl+Shift+P; *Display quality* options; `?bench` reports 6 phases.

`ONLY=gestures npm test` runs one section (`viewer`, `navigation`, `integration`, `gestures`, `ar`, `camera`,
`archrome`, `branding`, `voice`, `perf`).
Performance measurements (not pass/fail): see [docs/performance-audit.md](docs/performance-audit.md) — the
harness scripts are described there.
The suite replaces MediaPipe with a scripted tracker (real landmark fixtures), so it runs without the
network. The real library and model are checked on the deployed site in a desktop browser: both load over
HTTPS, the Hand Landmarker labels MediaPipe's own `thumb_up.jpg` test image as a *Right* hand and the
classifier returns *thumbs up* for it. A live webcam test needs a person in front of the camera (§ 9).

---

## 9. Limitations

* The STEP file has no assembly order, mates, descriptions, materials or revisions (see § 2, § 4.4, § 5).
* Suppressed or hidden components that SolidWorks did not export are not in the file and therefore not in the BOM.
* The purchased fan unit is shown as one component; its internal geometry is the vendor's simplified model.
* Real hardware devices were not available in this environment: the AR flow was verified with WebXR
  emulation (IWER) and the USDZ was generated and inspected, but not opened on a physical iPhone/Android device. Test on target hardware before release.
* Quick Look shows the animation only; per-step navigation, narration and BOM interaction are web-only on iOS.
* v4.3 parts kit in AR and the AR rotation about the anchor in every step: verified under WebXR emulation (IWER: labels in
  the overlay, the kit turning under the anchored stage, ⟳ about the anchor point with no vertical displacement) and the
  kit's Quick Look file generated and inspected (looping turn, label boards) — **not on physical devices**. Validate on a
  supported Android phone (Chrome, ARCore: WebXR hit-test, anchors and DOM overlay) and an iPhone / iPad (Safari, AR Quick
  Look) before release: placement stays put while the kit turns, labels readable, ⟳ in several steps.
* v4.4 kit views in AR: the four views are presented by the turntable (the viewer walks freely); verified under WebXR
  emulation and in the generated Quick Look file only. The dashboard's two-column layout needs a window ≥ 1100 px wide; on a
  narrower screen (tablet portrait, phone) all 37 rows are in one column and the page scrolls. The ✋ 0.2 s hold was measured
  with the trigger simulation and scripted hands — try it with a person in front of the target camera.
* v4.3 verification: stored with each unit on this device (IndexedDB), or sent to the API with the recorder's PUT when an
  API is configured — reading a record back on the dashboard then needs `GET /api/assemblies/:id` from the backend.
  The production "Start next unit" gate checks this device's records.
* v2.9 AR for the unit installation was verified with WebXR emulation (IWER) and a simulated iPhone browser (Quick Look
  dialog, USDZ generated and its contents checked) — not on a physical ARCore phone or iPhone, and the unit USDZ files
  were not opened in Quick Look here. Follow the AR test procedure in § 7 on hardware before release.
* v2.9 ✋ palm-up pause: verified on synthetic palm-up poses built from real MediaPipe landmarks (rotated in 3D) and
  end to end with scripted hands, not with a person in front of a camera. Adjust `palmMaxTiltDeg` / `palmMinReach`
  (`GestureClassifier.js`) and the 0.6 s hold (`CONFIG.gestures.trigger.holdMs.palm`) on the target device if needed.
* Natural voice (v1.4): the recordings were checked objectively (speech recognition, loudness, pace — see
  `docs/narration-review.md`) and the voice was chosen from listening samples, but the full set was not
  listened to on the target devices in this environment — do a listening pass before release. Kokoro is a
  strong open model, but the best commercial voices (e.g. Google Chirp 3: HD) are still somewhat more
  expressive (§ 0.1). The browser voice used as fallback depends on the browser (see § 0.4). The first
  narration after opening the page waits for one click/tap (browser autoplay policy); iPhone/iPad ignore
  the in-app volume slider (hardware buttons), so it is hidden there.
* The README screenshots were taken with version 1.0.
* Only the AEROEX symbol was supplied; the horizontal AEROEX Technologies logo (wordmark) is not used (§ 0.1).
* Gestures: hand tracking was verified on still images and with an emulated camera, not with a person in
  front of a physical webcam in this environment — try it on the target device and adjust
  `CONFIG.gestures.trigger` / `classifier` if needed. Lighting, distance (≈ 0.4–1.5 m) and a visible wrist
  matter. The thumb direction is judged against the camera image, so keep the phone / webcam upright.
* Gesture control and WebXR AR do not run at the same time (one camera); Quick Look on iOS pauses it too.
* MediaPipe and its model are loaded from jsDelivr and Google's model storage on first use (≈ 4 MB library
  download compressed + 7.5 MB model, cached by the browser); self-host them for offline sites (§ 0.3, and [docs/raspberry-pi.md § 5.2](docs/raspberry-pi.md#52-run-locally-no-internet-on-the-shop-floor) since v1.5).
* Sub-assembly names are derived from their largest part — the STEP files contain no sub-assembly names.
* WebXR AR was verified with the Immersive Web Emulation Runtime and the capability logic with simulated
  Android / desktop / iPhone browsers, not on a physical ARCore phone in this environment.
* Automatic camera: 6 steps fit parts inside the housing (no clear outside view — x-ray highlight; listed in
  `docs/camera-review.md`). Long approach paths start outside the close-up and enter the view.
* The camera overlay is not AR (no tracking); on a computer it uses the same webcam as gesture control, so
  gesture tracking pauses while it is open.
* Raspberry Pi (v1.5): **no Pi was available in this environment**, so frame rates on a Pi 5 / Pi 4 were not
  measured. The improvements were measured in headless Chromium (workload, main-thread time, software
  rasteriser) — see `docs/performance-audit.md`. Run `?bench&profile=legacy` and `?bench&profile=balanced`
  on the Pi for the real before/after numbers (`docs/raspberry-pi.md` § 6). The 30 fps target is an
  engineering target, not a measured result.
* Draw calls stay at 228–281 per frame on the Pi profiles: every component remains a separate mesh so it can
  be selected, highlighted and animated on its own. Batching identical fasteners (instancing) would cut
  ~150 more but needs per-instance highlight and animation — not done in v1.5.
* On a Raspberry Pi the AR button offers the camera overlay (Chromium on Linux has no WebXR
  `immersive-ar`); the app has no marker or image tracking.
* Software rendering is detected from the WebGL renderer string (SwiftShader, llvmpipe, …).

## Changelog

* **4.4** — Parts kit visualization, tool animation refinement, gesture optimization and dashboard enhancement (see § 0.v44):
  kit labels on top of their components (anchored to the geometry), the kit turn 15 % slower, four looping isometric views
  (camera orbit in 3D, turntable presentation in AR / Quick Look); step 20 extension into the chuck, coaxial; right-angle
  screws in one track, translation between screws, one 30° turn; the drill foot colour fix; ✋ hold 0.2 s; the summary table
  without a scroll box (two halves on a short window). Tests: section [24].
* **4.3** — Parts kits, assembly accuracy and production validation (see § 0.v43): parts kit turning about its centre with four
  component labels, in 3D, WebXR AR and Quick Look; AR rotation about the anchor in every step; step 1 — 11 filter-section
  caulked joints; step 16 M25 cable gland (renamed everywhere, model scaled, purchasing as supplied for the gland); step 20
  with the step-18 drill and 1/4 in hex bit (bit holder extension, compact right-angle adapter); Production START mandatory;
  post-assembly verification on the dashboard (checklist, observations, operator, BACK TO ASSEMBLY validator). Tests:
  section [23] and `tests/analytics.test.mjs` § 17.
* **4.2** — Animation refinement, gestures and AR (see § 0.v42): step 1 caulking — every joint drawn once, all six gauge box
  joints, 2× playback with the voice in sync; step 15 label under the insert; step 16 M25 cable gland (supplied M20 gland
  scaled); step 20 all eight screws with the drill (right-angle attachment for four); ✋ open palm shown to the camera
  toggles pause / resume in Training and Production, the production timer stops while paused; AR surface detection,
  preview, Place here, anchors, rotate 45°, reset; Quick Look plane anchoring. Tests: section [22].
* **4.1** — Precision refinement (see § 0.v41): step 1 caulking on the Filter Base top edges and the gauge box joints; step 19
  plate start (no frame-switch jump); step 16 female connector from the supplied `mhv_06_lg25.stp`; AEROEX in-house supplier
  convention for 12 items including four labels; step 27 label anchored at the installation location; header without
  component data. Tests: section [21].
* **4.0** — Unit Installation Training and Production (see § 0.v40): production bar (Start, 45:00 timer, planned-time
  playback and automatic advance, Finish saved as completed / incomplete through the RunRecorder, resume after reload,
  dashboard mode and status); Parts Assembly no longer offered, header without steps / phases; step 1 caulking
  inspection; step 15 locks each terminal at once and plays at 2× (former step 16 merged); step 16 female ILME connector
  and its labels; step 19 plate from the worktable in view; step 20 step-13 tool; AEROEX in-house supplier, motor sticker
  provided with the motor, clip nuts one item; tapping step removed (37 steps, plan 43:45). Tests: section [20].
* **3.2** — Work area measured on the six bench photographs (see § 0.v32). Tests: section [19].
* **3.1** — Work-area camera and narration, clip nuts in one step, hardware panel on the left (see § 0.v31): all 14 clip
  nuts installed in step 2 (39 steps), WorkAreaPerspective camera with a glide entry and per-section natural-voice
  narration with controls, hardware panel below the step card, step 16 reference view and push arrows, steps 19–20 solid
  supports from the measured plate underside, step 21 drill with turning chuck and bit. Tests: section [18].
* **3.0** — Hardware identification and work area (see § 0.v30): hardware panel (pictures, quantities, supplier #,
  vendor P/N, "Not provided") and "Hardware & purchasing" in the step card from one record per item
  (`assets/unit/hardware.json`, purchasing source `pipeline/unit/data/hardware-purchasing.csv`); BOM data sheet with the
  same purchasing data; *Before you start* with the clip-nut preparation (8 / 4 / 2 for steps 2 / 11 / 24, nothing
  installed); WORK AREA view of the assembly bench from six photographs with a guided tour, step highlight and links to
  the steps; step 15 strips 1/4 in and inserts the bare conductors (no ferrules, no crimping), step 16 locks the
  terminals; step 20 turns the whole unit over (rigid carrier, stage-frame keys, static worktable) before the plate
  assembly is lowered in; step 21 drives the screws from the top and turns the unit upright; step 25 applies only the
  black silicone (tape pre-applied). Tests: section [17] (`ONLY=v30`) and the updated unit checks.
* **2.9** — Advanced interaction, production time management, dashboard and AR (see § 0.v29): step 17 warning label
  cropped to the label and applied flat; *sheet metal screws* in steps 18, 19, 21 (text, narration, hardware, report);
  #8-32 UNC (step 29) and 1/4 in NPT (step 33) in text, tap labels and narration (5 recordings re-generated); ✋ open
  palm facing up (either hand, 0.6 s, debounced) = pause / resume at the exact frame with camera and narration, same
  as Pause and Space (animation only: the run keeps timing); collapsible step card with smaller type; 45-minute cycle
  plan (40 planned step times = 45:00 exactly, docs/cycle-plan-45min.md) in the step card, AR and dashboard (m:ss
  display, Cycle plan vs actual panel: planned, elapsed, remaining, schedule status, progress, timeline); dashboard
  *Delete unit* (selected unit only, confirmation, local or `DELETE /api/assemblies/:id`, in-progress run stopped in
  the assembly view); every unit step in AR — WebXR panel with instruction, specs, planned time, Replay, Pause / Resume,
  tracking-lost / system-end handling; AR Quick Look per position with the step's own motion baked from the tracks
  (`js/ar/UnitQuickLook.js`); help text updated. Tests: unit AR section [16], palm classifier / trigger / end to end,
  plan calculations, delete flows (local, failure, API).
* **2.8** — Production update (see § 0.v28, § 11): green-dot-only run indicator (no elapsed time in the operator view;
  background timing unchanged; replay is not a new visit; a hand in view is activity); Step 40 → FINISH RUN → Assembly
  Run window in finish mode → explicit Confirm completion (idempotent, saved before anything else, retry on failure)
  → back to the overview → Start next unit (new run id); gestures with either hand (symmetric classifier, one action for
  both hands, opposite gestures ignored) plus ☝ index finger up = replay the step animation; gestures on the camera
  overlay's own stream (no second camera) with the hand skeleton on the picture; dashboard: minutes everywhere,
  3 h target cycle time (`cycle_target_sec` in the targets file), bottleneck = longest step, charts *Step duration by
  unit* and *Units developed vs time per unit*, technical footer lines removed (console only), live refresh after a
  completion (BroadcastChannel); tests: calculation checks 14 → 19 (cycle target, brief example, minutes, recorder
  completion rules), section 8 (left hand, both hands, ☝), section 10 (gestures in the overlay, one camera), section 15
  (finish flow, minutes, new charts, footer).

* **2.7** — Assembly & Performance Dashboard (see § 0.v27, § 11): run timing of the unit installation (RunRecorder:
  auto-start at step 1, explicit Complete run, visible / active time per step visit, idle and rapid-navigation rules,
  refresh resume), IndexedDB store, DataService (this device / assembly API with a configurable base URL, documented
  contract), engineering targets file (empty), dashboard page with KPI cards, summary table and two SVG charts; run
  chip and panel in the header, *Dashboard* button; no automatic restart while a run is timed; tests: 14 calculation
  checks (`tests/analytics.test.mjs`) and section 15 (run timing, dashboard, empty / error states, API mode).
* **2.6** — Targeted inspection and assembly improvements (see § 0.v26): 231 parts (four impeller guard machine screws
  added to the CAD at the guard's corner holes); step 1 inspection orbit with bend and rivet highlights; step 18 guard
  positioned, aligned and fastened with four screws and the drill; step 16 reference view for terminals 4–6; step 17
  labels held until their sentence has been spoken; electrical-verification label anchored on screen; a call to action
  per step in the step list; narration cues (generator pads the pause before a cued sentence); the four stale
  recordings of v2.4 step names removed; tests extended (section 14).
* **2.5** — Targeted improvements (see § 0.v25): 40 steps; orange marker; GND insulated until stripped; insulated
  (blue-collar) ferrules; terminal numbers one at a time with their button locks; step 17 reference view and label
  views; bellmouth screws = the step-21 machine screw model (CAD merge); rivet gun turned 90°; coil and cable ties after
  the ZipTieLocation photograph; gauge level sticker, pointer and its reading in the electrical test; Fibre Bed Filter
  before the electrical test and removed after it, clamp packed separately; new storage step (pallet rack, five
  instanced copies, carried unit); stickers appear only when applied; tests extended (section 14).
* **2.4** — Complete assembly workflow improvements (see § 0.v24): 39 steps, 227 parts; natural recorded voice for
  the unit tutorial (41 recordings) and automatic restart after the final step; ILME TMAV 06 L25 hood + M20 gland and
  CSHM 06 insert with six actuator buttons from the supplied STEP files; 1.5 in jacket cutback, cut / strip with a
  generic cutter / stripper and crimping in one step; top view with terminal numbers; supplied screwdriver for the PE
  screw and the insert screws; connector labels; bellmouth with six machine screws (no nuts), plate lifted before it
  is turned; filter label dimensions until the filter is in; door silicone outside the frame; data tag riveted with
  sharper labels; cable / connector synchronised in the coil; gauge check before the electrical test; gauge-box rivet
  step removed; concise inch-fraction texts; tests extended (sections 12 and 14).
* **2.3** — Main-unit assembly refinement (see § 0.v23): 40 steps; clip-nut verification text; black L-connector with
  HT200 on its thread; motorized impeller on a worktable (bench sub-assemblies with rotation, worktable prop), torque
  wrench, rotation-arrow sticker, cable tie; cable routed before the bracket is fastened; jacketed motor cable with
  hood, jacket / insulation stripping, twisted pairs, 0.50 in minimum dimension; connector hood (approximate) and data
  tag added to the CAD (225 parts); bellmouth on its plate first; soft highlight; door gasket tape + silicone;
  brackets tapped on the worktable; back-panel labels; cable coil with two cable ties; gauge hole tapped and gauge
  before the electrical verification; listen check with icon; step label beside the model; tests updated (section 14).
* **2.2** — Main-unit process update (see § 0.0): `_03` CAD + connector insert, bench sub-assembly, motor leads,
  crimper / ratchet / tap drill, gasket and sealants, filter labels, dimension call-outs, airflow indicator, Fibre
  Bed Filter, removed operations; attached effects, staged parts with holds and explicit kit positions in the
  runtime; tests extended (section 14).
* **2.1** — Unit tutorial refinements: build-time per-operation camera shots (overview → approach → close-up of
  every fastener / tool → result; line of sight and camera position collision-checked) followed at run time by
  `UnitCamera.update()` with smooth orbiting blends, manual control never overridden, Refocus / loop restart back
  to the plan; stricter collision rules (clip slides without the mating sheet, tool retract sweeps, every tool-path
  segment, hops routed around the unit, full wrench stroke); base clip nuts from below; impeller sub-assembly
  raised from below (relative motions checked); Phase 3 bracket first; 10 pre-installed back-panel rivets; drill
  body fixed + orange rotation arrow (`spinArrow` fx), clockwise tightening sense; rivet-gun materials; exploded
  view ×2 (parts `explodeScale` 6 + soft cap, unit kit ×2 capped); neutral warning colour, flags and *check* badges
  off the operator UI; decals fade in x-ray steps; camera plans regenerated; tests extended (sections 2 and 14).
* **2.0** — Unit installation tutorial (32 steps, 9 phases) from the grouped assembly with the supplied tools,
  decals, hardware specifications and an engineering report; collapsible side panel; faster gesture trigger.
* **1.5** — Raspberry Pi performance: High / Balanced / Low profiles with automatic detection (WebGL renderer),
  Display quality setting, `?profile=` (incl. `legacy` = v1.4 behaviour); simplified Balanced (0.2 mm target) and Low
  (0.45 mm target) models with verified identical node tree (`tools/optimize-model.mjs`); on-demand rendering, 30 fps
  cap, pixel-ratio / render-scale / MSAA per profile; precomputed automatic-camera plans
  (`tools/precompute-camera.cjs`); transforms recomputed only for moved components; analytic floor lift;
  callouts re-projected on drawn frames; CAD edges in idle slices and per-profile scope; loader removed after
  start; hand tracking in a Web Worker with per-profile rate; camera-overlay resolution per profile; development
  dashboard (Ctrl+Shift+P / `?perf=1`); on-device benchmark (`?bench`); software-rendering notice;
  `docs/raspberry-pi.md`, `docs/performance-audit.md`; tests extended (section 13).
* **1.4** — Natural neural-voice narration: 72 pre-recorded MP3s (Kokoro-82M, voice *Heart*, en-US),
  natural spoken script built from the same step facts as the card, IPA pronunciation lexicon, loudness
  normalisation, recording pipeline + speech-recognition review (`tools/narration`); new narrator with recorded
  voice first and Web Speech fallback (missing file, network, unsupported audio, stale script), next-step
  preload, in-memory cache, stale-download guard, resume from the same point, live speed, volume control;
  the voice choice is stored under a new key, so a browser voice picked in v1.1–v1.3 does not hide the natural
  voice; AEROEX symbol in the header and loading screen, favicon and home-screen icons (originals kept); MP3 MIME
  type in `tools/serve.mjs`; on-screen notices no longer intercept taps on the step buttons; tests extended
  (natural voice, fallback, recordings, branding).
* **1.3** — Visible product name **Mist-Fit 550** (STEP file name no longer displayed); BOM, parts list,
  step card, details and balloons without hierarchical item numbers (internal keys unchanged); AR button with
  capability states (supported / needs permission / unavailable / active) and direct WebXR start in Chrome;
  camera-overlay fallback labelled *not AR*; one camera user at a time (AR, overlay, gestures); automatic
  close-up camera for every step (`CameraController`, sight-line tests on the CAD triangles, manual override,
  Refocus, on/off); fix: animation phases start from the current pose (loop out *and* in every cycle, no
  snap-back on PREVIOUS); `docs/camera-review.md`; tests extended.
* **1.2** — New authoritative STEP `MF-550-210-B_MIST_FIT_550_FINAL_NAMED.STEP` (same geometry, named
  components; hierarchy and part numbers kept through a verified structure map); component names in BOM,
  card, balloons and voice; short step titles and one-line instructions spoken exactly as displayed;
  continuous loop of the current step's animation; hands-free navigation with right-hand thumbs up / down
  (MediaPipe Hand Landmarker, stabilised one-shot trigger, camera lifecycle shared with AR); central
  `App.next()` / `App.prev()` for buttons, keys, AR overlay and gestures; tests extended (real-landmark
  fixtures, gesture end-to-end).
* **1.1** — Voice-guided narration for every step (Web Speech API; Play/Pause/Resume, Replay, Mute,
  voice & speed); strictly manual NEXT STEP / PREVIOUS STEP navigation (autoplay removed); exploded-view
  distance ×3 for hardware, parts and sub-assemblies; framing beside the step card; Quick Look of the
  current step; AppState store; tests extended to 38 checks. The pre-built full-sequence USDZ (1×) was
  removed — it is generated on the device, or rebuilt with `npm run build:usdz`.
* **1.0** — STEP → GLB pipeline with geometric disassembly analysis, interactive BOM, exploded view,
  69-step sequence, WebXR AR and AR Quick Look.

## 10. Third-party components

three.js r187 (MIT, vendored) · **Kokoro-82M** voice model (Apache-2.0; used offline to record the narration,
not shipped) · kokoro-onnx (MIT) · misaki G2P (Apache-2.0) · espeak-ng (GPL-3.0, only as misaki's fallback
phonemizer inside the offline recording tool; not distributed with the app) · NVIDIA Parakeet-TDT 0.6B v2 via
sherpa-onnx (CC-BY-4.0 / Apache-2.0; optional review tool only) · OpenCascade Technology via cadquery-ocp (LGPL-2.1 w/ exception / Apache-2.0) ·
gltfpack / meshoptimizer (MIT) · trimesh (MIT) · Embree (Apache-2.0) · MediaPipe Tasks Vision + Hand
Landmarker model (Apache-2.0, loaded at runtime when gesture control is enabled) · Playwright, IWER (dev/test only).

**Supplied models (v2.4).** The ILME TMAV 06 L25 hood with M20 gland, the CSHM 06 insert and the screwdriver
(`Vykrutka.STEP`) are STEP files supplied by the customer for this project; they are converted, not redistributed
separately. The wire cutter / stripper is a generic model built in `pipeline/unit/build_hand_tools.py`.

**Torque wrench model (v2.3).** This work is based on "Torque Wrench"
(https://sketchfab.com/3d-models/torque-wrench-6c03d41877604eeba06f316666728f3c) by Pollymeowth
(https://sketchfab.com/pollymeowth42) licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/).
Changes: re-framed and scaled in `pipeline/unit/build_torque_wrench.py`, combined with the deep socket of the
supplied drill model (`public/assets/unit/tools/torquewrench.glb`).

## 11. Assembly & Performance Dashboard

**Where.** `public/dashboard.html` (live: https://opinofaeroex.github.io/mf550-assembly/public/dashboard.html), opened
with the *Dashboard* button in the header of the assembly view or the link in the run panel; *Back to assembly* returns
to the step that was open. It is a separate, light page (no 3D model is loaded), so it never slows the assembly viewer.
Workflow: the **unit installation** (39 steps since v3.1, read from `assets/unit/assembly.json` — never a separate step list).

### 11.1 Data architecture

| Piece | File | Role |
|---|---|---|
| Run timing | `js/runs/RunRecorder.js` | Listens to the central navigation (Sequencer `change`) and operator input; writes one run record per assembly run. |
| Store | `js/runs/RunStore.js` | IndexedDB `mf550-assembly-runs` / store `runs` on the device (in-memory fallback, reported as *not kept*, where IndexedDB is blocked). |
| Data service | `js/runs/DataService.js` | `analytics()`, `summary(id)`: mode **local** (this device) or **api** (backend); `pusher()` sends runs to the API. |
| Calculations | `js/runs/analytics.js` | Pure functions (no DOM): summaries, totals, bottleneck, units per day, history. A Node backend can import it. |
| Targets | `assets/unit/step-targets.json` | v2.9: `cycle_target_sec` = the overall target cycle time (**2 700 s = 45:00 per unit**, the one central value); `targets` = the planned seconds of every step (40, adding up to exactly 45:00) and `basis` = why — [docs/cycle-plan-45min.md](docs/cycle-plan-45min.md). (v2.8: 3 h, no step targets.) |
| Dashboard | `dashboard.html`, `js/dashboard/main.js`, `js/dashboard/charts.js`, `css/dashboard.css` | Page, state, SVG charts; the app's tokens and components (`app.css`). v2.9: *Cycle plan vs actual* panel, *Delete unit* (confirmation dialog, `DataService.delete`, `RunStore.delete`, channel message `{ type: 'deleted', id }` → `RunRecorder.discard`). |
| Run controls | `js/ui/RunControls.js` | v2.8: the header dot (grey / green / completed) and the Assembly Run window: serial number, steps completed, Complete run / Abandon run, *finish* mode after step 40 (Confirm completion → saved → Start next unit). No time is shown. |

**Configuration** (`js/config.js`, `CONFIG.dashboard`): `apiBaseUrl` (`''` = this device only), `idleMinutes` (5),
`minStepSeconds` (1.5), `heartbeatMs` (5000), `targetsUrl`. No API key or credential is stored in the frontend.

**Backend.** None existed, and GitHub Pages serves static files only: with `apiBaseUrl` empty every station sees only
its own runs (one browser profile on one device), and clearing the browser's site data deletes them. Shared, multi-
station history needs a backend that implements § 11.3, hosted elsewhere, with CORS allowing
`https://opinofaeroex.github.io` (methods GET, PUT, DELETE; header Content-Type) and its own authentication in front of it
(network allow-list or an auth proxy — the static frontend cannot keep a secret). Set `apiBaseUrl` to its origin.

### 11.2 Assembly timing (definitions)

* **Run.** Starts automatically when **step 1** is shown and no run is in progress (opening a later step first records
  nothing). Ends only with an explicit **Confirm completion** / **Complete run** (status `completed`) or **Abandon run**
  (`abandoned`, never counted). v2.8: NEXT on step 40 (FINISH RUN, → key, thumbs up) opens the run window to confirm;
  the completed record is stored first (idempotent: one record however often it is confirmed), then the workflow goes
  back to the overview and the next run starts — with a new id — at step 1. While a run is timed the tutorial does not
  restart by itself. One run in progress per device; the unit serial number can be entered while it is in progress.
  The operator sees only the indicator dot, never a time.
* **Step visit.** From the moment a step is shown until another position is shown. Time counts only while the page is
  visible and the operator is active: after **5 min** without input (pointer, key, wheel, touch, gesture, navigation;
  v2.8: also a hand seen by gesture tracking) the rest of the gap is recorded as idle and not counted. A suspended timer
  never adds a jump (≤ 5 s per tick). Showing the same step again (Replay, P key, ☝) continues the visit (v2.8).
* **Completed step.** Left forward to the next step (NEXT, → key, thumbs up), or the final step when the run is
  completed on it, **and** at least 1.5 s of active time on it in total (otherwise it was passed through: rapid
  navigation). Leaving backwards or jumping elsewhere ends the visit without completing it. Re-entering a step adds a
  visit; the time adds to the same step — **one timing record per step per run** (actual = Σ of its visits).
* **Interruptions.** The open visit is saved every 5 s. After a refresh or crash the run is resumed and that visit ends
  at its last save (counted, `interrupted`); time while the page was closed is not counted.
* **Animation loops**, narration and camera moves are not navigation: they never create, end or extend a visit.
* **v4.5 — Unit Installation Production** times a step **continuously**: from its entry on the wall clock (pauses, a hidden
  page and inactivity included; no idle rule), the same value as the production bar's step timer; after a reload the visit of
  the same step continues from its entry. Each visit's time is also kept per production session (`by_session`). The record
  also carries `production_sessions` (start / resume), `pause_events` (with reasons), `production_pause_open`, `step_events`
  (external completions and corrections), `resumes`, `verification_history`, `production_history` (`js/runs/unitRecord.js`).
  Training keeps the rules above.

### 11.3 API (contract for a backend)

| Method | Path | Body / response |
|---|---|---|
| `GET` | `/api/assemblies/analytics?workflow=unit` | `analytics()` shape: `{ workflow, time_zone, cycle_target_sec, steps: [{ step_number, step_name, phase, phase_title, target_duration_sec }], runs: [completed runs in completion order: { id, unit_serial_number, status, started_at, completed_at, assembly_date, completed_time, total_duration_sec, steps_completed, steps_total, steps: [{ step_number, actual_duration_sec }] }], recent_runs: [{ id, unit_serial_number, status, started_at, completed_at }] }` |
| `GET` | `/api/assemblies/:id/summary` | `summarize()` shape: `{ id, workflow, workflow_version, unit_serial_number, status, started_at, completed_at, assembly_date, completed_time, current_step_number, total_duration_sec, total_target_duration_sec, total_target_source, steps_target_total_sec, total_variance_sec, steps_completed, steps_total, targets_set, idle_excluded_sec, interrupted_visits, bottleneck: { state: "step" \| "insufficient", step_number, step_name, actual_duration_sec, target_duration_sec, variance_sec, variance_pct }, steps: [{ step_number, step_name, phase, target_duration_sec, actual_duration_sec, variance_sec, recorded_sec, started_at, completed_at, visits, idle_excluded_sec, interrupted_visits, status }] }` |
| `DELETE` | `/api/assemblies/:id` | v2.9: delete ONE stored unit (run record) — the dashboard's *Delete unit*, after confirmation. 2xx = deleted, 404 = already gone (reported as such), anything else = nothing removed (shown, retry possible). No bulk delete exists. |
| `PUT` | `/api/assemblies/:id` | The run record (create or replace) — `{ id, schema: 1, workflow: "unit", workflow_version, steps_total, unit_serial_number, status, started_at, completed_at, updated_at, time_zone, idle_limit_sec, min_step_sec, steps: [{ step_number, step_name, active_ms, idle_ms, visits, first_started_at, last_ended_at, completed_at, interrupted, passed_through }], open_visit }`; answers 2xx. |

Durations in seconds (records: milliseconds), timestamps ISO 8601 UTC, dates `YYYY-MM-DD` in the station's time zone.
`null` = no valid value (never zero). Status values: `on_target`, `over_target` (v2.8), `bottleneck`, `no_target`, `pending`,
`in_progress`, `completed_external` (v4.5). v4.5 summary additions: per step `completion` (`tracked` / `external` / null),
`external`, `timer_state` (`green` / `orange` / `red` / `neutral`), `paused_sec`, `by_session`; per unit `steps_completed`
(tracked + external), `steps_completed_tracked`, `steps_completed_external`, `warn_share`, `sessions`, `pause_events`,
`pause_open`, `paused_sec`, `step_events`, `resumes`, `verification_history`, `production_history`. A unit with external steps
has no `total_duration_sec` in the history (part of its work was not timed). v2.8 additions are backwards compatible (new fields; the dashboard converts seconds to minutes itself).
v2.9: the summary has a `plan` object — `{ state, cycle_sec, planned_total_sec, planned_matches_cycle, elapsed_sec,
remaining_sec, earned_plan_sec, schedule_variance_sec, progress_pct, steps_completed, steps_total, current: {
step_number, planned_sec, recorded_sec } }` (`planOf()` in analytics.js; states `no_plan`, `not_started`, `on_schedule`,
`behind`, `over_target`, `completed_on_target`, `completed_over_target`).
The test suite runs a mock backend built on `analytics.js` (`tests/smoke.cjs`, `startMockApi`) to check the contract.
A failed request is shown with *Retry*; a failed `PUT` is kept on the device and sent again with the next update.

### 11.4 Calculations

| Figure | Rule |
|---|---|
| Step variance | `actual_duration_sec − target_duration_sec` — completed steps with a target only (positive = slower) |
| Status | `in_progress` (open step of a run in progress) · `pending` (not completed) · `no_target` · `on_target` (variance ≤ 0) · `over_target` (variance > 0) · `bottleneck` (the bottleneck step) |
| Total actual | Σ actual of the **completed** steps (missing steps are not zero) |
| Total target / target cycle time | v2.8: the overall target cycle time `cycle_target_sec` (10 800 s = **180.0 min**), authoritative; without it Σ step targets when **every** step has one, else *Not set* |
| Total variance / last build ± | total − total target — only when every step is completed and a total target exists |
| Bottleneck step | v2.8: the completed step with the **longest actual duration** (not the largest variance); a tie goes to the **lower step number**; shown with its minutes and, where a step target exists, target, variance and %; *Insufficient Data* without a completed step |
| Display | v2.9: every duration as **minutes:seconds** (`clock()`: 2 700 s → 45:00, 75 s → 1:15, 3 725 s → 1:02:05; signed −0:42 / +0:31) — exact for the 15-second plan; chart axes in minutes. (v2.8: minutes with one decimal.) |
| Plan (v2.9) | **elapsed** = Σ recorded time of the run (completed steps, steps passed through, the step in progress); **remaining** = cycle − elapsed (negative: *Over by*); **schedule variance** = Σ actual − Σ planned over the completed steps (> 0 *Behind schedule*, ≤ 0 *On schedule*); **progress** = planned time of the completed steps / Σ planned; a completed unit: *Completed within / over target* (elapsed vs cycle) |
| Units today / on date | unique **completed** runs whose completion falls on the selected date (local time zone); in-progress, abandoned and duplicate records are not counted |
| History (charts) | completed runs whose completion date is within the range (day / 7 / 30 days / all) ending on the selected date, in completion order |

### 11.5 Interface

Filters in one row (unit = run id, date, range); KPI cards (stat tiles, accent bar: green on / under target, orange
over target — the app's colours; the operator UI has no red); summary table in minutes with phase rows, sticky header
and TOTAL row; charts in plain SVG (no library), full width (v2.8):

* **Step duration by unit** — grouped bars: one group per workflow step (workflow order, step numbers on the axis, names
  in the tooltip), one bar per completed unit (chronological), minutes on the y axis, dashed step targets where set.
  Unit legend: the latest 4 units at first; click a unit to show / hide it (up to 8 at once, the validated categorical
  palette — a unit keeps its colour while shown); *Steps* view: all 40 or one phase; the chart scrolls horizontally
  when the groups need more room. Hover a step: every shown unit's minutes + the step target; click a bar: select that
  unit.
* **Cycle plan vs actual** (v2.9, the selected unit) — planned cycle, actual elapsed (with the step in progress and its
  time so far), remaining, schedule status (badge with icon and text), progress; a timeline from 0:00 to 45:00 (further
  when the unit runs over): *Plan* = the planned step times (39 since v3.1) end to end (completed part lighter, current step
  outlined), *Actual* = the recorded step times end to end (blue within the planned time, orange over it, the step in
  progress striped), the dashed cycle target; hover a segment for planned / actual / difference. Without a selected
  unit the plan alone is shown.
* **Delete unit** (v2.9) — next to the unit selector; removes the selected unit only after the confirmation dialog.
* **Resume unit** (v4.5) — beside Delete unit, only for an INCOMPLETE production unit: Production continues the same record.
* **Status column** (v4.5) — COMPLETED – TRACKED (dot = the step-timer state), COMPLETED – EXTERNAL, PENDING (a button on a
  finished incomplete unit: the external-completion verification); **Unit history** under the table: sessions, pauses with
  reasons, status changes.
* **Units developed vs time per unit** — two plots on one date axis (no dual y axis): minutes per unit (one dot per
  completed unit on its completion day, the target cycle time — 45:00 since v2.9 — as a dashed line) above, units completed per day (bars)
  below; every day of the range is shown, days without production stay empty. Hover a day: count, each unit's minutes,
  the day's average, the target; click a dot: select that unit. The header gives the units and the average of the period.

2 px surface gaps, 4 px rounded bar ends, ringed markers, hairline grid, tooltips, keyboard focus on bars and dots, a
data-table twin per chart. Responsive: 4 → 2 → 1 KPI columns, table and charts scroll horizontally. The dashboard
refreshes every 30 s while visible and at once when a run is completed in another tab of the same browser
(BroadcastChannel).

### 11.6 Known limitations

* No backend: without `apiBaseUrl` the history is per device and per browser profile; production-wide figures need §
  11.3 implemented and hosted. Clearing site data deletes the local runs.
* v2.9: the 45-minute plan and its 40 step allocations are a planning benchmark derived from the operations of the work
  instruction, not times measured on the shop floor; rebalance them in the targets file once real runs are recorded.
* Delete unit: with `apiBaseUrl` set, a run deleted from one station while another station is still timing it is not
  stopped there (the channel reaches only tabs of the same browser); that station would send it again with its next
  update. Delete in-progress runs from the station that times them.
* Time is screen time with an idle rule: work done with no input for more than 5 min on a step is partly left out
  (recorded as idle and shown in the summary); work on a step after leaving it is not attributed. Times depend on the
  operator using NEXT / FINISH RUN when a step is done. With the 45-minute plan (v2.9) no step is planned longer than
  3:30, so the 5-min idle rule rarely cuts real work; a hand seen by gesture tracking also counts as activity (v2.8).
* Gestures: not during WebXR AR (the browser gives the page no camera picture); the camera overlay uses the device's
  default rear camera, so on a tablet the hands must be in front of the rear camera.
* The 69-step parts assembly is not timed (decision for this release); the dashboard covers the unit installation.
* v4.5: RESUME UNIT and external completion were tested with this device's store; with `apiBaseUrl` set they use the same
  record and PUT, but the resumed record is read from the API only when it is not on the station (untested without a backend).
  The operator's name is optional free text — there is no sign-in, so it identifies, it does not authenticate.
