# 45-minute cycle plan per unit (v2.9)

The production cycle target of one Mist-Fit 550 unit installation is **45:00** (2 700 s). It is split over the 40
steps by operation content — number of fasteners, tools, electrical work, labels and checks — in whole 15-second
steps, and the 40 planned times add up to **exactly 45:00**. Source of truth: `public/assets/unit/step-targets.json`
(`cycle_target_sec`, `targets`, `basis`); `tests/analytics.test.mjs` (check 14) fails if the sum drifts.

* **Where it is shown.** The step card (*Planned time 1:15 · plan 20:15 → 21:30 of the 45:00 cycle* — planned values
  only, the operator view shows no elapsed time), the AR panel, and the dashboard: *Target cycle time 45:00*, the
  *Cycle plan vs actual* panel (planned, actual elapsed, remaining, schedule status, progress, plan / actual timeline)
  and the *Planned* column of the summary table.
* **What it is not.** A planning benchmark. The animation speed is not tied to it, and it was set from the operations
  of the work instruction, not measured on the shop floor: compare it with the recorded runs (dashboard) and rebalance
  in the targets file (keep the sum equal to `cycle_target_sec`).

> **v3.0:** steps 15, 16, 20, 21 and 25 were renamed with their changed content (no crimping; insertion in 15, locking in 16; the unit turned over in 20 and upright again in 21; silicone only in 25). Their planned times are unchanged from v2.9 and should be reviewed; the total stays 45:00.

## By phase

| Phase | Steps | Planned | Share |
|---|---|---|---|
| 1 · Main body preparation | 1–1 (1) | 1:15 | 2.8 % |
| 2 · Base hardware and cable entry | 2–4 (3) | 2:30 | 5.6 % |
| 3 · Motor, impeller and motor cable | 5–17 (13) | 16:30 | 36.7 % |
| 4 · Impeller protection and bellmouth | 18–21 (4) | 5:15 | 11.7 % |
| 5 · Mechanical filters and filter cover | 22–26 (5) | 5:45 | 12.8 % |
| 6 · Exterior identification and filter clamping | 27–31 (5) | 5:45 | 12.8 % |
| 7 · Cable and pressure gauge | 32–35 (4) | 3:30 | 7.8 % |
| 8 · Fibre bed filter and electrical verification | 36–38 (3) | 3:00 | 6.7 % |
| 9 · Final check and storage | 39–40 (2) | 1:30 | 3.3 % |
| **Total** | **40** | **45:00** | **100 %** |

## By step

| Step | Title | Planned | Window in the cycle | Basis |
|---|---|---|---|---|
| 1 | Inspect the main body | 1:15 | 0:00 → 1:15 | Visual check of every bend and of the 38 closed-end rivets and 2 clip nuts, all sides |
| 2 | Install the base clip nuts | 0:45 | 1:15 → 2:00 | Snap 8 clip nuts onto the base flange holes |
| 3 | Seal and fit the L-connector | 1:15 | 2:00 → 3:15 | Seal the thread, fit the O-ring, push the L-connector through and run on the sealing nut |
| 4 | Tighten the L-connector locknut | 0:30 | 3:15 → 3:45 | Tighten one locknut with the ratchet |
| 5 | Set the motorized impeller on the worktable | 0:30 | 3:45 → 4:15 | Lift the impeller onto the worktable, inlet down |
| 6 | Install the motorized impeller in the motor mounting bracket | 1:15 | 4:15 → 5:30 | Fit the bracket, start 4 bolts with lock washers by hand |
| 7 | Tighten the motor mounting bolts | 0:45 | 5:30 → 6:15 | Torque 4 bolts in a cross pattern |
| 8 | Mark the motor mounting bolts | 0:30 | 6:15 → 6:45 | Witness-mark 4 bolt heads |
| 9 | Apply the rotation arrow sticker | 0:30 | 6:45 → 7:15 | Peel and apply one sticker |
| 10 | Tie the motor cable to the bracket tab | 0:30 | 7:15 → 7:45 | One cable tie, cut the tail |
| 11 | Install the motor assembly in the unit | 0:45 | 7:45 → 8:30 | Lower the motor assembly onto its supports over 4 clip nuts |
| 12 | Route the motor cable through the L-connector | 0:45 | 8:30 → 9:15 | Feed the cable through the L-connector, hand-tighten the nut |
| 13 | Fasten the motor mounting bracket | 1:15 | 9:15 → 10:30 | Drive 4 hex flange bolts with the drill and socket |
| 14 | Fit the connector hood and cut back the outer jacket | 1:15 | 10:30 → 11:45 | Slide the hood on, cut back 1.5 in of outer jacket, pull it off |
| 15 | Prepare the motor leads and insert them into the insert | 3:30 | 11:45 → 15:15 | Cut, strip 1/4 in on 9 leads, twist 3 pairs, push each conductor into its open terminal (v3.0: no crimping; planned time kept from v2.9 — review) |
| 16 | Lock the connector insert terminals | 3:00 | 15:15 → 18:15 | Press the 6 actuator buttons down, tighten the PE screw, tug test (v3.0: the insertion moved to step 15; planned time kept from v2.9 — review) |
| 17 | Fit the connector hood over the insert | 2:00 | 18:15 → 20:15 | Hood over the insert, 4 insert screws, gland, WARNING and 230/3/60 labels |
| 18 | Install the impeller guard | 1:15 | 20:15 → 21:30 | Position the guard, 4 sheet metal screws with the drill |
| 19 | Assemble the inlet bellmouth on its mounting plate | 1:15 | 21:30 → 22:45 | Bellmouth into the plate on the worktable, 6 sheet metal screws with the drill, check seating |
| 20 | Turn the unit over and install the bellmouth plate assembly | 0:45 | 22:45 → 23:30 | Turn the unit over (base up), lower the plate assembly onto the track, bellmouth into the inlet (v3.0; planned time kept from v2.9 — review) |
| 21 | Fasten the bellmouth plate and turn the unit upright | 2:00 | 23:30 → 25:30 | 8 self-tapping sheet metal screws driven from the top, then turn the unit upright (v3.0; planned time kept from v2.9 — review) |
| 22 | Install Stage Filter 1 | 0:45 | 25:30 → 26:15 | Label the filter, slide it fully into its track |
| 23 | Install Stage Filter 2 | 0:45 | 26:15 → 27:00 | Label the filter, slide it in above Stage Filter 1 |
| 24 | Install the access door clip nuts | 0:30 | 27:00 → 27:30 | Snap 2 clip nuts on the upper door holes |
| 25 | Apply the black silicone to the door gasket | 2:30 | 27:30 → 30:00 | Silicone bead on the pre-applied gasket tape (v3.0: no tape to apply; planned time kept from v2.9 — review) |
| 26 | Install and fasten the filter cover | 1:15 | 30:00 → 31:15 | 4 bolts with bonded sealed washers, drill |
| 27 | Apply the front panel decals | 1:15 | 31:15 → 32:30 | 3 front decals positioned to dimension |
| 28 | Rivet the data tag and apply the back-panel labels | 1:15 | 32:30 → 33:45 | 2 rivets with the rivet gun, 3 stickers |
| 29 | Tap the filter clamp bolt brackets | 1:15 | 33:45 → 35:00 | Tap 4 holes #8-32 UNC on the worktable, clear chips |
| 30 | Position the filter clamp bolt brackets | 0:30 | 35:00 → 35:30 | Fit 2 tapped brackets in the side panels |
| 31 | Fasten the filter clamp bolt brackets | 1:30 | 35:30 → 37:00 | 4 pan head screws, 2 clamp bolts with nuts, wrench and drill |
| 32 | Coil the motor cable and secure it with two cable ties | 0:45 | 37:00 → 37:45 | Coil the spare cable, 2 cable ties |
| 33 | Tap the gauge mounting hole | 0:45 | 37:45 → 38:30 | Tap one 1/4 in NPT hole, clear chips |
| 34 | Install the pressure gauge and its box cover | 1:15 | 38:30 → 39:45 | Gauge tightened with the wrench, cover with 2 screws |
| 35 | Apply the level sticker and check the pressure gauge | 0:45 | 39:45 → 40:30 | Level sticker on the dial, needle at zero |
| 36 | Install the Fibre Bed Filter | 0:30 | 40:30 → 41:00 | Lower the Fibre Bed Filter in, gasket down |
| 37 | Electrical system verification | 2:00 | 41:00 → 43:00 | Approved electrical test: run, rotation, rubbing, gauge reading |
| 38 | Remove the Fibre Bed Filter | 0:30 | 43:00 → 43:30 | Lift the Fibre Bed Filter out |
| 39 | Final assembly overview | 0:45 | 43:30 → 44:15 | Walk-round check of components, fasteners, marks, gasket, labels |
| 40 | Move the unit to workshop storage | 0:45 | 44:15 → 45:00 | Move the unit onto the storage rack |
| | **Total** | **45:00** | 0:00 → 45:00 | |
