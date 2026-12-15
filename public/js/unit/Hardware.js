import { esc } from '../ui/text.js';

/**
 * HardwareCatalog — v3.0 central hardware data of the unit tutorial (assets/unit/hardware.json, built by
 * pipeline/unit/build_hardware.py from the authoritative purchasing list and the step data).
 *
 * One record per hardware item: name, category, identification (spec), picture, CAD node ids, quantity per unit,
 * related steps and its purchasing data (supplier, supplier number, vendor part number, ERP stock number) — or
 * null, shown as "Not provided". The hardware tray, the step card's "Hardware & purchasing" section, the BOM details
 * and the work-area tour all read the same record; nothing here invents or completes purchasing data.
 */
export const NOT_PROVIDED = 'Not provided';
/** v4.0 / v4.1: parts developed and manufactured by AEROEX (hardware.json purchasing.inHouse, supplier "AEROEX Manufacturing")
 *  have no vendor part number: their classification ("In-house part") is shown in its place. */
export const IN_HOUSE_PN = 'In-house part';

export class HardwareCatalog {
  static async load(base) {
    const r = await fetch(base + 'hardware.json');
    if (!r.ok) throw new Error(`hardware.json: HTTP ${r.status}`);
    return new HardwareCatalog(await r.json(), base);
  }

  constructor(data, base = 'assets/unit/') {
    this.data = data;
    this.base = base;
    this.items = new Map(data.items.map((i) => [i.id, i]));
    this.byNode = new Map();
    for (const i of data.items) for (const n of i.nodes) if (!this.byNode.has(n)) this.byNode.set(n, i);
    this.steps = data.steps;
    this.prep = data.prep;
  }

  /** Items of a step (0-based position): [{ item, qty, use, isNew }] — empty outside the numbered steps. */
  forStep(pos) {
    const s = pos >= 0 ? this.steps[pos] : null;
    if (!s) return [];
    return s.items.map((x) => ({ ...x, item: this.items.get(x.id) })).filter((x) => x.item);
  }

  /** Picture URL of an item (relative to the page). */
  image(item) { return item.image; }

  /** Purchasing fields for display: supplier (with its ERP supplier number), vendor P/N, ERP stock number. */
  static buy(item) {
    const p = item && item.purchasing;
    if (!p) return { provided: false, supplier: NOT_PROVIDED, number: null, pn: NOT_PROVIDED, stock: null, confirm: false };
    // v4.0: AEROEX in-house components (no outside supplier, no supplier number) and items provided with another one
    // (the motor information sticker comes with the motorized impeller: that item's supplier and vendor P/N)
    return { provided: true, supplier: p.supplier, number: p.supplierNumber ?? null, pn: p.vendorPartNumber || (p.inHouse ? (p.classification || IN_HOUSE_PN) : NOT_PROVIDED),
      stock: p.erpStock, inHouse: !!p.inHouse, withItem: p.providedWith ? (p.providedWithName || p.providedWith) : null,
      confirm: p.match === 'Medium' || p.match === 'Low', match: p.match, uom: p.uom, qtyPerUom: p.qtyPerUom };
  }

  /** Step card section: one line per item of the step (quantity, name, use, supplier, vendor P/N). HTML. */
  cardHtml(pos, tools = []) {
    const rows = this.forStep(pos);
    const t = tools.length ? `<div class="hw-tools"><b>Tools:</b> ${tools.map((x) => esc(x)).join(' · ')}</div>` : '';
    if (!rows.length) return t || null;
    const li = rows.map(({ item, qty, use, isNew }) => {
      const b = HardwareCatalog.buy(item);
      const sup = b.provided ? `${esc(b.supplier)}${b.number != null ? ` <span class="hwp-num">#${esc(b.number)}</span>` : ''}` : `<span class="hwp-missing">${NOT_PROVIDED}</span>`;
      const pn = b.provided ? `<span class="mono">${esc(b.pn)}</span>` : `<span class="hwp-missing">${NOT_PROVIDED}</span>`;
      return `<li class="hwp-item" data-hw="${esc(item.id)}">`
        + `<span class="hwp-name"><b>${qty} ×</b> ${esc(item.name)}${isNew ? '' : ' <span class="hwp-tag">in use</span>'}</span>`
        + (use ? `<span class="hwp-use">${esc(use)}</span>` : '')
        + `<span class="hwp-buy">Supplier: ${sup} · Vendor P/N: ${pn}${b.stock ? ` · ERP ${esc(b.stock)}` : ''}${b.withItem ? ` · <span class="hwp-with">provided with the ${esc(b.withItem.toLowerCase())} (motor manufacturing)</span>` : ''}${b.confirm ? ' · <span class="hwp-conf">ERP match to confirm</span>' : ''}</span>`
        + '</li>';
    }).join('');
    return `<div class="hwp" aria-label="Hardware and purchasing information"><div class="hwp-head">Hardware &amp; purchasing</div><ul class="hwp-list">${li}</ul></div>${t}`;
  }
}
