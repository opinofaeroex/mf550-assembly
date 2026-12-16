/**
 * standards.js — shared run-time parameters of the unit-installation tutorial.
 *
 * The values of the v2.1 reference implementation, in one place so that the camera, the
 * operation indicators, the components view and the tool materials stay consistent. Documented
 * in docs/ANIMATION_AND_INTERACTION_STANDARDS.md (§ 10); build-time counterparts (timing,
 * clearances, collision tolerances, camera shot rules) are in pipeline/unit/standards.py.
 *
 * Changing a value changes what the operator sees: compare the frames with
 * `npm run unit:review -- --compare <baseline>` and run `npm test` before committing.
 * Units: metres, seconds, radians (model frame, Y up, front = +X).
 */

/** Automatic camera following the build-time shots (UnitCamera.js). */
export const CAMERA_FOLLOW = Object.freeze({
  smoothing: 3.2,          // 1/s: exponential approach of target, direction and distance
  maxFrameDt: 0.1,         // s: frame time cap (a stalled frame never jumps the camera)
  maxLead: 0.9,            // s: the move towards the next shot starts at most this early …
  leadShare: 0.7,          // … or this share of the interval between the two shots
  padding: 1.12,           // viewer.fitDistance padding around the shot's framing sphere
});

/** Orange rotation arrow shown while a fastener is tightened (fx 'spinArrow', UnitRig.js). */
export const SPIN_ARROW = Object.freeze({
  colour: 0xff7a1a,        // the app's accent orange (--accent)
  arc: Math.PI * 1.5,      // 270° arc + one arrowhead
  tubeShare: 0.07,         // tube radius = max(minTube, arrow radius × tubeShare)
  minTube: 0.0009,
  radialSegments: 6,
  tubularSegments: 40,
  headRadius: 3,           // × tube
  headLength: 7,           // × tube
  headOffset: 2,           // × tube, along the direction of motion
  headSegments: 12,
  opacity: 0.95,
  fade: 0.15,              // s fade in / out at the start / end of the tightening
  turnRatePi: 1.2,         // the arrow turns at turnRatePi × π rad/s in the tightening sense
  renderOrder: 3,
});

/** v3.1 push arrow over an actuator button while it is pressed to its seated position (step 16) — the rotation arrow's family. */
export const PRESS_ARROW = Object.freeze({
  colour: 0xff7a1a,        // the app's accent orange (same as SPIN_ARROW)
  shaft: 0.0006,           // m, shaft radius
  headRadius: 0.0016,      // m
  headLength: 0.0035,      // m
  segments: 12,
  opacity: 0.95,
  fade: 0.15,              // s fade in / out
  renderOrder: 3,
});

/** Components view (sequencer position −1): staging offsets × scale, capped (UnitRig.js). */
export const KIT_VIEW = Object.freeze({
  scale: 2,                // v2.1: twice the v2.0 separation
  maxOffset: 0.75,         // m: long approach paths are not stretched beyond this (never shorter than v2.0)
});

/**
 * v4.3 parts kit (position −1, KitView.js): the exploded kit turns about a central vertical axis (the centre of its bounding box)
 * in a continuous loop — in the 3D view, in WebXR AR (under the anchored stage) and in the Quick Look file (a looping clip) — and
 * the main components carry labels (BOM_partSection reference; display only, the BOM is unchanged).
 * v4.4: one sequence, looping — the 360° turn (15 % slower than v4.3), then four isometric views (3D view: the camera glides
 * round the still kit; AR and Quick Look: the turntable presents the same four sides to the viewer — the anchor never moves),
 * then back to the starting view and the turn again. Labels sit on top of their components (Places_Labels_MainUnit_AR_Assembly).
 */
// v4.4 (MeshColliding_Tool): tool-model colour fixes applied on load (toolFixes.js) — a part whose surface lies in the same plane
// as its neighbour's takes the colour of the parts around it (no geometry change). Supplied drill: Drill_Part_26 (one of the four
// plates on the handle foot, the only black one) is coplanar with the orange shell → dark stripes on the foot
export const TOOL_COLOUR_FIXES = Object.freeze({
  drill: Object.freeze([Object.freeze({ node: 'Drill_Part_26', colourOf: 'Drill_Part_25' })]),
  tapdrill: Object.freeze([Object.freeze({ node: 'Drill_Part_26', colourOf: 'Drill_Part_25' })]),
});
// v4.4: the drill on a socket / bit holder extension (generic bar, not supplied) — the bar runs from the socket's top up to the
// chuck's nose (measured on the supplied drill: nose face at y 82.5 mm, chuck axis 4 mm off the socket axis), the drill body set
// back by the extension's length and centred on the bar: bit, bar and chuck in one line, no gap (build: DRILL.chuck_nose_mm)
export const DRILL_EXT = Object.freeze({ r: 0.006, from: 0.0475, chuckNose: 0.0825, chuckZ: -0.004, into: 0.0005 });
export const KIT_TURN = Object.freeze({
  speedDeg: 34,            // °/s at full speed (v4.3: 40 °/s = 360° in 9 s → −15 %)
  ramp: 0.8,               // s speed ramp at the start and the end of the turn (no jerk; the turn ends exactly at 360°)
  holdAfterOrbit: 1.2,     // s the turn waits after the user stops orbiting the view (it pauses while they drag)
  qlFps: 10,               // Quick Look: samples per second of the looping clip
});
export const KIT_TOUR = Object.freeze({
  // the four isometric views after the turn: azimuth about the vertical from the front (+X) towards +Z, elevation; the camera
  // (3D view) or the turntable (AR, Quick Look: the side at that azimuth turned to the viewer) — front / right side, rear / right
  // side, rear / left side, front / left side
  views: Object.freeze([
    Object.freeze({ az: 45, el: 30, name: 'front-right' }), Object.freeze({ az: 135, el: 30, name: 'rear-right' }),
    Object.freeze({ az: 225, el: 30, name: 'rear-left' }), Object.freeze({ az: 315, el: 30, name: 'front-left' }),
  ]),
  firstGlide: 2.0,         // s from the end of the turn to the first view
  glide: 1.8,              // s between two views (orbit about the kit's centre: azimuth, elevation, distance eased)
  hold: 3.5,               // s on each view (the same for all four)
  returnGlide: 2.0,        // s from the fourth view back to the starting view, where the turn starts again
});
export const KIT_LABELS = Object.freeze({
  items: Object.freeze([   // sub-assembly (CAD name) → label (concise; the names of the installation steps)
    Object.freeze({ group: 'StageFilter1_MechanicalFilter', text: 'Stage Filter 1' }),
    Object.freeze({ group: 'StageFilter2_MechanicalFilter', text: 'Stage Filter 2' }),
    Object.freeze({ group: 'HepaFilter', text: 'Fibre Bed Filter' }),
    Object.freeze({ group: 'Impeller', text: 'Motorized Impeller' }),
  ]),
  // v4.4: on top of the component — the leader dot on the top centre of its bounding box (model frame, follows the turn), the
  // label straight above it; where that is taken by another label (stacked modules) it goes under the component's bottom centre,
  // else beside the top
  rise: 30,                // px from the dot to the label's near edge (above / below)
  side: 26,                // px beside the dot (last resort)
  gap: 6,                  // px kept between two labels (they never overlap)
  margin: 10,              // px inside the free part of the view
  smoothing: 9,            // 1/s: labels glide to their place (no jumps while the kit turns)
  cluster: 0.08,           // m: parts this close together form the component's main body (mainBox: an exploded-away part such as
                           //    the impeller's inlet bellmouth does not drag the label off the component)
  stackGap: 0.06,          // m: a labelled component at most this far above another one's top → that one's label goes under it
  ql: Object.freeze({ w: 0.44, h: 0.095, lift: 0.11, lead: 0.004 }),   // m: Quick Look label boards (both faces) and leaders
});

/** X-ray steps (camera.xray): the rest of the unit is ghosted (main.js). */
export const XRAY = Object.freeze({
  decalAlpha: 0.18,        // decals fade with the ghosted body so they do not hide the parts inside
});

/**
 * Rivet-gun materials (UnitRig.js, styleRivetGun). The supplied STEP has no colours: materials
 * per solid by mechanical function, matte to satin (roughness ≥ 0.38), no textures (no UVs).
 * [colour, metalness, roughness]; s1 (housing + grip, one solid) uses vertex colours split at gripBelowX.
 */
export const RIVET_GUN_STYLE = Object.freeze({
  orange: 0xe8731a,
  rubber: 0x2a2c30,
  gripBelowX: -0.060,      // m, tool frame: the grip lies behind the head housing
  housing: [0xffffff, 0.05, 0.6],               // with vertex colours (orange / rubber)
  parts: Object.freeze({
    s2: [0x3b3f45, 0.15, 0.62],                 // mandrel collector
    s3: [0xb9bec4, 0.85, 0.38],                 // nose piece (steel)
    s4: [0x8e949b, 0.8, 0.45], s5: [0x8e949b, 0.8, 0.45],   // screws
    s6: [0x232529, 0.1, 0.7],                   // battery pack
    s7: [0xe8731a, 0.05, 0.55],                 // battery label plate (accent)
    s8: [0x3b3f45, 0.2, 0.6], s9: [0x3b3f45, 0.2, 0.6], s10: [0x3b3f45, 0.2, 0.6],
    s11: [0x2a2c30, 0.0, 0.85],                 // guard loop (rubber)
    s12: [0x1d1f22, 0.1, 0.6],                  // button
    s13: [0x1d1f22, 0.1, 0.6],                  // trigger
    s14: [0x5b6066, 0.5, 0.5],                  // release lever
  }),
});

/** Step loop (UnitSequencer.js): pause at the end of a step before it repeats. */
export const LOOP = Object.freeze({ hold: 1.6 });

// ------------------------------------------------------------------ v2.2 (main-unit process update)

/** Dimension call-outs (fx 'dims'): orange lines, arrowheads, reference ring and inch labels. */
export const DIMS = Object.freeze({
  colour: 0xff7a1a,        // the accent orange (same as the rotation arrow)
  textColour: '#e0620a',
  halo: 'rgba(255,255,255,0.92)',
  font: '600 64px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  refRadius: 0.0035,       // m
  fade: 0.2,               // s
  renderOrder: 4,
});

/** Airflow indicator (fx 'airflow'): blue arrows, visually distinct from the orange rotation arrow. */
export const AIRFLOW = Object.freeze({
  colour: 0x2f8fff,
  opacity: 0.78,
  shaftRadius: 0.0024,     // m
  headRadius: 0.0068,
  headShare: 0.38,         // of the arrow length
  fade: 0.4,               // s: fade in / out at the start and end of the run
  renderOrder: 3,
});

/** Motor leads (fx 'cable') and ferrules. */
export const CABLE = Object.freeze({
  radial: 8,
  segMm: 3,
  roughness: 0.55,
  ferrule: Object.freeze({ metalness: 0.75, roughness: 0.35, crimpDur: 0.2 }),
  // v2.5: insulated ferrules (engineering example photo): plastic collar on the wire-entry half, bare metal sleeve after it
  collar: Object.freeze({ roughness: 0.45, metalness: 0.0, flare: 1.32, waist: 1.08 }),
});

/** v2.5 marker tool: the orange of the other tools (RIVET_GUN_STYLE.orange, same satin finish); writing tip stays dark. */
export const MARKER_STYLE = Object.freeze({
  orange: 0xe8731a, finish: [0.05, 0.55],   // metalness, roughness (as the rivet-gun housing)
  tip: 0x1d1f22, tipBelowY: 0.0115,         // m, tool frame: the fine point and its cone (tip at the origin, +Y into the marker)
});

/** v2.5 gauge pointer (fx 'needle'): not in the CAD gauge — drawn after the StickerLevel photograph. */
export const NEEDLE = Object.freeze({
  colour: 0x17181b, hub: 0xc3c7cc, roughness: 0.4,
});

/** v2.5 workshop storage (fx 'storage'): pallet rack after the StorageMistFit photograph. */
export const STORAGE = Object.freeze({
  beam: 0xd9531e, upright: 0xa8afb7, deck: 0xc7a36a, deckEdge: 0x2f7d4e, uprightMetal: 0.55,
  minPartRadius: 0.015,     // m: fasteners smaller than this are left out of the stored copies (not visible at that distance)
  // stored copies per performance profile (Raspberry Pi: fewer copies, smaller parts left out) — the row stays recognisable
  perProfile: Object.freeze({ balanced: Object.freeze({ copies: 3, minPartRadius: 0.02 }), low: Object.freeze({ copies: 2, minPartRadius: 0.03 }) }),
});

/** v2.6 step-1 inspection (fx 'inspect'): orange tubes on the bend lines and rings round the rivet heads of the face in view. */
export const INSPECT = Object.freeze({
  opacity: 0.92,
  ringTube: 0.0013,          // m: ring thickness (the ring radius comes from the build, standards.py INSPECT.ring_r)
  pulseHz: 0.9, pulse: 0.18, // gentle brightness pulse while a face is inspected
});

/** v4.2 step-1 caulking (fx 'caulk'): every joint drawn ONCE — the tube grows along the joint, then stays lit, steady (no pulse,
 *  never faded and lit again) until the end of the inspection, when every joint fades out together. */
export const CAULK = Object.freeze({
  opacity: 0.92,
  tip: 1.6,                  // the growing end: a slightly larger bright bead (x tube radius) while the joint is being drawn
});

/** Door gasket (fx 'gasket'): closed-cell foam, matte. */
export const GASKET = Object.freeze({ roughness: 0.95 });
