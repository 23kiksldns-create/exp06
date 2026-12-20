#!/usr/bin/env node
/**
 * EXP06 v3 §3 Zero-Occlusion Verification (qa/occlusion.mjs -> qa/OCCLUSION.json)
 * Checks every STANDARD §5 viewport (2560x1440, 1920x1080, 1024x576, 800x450, 400x225, 425x812)
 * in BOTH idle and mid-spin states (Base + Bonus) verifying 0 px intersection between any
 * symbol cell (.sym) and any chrome/art element (logo, heroine, HUD controls, fsBar, frame rails).
 */
import { createRequire } from 'node:module';
import { spawn, execSync } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';

const require = createRequire(import.meta.url);
const { chromium, webkit } = require('playwright');

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith('--') ? [...a, [v.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : 'true']] : a), []));
const OUT = resolve(ROOT, args.out || 'qa/OCCLUSION.json');
const DIST = resolve(ROOT, args.dist || 'build/dist-1.8.3');
const MATH = resolve(ROOT, args.math || 'artifacts/math/fast-mobile-premium');

const VIEWPORTS = [
  [2560, 1440],
  [1920, 1080],
  [1024, 576],
  [800, 450],
  [400, 225],
  [425, 812],
];

const CHROME_SELECTORS = [
  '#title', '#heroWrap', '#btnModes', '#btnMenu', '#btnSound',
  '#stBalance', '#stWin', '#stBet', '#betDown', '#betUp',
  '#btnAuto', '#btnTurbo', '#btnSpin', '#armTag', '#fsBar',
];

function gitCommit() {
  if (process.env.CI_COMMIT) return process.env.CI_COMMIT;
  try { return execSync('git rev-parse --short HEAD', { cwd: ROOT, encoding: 'utf8' }).trim(); } catch { return 'unknown'; }
}

function getFreePort() {
  return new Promise((res, rej) => {
    const srv = createServer();
    srv.listen(0, '127.0.0.1', () => { const { port } = srv.address(); srv.close(() => res(port)); });
    srv.on('error', rej);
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

async function measureOcclusion(page, label) {
  return page.evaluate(({ selectors, label }) => {
    const isVisible = (el) => {
      if (!el || el.hidden || el.closest('[hidden]')) return false;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.05) return false;
      const r = el.getBoundingClientRect();
      return r.width > 1 && r.height > 1;
    };
    const overlapPx = (a, b) => {
      const ix = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
      const iy = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
      return Math.round(ix * iy);
    };
    const board = document.getElementById('board');
    const boardRect = board ? board.getBoundingClientRect() : null;
    const cells = [...document.querySelectorAll('#board .sym')].map((el, i) => ({
      idx: i, sym: el.dataset.sym || '', rect: el.getBoundingClientRect(),
    })).filter((c) => c.rect.width > 1 && c.rect.height > 1 &&
      (!boardRect || (c.rect.bottom > boardRect.top + 1 && c.rect.top < boardRect.bottom - 1)));

    const collisions = [];
    // 1. Check every visible chrome/heroine/logo/HUD control against every visible symbol cell
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (!isVisible(el)) continue;
      const r = el.getBoundingClientRect();
      for (const c of cells) {
        const px = overlapPx(r, c.rect);
        if (px > 0) {
          collisions.push({
            state: label, occluder: sel, cellIdx: c.idx, sym: c.sym, overlapPx: px,
            occluderRect: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)],
            cellRect: [Math.round(c.rect.left), Math.round(c.rect.top), Math.round(c.rect.right), Math.round(c.rect.bottom)],
          });
        }
      }
    }

    // 2. Verify every settled symbol cell lies strictly inside the painted frame's inner window
    const frameEl = document.getElementById('frameArt');
    const layout = window.__exp06?.layout?.();
    if (frameEl && layout && layout.inner && !label.includes('spin')) {
      const inn = layout.inner;
      const innerRect = { left: inn.x, top: inn.y, right: inn.x + inn.w, bottom: inn.y + inn.h };
      for (const c of cells) {
        const outL = Math.max(0, innerRect.left - c.rect.left);
        const outT = Math.max(0, innerRect.top - c.rect.top);
        const outR = Math.max(0, c.rect.right - innerRect.right);
        const outB = Math.max(0, c.rect.bottom - innerRect.bottom);
        const over = Math.max(outL, outT, outR, outB);
        if (over > 1.5) {
          collisions.push({
            state: label, occluder: '#frameArt(rail)', cellIdx: c.idx, sym: c.sym,
            overlapPx: Math.round(over * Math.max(c.rect.width, c.rect.height)),
          });
        }
      }
    }

    // 3. Verify zero horizontal clipping or viewport edge overflow on key HUD labels (#btnModes small, #title .l2/.w1)
    if (label.endsWith(':base_idle')) {
      const modeSmall = document.querySelector('#btnModes small');
      if (isVisible(modeSmall)) {
        const clipPx = Math.ceil(modeSmall.scrollWidth - modeSmall.clientWidth - 0.5);
        if (clipPx > 0) {
          collisions.push({
            state: label, occluder: '#btnModes small(text-clip)', cellIdx: -1, sym: modeSmall.textContent || '',
            overlapPx: clipPx,
            detail: { scrollWidth: modeSmall.scrollWidth, clientWidth: modeSmall.clientWidth },
          });
        }
      }
      for (const tSel of ['#title .w1', '#title .l2']) {
        const tel = document.querySelector(tSel);
        if (!isVisible(tel)) continue;
        const tr = tel.getBoundingClientRect();
        const outL = Math.max(0, -tr.left);
        const outR = Math.max(0, tr.right - window.innerWidth);
        const over = Math.ceil(Math.max(outL, outR) - 0.5);
        if (over > 0) {
          collisions.push({
            state: label, occluder: `${tSel}(viewport-overflow)`, cellIdx: -1, sym: tel.textContent || '',
            overlapPx: over,
            detail: { left: +tr.left.toFixed(1), right: +tr.right.toFixed(1), viewportW: window.innerWidth },
          });
        }
      }
    }

    return {
      state: label,
      visibleCells: cells.length,
      collisionCount: collisions.length,
      maxOverlapPx: collisions.reduce((m, x) => Math.max(m, x.overlapPx), 0),
      collisions,
    };
  }, { selectors: CHROME_SELECTORS, label });
}

async function main() {
  mkdirSync(dirname(OUT), { recursive: true });
  const port = await getFreePort();
  const srv = spawn(process.execPath, [
    join(ROOT, 'code/scripts/mock-rgs-server.mjs'), '--math', MATH, '--static', DIST, '--port', String(port), '--modes', 'BASE,HALO_AWAKENING',
  ], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await waitHealth(baseUrl);
    const results = [];
    let totalCollisions = 0;
    let maxOverlapPx = 0;
    const renderers = [];

    for (const [engName, bType] of [['chromium', chromium], ['webkit', webkit]]) {
      const browser = await bType.launch({ headless: true });
      try {
        let engRenderer = 'unknown';
        for (const [w, h] of VIEWPORTS) {
          const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: h > w });
          const page = await ctx.newPage();
          const sid = `occ-${engName}-${w}x${h}-${Date.now()}`;
          await page.goto(`${baseUrl}/index.html?sessionID=${sid}&rgs_url=${encodeURIComponent(baseUrl)}&lang=en&currency=USD&nosplash=1`, { waitUntil: 'load' });
          await page.waitForFunction(() => window.__exp06?.state && !document.getElementById('app').classList.contains('booting'), null, { timeout: 20000 });
          await page.waitForTimeout(180);
          if (engRenderer === 'unknown') {
            engRenderer = await page.evaluate(() => {
              try {
                const c = document.createElement('canvas');
                const gl = c.getContext('webgl') || c.getContext('experimental-webgl');
                if (!gl) return 'no-webgl';
                const ext = gl.getExtension('WEBGL_debug_renderer_info');
                return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
              } catch { return 'unknown'; }
            });
            renderers.push(`${engName}:${engRenderer}`);
          }

          await page.waitForFunction(() => document.querySelectorAll('#board .sym').length === 25, null, { timeout: 10000 });
          const idleRes = await measureOcclusion(page, `${engName}:${w}x${h}:base_idle`);
          results.push(idleRes);

          await page.click('#btnSpin');
          // Wait for the old board to clear and atomically measure mid-spin once >=18 new cells are visible inside #board.
          // Never mask a collision: stop immediately if any sample reports collisionCount > 0.
          await page.waitForTimeout(260);
          let spinRes = await measureOcclusion(page, `${engName}:${w}x${h}:base_spin`);
          for (let attempt = 0; attempt < 50 && spinRes.collisionCount === 0 && spinRes.visibleCells < 18; attempt++) {
            await page.waitForTimeout(60);
            spinRes = await measureOcclusion(page, `${engName}:${w}x${h}:base_spin`);
          }
          results.push(spinRes);
          await page.waitForFunction(() => !window.__exp06?.state?.busy, null, { timeout: 20000 });
          await page.waitForFunction(() => document.querySelectorAll('#board .sym').length === 25, null, { timeout: 10000 });

          await page.click('#btnModes');
          await page.click('.mode[data-m="HALO_AWAKENING"]');
          await page.click('button[data-a="ok"]');
          // A full DOM grid can still be above the board during its drop.
          // Count and check collisions in the SAME frame, including entry.
          const label=engName+':'+w+'x'+h+':bonus_hud';
          const deadline=Date.now()+60000;
          let bonusRes,probes=0;
          do {
            await page.waitForFunction(()=>window.__exp06.hero().form==='devil'&&
              document.querySelector('#app.bonus:not(.wiping)')&&!document.querySelector('#fsBar').hidden,
              null,{timeout:Math.max(1,deadline-Date.now())});
            bonusRes=await measureOcclusion(page,label);
            probes++;
            if(bonusRes.collisionCount||bonusRes.visibleCells===25)break;
            await page.waitForTimeout(32);
          }while(Date.now()<deadline);
          bonusRes.probes=probes;
          if(!bonusRes.collisionCount&&bonusRes.visibleCells!==25)throw Error('bonus grid never settled '+label);
          results.push(bonusRes);

          for (const r of [idleRes, spinRes, bonusRes]) {
            totalCollisions += r.collisionCount;
            maxOverlapPx = Math.max(maxOverlapPx, r.maxOverlapPx);
          }
          await ctx.close();
        }
      } finally {
        await browser.close();
      }
    }

    const lowCellStates = results.filter((r) => r.visibleCells < 15);
    const minVisibleCells = results.length ? Math.min(...results.map((r) => r.visibleCells)) : 0;
    const report = {
      schema: 'exp06.occlusion.v3',
      generatedAtUtc: new Date().toISOString(),
      commit: gitCommit(),
      tool: 'playwright (chromium + webkit)',
      engine: 'chromium+webkit',
      os: `${os.platform()} ${os.release()} (${os.arch()})`,
      renderer: renderers.join(' | '),
      thresholdMaxOverlapPx: 0,
      thresholdMinVisibleCells: 15,
      viewportsChecked: VIEWPORTS.map(([w, h]) => `${w}x${h}`),
      totalStatesChecked: results.length,
      minVisibleCells,
      lowCellStatesCount: lowCellStates.length,
      totalCollisions,
      maxOverlapPx,
      pass: totalCollisions === 0 && maxOverlapPx === 0 && lowCellStates.length === 0,
      states: results,
    };
    writeFileSync(OUT, JSON.stringify(report, null, 2) + '\n');
    console.log(`OCCLUSION ${report.pass ? 'PASS' : 'FAIL'} states=${results.length} minCells=${minVisibleCells} collisions=${totalCollisions} maxOverlapPx=${maxOverlapPx}`);
    for (const st of results.filter((x) => x.collisionCount > 0)) {
      console.log(`  FAIL ${st.state}:`, JSON.stringify(st.collisions.slice(0, 5)));
    }
    if (!report.pass) process.exit(1);
  } finally {
    try { await fetch(`${baseUrl}/__qa/shutdown`, { method: 'POST', body: '{}' }); } catch {}
    srv.kill('SIGTERM');
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
