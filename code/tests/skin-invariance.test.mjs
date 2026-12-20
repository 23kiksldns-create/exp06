// Skin invariance: the same math profile built with two different skins must ship
// byte-identical game logic and an identical game-config except the `skin` block.
// A skin may change names, palette, painted art, sound settings and motion - never math,
// costs, bet handling or money formatting.
// Math dir (certificate only): $EXP06_MATH_DIR, else ../../artifacts/math/fast-mobile-premium
// (SSD layout), else ../../build/math (sandbox). Painted assets: $EXP06_ASSETS_DIR, else
// ../../assets/production, else ../../art/production; if none is present the build runs on
// stub files with the same names (art bytes are skin-specific and not part of the invariant).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, mkdtempSync, rmSync, mkdirSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { buildFrontend } from '../scripts/build-frontend.mjs';
import { validateSkin, skinArtRefs } from '../src/presentation/skin.js';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const sha = (b) => createHash('sha256').update(b).digest('hex');
const MATH = [process.env.EXP06_MATH_DIR, here('../../artifacts/math/fast-mobile-premium'), here('../../build/math')]
  .filter(Boolean).find((d) => existsSync(join(d, 'certificate.json')));
const skip = MATH ? false : 'math publish set not found (set EXP06_MATH_DIR)';
const PROFILE = here('../profiles/fast-mobile-premium');
const SKINS = ['halo-mischief', 'mischief-night'].map((id) => JSON.parse(readFileSync(here(`../skins/${id}/skin.json`), 'utf8')));
const TMP = mkdtempSync(join(tmpdir(), 'exp06-skin-'));
after(() => rmSync(TMP, { recursive: true, force: true }));

const refsOf = (skin) => skinArtRefs(skin);
function assetsDir() {
  const real = [process.env.EXP06_ASSETS_DIR, here('../assets/production'), here('../../assets/production'), here('../../art/production')]
    .filter(Boolean).find((d) => existsSync(join(d, 'audio/audio-manifest.json')) && SKINS.every((s) => refsOf(s).every((r) => existsSync(join(d, r.replace(/^assets\/art\//, ''))))));
  if (real) return real;
  const d = join(TMP, 'stub-assets');
  for (const r of new Set(SKINS.flatMap(refsOf))) { const p = join(d, r.replace(/^assets\/art\//, '')); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, 'stub ' + r); }
  mkdirSync(join(d, 'audio/sfx'), { recursive: true });
  writeFileSync(join(d, 'audio/sfx/ui.mp3'), 'stub');
  writeFileSync(join(d, 'audio/audio-manifest.json'), JSON.stringify({ files: [{ path: 'sfx/ui.mp3' }] }));
  return d;
}
const listFiles = (root) => {
  const out = new Map();
  const walk = (d) => { for (const n of readdirSync(d).sort()) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else out.set(relative(root, p).split('\\').join('/'), readFileSync(p)); } };
  walk(root);
  return out;
};
const ASSETS = skip ? null : assetsDir();
const build = (skin, studio = false) => {
  const out = join(TMP, skin.id + (studio ? '-studio' : ''));
  const r = buildFrontend({ skin, assetsDir: ASSETS, mathDir: MATH, profileDir: PROFILE, out, studio });
  return { skin, out, ...r, files: listFiles(out) };
};
const B = skip ? [] : SKINS.map((s) => build(s));
const CODE = /^(lib\/.+\.js|main\.js|i18n\.js|styles\.css)$/;

test('both shipped skins validate and really differ (names, palette, art)', { skip }, () => {
  for (const s of SKINS) assert.deepEqual(validateSkin(s), [], s.id);
  const [a, b] = SKINS;
  assert.notEqual(a.id, b.id);
  assert.notEqual(a.title, b.title);
  assert.notDeepEqual(a.palette, b.palette);
  assert.notDeepEqual(a.modeNames, b.modeNames);
  assert.notDeepEqual(a.variantNames, b.variantNames);
  assert.notDeepEqual(refsOf(a), refsOf(b), 'skins reference different painted art');
});

test('game-config is identical except the skin block; invariant hash equal and reproducible', { skip }, () => {
  const [ca, cb] = B.map((b) => JSON.parse(b.files.get('game-config.json')));
  assert.equal(ca.skin.id, 'halo-mischief');
  assert.equal(cb.skin.id, 'mischief-night');
  const strip = ({ skin, ...rest }) => rest;
  assert.deepEqual(strip(ca), strip(cb));
  assert.equal(B[0].invariantConfigSha256, B[1].invariantConfigSha256);
  for (const b of B) {
    const man = JSON.parse(b.files.get('build-manifest.json'));
    assert.equal(man.invariantConfigSha256, b.invariantConfigSha256);
    assert.equal(sha(JSON.stringify(strip(JSON.parse(b.files.get('game-config.json'))))), b.invariantConfigSha256);
    assert.equal(man.certificateSha256, sha(readFileSync(join(MATH, 'certificate.json'))));
    assert.equal(man.studio, false);
  }
  // the math facts shown to players come from the certificate, identical for both skins
  assert.equal(ca.modes.length, 8);
  assert.deepEqual(ca.modes.map((m) => [m.id, m.cost]), [['BASE', 1], ['SERAPH_BOOST', 3], ['ARCHANGEL_SURGE', 6], ['HALO_AWAKENING', 100], ['LOCKET_BREACH', 250], ['DIVINE_RADIANCE', 300], ['VELVET_BOX', 500], ['MISCHIEF_DOMINION', 1000]]);
  assert.ok(ca.modes.every((m) => m.rtp === '96.00%'));
  assert.equal(ca.maxWinX, 25000);
});

test('game code is byte-identical across skins (only the <title> of index.html differs)', { skip }, () => {
  const code = B.map((b) => [...b.files.keys()].filter((p) => CODE.test(p)).sort());
  assert.deepEqual(code[0], code[1]);
  assert.ok(code[0].includes('lib/runtime/lifecycle.js') && code[0].includes('lib/runtime/money.js') && code[0].includes('main.js'));
  for (const p of code[0]) assert.equal(sha(B[0].files.get(p)), sha(B[1].files.get(p)), p);
  const [ha, hb] = B.map((b) => b.files.get('index.html').toString('utf8'));
  assert.notEqual(ha, hb);
  const noTitle = (h) => h.replace(/<title>[^<]*<\/title>/, '<title></title>');
  assert.equal(noTitle(ha), noTitle(hb));
});

test('audio pack identical; art = exactly the files each skin references', { skip }, () => {
  const audio = B.map((b) => [...b.files.keys()].filter((p) => p.startsWith('assets/audio/')).sort());
  assert.deepEqual(audio[0], audio[1]);
  assert.ok(audio[0].length > 0);
  for (const p of audio[0]) assert.equal(sha(B[0].files.get(p)), sha(B[1].files.get(p)), p);
  for (const b of B) {
    const art = [...b.files.keys()].filter((p) => p.startsWith('assets/art/')).sort();
    const compiled=JSON.parse(b.files.get('game-config.json')).skin;
    assert.deepEqual(validateSkin(compiled),[]);
    assert.deepEqual(art, [...new Set(refsOf(compiled))].sort(), b.skin.id);
    for(const rig of Object.values(compiled.assets.heroineRig)){
      for(const layer of [...rig.layers,rig.blink,rig.blinkBack,rig.mouths.smile]){
        const png=b.files.get(layer.src);
        const size=[png.readUInt32BE(16),png.readUInt32BE(20)];
        assert.deepEqual(size,layer.trim?layer.trim.slice(2):layer.source);
        if(layer===rig.blink||layer===rig.blinkBack){
          const expected=layer.src.includes('_angel_')?[310,100,92,38]:[378,84,98,58];
          assert.deepEqual(layer.crop,expected);
          assert.deepEqual(size,expected.slice(2).map(n=>n*2));
        }else{
          assert.deepEqual(layer.source,[790,1098]);
          const [x,y,w,h]=layer.trim||[0,0,...size];
          assert.ok(x>=0&&y>=0&&x+w<=790&&y+h<=1098&&w>0&&h>0);
        }
        assert.equal(sha(b.files.get(layer.src)),layer.sha256);
      }
    }
    assert.ok(art.every((p) => /\.(webp|png)$/.test(p)), 'painted raster art only');
  }
});

test('a skin cannot carry math or money settings, forbidden wording or vector art', () => {
  const base = SKINS[0];
  for (const k of ['paytable', 'modes', 'betLevels', 'rtp', 'cost', 'maxWinX', 'currency']) {
    const errs = validateSkin({ ...base, [k]: k === 'paytable' ? [[1]] : 1 });
    assert.ok(errs.some((e) => e.includes('unknown skin keys') && e.includes(k)), `${k} rejected`);
  }
  assert.ok(validateSkin({ ...base, modeNames: { ...base.modeNames, HALO_AWAKENING: 'Buy Bonus' } }).some((e) => e.includes('forbidden wording')));
  assert.ok(validateSkin({ ...base, symbols: { ...base.symbols, HALO: 'Cash Halo' } }).some((e) => e.includes('forbidden wording')));
  assert.ok(validateSkin({ ...base, assets: { ...base.assets, heroine: 'assets/art/heroine.svg' } }).some((e) => e.includes('assets.heroine')));
  assert.ok(validateSkin({ ...base, terms: { ...base.terms, de: { vault: 'Truhe' } } }).some((e) => e.includes('terms.de.Vault')));
});

test('release build has no studio hook; studio build keeps it', { skip }, () => {
  for (const b of B) {
    const main = b.files.get('main.js').toString('utf8');
    assert.ok(!main.includes('STUDIO-HOOK') && !main.includes('exp06.skin'), `${b.skin.id} release without hook`);
  }
  const st = build(SKINS[1], true);
  const main = st.files.get('main.js').toString('utf8');
  assert.ok(main.includes('STUDIO-HOOK') && main.includes('exp06.skin'));
  assert.equal(JSON.parse(st.files.get('build-manifest.json')).studio, true);
  assert.equal(st.invariantConfigSha256, B[0].invariantConfigSha256, 'studio preview uses the same math config');
});

test('no external URLs, no SVG, no dev/mock code in the shipped files', { skip }, () => {
  for (const b of B) {
    for (const [p, buf] of b.files) {
      if (!/\.(js|css|html|json)$/.test(p)) continue;
      const s = buf.toString('utf8');
      assert.ok(!/https?:\/\/(?!www\.w3\.org)[a-z0-9-]+\.[a-z]/i.test(s), `${b.skin.id}/${p} external URL`);
      assert.ok(!/<svg|image\/svg\+xml/i.test(s), `${b.skin.id}/${p} SVG`);
    }
    assert.ok(![...b.files.keys()].some((p) => /mock|rgs-sim|studio|\.map$/.test(p)), `${b.skin.id} has no mock/studio/sourcemap files`);
  }
});
