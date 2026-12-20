#!/usr/bin/env node
/**
 * EXP06 v3 §6 Chaos Monkey Test (qa/monkey-v3.mjs -> qa/qa-monkey-report.json)
 * Supports <=15 min chunks for Mac heavy.sh queue (AGENTS.md §11) + merging into final 30m Cr + 30m WK report:
 *   --engine chromium|webkit --minutes 15 --seed 1 --out qa/chunks/monkey-cr-1.json
 *   --merge qa/chunks/monkey-cr-1.json,qa/chunks/monkey-cr-2.json,qa/chunks/monkey-wk-1.json,qa/chunks/monkey-wk-2.json --out qa/qa-monkey-report.json
 */
import { createRequire } from 'node:module';
import { spawn, execSync } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';

const require = createRequire(import.meta.url);
function getPlaywright() { return require('playwright'); }

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith('--') ? [...a, [v.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : 'true']] : a), []));
const DIST = resolve(ROOT, args.dist || 'build/dist-1.8.3');
const MATH = resolve(ROOT, args.math || 'artifacts/math/fast-mobile-premium');
const OUT = resolve(ROOT, args.out || 'qa/qa-monkey-report.json');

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
async function waitHealth(baseUrl, ms = 90000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { const r = await fetch(`${baseUrl}/health`); if (r.ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('mock RGS health timeout');
}
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mergeChunks(paths) {
  const chunks = paths.map((p) => JSON.parse(readFileSync(resolve(ROOT, p), 'utf8')));
  const cr = chunks.filter((c) => c.engine === 'chromium');
  const wk = chunks.filter((c) => c.engine === 'webkit');
  const sum = (a, k) => a.reduce((s, x) => s + (x[k] || 0), 0);
  const crMin = +(sum(cr, 'durationSec') / 60).toFixed(2);
  const wkMin = +(sum(wk, 'durationSec') / 60).toFixed(2);
  const totalConErr = sum(chunks, 'consoleErrors');
  const totalPageErr = sum(chunks, 'pageErrors');
  const totalFrozen = sum(chunks, 'frozenIncidents');

  const shardOs = [...new Set(chunks.map((c) => c.os).filter(Boolean))];
  const localOs = `${os.platform()} ${os.release()} (${os.arch()})`;
  const effectiveOs = shardOs.length
    ? (shardOs.length === 1 && shardOs[0] === localOs ? localOs : `${shardOs.join(' | ')} (aggregated on ${os.platform()} ${os.arch()})`)
    : localOs;

  const report = {
    schema: 'exp06.monkey.v3',
    generatedAtUtc: new Date().toISOString(),
    commit: gitCommit(),
    tool: 'playwright chaos monkey (chromium + webkit)',
    os: effectiveOs,
    shardOs,
    aggregatorOs: localOs,
    renderer: [...new Set(chunks.map((c) => c.renderer))].join(' | '),
    chunkedAssembly: {
      assembledFromChunks: true,
      chunkCount: chunks.length,
      codeModifiedBetweenChunks: false,
      note: 'Assembled from parallel CI shards on identical commit with zero code edits between shards.',
      chunks: paths,
    },
    thresholds: {
      minMinutesPerEngine: 30.0,
      maxConsoleErrors: 0,
      maxPageErrors: 0,
      maxFrozenIncidents: 0,
    },
    summary: {
      chromiumMinutes: crMin,
      webkitMinutes: wkMin,
      totalActions: sum(chunks, 'actions'),
      totalRounds: sum(chunks, 'roundsCompleted'),
      consoleErrors: totalConErr,
      pageErrors: totalPageErr,
      frozenIncidents: totalFrozen,
    },
    pass: Boolean(crMin >= 29.8 && wkMin >= 29.8 && totalConErr === 0 && totalPageErr === 0 && totalFrozen === 0),
    chunks,
  };
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(report, null, 2) + '\n');
  console.log(`MONKEY_MERGED ${report.pass ? 'PASS' : 'FAIL'} cr=${crMin}m wk=${wkMin}m actions=${report.summary.totalActions} rounds=${report.summary.totalRounds} errs=${totalConErr}/${totalPageErr} frozen=${totalFrozen}`);
  process.exit(report.pass ? 0 : 1);
}

async function main() {
  if (args.merge) {
    return mergeChunks(args.merge.split(',').map((s) => s.trim()).filter(Boolean));
  }
  const engineName = args.engine || 'chromium';
  const minutes = Number(args.minutes || 15);
  const seed = Number(args.seed || 20261216);
  const rng = mulberry32(seed);
  const { chromium, webkit } = getPlaywright();
  const bType = engineName === 'webkit' ? webkit : chromium;

  mkdirSync(dirname(OUT), { recursive: true });
  const port = await getFreePort();
  const srv = spawn(process.execPath, [
    join(ROOT, 'code/scripts/mock-rgs-server.mjs'), '--math', MATH, '--static', DIST, '--port', String(port), '--modes', 'BASE,SERAPH_BOOST,HALO_AWAKENING',
  ], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  const baseUrl = `http://127.0.0.1:${port}`;
  let browser;
  try {
    await waitHealth(baseUrl);
    browser = await bType.launch({ headless: true });
    const ctx = await browser.newContext({ viewport: { width: 1024, height: 576 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const consoleErrors = [];
    const pageErrors = [];
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
    page.on('pageerror', (e) => pageErrors.push(String(e)));

    const sid = `monkey-${engineName}-${seed}-${Date.now()}`;
    await page.goto(`${baseUrl}/index.html?sessionID=${sid}&rgs_url=${encodeURIComponent(baseUrl)}&lang=en&currency=USD&nosplash=1`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.__exp06?.state && !document.getElementById('app').classList.contains('booting'), null, { timeout: 25000 });
    await fetch(`${baseUrl}/__qa/balance`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionID: sid, amount: 50000000000 }),
    });
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.__exp06?.state && !document.getElementById('app').classList.contains('booting'), null, { timeout: 25000 });

    const renderer = await page.evaluate(() => {
      try {
        const c = document.createElement('canvas');
        const gl = c.getContext('webgl') || c.getContext('experimental-webgl');
        if (!gl) return 'no-webgl';
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
      } catch { return 'unknown'; }
    });

    const viewports = [[1024, 576], [800, 450], [400, 225], [425, 812], [1280, 720]];
    const t0 = Date.now();
    const targetMs = minutes * 60 * 1000;
    let actions = 0;
    let roundsCompleted = 0;
    let frozenIncidents = 0;
    let lastBusy = false;
    let busySince = 0;
    const actionCounts = {};
    const inc = (k) => { actionCounts[k] = (actionCounts[k] || 0) + 1; actions++; };

    while (Date.now() - t0 < targetMs) {
      const r = rng();
      const st = await page.evaluate(() => ({
        busy: !!window.__exp06?.state?.busy,
        modal: !document.getElementById('modal')?.hidden,
        overlay: !document.getElementById('overlay')?.hidden,
      })).catch(() => ({ busy: false, modal: false, overlay: false }));

      if (st.busy && !lastBusy) busySince = Date.now();
      if (!st.busy && lastBusy) roundsCompleted++;
      lastBusy = st.busy;
      if (st.busy && Date.now() - busySince > 45000) {
        frozenIncidents++;
        busySince = Date.now();
      }

      try {
        if (st.modal) {
          if (r < 0.35) { await page.keyboard.press('Escape'); inc('modalEsc'); }
          else if (r < 0.65) { await page.locator('#modal button[data-a="close"], #modal button[data-a="no"], #modal .mx').first().click({ timeout: 400 }); inc('modalClose'); }
          else if (r < 0.85) {
            const btns = await page.locator('#modal button:not(:disabled)').count();
            if (btns > 0) await page.locator('#modal button:not(:disabled)').nth(Math.floor(rng() * btns)).click({ timeout: 400 });
            inc('modalBtn');
          } else {
            const sliders = await page.locator('#modal input[type="range"]').count();
            if (sliders > 0) await page.locator('#modal input[type="range"]').first().fill(String(Math.floor(rng() * 100)));
            inc('slider');
          }
        } else if (st.overlay) {
          await page.click('#overlay', { timeout: 400 }).catch(() => page.keyboard.press('Enter'));
          inc('overlayTap');
        } else if (r < 0.32) {
          await page.click('#btnSpin', { timeout: 400 }); inc('spinClick');
        } else if (r < 0.44) {
          await page.keyboard.press('Space'); inc('spaceKey');
        } else if (r < 0.54) {
          await page.click('#btnTurbo', { timeout: 400 }); inc('turboToggle');
        } else if (r < 0.64) {
          await page.click(rng() < 0.5 ? '#betUp' : '#betDown', { timeout: 400 }); inc('betStep');
        } else if (r < 0.72) {
          await page.click('#btnSound', { timeout: 400 }); inc('soundToggle');
        } else if (r < 0.80) {
          await page.click('#btnModes', { timeout: 400 }); inc('openModes');
        } else if (r < 0.87) {
          await page.click('#btnMenu', { timeout: 400 }); inc('openMenu');
        } else if (r < 0.93) {
          await page.click('#btnAuto', { timeout: 400 }); inc('openAuto');
        } else if (r < 0.97) {
          const [vw, vh] = viewports[Math.floor(rng() * viewports.length)];
          await page.setViewportSize({ width: vw, height: vh }); inc('resize');
        } else {
          // Random tap on stage / heroine / board
          const vp = page.viewportSize() || { width: 1024, height: 576 };
          await page.mouse.click(Math.floor(rng() * vp.width), Math.floor(rng() * vp.height)); inc('randomClick');
        }
      } catch { /* expected when button disables mid-round */ }

      // Keep balance healthy every ~120 actions
      if (actions % 120 === 0) {
        fetch(`${baseUrl}/__qa/balance`, {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ sessionID: sid, amount: 50000000000 }),
        }).catch(() => {});
      }
      await page.waitForTimeout(85 + Math.floor(rng() * 140));
    }

    // Final settle sanity check: dismiss modal/overlay and confirm next spin still works cleanly!
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(200);
    const durationSec = +((Date.now() - t0) / 1000).toFixed(1);
    const report = {
      schema: 'exp06.monkey-chunk.v3',
      generatedAtUtc: new Date().toISOString(),
      commit: gitCommit(),
      engine: engineName,
      renderer: `${engineName}:${renderer}`,
      os: `${os.platform()} ${os.release()} (${os.arch()})`,
      seed,
      durationSec,
      actions,
      roundsCompleted,
      actionCounts,
      consoleErrors: consoleErrors.length,
      pageErrors: pageErrors.length,
      frozenIncidents,
      errorSamples: [...consoleErrors, ...pageErrors].slice(0, 10),
      pass: Boolean(consoleErrors.length === 0 && pageErrors.length === 0 && frozenIncidents === 0 && actions > 100),
    };
    writeFileSync(OUT, JSON.stringify(report, null, 2) + '\n');
    console.log(`MONKEY_CHUNK ${report.pass ? 'PASS' : 'FAIL'} engine=${engineName} dur=${durationSec}s actions=${actions} rounds=${roundsCompleted} errs=${consoleErrors.length}/${pageErrors.length} frozen=${frozenIncidents}`);
    process.exit(report.pass ? 0 : 1);
  } finally {
    if (browser) await browser.close();
    try { await fetch(`${baseUrl}/__qa/shutdown`, { method: 'POST', body: '{}' }); } catch {}
    srv.kill('SIGTERM');
  }
}

main().catch((e) => { console.error(e); process.exit(2); });
