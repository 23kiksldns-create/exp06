// Lightweight canvas particle FX (VFX only).
// PROVENANCE: adapted from Zcode OPUS-5.5.4 packages/presentation/src/fx.js.
// EXP06 v2: diverse event-specific VFX shapes (stars, gem shards, hearts, feathers, gold coins,
// expanding shockwave rings) and zero forced layout reflows.
const SYM_FX = [
  { shape: 'diamond', cols: ['#7ff6c4', '#c9ffe8', '#ffffff'] }, // GREEN_GEM
  { shape: 'diamond', cols: ['#7fd7ff', '#d6f4ff', '#ffffff'] }, // BLUE_GEM
  { shape: 'star',    cols: ['#d6a6ff', '#f3dcff', '#ffffff'] }, // PURPLE_GEM
  { shape: 'heart',   cols: ['#ff8fb8', '#ffd6e6', '#ffffff'] }, // HEART
  { shape: 'feather', cols: ['#fff6df', '#ffe6b8', '#ffffff'] }, // SCROLL_FEATHER
  { shape: 'star',    cols: ['#d9799f', '#ffd2e4', '#ffe7a3'] }, // CHALICE
  { shape: 'heart',   cols: ['#ff9dc2', '#ffe7a3', '#ffffff'] }, // HARP
  { shape: 'feather', cols: ['#ffe08a', '#ffb8d2', '#ffffff'] }, // WAND
  { shape: 'star',    cols: ['#fff3a6', '#ffe08a', '#ffffff'] }, // HALO
];

export class Fx {
  constructor(canvas, audio, clock) {
    this.cv = canvas; this.ctx = canvas.getContext('2d'); this.audio = audio; this.clock = clock;
    this.parts = []; this.running = false; this.hidden = false; this._raf = 0; this.baseRect = null;
    this.colors = ['#ffe7a8', '#7ff3ff', '#ffffff']; this.last = 0; this.frames = []; this._loop = this._loop.bind(this);
  }
  setColors(p) { this.colors = [p.lantern, p.scatter, '#ffffff', p.accent]; }
  setHidden(v) {
    this.hidden = !!v;
    if (this.hidden) {
      if (this._raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this._raf);
      this._raf = 0; this.running = false;
    } else if (this.parts.length && !this.clock.reduced) {
      this.start();
    }
  }
  resize(w, h, dpr) {
    const sc = dpr || 1;
    this.w = w; this.h = h; this.dpr = sc;
    this.cv.width = Math.max(1, Math.round(w * sc)); this.cv.height = Math.max(1, Math.round(h * sc));
    this.cv.style.width = w + 'px'; this.cv.style.height = h + 'px';
    this.baseRect = this.cv.getBoundingClientRect ? this.cv.getBoundingClientRect() : { left: 0, top: 0 };
  }
  _baseRect() {
    if (!this.baseRect && this.cv && this.cv.getBoundingClientRect) this.baseRect = this.cv.getBoundingClientRect();
    return this.baseRect || { left: 0, top: 0 };
  }
  sfx(n, a) { if (!this.clock.skip) this.audio && this.audio.sfxPlay(n, a); }
  shockwave(x, y, { color = '#ffe7a3', maxR = 130, life = 0.55, width = 3.2 } = {}) {
    if (this.clock.reduced || this.clock.skip || this.hidden) return;
    this.parts.push({ ring: true, x, y, r0: 10, r1: maxR, life, age: 0, c: color, w: width });
    this.start();
  }
  shockwaveEl(el, opts) {
    if (this.clock.reduced || this.clock.skip || this.hidden || !el || !el.getBoundingClientRect) return;
    const emit = () => {
      if (this.clock.reduced || this.clock.skip || this.hidden || !el.isConnected) return;
      const r = el.getBoundingClientRect(), base = this._baseRect();
      this.shockwave(r.left - base.left + r.width / 2, r.top - base.top + r.height / 2, opts);
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(emit);
    else emit();
  }
  burstAt(x, y, n = 8, kind = null) {
    if (this.clock.reduced || this.clock.skip || this.hidden) return;
    const spec = typeof kind === 'number' && SYM_FX[kind]
      ? SYM_FX[kind]
      : kind === 'vault' ? { shape: 'heart', cols: ['#ffe7a3', '#ff9ec2', '#ffffff'] }
      : kind === 'halo' ? { shape: 'star', cols: ['#fff7cc', '#ffe08a', '#ffffff'] }
      : kind === 'bonus' ? { shape: 'feather', cols: ['#ffd6ec', '#ffe7a3', '#c8a6ff'] }
      : { shape: 'star', cols: this.colors };
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = 45 + Math.random() * 175;
      this.parts.push({
        x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 65,
        life: 0.52 + Math.random() * 0.44, age: 0,
        size: 2.2 + Math.random() * 3.4,
        rot: Math.random() * 6.283, vr: (Math.random() - 0.5) * 6,
        shape: spec.shape, c: spec.cols[i % spec.cols.length]
      });
    }
    if (kind === 'halo' || kind === 'vault' || kind === 'bonus') {
      this.shockwave(x, y, {
        color: kind === 'bonus' ? '#f0a6d4' : '#ffe7a3',
        maxR: kind === 'bonus' ? 175 : 88,
        life: kind === 'bonus' ? 0.65 : 0.42
      });
    }
    if (this.parts.length > 520) this.parts.splice(0, this.parts.length - 520);
    this.start();
  }
  burst(el, n = 8, kind = null) {
    if (this.clock.reduced || this.clock.skip || this.hidden || !el || !el.getBoundingClientRect) return;
    const emit = () => {
      if (this.clock.reduced || this.clock.skip || this.hidden || (el.isConnected === false)) return;
      const r = el.getBoundingClientRect(), base = this._baseRect();
      this.burstAt(r.left - base.left + r.width / 2, r.top - base.top + r.height / 2, n, kind);
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(emit);
    else emit();
  }
  fly(fromEl, toEl, n = 10) {
    if (this.clock.reduced || this.clock.skip || this.hidden) return;
    if (!fromEl?.getBoundingClientRect || !toEl?.getBoundingClientRect) return;
    const emit = () => {
      if (this.clock.reduced || this.clock.skip || this.hidden) return;
      if (fromEl.isConnected === false || toEl.isConnected === false) return;
      const fr = fromEl.getBoundingClientRect(), tr = toEl.getBoundingClientRect(), base = this._baseRect();
      if (!fr.width || !tr.width) return;
      const x0 = fr.left - base.left + fr.width * 0.5, y0 = fr.top - base.top + fr.height * 0.4;
      const x1 = tr.left - base.left + tr.width * 0.5, y1 = tr.top - base.top + tr.height * 0.5;
      const dur = Math.max(0.18, this.clock.d(420) / 1000);
      const cx = (x0 + x1) * 0.5 + (x0 < x1 ? -30 : 30), cy = Math.min(y0, y1) - 65;
      for (let i = 0; i < n; i++) {
        const j = (i / Math.max(1, n - 1) - 0.5) * 14;
        this.parts.push({
          fly: true, x0: x0 + j, y0: y0 + j * 0.4, cx: cx + j * 2, cy: cy - Math.abs(j), x1, y1,
          x: x0, y: y0, life: dur, age: -i * 0.018, size: 2.6 + (i % 3) * 0.9, c: i % 2 ? '#ffe7a3' : '#fff6e9',
          onHit: i === 0 ? () => {
            if (toEl.animate) toEl.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.18)' }, { transform: 'scale(1)' }], { duration: 300, easing: 'cubic-bezier(.2,1.4,.4,1)' });
          } : null
        });
      }
      this.start();
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(emit);
    else emit();
  }
  rain(n = 60, tier = 'big') {
    if (this.clock.reduced || this.clock.skip || this.hidden) return;
    const w = this.cv.width / (this.dpr || 1), h = this.cv.height / (this.dpr || 1);
    const palette = tier === 'cap' || tier === 'epic'
      ? ['#fff6cc', '#ffe08a', '#f7a6d2', '#a8e8ff']
      : tier === 'mega' ? ['#ffe7a3', '#ffb6d8', '#fff6e9'] : this.colors;
    const shapes = tier === 'cap' || tier === 'epic' || tier === 'mega'
      ? ['coin', 'star', 'heart', 'coin', 'feather']
      : ['coin', 'star', 'diamond'];
    for (let i = 0; i < n; i++) {
      this.parts.push({
        x: Math.random() * w, y: -12 - Math.random() * 220,
        vx: (Math.random() - 0.5) * 44, vy: 95 + Math.random() * 145,
        life: 2.8 + Math.random() * 0.8, age: 0,
        size: 3.4 + Math.random() * 4.2,
        rot: Math.random() * 6.283, vr: (Math.random() - 0.5) * 5.2,
        shape: shapes[i % shapes.length],
        c: palette[i % palette.length], g: 48
      });
    }
    if (tier === 'mega' || tier === 'epic' || tier === 'cap') {
      this.shockwave(w * 0.5, h * 0.46, { color: tier === 'cap' ? '#ffd6ec' : '#ffe7a3', maxR: Math.min(w, h) * 0.45, life: 0.72, width: 4.5 });
    }
    if (this.parts.length > 520) this.parts.splice(0, this.parts.length - 520);
    this.start();
  }
  start() { if (!this.running && !this.hidden) { this.running = true; this.last = performance.now(); this._raf = requestAnimationFrame(this._loop); } }
  _drawShape(ctx, p, s) {
    const sh = p.shape;
    if (sh === 'star') {
      ctx.beginPath();
      ctx.moveTo(0, -s * 1.65); ctx.lineTo(s * 0.42, -s * 0.42);
      ctx.lineTo(s * 1.65, 0); ctx.lineTo(s * 0.42, s * 0.42);
      ctx.lineTo(0, s * 1.65); ctx.lineTo(-s * 0.42, s * 0.42);
      ctx.lineTo(-s * 1.65, 0); ctx.lineTo(-s * 0.42, -s * 0.42);
      ctx.closePath(); ctx.fill();
    } else if (sh === 'diamond') {
      ctx.beginPath();
      ctx.moveTo(0, -s * 1.35); ctx.lineTo(s * 0.85, 0); ctx.lineTo(0, s * 1.35); ctx.lineTo(-s * 0.85, 0);
      ctx.closePath(); ctx.fill();
    } else if (sh === 'heart') {
      ctx.beginPath();
      ctx.moveTo(0, s * 0.9);
      ctx.bezierCurveTo(-s * 1.3, s * 0.1, -s * 1.25, -s * 1.05, 0, -s * 0.35);
      ctx.bezierCurveTo(s * 1.25, -s * 1.05, s * 1.3, s * 0.1, 0, s * 0.9);
      ctx.fill();
    } else if (sh === 'feather') {
      ctx.beginPath(); ctx.ellipse(0, 0, s * 1.7, s * 0.48, 0, 0, 6.283); ctx.fill();
    } else if (sh === 'coin') {
      const spin = Math.max(0.24, Math.abs(Math.cos(p.rot * 1.6)));
      ctx.beginPath(); ctx.ellipse(0, 0, s * 1.25 * spin, s * 1.25, 0, 0, 6.283); ctx.fill();
      ctx.fillStyle = '#fff9df';
      ctx.beginPath(); ctx.ellipse(0, 0, s * 0.55 * spin, s * 0.55, 0, 0, 6.283); ctx.fill();
    } else {
      ctx.beginPath(); ctx.arc(0, 0, s, 0, 6.283); ctx.fill();
    }
  }
  _loop(now) {
    this._raf = 0;
    if (this.hidden || !this.running) { this.running = false; return; }
    const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now;
    this.frames.push(now); if (this.frames.length > 240) this.frames.shift();
    const ctx = this.ctx, sc = this.dpr || 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.cv.width, this.cv.height);
    ctx.setTransform(sc, 0, 0, sc, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    const next = [];
    for (const p of this.parts) {
      p.age += dt;
      if (p.age >= p.life) { if (p.onHit) p.onHit(); continue; }
      next.push(p);
      if (p.age < 0) continue;
      if (p.ring) {
        const t = Math.min(1, p.age / p.life), e = 1 - Math.pow(1 - t, 3);
        ctx.globalAlpha = (1 - t) * 0.78;
        ctx.strokeStyle = p.c;
        ctx.lineWidth = Math.max(1, p.w * (1 - t * 0.6));
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r0 + (p.r1 - p.r0) * e, 0, 6.283); ctx.stroke();
      } else if (p.fly) {
        const t = Math.min(1, p.age / p.life), omt = 1 - t;
        p.x = omt * omt * p.x0 + 2 * omt * t * p.cx + t * t * p.x1;
        p.y = omt * omt * p.y0 + 2 * omt * t * p.cy + t * t * p.y1;
        ctx.globalAlpha = 0.88 * (0.4 + 0.6 * Math.sin(t * Math.PI));
        ctx.fillStyle = p.c;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.7 + 0.5 * (1 - t)), 0, 6.283); ctx.fill();
      } else {
        p.vy += (p.g ?? 260) * dt; p.x += p.vx * dt; p.y += p.vy * dt;
        if (p.vr) p.rot = (p.rot || 0) + p.vr * dt;
        const k = 1 - p.age / p.life; ctx.globalAlpha = k; ctx.fillStyle = p.c;
        const s = p.size * (0.52 + k * 0.48);
        if (p.shape && p.shape !== 'dot') {
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot || 0);
          this._drawShape(ctx, p, s);
          ctx.restore();
        } else {
          ctx.beginPath(); ctx.arc(p.x, p.y, s, 0, 6.283); ctx.fill();
        }
      }
    }
    this.parts = next;
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    if (this.parts.length) this._raf = requestAnimationFrame(this._loop); else { this.running = false; ctx.clearRect(0, 0, this.cv.width, this.cv.height); }
  }
  frameStats() {
    const f = this.frames; if (f.length < 10) return null;
    const d = []; for (let i = 1; i < f.length; i++) d.push(f[i] - f[i - 1]); d.sort((a, b) => a - b);
    return { samples: d.length, medianMs: +d[d.length >> 1].toFixed(2), p95Ms: +d[Math.floor(d.length * 0.95)].toFixed(2) };
  }
}

// Behind-board ambient sky depth layer (#bgFx): <= 18 lightweight drifting motes / feathers (base)
// or twilight sparkles / rose petals (bonus), running at native buffer resolution / 30fps and strictly halted when hidden or reduced-motion.
export class AmbientFx {
  constructor(canvas, clock) {
    this.cv = canvas; this.ctx = canvas ? canvas.getContext('2d') : null; this.clock = clock;
    this.w = 0; this.h = 0; this.bonus = false; this.mood = 'idle';
    this.reduced = false; this.hidden = false; this.running = false; this._raf = 0; this.last = 0;
    this.baseColors = ['#fff6dc', '#ffe7a3', '#ffffff'];
    this.bonusColors = ['#ffd6ec', '#f6c453', '#dcb6ff'];
    this.items = [];
    for (let i = 0; i < 18; i++) {
      const feather = i < 5;
      this.items.push({
        u: ((i * 73 + 19) % 100) / 100,
        v: ((i * 41 + 7) % 100) / 100,
        vx: (feather ? 0.008 : 0.005) * (i % 2 ? 1 : -0.8),
        vy: feather ? 0.011 : -(0.007 + (i % 4) * 0.002),
        size: (feather ? 7 + (i % 3) * 2.5 : 1.6 + (i % 3) * 0.9) * 0.35,
        phase: i * 1.1,
        feather,
        spark: i % 5 === 0
      });
    }
    this._loop = this._loop.bind(this);
  }
  setColors(p) {
    if (!p) return;
    this.baseColors = [p.lantern || '#ffe7a3', '#fff7df', '#ffffff'];
    this.bonusColors = [p.accent || '#d9799f', p.lantern || '#ffe7a3', '#e2b6ff'];
  }
  setBonus(v) { this.bonus = !!v; }
  setMood(m) { this.mood = m || 'idle'; }
  setReduced(v) {
    this.reduced = !!v;
    if (this.reduced) this.stop(); else this.start();
  }
  setHidden(v) {
    this.hidden = !!v;
    if (this.hidden) this.stop(); else this.start();
  }
  resize(w, h) {
    if (!this.cv) return;
    this.w = Math.max(1, Math.round(w * 0.35)); this.h = Math.max(1, Math.round(h * 0.35));
    const dpr = globalThis.devicePixelRatio || 1;
    this.cv.width = Math.ceil(w*dpr); this.cv.height = Math.ceil(h*dpr);
    this.ctx.setTransform(this.cv.width/this.w,0,0,this.cv.height/this.h,0,0);
    this.cv.style.width = w + 'px'; this.cv.style.height = h + 'px';
  }
  start() {
    if (!this.ctx || this.running || this.reduced || this.hidden) return;
    this.running = true; this.last = performance.now();
    this._raf = requestAnimationFrame(this._loop);
  }
  stop() {
    this.running = false;
    if (this._raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this._raf);
    this._raf = 0;
    if (this.ctx && this.cv) this.ctx.clearRect(0, 0, this.cv.width, this.cv.height);
  }
  _loop(now) {
    this._raf = 0;
    if (!this.running || this.reduced || this.hidden || !this.ctx) { this.running = false; return; }
    if (now - this.last < 32) { this._raf = requestAnimationFrame(this._loop); return; }
    const dt = Math.min(0.05, Math.max(0.001, (now - this.last) / 1000));
    this.last = now;
    const ctx = this.ctx, w = this.w || this.cv.width, h = this.h || this.cv.height;
    const boost = this.mood === 'anticipate' || this.mood === 'takeover' ? 1.55 : 1;
    const cols = this.bonus ? this.bonusColors : this.baseColors;
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < this.items.length; i++) {
      const p = this.items[i];
      p.phase += dt * 1.4;
      p.u = (p.u + p.vx * dt * boost + 1.05) % 1.05;
      p.v = (p.v + p.vy * dt * boost + 1.05) % 1.05;
      const x = (p.u - 0.025) * w + Math.sin(p.phase) * (p.feather ? 5 : 2);
      const y = (p.v - 0.025) * h;
      const alpha = (0.28 + 0.34 * (0.5 + 0.5 * Math.sin(p.phase * 1.3))) * (boost > 1 ? 1.2 : 1);
      ctx.globalAlpha = Math.min(0.85, alpha);
      ctx.fillStyle = cols[i % cols.length];
      if (p.feather) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(Math.sin(p.phase * 0.8) * 0.45 + (this.bonus ? -0.35 : 0.3));
        ctx.beginPath();
        ctx.ellipse(0, 0, p.size, p.size * 0.32, 0, 0, 6.283);
        ctx.fill();
        ctx.restore();
      } else if (p.spark || this.bonus) {
        const s = p.size * (this.bonus ? 1.5 : 1.3);
        ctx.beginPath();
        ctx.moveTo(x, y - s * 1.8); ctx.lineTo(x + s * 0.45, y - s * 0.45);
        ctx.lineTo(x + s * 1.8, y); ctx.lineTo(x + s * 0.45, y + s * 0.45);
        ctx.lineTo(x, y + s * 1.8); ctx.lineTo(x - s * 0.45, y + s * 0.45);
        ctx.lineTo(x - s * 1.8, y); ctx.lineTo(x - s * 0.45, y - s * 0.45);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(x, y, p.size, 0, 6.283);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    this._raf = requestAnimationFrame(this._loop);
  }
}
