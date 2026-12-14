import { esc } from './text.js';
import { HardwareCatalog, NOT_PROVIDED } from '../unit/Hardware.js';

/**
 * HardwareTray — v3.0 persistent hardware display of the unit tutorial. v3.1: a floating panel on the left of the 3D view,
 * directly below the step card (main.js #trackInsets places it); a scrolling strip at the bottom on portrait tablets / phones.
 *
 * For the current step it shows every hardware item the operator selects, handles or installs: picture (the item's own
 * CAD geometry, the label artwork, or a marked representative picture where no model exists), name, quantity, supplier
 * and vendor part number ("Not provided" where the purchasing list has none). It depends only on the navigation
 * position — never on the step clock — so animation loops, pause / resume, camera moves and 3D interaction leave it
 * as it is. Steps without hardware hide it (no placeholder content). The header collapses it to one line (remembered).
 */
export class HardwareTray {
  constructor({ root, list, toggle, count, catalog, onSelect, store = 'mf550.hwtray.collapsed' }) {
    Object.assign(this, { root, list, toggle, count, catalog, onSelect, store });
    this.pos = null;
    let c = false;
    try { c = JSON.parse(localStorage.getItem(store) || 'false'); } catch { /* storage unavailable */ }
    this.#setCollapsed(c);
    toggle.addEventListener('click', () => this.#setCollapsed(!this.collapsed, true));
    list.addEventListener('click', (e) => {
      const card = e.target.closest('[data-hw]');
      if (card && this.onSelect) this.onSelect(this.catalog.items.get(card.dataset.hw));
    });
  }

  #setCollapsed(c, save = false) {
    this.collapsed = c;
    this.root.classList.toggle('is-collapsed', c);
    this.toggle.setAttribute('aria-expanded', String(!c));
    this.toggle.setAttribute('aria-label', c ? 'Show the hardware for this step' : 'Collapse the hardware panel');
    if (save) { try { localStorage.setItem(this.store, JSON.stringify(c)); } catch { /* storage unavailable */ } }
  }

  /** Show the hardware of a navigation position (0-based step; overview / components view: hidden). */
  setPosition(pos) {
    if (pos === this.pos) return;
    this.pos = pos;
    const rows = this.catalog.forStep(pos);
    this.root.hidden = rows.length === 0;
    this.root.closest('.view-area')?.classList.toggle('has-hw-tray', rows.length > 0);
    this.root.dataset.step = pos >= 0 ? String(pos + 1) : '';
    this.root.classList.toggle('is-single', rows.length === 1);
    this.root.classList.toggle('is-compact', rows.length > 1);     // v3.1 (left column): two or more lines → one compact row each
    // v3.1: items are counted once even when the step installs them at several locations (clip nuts: base, supports, door)
    const kinds = new Set(rows.map((r) => r.item.id)).size;
    this.count.textContent = rows.length ? `${rows.reduce((n, r) => n + r.qty, 0)} pcs · ${kinds} item${kinds > 1 ? 's' : ''}`
      + (rows.length > kinds ? ` · ${rows.length} locations` : '') : '';
    this.list.innerHTML = rows.map(({ item, qty, use, isNew }) => {
      const b = HardwareCatalog.buy(item);
      const rep = item.imageKind === 'representative';
      return `<article class="hw-card${isNew ? '' : ' is-inuse'}" data-hw="${esc(item.id)}" tabindex="0" title="${esc(item.name)}${item.spec ? ' — ' + esc(item.spec) : ''}">`
        + `<div class="hw-img${item.imageKind === 'artwork' ? ' is-art' : ''}"><img src="${esc(item.image)}" alt="${esc(item.name)}" loading="lazy" decoding="async">`
        + `<span class="hw-qty" aria-label="Quantity ${qty}">×${qty}</span>${rep ? '<span class="hw-rep">Representative image</span>' : ''}</div>`
        + `<div class="hw-name">${esc(item.name)}</div>`
        + (item.spec ? `<div class="hw-id">${esc(item.spec)}</div>` : '')
        + (isNew && rows.length === kinds ? '' : `<div class="hw-use">${esc(use)}</div>`)   // v3.1: the location when an item goes to several
        + `<dl class="hw-buy"><dt>Supplier</dt><dd${b.provided ? '' : ' class="hwp-missing"'}>${b.provided ? `${esc(b.supplier)}${b.number != null ? ` <span class="hwp-num">#${esc(b.number)}</span>` : ''}` : NOT_PROVIDED}</dd>`
        + `<dt>Vendor P/N</dt><dd class="${b.provided ? (b.inHouse && !b.number ? '' : 'mono') : 'hwp-missing'}">${b.provided ? esc(b.pn) : NOT_PROVIDED}</dd>`
        + (b.withItem ? `<dt>Note</dt><dd>Provided with the ${esc(b.withItem.toLowerCase())}</dd>` : '') + '</dl>'
        + '</article>';
    }).join('');
  }
}
