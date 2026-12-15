import * as THREE from 'three';

/**
 * Markerless WebXR AR session (immersive-ar + hit-test + dom-overlay; v4.2: + plane-detection and anchors where the browser
 * offers them — optional features, never required).
 *
 *  1. Placement (v4.2): automatic surface detection — the hit test runs against detected planes every frame; a level surface
 *     (floor, table: its normal within LEVEL_DEG of vertical) is VALID, a wall or a steep surface is not (the reticle turns
 *     grey and the hint says so). On a valid surface a PREVIEW shows where the assembly will stand and how much floor it
 *     needs (its bounding box at the current scale, footprint outlined, turned to face the user); a tap or the Place button
 *     CONFIRMS: the model's bounding-box bottom centre (the stage origin) is set on the surface, at real size (1:1), facing
 *     the user, and — where 'anchors' is enabled — an XRAnchor is created at the hit so the placement is held by the
 *     platform's tracking (the model follows the anchor's pose every frame). Status events: 'ar-status' {phase:
 *     'searching' | 'surface' | 'unsuitable' | 'placed', planes, level, anchored}.
 *  2. Interaction (DOM overlay gestures):
 *       1 finger drag      → rotate about the vertical axis
 *       2 finger pinch     → scale (clamped 5 % – 300 %)
 *       2 finger drag      → move on the floor plane
 *       tap on a part      → select it (BOM data shown in the overlay)
 *       ⊕ button           → re-place with the reticle
 *       ⟳ button           → turn 45° (v4.2)
 *       ↺ Reset            → back to the confirmed spot, real size, facing the user (v4.2)
 *  3. The same Sequencer drives the exploded view / assembly steps inside AR.
 */
const LEVEL_DEG = 25;                  // v4.2: a surface whose normal is within this of vertical is level (floor, table)

export class WebXRSession {
  constructor({ viewer, overlay, picker, onSelect, onStart, onEnd, onScale }) {
    Object.assign(this, { viewer, overlay, picker, onSelect, onStart, onEnd, onScale });
    this.session = null;
    this.hitSource = null;
    this.placing = true;
    this.scale = 1;
    this.reticle = this.#makeReticle();
    this.preview = this.#makePreview();     // v4.2: bounding box + footprint of the assembly where it would stand
    this.features = {};                     // v4.2: what the session really enabled (hit-test, plane-detection, anchors, dom-overlay)
    this.valid = false;                     // v4.2: the surface under the reticle is level
    this.anchor = null;                     // v4.2: XRAnchor of the placement (anchors feature)
    this.user = { pos: new THREE.Vector3(), yaw: 0 };   // v4.2: the placement as the user set it (before the anchor's correction)
    this.placedAt = { pos: new THREE.Vector3(), yaw: 0 };
    this.gesture = null;
    this.lastGestureWasDrag = false;
    this._v = new THREE.Vector3();
    this._m = new THREE.Matrix4();
    this.#bindGestures();
  }

  #makeReticle() {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.09, 0.11, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthTest: false }),
    );
    const dot = new THREE.Mesh(
      new THREE.CircleGeometry(0.018, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xff7a1a, depthTest: false }),
    );
    const tick = new THREE.Mesh(
      new THREE.PlaneGeometry(0.02, 0.06).rotateX(-Math.PI / 2).translate(0, 0, -0.14),
      new THREE.MeshBasicMaterial({ color: 0xff7a1a, depthTest: false }),
    );
    g.add(ring, dot, tick);
    g.matrixAutoUpdate = false;
    g.visible = false;
    g.renderOrder = 10;
    return g;
  }

  /** v4.2: the assembly's bounding box at real size, outlined, with its footprint on the surface (orange). */
  #makePreview() {
    const g = new THREE.Group();
    const box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)),
      new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75, depthTest: false }));
    const foot = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xff7a1a, transparent: true, opacity: 0.28, depthTest: false, depthWrite: false }));
    g.add(box, foot);
    g.userData = { box, foot };
    g.visible = false;
    g.renderOrder = 9;
    return g;
  }

  #sizePreview() {
    const s = this.viewer.modelSize || new THREE.Vector3(0.5, 0.5, 0.5);
    const k = this.scale;
    this.preview.userData.box.scale.set(s.x * k, s.y * k, s.z * k);
    this.preview.userData.foot.scale.set(s.x * k, 1, s.z * k);
  }

  async start() {
    const { renderer } = this.viewer;
    const session = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['hit-test'],
      optionalFeatures: ['dom-overlay', 'light-estimation', 'plane-detection', 'anchors'],
      domOverlay: { root: this.overlay },
    });
    this.session = session;
    renderer.xr.setReferenceSpaceType('local');
    await renderer.xr.setSession(session);
    const viewerSpace = await session.requestReferenceSpace('viewer');
    try { this.hitSource = await session.requestHitTestSource({ space: viewerSpace, entityTypes: ['plane'] }); }
    catch { this.hitSource = await session.requestHitTestSource({ space: viewerSpace }); }   // older runtimes: no entityTypes
    // v4.2: report what the session really enabled — never what was only asked for (null: the browser does not tell)
    const en = Array.isArray(session.enabledFeatures) ? session.enabledFeatures : null;
    const has = (f) => (en ? en.includes(f) : null);
    this.features = { hitTest: true, planeDetection: has('plane-detection'), anchors: has('anchors'), domOverlay: !!session.domOverlayState,
      lightEstimation: has('light-estimation') };
    this.planes = 0;

    this.saved = {
      pos: this.viewer.stage.position.clone(),
      quat: this.viewer.stage.quaternion.clone(),
      scale: this.viewer.stage.scale.clone(),
    };
    this.viewer.stage.visible = false;
    this.viewer.scene.add(this.reticle);
    this.viewer.scene.add(this.preview);
    this.#sizePreview();
    this.placing = true;
    this.valid = false;
    this.anchor = null;
    this.hasDomOverlay = !!session.domOverlayState;
    this.overlay.hidden = false;
    this.overlay.classList.add('is-placing');

    this._onFrame = (dt, frame) => this.#onFrame(frame);
    this.viewer.onUpdate.push(this._onFrame);
    this._onSelect = (e) => this.#onSelect(e);
    session.addEventListener('select', this._onSelect);
    // v2.9: the system can hide or blur the session (notification shade, permission prompt, app switch)
    session.addEventListener('visibilitychange', () => this.overlay.dispatchEvent(new CustomEvent('ar-visibility', { detail: { state: session.visibilityState } })));
    session.addEventListener('end', () => this.#cleanup(), { once: true });
    this.endRequested = false;
    this.trackingLost = false;
    this.onStart && this.onStart(this);
  }

  /** End the session (the user's Exit). onEnd receives { requested: true } — any other end was the system's. */
  end() { if (this.session) { this.endRequested = true; this.session.end(); } }

  #cleanup() {
    const v = this.viewer;
    v.onUpdate = v.onUpdate.filter((f) => f !== this._onFrame);
    if (this.hitSource) { this.hitSource.cancel?.(); this.hitSource = null; }
    this.#dropAnchor();
    v.scene.remove(this.reticle);
    v.scene.remove(this.preview);
    v.stage.position.copy(this.saved.pos);
    v.stage.quaternion.copy(this.saved.quat);
    v.stage.scale.copy(this.saved.scale);
    v.stage.visible = true;
    this.overlay.hidden = true;
    this.session = null;
    requestAnimationFrame(() => v.resize());
    this.onEnd && this.onEnd({ requested: !!this.endRequested });
  }

  reposition() {
    this.placing = true;
    this.valid = false;
    this.#dropAnchor();
    this.viewer.stage.visible = false;
    this.overlay.classList.add('is-placing');
    this.#status('searching');
  }

  setScale(s) {
    this.scale = THREE.MathUtils.clamp(s, 0.05, 3);
    this.viewer.stage.scale.setScalar(this.scale);
    this.#sizePreview();
    this.onScale && this.onScale(this.scale);
  }

  /** v4.2: confirm the previewed placement (the Place button; a tap does the same). */
  confirm() { if (this.placing) this.#place(); return !this.placing; }

  /** v4.2: turn the placed assembly about the vertical (degrees). */
  rotateBy(deg) { if (this.placing) return; this.user.yaw += THREE.MathUtils.degToRad(deg); this.#applyPose(); }

  /** v4.2: back to the confirmed spot, real size (1:1), facing the user — every move, turn and scale undone. */
  reset() {
    if (this.placing) return;
    this.user.pos.copy(this.placedAt.pos);
    const cam = this.viewer.renderer.xr.getCamera(), p = this.user.pos;
    const c = new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld);
    this.user.yaw = Math.atan2(c.x - p.x, c.z - p.z);
    this.setScale(1);
    this.#applyPose();
  }

  #status(phase, extra = {}) {
    const d = { phase, planes: this.planes ?? null, level: this.valid, anchored: !!this.anchor, ...extra };
    const k = JSON.stringify(d);
    if (k === this._lastStatus) return;
    this._lastStatus = k;
    this.overlay.dispatchEvent(new CustomEvent('ar-status', { detail: d }));
  }

  #dropAnchor() {
    if (this.anchor) { try { this.anchor.delete?.(); } catch { /* already gone */ } }
    this.anchor = null; this.anchorBase = null; this.anchorNow = null; this._anchorToken = (this._anchorToken || 0) + 1;
  }

  /** v4.2: stage pose = the anchor's correction (its pose now vs. when it was created) × the user's placement. */
  #applyPose(frame = null) {
    const stage = this.viewer.stage;
    const M = this._m.compose(this.user.pos, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.user.yaw), new THREE.Vector3(1, 1, 1));
    if (this.anchor && frame) {
      const pose = frame.getPose(this.anchor.anchorSpace, this.viewer.renderer.xr.getReferenceSpace());
      if (pose) {
        this.anchorNow = (this.anchorNow || new THREE.Matrix4()).fromArray(pose.transform.matrix);
        if (!this.anchorBase) { this.anchorBase = this.anchorNow.clone(); this.anchorBaseInv = this.anchorBase.clone().invert(); }
      }
    }
    if (this.anchorNow && this.anchorBase) M.premultiply(new THREE.Matrix4().multiplyMatrices(this.anchorNow, this.anchorBaseInv));
    const q = new THREE.Quaternion(), sc = new THREE.Vector3();
    M.decompose(stage.position, q, sc);
    stage.quaternion.copy(q);
    stage.scale.setScalar(this.scale);
  }

  #onFrame(frame) {
    if (!frame || !this.session) return;
    const refSpace = this.viewer.renderer.xr.getReferenceSpace();
    // v2.9: tracking state once the model is placed (lost: no viewer pose, or only an estimated one) → overlay hint
    if (!this.placing && refSpace) {
      const vp = frame.getViewerPose(refSpace);
      const lost = !vp || !!vp.emulatedPosition;
      if (lost !== !!this.trackingLost) {
        this.trackingLost = lost;
        this.overlay.dispatchEvent(new CustomEvent('ar-tracking-state', { detail: { lost } }));
      }
    }
    // v4.2: detected planes (plane-detection) — counted for the status, never required
    if (frame.detectedPlanes) this.planes = frame.detectedPlanes.size;
    if (this.placing && this.hitSource) {
      const hits = frame.getHitTestResults(this.hitSource);
      if (hits.length) {
        const pose = hits[0].getPose(refSpace);
        this.lastHit = hits[0];
        const hm = this._hm || (this._hm = new THREE.Matrix4());
        hm.fromArray(pose.transform.matrix);
        // level surface? the hit pose's +Y is the surface normal
        const n = new THREE.Vector3().setFromMatrixColumn(hm, 1).normalize();
        this.valid = n.y >= Math.cos(THREE.MathUtils.degToRad(LEVEL_DEG));
        // keep the reticle flat and turned toward the user
        const p = this._v.setFromMatrixPosition(hm);
        const cam = this.viewer.renderer.xr.getCamera();
        const yaw = Math.atan2(cam.position.x - p.x, cam.position.z - p.z);
        const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
        this.reticle.matrix.compose(p, q, new THREE.Vector3(1, 1, 1));
        this.reticle.visible = true;
        this.reticleYaw = yaw;
        this.reticle.children[0].material.color.set(this.valid ? 0xffffff : 0x8a939c);
        this.reticle.children[1].material.color.set(this.valid ? 0xff7a1a : 0x8a939c);
        this.preview.visible = this.valid;                       // the preview stands only on a level surface
        if (this.valid) { this.preview.position.copy(p); this.preview.quaternion.copy(q); }
        this.#status(this.valid ? 'surface' : 'unsuitable');
      } else {
        this.reticle.visible = false;
        this.preview.visible = false;
        this.valid = false;
        this.#status('searching');
      }
      this.overlay.dispatchEvent(new CustomEvent('ar-tracking', { detail: { found: this.reticle.visible, level: this.valid } }));
    } else if (!this.placing) {
      if (this._wantAnchor && typeof frame.createAnchor === 'function' && typeof XRRigidTransform === 'function') {
        this._wantAnchor = false;
        const token = (this._anchorToken = (this._anchorToken || 0) + 1), P = this.user.pos;
        try {
          frame.createAnchor(new XRRigidTransform({ x: P.x, y: P.y, z: P.z }, { x: 0, y: 0, z: 0, w: 1 }), refSpace).then((a) => {
            if (token !== this._anchorToken || this.placing || !this.session) { try { a.delete?.(); } catch { /* none */ } return; }
            this.anchor = a; this.anchorBase = null; this.anchorNow = null;   // its first reported pose = the reference
            this.#status('placed');
          }).catch(() => this.#status('placed', { anchorFailed: true }));
        } catch { this.#status('placed', { anchorFailed: true }); }
      }
      this.#applyPose(frame);                                   // follow the anchor (drift corrected by the platform)
    }
  }

  #place() {
    if (!this.reticle.visible || !this.valid) return;
    const stage = this.viewer.stage;
    this.user.pos.setFromMatrixPosition(this.reticle.matrix);
    this.user.yaw = this.reticleYaw || 0;
    this.placedAt.pos.copy(this.user.pos); this.placedAt.yaw = this.user.yaw;
    this.anchorNow = null; this.anchorBase = null;
    this.#applyPose();
    stage.visible = true;
    this.placing = false;
    this.reticle.visible = false;
    this.preview.visible = false;
    this.overlay.classList.remove('is-placing');
    // v4.2: an anchor at the placement where the platform offers anchors — created in the next frame (frame.createAnchor; a hit
    // result is valid only in its own frame); its pose at creation is the reference for its corrections
    this._wantAnchor = this.features.anchors !== false;
    this.overlay.dispatchEvent(new CustomEvent('ar-placed', { detail: { anchors: this.features.anchors } }));
    this.#status('placed');
  }

  #onSelect(e) {
    if (this.placing) { this.#place(); return; }
    if (this.lastGestureWasDrag) return;
    // pick along the input ray (screen tap → transient input source)
    const refSpace = this.viewer.renderer.xr.getReferenceSpace();
    const pose = e.frame.getPose(e.inputSource.targetRaySpace, refSpace);
    if (!pose) return;
    this._m.fromArray(pose.transform.matrix);
    const origin = new THREE.Vector3().setFromMatrixPosition(this._m);
    const dir = new THREE.Vector3(0, 0, -1).transformDirection(this._m);
    const part = this.picker.pickRay(origin, dir);
    this.onSelect && this.onSelect(part);
  }

  // ---- DOM overlay gestures ------------------------------------------------
  #bindGestures() {
    const el = this.overlay;
    const isUI = (t) => t.closest && t.closest('button, .ar-info, select, input');
    // prevent UI taps from generating XR 'select' events
    el.addEventListener('beforexrselect', (e) => { if (isUI(e.target)) e.preventDefault(); });

    const pts = (ev) => [...ev.touches].map((t) => ({ x: t.clientX, y: t.clientY }));
    el.addEventListener('touchstart', (ev) => {
      if (isUI(ev.target)) return;
      const p = pts(ev);
      this.gesture = { start: p, last: p, moved: 0, n: p.length };
      this.lastGestureWasDrag = false;
    }, { passive: true });

    el.addEventListener('touchmove', (ev) => {
      if (!this.gesture || this.placing || !this.session) return;
      const p = pts(ev);
      const g = this.gesture;
      const stage = this.viewer.stage;
      if (p.length === 1 && g.last.length === 1) {
        const dx = p[0].x - g.last[0].x;
        this.user.yaw += dx * 0.012; this.#applyPose();
        g.moved += Math.abs(dx) + Math.abs(p[0].y - g.last[0].y);
      } else if (p.length >= 2 && g.last.length >= 2) {
        const d0 = Math.hypot(g.last[0].x - g.last[1].x, g.last[0].y - g.last[1].y);
        const d1 = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
        if (d0 > 10) this.setScale(this.scale * (d1 / d0));
        const mx0 = (g.last[0].x + g.last[1].x) / 2, my0 = (g.last[0].y + g.last[1].y) / 2;
        const mx1 = (p[0].x + p[1].x) / 2, my1 = (p[0].y + p[1].y) / 2;
        this.#translate(mx1 - mx0, my1 - my0);
        g.moved += Math.abs(d1 - d0) + Math.abs(mx1 - mx0) + Math.abs(my1 - my0);
        g.n = 2;
      }
      g.last = p;
      if (g.moved > 12 || g.n > 1) this.lastGestureWasDrag = true;
    }, { passive: true });

    el.addEventListener('touchend', (ev) => {
      if (ev.touches.length === 0) {
        // keep the flag until the XR 'select' for this touch has been dispatched
        setTimeout(() => { this.gesture = null; }, 0);
      }
    }, { passive: true });
  }

  /** Move the stage on the floor plane following a 2-finger screen drag. */
  #translate(dx, dy) {
    const cam = this.viewer.renderer.xr.getCamera();
    const stage = this.viewer.stage;
    const camPos = new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld);
    const dist = camPos.distanceTo(stage.position);
    const k = (dist * 1.6) / Math.max(320, window.innerHeight);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion); right.y = 0; right.normalize();
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion); fwd.y = 0; fwd.normalize();
    this.user.pos.addScaledVector(right, dx * k).addScaledVector(fwd, -dy * k);   // v4.2: on the surface plane, then re-posed
    this.#applyPose();
  }
}
