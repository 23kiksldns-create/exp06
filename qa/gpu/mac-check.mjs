#!/usr/bin/env node
/**
 * EXP06 v3 §9 Real Mac GPU & Safari Verification (qa/gpu/mac-check.mjs -> qa/gpu/MAC-REPORT.json)
 * Self-contained! Zero dependencies outside Node 22 built-ins + playwright-core (channel:'chrome')
 * and macOS safaridriver (diagnostic WebKit only with --dryRun).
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
import {createHash} from 'node:crypto';
import { readFileSync, existsSync, mkdirSync, writeFileSync, statSync } from 'node:fs';
import { resolve, join, extname, dirname } from 'node:path';
import { execSync, execFileSync, spawn } from 'node:child_process';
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
const SHOTS = resolve(dirname(OUT), 'shots');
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
        if (u.pathname === '/__next') { if(activeRound)return res.end(JSON.stringify({ok:false})); nextKind = body.kind || 'bigwin'; return res.end(JSON.stringify({ ok: true, nextKind })); }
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

function scenarios(safari=false){
  const cases=[];
  for(const [w,h,dpr] of [[1920,1080,safari?2:1],[2560,1440,2],[400,225,1]]){
    if(w===400&&safari)continue;
    for(const kind of w===400?['bigwin']:['bigwin','bonus']){
      const suffix=kind==='bonus'?'first_bonus_transition_totalwin':'spin_cascade_bigwin';
      cases.push({name:w+'x'+h+'@'+dpr+'_'+suffix,w,h,dpr,kind});
    }
  }
  return cases;
}

// Runs verbatim in Chrome, Safari and diagnostic WebKit. Observe the actual
// promises of the restored Board. The input, UI clock and DOM remain live.
async function measureRound(kind){
  const actual=()=>({w:innerWidth,h:innerHeight,innerWidth,innerHeight,dpr:devicePixelRatio});
  const first=actual(),errors=[],frames=[],longTasks=[];
  const now=()=>performance.now(),raf=()=>new Promise(resolve=>requestAnimationFrame(resolve));
  const app=document.querySelector('#app'),spin=document.querySelector('#btnSpin');
  const timeout=now()+25000;
  while(!window.__exp06?.state||app.classList.contains('booting')||spin.disabled){
    if(now()>timeout)throw Error('Spin unavailable');
    await raf();
  }
  const api=window.__exp06,initial=api.state.rounds;
  if(initial!==0||api.state.busy||api.hero().form!=='angel')throw Error('Fresh session required');
  const {Board}=await import(new URL('./lib/presentation/board.js',location.href).href);
  const original={},running=new Set();
  for(const method of ['reveal','cascade']){
    original[method]=Board.prototype[method];
    Board.prototype[method]=async function(...args){
      running.add(method);
      try{return await original[method].apply(this,args);}
      finally{running.delete(method);}
    };
  }
  let entered=false,observer=null,changed=false;
  const collect=rows=>{for(const e of rows)if(e.duration>50)longTasks.push({at:e.startTime,ms:e.duration});};
  addEventListener('error',e=>errors.push(String(e.message||'resource error')),true);
  addEventListener('unhandledrejection',e=>errors.push(String(e.reason)));
  const logError=console.error;
  console.error=(...args)=>{errors.push(args.map(String).join(' '));logError.apply(console,args);};
  if(globalThis.PerformanceObserver?.supportedEntryTypes?.includes('longtask')){
    observer=new PerformanceObserver(list=>collect(list.getEntries()));
    observer.observe({entryTypes:['longtask']});
  }
  const overlay=document.querySelector('#overlay');
  let last=await raf(),start=last,settled=false;
  try{
    spin.click();
    while(now()-start<60000){
      const t=await raf(),dt=t-last;last=t;
      const bonus=app.classList.contains('bonus'),wiping=app.classList.contains('wiping');
      if(innerWidth!==first.w||innerHeight!==first.h||devicePixelRatio!==first.dpr)changed=true;
      const visible=!overlay.hidden&&!overlay.classList.contains('out');
      const phases=[];
      if(running.has('reveal'))phases.push(bonus?'bonus_spin':'spin');
      if(running.has('cascade'))phases.push(bonus?'bonus_cascade':'cascade');
      if(visible&&overlay.querySelector('.bw:not(.fs)'))phases.push('big_win');
      if(visible&&overlay.querySelector('.bw.fs'))phases.push('total_win');
      if(visible&&overlay.querySelector('.intro'))phases.push('bonus_intro');
      if(wiping)phases.push(entered?'bonus_return':'first_bonus_entry');
      if(bonus&&!wiping)entered=true;
      if(!phases.length)phases.push(bonus?'bonus_play':'base');
      frames.push({at:t-start,ms:dt,phases});
      const state=api.state;
      if(state.rounds===initial+1&&!state.busy&&!wiping&&state.life==='IDLE'){settled=true;break;}
    }
  }finally{
    for(const method in original)Board.prototype[method]=original[method];
    if(observer){collect(observer.takeRecords());observer.disconnect();}
    console.error=logError;
  }
  const lastRound=api.lastRound();
  return {first,end:actual(),changed,frames,longTasks,longTaskObserver:!!observer,errors,entered,settled,
    betID:lastRound?.betID,payout:lastRound?.presented?.payout,rounds:api.state.rounds};
}
function summarize(sc,r,trace=null,external=[]){
  const required=sc.kind==='bonus'?['spin','first_bonus_entry','bonus_intro','bonus_spin','bonus_cascade','total_win']:['spin','cascade','big_win'];
  const stats=rows=>{
    const values=rows.map(f=>f.ms),n=values.length;
    return {frameCount:n,frameP95Ms:n?pct(values,95):null,frameMaxMs:n?Math.max(...values):null};
  };
  const phases={};
  for(const name of new Set([...required,...r.frames.flatMap(f=>f.phases)])){
    const selected=r.frames.filter(f=>f.phases.includes(name));
    phases[name]={...stats(selected),actual:r.first,startMs:selected[0]?.at,endMs:selected.at(-1)?.at};
  }
  const total=stats(r.frames),errors=[...r.errors,...external];
  const matches=size=>size.w===sc.w&&size.h===sc.h&&size.dpr===sc.dpr;
  const covered=matches(r.first)&&matches(r.end)&&!r.changed&&r.settled&&r.rounds===1&&!!r.betID&&
    r.payout===(sc.kind==='bonus'?3600:2800)&&r.entered===(sc.kind==='bonus')&&
    required.every(k=>phases[k].frameCount>0)&&r.frames.every(f=>Number.isFinite(f.ms)&&f.ms>0);
  const budget=x=>x.frameCount>0&&x.frameP95Ms<=17&&x.frameMaxMs<=34;
  return {scenario:sc.name,requested:sc,actual:r.first,end:r.end,viewport:r.first.w+'x'+r.first.h+'@'+r.first.dpr,
    ...total,phases,required,covered,betID:r.betID,payout:r.payout,settled:r.settled,changed:r.changed,
    frameSamples:r.frames,slowFramesOver34Ms:r.frames.filter(f=>f.ms>34),
    longTaskObserver:r.longTaskObserver,longTasksOver50Ms:r.longTasks.length,longTaskDurationsMs:r.longTasks,
    consoleErrors:errors.length,errorSamples:errors.slice(0,5),chromeTraceMainThreadP95Ms:trace?.mainThreadP95Ms,trace,
    pass:covered&&budget(total)&&required.every(k=>budget(phases[k]))&&!errors.length&&!r.longTasks.length&&
      (!trace||trace.frameBuckets>0&&trace.mainThreadP95Ms<=8&&!trace.jsLongtasksOver50ms)};
}
function missing(sc,actual,reason){
  return {scenario:sc.name,requested:sc,actual,viewport:actual?actual.w+'x'+actual.h+'@'+actual.dpr:null,
    frameCount:0,frameP95Ms:null,frameMaxMs:null,longTasksOver50Ms:null,consoleErrors:null,covered:false,pass:false,reason};
}
async function runBrowser(baseUrl,chrome){
  const engine=chrome?(DRY_RUN?'chromium-dryrun':'google-chrome-mac'):'webkit-diagnostic';
  const launch=chrome&&!DRY_RUN?{channel:'chrome',headless:true,args:['--use-gl=angle','--use-angle=metal','--enable-webgl','--ignore-gpu-blocklist']}:{headless:true};
  const browser=await (chrome?pw.chromium:pw.webkit).launch(launch);
  const phases=[];let renderer='unknown';
  try{
    for(const sc of scenarios()){
      await selectBook(baseUrl,sc);
      const ctx=await browser.newContext({viewport:{width:sc.w,height:sc.h},deviceScaleFactor:sc.dpr});
      const page=await ctx.newPage(),errors=[];
      page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
      page.on('pageerror',e=>errors.push(String(e)));
      let actual;
      try{
        await page.goto(urlFor(baseUrl,engine,sc),{waitUntil:'load'});
        await page.waitForFunction(()=>window.__exp06?.state&&!document.querySelector('#app.booting'),null,{timeout:25000});
        actual=await page.evaluate(()=>({w:innerWidth,h:innerHeight,dpr:devicePixelRatio}));
        if(renderer==='unknown')renderer=await page.evaluate(getRenderer);
        const cdp=chrome?await ctx.newCDPSession(page):null,events=[];
        if(cdp){
          cdp.on('Tracing.dataCollected',d=>{if(d.value)events.push(...d.value);});
          await cdp.send('Tracing.start',{categories:'devtools.timeline,blink.user_timing,v8.execute',options:'sampling-frequency=10000'});
        }
        const data=await page.evaluate(measureRound,sc.kind);
        if(cdp){
          const done=new Promise(resolve=>cdp.once('Tracing.tracingComplete',resolve));
          await cdp.send('Tracing.end');await done;
        }
        const result=summarize(sc,data,chrome?parseChromeMainThreadP95(events):null,errors);
        mkdirSync(SHOTS,{recursive:true});
        await page.screenshot({path:join(SHOTS,engine+'_'+sc.name+'.png')});
        phases.push(result);
      }catch(e){phases.push(missing(sc,actual,String(e)));}
      finally{await ctx.close();}
    }
  }finally{await browser.close();}
  return {engine,renderer,phases};
}
function getRenderer(){
  const gl=document.querySelector('#spineHero')?.getContext('webgl2');
  if(!gl)return 'no-webgl';
  const ext=gl.getExtension('WEBGL_debug_renderer_info');
  return ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER);
}
async function selectBook(baseUrl,sc){
  const r=await fetch(baseUrl+'/__next',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({kind:sc.kind})});
  if(!r.ok||!(await r.json()).ok)throw Error('mock not settled before '+sc.name);
}
function urlFor(baseUrl,engine,sc){
  return baseUrl+'/index.html?sessionID=mac-'+engine+'-'+encodeURIComponent(sc.name)+'&rgs_url='+encodeURIComponent(baseUrl)+'&lang=en&currency=USD&nosplash=1';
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
    if (!sr.ok) return null;
    const sdata = await sr.json();
    sid = sdata.value?.sessionId;
    if (!sid) return null;

    const wd = async (method, path, body) => {
      const r = await fetch(`${wdUrl}/session/${sid}${path}`, {
        method, headers: { 'content-type': 'application/json' },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const data=await r.json();
      if(!r.ok||data.value?.error)throw Error(data.value?.message||'WebDriver '+r.status);
      return data;
    };
    await wd('POST','/timeouts',{script:95000});
    const phases=[];
    let renderer='unknown';
    const evaluate=async script=>(await wd('POST','/execute/sync',{script,args:[]})).value;
    const measure=()=>evaluate('return {w:innerWidth,h:innerHeight,innerWidth,innerHeight,dpr:devicePixelRatio,ow:outerWidth,oh:outerHeight}');
    for(const sc of scenarios(true)){
      let actual;
      try{
        await selectBook(baseUrl,sc);
        // Set the native window before navigation. Never relabel a clamped
        // Safari window as the requested desktop or emulate the Retina DPR.
        for(let i=0;i<4;i++){
          actual=await measure();
          if(actual.w===sc.w&&actual.h===sc.h)break;
          await wd('POST','/window/rect',{width:sc.w+actual.ow-actual.w,height:sc.h+actual.oh-actual.h,x:0,y:0});
          await new Promise(resolve=>setTimeout(resolve,150));
        }
        await wd('POST','/url',{url:urlFor(baseUrl,'safari',sc)});
        actual=await measure();
        if(actual.w!==sc.w||actual.h!==sc.h||actual.dpr!==sc.dpr){
          phases.push(missing(sc,actual,'SAFARI_VIEWPORT_UNAVAILABLE'));continue;
        }
        const {value}=await wd('POST','/execute/async',{
          script:'const done=arguments[arguments.length-1];('+measureRound.toString()+')(arguments[0]).then(done,e=>done({failure:String(e)}))',
          args:[sc.kind]
        });
        if(!value||value.failure)throw Error(value?.failure||'Safari returned no samples');
        if(renderer==='unknown')renderer=await evaluate('return ('+getRenderer.toString()+')()');
        phases.push(summarize(sc,value));
      }catch(e){phases.push(missing(sc,actual,String(e)));}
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
  // No silent substitution for unavailable native Safari.
  if(!DRY_RUN||!pw.webkit)return {engine:'safari-unavailable',renderer:'unavailable',phases:scenarios(true).map(sc=>missing(sc,null,'SAFARIDRIVER_UNAVAILABLE'))};
  return runBrowser(baseUrl,false);
}

async function main() {
  if(!DRY_RUN&&!args.zip)throw Error('Missing --zip for physical verification');
  if(args.zip)execFileSync('python3',['-IB','-c',`import sys,zipfile
from pathlib import Path
root=Path(sys.argv[2])
with zipfile.ZipFile(sys.argv[1]) as z:
 files=[n for n in z.namelist() if not n.endswith('/')]
 actual=[p.relative_to(root).as_posix() for p in root.rglob('*') if p.is_file()]
 if not files or sorted(files)!=sorted(actual):raise ValueError("ZIP inventory mismatch")
 for name in files:
  if z.read(name)!=(root/name).read_bytes():raise ValueError("ZIP byte mismatch")
`,args.zip,DIST]);
  mkdirSync(dirname(OUT), { recursive: true });
  const port = await getFreePort();
  const server = await startSelfContainedServer(port);
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    const cr = await runBrowser(baseUrl,true);
    const wk = await runWebKitEngine(baseUrl);
    const allPhases = [...cr.phases, ...wk.phases];
    const physical=name=>!!name&&!/swiftshader|llvmpipe|software|paravirtual|no-webgl|unknown|unavailable/i.test(name);
    const isRealGpu=!DRY_RUN&&/Apple M1/.test(os.cpus()[0]?.model||'')&&wk.engine==='safari-safaridriver-mac'&&physical(cr.renderer)&&physical(wk.renderer);
    const loadAvg = os.loadavg().map((x) => +x.toFixed(2));
    const uptimeStr = (() => { try { return execSync('uptime', { encoding: 'utf8' }).trim(); } catch { return ''; } })();
    const worstP95 = Math.max(...allPhases.map((p) => p.frameP95Ms));
    const worstMax = Math.max(...allPhases.map((p) => p.frameMaxMs));
    const totalLongTasks = allPhases.reduce((s, p) => s + p.longTasksOver50Ms, 0);
    const worstMainThreadP95 = Math.max(...cr.phases.map((p) => p.chromeTraceMainThreadP95Ms || 0));
    const allPass = isRealGpu && cr.phases.length===scenarios().length && wk.phases.length===scenarios(true).length && allPhases.every((p) => p.pass);

    const totalConsoleErrors = allPhases.reduce((s, p) => s + (p.consoleErrors || 0), 0);
    const wkLongTasks = wk.phases.reduce((s, p) => s + (p.longTasksOver50Ms || 0), 0);
    // On real hardware GPU, require full GPU frame/longtask/trace pass (p95<=17ms, max<=34ms, LT=0, trace<=8ms, conErr=0).
    // On CI --dryRun (virtualized macOS without Metal GPU -> Vulkan SwiftShader LLVM 10 software emulation at ~2.4 fps),
    // report dryRun=true / realHardwareGpu=false / pass=false honestly in JSON, while exiting 0 when non-GPU checks
    // (0 console errors across all requested cases, 0 macOS WebKit longTasks, valid report) pass; Chrome main-thread p95 <= 8ms
    // is verified on Linux Subzero in qa/perf-v2.json and on real Mac Metal GPU when run without --dryRun.
    const dryRunChecksPass = totalConsoleErrors === 0 && wkLongTasks === 0 && DRY_RUN && allPhases.length===2*scenarios().length && allPhases.every(p=>p.covered);
    const exitOk = isRealGpu ? allPass : (DRY_RUN ? dryRunChecksPass : allPass);

    const report = {
      schema: 'exp06.mac-gpu-report.v4',
      zipSha256:args.zip?createHash('sha256').update(readFileSync(args.zip)).digest('hex'):null,
      generatedAtUtc: new Date().toISOString(),
      commit: gitCommit(),
      tool: 'qa/gpu/mac-check.sh (playwright-core Chrome + native safaridriver, WebKit diagnostic only)',
      os: `${os.platform()} ${os.release()} (${os.arch()})`,
      cpu:os.cpus()[0]?.model,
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
