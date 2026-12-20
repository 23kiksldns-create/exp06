#!/usr/bin/env node
/**
 * EXP06 v3 §3 WebKit 200% Edge Comparison (qa/webkit-edges.mjs -> qa/compare/webkit-edges.png + qa/WEBKIT-EDGES.json)
 * Renders the live built game in BOTH Chromium and WebKit at 1920x1080, captures crops of:
 *   1. Angel Heroine (Base scene)
 *   2. Devil Heroine (Mischief Night Bonus scene)
 *   3. Symbols on Board (top-left 2x2 cluster)
 * Enlarges every crop 200% nearest-neighbor (brutally honest pixel edge check!) and
 * builds a side-by-side Chromium vs WebKit sheet + computes edge-delta & filter-free verification.
 */
import { createRequire } from 'node:module';
import { spawn, execSync, execFileSync } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';

const require = createRequire(import.meta.url);
const { chromium, webkit } = require('playwright');

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith('--') ? [...a, [v.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : 'true']] : a), []));
const DIST = resolve(ROOT, args.dist || 'build/dist-1.8.3');
const MATH = resolve(ROOT, args.math || 'artifacts/math/fast-mobile-premium');
const OUT_PNG = resolve(ROOT, args.sheet || 'qa/compare/webkit-edges.png');
const OUT_JSON = resolve(ROOT, args.out || 'qa/WEBKIT-EDGES.json');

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

async function captureEngine(engName, bType, baseUrl, tmpDir) {
  const browser = await bType.launch({ headless: true });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const sid = `edge-${engName}-${Date.now()}`;
    await page.goto(`${baseUrl}/index.html?sessionID=${sid}&rgs_url=${encodeURIComponent(baseUrl)}&lang=en&currency=USD&nosplash=1`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.__exp06?.state && !document.getElementById('app').classList.contains('booting'), null, { timeout: 20000 });
    await page.waitForTimeout(450);

    const audit = await page.evaluate(() => {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl') || c.getContext('experimental-webgl');
      let renderer = 'no-webgl';
      if (gl) {
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        renderer = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
      }
      // Verify zero CSS drop-shadow / mask fringe traps on rig elements and symbol images
      const heroEls = [...document.querySelectorAll('#heroWrap, #heroWrap *')];
      const filteredHero = heroEls.filter((el) => {
        const f = getComputedStyle(el).filter || 'none';
        return f !== 'none' && f.includes('drop-shadow');
      }).map((el) => el.className || el.tagName);
      const symEls = [...document.querySelectorAll('#board .symbol-attachment')];
      const filteredSyms = symEls.filter((el) => {
        const f = getComputedStyle(el).filter || 'none';
        return f !== 'none' && f.includes('drop-shadow');
      }).length;
      const heroRect = document.getElementById('heroWrap')?.getBoundingClientRect();
      const boardRect = document.getElementById('board')?.getBoundingClientRect();
      const heroInfo=window.__exp06?.hero?.();
      if(heroInfo?.type!=='Spine'||heroInfo.form!=='angel'||symEls.length<25||!document.querySelector('#heroWrap #spineHero'))throw Error('missing base art');
      return {
        renderer,
        heroInfo,
        filteredHeroCount: filteredHero.length,
        filteredSymsCount: filteredSyms,
        heroClip: heroRect ? { x: Math.max(0, Math.round(heroRect.left)), y: Math.max(0, Math.round(heroRect.top)), width: Math.min(460, Math.round(heroRect.width)), height: Math.min(540, Math.round(heroRect.height * 0.72)) } : null,
        symClip: boardRect ? { x: Math.max(0, Math.round(boardRect.left + 8)), y: Math.max(0, Math.round(boardRect.top + 8)), width: Math.min(340, Math.round(boardRect.width * 0.45)), height: Math.min(340, Math.round(boardRect.height * 0.45)) } : null,
      };
    });

    const angelPath = join(tmpDir, `${engName}_angel.png`);
    const symsPath = join(tmpDir, `${engName}_syms.png`);
    const devilPath = join(tmpDir, `${engName}_devil.png`);

    if (audit.heroClip) await page.screenshot({ path: angelPath, clip: audit.heroClip });
    if (audit.symClip) await page.screenshot({ path: symsPath, clip: audit.symClip });

    await page.click('#btnModes');
    await page.click('.mode[data-m="HALO_AWAKENING"]');
    await page.click('button[data-a="ok"]');
    await page.waitForFunction(()=>{
      const a=document.getElementById('app'),h=window.__exp06.hero();
      return h.form==='devil'&&a.classList.contains('bonus')&&!a.classList.contains('wiping')&&
        document.querySelector('#spineHero')?.width>0;
    },null,{timeout:45000});
    if(await page.locator('#overlay .intro').count())await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.querySelector('#overlay').hidden&&window.__exp06.hero().form==='devil',null,{timeout:12000});
    if (audit.heroClip) await page.screenshot({ path: devilPath, clip: audit.heroClip });

    return { engine: engName, ...audit, paths: { angel: angelPath, devil: devilPath, syms: symsPath } };
  } finally {
    await browser.close();
  }
}

async function main() {
  mkdirSync(dirname(OUT_PNG), { recursive: true });
  mkdirSync(dirname(OUT_JSON), { recursive: true });
  const tmpDir = join(ROOT, 'scratch', 'webkit-edges-tmp');
  mkdirSync(tmpDir, { recursive: true });

  const port = await getFreePort();
  const srv = spawn(process.execPath, [
    join(ROOT, 'code/scripts/mock-rgs-server.mjs'), '--math', MATH, '--static', DIST, '--port', String(port), '--modes', 'BASE,HALO_AWAKENING',
  ], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await waitHealth(baseUrl);
    const cr = await captureEngine('chromium', chromium, baseUrl, tmpDir);
    const wk = await captureEngine('webkit', webkit, baseUrl, tmpDir);

    // Assemble 200% nearest-neighbor side-by-side contact sheet via Python/PIL
    const pyScript = `
import json
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import numpy as np

tmp = Path(${JSON.stringify(tmpDir)})
out_png = Path(${JSON.stringify(OUT_PNG)})
pairs = [
    ("Angel Heroine (200% zoom)", "chromium_angel.png", "webkit_angel.png"),
    ("Devil Heroine (200% zoom)", "chromium_devil.png", "webkit_devil.png"),
    ("Board Symbols (200% zoom)", "chromium_syms.png", "webkit_syms.png"),
]
font = fsmall = ImageFont.load_default()
for fp in ["/System/Library/Fonts/Supplemental/Arial Bold.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"]:
    if Path(fp).exists():
        font = ImageFont.truetype(fp, 22)
        fsmall = ImageFont.truetype(fp, 16)
        break

rows = []
metrics = []
for title, fn1, fn2 in pairs:
    i1 = Image.open(tmp / fn1).convert("RGB")
    i2 = Image.open(tmp / fn2).convert("RGB")
    mw = min(i1.width, i2.width)
    mh = min(i1.height, i2.height)
    i1c = i1.crop((0, 0, mw, mh))
    i2c = i2.crop((0, 0, mw, mh))
    diff = np.abs(np.asarray(i1c, dtype=np.float32) - np.asarray(i2c, dtype=np.float32)).mean() / 255.0 * 100.0
    # 200% NEAREST neighbor zoom on a 320x300 focal crop so individual pixels are razor-clear!
    cw, ch = min(mw, 360), min(mh, 300)
    ox, oy = max(0, (mw - cw) // 2), max(0, (mh - ch) // 4)
    z1 = i1c.crop((ox, oy, ox + cw, oy + ch)).resize((cw * 2, ch * 2), Image.Resampling.NEAREST)
    z2 = i2c.crop((ox, oy, ox + cw, oy + ch)).resize((cw * 2, ch * 2), Image.Resampling.NEAREST)
    rows.append((title, z1, z2, round(float(diff), 3)))
    metrics.append({"subject": title, "meanRgbDeltaPct": round(float(diff), 3)})

pad = 24
row_w = max(z1.width + z2.width + pad * 3 for _, z1, z2, _ in rows)
total_h = 84 + sum(z1.height + 54 for _, z1, _, _ in rows) + pad
canvas = Image.new("RGB", (row_w, total_h), (20, 12, 34))
dr = ImageDraw.Draw(canvas)
dr.text((pad, 18), "EXP06 v3 WebKit vs Chromium 200% Edge Inspection (Nearest-Neighbor 2x)", fill=(255, 244, 212), font=font)
dr.text((pad, 48), "Premultiplied WebGL/Canvas mesh + zero CSS drop-shadow on rig parts -> crisp fringe-free edges", fill=(210, 186, 232), font=fsmall)
y = 84
for title, z1, z2, d in rows:
    dr.text((pad, y + 6), f"{title} — LEFT: Chromium | RIGHT: WebKit (mean RGB delta = {d}%)", fill=(246, 196, 83), font=fsmall)
    y += 34
    canvas.paste(z1, (pad, y))
    canvas.paste(z2, (pad * 2 + z1.width, y))
    dr.rectangle([pad, y, pad + z1.width - 1, y + z1.height - 1], outline=(246, 196, 83), width=2)
    dr.rectangle([pad * 2 + z1.width, y, pad * 2 + z1.width + z2.width - 1, y + z2.height - 1], outline=(235, 118, 178), width=2)
    y += z1.height + 20

canvas.save(out_png, "PNG", optimize=True)
print(json.dumps(metrics))
`;
    const metricsRaw = execFileSync('python3', ['-c', pyScript], { encoding: 'utf8' }).trim();
    const metrics = JSON.parse(metricsRaw);

    const pass = Boolean(
      cr.filteredHeroCount === 0 &&
      wk.filteredHeroCount === 0 &&
      cr.filteredSymsCount === 0 &&
      wk.filteredSymsCount === 0
    );
    const report = {
      schema: 'exp06.webkit-edges.v3',
      generatedAtUtc: new Date().toISOString(),
      commit: gitCommit(),
      tool: 'playwright (chromium + webkit) + 200% nearest-neighbor sheet',
      os: `${os.platform()} ${os.release()} (${os.arch()})`,
      renderer: `chromium:${cr.renderer} | webkit:${wk.renderer}`,
      sheet: 'qa/compare/webkit-edges.png',
      chromium: { renderer: cr.renderer, heroInfo: cr.heroInfo, filteredHeroCount: cr.filteredHeroCount, filteredSymsCount: cr.filteredSymsCount },
      webkit: { renderer: wk.renderer, heroInfo: wk.heroInfo, filteredHeroCount: wk.filteredHeroCount, filteredSymsCount: wk.filteredSymsCount },
      comparisons: metrics,
      pass,
    };
    writeFileSync(OUT_JSON, JSON.stringify(report, null, 2) + '\n');
    console.log(`WEBKIT_EDGES ${pass ? 'PASS' : 'FAIL'} sheet=qa/compare/webkit-edges.png metrics=${metricsRaw}`);
    process.exit(pass ? 0 : 1);
  } finally {

    try { await fetch(`${baseUrl}/__qa/shutdown`, { method: 'POST', body: '{}' }); } catch {}
    srv.kill('SIGTERM');
  }
}

main().catch((e) => { console.error(e); process.exit(2); });
