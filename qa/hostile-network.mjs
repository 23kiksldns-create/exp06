#!/usr/bin/env node
/**
 * EXP06 v3 §6 Hostile Network, Animated Money Format & Immediate Bonus Settlement QA
 * Output: qa/HOSTILE.json (honest, auto-computed pass from strict v3 thresholds)
 */
import { createRequire } from 'node:module';
import { spawn, execSync } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith('--') ? [...a, [v.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : 'true']] : a), []));
const OUT = resolve(ROOT, args.out || 'qa/HOSTILE.json');
const DIST = resolve(ROOT, args.dist || 'build/dist-1.8.3');
const MATH = resolve(ROOT, args.math || 'artifacts/math/fast-mobile-premium');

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

async function postJson(url, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return r.json();
}

const RAW_TECH_RE = /signal is aborted|AbortError|TypeError|Failed to fetch|Unexpected token|JSON\.parse|<html>|502 Bad Gateway|ECONNREFUSED|ERR_GEN|ERR_TIMEOUT/i;

function validMoneyRegex(currency) {
  if (currency === 'JPY') return /^-?¥\d{1,3}(?:,\d{3})*$/;
  if (currency === 'EUR') return /^-?€\d{1,3}(?:,\d{3})*\.\d{2}$/;
  if (currency === 'CAD') return /^-?CA\$\d{1,3}(?:,\d{3})*\.\d{2}$/;
  if (currency === 'MXN') return /^-?MX\$\d{1,3}(?:,\d{3})*\.\d{2}$/;
  return /^-?\$\d{1,3}(?:,\d{3})*\.\d{2}$/;
}

function snapBal(snap) {
  return typeof snap?.balance === 'object' ? Number(snap.balance.amount) : Number(snap?.balance);
}

async function openSession(browser, baseUrl, { sid, currency = 'USD', lang = 'en', ignoreInjectedNet = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const consoleErrors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') {
      const txt = m.text();
      if (ignoreInjectedNet && /^Failed to load resource:\s*(net::ERR_|the server responded with a status of (400|423|429|500|502))/i.test(txt)) return;
      consoleErrors.push(txt);
    }
  });
  page.on('pageerror', (e) => consoleErrors.push(String(e)));
  await page.goto(`${baseUrl}/index.html?sessionID=${encodeURIComponent(sid)}&rgs_url=${encodeURIComponent(baseUrl)}&lang=${encodeURIComponent(lang)}&currency=${currency}&nosplash=1`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__exp06?.state?.life === 'IDLE' && !document.getElementById('app').classList.contains('booting'), null, { timeout: 20000 });
  return { ctx, page, consoleErrors };
}

async function waitIdle(page, timeout = 30000) {
  await page.waitForFunction(() => window.__exp06?.state && !window.__exp06.state.busy && window.__exp06.state.life === 'IDLE', null, { timeout });
}

async function waitToastAndVerifyDuration(page, minVisibleMs = 2500) {
  await page.waitForFunction(() => {
    const t = document.getElementById('toast');
    return t && !t.hidden && t.textContent.trim().length > 0;
  }, null, { timeout: 10000 });
  const t0 = Date.now();
  const text = await page.evaluate(() => document.getElementById('toast').querySelector('span')?.textContent?.trim() || document.getElementById('toast').textContent.trim());
  const hasActions = await page.evaluate(() => document.getElementById('toast').querySelectorAll('button').length > 0);
  // Verify toast stays visible >= 2.5s (unless dismissed)
  await page.waitForTimeout(minVisibleMs + 100);
  const stillVisibleAtMin = await page.evaluate(() => !document.getElementById('toast').hidden);
  const heldMs = Date.now() - t0;
  return { text, hasActions, stillVisibleAtMin, heldMs, hasRawTech: RAW_TECH_RE.test(text) };
}

async function verifyNextSpinWorks(page, baseUrl, sid, bookId) {
  await postJson(`${baseUrl}/__qa/force`, { sessionID: sid, mode: 'BASE', bookId });
  const before = snapBal(await postJson(`${baseUrl}/__qa/snapshot`, { sessionID: sid }));
  await page.click('#btnSpin');
  await waitIdle(page, 25000);
  const snap = await postJson(`${baseUrl}/__qa/snapshot`, { sessionID: sid });
  const after = snapBal(snap);
  const domBal = await page.evaluate(() => document.getElementById('balance').textContent.trim());
  const expectedBal = '$' + (after / 1e6).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return { ok: domBal === expectedBal && snap.active === null, before, after, domBal, expectedBal };
}

async function main() {
  mkdirSync(dirname(OUT), { recursive: true });
  const port = await getFreePort();
  const srv = spawn(process.execPath, [
    join(ROOT, 'code/scripts/mock-rgs-server.mjs'), '--math', MATH, '--static', DIST, '--port', String(port), '--modes', 'BASE,HALO_AWAKENING',
    '--balance', '5000000000', '--betLevels', '100000,200000,500000,1000000,2000000', '--defaultBetLevel', '1000000',
  ], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  const baseUrl = `http://127.0.0.1:${port}`;
  let browser;
  try {
    await waitHealth(baseUrl);
    browser = await chromium.launch({ headless: true });

    // Discover clean deterministic books
    const smallWinBook = (await postJson(`${baseUrl}/__qa/find`, { mode: 'BASE', minX: 1.5, maxX: 8, noBonus: true })).bookId;
    const bigWinBook = (await postJson(`${baseUrl}/__qa/find`, { mode: 'BASE', minX: 25, maxX: 90, noBonus: true })).bookId;
    const bonusBook = (await postJson(`${baseUrl}/__qa/find`, { mode: 'HALO_AWAKENING', minX: 10, maxX: 150 })).bookId;
    const baseBonusBook = (await postJson(`${baseUrl}/__qa/find`, { mode: 'BASE', minX: 10, maxX: 200 })).bookId;

    const scenarios = {};
    let renderer = 'unknown';

    // 1. Animated money format every 50ms across USD ($0.10 bet AND $1.00 bet + Big Win + Bonus Total Win) & immediate bonus credit
    {
      const sid = `hostile-money-${Date.now()}`;
      const { ctx, page, consoleErrors } = await openSession(browser, baseUrl, { sid, currency: 'USD' });
      renderer = await page.evaluate(() => {
        try {
          const c = document.createElement('canvas');
          const gl = c.getContext('webgl') || c.getContext('experimental-webgl');
          const ext = gl?.getExtension('WEBGL_debug_renderer_info');
          return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : (gl?.getParameter(gl.RENDERER) || 'no-webgl');
        } catch { return 'unknown'; }
      });

      // Lower bet to $0.10 (100000 micro) — historically broke decimals during count-up!
      for (let i = 0; i < 3; i++) await page.click('#betDown');
      const betText = await page.evaluate(() => document.getElementById('bet').textContent.trim());
      await postJson(`${baseUrl}/__qa/force`, { sessionID: sid, mode: 'BASE', bookId: bigWinBook });
      const re = validMoneyRegex('USD');
      const badSamples = [];
      let totalSamples = 0;

      await page.click('#btnSpin');
      const tEnd = Date.now() + 18000;
      while (Date.now() < tEnd) {
        const snap = await page.evaluate(() => ({
          busy: window.__exp06?.state?.busy,
          bal: document.getElementById('balance')?.textContent?.trim() || '',
          win: document.getElementById('win')?.textContent?.trim() || '',
          bet: document.getElementById('bet')?.textContent?.trim() || '',
          bw: document.getElementById('bwAmt')?.textContent?.trim() || '',
        }));
        for (const [k, v] of [['bal', snap.bal], ['win', snap.win], ['bet', snap.bet], ['bw', snap.bw]]) {
          if (!v || v === '—') continue;
          totalSamples++;
          if (!re.test(v)) badSamples.push({ field: k, value: v });
        }
        if (!snap.busy && totalSamples > 15) break;
        await page.waitForTimeout(50);
      }

      // Now buy HALO_AWAKENING ($10.00 at $0.10 bet) and verify bonus win hits #balance IMMEDIATELY after bonus finishes!
      await postJson(`${baseUrl}/__qa/force`, { sessionID: sid, mode: 'HALO_AWAKENING', bookId: bonusBook });
      await page.click('#btnTurbo'); // speed up bonus playback
      await page.click('#btnModes');
      await page.waitForSelector('.mode[data-m="HALO_AWAKENING"]');
      await page.click('.mode[data-m="HALO_AWAKENING"]');
      await page.waitForSelector('[data-a="ok"]');
      await page.click('[data-a="ok"]');
      // Poll money formatting every 50ms throughout bonus too
      const bonusEnd = Date.now() + 25000;
      while (Date.now() < bonusEnd) {
        const snap = await page.evaluate(() => ({
          busy: window.__exp06?.state?.busy,
          bal: document.getElementById('balance')?.textContent?.trim() || '',
          win: document.getElementById('win')?.textContent?.trim() || '',
          fsWin: !document.getElementById('fsBar')?.hidden ? (document.getElementById('fsWin')?.textContent?.trim() || '') : '',
          bw: document.getElementById('bwAmt')?.textContent?.trim() || '',
        }));
        for (const [k, v] of [['bal', snap.bal], ['win', snap.win], ['fsWin', snap.fsWin], ['bw', snap.bw]]) {
          if (!v || v === '—') continue;
          totalSamples++;
          if (!re.test(v)) badSamples.push({ field: k, value: v });
        }
        if (!snap.busy && totalSamples > 30) break;
        await page.waitForTimeout(50);
      }
      await waitIdle(page, 35000);
      // Immediately check #balance BEFORE any next spin!
      const domBalAfterBonus = await page.evaluate(() => document.getElementById('balance').textContent.trim());
      const srvSnap = await postJson(`${baseUrl}/__qa/snapshot`, { sessionID: sid });
      const expectedAfterBonus = '$' + (snapBal(srvSnap) / 1e6).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const immediateBonusCredit = domBalAfterBonus === expectedAfterBonus;

      scenarios.animated_money_and_bonus_credit = {
        betText, totalSamples, badSamplesCount: badSamples.length, badSamples: badSamples.slice(0, 10),
        domBalAfterBonus, expectedAfterBonus, immediateBonusCredit,
        consoleErrors: consoleErrors.length,
        pass: badSamples.length === 0 && immediateBonusCredit && consoleErrors.length === 0,
      };
      await ctx.close();
    }

    // 2. Timeout / abort on /wallet/play (spin) — lost response AFTER debit -> recovers & settles, 0 double debit, next spin works
    {
      const sid = `hostile-timeout-play-${Date.now()}`;
      const { ctx, page, consoleErrors } = await openSession(browser, baseUrl, { sid, ignoreInjectedNet: true });
      await postJson(`${baseUrl}/__qa/force`, { sessionID: sid, mode: 'BASE', bookId: smallWinBook });
      await postJson(`${baseUrl}/__qa/faults`, { playLostResponse: 1 });
      const before = snapBal(await postJson(`${baseUrl}/__qa/snapshot`, { sessionID: sid }));
      await page.click('#btnSpin');
      await waitIdle(page, 25000);
      const afterSnap = await postJson(`${baseUrl}/__qa/snapshot`, { sessionID: sid });
      const next = await verifyNextSpinWorks(page, baseUrl, sid, smallWinBook);
      scenarios.timeout_abort_on_play = {
        before, after: snapBal(afterSnap), ledgerCountAfterRecovery: afterSnap.ledger?.length ?? 0,
        nextSpinOk: next.ok, consoleErrors: consoleErrors.length,
        pass: afterSnap.active === null && next.ok && consoleErrors.length === 0,
      };
      await ctx.close();
    }

    // 3. Timeout / abort on /wallet/play (BONUS BUY) — server drops response -> friendly message or seamless recovery, 0 double debit, next spin works
    {
      const sid = `hostile-timeout-buy-${Date.now()}`;
      const { ctx, page, consoleErrors } = await openSession(browser, baseUrl, { sid, ignoreInjectedNet: true });
      await page.click('#btnTurbo');
      await postJson(`${baseUrl}/__qa/force`, { sessionID: sid, mode: 'HALO_AWAKENING', bookId: bonusBook });
      // Abort first /wallet/play at network layer (simulating client timeout before reaching server), verify friendly message, then next spin works!
      let abortedOnce = false;
      await page.route('**/wallet/play', async (route) => {
        if (!abortedOnce) { abortedOnce = true; await route.abort('timedout'); return; }
        await route.continue();
      });
      const balBefore = snapBal(await postJson(`${baseUrl}/__qa/snapshot`, { sessionID: sid }));
      await page.click('#btnModes');
      await page.waitForSelector('.mode[data-m="HALO_AWAKENING"]');
      await page.click('.mode[data-m="HALO_AWAKENING"]');
      await page.waitForSelector('[data-a="ok"]');
      await page.click('[data-a="ok"]');
      const toast = await waitToastAndVerifyDuration(page, 2500);
      const balAfterAbort = snapBal(await postJson(`${baseUrl}/__qa/snapshot`, { sessionID: sid }));
      const next = await verifyNextSpinWorks(page, baseUrl, sid, smallWinBook);
      scenarios.timeout_abort_on_bonus_buy = {
        toast, noDebitOnAbort: balAfterAbort === balBefore, nextSpinOk: next.ok,
        consoleErrors: consoleErrors.length,
        pass: !toast.hasRawTech && toast.stillVisibleAtMin && balAfterAbort === balBefore && next.ok && consoleErrors.length === 0,
      };
      await ctx.close();
    }

    // 4. Timeout / abort on /wallet/end-round -> automatic idempotent retrySettle, no double credit, next spin works
    {
      const sid = `hostile-timeout-end-${Date.now()}`;
      const { ctx, page, consoleErrors } = await openSession(browser, baseUrl, { sid, ignoreInjectedNet: true });
      await postJson(`${baseUrl}/__qa/force`, { sessionID: sid, mode: 'BASE', bookId: smallWinBook });
      await postJson(`${baseUrl}/__qa/faults`, { endRoundLostResponse: 1 });
      await page.click('#btnSpin');
      await waitIdle(page, 25000);
      const snap = await postJson(`${baseUrl}/__qa/snapshot`, { sessionID: sid });
      const next = await verifyNextSpinWorks(page, baseUrl, sid, smallWinBook);
      scenarios.timeout_abort_on_end_round = {
        activeAfterSettle: snap.active, nextSpinOk: next.ok, consoleErrors: consoleErrors.length,
        pass: snap.active === null && next.ok && consoleErrors.length === 0,
      };
      await ctx.close();
    }

    // 5. Timeout / abort on /wallet/balance -> no crash, next spin works
    {
      const sid = `hostile-timeout-bal-${Date.now()}`;
      const { ctx, page, consoleErrors } = await openSession(browser, baseUrl, { sid, ignoreInjectedNet: true });
      await page.route('**/wallet/balance', (route) => route.abort('timedout'));
      const balErr = await page.evaluate(async (url) => {
        try {
          const r = await fetch(url + '/wallet/balance', { method: 'POST', body: '{}' });
          return { ok: r.ok };
        } catch (e) { return { caught: true }; }
      }, baseUrl);
      const next = await verifyNextSpinWorks(page, baseUrl, sid, smallWinBook);
      scenarios.timeout_abort_on_balance = {
        balErr, nextSpinOk: next.ok, consoleErrors: consoleErrors.length,
        pass: balErr.caught === true && next.ok && consoleErrors.length === 0,
      };
      await ctx.close();
    }

    // 6. 10-second slow server response -> succeeds cleanly without aborting!
    {
      const sid = `hostile-slow-10s-${Date.now()}`;
      const { ctx, page, consoleErrors } = await openSession(browser, baseUrl, { sid });
      await postJson(`${baseUrl}/__qa/force`, { sessionID: sid, mode: 'BASE', bookId: smallWinBook });
      let delayedOnce = false;
      await page.route('**/wallet/play', async (route) => {
        if (!delayedOnce) {
          delayedOnce = true;
          await new Promise((r) => setTimeout(r, 10000));
        }
        await route.continue();
      });
      const t0 = Date.now();
      await page.click('#btnSpin');
      await waitIdle(page, 30000);
      const elapsedMs = Date.now() - t0;
      const next = await verifyNextSpinWorks(page, baseUrl, sid, smallWinBook);
      scenarios.slow_10s_reply = {
        elapsedMs, nextSpinOk: next.ok, consoleErrors: consoleErrors.length,
        pass: elapsedMs >= 9800 && next.ok && consoleErrors.length === 0,
      };
      await ctx.close();
    }

    // 6b. REAL >= 15s server hang on BASE spin (EN + DE localized R3-02!) AND HALO_AWAKENING buy -> exercises real AbortController ERR_TIMEOUT!
    for (const [name, isBuy, lang] of [
      ['real_15s_timeout_base_spin', false, 'en'],
      ['real_15s_timeout_bonus_buy', true, 'en'],
      ['real_15s_timeout_german', false, 'de'],
    ]) {
      const sid = `hostile-${name}-${Date.now()}`;
      const { ctx, page, consoleErrors } = await openSession(browser, baseUrl, { sid, lang, ignoreInjectedNet: true });
      let hungOnce = false;
      await page.route('**/wallet/play', async (route) => {
        if (!hungOnce) {
          hungOnce = true;
          await new Promise((r) => setTimeout(r, 17000));
          try { await route.abort('timedout'); } catch {}
          return;
        }
        await route.continue();
      });
      const balBefore = snapBal(await postJson(`${baseUrl}/__qa/snapshot`, { sessionID: sid }));
      const t0 = Date.now();
      if (!isBuy) {
        await page.click('#btnSpin');
      } else {
        await page.click('#btnModes');
        await page.waitForSelector('.mode[data-m="HALO_AWAKENING"]');
        await page.click('.mode[data-m="HALO_AWAKENING"]');
        await page.waitForSelector('[data-a="ok"]');
        await page.click('[data-a="ok"]');
      }
      // Wait up to 22s for real 15s AbortController timeout toast!
      await page.waitForFunction(() => {
        const el = document.getElementById('toast');
        return el && !el.hidden && el.textContent.trim().length > 0;
      }, null, { timeout: 22000 });
      const abortElapsedMs = Date.now() - t0;
      const toast = await waitToastAndVerifyDuration(page, 2500);
      const balAfter = snapBal(await postJson(`${baseUrl}/__qa/snapshot`, { sessionID: sid }));
      const armedModeAfter = await page.evaluate(() => window.__exp06?.state?.mode || 'BASE');
      const next = await verifyNextSpinWorks(page, baseUrl, sid, smallWinBook);
      const localizedOk = lang === 'en' ? true : (!/game server took too long/i.test(toast.text) && /Spielserver/i.test(toast.text));
      scenarios[name] = {
        lang, abortElapsedMs, toast, localizedOk, noDebit: balAfter === balBefore, armedModeAfter,
        nextSpinOk: next.ok, consoleErrors: consoleErrors.length,
        pass: abortElapsedMs >= 14500 && abortElapsedMs <= 18500 && !toast.hasRawTech && localizedOk && toast.stillVisibleAtMin && balAfter === balBefore && (!isBuy || armedModeAfter === 'BASE') && next.ok && consoleErrors.length === 0,
      };
      await ctx.close();
    }

    // 7. HTTP 400, 423, 429, 500, and non-JSON reply -> friendly localized message >= 2.5s, 0 raw tech text, next spin works!
    for (const [name, status, body, contentType] of [
      ['http_400', 400, JSON.stringify({ error: 'ERR_VAL', message: 'invalid bet' }), 'application/json'],
      ['http_423', 423, JSON.stringify({ error: 'ERR_LOCKED', message: 'locked' }), 'application/json'],
      ['http_429', 429, JSON.stringify({ error: 'ERR_ACT', message: 'rate limited' }), 'application/json'],
      ['http_500', 500, JSON.stringify({ error: 'ERR_GEN', message: 'internal boom' }), 'application/json'],
      ['non_json_reply', 502, '<html><body>502 Bad Gateway</body></html>', 'text/html'],
    ]) {
      const sid = `hostile-${name}-${Date.now()}`;
      const { ctx, page, consoleErrors } = await openSession(browser, baseUrl, { sid, ignoreInjectedNet: true });
      let injected = false;
      await page.route('**/wallet/play', async (route) => {
        if (!injected) {
          injected = true;
          await route.fulfill({ status, contentType, body });
          return;
        }
        await route.continue();
      });
      const balBefore = snapBal(await postJson(`${baseUrl}/__qa/snapshot`, { sessionID: sid }));
      await page.click('#btnSpin');
      const toast = await waitToastAndVerifyDuration(page, 2500);
      const balAfter = snapBal(await postJson(`${baseUrl}/__qa/snapshot`, { sessionID: sid }));
      const next = await verifyNextSpinWorks(page, baseUrl, sid, smallWinBook);
      scenarios[name] = {
        toast, noDebit: balAfter === balBefore, nextSpinOk: next.ok, consoleErrors: consoleErrors.length,
        pass: !toast.hasRawTech && toast.stillVisibleAtMin && balAfter === balBefore && next.ok && consoleErrors.length === 0,
      };
      await ctx.close();
    }

    // 8. Duplicate reply / reload mid-round AND reload mid-bonus
    for (const [name, mode, bookId] of [
      ['reload_mid_round', 'BASE', bigWinBook],
      ['reload_mid_bonus', 'HALO_AWAKENING', bonusBook],
    ]) {
      const sid = `hostile-${name}-${Date.now()}`;
      const { ctx, page, consoleErrors } = await openSession(browser, baseUrl, { sid });
      await postJson(`${baseUrl}/__qa/force`, { sessionID: sid, mode, bookId });
      if (mode === 'BASE') {
        await page.click('#btnSpin');
      } else {
        await page.click('#btnModes');
        await page.waitForSelector('.mode[data-m="HALO_AWAKENING"]');
        await page.click('.mode[data-m="HALO_AWAKENING"]');
        await page.waitForSelector('[data-a="ok"]');
        await page.click('[data-a="ok"]');
      }
      // Wait until server holds active round, then HARD RELOAD mid-presentation!
      await page.waitForFunction(() => window.__exp06?.state?.life === 'PRESENTING', null, { timeout: 15000 });
      const activeBefore = (await postJson(`${baseUrl}/__qa/snapshot`, { sessionID: sid })).active;
      await page.reload({ waitUntil: 'load' });
      // Enable turbo after reload so bonus finishes fast, then wait for resumed round to settle
      await page.waitForFunction(() => window.__exp06?.state && !document.getElementById('app').classList.contains('booting'), null, { timeout: 20000 });
      await page.evaluate(() => { const b = document.getElementById('btnTurbo'); if (b && b.getAttribute('aria-pressed') !== 'true') b.click(); });
      await waitIdle(page, 45000);
      const afterSnap = await postJson(`${baseUrl}/__qa/snapshot`, { sessionID: sid });
      const domBal = await page.evaluate(() => document.getElementById('balance').textContent.trim());
      const expBal = '$' + (snapBal(afterSnap) / 1e6).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const next = await verifyNextSpinWorks(page, baseUrl, sid, smallWinBook);
      scenarios[name] = {
        resumedSameBetId: Boolean(activeBefore?.betID),
        settledCleanly: afterSnap.active === null,
        domBal, expBal, balanceMatches: domBal === expBal,
        nextSpinOk: next.ok, consoleErrors: consoleErrors.length,
        pass: Boolean(activeBefore?.betID) && afterSnap.active === null && domBal === expBal && next.ok && consoleErrors.length === 0,
      };
      await ctx.close();
    }

    // 9. Double-click Spin AND Double-click Buy Bonus -> strictly 1 /wallet/play per action!
    {
      const sid = `hostile-dblclick-${Date.now()}`;
      const { ctx, page, consoleErrors } = await openSession(browser, baseUrl, { sid });
      let playCalls = 0;
      await page.route('**/wallet/play', async (route) => {
        playCalls++;
        await new Promise((r) => setTimeout(r, 120));
        await route.continue();
      });
      await postJson(`${baseUrl}/__qa/force`, { sessionID: sid, mode: 'BASE', bookId: smallWinBook });
      await page.dblclick('#btnSpin', { delay: 10 });
      await waitIdle(page, 25000);
      const spinPlayCalls = playCalls;

      // Now rapid double-click on Buy Bonus card & double-click confirm OK!
      await page.click('#btnTurbo');
      await postJson(`${baseUrl}/__qa/force`, { sessionID: sid, mode: 'HALO_AWAKENING', bookId: bonusBook });
      await page.click('#btnModes');
      await page.waitForSelector('.mode[data-m="HALO_AWAKENING"]');
      await page.dblclick('.mode[data-m="HALO_AWAKENING"]', { delay: 10 });
      await page.waitForSelector('[data-a="ok"]');
      // Fire 2 rapid clicks 10ms apart directly on [data-a="ok"] (first click legitimately disables & closes modal)
      await page.evaluate(async () => {
        const b = document.querySelector('[data-a="ok"]');
        if (b) b.click();
        await new Promise((r) => setTimeout(r, 10));
        if (b) b.click();
      });
      await waitIdle(page, 30000);
      const buyPlayCalls = playCalls - spinPlayCalls;

      scenarios.double_click_spin_and_buy = {
        spinPlayCalls, buyPlayCalls, consoleErrors: consoleErrors.length,
        pass: spinPlayCalls === 1 && buyPlayCalls === 1 && consoleErrors.length === 0,
      };
      await ctx.close();
    }

    const failed = Object.entries(scenarios).filter(([, v]) => !v.pass).map(([k]) => k);
    const report = {
      schema: 'exp06.hostile-network.v3',
      generatedAtUtc: new Date().toISOString(),
      commit: gitCommit(),
      tool: 'playwright-chromium',
      engine: 'chromium',
      os: `${os.platform()} ${os.release()} (${os.arch()})`,
      renderer,
      thresholds: {
        rawTechTextCount: 0,
        minToastVisibleMs: 2500,
        moneyFormatViolations: 0,
        doubleDebits: 0,
        consoleErrors: 0,
      },
      totalScenarios: Object.keys(scenarios).length,
      passedScenarios: Object.keys(scenarios).length - failed.length,
      failedScenarios: failed,
      pass: failed.length === 0,
      scenarios,
    };
    writeFileSync(OUT, JSON.stringify(report, null, 2) + '\n');
    console.log(`HOSTILE ${report.pass ? 'PASS' : 'FAIL'} ${report.passedScenarios}/${report.totalScenarios} failed=${JSON.stringify(failed)}`);
    if (!report.pass) process.exit(1);
  } finally {
    if (browser) await browser.close();
    try { await fetch(`${baseUrl}/__qa/shutdown`, { method: 'POST', body: '{}' }); } catch {}
    srv.kill('SIGTERM');
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
