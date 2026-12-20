// HUD / overlays / modals. DOM only; amounts formatted from integer micro-units.
import { formatMoney, currencyInfo } from '../runtime/money.js';

const $ = (id) => document.getElementById(id);
// F1 (1.7.0-dev.5): overlay fade-out length at 1x (CSS ovOut .18s ends first); divided by the turbo speed
const OV_OUT_MS = 200;
// Reference 002 total-screen evidence: 0.933s entrance, 2s hold, 0.733s exit.
// The EXP06 art and amounts remain independent.
const WIN_IN_MS = 933, WIN_HOLD_MS = 2000, WIN_OUT_MS = 733;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Fit one-line text into its box (docs/DESIGN-SYSTEM.md "Text fitting"): the CSS size is the design
// size; if a translation / long amount does not fit, the font shrinks (never below 7px) instead of
// being cut with an ellipsis.
export function fitText(el, min = 7) {
  if (!el) return;
  if (el.style.fontSize) el.style.fontSize = '';
  const cw = el.clientWidth;
  if (!cw) return;
  const sw = el.scrollWidth;
  if (sw <= cw + 0.5) return;
  const fs = parseFloat(getComputedStyle(el).fontSize) || 12;
  el.style.fontSize = Math.max(min, Math.floor(fs * (cw / sw) * 0.96 * 10) / 10) + 'px';
}

// Batched rAF fitText: eliminates forced synchronous layout/style thrashing inside clicks & microtasks!
// Coalesces all HUD label writes into a single read-then-write pass right before browser paint.
const _fitQ = new Map();
let _fitRaf = 0;
function flushFitQueue() {
  _fitRaf = 0;
  if (!_fitQ.size) return;
  const items = [..._fitQ.entries()];
  _fitQ.clear();
  // Pass 1: reset only elements that previously shrank
  for (const [el] of items) {
    if (el?.isConnected && el.style.fontSize) el.style.fontSize = '';
  }
  // Pass 2: read all geometry together in ONE layout pass
  const updates = [];
  for (const [el, min] of items) {
    if (!el?.isConnected) continue;
    const cw = el.clientWidth;
    if (!cw) continue;
    const sw = el.scrollWidth;
    if (sw > cw + 0.5) {
      const fs = parseFloat(getComputedStyle(el).fontSize) || 12;
      updates.push([el, Math.max(min, Math.floor(fs * (cw / sw) * 0.96 * 10) / 10) + 'px']);
    }
  }
  // Pass 3: write all shrunk font sizes together
  for (const [el, sz] of updates) el.style.fontSize = sz;
}
export function queueFitText(el, min = 7) {
  if (!el) return;
  if (typeof requestAnimationFrame !== 'function') { fitText(el, min); return; }
  _fitQ.set(el, min);
  if (!_fitRaf) _fitRaf = requestAnimationFrame(flushFitQueue);
}

export class Hud {
  constructor(t) { this.t = t; this.currency = 'USD'; this.baseMicro = 1000000n; this.bannerTimer = null; this._toastTimer = null; this.overlayResolve = null; this._balMicro = null; this._winWire = null; this._numTweens = {}; this._modalGen = 0; this._modalTimer = null; }
  setCurrency(c) { this.currency = c; }
  setBase(micro) { this.baseMicro = BigInt(micro); }
  fmt(micro) { return formatMoney(micro, this.currency); }
  fmtWire(wire) { return this.fmt((this.baseMicro * BigInt(wire)) / 100n); }
  // Quantize intermediate animated frames to exact currency display decimals (e.g. cents for USD, yen for JPY)
  // so no intermediate tick ever flashes extra fractional digits like $12.3456.
  fmtAnimMicro(micro) {
    const dec = currencyInfo(this.currency).dec;
    const unit = 10n ** BigInt(Math.max(0, 6 - dec));
    const v = BigInt(micro);
    return formatMoney((v / unit) * unit, this.currency);
  }
  fmtAnimWire(wire) { return this.fmtAnimMicro((this.baseMicro * BigInt(wire)) / 100n); }
  setText(id, text, sync = false) { const el = $(id); if (!el || el.textContent === text) return; el.textContent = text; if (sync) fitText(el); else queueFitText(el); }
  _cancelTween(id, snap = false) {
    const tw = this._numTweens[id];
    if (!tw) return;
    delete this._numTweens[id];
    if (tw.raf) cancelAnimationFrame(tw.raf);
    if (tw.timer) clearTimeout(tw.timer);
    if (snap && tw.el) tw.el.textContent = tw.target;
    tw.resolve();
  }
  flushMoney() {
    for (const id of Object.keys(this._numTweens)) this._cancelTween(id, true);
  }
  _tweenMoney(id, fromBig, toBig, fmtFn, instant = false, animFmtFn = fmtFn) {
    const el = $(id);
    this._cancelTween(id, false);
    if (!el) return Promise.resolve();
    const target = fmtFn(toBig);
    const reduced = typeof document !== 'undefined' && document.getElementById('app')?.classList?.contains('rm');
    const hidden = typeof document !== 'undefined' && !!document.hidden;
    if (instant || hidden || fromBig == null || fromBig === toBig || reduced || typeof requestAnimationFrame !== 'function') {
      this.setText(id, target);
      return Promise.resolve();
    }
    // Pre-fit ONCE for the final text width (batched into next rAF -> zero synchronous layout thrashing!)
    el.textContent = target;
    queueFitText(el);
    const t0 = performance.now(), dur = 220;
    const diff = Number(toBig - fromBig);
    if (!Number.isFinite(diff) || Math.abs(diff) > 1e14) { el.textContent = target; return Promise.resolve(); }
    return new Promise((resolve) => {
      const tw = { raf: 0, timer: 0, el, target, resolve };
      this._numTweens[id] = tw;
      const done = () => {
        if (this._numTweens[id] !== tw) return;
        delete this._numTweens[id];
        if (tw.raf) cancelAnimationFrame(tw.raf);
        if (tw.timer) clearTimeout(tw.timer);
        el.textContent = target;
        resolve();
      };
      tw.timer = setTimeout(done, dur + 50);
      const step = (now) => {
        if (this._numTweens[id] !== tw) return;
        const k = Math.max(0, Math.min(1, (now - t0) / dur));
        if (k >= 1) { done(); return; }
        const e = 1 - Math.pow(1 - k, 3);
        el.textContent = animFmtFn(fromBig + BigInt(Math.round(diff * e)));
        tw.raf = requestAnimationFrame(step);
      };
      tw.raf = requestAnimationFrame(step);
    });
  }
  setBalance(micro, instant = false) {
    let p = Promise.resolve();
    if (micro == null) {
      this._cancelTween('balance', false);
      this._balMicro = null;
      this.setText('balance', '—');
    } else {
      const next = BigInt(micro), prev = this._balMicro;
      this._balMicro = next;
      p = this._tweenMoney('balance', prev, next, (v) => this.fmt(v), instant, (v) => this.fmtAnimMicro(v));
    }
    if (this.onBalance) this.onBalance(micro);
    return p;
  }
  setBet(micro) { this.setText('bet', this.fmt(micro)); }
  setWin(wire, instant = false) {
    const next = BigInt(wire || 0), prev = this._winWire;
    this._winWire = next;
    if (!wire) {
      this._cancelTween('win', false);
      this.setText('win', this.fmt(0n));
      return Promise.resolve();
    }
    return this._tweenMoney('win', prev, next, (v) => this.fmtWire(v), instant, (v) => this.fmtAnimWire(v));
  }
  // state: 'idle' | 'busy' (icon) | 'auto' | 'text' (label inside the orb); tag: show the cost tag
  setSpin(label, costText, busy, state = busy ? 'busy' : 'idle', tag = false) {
    const b = $('btnSpin');
    b.classList.toggle('busy', !!busy); b.dataset.st = state; b.setAttribute('aria-label', label);
    $('armTag').hidden = !tag;
    const syncFit = state === 'text';
    this.setText('spinLabel', label, syncFit); this.setText('spinCost', costText || '', syncFit);
  }
  refit() { for (const id of ['balance', 'bet', 'win', 'spinLabel', 'spinCost']) queueFitText($(id)); }
  setFs(s) {
    const bar = $('fsBar'), app = $('app');
    if (!s) { bar.hidden = true; this.fs = null; if (app) app.classList.remove('fs-on'); return; }
    this.fs = { ...(this.fs || {}), ...s }; bar.hidden = false; if (app) app.classList.add('fs-on');
    $('fsTitle').textContent = this.fs.title || this.t('freeSpins'); // bonus title: the free-drop variant name
    $('fsCount').textContent = `${this.fs.remaining ?? 0} ${this.t('left')}`;
    $('fsWin').textContent = this.fmtWire(this.fs.win || 0);
    for (const id of ['fsTitle', 'fsCount', 'fsWin']) queueFitText($(id)); // RUN-06: long titles fit the tiny-layout plaque
  }
  banner(text, ms = 1600) {
    const b = $('banner'); b.textContent = text; b.classList.add('on');
    clearTimeout(this.bannerTimer); this.bannerTimer = setTimeout(() => this.clearBanner(), ms);
  }
  // STEP-09 a11y: a faded-out banner (opacity 0) must not linger in the accessibility tree - its text is
  // dropped when the .25s fade ends, unless a newer banner took the element over in the meantime
  clearBanner() {
    clearTimeout(this.bannerTimer); const b = $('banner'); if (!b) return; b.classList.remove('on');
    this.bannerTimer = setTimeout(() => { if (!b.classList.contains('on')) b.textContent = ''; }, 300);
  }
  // stop a running step-win float (WAAPI overrides the takeover's opacity rule): the takeover and slam-stop own the figure
  clearFloat() { if (this._floatAnim) { try { this._floatAnim.cancel(); } catch {} this._floatAnim = null; } }
  floatWin(text) {
    const f = $('floatWin'); if (!f) return;
    this.clearFloat();
    f.textContent = '+' + text;
    if (f.animate) this._floatAnim = f.animate([{ opacity: 0, transform: 'translate(-50%,-30%) scale(.7)' }, { opacity: 1, transform: 'translate(-50%,-60%) scale(1.1)', offset: 0.3 }, { opacity: 0, transform: 'translate(-50%,-110%) scale(1)' }], { duration: 1100, easing: 'ease-out' });
  }
  toast(msg, actions = []) {
    clearTimeout(this._toastTimer);
    this._toastTimer = null;
    const el = $('toast'); el.hidden = false; el.innerHTML = `<span>${esc(msg)}</span>`;
    for (const a of actions) {
      const b = document.createElement('button');
      b.textContent = a.label;
      let clicked = false;
      b.onclick = () => { if (clicked) return; clicked = true; el.hidden = true; clearTimeout(this._toastTimer); a.run(); };
      el.appendChild(b);
    }
    if (!actions.length) this._toastTimer = setTimeout(() => { el.hidden = true; this._toastTimer = null; }, 3500);
  }
  hideToast() { clearTimeout(this._toastTimer); this._toastTimer = null; $('toast').hidden = true; }
  modal(html, bind, cls = '') {
    const m = $('modal');
    this._modalGen++;
    const gen = this._modalGen;
    clearTimeout(this._modalTimer);
    m.classList.remove('closing');
    $('mbody').innerHTML = html; m.hidden = false;
    m.querySelector('.mbox').className = 'mbox' + (cls ? ' ' + cls : '');
    const back = document.activeElement;
    const h = $('mbody').querySelector('h2'); m.setAttribute('aria-label', h ? h.textContent : '');
    let closed = false;
    const finishClose = () => {
      if (gen !== this._modalGen) return;
      m.hidden = true; m.classList.remove('closing'); $('mbody').innerHTML = '';
      if (back && back.isConnected && back.focus) {
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => { if (gen === this._modalGen && m.hidden && back.isConnected) back.focus({ preventScroll: true }); });
        } else back.focus();
      }
    };
    const close = () => {
      if (closed) return; closed = true;
      document.removeEventListener('keydown', onKey);
      m.onclick = null;
      const reduced = typeof document !== 'undefined' && document.getElementById('app')?.classList?.contains('rm');
      if (reduced || m.hidden) { finishClose(); return; }
      m.classList.add('closing');
      this._modalTimer = setTimeout(finishClose, 165);
    };
    // Escape closes; Tab / Shift+Tab stay inside the dialog (focus trap).
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); close(); return; }
      if (e.key !== 'Tab') return;
      const f = [...$('mbody').querySelectorAll('button:not([disabled]),input,select,[tabindex]:not([tabindex="-1"])')].filter((x) => x.offsetParent !== null);
      if (!f.length) return;
      const i = f.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && (i === f.length - 1 || i < 0)) { e.preventDefault(); f[0].focus(); }
    };
    const openedAt = typeof performance !== 'undefined' ? performance.now() : 0;
    document.addEventListener('keydown', onKey);
    m.onclick = (e) => { if (e.target === m && (typeof performance === 'undefined' || performance.now() - openedAt > 250)) close(); };
    bind && bind($('mbody'), close);
    const f = $('mbody').querySelector('[autofocus],button');
    if (f && f.focus) {
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => { if (gen === this._modalGen && !m.hidden && f.isConnected) f.focus({ preventScroll: true }); });
      } else f.focus();
    }
    return close;
  }
  // opts.art: trusted markup built from skin asset paths; opts.desc: plain text (escaped).
  confirm(title, body, okLabel, opts = {}) {
    return new Promise((res) => {
      let settled = false;
      const finish = (val, close) => {
        if (settled) return;
        settled = true;
        close();
        res(val);
      };
      this.modal(`<h2>${esc(title)}</h2>${opts.art ? `<div class="cart" aria-hidden="true">${opts.art}</div>` : ''}${opts.desc ? `<p class="cdesc">${esc(opts.desc)}</p>` : ''}<p class="cbody">${esc(body)}</p><div class="row"><button class="btn" data-a="no">${esc(this.t('cancel'))}</button><button class="btn primary" data-a="ok" autofocus>${esc(okLabel || this.t('confirm'))}</button></div>`, (root, close) => {
        const noBtn = root.querySelector('[data-a=no]'), okBtn = root.querySelector('[data-a=ok]');
        noBtn.onclick = () => { noBtn.disabled = okBtn.disabled = true; finish(false, close); };
        okBtn.onclick = () => { noBtn.disabled = okBtn.disabled = true; finish(true, close); };
        const openedAt = typeof performance !== 'undefined' ? performance.now() : 0;
        const m = $('modal'); const prev = m.onclick; m.onclick = (e) => { if (e.target === m) { if (typeof performance === 'undefined' || performance.now() - openedAt > 250) finish(false, close); } else if (prev) prev(e); };
      }, opts.art || opts.desc ? 'confirm rich' : 'confirm');
    });
  }
  // F1 (1.7.0-dev.5, event-clip QA): the overlay plate (bonus intro, win / total takeover, mystery pick) fades
  // in and out instead of popping within one frame. The fade follows the turbo clock (--spd / clock.speed);
  // skip hides at once; reduced motion keeps the quick opacity fade (no rise). The flow continues at once
  // (no added latency); the fading plate lets clicks through, and an older pending fade-out never hides a
  // newer overlay.
  _ovShow(html, { win = false, clock } = {}) {
    const o = $('overlay'); this.ovGen = (this.ovGen || 0) + 1; clearTimeout(this.ovTimer);
    this.ovInterrupt?.(); this.ovInterrupt = null;
    o.classList.remove('out'); o.classList.remove('win-overlay');
    const app = $('app');
    if (win) { o.classList.add('win-overlay'); app?.classList.add('takeover'); }
    else app?.classList.remove('takeover');
    this.ovSpeed = clock?.speed || 1;
    if (o.style) {
      o.style.backgroundImage = ''; o.style.backgroundColor = '';
      o.style.removeProperty?.('--win-exit-alpha');
      if (win) o.style.setProperty?.('--win-spd', String(this.ovSpeed));
      else o.style.removeProperty?.('--win-spd');
    }
    o.innerHTML = html; o.hidden = false; return o;
  }
  _ovHide(clock, onClose = null) {
    const o = $('overlay'); const gen = this.ovGen; clearTimeout(this.ovTimer); o.onclick = null;
    this.ovInterrupt?.(); this.ovInterrupt = null;
    const win = o.classList.contains('win-overlay');
    const end = () => {
      if (gen !== this.ovGen) return;
      clearTimeout(this.ovTimer); this.ovInterrupt?.(); this.ovInterrupt = null;
      o.hidden = true; o.innerHTML = ''; o.classList.remove('out'); o.classList.remove('win-overlay');
      if (win) $('app')?.classList.remove('takeover');
      if (o.style) { o.style.backgroundImage = ''; o.style.backgroundColor = ''; o.style.removeProperty?.('--win-exit-alpha'); o.style.removeProperty?.('--win-spd'); }
    };
    const leavingIntro=this.spine?.screen?.tier==='bonus';
    const ms = !clock || clock.skip ? 0 : (leavingIntro ? 787 : win && !clock.reduced ? WIN_OUT_MS + 20 : OV_OUT_MS) / (win ? this.ovSpeed : clock.speed || 1);
    if (!ms || o.hidden) { onClose?.(); end(); return; }
    // Read computed style BEFORE onClose mutates overlay text/classes so zero forced style recalc occurs!
    // Preserve the closing dim under a starting cloud wipe. An early win dismissal
    // starts from the actual opacity instead of flashing to full opacity first.
    if (o.style && typeof getComputedStyle === 'function') {
      const cs = getComputedStyle(o); o.style.backgroundImage = cs.backgroundImage; o.style.backgroundColor = cs.backgroundColor;
      if (win) o.style.setProperty?.('--win-exit-alpha', cs.opacity || '1');
    }
    onClose?.();
    o.classList.add('out'); this.ovTimer = setTimeout(end, ms);
    this.ovInterrupt = clock.onInterrupt?.(end);
  }
  // A new round must never inherit an outgoing win takeover.
  clearResult() {
    const o = $('overlay');
    if (o && o.classList.contains('out') && o.classList.contains('win-overlay')) this._ovHide({ skip: true });
  }
  _overlay(html, clock, autoMs, { win = false, onClose } = {}) {
    return new Promise((res) => {
      const o = this._ovShow(html, { win, clock }); let closed = false, tm, unsubscribe;
      const done = () => {
        if (closed) return; closed = true;
        document.removeEventListener('keydown', key); clearTimeout(tm); unsubscribe?.();
        this._ovHide(clock, onClose); res();
      };
      const key = (e) => { if (e.key === ' ' || e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); done(); } };
      o.onclick = done; document.addEventListener('keydown', key);
      unsubscribe = clock.onInterrupt?.(done);
      const active=win&&this.spine?.screen;
      if(active&&!active.total&&!clock.reduced&&!clock.skip){
        // The compound title ends with the original track, even when the
        // renderer falls behind wall time. Click and Skip always interrupt.
        active.done=done;
      }else tm=setTimeout(done,clock.skip?0:clock.d(autoMs));
    });
  }
  // Bonus intro (RUN-06, live-original parity): title, the five open chests, free drops, the chest rule and
  // the continue prompt; over the cloud wipe it sits on a night-violet plaque.
  bonusIntro({ title, spins, rule, minVault }, clock) {
    this.spine?.award('bonus');
    const ruleTxt = rule === 'MID3' ? this.t('vaultRuleMid3') : this.t('vaultRuleAll5');
    const chests = `<div class="ich" aria-hidden="true">${'<i></i>'.repeat(5)}</div>`;
    return this._overlay(`<div class="intro"><div class="intro-plaque" aria-hidden="true"></div><div class="intro-inner"><div class="big">${esc(title)}</div>${chests}<div class="amt">${esc(this.t('bonusIntro', { mode: '', n: spins }).replace(/^:\s*/, ''))}</div><div class="sub">${esc(ruleTxt)}${minVault > 2 ? ' · ' + esc(this.t('minVault', { x: minVault })) : ''}</div><div class="sub tap">${esc(this.t('tapContinue'))}</div></div></div>`, clock, 2600).finally(()=>this.spine?.stopAward());
  }
  async mysteryReveal(branch, options, clock) {
    const o = this._ovShow(`<div><div class="sub">${esc(this.t('mysteryPick'))}</div><div class="big" id="mysName">${esc(options[0])}</div></div>`);
    const name = o.querySelector('#mysName');
    const steps = clock.skip ? 0 : 10;
    for (let i = 0; i < steps; i++) { name.textContent = options[i % options.length]; await clock.wait(90 + i * 22); }
    name.textContent = branch; await clock.wait(900);
    this._ovHide(clock);
  }
  // Win takeover: big (20x) / super (50x, the V28.1 SUPER WIN) / mega (100x) / epic (500x) / max-win tiers and
  // the bonus TOTAL WIN (any size). Pre-measures font size once for the final string so 0 reflows happen per rAF!
  async bigWin(wire, capped, clock, onTick, { total = false } = {}) {
    // Paid free drops can be the only source of Epic and Max. Play the tier
    // and then hold the same amount on Total. Settlement still happens once.
    const celebration=total&&this.spine&&(wire>=2000||capped);
    if(celebration)await this.showPrize(wire,capped,clock,onTick,false,false);
    return this.showPrize(wire,capped,clock,onTick,total,celebration);
  }
  showPrize(wire,capped,clock,onTick,total,freeze) {
    const x = wire / 100;
    const tier = capped ? 'cap' : x >= 500 ? 'epic' : x >= 100 ? 'mega' : x >= 50 ? 'super' : x >= 20 ? 'big' : 'total';
    const title = { cap: 'maxWin', epic: 'epicWin', mega: 'megaWin', super: 'superWin', big: 'bigWin', total: 'totalWin' }[tier];
    const kick = total && tier !== 'total' ? `<div class="kick">${esc(this.t('totalWin'))}</div>` : '';
    this.clearFloat();
    if (clock.skip) return Promise.resolve(); // caller restores the exact recorded HUD value
    const finalStr = this.fmtWire(wire);
    let el, raf = null, closed = false, lastTick = -1;
    const finishCount = () => {
      closed = true;
      if (raf !== null) cancelAnimationFrame(raf);
      raf = null;
      if (el) { el.textContent = finalStr; el.classList.add('done'); }
    };
    // Finish counting before the hold ends. Clicking/Enter/skip cancels the RAF and
    // freezes the exact payout during the exit; the takeover stays until fade end.
    const titles=Object.fromEntries(Object.entries(title).map(([k,key])=>[k,this.t(key)]));
    const duration=this.spine?.award(tier,total,titles);
    const autoMs=total?WIN_IN_MS+WIN_HOLD_MS:duration||3600;
    const p = this._overlay(`<div class="bw t-${tier}${total ? ' fs' : ''}"><div class="bw-crest" aria-hidden="true"></div><div class="bw-emblem" aria-hidden="true"></div><div class="bw-content">${kick}<div class="big">${esc(this.t(title))}</div><div class="amt" id="bwAmt">${esc(finalStr)}</div><div class="sub">${esc(this.t('tapContinue'))}</div></div></div>`, clock, autoMs, { win: true, onClose: () => { this.spine?.stopAward(); finishCount(); } });
    el = $('bwAmt');
    if (clock.reduced||freeze) { if (el) fitText(el); finishCount(); return p; }
    if (el) el.textContent = this.fmtAnimWire(0);
    let fitted = false;
    const dur = clock.d(total ? WIN_IN_MS : Math.max(900,autoMs-350)), t0 = performance.now();
    const step = (now) => {
      raf = null;
      if (closed || !el?.isConnected) return;
      if (clock.skip || clock.reduced) { finishCount(); return; }
      if (!fitted) { fitted = true; el.textContent = finalStr; fitText(el); }
      const elapsed=!total&&this.spine?.screen ? this.spine.views.screens.state.tracks[0].trackTime*1000/clock.speed : now-t0;
      const k = dur ? Math.min(1, Math.max(0, elapsed / dur)) : 1, e = 1 - Math.pow(1 - k, 3);
      if (k >= 1) { finishCount(); return; }
      el.textContent = this.fmtAnimWire(Math.floor(wire * e));
      const tick = Math.floor((now - t0) / 95);
      if (onTick && tick !== lastTick) { lastTick = tick; onTick(e); }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return p;
  }
}
export { esc };
