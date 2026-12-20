// Generated from original-client/assets/index-7hMCnFGB.js @ aa12f8f938ee6906f95f7bf29416716f88c8bfbfdb98c90527b7086aa9eb49f9.
// Original method ASTs are preserved. Constructors/ports below are Lab adapters.
const Pf = 0;
const iS = 3.77;
const PU = 2.6;
const uc = 3;
const Cf = 42;
const AS = "3_reel_antic";
const TU = 5;
const nS = 30;
const kU = {
  special: [2],
  specialx: [2],
  bonus: [0, 1, 2, 3, 4],
  super: [0, 1, 2, 3, 4],
  epic: [1, 2, 3]
};
const OU = 400;
const GU = .78;
const YU = .3;
const OS = (n, e) => `${n},${e}`;
const z0 = 4;
const Tf = 41;
const NV = {
  1: {
    static: "h1_static",
    land: "h1_land",
    win: "h1_win"
  },
  2: {
    static: "h2_static",
    land: "h2_land",
    win: "h2_win"
  },
  3: {
    static: "h3_static",
    land: "h3_land",
    win: "h3_win"
  },
  4: {
    static: "h4_static",
    land: "h4_land",
    win: "h4_win"
  },
  a: {
    static: "l1_static",
    win: "l1_win"
  },
  b: {
    static: "l2_static",
    win: "l2_win"
  },
  c: {
    static: "l3_static",
    win: "l3_win"
  },
  d: {
    static: "l4_static",
    win: "l4_win"
  },
  s: {
    static: "bonus_static",
    land: "bonus_land",
    win: "bonus_win"
  }
};
const SV = 2;
const AV = 1.6;
const dc = 0;
const $t = {
  x: 5,
  y: 5
};
export const SOURCE_SHA256 = "aa12f8f938ee6906f95f7bf29416716f88c8bfbfdb98c90527b7086aa9eb49f9";
export const ORIGINAL_TIERS = Object.freeze(Object.keys(kU));
export function createSourceControllers({views, emit, delayedCall, impact, setMultiplier, speed}) {
  const ye={next:emit}, me={delayedCall}, rt={impact};
  const Rt={get skip(){return speed.skip;}}, Ie={get turbo(){return speed.turbo;}};
  class Scene {
    constructor(){
      this.characterSpine=views.character;this.backgroundSpine=views.backgrounds;
      this.reelhouseSpine=views.reelhouse;this.scene='base';this.specialXMode=false;
      this.idleBirdEntry=null;this.idleBirdLoop=-1;
      this.characterSpine.state.data.setMix("idle","win",.1);
this.characterSpine.state.data.setMix("win","idle",.1);
this.characterSpine.state.setAnimation(Pf,"idle",!0);
    }
    setIdle(e, t, s) {
  var r;
  const i = e.state.tracks[t];
  ((r = i == null ? void 0 : i.animation) == null ? void 0 : r.name) !== s && e.state.setAnimation(t, s, !0);
}
setScene(e) {
  if (e === this.scene) return;
  const t = this.scene;
  (this.scene = e, this.setIdle(this.backgroundSpine, 0, `0_${e}_idle`));
  const s = `2_from_${t}_${e}_enter`;
  this.backgroundSpine.skeleton.data.findAnimation(s) && (this.backgroundSpine.state.setAnimation(2, s, !1), this.backgroundSpine.state.addEmptyAnimation(2, 0, 0));
}
setSpecialXMode(e) {
  e !== this.specialXMode && (this.specialXMode = e, e ? (this.setScene("epic"), this.reelhouseSpine.state.setAnimation(Cf, AS, !0)) : (this.setScene("base"), this.reelhouseSpine.state.setEmptyAnimation(Cf, .25)));
}
playSpinStart() {
  ye.next({
    type: "spinStart"
  });
}
resetFeatureFurniture() {
  for (let e = z0; e <= Tf; e++) this.reelhouseSpine.state.setEmptyAnimation(e, 0);
}
clearFadeExtras() {
  this.reelhouseSpine.state.setEmptyAnimation(Tf, 0);
}
playShake() {
  (this.reelhouseSpine.state.setAnimation(uc, "3_shake"), this.reelhouseSpine.state.addEmptyAnimation(uc), this.backgroundSpine.state.setAnimation(3, "3_shake"), this.backgroundSpine.state.addEmptyAnimation(3));
}
playPush() {
  (this.reelhouseSpine.state.setAnimation(uc, "3_push"), this.reelhouseSpine.state.addEmptyAnimation(uc));
}
playSkip() {
  (this.reelhouseSpine.state.setAnimation(uc, "3_skip"), this.reelhouseSpine.state.addEmptyAnimation(uc));
}
pollIdleBird() {
  var o, l, c;
  const e = this.characterSpine.state.tracks[Pf];
  if (!e || ((o = e.animation) == null ? void 0 : o.name) !== "idle") {
    this.idleBirdEntry = null;
    return;
  }
  e !== this.idleBirdEntry && (this.idleBirdEntry = e, this.idleBirdLoop = -1);
  const t = e.animation.duration;
  if (!(t > 0)) return;
  const s = Math.floor(e.trackTime / t);
  if (s === this.idleBirdLoop) return;
  const i = e.trackTime - s * t;
  if (i < iS || (this.idleBirdLoop = s, i > iS + .5)) return;
  const r = this.reelhouseSpine.skeleton.findSlot("slot_character");
  (((c = (l = r == null ? void 0 : r.appliedPose) == null ? void 0 : l.color) == null ? void 0 : c.a) ?? 1) < .1 || ye.next({
    type: "characterIdleBird"
  });
}
playCharacterWin(e = !1, t = "cluster") {
  const s = this.characterSpine.state.setAnimation(Pf, "win", !1);
  return (this.characterSpine.state.addAnimation(Pf, "idle", !0, e ? 0 : PU), ye.next({
    type: "characterWin",
    source: t
  }), s);
}
  }
  class Chests {
    constructor(){this.spine=views.reelhouse;this.tier=null;this.lit=new Set();this.activated=new Set();this.openImpacts=[];}
    setMultLabel(reel,multiplier){setMultiplier(reel,multiplier);}
    setTier(e) {
  this.tier = e;
}
get activeTier() {
  return this.tier;
}
get rows() {
  return this.tier ? kU[this.tier] : [];
}
activateKey(e, t, s = {}) {
  if (!this.tier || !this.rows.includes(t)) return;
  const i = OS(e, t);
  this.lit.has(i) || (this.lit.add(i), this.showKey(e, t), s.silent || ye.next({
    type: "keyActivate",
    reel: e,
    row: t
  }), this.maybeActivateChest(e, s.silent === !0));
}
showKey(e, t) {
  const s = TU + e * $t.y + t;
  this.spine.state.tracks[s] || this.spine.state.setAnimation(s, `${s}_activate_${e}_${t}`, !1);
}
maybeActivateChest(e, t) {
  if (this.activated.has(e) || !this.rows.every(i => this.lit.has(OS(e, i)))) return;
  this.activated.add(e);
  const s = () => {
    const i = nS + e * 2;
    this.spine.state.setAnimation(i, `${i}_reel_${e}_chest_activate`, !1);
    const r = this.spine.state.addAnimation(i, `${i}_reel_${e}_chest_idle`, !0, 0);
    (r.listener = {
      start: () => ye.next({
        type: "chestShakeStart",
        reel: e
      })
    }, ye.next({
      type: "chestActivate",
      reel: e
    }));
  };
  t ? s() : me.delayedCall(OU / 1e3, s);
}
syncProgress(e) {
  this.tier && e.forEach((t, s) => {
    for (const i of t) this.activateKey(s, i, {
      silent: !0
    });
  });
}
reconcileTo(e) {
  e.forEach((t, s) => {
    if (!(t <= 1)) for (const i of this.rows) this.activateKey(s, i, {
      silent: !0
    });
  });
}
openChest(e, t) {
  this.setMultLabel(e, `x${t}`);
  const s = nS + e * 2;
  (this.spine.state.setAnimation(s, `${s}_reel_${e}_chest_open`, !1), this.spine.state.addAnimation(s, `${s}_reel_${e}_chest_open_idle`, !0, 0));
  const i = me.delayedCall(GU, () => {
    rt.impact(YU);
  });
  (this.openImpacts.push(i), ye.next({
    type: "chestOpen",
    reel: e,
    multiplier: t
  }));
}
  }
  class SymbolController {
    constructor(spine,symbolInfo){this.spine=spine;this.symbolInfo=symbolInfo;}
    get playbackSpeed() {
  return Rt.skip ? SV : Ie.turbo ? AV : 1;
}
clipFor(e) {
  const t = NV[this.symbolInfo.symbol];
  return (t == null ? void 0 : t[e]) ?? (t == null ? void 0 : t.static);
}
setAnimation(e = "static") {
  var s;
  const t = this.clipFor(e);
  if (!(!t || !this.spine.skeleton.data.findAnimation(t))) {
    if ((this.spine.state.timeScale = this.playbackSpeed, e === "land" || e === "win")) {
      this.spine.state.setAnimation(dc, t, !1);
      const i = this.clipFor("static");
      (i && this.spine.skeleton.data.findAnimation(i) && this.spine.state.addAnimation(dc, i, !0, 0), this.spine.autoUpdate = !0, this.spine.update(0));
      return;
    }
    (this.spine.state.setAnimation(dc, t, !0), this.spine.autoUpdate = !0, this.spine.update(0), this.spine.autoUpdate = (((s = this.spine.skeleton.data.findAnimation(t)) == null ? void 0 : s.duration) ?? 0) > 0);
  }
}
  }
  return {scene:new Scene(),chests:new Chests(),createSymbol:(spine,info)=>new SymbolController(spine,info)};
}
