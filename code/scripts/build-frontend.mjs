// Build the standalone Stake Engine frontend (static files only) for one skin.
// PROVENANCE: adapted from Zcode OPUS-5.5.4 scripts/build-frontend.mjs (docs/PROVENANCE.json).
// EXP06 changes: own source layout (src/app, src/presentation, src/runtime); painted raster
// assets copied ONLY when referenced by the validated skin (incl. the optional cut-out heroine
// rig layers); original MP3 audio pack;
// game-config derived from the math certificate + model + paytable of the chosen profile;
// build-manifest with sha256 + byte budget per file.
// QA builds only (--qa-clock, own out dir): src/qa/qa-timewarp.js is copied and loaded before
// main.js for frame-by-frame event-clip capture; release builds never contain it
// (tests/qa-timewarp.test.mjs) and stay byte-identical to a build without the flag.
// Usage: node scripts/build-frontend.mjs --skin skins/halo-mischief/skin.json --assets <dir>
//        --math <publishDir> --profile profiles/fast-mobile-premium --out <dist> [--studio] [--qa-clock]
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, readdirSync, statSync, copyFileSync } from 'node:fs';
import { join, dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { buildPaytable } from '../src/math/cluster.js';
import { validateSkin, skinArtRefs } from '../src/presentation/skin.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const FRONTEND_VERSION = '1.8.3';
const sha = (b) => createHash('sha256').update(b).digest('hex');

export function buildFrontend({ skin, assetsDir, mathDir, profileDir, out, studio = false, qaClock = false, idleBoard = 'abcdefghabcdefghaabcdefgh' }) {
  // Compile a separate skin for the shipped renderer. Archive skins and their
  // legacy full-pose exports remain intact in source control.
  skin=structuredClone(skin);
  const native=join(ROOT,'../build/native');
  const originals=JSON.parse(readFileSync(join(native,'slots.json'),'utf8'));
  for(const key of ['heroine','heroineBonus']){
    const rig=skin.assets.heroineRig[key];
    const form=skin.assets[key].includes('angel')?'angel':'devil';
    const art=originals[form];
    skin.assets[key]=art.idle.src;
    const {faces,mouths,keyPoses,...rest}=rig;
    skin.assets.heroineRig[key]={...rest,layers:art.layers,blink:art.blink,blinkBack:art.blinkBack,mouths:{smile:art.smile}};
  }
  const errs = validateSkin(skin);
  if (errs.length) throw new Error('skin invalid:\n - ' + errs.join('\n - '));
  if (existsSync(out)) rmSync(out, { recursive: true });
  for (const d of ['lib/runtime', 'lib/presentation', 'assets/art', 'assets/audio/sfx', 'assets/audio/music']) mkdirSync(join(out, d), { recursive: true });
  const copy = (src, dst, rewrite) => {
    let s = readFileSync(join(ROOT, src), 'utf8');
    if (rewrite) s = rewrite(s);
    if (/https?:\/\/(?!www\.w3\.org)[a-z0-9-]+\.[a-z]/i.test(s)) throw new Error('external URL found in ' + src);
    if (/<svg|image\/svg\+xml/i.test(s)) throw new Error('inline SVG art found in ' + src + ' (painted raster art only)');
    if (/<video\b|assets\/video\/|video\/mp4|video\/webm|data:video\//i.test(s)) throw new Error('forbidden video reference found in ' + src + ' (STANDARD §3 spline-only rule)');
    writeFileSync(join(out, dst), s);
  };
  for (const f of ['launch.js', 'rgs.js', 'lifecycle.js', 'money.js', 'locales-17.js', 'jurisdiction.js']) copy('src/runtime/' + f, 'lib/runtime/' + f); // mock.js intentionally excluded
  for (const f of ['skin.js', 'character-track.js', 'spine.js', 'spine-mesh.js', 'density.mjs', 'audio.js', 'board.js', 'fx.js', 'player.js', 'hud.js']) copy('src/presentation/' + f, 'lib/presentation/' + f);
  for(const dir of ['controller','rig']){
    mkdirSync(join(out,'lib/spine',dir),{recursive:true});
    for(const f of readdirSync(join(ROOT,'spine',dir)))copyFileSync(join(ROOT,'spine',dir,f),join(out,'lib/spine',dir,f));
  }
  copyFileSync(join(ROOT,'spine/core/iife/spine-core.min.js'),join(out,'lib/spine/core.js'));
  const license=readFileSync(join(ROOT,'spine/core/Animation.js'),'utf8').split('*/')[0]+'*/';
  writeFileSync(join(out,'lib/spine/LICENSE.txt'),license);
  // release builds drop the studio live-preview hook (kept only with --studio for the skin studio)
  const stripStudio = (s) => (studio ? s : s.replace(/\n\s*\/\* STUDIO-HOOK-START[\s\S]*?STUDIO-HOOK-END \*\//, ''));
  copy('src/app/main.js', 'main.js', (s) => stripStudio(s).replace(/'\.\.\/(runtime|presentation)\//g, "'./lib/$1/"));
  copy('src/app/i18n.js', 'i18n.js', (s) => s.replace(/(['"])\.\.\/runtime\//g, '$1./lib/runtime/'));
  copy('src/app/safe-area.js', 'safe-area.js');
  const qaTag = (s) => (qaClock ? s.replace('<link rel="stylesheet"', '<script src="./qa-timewarp.js"></script>\n<link rel="stylesheet"') : s);
  copy('src/app/index.html', 'index.html', (s) => qaTag(s.replace(/<title>[^<]*<\/title>/, `<title>${skin.title.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</title>`)));
  if (qaClock) copy('src/qa/qa-timewarp.js', 'qa-timewarp.js');
  copy('src/app/styles.css', 'styles.css');
  // painted art referenced by the skin only (assets/art/<file> <- <assetsDir>/<file>)
  for (const r of new Set(skinArtRefs(skin))) {
    const file=r.replace(/^assets\/art\//, '');
    const src=file.startsWith('heroine_')&&!existsSync(join(native,file)) ? join(ROOT,'../assets/owner-final/heroine-h09',file)
      : join(native,file);
    if (!existsSync(src)) throw new Error('missing painted asset ' + src);
    copyFileSync(src, join(out, r));
  }
  // design-system fonts (SIL OFL 1.1, Latin+Cyrillic subsets, self-hosted; licence texts + fonts-manifest.json shipped beside them).
  // The shipped fonts-manifest.json drops the download URLs (no external URL in shipped files); file / SHA-256 / version /
  // licence stay, and the full source record (with URLs) stays in assets/production/fonts and docs/ASSET-PROVENANCE.json.
  const fontsDir = join(assetsDir, 'fonts');
  if (existsSync(fontsDir)) {
    mkdirSync(join(out, 'assets/fonts'), { recursive: true });
    for (const f of readdirSync(fontsDir).sort()) {
      if (/\.(woff2|txt)$/.test(f)) copyFileSync(join(fontsDir, f), join(out, 'assets/fonts', f));
      else if (f === 'fonts-manifest.json') {
        const fm = JSON.parse(readFileSync(join(fontsDir, f), 'utf8'));
        for (const o of fm.outputs || []) for (const k of ['source', 'license']) if (o[k]) delete o[k].url;
        writeFileSync(join(out, 'assets/fonts', f), JSON.stringify(fm, null, 1) + '\n');
      }
    }
  }
  const am = JSON.parse(readFileSync(join(assetsDir, 'audio/audio-manifest.json'), 'utf8'));
  for (const f of am.files) {
    const src = join(assetsDir, 'audio', f.path);
    if (am.schema === 'exp06.audio-pack.v2' && sha(readFileSync(src)) !== f.sha256) throw new Error('audio SHA mismatch: ' + f.path);
    copyFileSync(src, join(out, 'assets/audio', f.path));
  }
  if (am.schema === 'exp06.audio-pack.v2') {
    copyFileSync(join(assetsDir, 'audio/audio-manifest.json'), join(out, 'assets/audio/audio-manifest.json'));
    copyFileSync(join(assetsDir, 'audio/THIRD-PARTY-NOTICES.txt'), join(out, 'THIRD-PARTY-NOTICES.txt'));
  }
  // STANDARD §3 (R 17.12.2026): ZERO video files (MP4/WebM/GIF/APNG) may enter the game build,
  // preload, cache, or delivery ZIP. Original source videos stay outside delivery in code/assets/production/video/.
  // game config from the profile + signed certificate
  const model = JSON.parse(readFileSync(join(profileDir, 'math-model.json'), 'utf8'));
  const pt = buildPaytable(JSON.parse(readFileSync(join(profileDir, 'paytable-source.json'), 'utf8')));
  const cert = JSON.parse(readFileSync(join(mathDir, 'certificate.json'), 'utf8'));
  if (cert.gameId !== model.gameId) throw new Error(`certificate gameId ${cert.gameId} != model ${model.gameId}`);
  const config = {
    gameId: model.gameId, frontendVersion: FRONTEND_VERSION, mathVersion: cert.mathVersion, rtpPercent: '96.00%', maxWinX: model.capWire / 100,
    paytable: pt.map((row) => [5, 6, 7, 8, 9, 10, 11, 12].map((n) => row[n])),
    modes: model.modeOrder.map((id) => modeConfig(id, model, cert)),
    idleBoard, skin,
  };
  writeFileSync(join(out, 'game-config.json'), JSON.stringify(config));
  // Skin invariance: everything except config.skin (and the art it references) must be
  // identical for every skin of the same math profile -> one hash to compare.
  const { skin: _skin, ...invariant } = config;
  const invariantConfigSha256 = sha(JSON.stringify(invariant));
  const files = [];
  const walk = (d) => { for (const n of readdirSync(d).sort()) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else files.push(p); } };
  walk(out);
  const manifest = files.map((p) => {
    const rel = relative(out, p).split('\\').join('/');
    if (/\.(mp4|webm|mov|mkv|avi|gif|apng)$/i.test(rel) || /^assets\/video\//i.test(rel)) {
      throw new Error('forbidden video asset in build output: ' + rel);
    }
    return { path: rel, bytes: statSync(p).size, sha256: sha(readFileSync(p)) };
  });
  const bytes = (re) => manifest.filter((f) => re.test(f.path)).reduce((a, f) => a + f.bytes, 0);
  const budget = { totalBytes: bytes(/./), codeBytes: bytes(/\.(js|css|html|json)$/), artBytes: bytes(/^assets\/art\//), audioBytes: bytes(/^assets\/audio\//), fontBytes: bytes(/^assets\/fonts\//), videoBytes: bytes(/^assets\/video\//) };
  writeFileSync(join(out, 'build-manifest.json'), JSON.stringify({ gameId: model.gameId, skin: skin.id, frontendVersion: FRONTEND_VERSION, mathVersion: cert.mathVersion, certificateSha256: sha(readFileSync(join(mathDir, 'certificate.json'))), invariantConfigSha256, studio, ...(qaClock ? { qaClock: true } : {}), budget, files: manifest }, null, 2) + '\n');
  return { manifest, budget, invariantConfigSha256 };
}

// Per-mode facts shown in the rules, all derived from the model + certificate of the
// math publish set: cost, raid keys, free-drop variant, exact mystery odds, max win, RTP.
function modeConfig(id, model, cert) {
  const m = model.modes[id], c = cert.modes[id];
  if (!c) throw new Error(`certificate has no mode ${id}`);
  const fv = (v) => ({ variant: v, spins: model.fsVariants[v].spins, rule: model.fsVariants[v].rule, minVault: model.fsVariants[v].minVault });
  const variant = m.fs || m.fsVariant || null;
  const [num, den] = String(c.rtp).split('/').map(BigInt);
  const rtp = (Number((num * 1000000n) / den) / 10000).toFixed(2) + '%';
  let branches;
  if (m.kind === 'mystery') {
    const tot = BigInt(c.totalWeight);
    branches = m.branches.map((b) => ({ ...fv(b), percent: Number((BigInt(c.branchMass[b]) * 20000n + tot) / (2n * tot)) / 100 }));
  }
  return { id, cost: m.cost, kind: m.kind, keys: m.raidKeys || 0, keyMin: m.raidMin || 0, fs: variant ? { ...fv(variant), guaranteed: m.kind !== 'spin' || !!m.raidKeys } : null, branches, maxWinX: c.maxPayoutMultiplier / 100, rtp };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith('--') ? [...a, [v.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : 'true']] : a), []));
  for (const k of ['skin', 'assets', 'math', 'profile', 'out']) if (!args[k]) { console.error('usage: --skin S --assets DIR --math DIR --profile DIR --out DIR'); process.exit(2); }
  const skin = JSON.parse(readFileSync(resolve(args.skin), 'utf8'));
  const { manifest, budget } = buildFrontend({ skin, assetsDir: resolve(args.assets), mathDir: resolve(args.math), profileDir: resolve(args.profile), out: resolve(args.out), studio: args.studio === 'true', qaClock: args['qa-clock'] === 'true' });
  console.log(`built ${manifest.length} files -> ${args.out} (skin ${skin.id})${args['qa-clock'] === 'true' ? ' [QA clock]' : ''} ${JSON.stringify(budget)}`);
}
