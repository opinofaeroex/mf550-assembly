#!/usr/bin/env node
/**
 * render-hardware.cjs — v3.0 pictures of the hardware items (npm run unit:hardware after build_hardware.py)
 *
 * Reads public/assets/unit/hardware.json and renders every item whose picture comes from the CAD (render.nodes: the item's
 * own nodes of the unit GLB, its own materials) or is a representative shape (render.shape: sealant cartridges, cable tie,
 * gasket tape — no CAD model exists) to public/assets/unit/hardware/<id>.png (320 × 320, transparent). Label pictures
 * are the label artwork itself (assets/unit/decals) and are not rendered here.
 */
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PORT = 8794;
(async () => {
  const H = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/unit/hardware.json'), 'utf8'));
  const outDir = path.join(ROOT, 'public/assets/unit/hardware');
  fs.mkdirSync(outDir, { recursive: true });
  const srv = spawn(process.execPath, [path.join(ROOT, 'tools/serve.mjs'), '--port', String(PORT), '--host', '127.0.0.1', '--root', ROOT], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 900));
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  let n = 0;
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 320 }, deviceScaleFactor: 1 });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`http://127.0.0.1:${PORT}/tools/render/hardware.html`);
    await page.waitForFunction(() => window.ready === true, null, { timeout: 120000 });
    for (const it of H.items) {
      if (!it.render) continue;
      const url = await page.evaluate((item) => window.renderItem(item), it);
      fs.writeFileSync(path.join(outDir, `${it.id}.png`), Buffer.from(url.split(',')[1], 'base64'));
      n++;
    }
    if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
  } finally {
    await browser.close(); srv.kill();
  }
  console.log(`${n} hardware pictures -> public/assets/unit/hardware/`);
})();
