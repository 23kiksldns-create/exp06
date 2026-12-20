// Board renderer: 5x5 cells + chest row. Animations via Web Animations API.
// Visual only — it replays recorded events, it never decides outcomes.
// PROVENANCE: adapted from Zcode OPUS-5.5.4 packages/presentation/src/board.js.
// EXP06 change: painted raster art ONLY (skin.assets.symbols / chests are required);
// the procedural SVG symbol fallback was removed so no code-drawn art can ship.
import { CANON as SYMBOL_ORDER } from './skin.js';

const LET = 'abcdefghi';
const url = (p) => `url("${p}")`;

export class Clock {
  constructor() { this.speed = 1; this._skip = false; this._reduced = false; this.interrupts = new Set(); }
  get skip() { return this._skip; }
  set skip(v) { this._skip = !!v; if (this._skip) this._interrupt(false); }
  get reduced() { return this._reduced; }
  set reduced(v) { this._reduced = !!v; if (this._reduced) this._interrupt(true); }
  _interrupt(reducedOnly) {
    for (const entry of [...this.interrupts]) if (!reducedOnly || entry.quick) entry.fn();
  }
  onInterrupt(fn, { quick = false } = {}) {
    const entry = { fn, quick }; this.interrupts.add(entry);
    return () => this.interrupts.delete(entry);
  }
  d(ms) { return this.skip ? 0 : Math.max(0, ms / this.speed) * (this.reduced ? 0.5 : 1); }
  // An active presentation wait can finish on skip (or on reduced motion for a full-screen wipe).
  // Timers and listeners are removed on every exit. The optional promise is a real CSS/WAAPI stage.
  waitFor(promise, ms, { quick = false } = {}) {
    if (this.skip || (quick && this.reduced) || ms <= 0) return Promise.resolve();
    return new Promise((resolve) => {
      let timer, unsubscribe;
      const done = () => { clearTimeout(timer); unsubscribe?.(); resolve(); };
      unsubscribe = this.onInterrupt(done, { quick });
      timer = setTimeout(done, ms);
      if (promise) Promise.resolve(promise).then(done, done);
    });
  }
  wait(ms) { return this.waitFor(null, this.d(ms)); }
}

export class Board {
  constructor(root, vaultRoot, clock, fx) {
    this.root = root; this.vaultRoot = vaultRoot; this.clock = clock; this.fx = fx;
    this.cw = 76; this.ch = 68; this.grid = []; this.images = []; this.vaults = []; this.vaultGen = 0; this._landTimers = []; this.motion = { dropMs: 240, stagger: 28, clusterMs: 200, refillMs: 200 };
  }
  _clearLandTimers() {
    while (this._landTimers.length) clearTimeout(this._landTimers.pop());
  }
  _cancelAnims(list) {
    for (const a of list || []) { try { a.cancel(); } catch {} }
  }
  _track(target, a) {
    if (!target || !a) return a;
    if (!target._anims) target._anims = [];
    target._anims.push(a);
    return a;
  }
  _cancelOwned(target) {
    if (!target || !target._anims || !target._anims.length) return;
    const list = target._anims;
    target._anims = [];
    this._cancelAnims(list);
  }
  _cancelVaultAnim(v) {
    if (!v) return;
    this._cancelOwned(v);
  }
  setSkin(skin) {
    const a = skin.assets || {};
    const raster = a.symbols || {};
    const missing = SYMBOL_ORDER.filter((k) => !raster[k]);
    if (!a.chestClosed) missing.push('chestClosed');
    if (!a.chestOpen) missing.push('chestOpen');
    if (missing.length) throw new Error('skin is missing painted assets: ' + missing.join(', '));
    this.images = SYMBOL_ORDER.map((k) => url(raster[k]));
    this.names = SYMBOL_ORDER.map((k) => skin.symbols[k]);
    this.vaultImg = [url(a.chestClosed), url(a.chestOpen)];
    this.motion = { ...this.motion, ...(skin.motion || {}) };
    for (const col of this.grid) for (const c of col) if (c) this._paint(c);
    this._buildVaults();
  }
  setCellSize(w, h = w) {
    this.cw = w; this.ch = h;
    this.root.style.width = w * 5 + 'px'; this.root.style.height = h * 5 + 'px';
    // inset:0 + explicit px size: center inside boardStage so rounding never clips a cell
    this.root.style.left = '50%'; this.root.style.top = '50%'; this.root.style.right = 'auto'; this.root.style.bottom = 'auto';
    this.root.style.transform = 'translate(-50%, -50%)';
    this.root.style.setProperty('--cw', w + 'px'); this.root.style.setProperty('--ch', h + 'px');
    for (let c = 0; c < this.grid.length; c++) for (let r = 0; r < 5; r++) { const x = this.grid[c][r]; if (x) { x.el.style.width = w + 'px'; x.el.style.height = h + 'px'; this._place(x, c, r); } }
    // vaults keep grid 1fr width; height follows the vault row's own box
    const vh = Math.round(this.vaultRoot.getBoundingClientRect().height) || Math.round(h * 0.92);
    for (const v of this.vaults) { v.el.style.width = ''; v.el.style.height = vh + 'px'; }
  }
  _paint(c) {
    if (this.spine) {
      const part = document.createElement('span');
      part.className='symbol-attachment';
      part.style.backgroundImage=this.images[c.sym];c.el.replaceChildren(part);
      if (c.sym===8 || c.sym===7) this.spine.symbol(c,'static');
    } else c.el.style.backgroundImage = this.images[c.sym];
    c.el.setAttribute('aria-label', this.names[c.sym]);
    c.el.dataset.sym = SYMBOL_ORDER[c.sym];
    c.el.classList.toggle('hi', c.sym >= 5 && c.sym <= 7);
    c.el.classList.toggle('halo', c.sym === 8);
  }
  _place(c, col, row) { c.el.style.transform = `translate(${col * this.cw}px, ${row * this.ch}px)`; c.col = col; c.row = row; }
  _make(sym, col, row, parent = this.root) {
    const el = document.createElement('div'); el.className = 'sym'; el.setAttribute('role', 'img');
    el.style.width = this.cw + 'px'; el.style.height = this.ch + 'px';
    const c = { el, sym, col, row, _anims: [] }; this._paint(c); this._place(c, col, row); parent.appendChild(el); return c;
  }
  _buildVaults() {
    this.vaultRoot.innerHTML = ''; this.vaults = [];
    for (let i = 0; i < 5; i++) {
      const el = document.createElement('div'); el.className = 'vault'; el.style.height = Math.round(this.ch * 0.92) + 'px';
      el.innerHTML = `<div class="pips">${'<i></i>'.repeat(5)}</div><div class="vimg"></div><div class="vkey"></div><div class="vmult"></div>`;
      el.querySelector('.vimg').style.backgroundImage = this.vaultImg[0];
      this.vaultRoot.appendChild(el);
      this.vaults.push({ el, pips: [...el.querySelectorAll('.pips i')], mult: el.querySelector('.vmult'), key: el.querySelector('.vkey'), img: el.querySelector('.vimg'), _anims: [] });
    }
  }
  resetVaults(rule = 'ALL5') {
    this.vaultGen++;
    this.rule = rule;
    this.spine?.resetVaults(rule,this.vaults);
    this.setBoardMood({ winGlow: false, escalate: false, anticipate: false });
    for (const v of this.vaults) {
      this._cancelVaultAnim(v);
      v.el.classList.remove('open', 'ready', 'keyed', 'dim'); v.mult.textContent = ''; v.key.textContent = ''; v.img.style.backgroundImage = this.vaultImg[0];
      v.pips.forEach((p, r) => { p.className = rule === 'MID3' && (r === 0 || r === 4) ? 'off' : ''; });
    }
  }
  cancelVaults() {
    this.vaultGen++;
    for (const v of this.vaults) {
      this._cancelVaultAnim(v);
      if (!v.el.classList.contains('open')) {
        v.el.classList.remove('dim');
        v.img.style.backgroundImage = this.vaultImg[0];
        v.mult.textContent = '';
      }
    }
  }
  hydrateVaults(states = []) {
    this.vaultGen++;
    for (let i = 0; i < this.vaults.length; i++) {
      const v = this.vaults[i], st = states[i];
      this._cancelVaultAnim(v);
      if (!st) continue;
      v.el.classList.toggle('open', !!st.open);
      v.el.classList.toggle('dim', !!st.open && st.applied === false);
      v.el.classList.toggle('keyed', st.minKey != null);
      v.key.textContent = st.minKey != null ? '≥' + st.minKey + '×' : '';
      v.img.style.backgroundImage = st.open ? this.vaultImg[1] : this.vaultImg[0];
      v.mult.textContent = st.open && st.mult != null ? '×' + st.mult : '';
    }
  }
  setMasks(masks) {
    masks.forEach((m, c) => {
      const v = this.vaults[c]; if (!v) return;
      v.pips.forEach((p,r)=>{
        const lit=!!(m & (1<<r));
        if(lit&&!p.classList.contains('lit'))this.spine?.controls?.activateKey(c,r,{silent:this.clock.skip});
        p.classList.toggle('lit',lit);
      });
      const ready = this.rule === 'MID3' ? (m & 14) === 14 : m === 31;
      if (ready && !v.el.classList.contains('ready')) { v.el.classList.add('ready'); this.fx && this.fx.sfx('key'); this.fx && this.fx.burst(v.el, 10); }
    });
  }
  nearVaultReady(masks = []) {
    if (this.rule === 'MID3') return masks.some((m) => ((m >> 1) & 1) + ((m >> 2) & 1) + ((m >> 3) & 1) === 2);
    return masks.some((m) => ((m & 1) + ((m >> 1) & 1) + ((m >> 2) & 1) + ((m >> 3) & 1) + ((m >> 4) & 1)) === 4);
  }
  haloCount() {
    let n = 0;
    for (const col of this.grid) for (const c of col) if (c && c.sym === 8) n++;
    return n;
  }
  setBoardMood({ winGlow, escalate, anticipate } = {}) {
    if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
    const bb = document.getElementById('boardBack');
    const app = document.getElementById('app');
    if (bb) {
      if (winGlow !== undefined) bb.classList.toggle('win-glow', !!winGlow);
      if (escalate !== undefined) bb.classList.toggle('escalate', !!escalate);
    }
    if (anticipate !== undefined) this.spine?.anticipate(anticipate);
    if (app && anticipate !== undefined) app.classList.toggle('anticipate', !!anticipate);
  }
  pulseIdleHighSymbol() {
    const hi = this.grid.flat().filter((c) => c && c.sym >= 5);
    if (!hi.length) return;
    const pick = hi[Math.floor(Math.random() * hi.length)];
    if (pick.el.animate) {
      pick.el.animate([{ opacity: 1, scale: 1 }, { opacity: 0.84, scale: 1.09, offset: 0.35 }, { opacity: 1, scale: 1 }], { duration: 680, easing: 'ease-out' });
    }
  }
  setKey(col, min) { const v = this.vaults[col]; if (!v) return; v.el.classList.add('keyed'); v.key.textContent = '≥' + min + '×'; }
  async openVault(col, mult, applied) {
    const v = this.vaults[col]; if (!v) return;
    const gen = this.vaultGen;
    this.spine?.controls?.openChest(col,mult);
    this._cancelVaultAnim(v);
    if (this.clock.skip || this.clock.reduced) {
      v.img.style.backgroundImage = this.vaultImg[1];
      v.el.classList.add('open'); if (!applied) v.el.classList.add('dim');
      v.mult.textContent = '×' + mult;
      if (!this.clock.skip) this.fx && this.fx.sfx('vaultOpen');
      return;
    }
    this.fx && this.fx.sfx('vault');
    const dur = this.clock.d(480);
    if (this.spine) await this.clock.wait(480);
    else if (v.img.animate) {
      const a = this._track(v, v.img.animate([
        { offset: 0, transform: 'translateY(0) rotate(0deg) scale(1)', easing: 'cubic-bezier(.42,0,.58,1)' },
        { offset: 0.14, transform: 'translateY(-3%) rotate(-3deg) scale(1.04, 0.97)', easing: 'cubic-bezier(.4,0,.2,1)' },
        { offset: 0.34, transform: 'translateY(4%) rotate(-6deg) scale(1.06, 0.91)', easing: 'cubic-bezier(.16,1,.3,1)' },
        { offset: 0.62, transform: 'translateY(-8%) rotate(5deg) scale(0.95, 1.12)', easing: 'cubic-bezier(.22,1,.36,1)' },
        { offset: 0.84, transform: 'translateY(2%) rotate(-2deg) scale(1.03, 0.98)', easing: 'cubic-bezier(.25,.9,.4,1)' },
        { offset: 1, transform: 'translateY(0) rotate(0deg) scale(1)' },
      ], { duration: dur, fill: 'none' }));
      await a.finished.catch(() => {});
    } else if (dur > 0) {
      await this.clock.wait(480);
    }
    if (gen !== this.vaultGen) return;
    v.img.style.backgroundImage = this.vaultImg[1];
    v.el.classList.add('open'); if (!applied) v.el.classList.add('dim');
    v.mult.textContent = '×' + mult;
    this.fx && this.fx.sfx('vaultOpen'); this.fx && this.fx.burst(v.el, applied ? 16 : 4, 'vault');
    if (v.mult.animate) {
      this._track(v, v.mult.animate([{ transform: 'scale(.2)', opacity: 0 }, { transform: 'scale(1.32)', opacity: 1 }, { transform: 'scale(1)', opacity: 1 }], { duration: this.clock.d(320), easing: 'cubic-bezier(.2,1.4,.4,1)' }));
    }
    await this.clock.wait(360);
    if (gen !== this.vaultGen) return;
  }
  clearInstant() {
    this._clearLandTimers();
    for (const col of this.grid) for (const c of col) if (c) this._cancelOwned(c);
    this.root.innerHTML = ''; this.grid = [];
  }
  showBoardInstant(str) {
    this.clearInstant();
    const frag = typeof document !== 'undefined' && typeof document.createDocumentFragment === 'function' ? document.createDocumentFragment() : null;
    const parent = frag || this.root;
    for (let c = 0; c < 5; c++) { const col = []; for (let r = 0; r < 5; r++) col.push(this._make(LET.indexOf(str[c * 5 + r]), c, r, parent)); this.grid.push(col); }
    if (frag) this.root.appendChild(frag);
  }
  async reveal(str) {
    this.spine?.spin();
    this._clearLandTimers();
    if (this.clock.skip) {
      this.showBoardInstant(str);
      return;
    }
    const { dropMs, stagger } = this.motion; const old = this.grid.flat().filter(Boolean);
    const outs = old.map((c) => this._track(c, c.el.animate([{ transform: c.el.style.transform, opacity: 1 }, { transform: `translate(${c.col * this.cw}px, ${(c.row + 6) * this.ch}px)`, opacity: 0 }], { duration: this.clock.d(dropMs * 0.65), delay: this.clock.d(c.col * stagger * 0.45), easing: 'cubic-bezier(.5,0,.9,.5)', fill: 'forwards' })));
    await Promise.all(outs.map((a) => a.finished.catch(() => {})));
    for (const c of old) this._cancelOwned(c);
    this.root.innerHTML = '';
    this.grid = [];
    const frag = typeof document !== 'undefined' && typeof document.createDocumentFragment === 'function' ? document.createDocumentFragment() : null;
    const parent = frag || this.root;
    const anims = [];
    for (let c = 0; c < 5; c++) {
      const col = [];
      for (let r = 0; r < 5; r++) {
        const cell = this._make(LET.indexOf(str[c * 5 + r]), c, r, parent); col.push(cell);
      }
      this.grid.push(col);
      if (this.fx && !this.clock.skip) {
        const colIdx = c;
        this._landTimers.push(setTimeout(() => this.fx.sfx('land', colIdx), this.clock.d(colIdx * stagger + dropMs * 0.78)));
      }
    }
    if (frag) this.root.appendChild(frag);
    if (!this.clock.skip) {
      for (let c = 0; c < 5; c++) {
        for (let r = 0; r < 5; r++) {
          const cell = this.grid[c][r];
          const delay = this.clock.d(c * stagger + (4 - r) * stagger * 0.3);
          anims.push(this._track(cell, cell.el.animate([{ transform: `translate(${c * this.cw}px, ${(r - 6) * this.ch}px)` }, { transform: `translate(${c * this.cw}px, ${r * this.ch}px)` }], { duration: this.clock.d(dropMs), delay, easing: 'cubic-bezier(.22,1.18,.42,1)', fill: 'backwards' })));
        }
      }
      await Promise.all(anims.map((a) => a.finished.catch(() => {})));
      for (const col of this.grid) for (const cell of col) if (cell) {
        this._cancelOwned(cell); this.spine?.symbol(cell,'land');
      }
    }
    const halos = this.grid.flat().filter((c) => c.sym === 8);
    if (halos.length) {
      this.fx && this.fx.sfx('halo');
      halos.forEach((c) => {
        c.el.classList.add('halo');
        if (!this.clock.skip && !this.clock.reduced) {
          this._track(c, c.el.animate?.([{ transform: c.el.style.transform + ' scale(.82)' }, { transform: c.el.style.transform + ' scale(1.16)' }, { transform: c.el.style.transform }], { duration: this.clock.d(260), easing: 'cubic-bezier(.2,1.4,.4,1)' }));
          this.fx?.burst?.(c.el, 10, 'halo');
        }
      });
    }
  }
  async showWin(clusters) {
    const cells = [];
    for (const k of clusters) for (const idx of k.cells) { const c = this.grid[(idx / 5) | 0][idx % 5]; if (c) { c.el.classList.add('win'); cells.push(c); } }
    if (this.clock.skip) return cells;
    this.fx && this.fx.sfx('cluster', clusters[0] ? clusters[0].s : 0);
    if(this.spine){
      for(const cell of cells)this.spine.symbol(cell,'win');
      await this.clock.wait(this.motion.clusterMs);
      return cells;
    }
    const pulse = cells.map((c) => {
      const pk = c.sym >= 5 ? 1.18 : 1.12;
      return this._track(c, c.el.animate([{ scale: 1 }, { scale: pk }, { scale: 1 }], { duration: this.clock.d(this.motion.clusterMs), easing: 'ease-in-out' }));
    });
    await Promise.all(pulse.map((a) => a.finished.catch(() => {})));
    for (const c of cells) this._cancelOwned(c);
    return cells;
  }
  async cascade(clusters, refill, step = 1) {
    const kill = new Set(); for (const k of clusters) for (const idx of k.cells) kill.add(idx);
    const dying = [];
    for (const idx of kill) { const c = this.grid[(idx / 5) | 0][idx % 5]; if (c) dying.push(c); }
    if (this.clock.skip) {
      for (const c of dying) { this._cancelOwned(c); c.el.remove(); }
      const ng = [];
      const frag = typeof document !== 'undefined' && typeof document.createDocumentFragment === 'function' ? document.createDocumentFragment() : null;
      const parent = frag || this.root;
      for (let col = 0; col < 5; col++) {
        const survivors = []; for (let r = 0; r < 5; r++) if (!kill.has(col * 5 + r)) survivors.push(this.grid[col][r]);
        const adds = refill[col] || ''; const holes = adds.length; const ncol = [];
        for (let i = 0; i < holes; i++) ncol.push(this._make(LET.indexOf(adds[i]), col, i, parent));
        survivors.forEach((c, j) => { this._place(c, col, holes + j); ncol.push(c); });
        ng.push(ncol);
      }
      if (frag) this.root.appendChild(frag);
      this.grid = ng;
      for (const col of this.grid) for (const c of col) { c.el.classList.toggle('halo', c.sym === 8); c.el.classList.remove('win'); }
      return;
    }
    this.fx && this.fx.sfx('shatter', step);
    if (this.fx && this.fx.burstAt && this.root.getBoundingClientRect && !this.clock.skip && !this.clock.reduced) {
      const dyingSnap = dying.slice(0, 12).map((c) => [c.col, c.row, c.sym]);
      const emit = () => {
        if (this.clock.skip || this.clock.reduced || !this.root?.getBoundingClientRect) return;
        const rr = this.root.getBoundingClientRect(), base = this.fx._baseRect ? this.fx._baseRect() : { left: 0, top: 0 };
        const ox = rr.left - base.left, oy = rr.top - base.top;
        for (const [col, row, sym] of dyingSnap) this.fx.burstAt(ox + (col + 0.5) * this.cw, oy + (row + 0.5) * this.ch, 4, sym);
      };
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(emit);
      else emit();
    }
    const dies = dying.map((c) => this._track(c, c.el.animate([{ opacity: 1, scale: 1 }, { opacity: 1, scale: 1.18, offset: 0.28 }, { opacity: 0, scale: 0.2 }], { duration: this.clock.d(180), easing: 'ease-in', fill: 'forwards' })));
    await Promise.all(dies.map((a) => a.finished.catch(() => {})));
    for (const c of dying) { this._cancelOwned(c); c.el.remove(); }
    this.fx && this.fx.sfx('refill');
    const anims = [];
    const ng = [];
    const spawned = [];
    const moved = [];
    const added = [];
    const frag = typeof document !== 'undefined' && typeof document.createDocumentFragment === 'function' ? document.createDocumentFragment() : null;
    const parent = frag || this.root;
    for (let col = 0; col < 5; col++) {
      const survivors = []; for (let r = 0; r < 5; r++) if (!kill.has(col * 5 + r)) survivors.push(this.grid[col][r]);
      const adds = refill[col] || ''; const holes = adds.length; const ncol = [];
      for (let i = 0; i < holes; i++) {
        const c = this._make(LET.indexOf(adds[i]), col, i, parent); ncol.push(c);
        if (c.sym === 8) spawned.push(c);
        added.push([c, col, i, holes]);
      }
      survivors.forEach((c, j) => {
        const from = c.el.style.transform; const nr = holes + j; this._place(c, col, nr); ncol.push(c);
        if (from !== c.el.style.transform) moved.push([c, from, col]);
      });
      ng.push(ncol);
    }
    if (frag) this.root.appendChild(frag);
    this.grid = ng;
    if (!this.clock.skip) {
      for (const [c, col, i, holes] of added) {
        anims.push(this._track(c, c.el.animate([{ transform: `translate(${col * this.cw}px, ${(i - holes - 1) * this.ch}px)` }, { transform: `translate(${col * this.cw}px, ${i * this.ch}px)` }], { duration: this.clock.d(this.motion.refillMs), delay: this.clock.d(col * 22), easing: 'cubic-bezier(.22,1.18,.42,1)', fill: 'backwards' })));
      }
      for (const [c, from, col] of moved) {
        anims.push(this._track(c, c.el.animate([{ transform: from }, { transform: c.el.style.transform }], { duration: this.clock.d(this.motion.refillMs), delay: this.clock.d(col * 22), easing: 'cubic-bezier(.22,1.18,.42,1)' })));
      }
      await Promise.all(anims.map((a) => a.finished.catch(() => {})));
      for (const col of this.grid) for (const c of col) if (c) this._cancelOwned(c);
    }
    if (spawned.length && !this.clock.skip) {
      this.fx && this.fx.sfx('halo');
      spawned.forEach((c) => {
        if (!this.clock.reduced) {
          this._track(c, c.el.animate?.([{ transform: c.el.style.transform + ' scale(.85)' }, { transform: c.el.style.transform + ' scale(1.16)' }, { transform: c.el.style.transform }], { duration: this.clock.d(240), easing: 'cubic-bezier(.2,1.4,.4,1)' }));
          this.fx?.burst?.(c.el, 10, 'halo');
        }
      });
    }
    for (const col of this.grid) for (const c of col) { c.el.classList.toggle('halo', c.sym === 8); c.el.classList.remove('win'); }
  }
  boardString() { return this.grid.map((col) => col.map((c) => LET[c.sym]).join('')).join(''); }
}
