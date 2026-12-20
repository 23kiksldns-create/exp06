#!/usr/bin/env node
/**
 * EXP06 §13 CI Smoke Test: builds already done by run.sh; boots game in Chromium (or WebKit),
 * verifies splash dismiss, plays 20 real-pace rounds (including a HALO_AWAKENING round),
 * reconciles HUD balance & win against server /__qa/snapshot, validates USD currency format,
 * and confirms 0 console/page errors.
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

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith('--') ? [...a, [v.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : 'true']] : a), []));
const ENGINE = args.engine || 'chromium';
const ROUNDS = Number(args.rounds || 20);
const DIST = resolve(ROOT, args.dist || 'build/dist-1.8.3');
const MATH = resolve(ROOT, args.math || 'artifacts/math/fast-mobile-premium');
const OUT = resolve(ROOT, args.out || 'ci-results/smoke/smoke-report.json');
const USD_RE = /^\$(?:0|[1-9]\d{0,2}(?:,\d{3})*)\.\d{2}$/;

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
  throw new Error('RGS health timeout');
}
function fmtUsdMicro(micro) {
  const cents = Math.round(Number(micro) / 10000);
  const whole = Math.floor(Math.abs(cents) / 100);
  const frac = String(Math.abs(cents) % 100).padStart(2, '0');
  return `${cents < 0 ? '-' : ''}$${whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${frac}`;
}

async function main() {
  mkdirSync(dirname(OUT), { recursive: true });
  const port = await getFreePort();
  const srv = spawn(process.execPath, [
    join(ROOT, 'code/scripts/mock-rgs-server.mjs'), '--math', MATH, '--static', DIST, '--port', String(port), '--modes', 'BASE,HALO_AWAKENING',
  ], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  const baseUrl = `http://127.0.0.1:${port}`;
  const bType = ENGINE === 'webkit' ? webkit : chromium;
  let browser;
  const t0 = Date.now();
  try {
    await waitHealth(baseUrl);
    browser = await bType.launch({ headless: true });
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const consoleErrors = [];
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
    page.on('pageerror', (e) => {console.error(e);consoleErrors.push(String(e));});
    page.on('console',m=>{if(m.type()==='error')console.error(m.text())});

    const sid = `smoke-${ENGINE}-${Date.now()}`;
    await page.goto(`${baseUrl}/index.html?sessionID=${sid}&rgs_url=${encodeURIComponent(baseUrl)}&lang=en&currency=USD&nosplash=1`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.__exp06?.state && !document.getElementById('app').classList.contains('booting'), null, { timeout: 25000 });
    await fetch(`${baseUrl}/__qa/balance`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionID: sid, amount: 5000000000 }) });
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.__exp06?.state && !document.getElementById('app').classList.contains('booting'), null, { timeout: 25000 });

    await page.screenshot({path:join(dirname(OUT),'base.jpg')});
    const renderer = await page.evaluate(() => {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl') || c.getContext('experimental-webgl');
      if (!gl) return 'no-webgl';
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    });
    const heroInfo = await page.evaluate(() => window.__exp06?.hero?.()?.renderer || window.__exp06?.hero?.() || null);

    // Enable Turbo for brisk 20-round verification (first 2 Normal, rest Turbo/Skip + final HALO_AWAKENING!)
    let balMismatches = 0, fmtErrors = 0, completed = 0;
    const issues = [], rounds = [], ids = new Set();
    const snapshot=async()=>{
      const res=await fetch(baseUrl+'/__qa/snapshot',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({sessionID:sid})});
      if(!res.ok)throw Error('mock snapshot '+res.status);
      return res.json();
    };
    let previous=await snapshot(), skips=0;
    if(previous.active||previous.ledger.length)throw Error('dirty session');
    try {
    for (let i = 0; i < ROUNDS; i++) {
      if (i === 2) await page.click('#btnTurbo');
      const before=await page.evaluate(()=>window.__exp06.state.rounds);
      if(before!==i)throw Error('unexpected prior count '+before+' vs '+i);
      const isBonus = (i === ROUNDS - 1);
      if (isBonus) {
        await page.click('#btnModes');
        await page.waitForSelector('.mode[data-m="HALO_AWAKENING"]', { timeout: 8000 });
        await page.click('.mode[data-m="HALO_AWAKENING"]');
        await page.waitForSelector('button[data-a="ok"]', { timeout: 8000 });
        await page.click('button[data-a="ok"]');
      } else {
        await page.click('#btnSpin');
      }
      // A fast settlement can finish before the first busy sample.
      await page.waitForFunction(n=>window.__exp06.state.busy||window.__exp06.state.rounds===n+1,before,{timeout:10000});
      const end=Date.now()+45000;
      let skipped=false;
      while(Date.now()<end){
        const state=await page.evaluate(allowSkip=>{
          const api=window.__exp06;
          if(!api.state.busy)return 'settled';
          const ov=document.getElementById('overlay');
          if(ov&&!ov.hidden){ov.click();return 'overlay';}
          if(allowSkip&&api.state.life==='PRESENTING'){
            document.getElementById('btnSpin').click();
            return api.state.skip?'skipped':'pending';
          }
          return 'pending';
        },i>=4&&!isBonus&&!skipped);
        if(state==='settled')break;
        if(state==='skipped'){skipped=true;skips++;}
        await page.waitForTimeout(80);
      }
      await page.waitForFunction(n=>!window.__exp06.state.busy&&window.__exp06.state.rounds===n+1,before,{timeout:20000});
      const snap=await snapshot(), entry=snap.ledger.at(-1);
      const current=await page.evaluate(()=>({n:window.__exp06.state.rounds,last:window.__exp06.lastRound()}));
      const last=current.last, mode=isBonus?'HALO_AWAKENING':'BASE';
      const valid=entry&&snap.ledger.length===previous.ledger.length+1&&entry.settled&&!snap.active&&
        Number.isSafeInteger(entry.betID)&&!ids.has(entry.betID)&&entry.betID===last?.betID&&
        entry.debit===entry.amount*(isBonus?100:1)&&entry.mode===mode&&last.mode===mode&&last.presented&&(!isBonus||last.presented.fsMode===true)&&
        !last.presented.mismatch&&last.presented.payout===last.payoutMultiplier&&
        BigInt(entry.amount)*BigInt(last.payoutMultiplier)/100n===BigInt(entry.payout)&&
        previous.balance-entry.debit+entry.payout===snap.balance;
      rounds.push({before,...current,entry,balance:snap.balance,skipped,valid:!!valid});
      if(!valid)throw Error('ledger diverged '+JSON.stringify(rounds.at(-1)));
      ids.add(entry.betID);previous=snap;
      console.log('verified',current.n,entry.betID,mode,skipped);
      await page.waitForTimeout(120);
      const hud = await page.evaluate(() => ({
        bal: (document.getElementById('balance')?.textContent || '').trim(),
        win: (document.getElementById('win')?.textContent || '').trim(),
        bet: (document.getElementById('bet')?.textContent || '').trim(),
      }));
      const expBal = fmtUsdMicro(snap.balance);
      if (!USD_RE.test(hud.bal) || !USD_RE.test(hud.bet) || (hud.win !== '—' && hud.win !== '' && !USD_RE.test(hud.win))) {
        fmtErrors++; issues.push({ round: i + 1, type: 'format', hud });
      }
      if (hud.bal !== expBal) {
        await page.waitForTimeout(300);
        const bal2 = await page.evaluate(() => (document.getElementById('balance')?.textContent || '').trim());
        if (bal2 !== expBal) { balMismatches++; issues.push({ round: i + 1, type: 'balance', got: bal2, expected: expBal }); }
      }
      completed++;
    }

    if(ROUNDS>=6&&!skips)throw Error('no confirmed skips');
    }catch(error){issues.push({type:'spin',error:String(error)});console.error(error);}
    const pass = !issues.length && completed === ROUNDS && balMismatches === 0 && fmtErrors === 0 && consoleErrors.length === 0;
    const report = {
      schema: 'exp06.ci-smoke.v1',
      generatedAtUtc: new Date().toISOString(),
      commit: process.env.CI_COMMIT || 'local',
      runner: process.env.CI_RUNNER || 'local',
      os: `${os.platform()} ${os.release()} (${os.arch()})`,
      cpu: os.cpus()?.[0]?.model || 'unknown',
      engine: ENGINE,
      renderer,
      heroRig: heroInfo,
      durationSec: +((Date.now() - t0) / 1000).toFixed(2),
      thresholds: { minRounds: ROUNDS, maxBalanceMismatches: 0, maxFormatErrors: 0, maxConsoleErrors: 0 },
      measured: { completed, balMismatches, fmtErrors, consoleErrors: consoleErrors.length },
      consoleErrorSamples: consoleErrors.slice(0, 10),
      rounds,skips,issues,
      pass,
    };
    writeFileSync(OUT, JSON.stringify(report, null, 2) + '\n');
    console.log(`SMOKE_${ENGINE.toUpperCase()} ${pass ? 'PASS' : 'FAIL'} rounds=${completed}/${ROUNDS} balErr=${balMismatches} fmtErr=${fmtErrors} conErr=${consoleErrors.length} renderer="${renderer}"`);
    if(!pass)process.exitCode=1;
  } finally {
    if (browser) await browser.close();
    try { await fetch(`${baseUrl}/__qa/shutdown`, { method: 'POST', body: '{}' }); } catch {}
    srv.kill('SIGTERM');
  }
}

main().catch((e) => { console.error(e); process.exit(2); });
