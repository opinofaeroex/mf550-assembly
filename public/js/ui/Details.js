import { esc, fmt, displayName } from './text.js';

const MISSING = '<dd class="missing">Not in STEP file</dd>';   // optional: pipeline --bom-csv

/**
 * Details — data sheet for the selected BOM row / part instance.
 * Shows only what the CAD data contains; everything else is marked missing.
 */
export class Details {
  constructor(model, els) {
    this.model = model;
    this.els = els;
  }

  show(sel) {
    if (!sel) { this.els.root.hidden = true; return; }
    const m = this.model;
    const row = sel.row;
    const inst = sel.partId ? m.node(sel.partId) : null;
    const first = m.node(row.nodes[0]);
    const parent = m.node(row.parent);
    const total = m.partsList.find((p) => p.name === row.name);
    const ex = first.bboxMax.map((v, i) => (v - first.bboxMin[i]) * 1000);
    const type = row.unit ? 'Purchased / imported unit (handled as one component)'
      : row.kind === 'sub-assembly' ? `Sub-assembly (${m.partsUnder(first.id).length} parts)`
        : 'Part';
    const steps = row.steps.length ? row.steps.map((s) => s + 1).join(', ') : row.insideUnit ? 'Part of a purchased unit' : '—';
    const flag = (inst && inst.flag) || first.flag;

    const kind = row.unit ? 'Purchased unit' : row.kind === 'sub-assembly' ? 'Sub-assembly' : 'Part';
    this.els.item.textContent = `${kind}${inst ? ' · instance ' + inst.cad : ''}`;
    this.els.title.textContent = displayName(row);
    const rows = [
      ['Name', row.label
        ? `<dd>${esc(row.label)}${row.kind === 'sub-assembly' ? ' <span class="muted">(derived from its largest part — no sub-assembly names in the STEP)</span>' : ''}</dd>`
        : '<dd class="missing">Not in STEP file</dd>'],
      ['Component (CAD)', `<dd class="mono">${esc(row.name)}</dd>`],
      ['Part number', row.partNumber ? `<dd class="mono">${esc(row.partNumber)}</dd>` : '<dd class="missing">Not in STEP file — CAD name shown</dd>'],
      ['Quantity', `<dd>${row.qty} in ${esc(displayName(parent))}${total && row.kind === 'part' && total.qty !== row.qty ? ` · ${total.qty} in product` : ''}</dd>`],
      ['Type', `<dd>${esc(type)}</dd>`],
      ['Parent assembly', `<dd>${esc(this.#path(first).join(' › '))}</dd>`],
      ['Assembly step', `<dd>${steps}</dd>`],
      ['Envelope', `<dd>${ex.map((v) => fmt(v, 1)).join(' × ')} mm</dd>`],
      ['Volume', `<dd>${fmt(first.volumeMm3 / 1000, 2)} cm³ (from CAD solid)</dd>`],
      ['Description', row.description ? `<dd>${esc(row.description)}</dd>` : MISSING],
      ['Material', row.material ? `<dd>${esc(row.material)}</dd>` : MISSING],
    ];
    if (row.revision) rows.push(['Revision', `<dd class="mono">${esc(row.revision)}</dd>`]);
    // v3.0: purchasing data of the hardware item this part belongs to (assets/unit/hardware.json — the same record as the
    // hardware panel and the step card); "Not provided" when the purchasing list has none
    const hw = this.hardwareOf ? this.hardwareOf(inst ? inst.id : first.id) : null;
    if (hw) {
      const p = hw.purchasing;
      rows.push(['Hardware item', `<dd>${esc(hw.name)} · ${hw.quantityPerUnit} per unit · steps ${hw.relatedSteps.join(', ') || '—'}</dd>`]);
      rows.push(['Supplier', p ? `<dd>${esc(p.supplier)}${p.supplierNumber != null ? ` <span class="muted">#${esc(p.supplierNumber)}</span>` : ''}</dd>` : '<dd class="missing">Not provided</dd>']);
      rows.push(['Vendor P/N', p ? `<dd class="mono">${esc(p.vendorPartNumber || (p.inHouse ? (p.classification || 'In-house part') : 'Not provided'))}${p.erpStock ? ` <span class="muted">· ERP ${esc(p.erpStock)}</span>` : ''}</dd>` : '<dd class="missing">Not provided</dd>']);
      if (p && p.providedWith) rows.push(['Note', `<dd>Provided with the ${esc((p.providedWithName || p.providedWith).toLowerCase())} (motor manufacturing)</dd>`]);   // v4.0
    }
    if (flag) rows.push(['Geometry note', `<dd>${esc(flag)}</dd>`]);
    this.els.grid.innerHTML = rows.map(([k, v]) => `<dt>${k}</dt>${v}`).join('');
    this.els.goto.disabled = row.steps.length === 0;
    this.els.root.hidden = false;
  }

  /** Names of the assemblies above a node, product first (visible names, no item numbers). */
  #path(node) {
    const out = [];
    for (let p = this.model.parentOf(node.id); p; p = this.model.parentOf(p.id)) out.unshift(displayName(p));
    return out;
  }
}
