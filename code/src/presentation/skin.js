// Skin schema validation (shared by the game build, the studio and tests).
// PROVENANCE: adapted from Zcode OPUS-5.5.4 packages/presentation/src/skin.js.
// EXP06 change: schema exp06.skin.v1 REQUIRES painted raster assets (WebP/PNG files
// under assets/) for every symbol, chest, frame, heroine and background. SVG, data: URIs
// and missing art are rejected, so no code-drawn character/symbol/chest/background can ship.
const KEY_POSE_SLOTS=['P2','P3','P4','P5','P6','P7'];
const HEX = /^#[0-9a-fA-F]{6}$/;
export const CANON = ['GREEN_GEM', 'BLUE_GEM', 'PURPLE_GEM', 'HEART', 'SCROLL_FEATHER', 'CHALICE', 'HARP', 'WAND', 'HALO'];
export const MODE_IDS = ['BASE', 'SERAPH_BOOST', 'ARCHANGEL_SURGE', 'HALO_AWAKENING', 'LOCKET_BREACH', 'DIVINE_RADIANCE', 'VELVET_BOX', 'MISCHIEF_DOMINION'];
export const VARIANT_IDS = ['HALO_AWAKENING', 'DIVINE_RADIANCE', 'ECLIPSE_SANCTUM', 'LOCKET_SANCTUM', 'DOMINION_SANCTUM'];
export const TERM_KEYS = ['vault', 'Vault', 'vaults', 'Vaults'];
export const RASTER_KEYS = ['chestClosed', 'chestOpen', 'frame', 'heroine', 'heroineBonus',
  'backgroundLandscape', 'backgroundLandscape960', 'backgroundPortrait', 'backgroundPortrait960',
  'bonusBackgroundLandscape', 'bonusBackgroundLandscape960', 'bonusBackgroundPortrait', 'bonusBackgroundPortrait960'];
export const OPTIONAL_RASTER_KEYS = ['backgroundLandscape5k', 'bonusBackgroundLandscape5k',
  'parallaxMidBase', 'parallaxForeBase', 'parallaxMidBonus', 'parallaxForeBonus',
  'parallaxMidBaseHd', 'parallaxForeBaseHd', 'parallaxMidBonusHd', 'parallaxForeBonusHd',
  'winEmblem', 'winEmblemMega', 'bonusPlaque', 'logoCrest'];
// A skin is presentation only: these are the ONLY top-level keys it may carry. Anything else
// (paytable, modes, costs, bet levels, RTP...) is rejected so a skin can never alter math or money.
export const SKIN_KEYS = ['schema', 'id', 'title', 'palette', 'symbols', 'modeNames', 'variantNames', 'terms',
  'audio', 'motion', 'layout', 'vaultName', 'assets', 'notes'];
// Optional cut-out heroine rig (assets.heroineRig.{heroine,heroineBonus}): painted transparent
// layers separated by scripts/art/rig.py (legs/torso split: scripts/art/rig-extras.mjs), z-order =
// array order, geometry in canvas fractions.
export const RIG_KEYS = ['heroine', 'heroineBonus'];
export const RIG_LAYER_IDS = ['wingL', 'wingR', 'hair', 'legs', 'body', 'armNear', 'arm'];
export const SPINE_LAYER_IDS=['wingL','wingR','hair','lining','backLeg','legs','skirt','backUpper','body','head','frontHair','backArm','backHand','eye','backEye','mouth','upper','arm','hand'];
export const RIG_LIMIT_KEYS = ['wingL', 'wingR', 'arm', 'hair', 'lift', 'breath', 'legs'];
// Optional painted expression faces per rig (T054, scripts/art/expressions.py): overlays of the
// body layer on the same canvas, shown above the body and below the hair (heroine-anim.js).
export const RIG_FACE_IDS = ['smile', 'wink', 'surprise', 'pout'];
// Optional painted blink (closed eyes over the neutral face) and lip overlays (rig.blink {src,box},
// rig.mouths {rest,o,smile}: one shared mouth mask, scripts/art/rig-extras.mjs), drawn above the faces.
export const RIG_MOUTH_IDS = ['rest', 'o', 'smile'];
// Optional adult key poses per rig (rig.keyPoses {P2..P7: {src, box?}}, heroine-binding.js): full-figure
// paintings on the rig canvas shown over the rig while their pose holds; P1 is the rig itself.
// Words not allowed in display names (social wording / financial meaning).
const FORBIDDEN = /\b(bet|buy|cash|gamble|wager|deposit|payout|money)\b/i;
const RASTER = /^assets\/[a-z0-9_\-/]+\.(webp|png)$/;

export function validateSkin(s) {
  const errors = [];
  const req = (cond, msg) => { if (!cond) errors.push(msg); };
  req(s && typeof s === 'object', 'skin must be an object');
  if (!s || typeof s !== 'object') return errors;
  req(s.schema === 'exp06.skin.v1', 'schema must be exp06.skin.v1');
  const extra = Object.keys(s).filter((k) => !SKIN_KEYS.includes(k));
  req(extra.length === 0, `unknown skin keys (a skin is presentation only - no math/money settings): ${extra.join(', ')}`);
  req(typeof s.id === 'string' && /^[a-z0-9-]{3,40}$/.test(s.id), 'id: 3-40 chars a-z 0-9 -');
  req(typeof s.title === 'string' && s.title.length > 0 && s.title.length <= 60, 'title required (<=60)');
  const p = s.palette || {};
  for (const k of ['panel', 'panelEdge', 'text', 'muted', 'accent', 'danger', 'lantern', 'scatter']) req(HEX.test(p[k]), `palette.${k} must be #rrggbb`);
  const sym = s.symbols || {};
  for (const k of CANON) { req(typeof sym[k] === 'string' && sym[k].length > 0 && sym[k].length <= 24, `symbols.${k} display name required (<=24)`); if (FORBIDDEN.test(sym[k] || '')) errors.push(`symbols.${k}: forbidden wording`); }
  req(Object.keys(sym).every((k) => CANON.includes(k)), 'symbols: unknown canonical id');
  const mn = s.modeNames || {};
  for (const k of MODE_IDS) { req(typeof mn[k] === 'string' && mn[k].length > 0 && mn[k].length <= 24, `modeNames.${k} required (<=24)`); if (FORBIDDEN.test(mn[k] || '')) errors.push(`modeNames.${k}: forbidden wording`); }
  req(Object.keys(mn).every((k) => MODE_IDS.includes(k)), 'modeNames: unknown mode id');
  const vn = s.variantNames || {};
  for (const k of VARIANT_IDS) { req(typeof vn[k] === 'string' && vn[k].length > 0 && vn[k].length <= 24, `variantNames.${k} required (<=24)`); if (FORBIDDEN.test(vn[k] || '')) errors.push(`variantNames.${k}: forbidden wording`); }
  req(Object.keys(vn).every((k) => VARIANT_IDS.includes(k)), 'variantNames: unknown variant id');
  const te = s.terms || {};
  req(te.en && typeof te.en === 'object', 'terms.en required (rules wording for the chest / vault feature)');
  for (const [lang, o] of Object.entries(te)) {
    req(/^[a-z]{2}$/.test(lang) && o && typeof o === 'object', `terms.${lang}: language code + object required`);
    for (const k of TERM_KEYS) { const v = (o || {})[k]; req(typeof v === 'string' && v.length > 0 && v.length <= 24, `terms.${lang}.${k} required (<=24)`); if (FORBIDDEN.test(v || '')) errors.push(`terms.${lang}.${k}: forbidden wording`); }
  }
  const a = s.audio || {};
  req(Number.isInteger(a.root) && a.root >= 30 && a.root <= 80, 'audio.root 30..80');
  req(Array.isArray(a.scale) && a.scale.length >= 5 && a.scale.every((x) => Number.isInteger(x) && x >= 0 && x < 12), 'audio.scale 5+ semitones');
  req(a.tempo >= 50 && a.tempo <= 160 && a.bonusTempo >= 60 && a.bonusTempo <= 180, 'audio tempos out of range');
  req(['sine', 'triangle', 'square', 'sawtooth'].includes(a.wave) && ['sine', 'triangle', 'square', 'sawtooth'].includes(a.padWave), 'audio waves invalid');
  for (const [k, lo, hi] of [['playbackRate', 0.8, 1.2], ['filterHz', 1000, 20000], ['l0', 0, 1], ['l1', 0, 1], ['l2', 0, 1], ['ambienceGain', 0, 1]])
    if (a[k] !== undefined) req(Number.isFinite(a[k]) && a[k] >= lo && a[k] <= hi, `audio.${k} out of range`);
  const m = s.motion || {};
  req(m.dropMs >= 150 && m.dropMs <= 1200 && m.stagger >= 0 && m.stagger <= 200 && m.clusterMs >= 150 && m.clusterMs <= 1500 && m.refillMs >= 150 && m.refillMs <= 1200, 'motion values out of range');
  const fr = ((s.layout || {}).frame) || {};
  const inn = fr.inner || {};
  req(fr.aspect > 0.4 && fr.aspect < 2.5, 'layout.frame.aspect (w/h of frame art) required');
  req(fr.heroAspect > 0.3 && fr.heroAspect < 1.5, 'layout.frame.heroAspect (w/h of heroine art) required');
  req([inn.x0, inn.y0, inn.x1, inn.y1].every((x) => x >= 0 && x <= 1) && inn.x1 > inn.x0 && inn.y1 > inn.y0, 'layout.frame.inner {x0,y0,x1,y1} fractions required');
  req(typeof s.vaultName === 'string' && s.vaultName.length > 0 && s.vaultName.length <= 20 && !FORBIDDEN.test(s.vaultName), 'vaultName required (<=20, allowed wording)');
  const as = s.assets || {};
  const sa = as.symbols || {};
  for (const k of CANON) req(RASTER.test(sa[k] || ''), `assets.symbols.${k} must be a painted raster file under assets/ (.webp/.png)`);
  for (const k of RASTER_KEYS) req(RASTER.test(as[k] || ''), `assets.${k} must be a painted raster file under assets/ (.webp/.png)`);
  for (const k of OPTIONAL_RASTER_KEYS) if (as[k] !== undefined) req(RASTER.test(as[k] || ''), `assets.${k} must be a painted raster file under assets/ (.webp/.png)`);
  req(typeof as.audio === 'string' && /^assets\/[a-z0-9_\-/]+\/$/.test(as.audio), 'assets.audio must be a folder path under assets/ ending with /');
  if (as.heroineRig !== undefined) validateRig(as.heroineRig, errors);
  return errors;
}

const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
function validateRig(rig, errors) {
  const req = (cond, msg) => { if (!cond) errors.push('assets.heroineRig' + msg); };
  if (!rig || typeof rig !== 'object' || Array.isArray(rig)) { req(false, ' must be an object'); return; }
  const keys = Object.keys(rig);
  req(keys.length > 0 && keys.every((k) => RIG_KEYS.includes(k)), `: keys must be ${RIG_KEYS.join('/')}`);
  for (const k of keys.filter((x) => RIG_KEYS.includes(x))) {
    const r = rig[k] || {}, at = '.' + k;
    req(num(r.aspect, 0.3, 1.5), `${at}.aspect (canvas w/h) 0.3..1.5`);
    const e = r.envelope;
    req(Array.isArray(e) && e.length === 4 && num(e[0], -0.5, 0.5) && num(e[1], -0.5, 0.5) && num(e[2], 0.5, 1.5) && num(e[3], 0.5, 1.5), `${at}.envelope [x0,y0,x1,y1] canvas fractions`);
    const lim = r.limits;
    req(lim && typeof lim === 'object' && Object.keys(lim).every((x) => RIG_LIMIT_KEYS.includes(x)) &&
      Object.values(lim).every((v) => Array.isArray(v) && v.length === 2 && num(v[0], -20, 0) && num(v[1], 0, 20)), `${at}.limits {${RIG_LIMIT_KEYS.join(',')}}: [lo<=0, hi>=0] within 20`);
    const L = r.layers;
    const native=Array.isArray(L)&&L.some(l=>l?.master);
    const allowed=native?SPINE_LAYER_IDS:RIG_LAYER_IDS;
    if(native)req(L.length===allowed.length&&L.every((l,i)=>l?.id===allowed[i]&&/^[a-f0-9]{64}$/.test(l.master)),at+'.layers: H09 slot order and provenance');
    req(Array.isArray(L) && L.length >= 2 && L.length <= allowed.length, `${at}.layers: 2..${allowed.length} layers`);
    if (!Array.isArray(L)) continue;
    const ids = L.map((l) => l && l.id);
    req(ids.every((id) => allowed.includes(id)) && new Set(ids).size === ids.length && ids.includes('body'), `${at}.layers: unique ids from ${allowed.join(',')} incl. body`);
    L.forEach((l, i) => {
      const b = (l && l.box) || [], p = (l && l.pivot) || [];
      req(RASTER.test((l && l.src) || ''), `${at}.layers[${i}].src must be a painted raster file under assets/ (.webp/.png)`);
      req(b.length === 4 && num(b[0], 0, 1) && num(b[1], 0, 1) && num(b[2], 0.001, 1) && num(b[3], 0.001, 1) && b[0] + b[2] <= 1.0001 && b[1] + b[3] <= 1.0001, `${at}.layers[${i}].box [x,y,w,h] inside the canvas`);
      req(p.length === 2 && num(p[0], -1, 2) && num(p[1], -1, 2), `${at}.layers[${i}].pivot [x,y] canvas fractions`);
    });
    const okBox = (b) => Array.isArray(b) && b.length === 4 && num(b[0], 0, 1) && num(b[1], 0, 1) && num(b[2], 0.001, 1) && num(b[3], 0.001, 1) && b[0] + b[2] <= 1.0001 && b[1] + b[3] <= 1.0001;
    const overlay = (o, name) => {
      req(o && typeof o === 'object' && !Array.isArray(o) && RASTER.test(o.src || ''), `${at}.${name}.src must be a painted raster file under assets/ (.webp/.png)`);
      req(okBox(o && o.box), `${at}.${name}.box [x,y,w,h] inside the canvas`);
    };
    if (r.faces !== undefined) {
      const F = r.faces;
      const okF = F && typeof F === 'object' && !Array.isArray(F);
      req(okF && Object.keys(F).length > 0 && Object.keys(F).every((x) => RIG_FACE_IDS.includes(x)), `${at}.faces: object with keys from ${RIG_FACE_IDS.join(',')}`);
      if (okF) for (const [id, fc] of Object.entries(F)) overlay(fc, 'faces.' + id);
    }
    if(native)overlay(r.blinkBack,'blinkBack');
    if (r.blink !== undefined) overlay(r.blink, 'blink');
    if (r.mouths !== undefined) {
      const Mo = r.mouths;
      const okM = Mo && typeof Mo === 'object' && !Array.isArray(Mo);
      req(okM && Object.keys(Mo).length > 0 && Object.keys(Mo).every((x) => RIG_MOUTH_IDS.includes(x)), `${at}.mouths: object with keys from ${RIG_MOUTH_IDS.join(',')}`);
      if (okM) for (const [id, mo] of Object.entries(Mo)) overlay(mo, 'mouths.' + id);
    }
    if (r.skeleton !== undefined) {
      req(r.skeleton && typeof r.skeleton === 'object' && !Array.isArray(r.skeleton), `${at}.skeleton must be an object`);
      if (r.skeleton && typeof r.skeleton === 'object' && !Array.isArray(r.skeleton)) {
        for (const j of ['pelvis', 'spine', 'chest', 'neck', 'head', 'clavL', 'clavR', 'shoulderNear', 'elbowNear', 'shoulderFar', 'elbowFar']) {
          const pt = r.skeleton[j];
          req(Array.isArray(pt) && pt.length === 2 && num(pt[0], 0, 1) && num(pt[1], 0, 1), `${at}.skeleton.${j} [x,y] in 0..1`);
        }
      }
    }
    if (r.keyPoses !== undefined) {
      const K = r.keyPoses;
      const okK = K && typeof K === 'object' && !Array.isArray(K);
      req(okK && Object.keys(K).length > 0 && Object.keys(K).every((x) => KEY_POSE_SLOTS.includes(x)), `${at}.keyPoses: object with keys from ${KEY_POSE_SLOTS.join(',')} (P1 is the rig itself)`);
      if (okK) for (const [id, kp] of Object.entries(K)) {
        req(kp && typeof kp === 'object' && !Array.isArray(kp) && RASTER.test(kp.src || ''), `${at}.keyPoses.${id}.src must be a painted raster file under assets/ (.webp/.png)`);
        if (kp && typeof kp === 'object' && kp.box !== undefined) req(okBox(kp.box), `${at}.keyPoses.${id}.box [x,y,w,h] inside the canvas`);
      }
    }
  }
}

// Every painted file a skin references (symbols, scene rasters, rig layers, expression faces,
// blink and mouth overlays, adult key poses) -
// the build copies exactly these into assets/art/.
export function skinArtRefs(s) {
  const a = (s && s.assets) || {};
  const rig = a.heroineRig && typeof a.heroineRig === 'object' ? a.heroineRig : {};
  const obj = (o) => o && typeof o === 'object' && !Array.isArray(o);
  const faces = (r) => [...(r && obj(r.faces) ? Object.values(r.faces).map((f) => f && f.src) : []),
    ...(r && obj(r.blinkBack) ? [r.blinkBack.src] : []), ...(r && obj(r.blink) ? [r.blink.src] : []), ...(r && obj(r.mouths) ? Object.values(r.mouths).map((m) => m && m.src) : []),
    ...(r && obj(r.keyPoses) ? Object.values(r.keyPoses).map((k) => k && k.src) : [])];
  return [...CANON.map((k) => (a.symbols || {})[k]), ...RASTER_KEYS.map((k) => a[k]),
    ...OPTIONAL_RASTER_KEYS.map((k) => a[k]),
    ...RIG_KEYS.flatMap((k) => ((rig[k] && Array.isArray(rig[k].layers)) ? rig[k].layers.map((l) => l && l.src) : [])),
    ...RIG_KEYS.flatMap((k) => faces(rig[k]))].filter(Boolean);
}
