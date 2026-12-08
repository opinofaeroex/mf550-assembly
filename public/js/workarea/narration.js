/**
 * v3.1 work-area narration script: one spoken introduction per section of the WORK AREA view (overview, each station, the
 * clip-nut preparation, the review). The texts are built at data time (pipeline/workarea/build_workarea.py, `narration`), recorded
 * with the app's natural voice (tools/narration: keys wa-overview, wa-station-<id>, wa-prep, wa-review) and played by
 * WorkArea.js through the app's Narrator (browser voice as fallback). Shared by the recorder (export-script.mjs) and the app.
 */
export function workAreaNarration(data) {
  const n = data.narration || {};
  const out = [];
  if (n.overview) out.push({ key: 'wa-overview', section: 'overview', text: n.overview });
  for (const s of data.stations || []) if (n.stations && n.stations[s.id]) out.push({ key: `wa-station-${s.id}`, section: `station:${s.id}`, text: n.stations[s.id] });
  if (n.prep) out.push({ key: 'wa-prep', section: 'prep', text: n.prep });
  if (n.review) out.push({ key: 'wa-review', section: 'review', text: n.review });
  return out;
}

/** Section of a tour stage: items belong to their station (its narration keeps playing — one narration per section). */
export function sectionOf(stage) {
  if (!stage) return null;
  if (stage.type === 'overview') return 'overview';
  if (stage.type === 'review') return 'review';
  if (stage.type === 'prep') return 'prep';
  return stage.station ? `station:${stage.station.id}` : null;
}
