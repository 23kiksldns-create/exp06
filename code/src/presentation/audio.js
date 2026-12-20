// EXP06 audio: owner-approved Prototype 0.0.2 cues, three synchronized music
// stems and an independent ambience loop per scene. Own EXP06 WebAudio mixer;
// compressed files are decoded on demand, after first paint/user interaction.
// Source/output hashes and cue events live in assets/audio/audio-manifest.json.
const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12);

const SFX_MAP = {
  ui: 'sfx/ui.m4a', spin: 'sfx/spin.m4a', landing: 'sfx/landing.m4a', cascade: 'sfx/cascade.m4a',
  win_low: 'sfx/win_low.m4a', win_mid: 'sfx/win_mid.m4a', win_high: 'sfx/win_high.m4a',
  lightning: 'sfx/lightning.m4a', chest: 'sfx/chest.m4a', bonus: 'sfx/bonus.m4a',
  total: 'sfx/total.m4a', cap: 'sfx/cap.m4a', manual: 'sfx/manual.m4a',
  // RUN-05 (1.4.0): dedicated win-tier fanfares, the count-up tick and the staged form change
  tier_big: 'sfx/tier_big.m4a', tier_mega: 'sfx/tier_mega.m4a', tier_epic: 'sfx/tier_epic.m4a', tier_cap: 'sfx/tier_cap.m4a',
  count_tick: 'sfx/count_tick.m4a', swap_devil: 'sfx/swap_devil.m4a', swap_angel: 'sfx/swap_angel.m4a',
  tier_super: 'sfx/tier_super.m4a', chest_open: 'sfx/chest_open.m4a', refill: 'sfx/refill.m4a',
  round_small: 'sfx/round_small.m4a', bonus_intro: 'sfx/bonus_intro.m4a', bonus_epic: 'sfx/bonus_epic.m4a',
  bonus_retrigger: 'sfx/bonus_retrigger.m4a', total_out: 'sfx/total_out.m4a',
  // Rules v2 §4: dedicated anticipation shimmer and loading cinematic overture
  anticipate: 'sfx/anticipate.m4a', splash_intro: 'sfx/splash_intro.m4a',
};
// Win celebration per tier ([cue, delay s, gain, rate]): one dedicated fanfare per tier (render-audio.py
// tier_*); the bonus TOTAL WIN below the big tier layers total + win_mid.
const TIERS = {
  big: [['tier_big', 0, 1]], mega: [['tier_mega', 0, 1]], epic: [['tier_epic', 0, 1]], cap: [['tier_cap', 0, 1]],
  super: [['tier_super', 0, 1]],
  total: [['total', 0, 0.75], ['win_mid', 0.28, 0.6]],
};
// used only while the dedicated fanfares are not decoded yet: layered cues of the first pack
const TIERS_LAYERED = {
  big: [['total', 0, 1]],
  super: [['total', 0, 1], ['win_high', 0.3, 0.8]],
  mega: [['total', 0, 1], ['win_high', 0.32, 0.85]],
  epic: [['total', 0, 1], ['win_high', 0.3, 0.9], ['lightning', 0.62, 0.7], ['win_high', 1.15, 0.6, 1.12]],
  cap: [['cap', 0, 1], ['lightning', 0.15, 0.6], ['total', 1.35, 0.7, 1.06]],
};
// The 002 camera zoom cues peak at 0.337/0.312s (25ms RMS windows of source PCM).
// Align that actual accent to the scene change at normal, turbo and reduced speed.
const CUES = { swapDevil: { at: 0.337, L: [['swap_devil', 0, 0.9]] }, swapAngel: { at: 0.312, L: [['swap_angel', 0, 0.9]] } };
const MUSIC_MAP = {
  base: 'music/base_bed.m4a', base_tension: 'music/base_tension.m4a', base_l2: 'music/base_l2.m4a', base_ambient: 'music/base_ambient.m4a',
  bonus: 'music/bonus_bed.m4a', bonus_tension: 'music/bonus_tension.m4a', bonus_l2: 'music/bonus_l2.m4a', bonus_ambient: 'music/bonus_ambient.m4a',
  epic: 'music/epic_bed.m4a', epic_tension: 'music/epic_tension.m4a', epic_l2: 'music/epic_l2.m4a', epic_ambient: 'music/epic_ambient.m4a',
};
const sceneOf = (mode) => mode === 'off' ? null : mode.replace(/_tension$/, '');
const sceneKeys = (scene) => [scene, `${scene}_tension`, `${scene}_l2`, `${scene}_ambient`];
// game event name -> cue (tier chosen at call time for clusters/wins)
const SFX_FOR = {
  click: 'ui', drop: 'spin', land: 'landing', shatter: 'cascade', refill: 'refill',
  halo: 'lightning', trigger: 'bonus', key: 'ui', vault: 'chest', vaultOpen: 'chest_open',
  winSmall: 'round_small', winBig: 'total', cap: 'cap', error: 'manual', tick: 'ui', lose: null,
  bonusIntro: 'bonus_intro', bonusEpic: 'bonus_epic', retrigger: 'bonus_retrigger',
  anticipate: 'anticipate', splashIntro: 'splash_intro',
};

export class AudioEngine {
  constructor(profile = {}, sampleBase = 'assets/audio/') {
    this.p = { root: 50, scale: [0, 2, 3, 5, 7, 9, 10], tempo: 84, bonusTempo: 108, wave: 'triangle', padWave: 'sawtooth',
      playbackRate: 0.985, filterHz: 11000, l0: 0.82, l1: 0.28, l2: 0.18, ambienceGain: 0.78, ...profile };
    this.sampleBase = sampleBase;
    this.ctx = null; this.master = null; this.music = null; this.sfx = null; this.amb = null;
    this.volume = 0.7; this.muted = false; this.hidden = false; this._resumeVisible = false; this.mode = 'off'; this.timer = null; this.step = 0; this.nextT = 0; this.active = new Set();
    this.bufs = {}; this._loading = false; this._bedName = null; this._beds = [];
    this._sampleJobs = new Map(); this._sfxSources = new Set(); this._tierSrc = [];
    this.musicVolume = 1; this.sfxVolume = 1; this._everStarted = false;
    this._pendingSuspend = null;
    this._needsSampleLoad = false;
    this._cueTrace = [];
  }
  setProfile(p, sampleBase) {
    this.p = { ...this.p, ...p }; if (sampleBase) this.sampleBase = sampleBase;
    if (this.filter) this.filter.frequency.setTargetAtTime(this.p.filterHz, this.ctx.currentTime, 0.1);
  }
  // STEP-09 browser QA: a context created before any gesture (a round resumed right after a page refresh
  // plays its sounds before the first tap) starts 'suspended' under the autoplay policy and nothing resumed
  // it, so the whole session stayed silent. Every later call of ensure() from a real gesture (Spin, bet,
  // menu, mode) now resumes it; without a transient activation it does nothing (no console warnings).
  _wake() {
    const c = this.ctx;
    if (!c || this.muted || this._isHidden()) return;
    const ua = typeof navigator !== 'undefined' ? navigator.userActivation : undefined;
    if (ua && !ua.isActive) return;
    // AudioContext.suspend() is asynchronous. A fast user mute/unmute can
    // arrive while state is still "running"; without a pending continuation
    // its late completion leaves an unmuted, permanently silent context.
    // Register the resumption from this real gesture and recheck visibility
    // and mute when the pending suspend actually completes.
    const pending = this._pendingSuspend;
    if (c.state !== 'suspended') {
      if (pending) pending.then(() => {
        if (this.ctx !== c || this.muted || this._isHidden()) return;
        try { c.resume()?.catch?.(() => {}); } catch { /* browser denied */ }
      }).catch(() => {});
      return;
    }
    try { const p = c.resume(); if (p && typeof p.catch === 'function') p.catch(() => {}); } catch { /* not allowed yet */ }
  }
  _suspend() {
    const c = this.ctx;
    if (!c) return;
    try {
      const p = c.suspend();
      if (p && typeof p.then === 'function') {
        this._pendingSuspend = p;
        p.then(() => {
          if (this._pendingSuspend === p) this._pendingSuspend = null;
        }, () => {
          if (this._pendingSuspend === p) this._pendingSuspend = null;
        });
      }
    } catch { /* already closed */ }
  }
  prewarm() {
    if (this.ctx) return true;
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return false;
    try {
      this.ctx = new AC();
      this.master = this.ctx.createGain(); this.master.connect(this.ctx.destination);
      this.filter = this.ctx.createBiquadFilter(); this.filter.type = 'lowpass'; this.filter.frequency.value = this.p.filterHz; this.filter.Q.value = 0.3; this.filter.connect(this.master);
      this.music = this.ctx.createGain(); this.music.gain.value = 0.32 * this.musicVolume; this.music.connect(this.filter);
      this.sfx = this.ctx.createGain(); this.sfx.gain.value = 0.72 * this.sfxVolume; this.sfx.connect(this.filter);
      this.amb = this.ctx.createGain(); this.amb.gain.value = 0.085 * this.musicVolume; this.amb.connect(this.filter);
      this._applyGain();
      this._needsSampleLoad = true;
      return true;
    } catch { return false; }
  }
  ensure() {
    const hadCtx = !!this.ctx;
    if (!hadCtx && !this.prewarm()) return false;
    if (hadCtx) this._wake();
    if (this._needsSampleLoad) {
      this._needsSampleLoad = false;
      // Resume during the gesture. Leave the first field paint free of
      // speculative decodes. Event-driven loads remain immediate.
      const load=()=>setTimeout(()=>this._loadSamples(),20);
      if(typeof requestAnimationFrame==='function')requestAnimationFrame(load);
      else load();
    }
    return true;
  }
  async _loadSamples() {
    if (this._loading || !this.ctx) return; this._loading = true;
    const ctx = this.ctx;
    // let the visual assets (frame/symbols/board) load first
    if (typeof window !== 'undefined' && document.readyState !== 'complete') {
      await new Promise((r) => window.addEventListener('load', r, { once: true }));
    }
    const entries = Object.entries(SFX_MAP);
    for (let i = 0; i < entries.length; i++) {
      if (this.ctx !== ctx) break;
      const [name, path] = entries[i];
      await this._loadSample(name, path);
    }
  }
  _enqueueDecode(ctx, rawBuf) {
    const prev = this._decodeChain || Promise.resolve();
    const next = prev.catch(() => {}).then(() => new Promise((r) => setTimeout(r, 12))).then(() => {
      if (this.ctx !== ctx) return null;
      return ctx.decodeAudioData(rawBuf);
    });
    this._decodeChain = next.catch(() => {});
    return next;
  }
  _loadSample(name, path) {
    if (this.bufs[name]) return Promise.resolve(this.bufs[name]);
    if (this._sampleJobs.has(name)) return this._sampleJobs.get(name);
    const ctx = this.ctx;
    if (!ctx) return Promise.resolve(null);
    const job = fetch(this.sampleBase + path).then((r) => {
      if (!r.ok) throw new Error('audio asset missing: ' + path);
      return r.arrayBuffer();
    }).then((b) => this._enqueueDecode(ctx, b)).then((buf) => {
      if (this.ctx !== ctx || !buf) return null;
      this.bufs[name] = buf; return buf;
    }).catch(() => null).finally(() => { if (this._sampleJobs.get(name) === job) this._sampleJobs.delete(name); });
    this._sampleJobs.set(name, job); return job;
  }
  _requestScene(scene) {
    const keys = sceneKeys(scene);
    const run = async () => {
      const out = [];
      for (const key of keys) out.push(await this._loadSample('music:' + key, MUSIC_MAP[key]));
      return out;
    };
    return run();
  }
  _pruneScenes() {
    // Keep base decoded for a quick return, and only the active/requested bonus world.
    for (const scene of ['bonus', 'epic']) if (scene !== this._bedName && scene !== sceneOf(this.mode)) {
      for (const key of sceneKeys(scene)) delete this.bufs['music:' + key];
    }
  }
  _isHidden() { return this.hidden || (typeof document !== 'undefined' && document.hidden); }
  _applyGain() {
    if (!this.master) return;
    const g = this.master.gain, t = this.ctx.currentTime;
    g.cancelScheduledValues(t);
    if (this.muted) g.setValueAtTime(0, t); else g.setTargetAtTime(this.volume, t, 0.02);
  }
  setVolume(v) { this.volume = Math.max(0, Math.min(1, v)); this._applyGain(); }
  setMusicVolume(v) { this.musicVolume = Math.max(0, Math.min(1, v)); if (this.ctx) {
    this.music.gain.cancelScheduledValues(this.ctx.currentTime); this.music.gain.setTargetAtTime(0.32 * this.musicVolume, this.ctx.currentTime, 0.08);
    this.amb.gain.setTargetAtTime(0.085 * this.musicVolume, this.ctx.currentTime, 0.08);
  } }
  setSfxVolume(v) { this.sfxVolume = Math.max(0, Math.min(1, v)); if (this.ctx) this.sfx.gain.setTargetAtTime(0.72 * this.sfxVolume, this.ctx.currentTime, 0.08); }
  setMuted(m) { this.muted = !!m; this._applyGain(); if (this.ctx) {
    // User mute is a gain operation, NOT an asynchronous AudioContext.suspend().
    // On a fresh context Chrome may finish a queued suspend after a fast
    // unmute/Spin gesture, leaving an audible game permanently "suspended"
    // even after repeat resume calls. The master gain is exactly zero while
    // muted; transient SFX are stopped. Only tab visibility suspends the
    // context, so mute/unmute has no pending suspend/resume race.
    if (this.muted) this.stopRoundCues({ instant: true });
    else this._wake();
  } }
  setHidden(v) {
    const hidden = !!v;
    if (hidden === this.hidden) return;
    this.hidden = hidden;
    if (!this.ctx) return;
    if (hidden) {
      this._resumeVisible = this.ctx.state === 'running';
      this.stopRoundCues({ instant: true });
      this._suspend();
    } else {
      const resume = this._resumeVisible; this._resumeVisible = false;
      if (resume && !this.muted) {
        const c = this.ctx, pending = this._pendingSuspend;
        if (pending && c.state !== 'suspended') pending.then(() => {
          if (this.ctx !== c || this.muted || this._isHidden()) return;
          try { c.resume()?.catch?.(() => {}); } catch { /* browser denied */ }
        }).catch(() => {});
        else try { c.resume()?.catch?.(() => {}); } catch { /* browser denied */ }
      }
    }
  }
  state() {
    const scene = sceneOf(this.mode);
    const expected = [...Object.keys(SFX_MAP), ...(scene ? sceneKeys(scene).map((k) => 'music:' + k) : [])];
    return { ctx: this.ctx ? this.ctx.state : 'none', muted: this.muted, masterGain: this.master ? +this.master.gain.value.toFixed(4) : 0, hidden: this._isHidden(), transientVoices: this._sfxSources.size, volume: this.volume, musicVolume: this.musicVolume, sfxVolume: this.sfxVolume,
      mode: this.mode, scene: this._bedName, layers: this._beds.length, voices: this.active.size,
      samples: Object.keys(this.bufs).length, expected: expected.length, missing: expected.filter((k) => !this.bufs[k]),
      playbackRate: this.p.playbackRate, filterHz: this.p.filterHz, recentCues: this._cueTrace.slice(-12) };
  }

  _playBuf(name, dest, { gain = 1, rate = 1, loop = false, fade = 0, delay = 0, offset = 0, when = null, maxDuration = 0 } = {}) {
    const buf = this.bufs[name]; if (!buf || !this.ctx) return null;
    if (dest === this.sfx && !loop && this.ctx.state === 'suspended') return null;
    if (dest === this.sfx && !loop && this._sfxSources.size >= 24) {
      const oldest = this._sfxSources.values().next().value;
      if (oldest) {
        this._sfxSources.delete(oldest); this.active.delete(oldest);
        try { oldest.onended = null; oldest.stop(); } catch { /* already stopped */ }
        try { oldest.gainNode && oldest.gainNode.disconnect(); } catch { /* disconnected */ }
      }
    }
    const src = this.ctx.createBufferSource(); src.buffer = buf; src.loop = loop; src.playbackRate.value = rate * this.p.playbackRate;
    const g = this.ctx.createGain(); g.gain.value = fade ? 0 : gain;
    const start = when ?? this.ctx.currentTime + delay;
    if (fade) g.gain.setTargetAtTime(gain, start, fade / 3);
    src.connect(g); g.connect(dest); src.start(start, Math.max(0, Math.min(offset, buf.duration - 0.01)));
    if (maxDuration > 0 && maxDuration < (buf.duration - offset) / src.playbackRate.value) {
      g.gain.setTargetAtTime(0, start + maxDuration, 0.045); src.stop(start + maxDuration + 0.2);
    }
    src.gainNode = g;
    this.active.add(src);
    if (dest === this.sfx) {
      this._sfxSources.add(src); this._cueTrace.push({ name, time: +start.toFixed(3) });
      if (this._cueTrace.length > 32) this._cueTrace.shift();
    }
    src.onended = () => { this.active.delete(src); this._sfxSources.delete(src); g.disconnect(); };
    return src;
  }
  _layerTargets(mode = this.mode) {
    const tension = mode.endsWith('_tension');
    return [this.p.l0, tension ? this.p.l1 : this.p.l1 * 0.2, tension ? this.p.l2 : 0, this.p.ambienceGain];
  }
  _updateLayers() {
    const targets = this._layerTargets(), t = this.ctx.currentTime;
    this._beds.forEach((s, i) => { const g = s.gainNode.gain; g.cancelScheduledValues(t); g.setTargetAtTime(targets[i], t, i === 3 ? 0.5 : 0.17); });
  }
  _startBed(scene) {
    if (!this.ctx || !sceneKeys(scene).every((key) => this.bufs['music:' + key])) return;
    if (this._bedName === scene && this._beds.length === 4) { this._updateLayers(); return; }
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    this._stopBed(0.5);
    const first = !this._everStarted, targets = this._layerTargets();
    const when = this.ctx.currentTime + 0.03;
    this._beds = sceneKeys(scene).map((key, i) => this._playBuf('music:' + key, i === 3 ? this.amb : this.music,
      { gain: targets[i], loop: true, fade: first ? 4 : i === 3 ? 1.5 : 0.5, when }));
    this._bedName = scene; this._everStarted = true;
    this._pruneScenes();
  }
  _stopBed(fade = 0.4) {
    const beds = this._beds; this._beds = []; this._bedName = null;
    if (!this.ctx) return;
    for (const s of beds) this._fadeStop(s, fade);
  }
  _fadeStop(s, fade = 0.15) {
    if (!s || !this.ctx || !this.active.has(s)) return;
    const t = this.ctx.currentTime;
    if (s.gainNode) {
      const g = s.gainNode.gain; g.cancelScheduledValues(t);
      if (!fade && g.setValueAtTime) g.setValueAtTime(0, t);
      else g.setTargetAtTime(0, t, Math.max(0.01, fade / 3));
    }
    try { s.stop(fade ? t + fade + 0.04 : t); } catch { /* already stopped */ }
  }
  stopRoundCues({ instant = false } = {}) {
    for (const s of this._sfxSources) this._fadeStop(s, instant ? 0 : 0.08);
    // Do not schedule a second, later stop for these same tier sources.
    this._tierSrc = [];
    this.endTier();
  }
  _accentMusic(seconds = 1.2) {
    if (!this.ctx || this._beds.length !== 4) return;
    const t = this.ctx.currentTime, targets = this._layerTargets();
    for (const i of [1, 2]) {
      const g = this._beds[i].gainNode.gain; g.cancelScheduledValues(t);
      g.setTargetAtTime(i === 1 ? this.p.l1 : this.p.l2, t, 0.14);
      g.setTargetAtTime(targets[i], t + seconds, 0.35);
    }
  }

  _tone(dest, freq, t, dur, { type = 'sine', gain = 0.2, attack = 0.01, release = 0.2, detune = 0, glideTo = null } = {}) {
    const o = this.ctx.createOscillator(); const g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t); o.detune.value = detune;
    if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + release);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + release + 0.05);
    o.gainNode = g; this.active.add(o); if (dest === this.sfx) this._sfxSources.add(o);
    o.onended = () => { this.active.delete(o); this._sfxSources.delete(o); g.disconnect(); };
  }
  _noise(dest, t, dur, { gain = 0.1, freq = 1200, q = 1, type = 'bandpass' } = {}) {
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate); const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const s = this.ctx.createBufferSource(); s.buffer = buf; const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = this.ctx.createGain(); g.gain.value = gain; s.connect(f); f.connect(g); g.connect(dest); s.start(t);
    s.gainNode = g; this.active.add(s); if (dest === this.sfx) this._sfxSources.add(s);
    s.onended = () => { this.active.delete(s); this._sfxSources.delete(s); g.disconnect(); f.disconnect(); };
  }
  deg(i, oct = 0) { const sc = this.p.scale; const o = Math.floor(i / sc.length); return NOTE(this.p.root + 12 * (oct + o) + sc[((i % sc.length) + sc.length) % sc.length]); }

  playMusic(mode) {
    // A background recovery can select its scene, but cannot open an audible
    // context before the next visible gesture. Already-running beds are suspended.
    if (!this.ctx && (this.muted || this._isHidden())) { this.mode = mode; return; }
    if (!this.ensure()) return;
    if (this.mode === mode && (mode === 'off' || this._bedName === sceneOf(mode))) return;
    this.mode = mode; this.step = 0; this.nextT = this.ctx.currentTime + 0.05;
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    if (mode === 'off') { this._stopBed(); this._pruneScenes(); return; }
    const scene = sceneOf(mode);
    if (!['base', 'bonus', 'epic'].includes(scene)) return;
    if (this._bedName === scene) { this._updateLayers(); return; }
    if (sceneKeys(scene).every((key) => this.bufs['music:' + key])) { this._startBed(scene); return; }
    const ctx = this.ctx;
    this._requestScene(scene).then((bufs) => {
      if (this.ctx !== ctx || sceneOf(this.mode) !== scene) { this._pruneScenes(); return; }
      if (bufs.every(Boolean)) this._startBed(scene);
      else if (!this._bedName && !this.timer) this.timer = setInterval(() => this._schedule(), 50);
    });
  }
  stopMusic() { this.playMusic('off'); }
  _schedule() {
    if (!this.ctx || this.ctx.state !== 'running' || this._bedName !== null) return;
    const bonus = sceneOf(this.mode) !== 'base';
    const spb = 60 / (bonus ? this.p.bonusTempo : this.p.tempo) / 2;
    const prog = bonus ? [0, 3, 4, 5] : [0, 5, 3, 4];
    while (this.nextT < this.ctx.currentTime + 0.25) {
      const t = this.nextT, s = this.step, bar = Math.floor(s / 8) % 4, ch = prog[bar];
      if (s % 8 === 0) { // pad chord
        for (const k of [0, 2, 4]) this._tone(this.music, this.deg(ch + k, -1), t, spb * 7, { type: this.p.padWave, gain: 0.035, attack: 0.4, release: 0.8, detune: k * 3 });
        this._tone(this.music, this.deg(ch, -2), t, spb * 7, { type: 'sine', gain: 0.09, attack: 0.05, release: 0.4 });
      }
      const arp = [0, 2, 4, 7, 4, 2, 4, 6];
      if (bonus || s % 2 === 0) this._tone(this.music, this.deg(ch + arp[s % 8], 1), t, spb * 0.8, { type: this.p.wave, gain: bonus ? 0.05 : 0.04, release: 0.25 });
      if (bonus && s % 4 === 2) this._noise(this.music, t, 0.05, { gain: 0.05, freq: 6000, type: 'highpass' });
      if (s % 32 === 0) { this._noise(this.amb, t, 3.5, { gain: 0.5, freq: 500, q: 0.4, type: 'lowpass' }); this._tone(this.amb, this.deg(ch + 7, 2), t + 1.2, 0.1, { gain: 0.08, release: 2.2 }); }
      this.step++; this.nextT += spb;
    }
  }
  _cue(name, arg) {
    // event -> sample cue name (or null for none)
    if (name === 'cluster') return arg >= 10 ? 'win_high' : arg >= 7 ? 'win_mid' : 'win_low';
    return SFX_FOR[name] !== undefined ? SFX_FOR[name] : null;
  }
  sfxPlay(name, arg = 0) {
    if (name === 'lose' || this.muted || this._isHidden() || !this.ensure()) return;
    // F-G: repeated keys at the same instant are one perceptual cue. Real
    // sequential keys (220ms apart in raidKeys) still have distinct audio.
    if (name === 'key') {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (this._lastKeyAt != null && now - this._lastKeyAt < 100) return;
      this._lastKeyAt = now;
    }
    const cue = this._cue(name, arg);
    if (cue && this.bufs[cue]) {
      const rate = name === 'land' ? 0.94 + ((arg * 37) % 5) * 0.03
        : name === 'shatter' ? 1 + Math.min(5, Math.max(0, (arg || 1) - 1)) * 0.055
        : name === 'cluster' ? 1 + Math.min(4, Math.max(0, (arg || 5) - 5)) * 0.02
        : 1;
      const gain = { land: 0.42, drop: 0.55, shatter: 0.50, refill: 0.40, key: 0.62, vault: 0.55, anticipate: 0.62, splashIntro: 0.72 }[name] ?? 0.8;
      const maxDuration = { drop: 0.7, vault: 0.75, shatter: 0.7, refill: 0.45, trigger: 1.2, bonusIntro: 2.6, bonusEpic: 2.6, retrigger: 1.2, anticipate: 1.75 }[name] ?? 0;
      this._playBuf(cue, this.sfx, { gain, rate, maxDuration });
      if (name === 'cluster' || name === 'vaultOpen') this._accentMusic();
      return;
    }
    this._synth(name, arg); // fallback when sample pack missing
  }
  // Win celebration tiers (big 20x+, super 50x+, mega 100x+, epic 500x+, max-win cap, bonus total): one dedicated
  // fanfare per tier (layered first-pack cues until it is decoded, synth without samples); the music bed
  // ducks under the celebration and comes back after it.
  tier(level) {
    if (this.muted || this._isHidden() || !this.ensure()) return;
    const ready = (L) => L && L.every(([c]) => this.bufs[c]);
    const L = [TIERS[level], TIERS_LAYERED[level]].find(ready);
    if (!TIERS[level]) return;
    for (const s of this._tierSrc) this._fadeStop(s, 0.1);
    this._tierSrc = [];
    if (L) for (const [c, delay, gain, rate = 1] of L) this._tierSrc.push(this._playBuf(c, this.sfx, { gain, rate, delay }));
    else this._synth('winBig');
    this.duck(level === 'big' || level === 'total' ? 2.2 : level === 'super' ? 2.8 : 3.4);
  }
  // the takeover closed (tap, turbo or its end): a still-sounding fanfare fades out at once and the music
  // bed comes back, so the celebration does not run into the return to base or the next round
  endTier({ outro = false } = {}) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (const s of this._tierSrc || []) {
      if (!s || !this.active.has(s)) continue;
      s.gainNode.gain.cancelScheduledValues(t); s.gainNode.gain.setTargetAtTime(0, t, 0.06);
      try { s.stop(t + 0.35); } catch { /* already stopped */ }
    }
    this._tierSrc = [];
    if (outro && !this.muted && !this._isHidden() && this.bufs.total_out) this._playBuf('total_out', this.sfx, { gain: 0.55, maxDuration: 0.6 });
    if (this.music) { const g = this.music.gain; g.cancelScheduledValues(t); g.setTargetAtTime(0.32 * this.musicVolume, t, 0.3); }
  }
  cue(name, { lead } = {}) {
    if (!this.ctx || this.muted || this._isHidden()) return;
    const C = CUES[name]; if (!C || !C.L.every(([c]) => this.bufs[c])) return; // samples only: no synth stand-in
    const target = Math.max(0, lead ?? C.at / this.p.playbackRate);
    const offset = Math.max(0, C.at - target * this.p.playbackRate);
    const wait = Math.max(0, target - C.at / this.p.playbackRate);
    const sources = C.L.map(([c, delay, gain, rate = 1]) => this._playBuf(c, this.sfx, { gain, rate, delay: delay + wait, offset }));
    return () => { for (const s of sources) this._fadeStop(s, 0.03); };
  }
  duck(sec) {
    if (!this.music || !this.ctx) return;
    const t = this.ctx.currentTime, g = this.music.gain;
    g.cancelScheduledValues(t); g.setTargetAtTime(0.1 * this.musicVolume, t, 0.08); g.setTargetAtTime(0.32 * this.musicVolume, t + sec, 0.45);
  }
  // count-up ticks of the win celebration: the short UI cue, rising in pitch with the count (k = 0..1)
  countTick(k) {
    if (!this.ctx || this.muted || this._isHidden()) return;
    if (this.bufs.count_tick) this._playBuf('count_tick', this.sfx, { gain: 0.34, rate: 1 + Math.min(1, k) * 0.5 });
    else if (this.bufs.ui) this._playBuf('ui', this.sfx, { gain: 0.26, rate: 1 + Math.min(1, k) * 0.7 });
    else this._synth('tick');
  }
  _synth(name, arg) {
    const t = this.ctx.currentTime + 0.01, d = this.sfx;
    switch (name) {
      case 'click': this._tone(d, 1400, t, 0.02, { type: 'square', gain: 0.05, release: 0.03 }); break;
      case 'drop': this._noise(d, t, 0.18, { gain: 0.25, freq: 900, q: 0.7 }); this._tone(d, 220, t, 0.12, { gain: 0.12, glideTo: 110 }); break;
      case 'land': this._tone(d, this.deg(arg % 7, 0), t, 0.04, { type: 'triangle', gain: 0.07, release: 0.08 }); break;
      case 'cluster': for (let i = 0; i < 3; i++) this._tone(d, this.deg(arg + i * 2, 1), t + i * 0.05, 0.08, { type: 'triangle', gain: 0.12, release: 0.3 }); break;
      case 'shatter': this._noise(d, t, 0.25, { gain: 0.18, freq: 4000, q: 2 }); break;
      case 'refill': this._tone(d, 600, t, 0.15, { gain: 0.05, glideTo: 300 }); break;
      case 'halo': this._tone(d, this.deg(4, 2), t, 0.3, { type: 'sine', gain: 0.15, release: 0.9 }); this._tone(d, this.deg(7, 2), t + 0.08, 0.3, { gain: 0.1, release: 0.9 }); break;
      case 'trigger': for (let i = 0; i < 6; i++) this._tone(d, this.deg(i * 2, 1), t + i * 0.08, 0.15, { type: 'triangle', gain: 0.14, release: 0.5 }); this._noise(d, t, 1.2, { gain: 0.15, freq: 700, q: 0.3 }); break;
      case 'key': this._tone(d, this.deg(9, 2), t, 0.05, { type: 'square', gain: 0.05, release: 0.15 }); break;
      case 'vault': this._noise(d, t, 0.12, { gain: 0.3, freq: 300, q: 3 }); this._tone(d, 90, t, 0.25, { type: 'square', gain: 0.08, glideTo: 60 }); break;
      case 'vaultOpen': for (let i = 0; i < 4; i++) this._tone(d, this.deg(7 + i * 2, 1), t + i * 0.06, 0.12, { type: 'triangle', gain: 0.13, release: 0.6 }); break;
      case 'winSmall': this._tone(d, this.deg(4, 1), t, 0.1, { gain: 0.12, release: 0.4 }); this._tone(d, this.deg(7, 1), t + 0.1, 0.12, { gain: 0.12, release: 0.5 }); break;
      case 'winBig': for (let i = 0; i < 10; i++) this._tone(d, this.deg(i, 1), t + i * 0.07, 0.15, { type: 'triangle', gain: 0.13, release: 0.6 }); break;
      case 'tick': this._tone(d, 2000, t, 0.01, { type: 'sine', gain: 0.03, release: 0.02 }); break;
      case 'error': this._tone(d, 200, t, 0.18, { type: 'square', gain: 0.06, glideTo: 140 }); break;
      default: break;
    }
  }
  dispose() { if (this.timer) clearInterval(this.timer); this.timer = null; this.stopRoundCues(); this._stopBed(0); if (this.ctx) this.ctx.close(); this.ctx = null; this._pendingSuspend = null; this._needsSampleLoad = false; this.active.clear(); this._sfxSources.clear(); this.bufs = {}; this._sampleJobs.clear(); this.mode = 'off'; this._loading = false; this._everStarted = false; }
}
