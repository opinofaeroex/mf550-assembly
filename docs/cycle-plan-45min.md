# 45-minute cycle plan per unit (v2.9, v4.0)

The production cycle target of one Mist-Fit 550 unit installation is **45:00** (2 700 s). It is split over the 37
steps by operation content — number of fasteners, tools, electrical work, labels and checks — in whole 15-second
steps. Since v4.0 the 37 planned times add up to **43:45**, within the 45:00 target (1:15 of slack). Source of truth:
`public/assets/unit/step-targets.json` (`cycle_target_sec`, `targets`, `basis`); `tests/analytics.test.mjs` (check 14)
fails if the sum exceeds the target.

* **Where it is shown.** The step card (*Planned time 1:15 · plan 20:15 → 21:30 of the 45:00 cycle* — planned values
  only, the operator view shows no elapsed time), the AR panel, the dashboard (*Target cycle time 45:00*, the
  *Cycle plan vs actual* panel and the *Planned* column of the summary table) and, since v4.0, **Unit Installation
  Production**: there each step is shown for its planned time and the session advances automatically to the next step
  when it runs out (the step animation is repeated or slowed to fill exactly that time; the 45:00 session timer runs
  from Start to Finish).
* **What it is not.** A planning benchmark set from the operations of the work instruction, not measured on the shop
  floor: compare it with the recorded runs (dashboard) and rebalance in the targets file (keep the sum at or below
  `cycle_target_sec`).

> **v4.0:** the v3.2 steps 15 (*Prepare the motor leads and insert them into the insert*, 3:30) and 16 (*Lock the connector insert terminals*, 3:00) are merged into step 15 *Prepare the motor leads, insert and lock each terminal* (6:30 — each terminal is locked as soon as its conductor is in); the v3.2 step 28 *Tap the filter clamp bolt brackets* (1:15) is removed because the brackets come tapped. No other planned time was changed and none was invented, so the plan adds up to 43:45 against the 45:00 target. Steps 16 (female connector added), 19 (plate brought from the worktable) and 1 (caulking inspection added) keep their times — review them against recorded runs.

> **v3.1:** the clip nuts of steps 2, 11 and 24 are installed together in step 2 (*Install the clip nuts*, 1:15 = the old 0:45 + 0:30); the access-door clip-nut step is gone; step 11 keeps its 0:45 although its four clip nuts moved to step 2 (to be reviewed).

> **v3.0:** steps 15, 16, 20, 21 and 25 were renamed with their changed content (no crimping; insertion in 15, locking in 16; the unit turned over in 20 and upright again in 21; silicone only in 25). Their planned times were unchanged from v2.9 and should be reviewed.

## By phase

| Phase | Steps | Planned | Share of 45:00 |
|---|---|---|---|
| 1 · Main body preparation | 1–1 (1) | 1:15 | 2.8 % |
| 2 · Clip nuts and cable entry | 2–4 (3) | 3:00 | 6.7 % |
| 3 · Motor, impeller and motor cable | 5–16 (12) | 16:30 | 36.7 % |
| 4 · Impeller protection and bellmouth | 17–20 (4) | 5:15 | 11.7 % |
| 5 · Mechanical filters and filter cover | 21–24 (4) | 5:15 | 11.7 % |
| 6 · Exterior identification and filter clamping | 25–28 (4) | 4:30 | 10.0 % |
| 7 · Cable and pressure gauge | 29–32 (4) | 3:30 | 7.8 % |
| 8 · Fibre bed filter and electrical verification | 33–35 (3) | 3:00 | 6.7 % |
| 9 · Final check and storage | 36–37 (2) | 1:30 | 3.3 % |
| **Total** | **37** | **43:45** | **97.2 %** of 45:00 |

## By step

| Step | Title | Planned | Window in the cycle | Basis |
|---|---|---|---|---|
| 1 | Inspect the main body | 1:15 | 0:00 → 1:15 | Visual check of every bend and of the 38 closed-end rivets and 2 clip nuts, all sides (v4.0: plus the caulking inside the unit — planned time kept, review) |
| 2 | Install the clip nuts | 1:15 | 1:15 → 2:30 | Snap all 14 clip nuts: 8 on the base flange holes, 4 on the impeller bracket supports, 2 on the upper door holes (v3.1: v3.0 steps 2, 11 and 24 combined — 0:45 + 0:30; review) |
| 3 | Seal and fit the L-connector | 1:15 | 2:30 → 3:45 | Seal the thread, fit the O-ring, push the L-connector through and run on the sealing nut |
| 4 | Tighten the L-connector locknut | 0:30 | 3:45 → 4:15 | Tighten one locknut with the ratchet |
| 5 | Set the motorized impeller on the worktable | 0:30 | 4:15 → 4:45 | Lift the impeller onto the worktable, inlet down |
| 6 | Install the motorized impeller in the motor mounting bracket | 1:15 | 4:45 → 6:00 | Fit the bracket, start 4 bolts with lock washers by hand |
| 7 | Tighten the motor mounting bolts | 0:45 | 6:00 → 6:45 | Torque 4 bolts in a cross pattern |
| 8 | Mark the motor mounting bolts | 0:30 | 6:45 → 7:15 | Witness-mark 4 bolt heads |
| 9 | Apply the rotation arrow sticker | 0:30 | 7:15 → 7:45 | Peel and apply one sticker |
| 10 | Tie the motor cable to the bracket tab | 0:30 | 7:45 → 8:15 | One cable tie, cut the tail |
| 11 | Install the motor assembly in the unit | 0:45 | 8:15 → 9:00 | Lower the motor assembly onto its supports (v3.1: its 4 clip nuts are installed in step 2; planned time kept from v3.0 — review) |
| 12 | Route the motor cable through the L-connector | 0:45 | 9:00 → 9:45 | Feed the cable through the L-connector, hand-tighten the nut |
| 13 | Fasten the motor mounting bracket | 1:15 | 9:45 → 11:00 | Drive 4 hex flange bolts with the drill and socket |
| 14 | Fit the connector hood and cut back the outer jacket | 1:15 | 11:00 → 12:15 | Slide the hood on, cut back 1.5 in of outer jacket, pull it off |
| 15 | Prepare the motor leads, insert and lock each terminal | 6:30 | 12:15 → 18:45 | Cut, strip 1/4 in on 9 leads, twist 3 pairs; each terminal: conductors in, button pressed down at once; PE screw; tug test (v4.0: v3.2 steps 15 (3:30) + 16 (3:00) merged — planned times added, to be reviewed) |
| 16 | Fit the connector hood and mate the female connector | 2:00 | 18:45 → 20:45 | Hood over the insert, 4 insert screws, gland, female connector mated (levers), WARNING and 230/3/60 labels (v4.0: female connector added; planned time kept — review) |
| 17 | Install the impeller guard | 1:15 | 20:45 → 22:00 | Position the guard, 4 sheet metal screws with the drill |
| 18 | Assemble the inlet bellmouth on its mounting plate | 1:15 | 22:00 → 23:15 | Bellmouth into the plate on the worktable, 6 sheet metal screws with the drill, check seating |
| 19 | Turn the unit over and install the bellmouth plate assembly | 0:45 | 23:15 → 24:00 | Turn the unit over (base up), lower the plate assembly onto the track, bellmouth into the inlet (v3.0; planned time kept from v2.9 — review) |
| 20 | Fasten the bellmouth plate and turn the unit upright | 2:00 | 24:00 → 26:00 | 8 self-tapping sheet metal screws driven from the top (step-13 drill, socket and extension; 4 by hand), then turn the unit upright (v3.0; planned time kept from v2.9 — review) |
| 21 | Install Stage Filter 1 | 0:45 | 26:00 → 26:45 | Label the filter, slide it fully into its track |
| 22 | Install Stage Filter 2 | 0:45 | 26:45 → 27:30 | Label the filter, slide it in above Stage Filter 1 |
| 23 | Apply the black silicone to the door gasket | 2:30 | 27:30 → 30:00 | Silicone bead on the pre-applied gasket tape (v3.0: no tape to apply; planned time kept from v2.9 — review) |
| 24 | Install and fasten the filter cover | 1:15 | 30:00 → 31:15 | 4 bolts with bonded sealed washers, drill |
| 25 | Apply the front panel decals | 1:15 | 31:15 → 32:30 | 3 front decals positioned to dimension |
| 26 | Rivet the data tag and apply the back-panel labels | 1:15 | 32:30 → 33:45 | 2 rivets with the rivet gun, 3 stickers |
| 27 | Position the filter clamp bolt brackets | 0:30 | 33:45 → 34:15 | Fit the 2 brackets (supplied tapped) in the side panels (v4.0: the tapping step and its 1:15 are removed) |
| 28 | Fasten the filter clamp bolt brackets | 1:30 | 34:15 → 35:45 | 4 pan head screws, 2 clamp bolts with nuts, wrench and drill |
| 29 | Coil the motor cable and secure it with two cable ties | 0:45 | 35:45 → 36:30 | Coil the spare cable, 2 cable ties |
| 30 | Tap the gauge mounting hole | 0:45 | 36:30 → 37:15 | Tap one 1/4 in NPT hole, clear chips |
| 31 | Install the pressure gauge and its box cover | 1:15 | 37:15 → 38:30 | Gauge tightened with the wrench, cover with 2 screws |
| 32 | Apply the level sticker and check the pressure gauge | 0:45 | 38:30 → 39:15 | Level sticker on the dial, needle at zero |
| 33 | Install the Fibre Bed Filter | 0:30 | 39:15 → 39:45 | Lower the Fibre Bed Filter in, gasket down |
| 34 | Electrical system verification | 2:00 | 39:45 → 41:45 | Approved electrical test: run, rotation, rubbing, gauge reading |
| 35 | Remove the Fibre Bed Filter | 0:30 | 41:45 → 42:15 | Lift the Fibre Bed Filter out |
| 36 | Final assembly overview | 0:45 | 42:15 → 43:00 | Walk-round check of components, fasteners, marks, gasket, labels |
| 37 | Move the unit to workshop storage | 0:45 | 43:00 → 43:45 | Move the unit onto the storage rack |
| | **Total** | **43:45** | 0:00 → 43:45 | 1:15 left of the 45:00 target |
