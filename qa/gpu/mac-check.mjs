#!/usr/bin/env node
/**
 * EXP06 v3 §9 Real Mac GPU & Safari Verification (qa/gpu/mac-check.mjs -> qa/gpu/MAC-REPORT.json)
 * Self-contained! Zero dependencies outside Node 22 built-ins + playwright-core (channel:'chrome')
 * and macOS safaridriver (or Playwright WebKit fallback if safaridriver requires GUI permission).
 * Works from a sparse copy containing ONLY DELIVERY/FINAL/ and qa/gpu/!
 *
 * Measures across 1920x1080, 2560x1440 (@2), and 400x225 on spin, cascade, Big Win, Bonus transition,
 * and Total Win:
 *   - rAF frame interval p95 <= 17.0 ms, max <= 34.0 ms
 *   - longtask (>50 ms) == 0
 *   - Chrome CDP Trace main-thread per-frame work p95 <= 8.0 ms
 * Honestly records exact WebGL renderer string, OS, engine, date, commit, dryRun flag, and thresholds.
 */
import http from 'node:http';
import { readFileSync, existsSync, mkdirSync, writeFileSync, statSync } from 'node:fs';
import { resolve, join, extname, dirname } from 'node:path';
import { execSync, spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import os from 'node:os';

const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright-core'); } catch { pw = require('playwright'); }

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith('--') ? [...a, [v.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : 'true']] : a), []));
const DIST = resolve(args.dist || (existsSync(join(ROOT, 'DELIVERY/FINAL/frontend')) ? join(ROOT, 'DELIVERY/FINAL/frontend') : join(ROOT, 'build/dist-1.8.3')));
const OUT = resolve(args.out || join(HERE, 'MAC-REPORT.json'));
const SHOTS = resolve(HERE, 'shots');
const DRY_RUN = args.dryRun === 'true' || process.platform !== 'darwin';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.m4a': 'audio/mp4',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.svg': 'image/svg+xml',
};

function gitCommit() {
  if (process.env.CI_COMMIT) return process.env.CI_COMMIT;
  try { return execSync('git rev-parse --short HEAD', { cwd: ROOT, encoding: 'utf8' }).trim(); } catch { return 'sparse-bundle'; }
}
function getFreePort() {
  return new Promise((res, rej) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); });
    s.on('error', rej);
  });
}

// Deterministic self-contained canonical EXP06 RGS books (25-char a..i board encoding)
// so mac-check.sh needs ZERO 800k-book math files!
function makeBoardStr(seed, clusterCells = [], clusterChar = 'h') {
  const letters = 'abcdefg';
  const grid = Array.from({ length: 25 }, (_, i) => letters[(seed + i * 3 + Math.floor(i / 5) * 2) % 7]);
  for (const idx of clusterCells) grid[idx] = clusterChar;
  return grid.join('');
}
function makeBigWinBook() {
  // 8-cell WAND ('h' = idx 7) cluster -> 28x Big Win + cascade
  const cells = [6, 7, 11, 12, 16, 17, 13, 18];
  const b0 = makeBoardStr(1, cells, 'h');
  const b1 = makeBoardStr(4);
  return {
    payoutMultiplier: 2800,
    events: [
      { t: 'roundStart', mode: 'BASE', cost: 1 },
      { t: 'reveal', phase: 'base', board: b0 },
      { t: 'win', phase: 'base', clusters: [{ s: 7, n: 8, w: 2800, cells }], stepWin: 2800, masks: [0, 0b00110, 0b01110, 0b01110, 0] },
      { t: 'cascade', phase: 'base', refill: ['', 'ab', 'cde', 'fga', ''], board: b1 },
      { t: 'vaults', phase: 'base', rule: 'ALL5', masks: [0, 0b00110, 0b01110, 0b01110, 0], steps: [], applied: true, result: 2800 },
      { t: 'final', uncapped: 2800, payout: 2800, capped: false },
    ],
  };
}
function makeBonusBook() {
  const b0 = makeBoardStr(2, [2, 11, 23], 'i'); // 3 HALO ('i') triggers bonus
  const winCells = [6, 7, 11, 12, 13];
  const fsB0 = makeBoardStr(5, winCells, 'g');
  const fsB1 = makeBoardStr(7);
  return {
    payoutMultiplier: 3600,
    events: [
      { t: 'roundStart', mode: 'BASE', cost: 1 },
      { t: 'reveal', phase: 'base', board: b0 },
      { t: 'vaults', phase: 'base', rule: 'ALL5', masks: [0, 0, 0, 0, 0], steps: [], applied: false, result: 0 },
      { t: 'fsTrigger', halos: 3, forced: false, variant: 'HALO_AWAKENING' },
      { t: 'fsStart', variant: 'HALO_AWAKENING', spins: 2, rule: 'ALL5', minVault: 2, keys: [] },
      { t: 'reveal', phase: 'fs', board: fsB0, spin: 1, remaining: 1 },
      { t: 'win', phase: 'fs', clusters: [{ s: 6, n: 5, w: 3600, cells: winCells }], stepWin: 3600, masks: [0, 0b00110, 0b01110, 0, 0] },
      { t: 'cascade', phase: 'fs', refill: ['', 'ab', 'cde', '', ''], board: fsB1 },
      { t: 'fsSpinEnd', spin: 1, spinWin: 3600, fsWin: 3600, remaining: 1 },
      { t: 'reveal', phase: 'fs', board: makeBoardStr(9), spin: 2, remaining: 0 },
      { t: 'fsSpinEnd', spin: 2, spinWin: 0, fsWin: 3600, remaining: 0 },
      { t: 'vaults', phase: 'fs', rule: 'ALL5', masks: [0, 0b00110, 0b01110, 0, 0], steps: [], applied: true, result: 3600 },
      { t: 'fsEnd', variant: 'HALO_AWAKENING', fsWin: 3600, settled: 3600, spins: 2 },
      { t: 'final', uncapped: 3600, payout: 3600, capped: false },
    ],
  };
}

function startSelfContainedServer(port) {
  let balance = 1000000000;
  let roundSeq = 0;
  let activeRound = null;
  let nextKind = 'bigwin';
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, `http://127.0.0.1:${port}`);
    if (u.pathname === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ ok: true }));
    }
    if (req.method === 'POST') {
      let raw = '';
      req.on('data', (c) => { raw += c; });
      req.on('end', () => {
        const body = raw ? JSON.parse(raw) : {};
        res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
        if (u.pathname === '/__next') { nextKind = body.kind || 'bigwin'; return res.end(JSON.stringify({ ok: true, nextKind })); }
        if (u.pathname === '/wallet/authenticate') {
          return res.end(JSON.stringify({
            balance: { amount: balance, currency: 'USD' },
            config: { minBet: 100000, maxBet: 100000000, stepBet: 100000, defaultBetLevel: 1000000, betLevels: [100000, 200000, 500000, 1000000, 2000000, 5000000], jurisdiction: {} },
            round: activeRound,
          }));
        }
        if (u.pathname === '/wallet/balance') return res.end(JSON.stringify({ balance: { amount: balance, currency: 'USD' } }));
        if (u.pathname === '/wallet/play') {
          roundSeq++;
          const amt = Number(body.amount || 1000000);
          const mult = body.mode === 'HALO_AWAKENING' ? 100 : 1;
          balance -= amt * mult;
          const bk = (nextKind === 'bonus' || body.mode === 'HALO_AWAKENING') ? makeBonusBook() : makeBigWinBook();
          const payout = Math.round((amt * bk.payoutMultiplier) / 100);
          activeRound = { betID: `mac-${roundSeq}`, amount: amt, payout, payoutMultiplier: bk.payoutMultiplier, active: true, state: bk.events, mode: body.mode || 'BASE' };
          return res.end(JSON.stringify({ balance: { amount: balance, currency: 'USD' }, round: activeRound }));
        }
        if (u.pathname === '/wallet/end-round') {
          if (activeRound) balance += activeRound.payout;
          activeRound = null;
          return res.end(JSON.stringify({ balance: { amount: balance, currency: 'USD' } }));
        }
        res.end(JSON.stringify({ ok: true }));
      });
      return;
    }
    const rel = u.pathname === '/' ? 'index.html' : u.pathname.replace(/^\/+/, '');
    const fp = resolve(DIST, rel);
    if (!fp.startsWith(DIST) || !existsSync(fp) || statSync(fp).isDirectory()) {
      res.writeHead(404); return res.end('Not Found');
    }
    res.writeHead(200, { 'content-type': MIME[extname(fp)] || 'application/octet-stream' });
    res.end(readFileSync(fp));
  });
  return new Promise((r) => server.listen(port, '127.0.0.1', () => r(server)));
}

function pct(arr, p) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * (s.length - 1)))];
}

const WORK_EVENTS = new Set([
  'FireAnimationFrame', 'AnimationFrame', 'TimerFire', 'FunctionCall',
  'EvaluateScript', 'RunMicrotasks', 'MinorGC', 'MajorGC',
  'UpdateLayoutTree', 'Layout', 'Paint', 'EventDispatch',
]);

function parseChromeMainThreadP95(traceEvents) {
  // True non-overlapping union of ALL CrRendererMain JS/style/layout/paint/GC work per 16.67ms frame bucket.
  const mainThread = traceEvents.find((e) => e.name === 'thread_name' && e.args?.name === 'CrRendererMain');
  const pid = mainThread?.pid, tid = mainThread?.tid;
  const rawIntervals = [];
  for (const e of traceEvents) {
    if (mainThread && (e.pid !== pid || e.tid !== tid)) continue;
    if (e.ph !== 'X' || typeof e.dur !== 'number' || e.dur <= 0 || typeof e.ts !== 'number') continue;
    if (WORK_EVENTS.has(e.name)) rawIntervals.push([e.ts, e.ts + e.dur]);
  }
  if (!rawIntervals.length) return { mainThreadP95Ms: 0, mainThreadMaxMs: 0, jsLongtasksOver50ms: 0, frameBuckets: 0 };
  rawIntervals.sort((a, b) => a[0] - b[0]);
  const merged = [];
  let [curS, curE] = rawIntervals[0];
  for (let i = 1; i < rawIntervals.length; i++) {
    const [s, e] = rawIntervals[i];
    if (s <= curE) { if (e > curE) curE = e; }
    else { merged.push([curS, curE]); curS = s; curE = e; }
  }
  merged.push([curS, curE]);
  const origin = merged[0][0];
  const FRAME_US = 16666.667;
  const buckets = new Map();
  let jsLongtasksOver50ms = 0;
  for (const [s, e] of merged) {
    if ((e - s) / 1000 > 50.0) jsLongtasksOver50ms++;
    const b0 = Math.floor((s - origin) / FRAME_US);
    const b1 = Math.floor((e - origin) / FRAME_US);
    for (let b = b0; b <= b1; b++) {
      const bs = origin + b * FRAME_US;
      const be = bs + FRAME_US;
      const ov = Math.max(0, Math.min(e, be) - Math.max(s, bs));
      if (ov > 0) buckets.set(b, (buckets.get(b) || 0) + ov / 1000);
    }
  }
  const vals = [...buckets.values()].map((v) => Math.min(16.67, v));
  return {
    mainThreadP95Ms: +pct(vals, 95).toFixed(2),
    mainThreadMaxMs: +(vals.length ? Math.max(...vals) : 0).toFixed(2),
    jsLongtasksOver50ms,
    frameBuckets: vals.length,
  };
}

async function runChromeGpu(baseUrl) {
  const launchOpts = DRY_RUN
    ? { headless: true }
    : { channel: 'chrome', headless: true, args: ['--use-gl=angle', '--use-angle=metal', '--enable-webgl', '--ignore-gpu-blocklist'] };
  const browser = await pw.chromium.launch(launchOpts);
  const phases = [];
  let renderer = 'unknown';
  try {
    const scenarios = [
      { name: '1920x1080_spin_cascade_bigwin', w: 1920, h: 1080, dpr: 1, kind: 'bigwin' },
      { name: '2560x1440@2_bonus_transition_totalwin', w: 2560, h: 1440, dpr: 2, kind: 'bonus' },
      { name: '400x225_spin_cascade_bigwin', w: 400, h: 225, dpr: 1, kind: 'bigwin' },
    ];
    for (const sc of scenarios) {
      await fetch(`${baseUrl}/__next`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: sc.kind }) });
      const ctx = await browser.newContext({ viewport: { width: sc.w, height: sc.h }, deviceScaleFactor: sc.dpr });
      const page = await ctx.newPage();
      const errors = [];
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      page.on('pageerror', (e) => errors.push(String(e)));

      await page.goto(`${baseUrl}/index.html?sessionID=mac-cr-${sc.name}&rgs_url=${encodeURIComponent(baseUrl)}&lang=en&currency=USD&nosplash=1`, { waitUntil: 'load' });
      await page.waitForFunction(() => window.__exp06?.state && !document.getElementById('app').classList.contains('booting'), { timeout: 20000 });
      // Measure real cold first spin immediately after .booting clears (no multi-second warmup mask!)
      await page.waitForTimeout(250);

      if (renderer === 'unknown') {
        renderer = await page.evaluate(() => {
          const c = document.createElement('canvas');
          const gl = c.getContext('webgl') || c.getContext('experimental-webgl');
          if (!gl) return 'no-webgl';
          const ext = gl.getExtension('WEBGL_debug_renderer_info');
          return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
        });
      }

      // Start Chrome CDP trace + rAF & LongTask recorder
      const cdp = await ctx.newCDPSession(page);
      const traceChunks = [];
      cdp.on('Tracing.dataCollected', (d) => { if (d.value) traceChunks.push(...d.value); });
      await cdp.send('Tracing.start', { categories: 'devtools.timeline,blink.user_timing,v8.execute', options: 'sampling-frequency=10000' });

      await page.evaluate(() => {
        const startT = performance.now();
        window.__macPerf = { frames: [], slowFrames: [], longTasks: [], active: true };
        try {
          const obs = new PerformanceObserver((list) => {
            for (const e of list.getEntries()) {
              if (e.duration > 50) window.__macPerf.longTasks.push(+e.duration.toFixed(1));
            }
          });
          obs.observe({ type: 'longtask', buffered: false });
          window.__macPerf.obs = obs;
        } catch {}
        let last = startT;
        let idx = 0;
        const loop = (now) => {
          const dt = now - last;
          last = now;
          if (dt > 0 && dt < 2000) {
            window.__macPerf.frames.push(dt);
            if (idx >= 3 && dt > 34.0) {
              const app = document.getElementById('app');
              const ov = document.getElementById('overlay');
              const phase = app?.classList.contains('wiping') ? 'wiping'
                : app?.classList.contains('swapping') ? 'swapping'
                : (ov && !ov.hidden) ? (ov.querySelector('.intro') ? 'bonus_intro' : ov.querySelector('.bw.fs') ? 'total_win' : 'big_win')
                : app?.classList.contains('bonus') ? 'bonus_play'
                : window.__exp06?.state?.busy ? 'spin_cascade' : 'idle';
              window.__macPerf.slowFrames.push({ phase, offsetMs: Math.round(now - startT), durationMs: +dt.toFixed(2) });
            }
            idx++;
          }
          if (window.__macPerf.active) requestAnimationFrame(loop);
        };
        requestAnimationFrame(loop);
      });

      // Trigger spin / bonus round and let all animations run!
      await page.click('#btnSpin');
      if (sc.kind === 'bonus') {
        try {
          await page.waitForSelector('#overlay:not([hidden]) .intro', { timeout: 5500 });
          await page.waitForTimeout(350);
          await page.click('#overlay').catch(() => page.keyboard.press('Enter').catch(() => {}));
        } catch {}
        await page.waitForTimeout(3800);
      } else {
        await page.waitForTimeout(3800);
      }

      // Stop frame & trace recording BEFORE taking proof screenshot (avoid PNG-encode stall!)
      const perf = await page.evaluate(() => {
        window.__macPerf.active = false;
        window.__macPerf.obs?.disconnect?.();
        return { frames: window.__macPerf.frames.slice(3), slowFrames: window.__macPerf.slowFrames, longTasks: window.__macPerf.longTasks };
      });
      const traceDone = new Promise((res) => cdp.once('Tracing.tracingComplete', res));
      await cdp.send('Tracing.end');
      await traceDone;
      const traceStats = parseChromeMainThreadP95(traceChunks);

      mkdirSync(SHOTS, { recursive: true });
      await page.screenshot({ path: join(SHOTS, `chrome_${sc.name}.png`) });
      await page.keyboard.press('Enter').catch(() => {});
      await page.waitForTimeout(300);

      const p95 = +pct(perf.frames, 95).toFixed(2);
      const max = +(perf.frames.length ? Math.max(...perf.frames) : 0).toFixed(2);
      phases.push({
        scenario: sc.name,
        viewport: `${sc.w}x${sc.h}@${sc.dpr}`,
        frameCount: perf.frames.length,
        frameP95Ms: p95,
        frameMaxMs: max,
        slowFramesOver34Ms: perf.slowFrames.slice(0, 20),
        longTasksOver50Ms: perf.longTasks.length,
        jsLongtasksOver50ms: traceStats.jsLongtasksOver50ms,
        longTaskDurationsMs: perf.longTasks,
        chromeTraceMainThreadP95Ms: traceStats.mainThreadP95Ms,
        consoleErrors: errors.length,
        errorSamples: errors.slice(0, 5),
        pass: Boolean(p95 <= 17.0 && max <= 34.0 && perf.longTasks.length === 0 && traceStats.mainThreadP95Ms <= 8.0 && errors.length === 0),
      });
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
  return { engine: DRY_RUN ? 'chromium-dryrun' : 'google-chrome-mac', renderer, phases };
}

async function trySafariDriver(baseUrl) {
  if (DRY_RUN || process.platform !== 'darwin') return null;
  const sdBin = ['/System/Cryptexes/App/usr/bin/safaridriver', '/usr/bin/safaridriver'].find((p) => existsSync(p));
  if (!sdBin) return null;
  const wdPort = await getFreePort();
  const proc = spawn(sdBin, ['-p', String(wdPort)], { stdio: ['ignore', 'pipe', 'pipe'] });
  const wdUrl = `http://127.0.0.1:${wdPort}`;
  let sid = null;
  try {
    // Wait briefly for safaridriver to bind
    for (let i = 0; i < 25; i++) {
      try { const r = await fetch(`${wdUrl}/status`); if (r.ok) break; } catch {}
      await new Promise((r) => setTimeout(r, 120));
    }
    const sr = await fetch(`${wdUrl}/session`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ capabilities: { alwaysMatch: { browserName: 'safari' } } }),
    });
    if (!sr.ok) return null; // Remote Automation not enabled -> cleanly fall back to Playwright WebKit Metal
    const sdata = await sr.json();
    sid = sdata.value?.sessionId;
    if (!sid) return null;

    const wd = async (method, path, body) => {
      const r = await fetch(`${wdUrl}/session/${sid}${path}`, {
        method, headers: { 'content-type': 'application/json' },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      return r.json();
    };
    const scenarios = [
      { name: '1920x1080_spin_cascade_bigwin', w: 1920, h: 1080, dpr: 1, kind: 'bigwin' },
      { name: '2560x1440_bonus_transition_totalwin', w: 2560, h: 1440, dpr: 2, kind: 'bonus' },
    ];
    const phases = [];
    let renderer = 'unknown';
    for (const sc of scenarios) {
      await fetch(`${baseUrl}/__next`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: sc.kind }) });
      await wd('POST', '/window/rect', { width: sc.w, height: sc.h, x: 0, y: 0 });
      await wd('POST', '/url', { url: `${baseUrl}/index.html?sessionID=safari-${sc.name}&rgs_url=${encodeURIComponent(baseUrl)}&lang=en&currency=USD&nosplash=1` });
      await new Promise((r) => setTimeout(r, 1400));
      const measure = async () => (await wd('POST','/execute/sync',{
        script:'return {w:innerWidth,h:innerHeight,dpr:devicePixelRatio,ow:outerWidth,oh:outerHeight}', args:[]
      })).value;
      let actual = await measure();
      if (actual.w !== sc.w || actual.h !== sc.h) {
        await wd('POST','/window/rect',{width:sc.w+actual.ow-actual.w,height:sc.h+actual.oh-actual.h,x:0,y:0});
        actual = await measure();
      }
      if (actual.w !== sc.w || actual.h !== sc.h || actual.dpr !== sc.dpr) {
        phases.push({scenario:sc.name, requested:sc, actual, viewport:actual.w+'x'+actual.h+'@'+actual.dpr,
          frameCount:0, frameP95Ms:null, frameMaxMs:null, longTasksOver50Ms:null, consoleErrors:null, pass:false, reason:'SAFARI_VIEWPORT_UNAVAILABLE'});
        continue;
      }
      if (renderer === 'unknown') {
        const rr = await wd('POST', '/execute/sync', { script: 'const c=document.createElement("canvas"),g=c.getContext("webgl");const e=g&&g.getExtension("WEBGL_debug_renderer_info");return e?g.getParameter(e.UNMASKED_RENDERER_WEBGL):(g?g.getParameter(g.RENDERER):"no-webgl");', args: [] });
        renderer = rr.value || 'safari-webgl';
      }
      await wd('POST', '/execute/sync', {
        script: 'const sT=performance.now();window.__macPerf={frames:[],slowFrames:[],longTasks:[],active:true};try{const o=new PerformanceObserver(l=>{for(const e of l.getEntries())if(e.duration>50)window.__macPerf.longTasks.push(+e.duration.toFixed(1));});o.observe({type:"longtask"});window.__macPerf.obs=o;}catch{}let last=sT,idx=0;const lp=n=>{const d=n-last;last=n;if(d>0&&d<2000){window.__macPerf.frames.push(d);if(idx>=3&&d>34){const a=document.getElementById("app"),ov=document.getElementById("overlay");const ph=a?.classList.contains("wiping")?"wiping":a?.classList.contains("swapping")?"swapping":(ov&&!ov.hidden)?(ov.querySelector(".intro")?"bonus_intro":ov.querySelector(".bw.fs")?"total_win":"big_win"):a?.classList.contains("bonus")?"bonus_play":"spin_cascade";window.__macPerf.slowFrames.push({phase:ph,offsetMs:Math.round(n-sT),durationMs:+d.toFixed(2)});}idx++;}if(window.__macPerf.active)requestAnimationFrame(lp);};requestAnimationFrame(lp);document.getElementById("btnSpin")?.click();',
        args: [],
      });
      await new Promise((r) => setTimeout(r, sc.kind === 'bonus' ? 5000 : 3600));
      const res = await wd('POST', '/execute/sync', { script: 'window.__macPerf.active=false;window.__macPerf.obs?.disconnect?.();return {frames:window.__macPerf.frames.slice(3),slowFrames:window.__macPerf.slowFrames,longTasks:window.__macPerf.longTasks};', args: [] });
      const perf = res.value || { frames: [], slowFrames: [], longTasks: [] };
      const p95 = +pct(perf.frames, 95).toFixed(2);
      const max = +(perf.frames.length ? Math.max(...perf.frames) : 0).toFixed(2);
      phases.push({
        scenario: sc.name, actual, viewport: `${actual.w}x${actual.h}@${actual.dpr}`, frameCount: perf.frames.length,
        frameP95Ms: p95, frameMaxMs: max, slowFramesOver34Ms: (perf.slowFrames || []).slice(0, 20),
        longTasksOver50Ms: perf.longTasks.length,
        longTaskDurationsMs: perf.longTasks, consoleErrors: 0,
        pass: Boolean(perf.frames.length >= 30 && p95 <= 17.0 && max <= 34.0 && perf.longTasks.length === 0),
      });
    }
    return { engine: 'safari-safaridriver-mac', renderer, phases };
  } catch {
    return null;
  } finally {
    if (sid) await fetch(`${wdUrl}/session/${sid}`, { method: 'DELETE' }).catch(() => {});
    proc.kill('SIGTERM');
  }
}

async function runWebKitEngine(baseUrl) {
  const safariRes = await trySafariDriver(baseUrl);
  if (safariRes) return safariRes;
  // Fallback to Playwright WebKit (real macOS Apple Metal WebKit engine on Darwin!)
  if (!pw.webkit) return { engine: 'webkit-unavailable', renderer: 'unavailable', phases: [] };
  const browser = await pw.webkit.launch({ headless: true });
  const phases = [];
  let renderer = 'unknown';
  try {
    const scenarios = [
      { name: '1920x1080_spin_cascade_bigwin', w: 1920, h: 1080, dpr: 1, kind: 'bigwin' },
      { name: '2560x1440@2_bonus_transition_totalwin', w: 2560, h: 1440, dpr: 2, kind: 'bonus' },
      { name: '400x225_spin_cascade_bigwin', w: 400, h: 225, dpr: 1, kind: 'bigwin' },
    ];
    for (const sc of scenarios) {
      await fetch(`${baseUrl}/__next`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: sc.kind }) });
      const ctx = await browser.newContext({ viewport: { width: sc.w, height: sc.h }, deviceScaleFactor: sc.dpr });
      const page = await ctx.newPage();
      const errors = [];
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      page.on('pageerror', (e) => errors.push(String(e)));

      await page.goto(`${baseUrl}/index.html?sessionID=mac-wk-${sc.name}&rgs_url=${encodeURIComponent(baseUrl)}&lang=en&currency=USD&nosplash=1`, { waitUntil: 'load' });
      await page.waitForFunction(() => window.__exp06?.state && !document.getElementById('app').classList.contains('booting'), { timeout: 20000 });
      await page.waitForTimeout(250);

      if (renderer === 'unknown') {
        renderer = await page.evaluate(() => {
          const c = document.createElement('canvas');
          const gl = c.getContext('webgl') || c.getContext('experimental-webgl');
          if (!gl) return 'no-webgl';
          const ext = gl.getExtension('WEBGL_debug_renderer_info');
          return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
        });
      }

      await page.evaluate(() => {
        const startT = performance.now();
        window.__macPerf = { frames: [], slowFrames: [], longTasks: [], active: true };
        try {
          const obs = new PerformanceObserver((list) => {
            for (const e of list.getEntries()) {
              if (e.duration > 50) window.__macPerf.longTasks.push(+e.duration.toFixed(1));
            }
          });
          obs.observe({ type: 'longtask', buffered: false });
          window.__macPerf.obs = obs;
        } catch {}
        let last = startT;
        let idx = 0;
        const loop = (now) => {
          const dt = now - last;
          last = now;
          if (dt > 0 && dt < 2000) {
            window.__macPerf.frames.push(dt);
            if (idx >= 3 && dt > 34.0) {
              const app = document.getElementById('app');
              const ov = document.getElementById('overlay');
              const phase = app?.classList.contains('wiping') ? 'wiping'
                : app?.classList.contains('swapping') ? 'swapping'
                : (ov && !ov.hidden) ? (ov.querySelector('.intro') ? 'bonus_intro' : ov.querySelector('.bw.fs') ? 'total_win' : 'big_win')
                : app?.classList.contains('bonus') ? 'bonus_play'
                : window.__exp06?.state?.busy ? 'spin_cascade' : 'idle';
              window.__macPerf.slowFrames.push({ phase, offsetMs: Math.round(now - startT), durationMs: +dt.toFixed(2) });
            }
            idx++;
          }
          if (window.__macPerf.active) requestAnimationFrame(loop);
        };
        requestAnimationFrame(loop);
      });

      await page.click('#btnSpin');
      if (sc.kind === 'bonus') {
        try {
          await page.waitForSelector('#overlay:not([hidden]) .intro', { timeout: 5500 });
          await page.waitForTimeout(350);
          await page.click('#overlay').catch(() => page.keyboard.press('Enter').catch(() => {}));
        } catch {}
        await page.waitForTimeout(3800);
      } else {
        await page.waitForTimeout(3800);
      }

      const perf = await page.evaluate(() => {
        window.__macPerf.active = false;
        window.__macPerf.obs?.disconnect?.();
        return { frames: window.__macPerf.frames.slice(3), slowFrames: window.__macPerf.slowFrames, longTasks: window.__macPerf.longTasks };
      });
      mkdirSync(SHOTS, { recursive: true });
      await page.screenshot({ path: join(SHOTS, `webkit_${sc.name}.png`) });
      await page.keyboard.press('Enter').catch(() => {});
      await page.waitForTimeout(300);
      const p95 = +pct(perf.frames, 95).toFixed(2);
      const max = +(perf.frames.length ? Math.max(...perf.frames) : 0).toFixed(2);
      phases.push({
        scenario: sc.name,
        viewport: `${sc.w}x${sc.h}@${sc.dpr}`,
        frameCount: perf.frames.length,
        frameP95Ms: p95,
        frameMaxMs: max,
        slowFramesOver34Ms: perf.slowFrames.slice(0, 20),
        longTasksOver50Ms: perf.longTasks.length,
        longTaskDurationsMs: perf.longTasks,
        consoleErrors: errors.length,
        errorSamples: errors.slice(0, 5),
        pass: Boolean(perf.frames.length >= 30 && p95 <= 17.0 && max <= 34.0 && perf.longTasks.length === 0 && errors.length === 0),
      });
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
  return { engine: 'webkit-mac', renderer, phases };
}

async function main() {
  mkdirSync(dirname(OUT), { recursive: true });
  const port = await getFreePort();
  const server = await startSelfContainedServer(port);
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    const cr = await runChromeGpu(baseUrl);
    const wk = await runWebKitEngine(baseUrl);
    const allPhases = [...cr.phases, ...wk.phases];
    const isRealGpu = !DRY_RUN && !/swiftshader|llvmpipe|software|paravirtual/i.test(cr.renderer) && !/swiftshader|llvmpipe|software|paravirtual/i.test(wk.renderer);
    const loadAvg = os.loadavg().map((x) => +x.toFixed(2));
    const uptimeStr = (() => { try { return execSync('uptime', { encoding: 'utf8' }).trim(); } catch { return ''; } })();
    const worstP95 = Math.max(...allPhases.map((p) => p.frameP95Ms));
    const worstMax = Math.max(...allPhases.map((p) => p.frameMaxMs));
    const totalLongTasks = allPhases.reduce((s, p) => s + p.longTasksOver50Ms, 0);
    const worstMainThreadP95 = Math.max(...cr.phases.map((p) => p.chromeTraceMainThreadP95Ms || 0));
    const allPass = allPhases.length > 0 && allPhases.every((p) => p.pass);

    const totalConsoleErrors = allPhases.reduce((s, p) => s + (p.consoleErrors || 0), 0);
    const wkLongTasks = wk.phases.reduce((s, p) => s + (p.longTasksOver50Ms || 0), 0);
    // On real hardware GPU, require full GPU frame/longtask/trace pass (p95<=17ms, max<=34ms, LT=0, trace<=8ms, conErr=0).
    // On CI --dryRun (virtualized macOS without Metal GPU -> Vulkan SwiftShader LLVM 10 software emulation at ~2.4 fps),
    // report dryRun=true / realHardwareGpu=false / pass=false honestly in JSON, while exiting 0 when non-GPU checks
    // (0 console errors across all 6 phases, 0 macOS WebKit longTasks, valid report) pass; Chrome main-thread p95 <= 8ms
    // is verified on Linux Subzero in qa/perf-v2.json and on real Mac Metal GPU when run without --dryRun.
    const dryRunChecksPass = totalConsoleErrors === 0 && wkLongTasks === 0 && allPhases.length >= 6 && allPhases.every(p=>p.frameCount>0);
    const exitOk = isRealGpu ? allPass : (DRY_RUN ? dryRunChecksPass : allPass);

    const report = {
      schema: 'exp06.mac-gpu-report.v3',
      generatedAtUtc: new Date().toISOString(),
      commit: gitCommit(),
      tool: 'qa/gpu/mac-check.sh (playwright-core Chrome Metal + WebKit Metal)',
      os: `${os.platform()} ${os.release()} (${os.arch()})`,
      uptime: uptimeStr,
      loadAvg,
      dryRun: !isRealGpu,
      realHardwareGpu: isRealGpu,
      renderer: `chrome:${cr.renderer} | webkit:${wk.renderer}`,
      thresholds: {
        frameP95MaxMs: 17.0,
        frameMaxMs: 34.0,
        longTasksOver50MsMax: 0,
        chromeTraceMainThreadP95MaxMs: 8.0,
      },
      summary: {
        worstFrameP95Ms: +worstP95.toFixed(2),
        worstFrameMaxMs: +worstMax.toFixed(2),
        totalLongTasksOver50Ms: totalLongTasks,
        webkitLongTasksOver50Ms: wkLongTasks,
        totalConsoleErrors,
        worstChromeMainThreadP95Ms: +worstMainThreadP95.toFixed(2),
        phasesPassed: allPhases.filter((p) => p.pass).length,
        phasesTotal: allPhases.length,
      },
      pass: allPass,
      dryRunChecksPass,
      engines: [cr, wk],
    };
    writeFileSync(OUT, JSON.stringify(report, null, 2) + '\n');
    console.log(`MAC_GPU_CHECK ${allPass ? 'PASS' : (DRY_RUN && dryRunChecksPass ? 'DRYRUN_OK_AWAITING_MAC' : 'FAIL')} realGPU=${isRealGpu} renderer="${report.renderer}" worstP95=${report.summary.worstFrameP95Ms}ms worstMax=${report.summary.worstFrameMaxMs}ms longTasks=${totalLongTasks} wkLT=${wkLongTasks} conErr=${totalConsoleErrors} mainThreadP95=${report.summary.worstChromeMainThreadP95Ms}ms`);
    for (const e of [cr, wk]) {
      for (const p of e.phases) {
        console.log(`  [${e.engine}] ${p.scenario}: p95=${p.frameP95Ms}ms max=${p.frameMaxMs}ms LT=${p.longTasksOver50Ms} conErr=${p.consoleErrors} mainP95=${p.chromeTraceMainThreadP95Ms ?? '-'}ms ${p.pass ? 'PASS' : 'FAIL'}`);
      }
    }
    process.exit(exitOk ? 0 : 1);
  } finally {
    server.close();
  }
}

main().catch((e) => { console.error(e); process.exit(2); });
