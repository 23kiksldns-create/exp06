// HALO & MISCHIEF (EXP06 FAST MOBILE PREMIUM) — game controller.
// PROVENANCE: adapted from Zcode OPUS-5.5.4 apps/game-opus-554/src/main.js (docs/PROVENANCE.json).
// Outcomes come ONLY from RGS round.state (recorded book events); the client never
// generates or alters results. EXP06 changes: painted raster art only (no SVG/code-drawn
// fallbacks), angel/devil heroine pair (painted cut-out rig when the skin has one),
// computed non-overlapping layout for every
// viewport, own prefs key and QA hook (window.__exp06).
import { parseLaunch } from '../runtime/launch.js';
import { RgsClient, fetchTransport, fetchReplay } from '../runtime/rgs.js';
import { Lifecycle } from '../runtime/lifecycle.js';
import { costMicro, SOCIAL_CURRENCIES } from '../runtime/money.js';
import { Board, Clock } from '../presentation/board.js';
import { Fx, AmbientFx } from '../presentation/fx.js';
import { SpineScene, SplashScene, SPLASH_EXIT_CUES_S } from '../presentation/spine.js';
import { AudioEngine } from '../presentation/audio.js';
import { RoundPlayer } from '../presentation/player.js';
import { Hud, esc, queueFitText as fitText } from '../presentation/hud.js';
import { CANON as SYMBOL_ORDER, validateSkin } from '../presentation/skin.js';
import { makeI18n } from './i18n.js';
import { insetLayout, parseInsets } from './safe-area.js';
import { minimumRoundRemainingMs } from '../runtime/jurisdiction.js';

const $ = (id) => document.getElementById(id);
const L = parseLaunch(location.search);
const t = makeI18n(L.lang, L.social);
document.documentElement.lang = t.lang; // unknown codes fall back to English
document.documentElement.dir = t.dir; // RTL for Arabic ('ar'), LTR otherwise
const prefs = (() => { try { return JSON.parse(localStorage.getItem('exp06hm.prefs') || '{}'); } catch { return {}; } })();
const savePrefs = () => { try { localStorage.setItem('exp06hm.prefs', JSON.stringify(prefs)); } catch { /* storage blocked */ } };

const G = { locked: false, labelsReady: false, cfg: null, skin: null, life: null, client: null, betLevels: [], betIdx: 0, spinMode: 'BASE', showMode: null, busy: false, auto: 0, autoStopFeature: true, lastRound: null, replay: null, rounds: 0, roundStartedAt: null, jurNet: 0n, sessionStartedAt: Date.now(), jurTimer: null };
const clock = new Clock();
const audio = new AudioEngine();
const hud = new Hud(t);
hud.onBalance = () => updateShort();
let fx, bgFx, board, hero, player, splashScene = null;

// 002 transition evidence (LAB002-20261129-TRANSITION-SWAP-21): swap near 1.233s
// under opaque coverage, 3.6s moving curtain. EXP06 retains its own painted scene and
// cloud/hero choreography. The entry card holds the curtain separately; turbo is
// snapshotted for the current curtain so a mid-wipe toggle cannot desync its cue.
const SCENE_IN = 1233, SCENE_HOLD = 800, SCENE_OUT = 1567;
let wipeSpeed = 1;
function clearSceneStage(a) {
  a.classList.remove('swapped', 'swapping', 'burst', 'wiping', 'unwiping', 'to-bonus', 'to-base');
  a.style.removeProperty('--wipe-spd');
}
function snapScene(a, toBonus) {
  a.classList.add('scene-quick');
  clearSceneStage(a);
  a.classList.toggle('bonus', toBonus);
  hero.scene(toBonus);
  bgFx && bgFx.setBonus(toBonus);
  // Commit instant opacity/scene changes on the next frame without forcing a synchronous full-DOM layout.
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => a.classList.remove('scene-quick'));
  else a.classList.remove('scene-quick');
  if (hero && hero.cancelPose) hero.cancelPose();
}
async function bonusScene(p) {
  const a = $('app');
  if (p === 'fsGo') return wipeOut();
  const toBonus = p === 'fs';
  if (toBonus) await loadBonusArt();
  if (toBonus === a.classList.contains('bonus')) { if (!toBonus) await wipeOut(); return; }
  const quick = clock.skip || clock.reduced;
  if (quick) {
    snapScene(a, toBonus);
    if (!clock.skip) audio.cue(toBonus ? 'swapDevil' : 'swapAngel', { lead: 0 });
    return;
  }
  hero.transition();
  wipeSpeed = clock.speed;
  a.style.setProperty('--wipe-spd', String(wipeSpeed));
  a.classList.remove('unwiping');
  if (hero && hero.setPose) hero.setPose('tempt');
  a.classList.add('swapping', 'wiping', toBonus ? 'to-bonus' : 'to-base');
  if (fx && !clock.skip && !clock.reduced) fx.rain(42, toBonus ? 'mega' : 'big');
  let cancelCue;
  await cssStage('wipeBloomIn', SCENE_IN, (left) => {
    cancelCue = audio.cue(toBonus ? 'swapDevil' : 'swapAngel', { lead: left / 1000 });
  });
  if (clock.skip || clock.reduced) {
    cancelCue?.(); snapScene(a, toBonus); return;
  }
  a.classList.remove('swapping'); a.classList.add('swapped', 'burst');
  if (!toBonus) {
    // Hide the outgoing bonus name under the opaque curtain before the base
    // heroine/wordmark returns (F-C). The purchased mode never remains armed.
    G.showMode = 'BASE';
    if (BUY_MODES.includes(G.spinMode)) G.spinMode = 'BASE';
    hud.setFs(null); refreshSpin();
  }
  a.classList.toggle('bonus', toBonus);
  hero.scene(toBonus);
  bgFx && bgFx.setBonus(toBonus);
  if (hero && hero.setPose) hero.setPose('arrive', 1.6);
  const hw = $('heroWrap'); if (fx && hw) fx.burst(hw, 28, toBonus ? 'bonus' : 'halo');
  if (fx && !clock.skip && !clock.reduced) fx.rain(36, toBonus ? 'cap' : 'big');
  await clock.waitFor(null, SCENE_HOLD / wipeSpeed, { quick: true });
  if (clock.skip || clock.reduced) { snapScene(a, toBonus); return; }
  a.classList.remove('burst', 'swapped', 'to-bonus', 'to-base');
  if (!toBonus) await wipeOut();
}
// The clouds part over the new scene. Any skip/reduced-motion interrupt clears
// every transitional class, so a replay/next round cannot inherit an old wipe.
async function wipeOut() {
  const a = $('app');
  if (!a.classList.contains('wiping')) return;
  if (clock.skip || clock.reduced) { clearSceneStage(a); return; }
  a.classList.add('unwiping');
  await cssStage('wipeBloomOut', SCENE_OUT);
  clearSceneStage(a);
}
// Use the actual CSS animation, not an earlier wall timer (the first frame may
// start late under load). Yield one rAF before getAnimations() so classList changes
// never trigger a synchronous style/layout flush inside a microtask!
async function cssStage(name, ms, onReady) {
  const want = ms / wipeSpeed, el = document.querySelector('#wipe .wb');
  let an = null, left = want;
  try {
    if (typeof requestAnimationFrame === 'function') {
      await new Promise((r) => requestAnimationFrame(r));
    }
    an = el?.getAnimations?.().find((x) => x.animationName === name) || null;
    if (an) {
      await clock.waitFor(an.ready, 400, { quick: true });
      const ct = Number(an.currentTime), end = Number(an.effect.getComputedTiming().endTime);
      if (Number.isFinite(ct) && Number.isFinite(end)) left = Math.max(0, Math.min(end - ct, want * 1.5));
    }
  } catch { an = null; }
  if (clock.skip || clock.reduced) return;
  onReady?.(left);
  await clock.waitFor(an?.finished, an ? left + 100 : left, { quick: true });
}
function setSpeed(v) { clock.speed = v; $('app').style.setProperty('--spd', String(v)); }

function modeName(id) { const s = G.skin; return (s && (s.modeNames[id] || (s.variantNames || {})[id])) || id; }
const J = () => (G.life && G.life.config && G.life.config.jurisdiction) || {};
function modeInfo(id) { return G.cfg.modes.find((m) => m.id === id); }
function renderJurisdictionStatus() {
  const el = $('jurMeta');
  if (!el || !G.cfg || G.replay) { if (el) el.hidden = true; return; }
  const j = J(), parts = [];
  if (j.displaySessionTimer) {
    const seconds = Math.max(0, Math.floor((Date.now() - G.sessionStartedAt) / 1000));
    parts.push(`⏱ ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`);
  }
  if (j.displayNetPosition) parts.push(`NET ${G.jurNet > 0n ? '+' : ''}${hud.fmt(G.jurNet)}`);
  if (j.displayRTP) parts.push(`RTP ${modeInfo(G.spinMode)?.rtp || G.cfg.rtpPercent}`);
  el.hidden = !parts.length;
  el.textContent = parts.join(' · ');
}
// RGS /authenticate gameModes is the per-session allowlist; embedded
// game-config lists every frozen math mode, not permission to offer it.
function modeAllowed(id) {
  const allowed = G.life && G.life.config && G.life.config.gameModes;
  if (Array.isArray(allowed) && !allowed.some((m) => (typeof m === 'string' ? m : m?.mode ?? m?.id) === id)) return false;
  return !(J().disabledBuyFeature && BUY_MODES.includes(id));
}
function baseMicro() { return BigInt(G.betLevels[G.betIdx] || 0); }
function costText(id) { return hud.fmt(costMicro(baseMicro(), modeInfo(id).cost)); }

const clamp = (lo, v, hi) => Math.max(lo, Math.min(hi, v));
const px = (el, r) => { const st = el.style; st.left = Math.round(r.x) + 'px'; st.top = Math.round(r.y) + 'px'; st.width = Math.round(r.w) + 'px'; st.height = Math.round(r.h) + 'px'; };
// Computes every rect in px from the viewport ("Light & Shadow" composition, docs/DESIGN-SYSTEM.md).
// Landscape: the painted reliquary frame in the centre above one calm bottom HUD zone (owner HUD refs
// 2026-11-02, HUD-SPEC.md): MODES card + menu + sound at the left, balance and win left of centre, the
// play amount -/+ next to compact autoplay / turbo and the large Spin orb at the right; wordmark
// top-left; heroine right of the frame, standing above the Spin orb. Tiny popout (400x225): the frame
// keeps the full height; the HUD splits into a left column (wordmark, menu/sound, MODES, balance, win)
// and a right column (heroine, play amount, autoplay/turbo, Spin). Portrait: wordmark band, heroine
// band, frame, then a two-row bottom zone (amounts row; action row with the Spin orb at the right).
// Sizes scale from the 800x450 / 425x812 design masters (HUD-SPEC: amounts ~17px, labels ~11px,
// Spin ~82px vs 39px secondary buttons whose real hit area is >= 44px at 800x450).
// Invariants (checked by qa-shots / qa-resize / qa-rig): the heroine rect never intersects the frame or
// any control; board + chests sit inside the painted frame's inner window; all controls are inside the
// viewport; no control overlaps the board or another control.
// 1.7 modular grid (03-UI-GRID-TYPE-GLASS): every HUD offset is a multiple of the grid unit g (4 px at the
// 800x450 / 425x812 masters; edge margin m = gap = 2g, tiny popout g = m = gap = 3). The Spin orb's outer halo
// ring (styles.css box-shadow, --ring = max(3px, 6.5% of the orb)) is part of its footprint: the ring, not the
// orb, sits m from the viewport / safe-area edge and one grid step clear of every other control.
function computeLayout(W, H, fm) {
  const portrait = H > W * 1.15;
  // touch screens (fm.coarse = primary pointer is coarse): every HUD button is at least 44 px (DESIGN-SYSTEM.md
  // section 8); fine pointers keep the 1.5 geometry (>= 24 px, WCAG 2.5.8) exactly
  const tb44 = (b) => (fm && fm.coarse ? Math.max(44, b) : b);
  // 1.7.0-dev.5 F2: a play-amount readout squeezed below BV_MIN px between the -/+ pair (two 44 px touch steppers in a
  // narrow column) cannot show "$100.00" legibly - it then takes its own full-column row directly above the pair
  // (R.betStack); the cost tag and the heroine move up one row. Wider readouts keep their inline geometry.
  const BV_MIN = 40;
  const s = portrait ? Math.min(W / 425, H / 812) : Math.min(W / 800, H / 450);
  const tiny = !portrait && s < 0.62;
  const R = { portrait, tiny, s, betStack: false };
  const r = Math.round;
  const sq = (x, cy, d) => ({ x, y: cy - d / 2, w: d, h: d });
  if (!portrait && !tiny) {
    // the frame keeps the full height (board >= 33% of the width, prototype parity); the HUD sits in two
    // bottom corner clusters with the same grammar as portrait: an amounts row above an actions row
    const g = Math.max(2, r(4 * s)), m = 2 * g, gap = 2 * g, fmg = r(Math.max(3, 5 * s)); // fmg: the painted frame keeps its 1.5 margin
    const S = r(Math.max(56, 76 * s)), B = tb44(r(Math.max(28, 40 * s))), RA = Math.max(B, r(Math.max(30, 42 * s))), ah = r(Math.max(20, 22 * s));
    const ring = Math.max(3, Math.ceil(S * 0.065));
    Object.assign(R, { u: H / 100, g, m, ring, ico: B, pill: B, spin: S, fs: r(Math.max(12, 17 * s)), lab: r(Math.max(9, 11 * s)) });
    let fh = H - 2 * fmg, fw = fh * fm.aspect;
    if (fw > W * 0.47) { fw = W * 0.47; fh = fw / fm.aspect; }
    const fx = (W - fw) / 2, fy = (H - fh) / 2;
    R.frame = { x: fx, y: fy, w: fw, h: fh };
    const Lx = m, cw = fx - gap - m, Rx = fx + fw + gap, rw = W - m - Rx;
    const ay = H - m - ring - S, acy = ay + S / 2, ry = ay - ring - g - RA, rcy = ry + RA / 2;
    // right cluster: actions row = autoplay, turbo, Spin orb (bottom-right); amounts row = play amount -/+
    // (the autoplay / turbo pair steps from 2g to g on columns too narrow for the touch sizes)
    R.spinR = { x: W - m - ring - S, y: ay, w: S, h: S };
    const pg = rw >= S + 2 * ring + 2 * B + 2 * gap ? gap : g;
    R.turbo = sq(R.spinR.x - ring - pg - B, acy, B);
    R.auto = sq(R.turbo.x - pg - B, acy, B);
    const bvw = Math.min(r(74 * s), rw - 2 * B - 2 * gap);
    const bx0 = Rx + (rw - (2 * B + bvw + 2 * g)) / 2;
    R.betDown = sq(bx0, rcy, B);
    R.betV = { x: bx0 + B + g, y: ry, w: bvw, h: RA };
    R.betUp = sq(R.betV.x + bvw + g, rcy, B);
    let top = ry;
    if (bvw < BV_MIN) { // stacked readout: the -/+ pair moves to the column ends, the readout one grid step above it
      const sh = r(R.fs + R.lab + 7);
      R.betStack = true; R.betDown.x = Rx; R.betUp.x = Rx + rw - B;
      R.betV = { x: Rx, y: ry - g - sh, w: rw, h: sh }; top = R.betV.y;
    }
    R.arm = { x: Rx, y: top - ah - g, w: rw, h: ah };
    // left cluster: heroine gallery on the LEFT (own EXP06 staging, opposite of 002!) above Balance/Win & MODES
    const mh = tb44(r(Math.min(S * 0.8, 60 * s)));
    R.modes = { x: Lx, y: acy - mh / 2, w: Math.min(cw, r(190 * s)), h: mh };
    const bw = r(cw * 0.56);
    R.bal = { x: Lx + 2, y: ry, w: bw - 2, h: RA };
    R.winR = { x: Lx + bw + gap, y: ry, w: cw - bw - gap, h: RA };
    R.barFade = r(RA * 0.7);
    R.bar = { x: 0, y: ry - R.barFade, w: W, h: H - ry + R.barFade, l: fx - gap * 0.5, r: fx + fw + gap * 0.5 };
    // right-top cluster: menu + sound at top-right corner beside the winged HALO & MISCHIEF logo emblem (and FS bar in bonus)
    R.menu = { x: W - m - B, y: m, w: B, h: B };
    R.sound = { x: W - m - B, y: m + B + gap, w: B, h: B };
    const thMax = Math.max(2 * B + gap, R.arm.y - m - g);
    const th = r(Math.min(thMax, Math.max(2 * B + gap, Math.min(H * 0.24, 112 * s))));
    const tw = Math.max(40, rw - B - 2 * g);
    R.title = { x: Rx, y: m, w: tw, h: th };
    R.titleFont = Math.min(th * 0.86, tw / 1.85);
    R.fsBar = { x: Rx, y: m, w: tw, h: Math.min(th, Math.max(2 * B + gap, r(96 * s))) };
    // heroine on the LEFT column above Balance / Win (never overlapping frame or controls)
    const hb = ry - g, hh = Math.max(0, Math.min(hb - m, cw / fm.heroAspect)), hw = hh * fm.heroAspect;
    R.hero = { x: Lx + (cw - hw) / 2, y: hb - hh, w: hw, h: hh };
  } else if (tiny) {
    const g = 3, m = g, gap = g;
    let fh = H - 2 * m, fw = fh * fm.aspect;
    if (fw > W * 0.47) { fw = W * 0.47; fh = fw / fm.aspect; }
    const fx = (W - fw) / 2, fy = (H - fh) / 2;
    R.frame = { x: fx, y: fy, w: fw, h: fh };
    const cw = fx - m - gap, Lx = m, Rx = fx + fw + gap, rw = W - m - Rx;
    const B = tb44(r(clamp(24, H * 0.125, 30))), S = r(clamp(44, Math.min(rw * 0.56, H * 0.27), 64));
    const ring = Math.max(3, Math.ceil(S * 0.065));
    Object.assign(R, { u: H / 100, g, m, ring, ico: B, pill: B, spin: S, fs: r(clamp(11, H * 0.056, 14)), lab: r(clamp(8, H * 0.04, 10)) });
    // right column bottom-up: Spin with autoplay / turbo stacked at its left, play amount row, armed cost tag
    R.spinR = { x: W - m - ring - S, y: H - m - ring - S, w: S, h: S };
    R.turbo = { x: R.spinR.x - ring - gap - B, y: H - m - B, w: B, h: B };
    R.auto = { x: R.turbo.x, y: R.turbo.y - gap - B, w: B, h: B };
    const ry = Math.min(R.auto.y, R.spinR.y - ring) - gap - B;
    R.betDown = { x: Rx, y: ry, w: B, h: B };
    R.betUp = { x: W - m - B, y: ry, w: B, h: B };
    R.betV = { x: Rx + B + 1, y: ry - 2, w: R.betUp.x - 1 - (Rx + B + 1), h: B + 4 };
    const sh = r(R.fs + R.lab + 7);
    let top = ry;
    if (R.betV.w < BV_MIN) { R.betStack = true; R.betV = { x: Rx, y: ry - gap - sh, w: rw, h: sh }; top = R.betV.y; } // stacked readout
    const ah = 22;
    R.arm = { x: Rx, y: top - gap - ah, w: rw, h: ah };
    R.bar = null;
    // left column bottom-up: win, balance, MODES; heroine occupies upper-left gallery (opposite of 002!)
    R.winR = { x: Lx, y: H - m - sh, w: cw, h: sh };
    R.bal = { x: Lx, y: R.winR.y - gap - sh, w: cw, h: sh };
    const mh = tb44(r(clamp(26, H * 0.14, 34)));
    R.modes = { x: Lx, y: R.bal.y - gap - mh, w: cw, h: mh };
    const rTopRoom = R.arm.y - gap - m;
    if (rTopRoom >= B + 28) {
      // enough height on right-top for menu/sound + title crest
      R.menu = { x: W - m - B, y: m, w: B, h: B };
      R.sound = { x: R.menu.x - gap - B, y: m, w: B, h: B };
      const ty = m + B + gap;
      R.title = { x: Rx, y: ty, w: rw, h: Math.max(20, R.arm.y - gap - ty) };
      R.titleFont = Math.min(R.title.h, rw / 1.85);
      R.fsBar = { x: Rx, y: ty, w: rw, h: R.title.h };
      const hb = R.modes.y - gap, hh = Math.max(0, Math.min(hb - m, cw / fm.heroAspect)), hw = hh * fm.heroAspect;
      R.hero = { x: Lx + (cw - hw) / 2, y: hb - hh, w: hw, h: hh };
    } else {
      // tight coarse tiny popout: menu + sound sit cleanly above MODES on left; heroine above them; title at right-top
      R.menu = { x: Lx, y: R.modes.y - gap - B, w: B, h: B };
      R.sound = { x: Lx + B + 2 * gap, y: R.menu.y, w: B, h: B };
      R.title = { x: Rx, y: m, w: rw, h: Math.max(18, R.arm.y - gap - m) };
      R.titleFont = Math.min(R.title.h, rw / 1.85);
      R.fsBar = { x: Rx, y: m, w: rw, h: R.title.h };
      const hb = R.menu.y - gap, hh = Math.max(0, Math.min(hb - m, cw / fm.heroAspect)), hw = hh * fm.heroAspect;
      R.hero = { x: Lx + (cw - hw) / 2, y: hb - hh, w: hw, h: hh };
    }
  } else {
    const g = Math.max(2, r(4 * s)), m = 2 * g, gap = 2 * g;
    const S = r(Math.max(64, 100 * s)), B = tb44(r(Math.max(32, 44 * s))), R1 = Math.max(B, r(Math.max(40, 50 * s))), tb = r(Math.max(30, 42 * s));
    const ring = Math.max(3, Math.ceil(S * 0.065));
    Object.assign(R, { u: W / 100, g, m, ring, ico: B, pill: B, spin: S, fs: r(Math.max(13, 18 * s)), lab: r(Math.max(9, 11 * s)) });
    // action row (bottom): menu / sound stacked, MODES card, autoplay / turbo stacked, Spin orb at the right;
    // the row holds the orb and its lower halo ring (the ring's top shares the amounts-row gap); on touch the row
    // grows to hold two stacked 44 px buttons when the orb is smaller than the pair
    const AH = fm && fm.coarse ? Math.max(S + ring, 2 * B + gap) : S + ring;
    const ay = H - m - AH, acy = ay + AH / 2;
    R.spinR = { x: W - m - ring - S, y: Math.min(acy - S / 2, H - m - ring - S), w: S, h: S };
    const scy = clamp(ay + g + B, R.spinR.y + S / 2, ay + AH - g - B); // the stacked pairs and the MODES card centre on the orb
    R.menu = { x: m, y: scy - g - B, w: B, h: B };
    R.sound = { x: m, y: scy + g, w: B, h: B };
    const mw = r(Math.min(150 * s, W * 0.36)), mh = tb44(r(Math.min(S * 0.7, 66 * s)));
    R.modes = { x: m + B + 3 * g, y: scy - mh / 2, w: mw, h: mh };
    R.auto = { x: R.spinR.x - ring - gap - B, y: scy - g - B, w: B, h: B };
    R.modes.w = Math.min(mw, R.auto.x - 3 * g - R.modes.x); // narrow screens: the card yields
    if (R.modes.w < 44) { R.modes.x = m + B + g; R.modes.w = Math.min(mw, R.auto.x - g - R.modes.x); } // then its side gaps step down to g
    R.turbo = { x: R.auto.x, y: scy + g, w: B, h: B };
    // amounts row: balance + win at the left, the play amount -/+ at the right above the Spin orb
    // (one grid step above the orb's halo ring for the -/+ buttons, never into the ring for the amount text)
    const ry = Math.min(ay - gap - R1, R.spinR.y - ring - Math.max(g + (R1 + B) / 2, R1)), rcy = ry + R1 / 2, bvw = r(86 * s);
    R.betUp = sq(W - m - B, rcy, B);
    R.betV = { x: R.betUp.x - g - bvw, y: ry, w: bvw, h: R1 };
    R.betDown = sq(R.betV.x - g - B, rcy, B);
    const x1 = R.betDown.x - 3 * g, bw = Math.min(r(130 * s), (x1 - m) * 0.56);
    R.bal = { x: m + 2, y: ry, w: bw, h: R1 };
    R.winR = { x: R.bal.x + bw + gap, y: ry, w: Math.max(0, x1 - (R.bal.x + bw + gap)), h: R1 };
    const ah = r(Math.max(22, 24 * s));
    R.arm = { x: R.betDown.x, y: ry - r(ah * 0.7), w: W - m - R.betDown.x, h: ah };
    R.barFade = r(R1 * 0.55); R.bar = { x: 0, y: ry - R.barFade, w: W, h: H - ry + R.barFade };
    // frame: full width above the bottom zone; the heroine band sits between the wordmark and the frame
    const fb = ry - r(ah * 0.7) - 2, bandMin = r(H * 0.1);
    let fw = W - 2 * m, fh = fw / fm.aspect;
    if (fh > fb - tb - bandMin) { fh = fb - tb - bandMin; fw = fh * fm.aspect; }
    R.frame = { x: (W - fw) / 2, y: fb - fh, w: fw, h: fh };
    R.title = { x: m, y: 0, w: W - 2 * m, h: tb };
    R.fsBar = { x: m, y: 2, w: W - 2 * m, h: tb - 4 };
    R.hero = { x: W * 0.06, y: tb + 4, w: W * 0.88, h: Math.max(0, R.frame.y - tb - 6) };
  }
  // board + chest row inside the painted frame's inner window
  const f = R.frame, inn = fm.inner;
  const ix = f.x + inn.x0 * f.w, iy = f.y + inn.y0 * f.h, iw = (inn.x1 - inn.x0) * f.w, ih = (inn.y1 - inn.y0) * f.h;
  const c = Math.floor(Math.min(iw / 5.2, ih / 6.2));
  const bw = c * 5, bx = ix + (iw - bw) / 2, gap = Math.round(c * 0.08);
  const by0 = iy + (ih - (bw + gap + c * 1.0)) / 2;
  R.inner = { x: ix, y: iy, w: iw, h: ih };
  R.cell = c; R.board = { x: bx, y: by0, w: bw, h: bw };
  R.vaults = { x: bx, y: by0 + bw + gap, w: bw, h: Math.round(c * 1.0) };
  R.full = { x: 0, y: 0, w: W, h: H };
  return R;
}
const coarsePointer = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
function layout() {
  const w = innerWidth, h = innerHeight, app = $('app');
  for (const el of [document.documentElement, document.body, app, $('stage')]) { if (el) { el.scrollLeft = 0; el.scrollTop = 0; } }
  window.scrollTo(0, 0);
  if (!G.skin) return;
  G._lw = w; G._lh = h;
  // viewport-fit=cover: keep every control inside env(safe-area-inset-*) (read from the hidden #safeProbe)
  const probe = $('safeProbe'), R = insetLayout(computeLayout, w, h, { ...G.skin.layout.frame, coarse: coarsePointer() }, parseInsets(probe && getComputedStyle(probe)));
  G.layout = R;
  app.classList.toggle('portrait', R.portrait); app.classList.toggle('landscape', !R.portrait); app.classList.toggle('tiny', R.tiny);
  const rs = document.documentElement.style;
  rs.setProperty('--u', R.u.toFixed(2) + 'px'); rs.setProperty('--spin', R.spin + 'px'); rs.setProperty('--pill', R.pill + 'px'); rs.setProperty('--ico', R.ico + 'px'); rs.setProperty('--fs', R.fs + 'px');
  rs.setProperty('--lab', R.lab + 'px'); rs.setProperty('--mh', Math.round(R.modes.h) + 'px');
  rs.setProperty('--th', Math.round(R.titleFont || R.title.h) + 'px'); rs.setProperty('--cw', R.cell + 'px');
  rs.setProperty('--g', R.g + 'px'); rs.setProperty('--ring', R.ring + 'px'); // 1.7 grid unit + the Spin halo ring footprint
  if (!$('frameArt').hasAttribute('src')) $('frameArt').src=G.skin.assets.frame;
  px($('frameArt'), R.frame); if ($('frameSheen')) px($('frameSheen'), R.frame); px($('boardBack'), { x: R.inner.x - 2, y: R.inner.y - 2, w: R.inner.w + 4, h: R.inner.h + 4 });
  px($('boardStage'), R.board); px($('vaults'), R.vaults); px($('heroWrap'), R.hero);
  for (const id of ['topbar', 'ctrlL', 'ctrl', 'info']) px($(id), R.full);
  px($('btnMenu'), R.menu); px($('btnSound'), R.sound); px($('title'), R.title);
  px($('btnModes'), R.modes); px($('btnAuto'), R.auto); px($('btnTurbo'), R.turbo); px($('btnSpin'), R.spinR);
  px($('betDown'), R.betDown); px($('betUp'), R.betUp); px($('stBet'), R.betV); px($('stBalance'), R.bal); px($('stWin'), R.winR); px($('armTag'), R.arm);
  $('stBet').classList.toggle('stack', R.betStack); // F2: the readout row above the -/+ pair (narrow touch columns)
  const hb = $('hudBar').style;
  if (R.bar) { hb.display = ''; px($('hudBar'), R.bar); hb.setProperty('--fade', R.barFade + 'px'); hb.setProperty('--gl', R.bar.l != null ? Math.round(R.bar.l) + 'px' : '-1px'); hb.setProperty('--gr', R.bar.r != null ? Math.round(R.bar.r) + 'px' : '-1px'); $('hudBar').classList.toggle('split', R.bar.l != null); } else hb.display = 'none';
  placeReplayTag(R); // F5: the replay notice sat under the title, over the board / menu / sound on most sizes
  px($('fsBar'), R.fsBar);
  $('banner').style.left = Math.round(R.frame.x + R.frame.w / 2) + 'px';
  $('banner').style.top = Math.round(R.board.y + R.cell * 0.4) + 'px';
  const fw = $('floatWin').style; fw.left = Math.round(R.board.x + R.board.w / 2) + 'px'; fw.top = Math.round(R.board.y + R.board.h * 0.45) + 'px';
  if (hero && hero.layout) hero.layout(R.hero.w, R.hero.h, R.portrait, G.skin.layout.frame.heroAspect); // cut-out rig: fits its motion envelope
  else if (R.portrait) for (const im of $('heroWrap').querySelectorAll('img.hero-img')) { const iw = Math.min(R.hero.w, R.hero.h * 2.8 * G.skin.layout.frame.heroAspect); im.style.width = iw + 'px'; im.style.left = ((R.hero.w - iw) / 2) + 'px'; }
  else for (const im of $('heroWrap').querySelectorAll('img.hero-img')) { im.style.width = ''; im.style.left = ''; }
  pickBackgrounds(R.portrait, w, h);
  board && board.setCellSize(R.cell, R.cell);
  $('board').style.setProperty('--cw', R.cell + 'px'); $('vaults').style.setProperty('--cw', R.cell + 'px');
  const dpr = devicePixelRatio || 1;
  fx && fx.resize(w, h, dpr);
  bgFx && bgFx.resize(w, h);
  fitLabels();
}
// one-line labels shrink to fit their control instead of being cut (any language / amount)
function fitLabels() {
  for (const el of document.querySelectorAll('#btnModes .fl,#modeNow,#fsTitle,#fsCount,#fsWin,.stat label')) fitText(el);
  if (hud) hud.refit();
  if (G.layout) placeReplayTag(G.layout);
  if (G.replay && !G.busy && G.replayLabel) setReplaySpin(G.replayLabel);
}
// F5 (1.7.0-dev.5 replay views): a replay hides MODES, AUTO and the bet steppers, so its notice ("Replay - no wallet
// actions") takes the free MODES slot: a pill as wide as its text, at most the slot, wrapping (balanced) and shrinking
// (never below 7px) until it fits the slot height, centred on the slot. It used to sit under the title and covered
// the board frame (800x450, 640x360), the menu / sound buttons and the board (400x225, 480x270) or the heroine (425x812).
function placeReplayTag(R) {
  const el = $('replayTag'), s = el.style, slot = R.modes;
  s.left = Math.round(slot.x) + 'px'; s.top = Math.round(slot.y) + 'px'; s.maxWidth = Math.round(slot.w) + 'px'; s.fontSize = '';
  if (el.hidden || !el.textContent) return;
  let fs = parseFloat(getComputedStyle(el).fontSize) || 11;
  while (fs > 7 && (el.offsetHeight > slot.h + 0.5 || el.scrollWidth > el.clientWidth + 0.5)) { fs = Math.max(7, fs - 0.5); s.fontSize = fs + 'px'; }
  s.top = Math.round(slot.y + Math.max(0, (slot.h - el.offsetHeight) / 2)) + 'px';
}
function pickBackgrounds(portrait, w, h) {
  const a = G.skin.assets, physMax = Math.max(w, h) * Math.min(2, devicePixelRatio || 1);
  const use5k = !portrait && physMax > 2560;
  const tier = physMax <= 960 ? '960' : (use5k && a.backgroundLandscape5k ? '5k' : '');
  const k = (portrait ? 'Portrait' : 'Landscape') + tier;
  const base = a['background' + k] || a['background' + (portrait ? 'Portrait' : 'Landscape')];
  const bonus = a['bonusBackground' + k] || a['bonusBackground' + (portrait ? 'Portrait' : 'Landscape')];
  if ($('bgScene').dataset.src !== base) { $('bgScene').src = base; $('bgScene').dataset.src = base; }
  // 3-layer parallax cloud/citadel layers (mid + fore): HD (2740px) for <=2560px, 5K (5480px) for >2560px DPR2
  const setPar = (id, src) => {
    const el = $(id);
    if (!el) return;
    if (!src) { el.hidden = true; return; }
    el.hidden = false;
    if (el.dataset.src !== src) { el.src = src; el.dataset.src = src; }
  };
  const parMidBase = use5k ? a.parallaxMidBase : (a.parallaxMidBaseHd || a.parallaxMidBase);
  const parForeBase = use5k ? a.parallaxForeBase : (a.parallaxForeBaseHd || a.parallaxForeBase);
  const parMidBonus = use5k ? a.parallaxMidBonus : (a.parallaxMidBonusHd || a.parallaxMidBonus);
  const parForeBonus = use5k ? a.parallaxForeBonus : (a.parallaxForeBonusHd || a.parallaxForeBonus);
  setPar('bgParMidBase', parMidBase);
  setPar('bgParForeBase', parForeBase);
  if (G.bonusReady) {
    if ($('bgBonus').dataset.src !== bonus) { $('bgBonus').src = bonus; $('bgBonus').dataset.src = bonus; }
    setPar('bgParMidBonus', parMidBonus);
    setPar('bgParForeBonus', parForeBonus);
  }
  G.bonusSrc = bonus;
  G.parMidBonusSrc = parMidBonus;
  G.parForeBonusSrc = parForeBonus;
}

function applySkin(skin) {
  const errs = validateSkin(skin);
  if (errs.length) throw new Error('skin invalid: ' + errs.join('; '));
  G.skin = skin;
  t.setTerms((skin.terms || {})[t.lang] || (skin.terms || {}).en);
  relabel();
  const p = skin.palette, r = document.documentElement.style;
  r.setProperty('--panel', p.panel); r.setProperty('--edge', p.panelEdge); r.setProperty('--text', p.text); r.setProperty('--muted', p.muted); r.setProperty('--accent', p.accent); r.setProperty('--danger', p.danger);
  const a = skin.assets;
  if (G.layout) $('frameArt').src = a.frame;
  $('btnModes').style.setProperty('--chest', `url("${a.chestClosed}")`);
  $('app').style.setProperty('--chest-open', `url("${a.chestOpen}")`); // bonus intro chest row
  $('app').style.setProperty('--win-emblem', `url("${a.symbols.HALO}")`); // own painted halo, not donor art
  if (a.winEmblem) $('app').style.setProperty('--win-emblem-crest', `url("${a.winEmblem}")`);
  if (a.winEmblemMega) $('app').style.setProperty('--win-emblem-mega', `url("${a.winEmblemMega}")`);
  if (a.bonusPlaque) $('app').style.setProperty('--bonus-plaque', `url("${a.bonusPlaque}")`);
  if (a.logoCrest) $('app').style.setProperty('--logo-crest', `url("${a.logoCrest}")`);
  const hw = $('heroWrap');
  if (hero) { hero.dispose ? hero.dispose() : hero.stop(); }
  hero=new SpineScene(hw,a,clock);
  board.spine=hud.spine=hero;
  hero.start();
  if (G.layout) layout();
  const tp = skin.title.split(/\s+&\s+/);
  $('title').classList.toggle('night-wordmark', skin.id === 'mischief-night');
  $('title').innerHTML = tp.length === 2 ? `<span class="w1">${esc(tp[0])}</span> <span class="l2"><span class="amp">&amp;</span> <span class="w2">${esc(tp[1])}</span></span>` : esc(skin.title);
  if ($('splashTitle')) $('splashTitle').innerHTML = tp.length === 2 ? `<span>${esc(tp[0])}</span> <span class="w2">&amp; ${esc(tp[1])}</span>` : esc(skin.title);
  document.title = skin.title;
  board.setSkin(skin); fx.setColors(p); bgFx && bgFx.setColors(p); audio.setProfile(skin.audio, a.audio);
  if (splashScene) splashScene.setSkin(skin);
  player = new RoundPlayer({ board, hero, hud, fx, audio, clock, t, modeName, maxWinWire: Math.round(G.cfg.maxWinX * 100), onMood: (m) => bgFx && bgFx.setMood(m) });
}
let splashDone = false, splashAutoTimer = null, splashStartedAt = performance.now(), splashAudioMuted = true;
function initSplashScene() {
  splashStartedAt = performance.now();
  const skipSplash = new URLSearchParams(location.search).get('nosplash') === '1';
  if (skipSplash) return;
  const cv = $('splashCanvas');
  if (cv && !splashScene) {
    splashScene = new SplashScene(cv, { skin: G.skin, reducedMotion: clock.reduced });
    splashScene.start();
  }
  const audioBtn = $('splashAudio');
  if (audioBtn && !audioBtn.dataset.bound) {
    audioBtn.dataset.bound = '1';
    audioBtn.setAttribute('aria-pressed', 'false');
    audioBtn.onclick = (e) => {
      e.stopPropagation();
      splashAudioMuted = !splashAudioMuted;
      const ic = audioBtn.querySelector('.spk');
      if (ic) ic.classList.toggle('off', splashAudioMuted);
      audioBtn.setAttribute('aria-pressed', String(!splashAudioMuted));
      if (!splashAudioMuted) {
        audio.ensure();
        audio.setMuted(false);
        audio.playMusic('base');
        audio.sfxPlay('splashIntro');
        soundIcon();
      } else {
        audio.setMuted(true);
        soundIcon();
      }
    };
  }
}
function closeSplash(instant = false) {
  if (splashDone) return;
  splashDone = true;
  clearTimeout(splashAutoTimer);
  $('app')?.classList.remove('booting');
  bgFx.start();
  const sp = $('splash');
  if (splashScene) { splashScene.stop(); hero.stepAndRender(0); }
  const cleanup = () => {
    if (splashScene) { splashScene.dispose(); splashScene = null; }
    const cv = $('splashCanvas');
    if (cv) cv.remove();
    if (sp) sp.hidden = true;
  };
  if (instant) cleanup(); else setTimeout(cleanup, 420);
}
async function finishSplash({ instant = false } = {}) {
  if(splashScene) await splashScene.waitReady();
  const holdMode = new URLSearchParams(location.search).get('splash') === '1';
  const skipSplash = new URLSearchParams(location.search).get('nosplash') === '1';
  const playBtn = $('splashPlay');
  if (playBtn) {
    playBtn.textContent = t('replayPlay') !== 'replayPlay' ? t('replayPlay') : 'Play';
    playBtn.hidden = false;
    playBtn.onclick = () => { audio.ensure(); closeSplash(false); };
  }
  if (instant || skipSplash || clock.reduced) { closeSplash(true); return Promise.resolve(); }
  if (holdMode) {
    return new Promise((res) => {
      const done = () => { closeSplash(); res(); };
      if (playBtn) playBtn.onclick = () => { audio.ensure(); done(); };
    });
  }
  // Natural exit at nearest cue point AFTER both heroine rigs & winged logo appear (first cue 2.4s)
  // or immediate exit when the player presses Play.
  return new Promise((res) => {
    let resolved = false;
    const done = () => { if (resolved) return; resolved = true; closeSplash(); res(); };
    if (playBtn) playBtn.onclick = () => { audio.ensure(); done(); };
    const curS = Math.max(splashScene ? splashScene.t : 0, (performance.now() - splashStartedAt) / 1000);
    const firstCue = SPLASH_EXIT_CUES_S[0];
    // Once both heroines & logo have completed their reveal (>= firstCue - 0.12s) and assets are ready,
    // exit cleanly in 120ms rather than stalling an extra 2.5s for a distant cue beat!
    const waitMs = curS >= firstCue - 0.12 ? 120 : Math.max(120, Math.round((firstCue - curS) * 1000));
    splashAutoTimer = setTimeout(done, waitMs);
  });
}
function decodeImgEl(img, timeoutMs = 6000) {
  if (!img || (!img.getAttribute('src') && !img.src)) return Promise.resolve();
  const wait = img.complete
    ? Promise.resolve()
    : new Promise((res) => { img.addEventListener('load', res, { once: true }); img.addEventListener('error', res, { once: true }); });
  const work = wait.then(() => (img.naturalWidth > 0 && typeof img.decode === 'function' ? img.decode().catch(() => {}) : undefined));
  return Promise.race([work, new Promise((res) => setTimeout(res, timeoutMs))]);
}
function preloadAndDecode(urls, timeoutMs = 6000) {
  const uniq = [...new Set((urls || []).filter(Boolean))];
  return Promise.all(uniq.map((u) => {
    const img = new Image();
    img.decoding = 'sync';
    img.src = u;
    return decodeImgEl(img, timeoutMs);
  }));
}
function rigUrls(rig) {
  if (!rig) return [];
  const out = [];
  for (const l of rig.layers || []) if (l && l.src) out.push(l.src);
  for (const f of Object.values(rig.faces || {})) if (f && f.src) out.push(f.src);
  if (rig.blink && rig.blink.src) out.push(rig.blink.src);
  for (const m of Object.values(rig.mouths || {})) if (m && m.src) out.push(m.src);
  return out;
}
async function readyFontsAndBase() {
  const a = G.skin && G.skin.assets ? G.skin.assets : {};
  const urls = [
    $('bgScene')?.dataset?.src,
    $('bgParMidBase')?.dataset?.src,
    $('bgParForeBase')?.dataset?.src,
    a.frame,
    a.chestClosed,
    a.chestOpen,
    a.logoCrest,
    ...(a.heroineRig ? [] : [a.heroine]),
    ...Object.values(a.symbols || {}),
    ...rigUrls(a.heroineRig?.heroine)
  ];
  const fonts = document.fonts?.ready ? Promise.race([document.fonts.ready.catch(() => {}), new Promise((r) => setTimeout(r, 2500))]) : Promise.resolve();
  await Promise.all([fonts, preloadAndDecode(urls)]);
  const domImgs = [...document.querySelectorAll('#stage img[src]')].map((el) => decodeImgEl(el));
  await Promise.all(domImgs);
  if (hero && hero.warmTextures) {
    await hero.warmTextures('angel', { coreOnly: true, timeoutMs: 2500 });
    if (!splashScene) hero.stepAndRender?.(0);
  }
}
// Secondary art (win emblems, devil continuous rig, bonus scene) loads staggered after first paint or on first bonus.
function loadBonusArt() {
  if (G.bonusPromise) return G.bonusPromise;
  G.bonusReady = true;
  const a = G.skin && G.skin.assets ? G.skin.assets : {};
  const pmBon = G.parMidBonusSrc || a.parallaxMidBonusHd || a.parallaxMidBonus;
  const pfBon = G.parForeBonusSrc || a.parallaxForeBonusHd || a.parallaxForeBonus;
  const cssOnlyUrls = [...new Set([
    a.winEmblem, a.winEmblemMega, a.bonusPlaque,
    ...(a.heroineRig ? [] : [a.heroineBonus]),
  ].filter(Boolean))];
  G.bonusPromise = (async () => {
    for (const u of cssOnlyUrls) {
      const tmp = new Image();
      tmp.decoding = 'async';
      tmp.src = u;
      await decodeImgEl(tmp, 3500);
      await new Promise((r) => setTimeout(r, 20));
    }
    if (hero && hero.loadBonus) hero.loadBonus();
    else { const d = $('heroWrap').querySelector('img.devil'); if (d && d.dataset.src) d.src = d.dataset.src; }
    const domPairs = [
      [$('bgBonus'), G.bonusSrc],
      [$('bgParMidBonus'), pmBon],
      [$('bgParForeBonus'), pfBon],
    ];
    for (const [el, src] of domPairs) {
      if (!el || !src) continue;
      el.decoding = 'async';
      if (el.dataset.src !== src) { el.src = src; el.dataset.src = src; }
      await decodeImgEl(el, 3500);
      await new Promise((r) => setTimeout(r, 20));
    }
    if (hero && hero.warmTextures) {
      await hero.warmTextures('angel', { coreOnly: false, timeoutMs: 4000 });
      await hero.warmTextures('devil', { coreOnly: false, timeoutMs: 4000 });
    }
    G.bonusDone = true;
  })();
  return G.bonusPromise;
}

// Affordability (DESIGN-SYSTEM.md section 7): before any press the player sees that the armed play costs more
// than the balance - the Spin orb dims, the play amount and cost tag turn danger-rose and the orb's accessible
// name says so. A press still explains it (toast) and sends no request; unaffordable mode cards are marked and
// never open a purchase confirmation.
function balanceMicro() { return G.life && G.life.balance ? BigInt(G.life.balance.amount) : null; }
function affordable(id) { const b = balanceMicro(); return b == null || costMicro(baseMicro(), modeInfo(id).cost) <= b; }
function updateShort() {
  const app = $('app'), sp = $('btnSpin'); if (!app || !sp || !G.cfg) return;
  const unavailable = !modeAllowed(G.spinMode);
  const short = !G.replay && !G.busy && !G.auto && (unavailable || !affordable(G.spinMode));
  app.classList.toggle('short', short); sp.setAttribute('aria-disabled', String(short));
  const label = $('spinLabel').textContent || t('spin');
  sp.setAttribute('aria-label', short ? `${label} - ${unavailable ? t('limits') : t('short')}` : label);
}
function refreshSpin() {
  // A round resumed after a reload plays under its own mode (G.showMode, set by presentAndSettle): the MODES pill,
  // the cost line and the armed tint name it exactly as before the reload; the armed bet mode G.spinMode is untouched.
  const m = (G.busy && G.showMode) || G.spinMode;
  // Spin orb: icon when idle / busy (the icon turns while a round plays; a press skips), "STOP n" inside
  // the orb during autoplay. The real cost of an armed mode shows on the cost tag above the play amount.
  // A bought feature is paid once: its cost tag hides while that round plays (the FS bar names the bonus).
  const armed = m !== 'BASE', tag = armed && !(G.busy && BUY_MODES.includes(m));
  hud.setSpin(G.auto ? `${t('stop')} ${G.auto}` : G.busy ? (clock.skip ? '…' : t('skip')) : t('spin'), armed ? `${modeName(m)} · ${costText(m)}` : costText('BASE'), G.busy, G.auto ? 'auto' : G.busy ? 'busy' : 'idle', tag);
  hud.setBet(baseMicro());
  if ($('modeNow').textContent !== modeName(m)) { $('modeNow').textContent = modeName(m); fitText($('modeNow')); }
  $('btnModes').classList.toggle('armed', armed);
  $('betDown').disabled = G.locked || G.busy || G.betIdx <= 0; $('betUp').disabled = G.locked || G.busy || G.betIdx >= G.betLevels.length - 1;
  $('btnModes').disabled = G.locked || G.busy; $('btnAuto').disabled = G.locked || (G.busy && !G.auto); $('btnSpin').disabled = G.locked;
  if (G.labelsReady) { $('btnAuto').setAttribute('aria-label', G.auto ? `${t('stop')} (${G.auto})` : t('autoplay')); $('btnAuto').setAttribute('aria-pressed', String(!!G.auto)); }
  updateShort();
  renderJurisdictionStatus();
}

function showError(err, retry, atLaunch = false) {
  hero && hero.setPose('error', 2); audio.sfxPlay('error');
  const code = err && err.code;
  const msg = code === 'ERR_IPB' ? t('insufficient')
    : code === 'ERR_TIMEOUT' ? t('connTimeout')
    : code === 'ERR_NETWORK' ? t(atLaunch ? 'connFail' : 'connLost')
    : code === 'ERR_IS' || code === 'ERR_ATE' ? t('sessionError')
    : code === 'ERR_LOCKED' ? t('roundActive')
    : code === 'ERR_GLE' ? t('limits')
    : code === 'ERR_ACT' ? t('tooFast')
    : t('error');
  const actions = [];
  if (retry) actions.push({ label: t('retry'), run: retry });
  if (code !== 'ERR_IPB') actions.push({ label: t('reload'), run: () => location.reload() });
  hud.toast(msg, actions);
}

async function presentAndSettle(round, { resumed = false } = {}) {
  G.busy = true; G.showMode = resumed && round.mode && modeInfo(String(round.mode)) ? String(round.mode) : null; refreshSpin(); clock.skip = false;
  if (G.roundStartedAt == null) G.roundStartedAt = performance.now();
  hud.setBase(BigInt(round.amount));
  if (resumed) hud.banner(t('resuming'), 2200);
  let res;
  try { res = await player.play(round.state, { onPhase: bonusScene }); } catch (e) { console.error(e); showError({ code: 'ERR_STATE' }); }
  if ($('app').classList.contains('bonus')) { audio.playMusic('base'); await bonusScene('base'); } // error recovery
  // The server's payoutMultiplier is the money truth: should a book's final figure ever disagree,
  // the win meter shows the server value (docs/MUSE-REVIEW.md, lesson M03-4).
  const srv = Number(round.payoutMultiplier);
  if (res && round.payoutMultiplier != null && Number.isSafeInteger(srv) && srv >= 0 && srv !== res.payout) { hud.setWin(srv); res = { ...res, payout: srv, bookPayout: res.payout, mismatch: true }; }
  G.lastRound = { betID: round.betID, mode: round.mode, payoutMultiplier: round.payoutMultiplier, presented: res };
  // F-K: this is a real elapsed-time gate, independent of Turbo / Skip / reduced motion.
  // A local 3000 value means 3000ms for the gate repro; upstream docs do not
  // explicitly settle the general unit convention, so that remains an open gate.
  const minimumWait = minimumRoundRemainingMs(J(), G.roundStartedAt, performance.now());
  if (minimumWait) await new Promise((resolve) => setTimeout(resolve, minimumWait));
  let st = await G.life.settle(round);
  // Lost or browser-retried end-round reply: one automatic, idempotent re-check with the RGS
  // (authenticate shows whether the round is still open) before the player is asked anything.
  if (st.error) { const r2 = await G.life.retrySettle(); if (r2.ok) st = r2; }
  if (st.error) {
    const retryEnd = async () => {
      const r2 = await G.life.retrySettle();
      if (r2.ok) {
        if (G.life.balance) await hud.setBalance(BigInt(G.life.balance.amount), clock.skip);
        finishRound();
      } else {
        showError(r2.error || st.error, retryEnd);
      }
    };
    showError(st.error, retryEnd);
    G.busy = false; G.showMode = null; G.auto = 0; refreshSpin(); return false;
  }
  if (G.life.balance) await hud.setBalance(BigInt(G.life.balance.amount), clock.skip);
  if (!G.replay) {
    const modeCost = modeInfo(round.mode)?.cost ?? round.costMultiplier ?? 1;
    G.jurNet += BigInt(round.payout || 0) - BigInt(round.amount) * BigInt(modeCost);
    renderJurisdictionStatus();
  }
  finishRound();
  return res;
}
let idleTimer = null;
function scheduleIdle() {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    idleTimer = null;
    if (!G.busy && !G.locked && !clock.reduced && !document.hidden && $('modal')?.hidden && $('overlay')?.hidden) {
      if (hero && hero.pulseIdle) hero.pulseIdle();
      const hw = $('heroWrap'); if (fx && hw) fx.burst(hw, 6);
      board && board.pulseIdleHighSymbol?.();
    }
    scheduleIdle();
  }, 10000);
}
function bumpIdle() {
  if (G.busy) { if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; } return; }
  scheduleIdle();
}
function finishRound() {
  hud.flushMoney();
  G.busy = false; G.showMode = null; clock.skip = false; G.rounds++;
  if (G.rounds % 5 === 0 && typeof performance !== 'undefined' && performance.clearResourceTimings) performance.clearResourceTimings();
  G.roundStartedAt = null;
  $('app')?.classList.remove('anticipate');
  bgFx && bgFx.setMood('idle');
  hud.setBase(baseMicro());
  if (!['BASE', 'SERAPH_BOOST', 'ARCHANGEL_SURGE'].includes(G.spinMode)) G.spinMode = 'BASE';
  refreshSpin();
  bumpIdle();
}

// Launch failed (no/invalid rgs_url, authenticate or replay fetch error): nothing may look
// playable - every betting control is disabled and Space does nothing; Reload is offered.
function lockPlay() {
  G.locked = true; G.auto = 0;
  if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
  for (const id of ['btnSpin', 'betDown', 'betUp', 'btnModes', 'btnAuto']) $(id).disabled = true;
}
async function spin(fromAutoStart = false) {
  if (G.locked) return;
  if (G.replay) return replayRun();
  // The spin button doubles as STOP while autoplay is counting down (label shows "STOP n").
  // The call that STARTS an autoplay chain passes fromAutoStart and must not stop itself.
  if (!fromAutoStart && !G.busy && G.auto > 0) { G.auto = 0; refreshSpin(); bumpIdle(); return; }
  if (G.busy) {
    if (G.auto && !fromAutoStart) { G.auto = 0; refreshSpin(); return; } // first press stops autoplay
    if (!J().disabledSlamstop) { clock.skip = true; audio.stopRoundCues(); if (hero && hero.cancelPose) hero.cancelPose(); } refreshSpin(); return;
  }
  if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
  hud.hideToast();
  // Recover seamlessly if a prior network/timeout error left lifecycle in ERROR state (never deadlocks Spin!)
  if (G.life && G.life.state === 'ERROR') {
    G.busy = true; refreshSpin();
    if (G.life.round) {
      const rs = await G.life.retrySettle();
      if (rs.ok) {
        if (G.life.balance) await hud.setBalance(BigInt(G.life.balance.amount), clock.skip);
        finishRound();
      } else {
        G.busy = false; refreshSpin();
        showError(rs.error || {}, () => spin());
        return;
      }
    } else {
      const resumed = await resync();
      if (resumed) return;
      if (G.life.state === 'ERROR') { G.busy = false; refreshSpin(); showError(G.life.lastError || {}, () => recover()); return; }
      G.busy = false; refreshSpin();
    }
  }
  const mode = G.spinMode;
  if (!modeAllowed(mode)) {
    G.auto = 0; G.spinMode = SPIN_MODES.find(modeAllowed) || 'BASE';
    showError({ code: 'ERR_GLE' }); refreshSpin(); return;
  }
  const info = modeInfo(mode), cost = costMicro(baseMicro(), info.cost);
  const bal = G.life.balance ? BigInt(G.life.balance.amount) : 0n;
  // A one-shot feature that did not start is disarmed: it must never fire later from a
  // single Spin press without its confirmation.
  const disarm = () => { if (BUY_MODES.includes(G.spinMode)) G.spinMode = 'BASE'; };
  if (cost > bal) { G.auto = 0; disarm(); showError({ code: 'ERR_IPB' }); refreshSpin(); return; } // no request sent
  audio.ensure(); setTimeout(() => { audio.playMusic('base'); audio.sfxPlay('click'); }, 0);
  G.roundStartedAt = performance.now();
  G.busy = true; refreshSpin();
  hud.setBase(baseMicro());
  const p = await G.life.play(baseMicro(), mode);
  if (p.rejected) { G.busy = false; disarm(); refreshSpin(); return; }
  if (p.error) {
    G.auto = 0; disarm();
    // A clear rejection (insufficient balance, limits, rate limit): no round was created.
    if (['ERR_IPB', 'ERR_GLE', 'ERR_ACT'].includes(p.error.code)) { G.busy = false; refreshSpin(); showError(p.error); return; }
    // Otherwise the outcome is unknown (lost reply, a browser-retried duplicate, server error):
    // re-sync with the RGS at once (still busy); a round it holds open is replayed and settled once.
    if (await resync()) return;
    G.busy = false; refreshSpin();
    showError(p.error, () => recover()); return;
  }
  hud.setBalance(BigInt(p.balance.amount));
  const res = await presentAndSettle(p.round);
  if (G.auto > 0) {
    G.auto--;
    const hadFeature = res && res.fsMode;
    if (hadFeature && G.autoStopFeature) G.auto = 0;
    refreshSpin();
    if (G.auto > 0) setTimeout(() => { if (G.auto > 0 && !G.busy) spin(true); }, clock.d(350));
  }
}

async function resync() {
  const b = await G.life.boot();
  if (b.error) return false;
  applyJurisdiction(); relabel();
  hud.setBalance(BigInt(G.life.balance.amount));
  if (b.resumed) { await presentAndSettle(b.round, { resumed: true }); return true; }
  return false;
}
async function recover() {
  // Response-loss / reconnect: re-authenticate; if the server still has the round active, replay and settle it once.
  const b = await G.life.boot();
  if (b.error) { showError(b.error, () => recover()); return; }
  applyJurisdiction(); relabel();
  hud.setBalance(BigInt(G.life.balance.amount));
  if (b.resumed) await presentAndSettle(b.round, { resumed: true });
  else { finishRound(); }
}

// One description per mode, derived from game-config (math model + certificate), used by
// the modes panel and the rules so both always agree with the math.
function modeDesc(id) {
  const m = modeInfo(id) || {}, fs = m.fs || {}, halo = G.skin.symbols.HALO, base = modeName('BASE');
  switch (id) {
    case 'BASE': return t('descBase', { halo, fs: modeName(fs.variant) });
    case 'SERAPH_BOOST': return t('descChance', { base, fs: modeName(fs.variant || 'HALO_AWAKENING') });
    case 'ARCHANGEL_SURGE': return t('descChance2', { base, fs: modeName(fs.variant || 'HALO_AWAKENING') });
    case 'HALO_AWAKENING': return t('descFeature', { fs: modeName(fs.variant), n: fs.spins });
    case 'DIVINE_RADIANCE': return t('descSuper', { fs: modeName(fs.variant), n: fs.spins, x: fs.minVault });
    case 'LOCKET_BREACH': case 'MISCHIEF_DOMINION': return t('descRaid', { n: m.keys, x: m.keyMin });
    case 'VELVET_BOX': {
      const br = m.branches || [];
      const odds = br.map((b) => `${modeName(b.variant)} \u2066${b.percent.toFixed(2)}%\u2069`).join(' · ');
      const epic = br.find((b) => b.rule === 'MID3');
      return t('mysteryInfo', { odds }) + (epic ? ' ' + t('descEpic', { fs: modeName(epic.variant), n: epic.spins, x: epic.minVault }) : '');
    }
    default: return '';
  }
}
const BUY_MODES = ['HALO_AWAKENING', 'LOCKET_BREACH', 'DIVINE_RADIANCE', 'VELVET_BOX', 'MISCHIEF_DOMINION'];
const SPIN_MODES = ['BASE', 'SERAPH_BOOST', 'ARCHANGEL_SURGE'];
// Card art for the feature cards: painted skin assets only (halo symbol / chest art).
function modeArt(id) {
  const a = G.skin.assets, img = (src, c = '') => `<i class="ma${c}" style="background-image:url('${esc(src)}')"></i>`;
  switch (id) {
    case 'HALO_AWAKENING': return img(a.symbols.HALO);
    case 'DIVINE_RADIANCE': return img(a.chestOpen, ' glow');
    case 'LOCKET_BREACH': return img(a.chestClosed);
    case 'MISCHIEF_DOMINION': return img(a.chestClosed, ' l') + img(a.chestClosed, ' c') + img(a.chestClosed, ' r');
    case 'VELVET_BOX': return img(a.symbols.HALO, ' q');
    default: return '';
  }
}
// Short key facts for a feature card (the full description is shown in the confirmation).
function modeFacts(id) {
  const m = modeInfo(id) || {}, fs = m.fs || {}, nb = (x) => x.replace(/ (?=\S+$)/, '\u00a0'), min = (x) => t('factMin', { x }).replace(/ /g, '\u00a0');
  const join = (a) => a.join('\u00a0· ');
  switch (id) {
    case 'HALO_AWAKENING': return t('factSpins', { n: fs.spins });
    case 'DIVINE_RADIANCE': return join([t('factSpins', { n: fs.spins }), min(fs.minVault)]);
    case 'LOCKET_BREACH': case 'MISCHIEF_DOMINION': return join([nb(t(m.keys === 1 ? 'factKey' : 'factKeys', { n: m.keys })), min(m.keyMin)]);
    case 'VELVET_BOX': return (m.branches || []).map((b) => `${modeName(b.variant)} \u2066${b.percent.toFixed(2)}%\u2069`).join(' · ');
    default: return modeDesc(id);
  }
}
function openModes() {
  const groups = [['spinMode', SPIN_MODES.filter(modeAllowed), 'spinm']];
  const availableBuys = BUY_MODES.filter(modeAllowed);
  if (availableBuys.length) groups.push(['buyFeature', availableBuys, 'buym']);
  const card = (id, kind) => {
    const on = G.spinMode === id, info = modeInfo(id), short = !affordable(id);
    return `<button class="mode ${kind === 'buym' ? 'buy' : 'sm'}${on ? ' active' : ''}${short ? ' short' : ''}" data-m="${id}"${on ? ' autofocus aria-current="true"' : ''}${short ? ' aria-disabled="true"' : ''}>`
      + `<b class="mn">${esc(modeName(id))}</b>`
      + (kind === 'buym' ? `<span class="art" aria-hidden="true">${modeArt(id)}</span>` : '')
      + `<em class="price"><strong>${esc(costText(id))}</strong><i>×${info.cost}</i></em>`
      + `<span class="mf">${esc(modeFacts(id))}</span>`
      + (on ? `<u class="on">${esc(t('active'))}</u>` : '') + (short ? `<s class="nf">${esc(t('short'))}</s>` : '') + '</button>';
  };
  const html = `<div class="mhead"><h2>${esc(t('modesTitle'))}</h2><button class="mx" data-a="close" aria-label="${esc(t('close'))}">×</button></div>`
    + groups.map(([g, ids, kind]) => `<p class="grp">${esc(t(g))}</p><div class="modes ${kind}">${ids.map((id) => card(id, kind)).join('')}</div>`).join('');
  hud.modal(html, (root, close) => {
    root.querySelector('[data-a=close]').onclick = close;
    let picked = false;
    root.querySelectorAll('[data-m]').forEach((b) => (b.onclick = async () => {
      if (picked || G.busy) return;
      const id = b.dataset.m, info = modeInfo(id);
      if (!modeAllowed(id)) { showError({ code: 'ERR_GLE' }); return; }
      if (!affordable(id)) { showError({ code: 'ERR_IPB' }); return; } // marked card: explain, keep the panel, no confirmation
      picked = true;
      close();
      if (info.cost > 2) {
        const body = t('activateFor', { mode: modeName(id), cost: costText(id) }) + ' ' + t('confirmMult', { x: info.cost });
        const ok = await hud.confirm(modeName(id), body, t('confirm'), { art: BUY_MODES.includes(id) ? modeArt(id) : '', desc: modeDesc(id) });
        if (!ok) return;
      }
      if (G.busy) return;
      G.spinMode = id; refreshSpin();
      if (!SPIN_MODES.includes(id)) spin(true);
    }));
  }, 'wide modesbox');
}

function openAuto() {
  if (G.auto) { G.auto = 0; refreshSpin(); return; }
  const html = `<h2>${esc(t('autoplay'))}</h2><p>${esc(t('rounds'))}</p><div class="modes">${[10, 25, 50, 100].map((n) => `<button class="mode" data-n="${n}"><b>${n}</b><em>${esc(modeName(G.spinMode))} · ${esc(costText(G.spinMode))}</em></button>`).join('')}</div><label class="set"><span>${esc(t('stopOnFeature'))}</span><input type="checkbox" id="aStop" ${G.autoStopFeature ? 'checked' : ''}></label><div class="row"><button class="btn" data-a="close">${esc(t('cancel'))}</button></div>`;
  hud.modal(html, (root, close) => {
    root.querySelector('[data-a=close]').onclick = close;
    root.querySelectorAll('[data-n]').forEach((b) => (b.onclick = () => { G.autoStopFeature = root.querySelector('#aStop').checked; G.auto = Number(b.dataset.n); close(); refreshSpin(); spin(true); }));
  });
}

function openSound() {
  const html = `<h2>${esc(t('sound'))}</h2>
  <div class="set"><span id="lMute">${esc(t('sound'))}</span><button class="btn" id="sMute" aria-labelledby="lMute sMute">${esc(audio.muted ? t('off') : t('on'))}</button></div>
  <label class="set"><span>${esc(t('volume'))}</span><input type="range" id="sVol" min="0" max="100" value="${Math.round(audio.volume * 100)}"></label>
  <label class="set"><span>${esc(t('musicVolume'))}</span><input type="range" id="sMusic" min="0" max="100" value="${Math.round(audio.musicVolume * 100)}"></label>
  <label class="set"><span>${esc(t('sfxVolume'))}</span><input type="range" id="sSfx" min="0" max="100" value="${Math.round(audio.sfxVolume * 100)}"></label>
  <div class="row"><button class="btn" data-a="close">${esc(t('close'))}</button></div>`;
  hud.modal(html, (root, close) => {
    root.querySelector('[data-a=close]').onclick = close;
    root.querySelector('#sMute').onclick = (e) => { audio.ensure(); audio.setMuted(!audio.muted); prefs.muted = audio.muted; savePrefs(); e.target.textContent = audio.muted ? t('off') : t('on'); soundIcon(); if (!audio.muted) audio.playMusic(audio.mode === 'off' ? 'base' : audio.mode); };
    root.querySelector('#sVol').oninput = (e) => { audio.ensure(); audio.setVolume(e.target.value / 100); prefs.volume = audio.volume; savePrefs(); };
    root.querySelector('#sMusic').oninput = (e) => { audio.ensure(); audio.setMusicVolume(e.target.value / 100); prefs.musicVolume = audio.musicVolume; savePrefs(); };
    root.querySelector('#sSfx').oninput = (e) => { audio.ensure(); audio.setSfxVolume(e.target.value / 100); prefs.sfxVolume = audio.sfxVolume; savePrefs(); };
  });
}
// HUD glyphs are drawn in CSS (D1: font glyphs such as "☰" / "♪" render blank or as colour emoji without a matching font)
function soundIcon() { $('btnSound').innerHTML = `<i class="spk${audio.muted ? ' off' : ''}" aria-hidden="true"></i>`; $('btnSound').setAttribute('aria-pressed', String(!audio.muted)); }
function setReduced(v) { clock.reduced = v; hero && hero.setReduced(v); bgFx && bgFx.setReduced(v); $('app').classList.toggle('rm', v); }

// Rules: controls guide - every visible HUD control with the same CSS-drawn icon as its button (D1), the
// control name in bold inside the sentence (escaped text; the icons are aria-hidden decoration).
function controlsGuide() {
  const k = (cls, inner, style = '') => `<span class="gk${cls ? ' ' + cls : ''}" aria-hidden="true"${style}>${inner}</span>`;
  const line = (keys, key, nameKey, vars = {}) => `<li><span class="gks">${keys}</span><span>${esc(t(key, { ...vars, [nameKey]: '\u0001' })).replace('\u0001', `<b>${esc(t(nameKey === 'auto' ? 'autoplay' : nameKey))}</b>`)}</span></li>`;
  const chest = ` style="--chest:url(&quot;${esc(G.skin.assets.chestClosed)}&quot;)"`;
  const rows = [
    line(k('sp', '<i class="spinIco"></i>'), 'gSpin', 'spin', { space: J().disabledSpacebar ? '' : t('spaceHint') }),
    `<li><span class="gks">${k('', '<i class="pmIco"></i>')}${k('plus', '<i class="pmIco"></i>')}</span><span>${esc(t('gBet'))}</span></li>`,
    line(k('md', '<i class="chestIco"></i>', chest), 'gModes', 'modes'),
    $('btnAuto').hidden ? '' : line(k('ctl', '<i class="ic icAuto"></i>'), 'gAuto', 'auto'),
    $('btnTurbo').hidden ? '' : line(k('ctl', '<i class="ic icTurbo"></i>'), 'gTurbo', 'turbo'),
    line(k('', '<i class="burger"></i>'), 'gMenu', 'menu'),
    line(k('', `<i class="spk${audio.muted ? ' off' : ''}"></i>`), 'gSound', 'sound'),
  ];
  return `<ul class="guide">${rows.join('')}</ul><p>${esc(t('gEsc'))}</p>`;
}
// Visible labels + accessible names follow the language, social wording and skin terms.
function relabel() {
  if (!G.labelsReady) return; // set once the final wording (language, social) is known
  document.querySelectorAll('[data-i]').forEach((el) => { el.textContent = t(el.dataset.i); });
  document.querySelectorAll('[data-al]').forEach((el) => { el.setAttribute('aria-label', t(el.dataset.al)); });
  if (G.layout) fitLabels();
}
// Jurisdiction flags from authenticate (config.jurisdiction) switch features off.
function applyJurisdiction() {
  const j = J();
  if (j.socialCasino && !L.social) t.setSocial(true);
  if (!modeAllowed(G.spinMode)) G.spinMode = SPIN_MODES.find(modeAllowed) || 'BASE';
  if (j.disabledAutoplay) G.auto = 0;
  $('btnAuto').hidden = !!j.disabledAutoplay;
  const speedDisabled = !!(j.disabledTurbo || j.disabledSuperTurbo);
  $('btnTurbo').hidden = speedDisabled;
  if (speedDisabled) { setSpeed(1); $('btnTurbo').setAttribute('aria-pressed', 'false'); }
  $('app').dataset.fullscreenAllowed = String(!j.disabledFullscreen);
  if (j.disabledFullscreen && document.fullscreenElement) document.exitFullscreen?.();
  if (G.jurTimer) { clearInterval(G.jurTimer); G.jurTimer = null; }
  if (j.displaySessionTimer) G.jurTimer = setInterval(renderJurisdictionStatus, 1000);
  renderJurisdictionStatus();
}
function openRules() {
  const tiers = ['5', '6', '7', '8', '9', '10', '11', '12+'];
  const rows = G.cfg.paytable.map((r, s) => `<tr><td><i style="background-image:url(&quot;${esc(G.skin.assets.symbols[SYMBOL_ORDER[s]])}&quot;)"></i>${esc(G.skin.symbols[SYMBOL_ORDER[s]])}</td>${r.map((w) => `<td>${(w / 100).toFixed(2).replace(/\.?0+$/, '')}×</td>`).join('')}</tr>`).join('');
  const xs = (v) => v.toLocaleString('en-US', { maximumFractionDigits: 2 }) + '×';
  const shown = G.cfg.modes.filter((m) => modeAllowed(m.id));
  const modes = shown.map((m) => `<div class="mrow"><b>${esc(modeName(m.id))}</b><span>${m.cost}× · ${esc(costText(m.id))} · ${esc(t('maxWinCol'))} ${xs(m.maxWinX || G.cfg.maxWinX)} · ${esc(t('rtp'))} \u2066${esc(m.rtp || G.cfg.rtpPercent)}\u2069</span><p>${esc(modeDesc(m.id))}</p></div>`).join('');
  // free-drop variants whose heart chests open from the middle 3 cells (from the math config)
  const mid3 = [...new Set(G.cfg.modes.flatMap((m) => [m.fs, ...(m.branches || [])]).filter((v) => v && v.rule === 'MID3').map((v) => modeName(v.variant)))];
  const html = `<h2>${esc(t('rules'))}</h2>
  <p>${esc(t('clusterRule'))}</p><p>${esc(t('scatterRule', { halo: G.skin.symbols.HALO }))}</p>
  <p>${esc(t('vaultRuleAll5'))}${mid3.length ? ' ' + esc(t('vaultRuleMid3In', { fs: mid3.join(', ') })) : ''}</p><p>${esc(t('vaultRule'))}</p>
  <p>${esc(t('maxWinRule', { x: G.cfg.maxWinX.toLocaleString('en-US') }))}</p>
  <h2>${esc(t('paytable'))}</h2><table class="pt"><tr><th>${esc(t('size'))}</th>${tiers.map((x) => `<th>${x}</th>`).join('')}</tr>${rows}</table>
  <h2>${esc(t('modesTitle'))}</h2>${modes}
  <h2>${esc(t('controls'))}</h2>${controlsGuide()}
  <p style="font-size:11px;color:var(--muted)">${esc(G.cfg.gameId)} · math ${esc(G.cfg.mathVersion)} · ui ${esc(G.cfg.frontendVersion)}</p>
  <p style="font-size:11px;color:var(--muted)">${esc(t('disclaimer'))}</p>
  <div class="row"><button class="btn" data-a="close">${esc(t('close'))}</button></div>`;
  hud.modal(html, (root, close) => { root.querySelector('[data-a=close]').onclick = close; });
}

function openMenu() {
  hud.modal(`<h2>${esc(t('menu'))}</h2><div class="modes"><button class="mode" data-a="rules"><b>${esc(t('rules'))}</b></button><button class="mode" data-a="sound"><b>${esc(t('sound'))}</b></button></div><div class="row"><button class="btn" data-a="close">${esc(t('close'))}</button></div>`, (root, close) => {
    root.querySelector('[data-a=close]').onclick = close;
    root.querySelector('[data-a=rules]').onclick = () => { close(); openRules(); };
    root.querySelector('[data-a=sound]').onclick = () => { close(); openSound(); };
  });
}

// Replay label: mode name, cost multiplier and the real cost (amount x costMultiplier). F5: a narrow cost tag (small
// screens, long translations) takes the first variant that fits at >= 8px - full, without the cost word, mode + cost.
function replayCostTexts() {
  const r = G.replay, k = (r.data && r.data.costMultiplier) || 1, cost = hud.fmt(costMicro(r.amount, k));
  const mult = k > 1 ? t('costMult', { n: k }) + ' · ' : '';
  const shortMult = k > 1 ? `${k}× · ` : '';
  return [
    `${modeName(r.mode)} · ${mult}${t('costLabel')} ${cost}`,
    `${modeName(r.mode)} · ${mult}${cost}`,
    `${modeName(r.mode)} · ${shortMult}${cost}`,
    `${shortMult}${cost}`,
    `${modeName(r.mode)} · ${cost}`,
  ];
}
function setReplaySpin(key) {
  G.replayLabel = key;
  const el = $('spinCost');
  for (const c of replayCostTexts()) {
    hud.setSpin(t(key), c, false, 'text', true);
    if (el.scrollWidth <= el.clientWidth + 0.5 && (parseFloat(el.style.fontSize) || 99) >= 8) return;
  }
}
async function replayRun() {
  if (G.busy) { clock.skip = true; audio.stopRoundCues(); return; }
  const r = G.replay;
  G.busy = true; refreshSpin(); clock.skip = false;
  audio.ensure(); audio.playMusic('base');
  hud.setBase(r.amount);
  try { await player.play(r.data.state, { onPhase: bonusScene }); } catch (e) { showError({ code: 'ERR_STATE' }); }
  if ($('app').classList.contains('bonus')) { audio.playMusic('base'); await bonusScene('base'); }
  G.busy = false; refreshSpin();
  setReplaySpin('replayAgain');
}

function bindControls() {
  $('btnSpin').onclick = () => spin();
  $('btnModes').onclick = () => !G.busy && openModes();
  $('btnAuto').onclick = () => openAuto();
  $('btnMenu').onclick = () => openMenu();
  $('btnSound').onclick = () => openSound();
  $('btnTurbo').onclick = () => { const on = clock.speed === 1; setSpeed(on ? 1.85 : 1); $('btnTurbo').setAttribute('aria-pressed', String(on)); prefs.turbo = on; savePrefs(); };
  $('betDown').onclick = () => { if (G.betIdx > 0) { G.betIdx--; hud.setBase(baseMicro()); refreshSpin(); audio.sfxPlay('click'); } };
  $('betUp').onclick = () => { if (G.betIdx < G.betLevels.length - 1) { G.betIdx++; hud.setBase(baseMicro()); refreshSpin(); audio.sfxPlay('click'); } };
  document.addEventListener('pointerdown', bumpIdle, { passive: true });
  document.addEventListener('keydown', (e) => {
    bumpIdle();
    if (e.code !== 'Space' || e.repeat || J().disabledSpacebar) return;
    if (!$('modal').hidden || (!$('overlay').hidden && !$('overlay').classList.contains('out'))) return; // overlays handle their own keys (a fading plate no longer does)
    e.preventDefault();
    if (G.auto) { G.auto = 0; refreshSpin(); return; } // Space stops autoplay
    spin();
  });
  const onViewportResize = () => { if (innerWidth !== G._lw || innerHeight !== G._lh) layout(); };
  addEventListener('resize', layout);
  addEventListener('orientationchange', () => requestAnimationFrame(onViewportResize));
  if (window.visualViewport) window.visualViewport.addEventListener('resize', onViewportResize);
  if (typeof ResizeObserver === 'function') new ResizeObserver(onViewportResize).observe(document.documentElement);
  const orientMq = matchMedia?.('(orientation: portrait)');
  orientMq?.addEventListener?.('change', () => requestAnimationFrame(onViewportResize));
  // self-hosted display fonts swap in after first paint -> refit the one-line labels once they are ready
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (G.layout) fitLabels(); });
  // 1.6.0: unicode-range faces load lazily (the Cyrillic caps file only when Russian text first renders, after
  // fonts.ready may already have resolved) -> refit after every completed font load as well
  if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', () => { if (G.layout) requestAnimationFrame(fitLabels); });
  document.addEventListener('visibilitychange', () => {
    const hid = document.hidden;
    audio.setHidden(hid);
    if (hid) hud.flushMoney();
    $('app')?.classList.toggle('tab-hidden', hid);
    bgFx && bgFx.setHidden(hid);
    fx && fx.setHidden(hid);
    if (!hid) bumpIdle();
  });
  document.addEventListener('fullscreenchange', () => {
    if (J().disabledFullscreen && document.fullscreenElement) document.exitFullscreen?.();
  });
  document.addEventListener('gesturestart', (e) => e.preventDefault());
}
function labelsFinal() { G.labelsReady = true; relabel(); }

function betLevelsFrom(c, keep) {
  const raw = (c.betLevels && c.betLevels.length ? c.betLevels : [c.defaultBetLevel ?? c.minBet ?? 1000000]).map((x) => BigInt(x));
  const lo = c.minBet != null ? BigInt(c.minBet) : null, hi = c.maxBet != null ? BigInt(c.maxBet) : null, st = c.stepBet ? BigInt(c.stepBet) : 0n;
  let lv = raw.filter((x) => x > 0n && (lo == null || x >= lo) && (hi == null || x <= hi) && (!st || x % st === 0n));
  if (!lv.length) lv = raw;
  if (keep != null && !lv.includes(keep)) lv = [...lv, keep];
  return [...new Set(lv)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}
function nearestLevel(levels, v) {
  let best = 0;
  levels.forEach((x, i) => { const d = BigInt(x) - v, bd = BigInt(levels[best]) - v; if ((d < 0n ? -d : d) < (bd < 0n ? -bd : bd)) best = i; });
  return best;
}
async function boot() {
  initSplashScene();
  board = new Board($('board'), $('vaults'), clock, null);
  fx = new Fx($('fx'), audio, clock); board.fx = fx;
  bgFx = new AmbientFx($('bgFx'), clock);
  bindControls();
  setReduced(prefs.reduced ?? matchMedia('(prefers-reduced-motion: reduce)').matches);
  bgFx.stop();
  scheduleIdle();
  if (prefs.volume != null) audio.volume = prefs.volume;
  if (prefs.musicVolume != null) audio.setMusicVolume(prefs.musicVolume);
  if (prefs.sfxVolume != null) audio.setSfxVolume(prefs.sfxVolume);
  audio.muted = !!prefs.muted; soundIcon();
  if (prefs.turbo) { setSpeed(1.85); $('btnTurbo').setAttribute('aria-pressed', 'true'); }
  try {
    G.cfg = await (await fetch('./game-config.json')).json();
    applySkin(G.cfg.skin);
    layout();
    await hero.ready;
  } catch (e) { console.error(e); hud.toast('Asset load failed'); return; }
  const readyAssets = readyFontsAndBase();
  readyAssets.then(() => setTimeout(() => loadBonusArt(), 150));
  board.showBoardInstant(G.cfg.idleBoard);
  board.resetVaults('ALL5');
  window.__exp06 = { layout: () => G.layout, get state() { return { life: G.life && G.life.state, skip:clock.skip, busy: G.busy, auto: G.auto, mode: G.spinMode, bet: String(baseMicro()), balance: G.life && G.life.balance, rounds: G.rounds, board: board.boardString(), pose: hero && hero.pose, replay: !!G.replay, bonusLoaded: !!G.bonusDone }; }, hero: () => (hero && hero.info ? hero.info() : { type: 'raster', pose: hero && hero.pose }), splash: () => (splashScene ? splashScene.info() : { splineOnly: true, videoElements: 0, active: false, disposed: true }), splashWaitReady: (ms = 8000) => (splashScene ? splashScene.waitReady(ms) : Promise.resolve(null)), splashPause: (p) => { if (splashScene) { if (p) splashScene.stop(); else splashScene.start(); } return splashScene?.info?.() || null; }, splashSeek: (tSec, stepDt) => { if (splashScene) splashScene.renderAt(Number(tSec) || 0, Number(stepDt) || (1 / 30)); return splashScene?.info?.() || null; }, splashStep: (dt) => { if (splashScene) splashScene.stepAndDraw(Number(dt) || 0); return splashScene?.info?.() || null; }, splashSwitch: (a, d) => { if (splashScene) splashScene.switchPoses(a, d); return splashScene?.info?.() || null; }, heroPause: (p) => { if (!hero) return null; if (p) hero.stop(); else hero.start(); return hero.info?.() || null; }, heroCancelPose: () => { if (hero?.cancelPose) hero.cancelPose(); return hero?.info?.() || null; }, heroStep: (dt = 0) => { if (hero?.stepAndRender) hero.stepAndRender(Number(dt) || 0); return hero?.info?.() || null; }, heroTestPose: (pose, steps = 0, dt = 1 / 60, snap = false) => (hero?.applyTestPose ? hero.applyTestPose(pose, steps, dt, snap) : null), loadBonusArt: () => loadBonusArt(), audio: () => audio.state(), frames: () => fx.frameStats(), lastRound: () => G.lastRound && { betID: G.lastRound.betID, mode: G.lastRound.mode, payoutMultiplier: G.lastRound.payoutMultiplier, presented: G.lastRound.presented }, win: () => $('win').textContent, balanceText: () => $('balance').textContent };
  /* STUDIO-HOOK-START: live skin preview for the skin studio (?studio=1, same origin only).
     Release builds strip this block (scripts/build-frontend.mjs without --studio). */
  if (new URLSearchParams(location.search).get('studio') === '1') {
    addEventListener('message', (e) => {
      if (e.origin !== location.origin || !e.data || e.data.type !== 'exp06.skin') return;
      const reply = (m) => e.source && e.source.postMessage(m, e.origin);
      if (G.busy) { reply({ type: 'exp06.skin.busy' }); return; }
      try { applySkin(e.data.skin); layout(); board.showBoardInstant(G.cfg.idleBoard); board.resetVaults('ALL5'); reply({ type: 'exp06.skin.ok', id: e.data.skin.id }); } catch (err) { reply({ type: 'exp06.skin.error', message: String(err.message || err) }); }
    });
    if (parent !== window) parent.postMessage({ type: 'exp06.ready' }, location.origin);
  }
  /* STUDIO-HOOK-END */
  if (!L.rgsUrl) { await readyAssets; labelsFinal(); lockPlay(); hud.toast(t('noRgs')); await finishSplash({ instant: true }); return; }
  const transport = fetchTransport(L.rgsUrl);
  if (L.replay) {
    labelsFinal();
    $('app').classList.add('replay'); $('replayTag').hidden = false; $('replayTag').textContent = t('replayMode'); if (G.layout) placeReplayTag(G.layout);
    G.betLevels = [String(L.replayAmount || 1000000n)]; G.betIdx = 0;
    hud.setCurrency(L.currency || 'USD'); hud.setBalance(null);
    try {
      const [data] = await Promise.all([
        fetchReplay(transport, { game: L.replayGame, version: L.replayVersion, mode: L.replayMode, event: L.replayEvent }),
        readyAssets
      ]);
      G.replay = { data, amount: L.replayAmount || 1000000n, mode: L.replayMode };
      hud.setBase(G.replay.amount); hud.setBet(G.replay.amount); hud.setWin(0);
      G.cfg.modes.find((m) => m.id === L.replayMode) || G.cfg.modes.push({ id: L.replayMode, cost: data.costMultiplier || 1 });
      await finishSplash({ instant: true });
      setReplaySpin('replay');
      $('betDown').disabled = $('betUp').disabled = true;
    } catch (e) { await readyAssets.catch(() => {}); await finishSplash({ instant: true }); lockPlay(); hud.toast(`${t('replayFail')} (${esc((e && e.code) || 'ERR')})`, [{ label: t('reload'), run: () => location.reload() }]); }
    return;
  }
  G.client = new RgsClient(transport, L.sessionID);
  G.life = new Lifecycle(G.client);
  const [b] = await Promise.all([G.life.boot(), readyAssets]);
  if (b.error) { labelsFinal(); lockPlay(); await finishSplash({ instant: true }); showError(b.error, null, true); return; }
  const cur = (G.life.balance.currency || L.currency || 'USD').toUpperCase();
  hud.setCurrency(cur);
  if (SOCIAL_CURRENCIES.has(cur) && !L.social) { /* social currency without flag: keep wording from launch flag */ }
  const c = G.life.config || {};
  // Bet levels come only from authenticate (betLevels within minBet..maxBet on stepBet).
  // An unfinished round restores its own stake, not the default bet level.
  const resumedAmount = b.resumed && b.round && b.round.amount ? BigInt(b.round.amount) : null;
  G.betLevels = betLevelsFrom(c, resumedAmount).map(String);
  const def = String(resumedAmount ?? c.defaultBetLevel ?? G.betLevels[0]);
  G.betIdx = G.betLevels.indexOf(def);
  if (G.betIdx < 0) G.betIdx = nearestLevel(G.betLevels, BigInt(def));
  applyJurisdiction();
  labelsFinal();
  hud.setBase(baseMicro()); hud.setBalance(BigInt(G.life.balance.amount)); hud.setWin(0);
  refreshSpin();
  audio.prewarm();
  await finishSplash({ instant: !!b.resumed });
  if (b.resumed) await presentAndSettle(b.round, { resumed: true });
}
boot();
