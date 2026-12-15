import * as THREE from 'three';

/** v2.6: screen position of a 'fixed' callout label — share of the viewport width (between the step card and the
 *  view toolbar), pixels from the top. */
const FIXED_AT = Object.freeze({ x: 0.7, y: 34 });
/** v4.2: 'below' callout — px under the projected box of the objects, least drop under the dot, margin above the view's bottom. */
const BELOW = Object.freeze({ gap: 30, minDrop: 60, margin: 34 });

/**
 * Callout — technical-drawing style balloon (optional badge + label) attached to
 * the centre of a set of components, drawn as HTML over the canvas.
 * Works in the 3D viewer and inside the WebXR DOM overlay.
 */
export class Callout {
  constructor(layer, kind = 'step') {
    this.el = document.createElement('div');
    this.el.className = 'callout' + (kind === 'sel' ? ' sel' : '');
    this.el.innerHTML = '<div class="callout-line"></div><div class="callout-dot"></div><div class="callout-label"><span class="num"></span><span class="txt"></span></div>';
    this.line = this.el.querySelector('.callout-line');
    this.dot = this.el.querySelector('.callout-dot');
    this.label = this.el.querySelector('.callout-label');
    this.num = this.el.querySelector('.num');
    this.txt = this.el.querySelector('.txt');
    layer.appendChild(this.el);
    this.objects = [];
    this.hide();
    this._box = new THREE.Box3();
    this._v = new THREE.Vector3();
    this._b = new THREE.Vector3();
    this.onChange = null;          // v1.5: the viewer draws (and re-projects callouts) on demand
  }

  /**
   * anchor (v4.1, optional): () => THREE.Vector3 | null — a world point the leader points at instead of the centre of the
   * objects (e.g. the installation location while the part is still being carried there); its label keeps its side of the dot
   * (no left / right flip at the screen centre: it changes side only near the edges).
   */
  set(objects, num, text, place = null, anchor = null) {
    this.objects = objects;
    this.anchor = anchor; this.side = 0;
    this.place = place;            // v2.3: 'outside' = label beside the model's projected box, never over it; v4.2: 'below' = under it
    this.num.textContent = num ?? '';
    this.label.classList.toggle('no-num', !num);
    this.txt.textContent = text;
    this.el.style.opacity = objects.length ? '1' : '0';
    if (this.onChange) this.onChange();
  }

  hide() { this.objects = []; this.el.style.opacity = '0'; if (this.onChange) this.onChange(); }

  /** Re-project (v1.4: every frame; v1.5: whenever a frame is drawn). */
  update(camera, width, height) {
    if (!this.objects.length) return;
    if (this.place === 'fixed') {            // v2.6: anchored to the screen (no leader to a moving part, e.g. the spinning impeller)
      this.el.style.opacity = '1';
      this.dot.style.display = 'none'; this.line.style.display = 'none';
      this.label.style.left = `${Math.min(width - 110, Math.max(110, Math.round(width * FIXED_AT.x)))}px`;
      this.label.style.top = `${FIXED_AT.y}px`;
      return;
    }
    this.dot.style.display = ''; this.line.style.display = '';
    const box = this._box.makeEmpty();
    let p;
    const at = this.anchor ? this.anchor() : null;
    if (!at || this.place === 'below') {
      for (const o of this.objects) box.expandByObject(o);
      if (box.isEmpty() && !at) return;
    }
    if (at) p = this._v.copy(at).project(camera);
    else p = box.getCenter(this._v).project(camera);
    if (p.z > 1 || p.z < -1) { this.el.style.opacity = '0'; return; }
    this.el.style.opacity = '1';
    const x = (p.x * 0.5 + 0.5) * width;
    const y = (-p.y * 0.5 + 0.5) * height;
    // label offset toward the upper side away from the screen centre (v4.1 anchored: it keeps its side, changing only near the edges)
    let dx;
    if (at) {
      if (!this.side) this.side = x < width * 0.5 ? -1 : 1;
      else if (this.side > 0 && x > width * 0.8) this.side = -1;
      else if (this.side < 0 && x < width * 0.2) this.side = 1;
      dx = this.side;
    } else dx = x < width * 0.5 ? -1 : 1;
    let lx = Math.min(width - 90, Math.max(90, x + dx * 70));
    let ly = Math.max(40, y - 70);
    if (this.place === 'outside') {          // v2.3: beside the projected box of the objects, with a longer leader
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity;
      for (let i = 0; i < 8; i++) {
        this._v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(camera);
        const sx = (this._v.x * 0.5 + 0.5) * width, sy = (-this._v.y * 0.5 + 0.5) * height;
        x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy);
      }
      const right = width - x1 > x0;
      lx = Math.min(width - 110, Math.max(110, right ? x1 + 130 : x0 - 130));
      ly = Math.max(50, y0 - 40);
    }
    if (this.place === 'below' && !box.isEmpty()) {
      // v4.2 (step 15): straight under the projected box of the objects — the motor leads come in from above, so the label never
      // covers the cable entry; same text size, follows the parts (no drift), kept inside the view above its bottom edge
      let y1 = -Infinity;
      for (let i = 0; i < 8; i++) {
        this._b.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(camera);
        y1 = Math.max(y1, (-this._b.y * 0.5 + 0.5) * height);
      }
      lx = Math.min(width - 160, Math.max(160, x));
      ly = Math.min(height - BELOW.margin, Math.max(y + BELOW.minDrop, y1 + BELOW.gap));
    }
    this.dot.style.transform = `translate(${x}px, ${y}px)`;
    this.dot.style.left = '0'; this.dot.style.top = '0';
    this.label.style.left = `${lx}px`;
    this.label.style.top = `${ly}px`;
    const len = Math.hypot(lx - x, ly - y);
    const ang = Math.atan2(ly - y, lx - x);
    this.line.style.width = `${len}px`;
    this.line.style.transform = `translate(${x}px, ${y - 1}px) rotate(${ang}rad)`;
  }
}
