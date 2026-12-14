#!/usr/bin/env node
/**
 * Prints the spoken narration script of every navigation position as JSON
 * (input of tools/narration/generate.py). Uses the app's own modules, so the
 * recordings always match what the app expects to play.
 *
 *   node --no-warnings tools/narration/export-script.mjs > script.json
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const pub = (p) => path.join(ROOT, 'public', p);
const { AssemblyModel } = await import(pub('js/data/AssemblyModel.js'));
const { CONFIG } = await import(pub('js/config.js'));
const { spokenText, forSpeech, narrationKey } = await import(pub('js/audio/spokenScript.js'));
const { positionText } = await import(pub('js/ui/text.js'));

const model = new AssemblyModel(JSON.parse(readFileSync(pub(CONFIG.assemblyUrl), 'utf8')));
model.meta.displayName = CONFIG.productName;

const slug = (s) => s.toLowerCase().replace(/<[^>]+>/g, '').replace(/&[a-z]+;/g, '')
  .replace(/\(\s*(\d+)\s*\/\s*(\d+)\s*\)/g, '$1-of-$2').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const out = [];
for (let pos = -2; pos <= model.stepCount; pos++) {
  const key = narrationKey(model, pos);
  const t = positionText(model, pos);
  const text = spokenText(model, pos);
  out.push({
    key, pos, text, speech: forSpeech(text),
    file: key.startsWith('step-') ? `${key}-${slug(t.title)}` : key,
  });
}
// v2.4: the unit installation tutorial (keys unit-overview, unit-kit, unit-step-NN) — the exact text the app narrates
const { narrationText, unitNarrationKey } = await import(pub('js/audio/narrationScript.js'));
const unit = new AssemblyModel(JSON.parse(readFileSync(pub(CONFIG.tutorials.unit.assemblyUrl), 'utf8')));
unit.meta.displayName = CONFIG.productName;
for (let pos = -2; pos < unit.stepCount; pos++) {
  const key = unitNarrationKey(unit, pos);
  const text = narrationText(unit, pos);
  // v2.6: narration sync cues — [sentence prefix, step time (s)]: generate.py pads the pause before that sentence
  // v4.0: a step played faster (rate) reaches a step time t after t / rate seconds of the recording
  const rate = pos >= 0 ? unit.steps[pos].rate || 1 : 1;
  const cues = pos >= 0 && unit.steps[pos].speechCues ? unit.steps[pos].speechCues.map(([p, t]) => [forSpeech(p), Math.round((t / rate) * 100) / 100]) : undefined;
  out.push({ key, pos, text, speech: forSpeech(text), tutorial: 'unit', ...(cues ? { cues, startDelay: CONFIG.narration.startDelayMs / 1000 } : {}),
    file: pos >= 0 ? `${key}-${slug(unit.steps[pos].title)}` : key });
}
// v3.1: the work area (keys wa-overview, wa-station-<id>, wa-prep, wa-review) — the texts WorkArea.js narrates, one per section
const wa = JSON.parse(readFileSync(pub('assets/workarea/workarea.json'), 'utf8'));
const { workAreaNarration } = await import(pub('js/workarea/narration.js'));
for (const { key, text } of workAreaNarration(wa)) out.push({ key, pos: null, text, speech: forSpeech(text), tutorial: 'workarea', file: key });
process.stdout.write(JSON.stringify({ product: CONFIG.productName, positions: out }, null, 1) + '\n');
