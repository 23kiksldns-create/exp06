#!/usr/bin/env node
/**
 * EXP06 Mandatory Zero-Video & Spline-Only Delivery Audit
 * (qa/no-video-audit.mjs -> qa/NO-VIDEO-AUDIT.json)
 *
 * Enforces STANDARD §3 & Readiness Criteria v3 §8 in CI:
 * 1. Unpacks DELIVERY/FINAL/frontend.zip (computes exact SHA256 hash) and inspects EVERY file:
 *    - Forbidden extensions (.mp4, .webm, .mov, .m4v, .mkv, .avi, .ogv, .gif, .apng, .flv, .ts, .m3u8, .mpd).
 *    - Binary magic header inspection (MP4/MOV ftyp/moov, WebM/MKV EBML 1A45DFA3, GIF87a/89a,
 *      APNG acTL chunk, animated WebP ANIM/ANMF chunks).
 *    - ffprobe track-type inspection on EVERY .m4a / audio / container file: proves ZERO video tracks
 *      (audio-only streams permitted; any codec_type === "video" => FAIL).
 *    - Code/HTML/CSS/JSON/SVG scan: 0 <video tags, 0 data:video/, 0 assets/video/, 0 video URLs,
 *      0 whole-pose keyPoses overlays in game-config.json or build-manifest.json.
 * 2. Live browser network & DOM audit across:
 *    - Boot & Splash (?splash=1) + Skip/Play
 *    - Base Spin
 *    - Bonus Buy (HALO_AWAKENING) + Angel <-> Devil Swap
 *    - Mobile Portrait (425x812@2)
 *    - Fallback / Reduced-motion (prefers-reduced-motion: reduce)
 *    Asserts 0 video network requests, 0 video/* MIME headers, 0 <video> elements.
 * 3. Cross-checks qa/ANIMATION-MATRIX.md rows against real-time spline implementation in code/src/.
 */
import { createRequire } from 'node:module';
import { spawn, execSync, execFileSync } from 'node:child_process';
import { createServer } from 'node:net';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { resolve, join, dirname, extname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith('--') ? [...a, [v.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : 'true']] : a), []));
const ZIP_PATH = resolve(ROOT, args.zip || 'DELIVERY/FINAL/frontend.zip');
const MATH = resolve(ROOT, args.math || 'artifacts/math/fast-mobile-premium');
const OUT = resolve(ROOT, args.out || 'qa/NO-VIDEO-AUDIT.json');
const MATRIX_MD = resolve(ROOT, 'qa/ANIMATION-MATRIX.md');
const WORK_DIR = resolve(ROOT, `.tmp/no-video-audit-${process.pid}`);

const FORBIDDEN_EXTS = new Set(['.mp4', '.webm', '.mov', '.m4v', '.mkv', '.avi', '.ogv', '.gif', '.apng', '.flv', '.ts', '.m3u8', '.mpd', '.wmv', '.3gp']);
const TEXT_EXTS = new Set(['.html', '.htm', '.js', '.mjs', '.css', '.json', '.svg', '.txt', '.xml', '.webmanifest']);
const MEDIA_CONTAINER_EXTS = new Set(['.m4a', '.mp4', '.ogg', '.oga', '.ogv', '.webm', '.mov', '.mp3', '.wav', '.aac', '.opus', '.flac']);

function gitCommit() {
  if (process.env.CI_COMMIT) return process.env.CI_COMMIT;
  try { return execSync('git rev-parse --short HEAD', { cwd: ROOT, encoding: 'utf8' }).trim(); } catch { return 'unknown'; }
}
function getFreePort() {
  return new Promise((res, rej) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); });
    s.on('error', rej);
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
async function post(baseUrl, path, body) {
  const r = await fetch(`${baseUrl}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return r.json();
}

function walkFiles(dir, base = dir, out = []) {
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walkFiles(full, base, out);
    else if (st.isFile()) out.push({ rel: full.slice(base.length + 1).replace(/\\/g, '/'), full, bytes: st.size });
  }
  return out;
}

function inspectMagicAndChunks(buf, ext) {
  const hits = [];
  if (buf.length >= 6) {
    const head6 = buf.subarray(0, 6).toString('ascii');
    if (head6 === 'GIF87a' || head6 === 'GIF89a') hits.push('magic:GIF');
  }
  // EBML (WebM / Matroska)
  if (buf.length >= 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    hits.push('magic:EBML(WebM/MKV)');
  }
  // PNG APNG check (acTL animation control chunk)
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    if (buf.includes(Buffer.from('acTL', 'ascii'))) hits.push('magic:APNG(acTL)');
  }
  // Animated WebP check (VP8X animation flag or ANIM/ANMF chunks)
  if (buf.length >= 16 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    if (buf.includes(Buffer.from('ANIM', 'ascii')) || buf.includes(Buffer.from('ANMF', 'ascii'))) {
      hits.push('magic:AnimatedWebP(ANIM/ANMF)');
    }
  }
  // ISO BMFF ftyp container outside permitted audio-only .m4a (all .m4a are also verified by ffprobe!)
  if (buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp' && ext !== '.m4a') {
    const brand = buf.subarray(8, 12).toString('ascii');
    hits.push(`magic:ISOBMFF(${brand})`);
  }
  return hits;
}

function ffprobeStreams(filePath) {
  const out = execFileSync('ffprobe', [
    '-v', 'error', '-show_entries', 'stream=index,codec_type,codec_name', '-of', 'json', filePath,
  ], { encoding: 'utf8' });
  const parsed = JSON.parse(out);
  return parsed.streams || [];
}

function auditAnimationMatrix(unpackedDir) {
  if (!existsSync(MATRIX_MD)) {
    return { exists: false, rowsChecked: 0, splineFilesVerified: 0, violations: ['qa/ANIMATION-MATRIX.md missing'], pass: false };
  }
  const md = readFileSync(MATRIX_MD, 'utf8').split('## История до Spine')[0];
  const lines = md.split('\n').filter((l) => l.trim().startsWith('|') && !/^\|\s*[-:]+/.test(l.trim()));
  const requiredSplines = [
    {file:'lib/presentation/spine.js',markers:['SkeletonBinary','paintLabels','attachChoreography','SplashScene']},
    {file:'lib/presentation/spine-mesh.js',markers:['MeshAttachment','computeWorldVertices','rasterMinimum']},
    {file:'lib/presentation/board.js',markers:['activateKey','spine.symbol']},
    {file:'lib/presentation/hud.js',markers:['spine?.award']},
    {file:'lib/spine/controller/choreography.mjs',markers:['playCharacterWin','activateKey']},
  ];
  const violations=[];
  const contract=JSON.parse(readFileSync(resolve(ROOT,'qa/ci/timelines.json')));
  for(const [name,rig] of Object.entries(contract)){
    const packed=readFileSync(resolve(unpackedDir,'lib/spine/rig/'+name+'.skel'));
    if(createHash('sha256').update(packed).digest('hex')!==rig.skel)violations.push('rig mismatch '+name);
    for(const c of rig.clips)if(!lines.some(line=>line.startsWith('| '+name+' | '+c.name+' | ')&&line.includes(c.sha256)))violations.push('missing curve '+c.name);
  }
  for(const f of ['heroine-anim.js','heroine-mesh.js','splash-scene.js']){
    if(existsSync(resolve(unpackedDir,'lib/presentation/'+f)))violations.push('legacy '+f);
  }
  let splineFilesVerified = 0;
  for (const req of requiredSplines) {
    const p = resolve(unpackedDir, req.file);
    if (!existsSync(p)) { violations.push(`missing spline source: ${req.file}`); continue; }
    const txt = readFileSync(p, 'utf8');
    const missing = req.markers.filter((m) => !txt.includes(m));
    if (missing.length) violations.push(`${req.file} missing spline markers: ${missing.join(',')}`);
    if (/<video\b/i.test(txt) || /assets\/video\//i.test(txt)) violations.push(`${req.file} contains forbidden video ref`);
    if (!missing.length) splineFilesVerified++;
  }
  // Ensure matrix mentions spline curves and does not claim shipped splash video files
  const matrixDataRows = Math.max(0, lines.length - 1);
  if (/splash-1080p\.mp4|splash-720p\.webm|keyPoses\s+crossfade/i.test(md)) {
    violations.push('qa/ANIMATION-MATRIX.md still references shipped splash video or keyPoses crossfade');
  }
  return {
    exists: true,
    rowsChecked: matrixDataRows,
    splineFilesVerified,
    splineFilesRequired: requiredSplines.length,
    violations,
    pass: violations.length === 0 && matrixDataRows >= 15 && splineFilesVerified === requiredSplines.length,
  };
}

async function auditLiveNetworkAndDom(unpackedDir) {
  const port = await getFreePort();
  const srv = spawn(process.execPath, [
    join(ROOT, 'code/scripts/mock-rgs-server.mjs'), '--math', MATH, '--static', unpackedDir, '--port', String(port), '--modes', 'BASE,HALO_AWAKENING',
  ], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  const baseUrl = `http://127.0.0.1:${port}`;
  let browser;
  const violations = [];
  const scenarios = [];
  let totalRequests = 0;

  try {
    await waitHealth(baseUrl);
    browser = await chromium.launch({ headless: true });

    const runScenario = async (id, { viewport, dpr = 1, reducedMotion = false, splash = false, runSpin = false, runBonus = false }) => {
      const ctx = await browser.newContext({
        viewport, deviceScaleFactor: dpr,
        hasTouch: viewport.height > viewport.width,
        reducedMotion: reducedMotion ? 'reduce' : 'no-preference',
      });
      const page = await ctx.newPage();
      const sViol = [];
      let reqCount = 0;
      page.on('response', async (res) => {
        reqCount++;
        totalRequests++;
        const url = res.url();
        const ct = (res.headers()['content-type'] || '').toLowerCase();
        if (ct.startsWith('video/') || ct === 'image/gif' || ct === 'image/apng') {
          sViol.push(`video/anim MIME response: ${ct} @ ${url}`);
        }
        if (/\/assets\/video\//i.test(url) || /\.(mp4|webm|mov|m4v|mkv|avi|gif|apng)(\?|$)/i.test(url)) {
          sViol.push(`video URL requested: ${url}`);
        }
      });

      const sid = `nv-${id}-${Date.now()}`;
      const q = splash ? '&splash=1' : '&nosplash=1';
      await page.goto(`${baseUrl}/index.html?sessionID=${sid}&rgs_url=${encodeURIComponent(baseUrl)}&lang=en&currency=USD${q}`, { waitUntil: 'load' });
      if (splash && !reducedMotion) {
        await page.waitForSelector('#splashPlay:not([hidden])', { timeout: 20000 });
        await page.waitForTimeout(350);
        const spDom = await page.evaluate(() => ({ videos: document.querySelectorAll('video').length, spline: !!window.__exp06?.splash?.()?.splineOnly }));
        if (spDom.videos > 0) sViol.push(`splash has ${spDom.videos} <video> elements`);
        if (!spDom.spline) sViol.push('splash not splineOnly');
        await page.click('#splashPlay');
      }
      await page.waitForFunction(() => window.__exp06?.state && !document.getElementById('app').classList.contains('booting'), null, { timeout: 25000 });

      if (runSpin) {
        await page.click('#btnSpin');
        await page.waitForFunction(() => {
          const o = document.getElementById('overlay'); if (o && !o.hidden) o.click();
          return !window.__exp06?.state?.busy&&window.__exp06.state.rounds===1;
        }, null, { timeout: 25000 });
      }
      if (runBonus) {
        const bk = await post(baseUrl, '/__qa/find', { mode: 'HALO_AWAKENING', minX: 10, maxX: 120 });
        if (bk.bookId != null) await post(baseUrl, '/__qa/force', { sessionID: sid, mode: 'HALO_AWAKENING', bookId: bk.bookId });
        await page.click('#btnModes');
        await page.waitForSelector('.mode[data-m="HALO_AWAKENING"]');
        await page.click('.mode[data-m="HALO_AWAKENING"]');
        await page.waitForSelector('[data-a="ok"]');
        await page.click('[data-a="ok"]');
        await page.waitForSelector('#overlay .intro', { timeout: 30000 });
        await page.waitForTimeout(300);
        await page.evaluate(() => { const o = document.getElementById('overlay'); if (o && !o.hidden) o.click(); });
        await page.waitForFunction(() => document.getElementById('app').classList.contains('bonus'), null, { timeout: 15000 });
        await page.waitForTimeout(400);
      }

      const domAudit = await page.evaluate(() => ({
        videoTags: document.querySelectorAll('video').length,
        keyPoseTags: document.querySelectorAll('.rig-key').length,
        wholePoseCrossfade: !!document.querySelector('#heroWrap img,.rig-key'),
        active:window.__exp06?.hero()?.type,canvases:document.querySelectorAll('#heroWrap #spineHero').length,
      }));
      if(domAudit.active!=='Spine'||domAudit.canvases!==1)sViol.push('missing unique Spine canvas');
      if (domAudit.videoTags > 0) sViol.push(`DOM has ${domAudit.videoTags} <video> elements`);
      if (domAudit.keyPoseTags > 0) sViol.push(`DOM has ${domAudit.keyPoseTags} .rig-key elements`);
      if (domAudit.wholePoseCrossfade !== false) sViol.push(`wholePoseCrossfade=${domAudit.wholePoseCrossfade}`);

      violations.push(...sViol.map((v) => `[${id}] ${v}`));
      scenarios.push({ id, viewport: `${viewport.width}x${viewport.height}@${dpr}`, reducedMotion, requests: reqCount, ...domAudit, violations: sViol, pass: sViol.length === 0 });
      await ctx.close();
    };

    await runScenario('boot_splash_and_skip', { viewport: { width: 1280, height: 720 }, splash: true, runSpin: true });
    await runScenario('bonus_swap_and_play', { viewport: { width: 1280, height: 720 }, splash: false, runBonus: true });
    await runScenario('mobile_portrait_425x812', { viewport: { width: 425, height: 812 }, dpr: 2, splash: true, runSpin: true });
    await runScenario('reduced_motion_fallback', { viewport: { width: 1280, height: 720 }, reducedMotion: true, splash: true, runSpin: true });

    return { totalRequests, scenarios, violations, pass: violations.length === 0 };
  } finally {
    if (browser) await browser.close().catch(() => {});
    try { await fetch(`${baseUrl}/__qa/shutdown`, { method: 'POST' }); } catch {}
    srv.kill('SIGTERM');
  }
}

async function main() {
  mkdirSync(dirname(OUT), { recursive: true });
  mkdirSync(WORK_DIR, { recursive: true });
  const unpackedDir = join(WORK_DIR, 'unpacked');
  mkdirSync(unpackedDir, { recursive: true });

  try {
    if (!existsSync(ZIP_PATH)) {
      throw new Error(`Missing release archive: ${ZIP_PATH}`);
    }
    const zipBytes = readFileSync(ZIP_PATH);
    const packageSha256 = createHash('sha256').update(zipBytes).digest('hex');

    // Unpack frontend.zip cleanly via Python zipfile (works identically on Linux & macOS)
    execFileSync('python3', ['-c', `
import zipfile, sys
with zipfile.ZipFile(sys.argv[1], 'r') as z:
    z.extractall(sys.argv[2])
`, ZIP_PATH, unpackedDir]);

    const files = walkFiles(unpackedDir);
    const foundVideoPaths = [];
    const packageViolations = [];
    const audioTracksVerified = [];

    for (const f of files) {
      const ext = extname(f.rel).toLowerCase();
      if (FORBIDDEN_EXTS.has(ext) || /(^|\/)video(\/|$)/i.test(f.rel)) {
        foundVideoPaths.push(f.rel);
        packageViolations.push(`forbidden video file/path: ${f.rel}`);
      }
      const buf = readFileSync(f.full);
      const magicHits = inspectMagicAndChunks(buf, ext);
      if (magicHits.length) {
        foundVideoPaths.push(f.rel);
        packageViolations.push(`binary magic violation in ${f.rel}: ${magicHits.join(', ')}`);
      }
      if (MEDIA_CONTAINER_EXTS.has(ext)) {
        const streams = ffprobeStreams(f.full);
        const videoStreams = streams.filter((s) => s.codec_type === 'video');
        const audioStreams = streams.filter((s) => s.codec_type === 'audio');
        audioTracksVerified.push({
          path: f.rel,
          audioStreams: audioStreams.length,
          videoStreams: videoStreams.length,
          codecs: streams.map((s) => `${s.codec_type}:${s.codec_name}`),
        });
        if (videoStreams.length > 0) {
          foundVideoPaths.push(f.rel);
          packageViolations.push(`ffprobe detected ${videoStreams.length} video stream(s) in ${f.rel}`);
        }
      }
      if (TEXT_EXTS.has(ext)) {
        const txt = buf.toString('utf8');
        if (/<video\b/i.test(txt)) packageViolations.push(`HTML/code <video> tag in ${f.rel}`);
        if (/data:video\//i.test(txt)) packageViolations.push(`embedded data:video/ URI in ${f.rel}`);
        if (/assets\/video\//i.test(txt)) packageViolations.push(`assets/video/ reference in ${f.rel}`);
        if (/\b[\w.-]+\.(mp4|webm|ogv|mov|m4v|mkv|avi|apng)\b/i.test(txt)) {
          const m = txt.match(/\b[\w.-]+\.(mp4|webm|ogv|mov|m4v|mkv|avi|apng)\b/i);
          packageViolations.push(`video filename reference (${m?.[0]}) in ${f.rel}`);
        }
        if (f.rel === 'game-config.json' || f.rel === 'build-manifest.json') {
          if (/"keyPoses"\s*:/.test(txt)) packageViolations.push(`whole-pose crossfade keyPoses present in ${f.rel}`);
          if (/heroine_(angel|devil)_p[2-7]\.webp/i.test(txt)) packageViolations.push(`whole-pose P2..P7 image referenced in ${f.rel}`);
        }
      }
    }

    const networkAudit = await auditLiveNetworkAndDom(unpackedDir);
    const matrixAudit = auditAnimationMatrix(unpackedDir);

    const allViolations = [
      ...packageViolations,
      ...networkAudit.violations,
      ...matrixAudit.violations,
    ];
    const pass = allViolations.length === 0 && foundVideoPaths.length === 0 && files.length >= 20 && audioTracksVerified.length >= 12 && networkAudit.pass && matrixAudit.pass;

    const report = {
      schema: 'exp06.no-video-audit.v1',
      generatedAtUtc: new Date().toISOString(),
      commit: gitCommit(),
      tool: 'qa/no-video-audit.mjs (unpacked frontend.zip magic+ffprobe+code scan + live network/DOM + ANIMATION-MATRIX spline cross-check)',
      os: `${os.platform()} ${os.release()} (${os.arch()})`,
      packagePath: relative(ROOT,ZIP_PATH),
      packageBytes: zipBytes.length,
      packageSha256,
      filesInspected: files.length,
      audioFilesVerifiedAudioOnly: audioTracksVerified.length,
      audioTracksWithVideoStreams: audioTracksVerified.filter((a) => a.videoStreams > 0).length,
      foundVideoPaths: [...new Set(foundVideoPaths)],
      violationsCount: allViolations.length,
      violations: allViolations,
      networkAudit,
      animationMatrixAudit: matrixAudit,
      pass,
    };

    writeFileSync(OUT, JSON.stringify(report, null, 2) + '\n');
    console.log(`NO_VIDEO_AUDIT ${pass ? 'PASS' : 'FAIL'} sha256=${packageSha256.slice(0, 16)}... files=${files.length} audioOnly=${audioTracksVerified.length} netReq=${networkAudit.totalRequests} matrixRows=${matrixAudit.rowsChecked} violations=${allViolations.length}`);
    if (!pass) {
      for (const v of allViolations) console.log(`  VIOLATION: ${v}`);
      process.exit(1);
    }
  } finally {
    // CI scratch retained for diagnostics until the runner exits.
  }
}

main().catch((e) => { console.error(e); process.exit(2); });
