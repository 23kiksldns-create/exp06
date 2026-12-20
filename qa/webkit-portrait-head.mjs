#!/usr/bin/env node
/**
 * EXP06 R4-01 Regression Gate: WebKit Portrait 425x812 First-Visible-Frame Head-Intact Verification
 * (qa/webkit-portrait-head.mjs -> qa/webkit-portrait-head.json + qa/compare/webkit-portrait-425x812-proof.png)
 *
 * Reproduces cold-cache 425x812 WebKit portrait loads (6 cold loads: 3x @1x + 3x @2x after desktop/mini
 * pre-loads) and verifies via pixel analysis that Angel's head crown (headTop) and face (faceMid) are
 * present FROM THE VERY FIRST VISIBLE FRAME (0 ms immediately when #app.booting clears) AND at +180 ms
 * on 6/6 cold loads (0 headless/clipped frames, 0 console errors).
 */
import { createRequire } from 'node:module';
import { spawn, execSync, execFileSync } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';

const require = createRequire(import.meta.url);
const { webkit } = require('playwright');

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith('--') ? [...a, [v.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : 'true']] : a), []));
const DIST = resolve(ROOT, args.dist || 'build/dist-1.8.3');
const MATH = resolve(ROOT, args.math || 'artifacts/math/fast-mobile-premium');
const OUT = resolve(ROOT, args.out || 'qa/webkit-portrait-head.json');
const SHOT_OUT = resolve(ROOT, args.shot || 'qa/compare/webkit-portrait-425x812-proof.png');
const WORK_DIR = resolve(ROOT, `.tmp/wk-portrait-head-${process.pid}`);

function gitCommit() {
  if (process.env.CI_COMMIT) return process.env.CI_COMMIT;
  try { return execSync('git rev-parse --short HEAD', { cwd: ROOT, encoding: 'utf8' }).trim(); } catch { return 'unknown'; }
}
function getFreePort() {
  return new Promise((res, rej) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); });
    s.on('error', rej);
  });
}
async function waitHealth(baseUrl, ms = 60000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { const r = await fetch(`${baseUrl}/health`); if (r.ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('mock RGS health timeout');
}

function measureHeadBands(heroPng) {
  return JSON.parse(execFileSync('python3', ['-c', `
import json, numpy as np
from PIL import Image
im = Image.open(${JSON.stringify(heroPng)}).convert('RGB')
arr = np.asarray(im, dtype=np.float32)
H, W, _ = arr.shape
sky_l = arr[:max(4, int(H*0.12)), :max(4, int(W*0.12))]
sky_r = arr[:max(4, int(H*0.12)), int(W*0.88):]
sky = np.concatenate([sky_l.reshape(-1, 3), sky_r.reshape(-1, 3)], axis=0).mean(axis=0)

def band_stats(y0, y1, x0, x1):
    sub = arr[int(H*y0):int(H*y1), int(W*x0):int(W*x1)]
    diff = np.linalg.norm(sub - sky, axis=2)
    warm = (diff > 18.0) & (sub[:, :, 0] >= sub[:, :, 2] - 8.0)
    non_sky = diff > 18.0
    return {
        "warmPct": round(float(warm.mean() * 100.0), 2),
        "nonSkyPct": round(float(non_sky.mean() * 100.0), 2),
        "meanRgb": [round(float(sub[:, :, c].mean()), 1) for c in range(3)],
    }

head_top = band_stats(0.08, 0.24, 0.36, 0.54)
face_mid = band_stats(0.24, 0.42, 0.36, 0.54)
chest_ref = band_stats(0.50, 0.68, 0.34, 0.56)
wings_left = band_stats(0.36, 0.78, 0.24, 0.38)
wings_right = band_stats(0.36, 0.78, 0.54, 0.70)
print(json.dumps({
    "heroImgSize": [W, H],
    "skyBaselineRgb": [round(float(c), 1) for c in sky],
    "headTop": head_top,
    "faceMid": face_mid,
    "chestRef": chest_ref,
    "wingsLeft": wings_left,
    "wingsRight": wings_right,
}))
`], { encoding: 'utf8' }));
}

function isHeadIntact(s) {
  return s.headTop.warmPct >= 20.0 && s.faceMid.warmPct >= 25.0
    && s.headTop.nonSkyPct >= 25.0 && s.faceMid.nonSkyPct >= 30.0
    && (s.wingsLeft?.nonSkyPct ?? 0) >= 15.0 && (s.wingsRight?.nonSkyPct ?? 0) >= 15.0;
}

async function main() {
  mkdirSync(dirname(OUT), { recursive: true });
  mkdirSync(dirname(SHOT_OUT), { recursive: true });
  mkdirSync(WORK_DIR, { recursive: true });

  const port = await getFreePort();
  const srv = spawn(process.execPath, [
    join(ROOT, 'code/scripts/mock-rgs-server.mjs'), '--math', MATH, '--static', DIST, '--port', String(port), '--modes', 'BASE',
  ], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  const baseUrl = `http://127.0.0.1:${port}`;

  let browser;
  try {
    await waitHealth(baseUrl);
    browser = await webkit.launch({ headless: true });

    // Pre-run desktop & mini viewports first (matches rev4_safari_macos load sequence)
    for (const pre of [{ w: 1920, h: 1080, dpr: 1 }, { w: 400, h: 225, dpr: 1 }]) {
      const pctx = await browser.newContext({ viewport: { width: pre.w, height: pre.h }, deviceScaleFactor: pre.dpr });
      const pp = await pctx.newPage();
      await pp.goto(`${baseUrl}/index.html?sessionID=pre-${pre.w}&rgs_url=${encodeURIComponent(baseUrl)}&lang=en&currency=USD&nosplash=1`, { waitUntil: 'load' });
      await pp.waitForFunction(() => window.__exp06?.state && !document.getElementById('app').classList.contains('booting'), { timeout: 25000 });
      await pp.waitForTimeout(250);
      await pctx.close();
    }

    const trials = [
      { id: 'portrait_425x812_dpr1_run1', dpr: 1 },
      { id: 'portrait_425x812_dpr1_run2', dpr: 1 },
      { id: 'portrait_425x812_dpr1_run3', dpr: 1 },
      { id: 'portrait_425x812_dpr2_run1', dpr: 2 },
      { id: 'portrait_425x812_dpr2_run2', dpr: 2 },
      { id: 'portrait_425x812_dpr2_run3', dpr: 2 },
    ];

    const results = [];
    let renderer = 'unknown';
    let bestFullShot = null;
    let bestFirstFrameHeroShot = null;
    let bestSettledHeroShot = null;

    for (const tr of trials) {
      const ctx = await browser.newContext({ viewport: { width: 425, height: 812 }, deviceScaleFactor: tr.dpr });
      const page = await ctx.newPage();
      await page.addInitScript(()=>{
        window.firstDraw={};
        window.__spineMeasure=(src,xy,d,meta)=>{
          if(!d.nativeChecked)throw Error('unverified layer');
          const im=performance.getEntriesByName(new URL(src,location.href).href)[0];
          if(im)firstDraw[meta.id]??={src,density:d.density,at:performance.now()};
        };
      });
      const errors = [];
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      page.on('pageerror', (e) => errors.push(String(e)));

      const sid = `wk-head-${tr.id}-${Date.now()}`;
      await page.goto(`${baseUrl}/index.html?sessionID=${sid}&rgs_url=${encodeURIComponent(baseUrl)}&lang=en&currency=USD&nosplash=1`, { waitUntil: 'domcontentloaded' });
      // Capture IMMEDIATELY on the VERY FIRST VISIBLE FRAME (0 ms delay right when #app.booting clears!)
      await page.waitForFunction(() => window.__exp06?.state && !document.getElementById('app').classList.contains('booting'), null, { timeout: 25000, polling: 'raf' });

      const firstHeroPng = join(WORK_DIR, `${tr.id}_first_frame_hero.png`);
      await page.locator('#heroWrap').screenshot({ path: firstHeroPng });
      const firstFrameStats = measureHeadBands(firstHeroPng);
      const firstFrameHeadIntact = isHeadIntact(firstFrameStats);

      // Also verify settled frame at +180 ms
      await page.waitForTimeout(180);
      const info = await page.evaluate(async () => {
        const c = document.createElement('canvas');
        const gl = c.getContext('webgl2') || c.getContext('webgl');
        const ext = gl?.getExtension('WEBGL_debug_renderer_info');
        const ren = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : (gl?.getParameter(gl.RENDERER) || 'no-webgl');
        const hw = document.getElementById('heroWrap');
        const cv = hw?.querySelector('canvas#spineHero');
        const rect = (cv || hw)?.getBoundingClientRect();
        const dbg = window.__exp06?.hero?.() || {};
        const rig=(await (await fetch('./game-config.json')).json()).skin.assets.heroineRig.heroine;
        const torso=rig.layers.find(l=>l.id==='body');
        return {
          renderer: ren,rect:rect?{x:rect.x,y:rect.y,w:rect.width,h:rect.height}:null,
          torsoTexDims:firstDraw.body?.src===torso.src?torso.source:null,
          pendingTextures:rig.layers.filter(l=>!firstDraw[l.id]).length,
          wholePoseCrossfade:!!hw.querySelector('img,.rig-key'),
          rigArchitecture:dbg.type,layerCount:Object.keys(firstDraw).length,
          drawn:firstDraw,canvases:hw.querySelectorAll('canvas').length
        };
      });
      if (renderer === 'unknown') renderer = info.renderer;

      const fullPng = join(WORK_DIR, `${tr.id}_full.png`);
      const heroPng = join(WORK_DIR, `${tr.id}_hero.png`);
      await page.screenshot({ path: fullPng });
      await page.locator('#heroWrap').screenshot({ path: heroPng });

      const pyStats = measureHeadBands(heroPng);
      const headIntact = isHeadIntact(pyStats);
      const trialPass = info.rigArchitecture==='Spine'&&info.canvases===1&&!info.pendingTextures&&firstFrameHeadIntact && headIntact && errors.length === 0 && Array.isArray(info.torsoTexDims) && info.torsoTexDims[0] >= 128 && info.wholePoseCrossfade === false;

      results.push({
        id: tr.id,
        viewport: `425x812@${tr.dpr}`,
        torsoTexDims: info.torsoTexDims,
        pendingTextures: info.pendingTextures,
        layerCount: info.layerCount,drawn:info.drawn,
        firstFrameHeadTop: firstFrameStats.headTop,
        firstFrameFaceMid: firstFrameStats.faceMid,
        firstFrameWingsLeft: firstFrameStats.wingsLeft,
        firstFrameWingsRight: firstFrameStats.wingsRight,
        firstFrameHeadIntact,
        headTop: pyStats.headTop,
        faceMid: pyStats.faceMid,
        wingsLeft: pyStats.wingsLeft,
        wingsRight: pyStats.wingsRight,
        chestRef: pyStats.chestRef,
        skyBaselineRgb: pyStats.skyBaselineRgb,
        headIntact,
        consoleErrors: errors.length,
        errorSamples: errors.slice(0, 5),
        pass: trialPass,
      });
      if (tr.id === 'portrait_425x812_dpr2_run1') {
        bestFullShot = fullPng;
        bestFirstFrameHeroShot = firstHeroPng;
        bestSettledHeroShot = heroPng;
      }
      await ctx.close();
    }

    // Build clean 3-panel proof image: full 425x812@2x portrait | First Visible Frame (0ms) 200% zoom | Settled (+180ms) 200% zoom
    if (bestFullShot && bestFirstFrameHeroShot && bestSettledHeroShot) {
      execFileSync('python3', ['-c', `
from PIL import Image, ImageDraw
full = Image.open(${JSON.stringify(bestFullShot)}).convert('RGB')
h0 = Image.open(${JSON.stringify(bestFirstFrameHeroShot)}).convert('RGB')
h1 = Image.open(${JSON.stringify(bestSettledHeroShot)}).convert('RGB')
fh = 900
fw = int(round(full.width * (fh / full.height)))
full_r = full.resize((fw, fh), Image.Resampling.LANCZOS)
def mk_zoom(im):
    w, h = im.size
    z = im.resize((w * 2, h * 2), Image.Resampling.NEAREST)
    if z.height > fh - 60:
        sc = (fh - 60) / z.height
        z = z.resize((int(z.width * sc), int(z.height * sc)), Image.Resampling.NEAREST)
    return z
z0 = mk_zoom(h0)
z1 = mk_zoom(h1)
W = fw + z0.width + z1.width + 80
H = fh + 74
out = Image.new('RGB', (W, H), (24, 18, 36))
d = ImageDraw.Draw(out)
d.text((20, 14), 'EXP06 Spine | WebKit 425x812@2 | first visible frame and settled frame', fill=(248, 232, 188))
d.text((20, 40), 'Full 425x812@2x Portrait', fill=(210, 200, 235))
d.text((fw + 40, 40), 'First Visible Frame (0 ms) — 200% Zoom', fill=(150, 250, 180))
d.text((fw + z0.width + 60, 40), 'Settled (+180 ms) — 200% Zoom', fill=(210, 200, 235))
out.paste(full_r, (20, 62))
out.paste(z0, (fw + 40, 62 + (fh - z0.height) // 2))
out.paste(z1, (fw + z0.width + 60, 62 + (fh - z1.height) // 2))
out.save(${JSON.stringify(SHOT_OUT)}, optimize=True)
`]);
    }

    const passedCount = results.filter((r) => r.pass).length;
    const firstFramePassedCount = results.filter((r) => r.firstFrameHeadIntact).length;
    const allPass = results.length === trials.length && passedCount === trials.length;
    const report = {
      schema: 'exp06.webkit-portrait-head.v2',
      generatedAtUtc: new Date().toISOString(),
      commit: gitCommit(),
      tool: 'qa/webkit-portrait-head.mjs (Playwright WebKit 6x cold 425x812 @1x/@2x first-visible-frame + settled head integrity)',
      engine: 'webkit',
      os: `${os.platform()} ${os.release()} (${os.arch()})`,
      renderer,
      trialsTotal: results.length,
      trialsPassed: passedCount,
      firstFramePassed: firstFramePassedCount,
      proofSheet: 'qa/compare/webkit-portrait-425x812-proof.png',
      pass: allPass,
      trials: results,
    };
    writeFileSync(OUT, JSON.stringify(report, null, 2) + '\n');
    console.log(`WEBKIT_PORTRAIT_HEAD ${allPass ? 'PASS' : 'FAIL'} passed=${passedCount}/${results.length} firstFrame=${firstFramePassedCount}/${results.length} renderer="${renderer}" minFirstHeadWarm=${Math.min(...results.map((r) => r.firstFrameHeadTop.warmPct))}% minFirstFaceWarm=${Math.min(...results.map((r) => r.firstFrameFaceMid.warmPct))}%`);
    if (!allPass) process.exit(1);
  } finally {
    if (browser) await browser.close().catch(() => {});
    srv.kill('SIGTERM');
    // Keep diagnostic frames in the CI workspace.
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
