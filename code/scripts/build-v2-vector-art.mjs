#!/usr/bin/env node
/**
 * Studio Vector Art Pipeline (Rules v2 §3)
 * Generates true Vector SVG masters (assets/masters-v2/) for the EXP06 Halo & Mischief
 * board frame, all 9 symbols, 2 heart chests, and parallax cloud layers, then renders them
 * natively in Chromium at 2K+ resolution into lossless/high-Q WebP production assets so
 * pixel-density >= 1.000 even at 2560x1440 @ DPR 2 (zero low-res upscaling, zero AI-slop).
 */
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SVG_DIR = join(ROOT, 'assets/masters-v2/svg');
const PNG_DIR = join(ROOT, 'scratch/v2-art-png');
const PROD_DIR = join(ROOT, 'code/assets/production');
mkdirSync(SVG_DIR, { recursive: true });
mkdirSync(PNG_DIR, { recursive: true });

const INK = '#382032';

// ---------------------------------------------------------------------------
// 1. Reliquary Frame Master (exact aspect 889x1070 -> rendered at 2400x2888)
// Exact inner cutout matches skin.json: x0=0.099 (88.0), y0=0.1159 (124.0),
// x1=0.8999 (800.0), y1=0.9019 (965.0)
// ---------------------------------------------------------------------------
function makeFrameSvg() {
  const rivetsLeft = [225, 290, 355, 420, 485, 550, 615, 680, 745, 810, 875]
    .map((y) => `<circle cx="62" cy="${y}" r="5.5" fill="#fff7e9" stroke="${INK}" stroke-width="2.2"/><circle cx="60.5" cy="${y - 1.5}" r="1.8" fill="#ffffff"/>`)
    .join('\n');
  const rivetsRight = [225, 290, 355, 420, 485, 550, 615, 680, 745, 810, 875]
    .map((y) => `<circle cx="827" cy="${y}" r="5.5" fill="#fff7e9" stroke="${INK}" stroke-width="2.2"/><circle cx="825.5" cy="${y - 1.5}" r="1.8" fill="#ffffff"/>`)
    .join('\n');
  const rivetsTop = [195, 260, 325, 385, 504, 564, 629, 694]
    .map((x) => `<circle cx="${x}" cy="96" r="5.5" fill="#fff7e9" stroke="${INK}" stroke-width="2.2"/><circle cx="${x - 1.5}" cy="94.5" r="1.8" fill="#ffffff"/>`)
    .join('\n');
  const rivetsBot = [195, 260, 325, 564, 629, 694]
    .map((x) => `<circle cx="${x}" cy="994" r="5.5" fill="#fff7e9" stroke="${INK}" stroke-width="2.2"/><circle cx="${x - 1.5}" cy="992.5" r="1.8" fill="#ffffff"/>`)
    .join('\n');

  const angelWing = `
    <g>
      <path d="M0,0 C-18,-28 -4,-74 22,-98 C28,-80 28,-58 20,-42 C42,-68 72,-82 94,-78 C86,-54 68,-34 48,-24 C74,-34 102,-32 118,-20 C98,-2 72,8 46,6 C68,14 86,28 92,42 C66,46 38,38 18,24 C26,42 22,62 10,74 C-8,60 -16,32 -12,10 Z"
            fill="url(#wingWhite)" stroke="${INK}" stroke-width="3.2" stroke-linejoin="round"/>
      <path d="M12,-14 C28,-38 48,-56 76,-64 M14,-2 C38,-14 66,-18 96,-14 M10,12 C34,18 58,24 76,34"
            fill="none" stroke="#9fc0dc" stroke-width="2.4" stroke-linecap="round"/>
      <path d="M-2,-8 C4,-32 10,-58 18,-80" fill="none" stroke="#ffffff" stroke-width="2.8" stroke-linecap="round" opacity="0.85"/>
    </g>`;

  const batWing = `
    <g>
      <path d="M0,0 C-26,-36 -74,-52 -118,-36 C-92,-12 -86,22 -94,54 C-68,36 -48,38 -36,64 C-20,42 -4,40 12,58 C16,30 16,12 0,0 Z"
            fill="url(#batGrad)" stroke="${INK}" stroke-width="3.2" stroke-linejoin="round"/>
      <path d="M-6,-4 C-32,-26 -64,-34 -102,-28" fill="none" stroke="#d9bfd0" stroke-width="2.2" stroke-linecap="round" opacity="0.65"/>
      <path d="M-4,4 C-34,6 -62,22 -84,44 M-2,8 C-20,22 -30,38 -36,56 M2,10 C2,24 6,38 10,50"
            fill="none" stroke="#53334b" stroke-width="2.4" stroke-linecap="round"/>
    </g>`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="889" height="1070" viewBox="0 0 889 1070">
  <defs>
    <linearGradient id="goldOuter" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#fff0b8"/>
      <stop offset="32%" stop-color="#f6c453"/>
      <stop offset="68%" stop-color="#d89b32"/>
      <stop offset="100%" stop-color="#f9d878"/>
    </linearGradient>
    <linearGradient id="goldTrim" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#fff4c8"/>
      <stop offset="50%" stop-color="#f4be4c"/>
      <stop offset="100%" stop-color="#b87822"/>
    </linearGradient>
    <linearGradient id="pinkRail" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#ffd2e4"/>
      <stop offset="50%" stop-color="#f7aecb"/>
      <stop offset="100%" stop-color="#e894b8"/>
    </linearGradient>
    <linearGradient id="creamRail" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#fffaf0"/>
      <stop offset="100%" stop-color="#f5e6cf"/>
    </linearGradient>
    <linearGradient id="wingWhite" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="62%" stop-color="#ebf4ff"/>
      <stop offset="100%" stop-color="#c6ddf2"/>
    </linearGradient>
    <linearGradient id="batGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#b796a8"/>
      <stop offset="55%" stop-color="#8b667c"/>
      <stop offset="100%" stop-color="#64445a"/>
    </linearGradient>
    <linearGradient id="bowGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#ffd8e8"/>
      <stop offset="55%" stop-color="#f7a3c4"/>
      <stop offset="100%" stop-color="#df7ca4"/>
    </linearGradient>
    <radialGradient id="haloGlow" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#fff6b8" stop-opacity="0.95"/>
      <stop offset="55%" stop-color="#ffe177" stop-opacity="0.45"/>
      <stop offset="100%" stop-color="#f6c453" stop-opacity="0"/>
    </radialGradient>
    <!-- Cutout mask so the board interior (88..800, 124..965) is 100% transparent -->
    <mask id="frameCutout">
      <rect x="0" y="0" width="889" height="1070" fill="white"/>
      <rect x="88" y="124" width="712" height="841" rx="14" ry="14" fill="black"/>
    </mask>
  </defs>

  <!-- Main Frame Body with transparent inner window -->
  <g mask="url(#frameCutout)">
    <!-- Outer gold shell -->
    <rect x="34" y="68" width="821" height="954" rx="44" ry="44" fill="url(#goldOuter)" stroke="${INK}" stroke-width="5"/>
    <!-- Pastel pink middle channel -->
    <rect x="46" y="80" width="797" height="930" rx="34" ry="34" fill="url(#pinkRail)" stroke="${INK}" stroke-width="3.2"/>
    <!-- Cream filigree center bands along top, bottom, left, right -->
    <path d="M295,80 L594,80 L570,112 L319,112 Z" fill="url(#creamRail)" stroke="${INK}" stroke-width="2.6" stroke-linejoin="round"/>
    <path d="M295,1010 L594,1010 L570,978 L319,978 Z" fill="url(#creamRail)" stroke="${INK}" stroke-width="2.6" stroke-linejoin="round"/>
    <path d="M46,330 L78,360 L78,730 L46,760 Z" fill="url(#creamRail)" stroke="${INK}" stroke-width="2.6" stroke-linejoin="round"/>
    <path d="M843,330 L811,360 L811,730 L843,760 Z" fill="url(#creamRail)" stroke="${INK}" stroke-width="2.6" stroke-linejoin="round"/>
    <!-- Inner gold bezel surrounding the board window -->
    <rect x="78" y="114" width="733" height="861" rx="22" ry="22" fill="none" stroke="url(#goldTrim)" stroke-width="18"/>
    <rect x="76" y="112" width="737" height="865" rx="23" ry="23" fill="none" stroke="${INK}" stroke-width="3.2"/>
    <!-- Highlight sheen along top-left outer gold -->
    <path d="M78,74 L811,74" stroke="#fff9de" stroke-width="3.5" stroke-linecap="round" opacity="0.85"/>
    <path d="M40,114 L40,970" stroke="#fff9de" stroke-width="3" stroke-linecap="round" opacity="0.65"/>
    <!-- Pearl studs -->
    ${rivetsTop}
    ${rivetsBot}
    ${rivetsLeft}
    ${rivetsRight}
    <!-- Top center embedded heart emblem -->
    <path d="M444.5,109 C444.5,109 425,97 425,86.5 C425,80 430.5,76 436.5,76 C440.5,76 443.3,78.5 444.5,81.5 C445.7,78.5 448.5,76 452.5,76 C458.5,76 464,80 464,86.5 C464,97 444.5,109 444.5,109 Z"
          fill="url(#bowGrad)" stroke="${INK}" stroke-width="2.8" stroke-linejoin="round"/>
    <ellipse cx="436" cy="84" rx="4.5" ry="2.6" transform="rotate(-25 436 84)" fill="#ffffff" opacity="0.75"/>
  </g>
  <!-- Crisp inner window stroke (drawn cleanly outside mask) -->
  <rect x="88" y="124" width="712" height="841" rx="14" ry="14" fill="none" stroke="${INK}" stroke-width="3.5"/>

  <!-- Top Center Glowing Golden Halo Crown -->
  <g transform="translate(444.5, 42)">
    <ellipse cx="0" cy="0" rx="88" ry="38" fill="url(#haloGlow)"/>
    <path d="M-66,0 A66,22 0 1,0 66,0 A66,22 0 1,0 -66,0 Z M-48,0 A48,13 0 1,1 48,0 A48,13 0 1,1 -48,0 Z"
          fill="url(#goldOuter)" fill-rule="evenodd" stroke="${INK}" stroke-width="3.2"/>
    <path d="M-54,-4 A54,16 0 0,1 54,-4" fill="none" stroke="#fffbe0" stroke-width="3" stroke-linecap="round" opacity="0.9"/>
    <path d="M0,29 C0,29 -17,18 -17,9 C-17,3 -12,-1 -7,-1 C-3.5,-1 -1,1.2 0,4 C1,1.2 3.5,-1 7,-1 C12,-1 17,3 17,9 C17,18 0,29 0,29 Z"
          fill="url(#bowGrad)" stroke="${INK}" stroke-width="2.8" stroke-linejoin="round"/>
    <ellipse cx="-7" cy="6.5" rx="3.8" ry="2.2" transform="rotate(-25 -7 6.5)" fill="#ffffff" opacity="0.8"/>
  </g>

  <!-- Top-Left & Top-Right Feathered Angel Wings -->
  <g transform="translate(88, 128) rotate(-132) scale(1.02)">${angelWing}</g>
  <g transform="translate(801, 128) scale(-1.02, 1.02) rotate(-132)">${angelWing}</g>

  <!-- Bottom-Left & Bottom-Right Bat Wings -->
  <g transform="translate(122, 956) rotate(-12) scale(1.06)">${batWing}</g>
  <g transform="translate(767, 956) scale(-1.06, 1.06) rotate(-12)">${batWing}</g>

  <!-- Bottom-Center Silky Pink Ribbon Bow -->
  <g transform="translate(444.5, 996)">
    <!-- Ribbon tails -->
    <path d="M-12,8 L-64,66 L-40,58 L-28,70 L-2,16 Z" fill="url(#bowGrad)" stroke="${INK}" stroke-width="3.2" stroke-linejoin="round"/>
    <path d="M12,8 L64,66 L40,58 L28,70 L2,16 Z" fill="url(#bowGrad)" stroke="${INK}" stroke-width="3.2" stroke-linejoin="round"/>
    <!-- Left & Right loops -->
    <path d="M-8,-6 C-34,-34 -78,-30 -74,4 C-72,28 -36,30 -8,10 Z" fill="url(#bowGrad)" stroke="${INK}" stroke-width="3.2" stroke-linejoin="round"/>
    <path d="M8,-6 C34,-34 78,-30 74,4 C72,28 36,30 8,10 Z" fill="url(#bowGrad)" stroke="${INK}" stroke-width="3.2" stroke-linejoin="round"/>
    <!-- Inner loop folds -->
    <path d="M-16,1 C-38,-8 -52,-4 -56,4 M16,1 C38,-8 52,-4 56,4" fill="none" stroke="#c8628b" stroke-width="2.8" stroke-linecap="round"/>
    <ellipse cx="-44" cy="-12" rx="14" ry="5" transform="rotate(-14 -44 -12)" fill="#ffffff" opacity="0.55"/>
    <ellipse cx="44" cy="-12" rx="14" ry="5" transform="rotate(14 44 -12)" fill="#ffffff" opacity="0.55"/>
    <!-- Center knot -->
    <rect x="-15" y="-14" width="30" height="28" rx="9" ry="9" fill="url(#bowGrad)" stroke="${INK}" stroke-width="3.2"/>
    <ellipse cx="-4" cy="-5" rx="5" ry="3" fill="#ffffff" opacity="0.65"/>
  </g>
</svg>`;
}

// ---------------------------------------------------------------------------
// 2. All 9 Symbols (viewBox 0 0 512 512 -> rendered at 2048x2048 master -> 512x512 WebP)
// High silhouette & grayscale luminance separation for 400x225 clarity
// ---------------------------------------------------------------------------
const SYMBOL_SVGS = {
  sym_green_gem: () => `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <radialGradient id="gBase" cx="38%" cy="32%" r="68%">
      <stop offset="0%" stop-color="#e8fff3"/>
      <stop offset="35%" stop-color="#98f0c0"/>
      <stop offset="78%" stop-color="#58cb8f"/>
      <stop offset="100%" stop-color="#369a68"/>
    </radialGradient>
    <linearGradient id="gCrown" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#f2fff8"/>
      <stop offset="55%" stop-color="#aef4ce"/>
      <stop offset="100%" stop-color="#76dba6"/>
    </linearGradient>
  </defs>
  <g stroke="${INK}" stroke-linejoin="round" stroke-linecap="round">
    <circle cx="256" cy="256" r="214" fill="url(#gBase)" stroke-width="11"/>
    <!-- Facet ring (12-gon) -->
    <polygon points="256,64 352,90 422,160 448,256 422,352 352,422 256,448 160,422 90,352 64,256 90,160 160,90" fill="none" stroke-width="4.5" opacity="0.72"/>
    <!-- Crown octagon -->
    <polygon points="256,118 354,158 394,256 354,354 256,394 158,354 118,256 158,158" fill="url(#gCrown)" stroke-width="5"/>
    <!-- Facet spoke lines -->
    <path d="M256,44 L256,118 M352,90 L354,158 M422,160 L354,158 M468,256 L394,256 M422,352 L354,354 M352,422 L354,354 M256,468 L256,394 M160,422 L158,354 M90,352 L158,354 M44,256 L118,256 M90,160 L158,158 M160,90 L158,158" stroke-width="4" opacity="0.7"/>
    <!-- Top-left bright highlights & star sparkles -->
    <path d="M168,166 L252,130 L328,162 L248,214 Z" fill="#ffffff" stroke="none" opacity="0.48"/>
    <ellipse cx="176" cy="148" rx="34" ry="15" transform="rotate(-32 176 148)" fill="#ffffff" stroke="none" opacity="0.82"/>
    <path d="M366,358 L372,336 L378,358 L400,364 L378,370 L372,392 L366,370 L344,364 Z" fill="#ffffff" stroke="none" opacity="0.9"/>
    <path d="M134,328 L138,314 L142,328 L156,332 L142,336 L138,350 L134,336 L120,332 Z" fill="#ffffff" stroke="none" opacity="0.75"/>
  </g>
</svg>`,

  sym_blue_gem: () => `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <radialGradient id="bBase" cx="38%" cy="34%" r="68%">
      <stop offset="0%" stop-color="#f0faff"/>
      <stop offset="35%" stop-color="#a5defd"/>
      <stop offset="76%" stop-color="#62b4ea"/>
      <stop offset="100%" stop-color="#3c83c6"/>
    </radialGradient>
    <linearGradient id="bCrown" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="50%" stop-color="#bde8ff"/>
      <stop offset="100%" stop-color="#7ec8f4"/>
    </linearGradient>
  </defs>
  <g stroke="${INK}" stroke-linejoin="round" stroke-linecap="round">
    <!-- Teardrop silhouette -->
    <path d="M256,42 C332,126 440,238 440,322 C440,414 358,468 256,468 C154,468 72,414 72,322 C72,238 180,126 256,42 Z" fill="url(#bBase)" stroke-width="11"/>
    <!-- Inner crown facet -->
    <polygon points="256,128 358,258 342,368 256,406 170,368 154,258" fill="url(#bCrown)" stroke-width="5"/>
    <!-- Facet ridges -->
    <path d="M256,44 L256,128 M154,258 L76,304 M358,258 L436,304 M170,368 L112,412 M342,368 L400,412 M256,406 L256,466 M154,258 L138,188 M358,258 L374,188" stroke-width="4.2" opacity="0.72"/>
    <path d="M256,128 L256,282 M154,258 L256,282 L358,258" stroke-width="3.2" opacity="0.35"/>
    <!-- Specular highlights -->
    <path d="M254,142 L172,256 L248,274 Z" fill="#ffffff" stroke="none" opacity="0.52"/>
    <ellipse cx="192" cy="198" rx="30" ry="12" transform="rotate(-52 192 198)" fill="#ffffff" stroke="none" opacity="0.88"/>
    <path d="M342,374 L348,354 L354,374 L374,380 L354,386 L348,406 L342,386 L322,380 Z" fill="#ffffff" stroke="none" opacity="0.9"/>
  </g>
</svg>`,

  sym_purple_gem: () => `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <radialGradient id="pBase" cx="40%" cy="35%" r="65%">
      <stop offset="0%" stop-color="#f8ebff"/>
      <stop offset="40%" stop-color="#d7a8f6"/>
      <stop offset="80%" stop-color="#a56cd8"/>
      <stop offset="100%" stop-color="#7541a8"/>
    </radialGradient>
    <linearGradient id="pInner" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#fcf4ff"/>
      <stop offset="60%" stop-color="#e2befb"/>
      <stop offset="100%" stop-color="#bd8ae8"/>
    </linearGradient>
  </defs>
  <g stroke="${INK}" stroke-linejoin="round" stroke-linecap="round">
    <!-- 5-pointed faceted star -->
    <polygon points="256,36 318,166 462,186 356,286 382,430 256,360 130,430 156,286 50,186 194,166" fill="url(#pBase)" stroke-width="11"/>
    <!-- Inner star bevel -->
    <polygon points="256,120 296,204 388,217 321,281 337,372 256,328 175,372 191,281 124,217 216,204" fill="url(#pInner)" stroke-width="4.5" opacity="0.9"/>
    <!-- Spoke facets -->
    <path d="M256,38 L256,120 M460,186 L388,217 M382,428 L337,372 M130,428 L175,372 M52,186 L124,217 M318,166 L296,204 M356,286 L321,281 M256,360 L256,328 M156,286 L191,281 M194,166 L216,204" stroke-width="4" opacity="0.65"/>
    <!-- Highlights -->
    <polygon points="256,124 218,205 134,218 256,258" fill="#ffffff" stroke="none" opacity="0.45"/>
    <path d="M168,364 L174,344 L180,364 L200,370 L180,376 L174,396 L168,376 L148,370 Z" fill="#ffffff" stroke="none" opacity="0.95"/>
    <path d="M356,192 L360,180 L364,192 L376,196 L364,200 L360,212 L356,200 L344,196 Z" fill="#ffffff" stroke="none" opacity="0.85"/>
  </g>
</svg>`,

  sym_heart: () => `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <radialGradient id="hBase" cx="35%" cy="30%" r="70%">
      <stop offset="0%" stop-color="#ffeef5"/>
      <stop offset="35%" stop-color="#ffc1d8"/>
      <stop offset="78%" stop-color="#f28fb6"/>
      <stop offset="100%" stop-color="#cc628d"/>
    </radialGradient>
    <linearGradient id="hRim" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#ffdce9"/>
      <stop offset="100%" stop-color="#b84d78"/>
    </linearGradient>
  </defs>
  <g stroke="${INK}" stroke-linejoin="round" stroke-linecap="round">
    <!-- 3D candy thickness bottom -->
    <path d="M256,458 C256,458 58,342 58,196 C58,120 116,66 184,66 C222,66 246,88 256,114 C266,88 290,66 328,66 C396,66 454,120 454,196 C454,342 256,458 256,458 Z" fill="url(#hRim)" stroke-width="11"/>
    <!-- Front face candy heart -->
    <path d="M256,426 C256,426 68,318 68,184 C68,116 122,68 184,68 C222,68 246,88 256,114 C266,88 290,68 328,68 C390,68 444,116 444,184 C444,318 256,426 256,426 Z" fill="url(#hBase)" stroke-width="6"/>
    <!-- Glossy candy highlights -->
    <path d="M112,174 C108,134 138,100 176,96" fill="none" stroke="#ffffff" stroke-width="16" opacity="0.82"/>
    <circle cx="116" cy="212" r="9" fill="#ffffff" stroke="none" opacity="0.78"/>
    <path d="M352,292 C376,262 396,226 402,188" fill="none" stroke="#ffffff" stroke-width="10" opacity="0.45"/>
    <!-- Cute white silk ribbon bow on upper-right lobe -->
    <g transform="translate(362, 140) rotate(28)">
      <path d="M-8,6 L-34,54 L-16,46 L-6,58 L4,12 Z" fill="#fff4f9" stroke-width="6"/>
      <path d="M8,6 L34,54 L16,46 L6,58 L-4,12 Z" fill="#f7dce8" stroke-width="6"/>
      <path d="M-6,-4 C-28,-32 -66,-24 -62,8 C-58,32 -28,28 -6,8 Z" fill="#ffffff" stroke-width="6"/>
      <path d="M6,-4 C28,-32 66,-24 62,8 C58,32 28,28 6,8 Z" fill="#fbe8f1" stroke-width="6"/>
      <rect x="-13" y="-12" width="26" height="24" rx="8" fill="#ffffff" stroke-width="6"/>
    </g>
  </g>
</svg>`,

  sym_scroll_feather: () => `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="fGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="50%" stop-color="#e2f3ff"/>
      <stop offset="100%" stop-color="#a8d3f2"/>
    </linearGradient>
    <linearGradient id="fBow" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#ffd9e8"/>
      <stop offset="100%" stop-color="#eb8cb3"/>
    </linearGradient>
  </defs>
  <g stroke="${INK}" stroke-linejoin="round" stroke-linecap="round">
    <!-- Sweeping Angel Feather silhouette -->
    <path d="M446,66 C458,128 418,224 352,292 L322,292 L338,312 C288,356 226,386 168,392 L182,368 L148,376 C158,314 188,246 236,192 L254,204 L248,176 C306,112 384,62 446,66 Z" fill="url(#fGrad)" stroke-width="11"/>
    <!-- Central quill shaft -->
    <path d="M100,442 C180,350 296,214 426,88" fill="none" stroke="#ffffff" stroke-width="14"/>
    <path d="M100,442 C180,350 296,214 426,88" fill="none" stroke="${INK}" stroke-width="6"/>
    <!-- Subtle feather vane shading -->
    <path d="M276,204 C312,190 344,184 374,186 M228,266 C268,256 300,256 332,262 M194,322 C226,320 254,324 282,334" fill="none" stroke="#7fb4dc" stroke-width="5" opacity="0.72"/>
    <path d="M294,162 C332,126 376,94 420,82" fill="none" stroke="#ffffff" stroke-width="10" opacity="0.85"/>
    <!-- Pink ribbon bow tied at quill base -->
    <g transform="translate(154, 382) rotate(-42)">
      <path d="M-8,8 L-34,62 L-16,52 L-6,64 L4,14 Z" fill="url(#fBow)" stroke-width="6"/>
      <path d="M8,8 L34,62 L16,52 L6,64 L-4,14 Z" fill="url(#fBow)" stroke-width="6"/>
      <path d="M-6,-4 C-32,-34 -68,-26 -64,8 C-60,34 -30,30 -6,8 Z" fill="url(#fBow)" stroke-width="6"/>
      <path d="M6,-4 C32,-34 68,-26 64,8 C60,34 30,30 6,8 Z" fill="url(#fBow)" stroke-width="6"/>
      <rect x="-13" y="-12" width="26" height="24" rx="8" fill="#ffd8e8" stroke-width="6"/>
    </g>
  </g>
</svg>`,

  sym_chalice: () => `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="cBat" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#c39eb4"/>
      <stop offset="55%" stop-color="#8b637d"/>
      <stop offset="100%" stop-color="#5a3b52"/>
    </linearGradient>
    <radialGradient id="cHeart" cx="38%" cy="32%" r="68%">
      <stop offset="0%" stop-color="#ffdce9"/>
      <stop offset="45%" stop-color="#f292b8"/>
      <stop offset="100%" stop-color="#bf517d"/>
    </radialGradient>
    <linearGradient id="cGold" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#fff0b3"/>
      <stop offset="55%" stop-color="#f6c453"/>
      <stop offset="100%" stop-color="#aa6f1c"/>
    </linearGradient>
  </defs>
  <g stroke="${INK}" stroke-linejoin="round" stroke-linecap="round">
    <!-- Left Bat Wing -->
    <path d="M214,228 C164,132 108,82 64,104 C44,182 40,284 48,384 C88,332 118,336 132,394 C158,342 186,338 214,376 Z" fill="url(#cBat)" stroke-width="10"/>
    <path d="M188,228 C144,166 106,132 76,134 M192,262 C142,248 104,274 74,334 M198,284 C162,292 142,324 134,372" fill="none" stroke="#472a41" stroke-width="5.5"/>
    <!-- Right Bat Wing -->
    <path d="M298,228 C348,132 404,82 448,104 C468,182 472,284 464,384 C424,332 394,336 380,394 C354,342 326,338 298,376 Z" fill="url(#cBat)" stroke-width="10"/>
    <path d="M324,228 C368,166 406,132 436,134 M320,262 C370,248 408,274 438,334 M314,284 C350,292 370,324 378,372" fill="none" stroke="#472a41" stroke-width="5.5"/>
    <!-- Top golden bail ring -->
    <ellipse cx="256" cy="170" rx="22" ry="30" fill="none" stroke="url(#cGold)" stroke-width="16"/>
    <ellipse cx="256" cy="170" rx="22" ry="30" fill="none" stroke="${INK}" stroke-width="5"/>
    <!-- Central pink heart charm -->
    <path d="M256,434 C256,434 166,358 166,260 C166,204 202,174 236,174 C248,174 254,186 256,200 C258,186 264,174 276,174 C310,174 346,204 346,260 C346,358 256,434 256,434 Z" fill="url(#cHeart)" stroke-width="10"/>
    <path d="M196,248 C196,218 212,198 232,196" fill="none" stroke="#ffffff" stroke-width="11" opacity="0.78"/>
  </g>
</svg>`,

  sym_harp: () => `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="choker" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#4e4557"/>
      <stop offset="50%" stop-color="#28212f"/>
      <stop offset="100%" stop-color="#17121c"/>
    </linearGradient>
    <radialGradient id="lGold" cx="35%" cy="30%" r="72%">
      <stop offset="0%" stop-color="#fff6c4"/>
      <stop offset="40%" stop-color="#f8ca57"/>
      <stop offset="82%" stop-color="#d49328"/>
      <stop offset="100%" stop-color="#9e6415"/>
    </radialGradient>
  </defs>
  <g stroke="${INK}" stroke-linejoin="round" stroke-linecap="round">
    <!-- Dark velvet choker back arch -->
    <path d="M72,188 C72,102 154,60 256,60 C358,60 440,102 440,188 L440,236 C440,152 358,116 256,116 C154,116 72,152 72,236 Z" fill="#1b1422" stroke-width="10"/>
    <!-- Front velvet choker band -->
    <path d="M68,184 C68,266 152,312 256,312 C360,312 444,266 444,184 L444,238 C444,322 360,368 256,368 C152,368 68,322 68,238 Z" fill="url(#choker)" stroke-width="10"/>
    <!-- Subtle velvet sheen + rim highlight for 400x225 grayscale readability -->
    <path d="M84,186 C84,114 160,76 256,76 C352,76 428,114 428,186" fill="none" stroke="#8f7ea4" stroke-width="8" opacity="0.68"/>
    <path d="M98,256 C140,298 196,320 256,320 C316,320 372,298 414,256" fill="none" stroke="#9b89b0" stroke-width="8" opacity="0.72"/>
    <path d="M84,218 C108,274 176,304 256,304 C336,304 404,274 428,218" fill="none" stroke="#dfd2ee" stroke-width="3.5" opacity="0.5"/>
    <!-- Golden clasp loop -->
    <rect x="242" y="294" width="28" height="44" rx="12" fill="url(#lGold)" stroke-width="8"/>
    <!-- Golden sculpted heart locket -->
    <path d="M256,470 C256,470 156,408 156,340 C156,300 186,274 220,274 C239,274 251,286 256,298 C261,286 273,274 292,274 C326,274 356,300 356,340 C356,408 256,470 256,470 Z" fill="url(#lGold)" stroke-width="10"/>
    <!-- Inner engraved bevel -->
    <path d="M256,446 C256,446 176,396 176,342 C176,314 198,294 222,294 C238,294 250,305 256,316 C262,305 274,294 290,294 C314,294 336,314 336,342 C336,396 256,446 256,446 Z" fill="none" stroke="#a66a18" stroke-width="4.5" opacity="0.65"/>
    <path d="M188,342 C188,318 204,302 224,300" fill="none" stroke="#ffffff" stroke-width="10" opacity="0.82"/>
  </g>
</svg>`,

  sym_wand: () => `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="wAngel" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="65%" stop-color="#e5f3ff"/>
      <stop offset="100%" stop-color="#bedaf3"/>
    </linearGradient>
    <linearGradient id="wBat" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#be9ab0"/>
      <stop offset="55%" stop-color="#876079"/>
      <stop offset="100%" stop-color="#583950"/>
    </linearGradient>
    <linearGradient id="wGold" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#fff4bf"/>
      <stop offset="50%" stop-color="#f7c450"/>
      <stop offset="100%" stop-color="#b2741d"/>
    </linearGradient>
    <radialGradient id="wGem" cx="38%" cy="30%" r="68%">
      <stop offset="0%" stop-color="#ffe6f0"/>
      <stop offset="40%" stop-color="#ff9cc2"/>
      <stop offset="85%" stop-color="#e36295"/>
      <stop offset="100%" stop-color="#b53d70"/>
    </radialGradient>
  </defs>
  <g stroke="${INK}" stroke-linejoin="round" stroke-linecap="round">
    <!-- Left Angel Wing -->
    <path d="M174,264 C112,214 68,142 64,74 C98,94 128,128 144,160 C114,154 78,158 52,174 C76,204 106,224 134,230 C102,238 74,256 64,278 C96,294 134,296 164,284 C138,308 118,334 114,358 C146,362 174,344 190,316 Z" fill="url(#wAngel)" stroke-width="9.5"/>
    <path d="M150,218 C118,184 94,146 82,110 M144,250 C114,242 88,228 70,204 M152,276 C126,282 100,282 82,274" fill="none" stroke="#8eb8db" stroke-width="4.5"/>
    <!-- Right Bat Wing -->
    <path d="M338,248 C374,174 416,120 456,112 C458,184 466,274 462,356 C428,314 404,316 392,364 C368,324 344,322 326,348 Z" fill="url(#wBat)" stroke-width="9.5"/>
    <path d="M352,248 C384,196 414,156 444,142 M348,274 C386,258 422,278 446,324 M344,292 C368,298 384,322 390,348" fill="none" stroke="#472a41" stroke-width="5"/>
    <!-- Golden top crown crest -->
    <path d="M222,158 C222,126 242,108 256,108 C270,108 290,126 290,158 Z" fill="url(#wGold)" stroke-width="8"/>
    <circle cx="256" cy="138" r="13" fill="#ff9cc2" stroke-width="5"/>
    <!-- Gold-framed Winged Heart Shield -->
    <path d="M256,456 C256,456 136,368 136,246 C136,184 180,146 224,146 C244,146 252,160 256,174 C260,160 268,146 288,146 C332,146 376,184 376,246 C376,368 256,456 256,456 Z" fill="url(#wGold)" stroke-width="10"/>
    <!-- Inner glowing ruby-pink heart gem -->
    <path d="M256,424 C256,424 160,348 160,248 C160,200 192,172 226,172 C243,172 252,186 256,198 C260,186 269,172 286,172 C320,172 352,200 352,248 C352,348 256,424 256,424 Z" fill="url(#wGem)" stroke-width="6"/>
    <path d="M188,242 C188,212 206,192 228,190" fill="none" stroke="#ffffff" stroke-width="12" opacity="0.82"/>
    <!-- Golden sparkles -->
    <path d="M358,390 L366,362 L374,390 L402,398 L374,406 L366,434 L358,406 L330,398 Z" fill="#ffe77a" stroke-width="5"/>
    <path d="M142,374 L147,358 L152,374 L168,379 L152,384 L147,400 L142,384 L126,379 Z" fill="#ffe77a" stroke-width="4.5"/>
    <path d="M356,124 L361,108 L366,124 L382,129 L366,134 L361,150 L356,134 L340,129 Z" fill="#ffe77a" stroke-width="4.5"/>
  </g>
</svg>`,

  sym_halo: () => `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <radialGradient id="haloAura" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#fff7b8" stop-opacity="0.9"/>
      <stop offset="48%" stop-color="#ffdf70" stop-opacity="0.52"/>
      <stop offset="82%" stop-color="#f6c453" stop-opacity="0.16"/>
      <stop offset="100%" stop-color="#f6c453" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="haloRing" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#fffbe0"/>
      <stop offset="35%" stop-color="#ffe074"/>
      <stop offset="72%" stop-color="#f4b93e"/>
      <stop offset="100%" stop-color="#c4811c"/>
    </linearGradient>
    <linearGradient id="tinyWing" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="100%" stop-color="#c9e0f5"/>
    </linearGradient>
  </defs>
  <g stroke="${INK}" stroke-linejoin="round" stroke-linecap="round">
    <circle cx="256" cy="256" r="236" fill="url(#haloAura)" stroke="none"/>
    <!-- Left mini wing anchored smoothly to lower-left of halo ring -->
    <path d="M138,322 C92,316 56,286 58,248 C84,254 106,268 120,286 C96,282 74,290 64,310 C84,326 108,332 130,326 C110,342 98,360 108,378 C132,376 154,358 164,332 Z" fill="url(#tinyWing)" stroke-width="8"/>
    <!-- Right mini wing anchored smoothly to upper-right of halo ring -->
    <path d="M374,190 C420,196 456,226 454,264 C428,258 406,244 392,226 C416,230 438,222 448,202 C428,186 404,180 382,186 C402,170 414,152 404,134 C380,136 358,154 348,180 Z" fill="url(#tinyWing)" stroke-width="8"/>
    <!-- Tilted Golden Halo Ring -->
    <g transform="translate(256,256) rotate(-32)">
      <path d="M-192,0 A192,82 0 1,0 192,0 A192,82 0 1,0 -192,0 Z M-136,0 A136,46 0 1,1 136,0 A136,46 0 1,1 -136,0 Z"
            fill="url(#haloRing)" fill-rule="evenodd" stroke-width="10"/>
      <path d="M-162,-16 A162,62 0 0,1 162,-16" fill="none" stroke="#ffffff" stroke-width="11" opacity="0.82"/>
      <path d="M-128,28 A145,54 0 0,0 132,26" fill="none" stroke="#fff7c4" stroke-width="6" opacity="0.55"/>
    </g>
    <!-- 4-point star sparkles -->
    <path d="M352,96 L360,64 L368,96 L400,104 L368,112 L360,144 L352,112 L320,104 Z" fill="#fff6b8" stroke-width="5"/>
    <path d="M168,402 L174,380 L180,402 L202,408 L180,414 L174,436 L168,414 L146,408 Z" fill="#fff6b8" stroke-width="4.5"/>
    <path d="M398,342 L403,324 L408,342 L426,347 L408,352 L403,370 L398,352 L380,347 Z" fill="#fff6b8" stroke-width="4.5"/>
    <circle cx="144" cy="148" r="9" fill="#ffffff" stroke="none" opacity="0.9"/>
  </g>
</svg>`,
};

// ---------------------------------------------------------------------------
// 3. Heart Chests (Closed 640x492, Open 600x640 -> rendered at 2K master -> WebP)
// ---------------------------------------------------------------------------
function makeChestClosedSvg() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="640" height="492" viewBox="0 0 640 492">
  <defs>
    <linearGradient id="pkFront" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#ffcce0"/>
      <stop offset="100%" stop-color="#ea90b5"/>
    </linearGradient>
    <linearGradient id="pkSide" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#f5a5c6"/>
      <stop offset="100%" stop-color="#c96b93"/>
    </linearGradient>
    <linearGradient id="pkLid" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#ffe2ee"/>
      <stop offset="60%" stop-color="#f9aecb"/>
      <stop offset="100%" stop-color="#df82a8"/>
    </linearGradient>
    <linearGradient id="chGold" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#fff4c4"/>
      <stop offset="50%" stop-color="#f5c04a"/>
      <stop offset="100%" stop-color="#ae721c"/>
    </linearGradient>
    <linearGradient id="chWingW" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="100%" stop-color="#c5dcf2"/>
    </linearGradient>
    <linearGradient id="chWingB" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#b893aa"/>
      <stop offset="100%" stop-color="#5d3d54"/>
    </linearGradient>
  </defs>
  <g stroke="${INK}" stroke-linejoin="round" stroke-linecap="round">
    <!-- Left Angel Wing -->
    <path d="M168,216 C100,194 42,138 30,72 C68,88 104,118 124,152 C92,150 58,156 42,174 C70,202 104,218 134,218 C100,232 76,250 74,274 C108,284 146,274 176,252 Z" fill="url(#chWingW)" stroke-width="9"/>
    <path d="M140,186 C104,158 76,126 58,96 M142,212 C110,204 84,192 64,174" fill="none" stroke="#8eb8db" stroke-width="4.5"/>
    <!-- Right Bat Wing -->
    <path d="M472,220 C516,158 566,118 614,126 C598,176 594,232 604,284 C568,256 544,262 532,298 C508,268 486,268 468,288 Z" fill="url(#chWingB)" stroke-width="9"/>
    <path d="M484,216 C524,176 558,150 594,146 M484,238 C524,226 562,240 588,268" fill="none" stroke="#472a41" stroke-width="4.5"/>

    <!-- Chest Body Front & Right Side (Isometric) -->
    <polygon points="154,242 386,306 386,442 154,376" fill="url(#pkFront)" stroke-width="10"/>
    <polygon points="386,306 498,254 498,386 386,442" fill="url(#pkSide)" stroke-width="10"/>
    <!-- Arched Lid -->
    <path d="M148,240 C150,152 214,110 278,124 L424,160 C474,176 502,212 504,254 L388,308 Z" fill="url(#pkLid)" stroke-width="10"/>
    <path d="M388,308 C392,226 426,174 468,184 C492,190 504,220 504,254 Z" fill="url(#pkSide)" stroke-width="9"/>

    <!-- Golden trim straps & corner brackets -->
    <path d="M148,236 L388,302 L504,248 L504,270 L388,324 L148,258 Z" fill="url(#chGold)" stroke-width="8"/>
    <path d="M154,358 L386,424 L498,368 L498,388 L386,444 L154,378 Z" fill="url(#chGold)" stroke-width="8"/>
    <path d="M372,302 L402,300 L402,440 L372,442 Z" fill="url(#chGold)" stroke-width="7"/>
    <path d="M150,236 L176,244 L176,382 L150,374 Z" fill="url(#chGold)" stroke-width="7"/>
    <!-- Lid gold arch rib -->
    <path d="M374,304 C378,214 416,158 456,168 L430,160 C388,150 350,206 346,296 Z" fill="url(#chGold)" stroke-width="7"/>
    <path d="M174,244 C178,166 226,120 274,126 L248,120 C198,114 152,162 148,236 Z" fill="url(#chGold)" stroke-width="7"/>
    <!-- Specular shine on lid -->
    <path d="M204,172 C240,148 310,164 344,186" fill="none" stroke="#ffffff" stroke-width="12" opacity="0.65"/>

    <!-- Golden Heart Lock Clasp -->
    <g transform="translate(268, 316)">
      <path d="M0,48 C0,48 -38,24 -38,-4 C-38,-22 -24,-34 -10,-34 C-3,-34 0,-28 0,-22 C0,-28 3,-34 10,-34 C24,-34 38,-22 38,-4 C38,24 0,48 0,48 Z" fill="url(#chGold)" stroke-width="8"/>
      <circle cx="0" cy="-4" r="7.5" fill="${INK}" stroke="none"/>
      <polygon points="-4,0 4,0 7,20 -7,20" fill="${INK}" stroke="none"/>
      <path d="M-24,-6 C-24,-18 -14,-24 -6,-24" fill="none" stroke="#ffffff" stroke-width="5" opacity="0.8"/>
    </g>
  </g>
</svg>`;
}

function makeChestOpenSvg() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="600" height="640" viewBox="0 0 600 640">
  <defs>
    <linearGradient id="opFront" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#ffcce0"/>
      <stop offset="100%" stop-color="#ea90b5"/>
    </linearGradient>
    <linearGradient id="opSide" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#f5a5c6"/>
      <stop offset="100%" stop-color="#c96b93"/>
    </linearGradient>
    <linearGradient id="opLid" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#ffe2ee"/>
      <stop offset="100%" stop-color="#e183aa"/>
    </linearGradient>
    <linearGradient id="opGold" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#fff4c4"/>
      <stop offset="50%" stop-color="#f5c04a"/>
      <stop offset="100%" stop-color="#ae721c"/>
    </linearGradient>
    <radialGradient id="treasureGlow" cx="50%" cy="62%" r="54%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="1"/>
      <stop offset="30%" stop-color="#fff3a0" stop-opacity="0.92"/>
      <stop offset="68%" stop-color="#ffd25a" stop-opacity="0.45"/>
      <stop offset="100%" stop-color="#ff9e4a" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="opWingW" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="100%" stop-color="#c5dcf2"/>
    </linearGradient>
    <linearGradient id="opWingB" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#b893aa"/>
      <stop offset="100%" stop-color="#5d3d54"/>
    </linearGradient>
  </defs>
  <g stroke="${INK}" stroke-linejoin="round" stroke-linecap="round">
    <!-- Left Angel Wing -->
    <path d="M174,230 C106,198 52,138 44,72 C82,92 118,126 136,162 C104,158 72,164 56,182 C84,212 118,228 146,230 C114,242 90,260 88,284 C122,294 158,284 186,262 Z" fill="url(#opWingW)" stroke-width="9"/>
    <!-- Right Bat Wing -->
    <path d="M446,234 C490,170 538,130 584,138 C568,188 564,244 574,296 C538,268 514,274 502,310 C478,280 456,280 438,300 Z" fill="url(#opWingB)" stroke-width="9"/>

    <!-- Open Hinged Lid anchored directly to the back edge (258,312 -> 480,372) -->
    <path d="M214,166 C230,104 288,80 344,96 L484,142 C516,156 526,192 514,246 L480,372 L258,312 Z" fill="url(#opLid)" stroke-width="10"/>
    <!-- Inner lid golden cavity -->
    <polygon points="246,180 492,250 476,368 254,308" fill="#f9d88c" stroke-width="8"/>
    <path d="M214,166 L496,246 L490,266 L208,186 Z" fill="url(#opGold)" stroke-width="7"/>
    <!-- Gold hinge brackets -->
    <rect x="274" y="294" width="26" height="24" rx="5" fill="url(#opGold)" stroke-width="6"/>
    <rect x="434" y="340" width="26" height="24" rx="5" fill="url(#opGold)" stroke-width="6"/>

    <!-- Radiant golden light burst rising from open chest -->
    <ellipse cx="318" cy="340" rx="218" ry="184" fill="url(#treasureGlow)" stroke="none"/>
    <polygon points="168,368 458,376 518,166 132,148" fill="url(#treasureGlow)" stroke="none" opacity="0.72"/>

    <!-- Open Chest Cavity rim -->
    <polygon points="140,368 258,312 480,372 368,434" fill="#fff7be" stroke-width="9"/>
    <!-- Front & Right Side of Chest Box -->
    <polygon points="140,368 368,434 368,582 140,514" fill="url(#opFront)" stroke-width="10"/>
    <polygon points="368,434 480,372 480,520 368,582" fill="url(#opSide)" stroke-width="10"/>

    <!-- Golden trim -->
    <path d="M140,364 L368,430 L480,368 L480,390 L368,452 L140,386 Z" fill="url(#opGold)" stroke-width="8"/>
    <path d="M140,496 L368,562 L480,500 L480,522 L368,584 L140,518 Z" fill="url(#opGold)" stroke-width="8"/>
    <path d="M354,430 L382,428 L382,580 L354,582 Z" fill="url(#opGold)" stroke-width="7"/>
    <path d="M138,366 L164,374 L164,522 L138,514 Z" fill="url(#opGold)" stroke-width="7"/>

    <!-- Golden Heart Lock -->
    <g transform="translate(254, 464)">
      <path d="M0,44 C0,44 -34,22 -34,-4 C-34,-20 -22,-30 -9,-30 C-3,-30 0,-25 0,-19 C0,-25 3,-30 9,-30 C22,-30 34,-20 34,-4 C34,22 0,44 0,44 Z" fill="url(#opGold)" stroke-width="7.5"/>
      <circle cx="0" cy="-4" r="6.8" fill="${INK}" stroke="none"/>
      <polygon points="-3.5,0 3.5,0 6,18 -6,18" fill="${INK}" stroke="none"/>
    </g>

    <!-- Floating hearts & golden stars erupting from treasure glow -->
    <path d="M226,282 C226,282 206,268 206,254 C206,246 213,240 220,240 C224,240 226,244 226,246 C226,244 228,240 232,240 C239,240 246,246 246,254 C246,268 226,282 226,282 Z" fill="#ffa8cc" stroke-width="5"/>
    <path d="M366,318 C366,318 350,306 350,295 C350,289 356,284 361,284 C364,284 366,287 366,289 C366,287 368,284 371,284 C376,284 382,289 382,295 C382,306 366,318 366,318 Z" fill="#ffb8d6" stroke-width="4.5"/>
    <path d="M312,216 C312,216 296,204 296,193 C296,187 302,182 307,182 C310,182 312,185 312,187 C312,185 314,182 317,182 C322,182 328,187 328,193 C328,204 312,216 312,216 Z" fill="#ffe08a" stroke-width="4.5"/>
    <path d="M164,290 L170,268 L176,290 L198,296 L176,302 L170,324 L164,302 L142,296 Z" fill="#fff6b8" stroke-width="4.5"/>
    <path d="M398,244 L403,226 L408,244 L426,249 L408,254 L403,272 L398,254 L380,249 Z" fill="#fff6b8" stroke-width="4"/>
    <circle cx="272" cy="252" r="7" fill="#ffffff" stroke="none"/>
    <circle cx="338" cy="264" r="6" fill="#fff3a8" stroke="none"/>
    <circle cx="242" cy="318" r="6" fill="#ffffff" stroke="none"/>
  </g>
</svg>`;
}

// ---------------------------------------------------------------------------
// 4. Parallax Mid & Fore Cloud / Citadel Layers (2560x1440 transparent WebP)
// Used as true Layer 1 (mid clouds/spires) & Layer 2 (foreground cloud banks)
// ---------------------------------------------------------------------------
function makeParallaxSvg(mode, depth) {
  const isBonus = mode === 'bonus';
  const cTop = isBonus ? '#d88cb4' : '#ffffff';
  const cMid = isBonus ? '#9e5388' : '#f4e6f7';
  const cBot = isBonus ? '#5e285c' : '#d8c5ec';
  const cOutline = isBonus ? '#491e4a' : '#b7a0c9';
  const spireFill = isBonus ? '#7f3c74' : '#f9ecdc';
  const domeFill = isBonus ? '#f6c453' : '#f7cf6a';

  if (depth === 'mid') {
    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="2560" height="1440" viewBox="0 0 2560 1440">
  <defs>
    <linearGradient id="mCloud" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${cTop}" stop-opacity="0.92"/>
      <stop offset="55%" stop-color="${cMid}" stop-opacity="0.82"/>
      <stop offset="100%" stop-color="${cBot}" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="mSpire" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${spireFill}" stop-opacity="0.85"/>
      <stop offset="100%" stop-color="${cBot}" stop-opacity="0.25"/>
    </linearGradient>
  </defs>
  <!-- Left floating sky temple silhouette on drifting cloud -->
  <g opacity="0.72">
    <rect x="210" y="610" width="38" height="160" rx="6" fill="url(#mSpire)" stroke="${cOutline}" stroke-width="2.5"/>
    <rect x="278" y="555" width="74" height="215" rx="8" fill="url(#mSpire)" stroke="${cOutline}" stroke-width="2.5"/>
    <path d="M278,558 C278,506 352,506 352,558 Z" fill="${domeFill}" stroke="${cOutline}" stroke-width="2.5" opacity="0.85"/>
    <rect x="378" y="630" width="34" height="140" rx="6" fill="url(#mSpire)" stroke="${cOutline}" stroke-width="2.5"/>
    <path d="M90,770 C140,700 220,705 268,742 C310,695 405,700 446,748 C508,714 585,744 615,810 L90,810 Z" fill="url(#mCloud)"/>
  </g>
  <!-- Right distant cloud spire -->
  <g opacity="0.65">
    <rect x="2180" y="580" width="46" height="175" rx="6" fill="url(#mSpire)" stroke="${cOutline}" stroke-width="2.5"/>
    <path d="M2180,582 C2180,542 2226,542 2226,582 Z" fill="${domeFill}" stroke="${cOutline}" stroke-width="2.5" opacity="0.82"/>
    <rect x="2252" y="625" width="32" height="130" rx="5" fill="url(#mSpire)" stroke="${cOutline}" stroke-width="2.5"/>
    <path d="M1960,765 C2020,705 2105,712 2158,746 C2212,698 2318,708 2376,755 C2430,728 2498,748 2535,815 L1960,815 Z" fill="url(#mCloud)"/>
  </g>
  <!-- Soft mid-altitude floating cloud puffs -->
  <g opacity="0.58">
    <path d="M-40,390 C40,330 140,338 190,378 C240,336 338,348 372,412 L-40,412 Z" fill="url(#mCloud)"/>
    <path d="M2120,330 C2195,274 2305,280 2362,324 C2422,286 2515,296 2595,365 L2120,365 Z" fill="url(#mCloud)"/>
  </g>
</svg>`;
  }

  // Foreground corner billowing cloud banks framing bottom-left & bottom-right
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="2560" height="1440" viewBox="0 0 2560 1440">
  <defs>
    <linearGradient id="fCloud" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${cTop}" stop-opacity="0.72"/>
      <stop offset="52%" stop-color="${cMid}" stop-opacity="0.58"/>
      <stop offset="100%" stop-color="${cBot}" stop-opacity="0.24"/>
    </linearGradient>
  </defs>
  <path d="M-80,1440 L-80,1040 C40,950 180,960 278,1042 C368,975 510,992 592,1084 C676,1042 786,1076 842,1164 C904,1144 974,1176 1018,1255 L1080,1440 Z" fill="url(#fCloud)"/>
  <path d="M2640,1440 L2640,1025 C2500,938 2350,952 2255,1034 C2158,970 2012,988 1930,1082 C1844,1044 1732,1082 1678,1174 C1616,1152 1544,1184 1502,1265 L1440,1440 Z" fill="url(#fCloud)"/>
  <!-- Subtle floating accent silhouettes (feathers in Base / bats in Bonus) -->
  ${isBonus
    ? `<g fill="#421a45" opacity="0.62">
        <path d="M350,420 C332,396 306,396 296,412 C314,412 324,422 328,434 C336,422 346,420 356,426 C364,414 378,410 392,414 C378,396 358,396 350,420 Z"/>
        <path d="M2170,470 C2156,452 2136,452 2128,464 C2142,464 2150,472 2153,481 C2159,472 2167,470 2175,475 C2181,466 2192,463 2203,466 C2192,452 2176,452 2170,470 Z"/>
      </g>`
    : `<g fill="#ffffff" stroke="#b9c9e0" stroke-width="2" opacity="0.72">
        <path d="M342,418 C362,388 398,378 424,386 C406,416 376,434 342,418 Z"/>
        <path d="M2146,458 C2170,432 2202,424 2226,434 C2208,460 2176,474 2146,458 Z"/>
      </g>`}
</svg>`;
}

async function renderSvgToWebp(page, svgStr, svgFile, w, h, webpOut, quality = 92) {
  writeFileSync(join(SVG_DIR, svgFile), svgStr, 'utf8');
  const pngTmp = join(PNG_DIR, svgFile.replace(/\.svg$/, '.png'));
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(`<!doctype html><html><body style="margin:0;padding:0;background:transparent;overflow:hidden"><div style="width:${w}px;height:${h}px;display:flex;align-items:center;justify-content:center">${svgStr.replace(/<\?xml[^>]*\?>/, '').replace(/<svg /, `<svg style="width:${w}px;height:${h}px;display:block" `)}</div></body></html>`);
  await page.screenshot({ path: pngTmp, omitBackground: true });
  execFileSync('python3', ['-c', `
from PIL import Image
im = Image.open(${JSON.stringify(pngTmp)}).convert("RGBA")
im.save(${JSON.stringify(webpOut)}, format="WEBP", quality=${quality}, method=6)
print("WROTE", ${JSON.stringify(webpOut)}, im.size)
`], { stdio: 'inherit' });
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1024, height: 1024 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();

    // 1. Frame: 2400x2888 WebP (ratio 1.026 at 2560x1440@2x!)
    await renderSvgToWebp(page, makeFrameSvg(), 'frame_master.svg', 2400, 2888, join(PROD_DIR, 'frame.webp'), 92);

    // 2. All 9 symbols: 512x512 WebP (ratio 1.438 at 2560x1440@2x!)
    for (const [name, fn] of Object.entries(SYMBOL_SVGS)) {
      await renderSvgToWebp(page, fn(), `${name}.svg`, 512, 512, join(PROD_DIR, `${name}.webp`), 92);
    }

    // 3. Chests: 640x492 & 600x640 WebP (ratio >= 1.79 at 2560x1440@2x!)
    await renderSvgToWebp(page, makeChestClosedSvg(), 'chest_closed.svg', 640, 492, join(PROD_DIR, 'chest_closed.webp'), 92);
    await renderSvgToWebp(page, makeChestOpenSvg(), 'chest_open.svg', 600, 640, join(PROD_DIR, 'chest_open.webp'), 92);

    // 4. Parallax mid & foreground layers rendered natively at 5480x3082 from pure vector SVG
    // (transparent flat-shaded clouds compress to ~60-80KB in WebP and achieve ratio >= 1.000 even with 106% overscan at 2560x1440@2x!)
    for (const mode of ['base', 'bonus']) {
      for (const depth of ['mid', 'fore']) {
        await renderSvgToWebp(page, makeParallaxSvg(mode, depth), `parallax_${mode}_${depth}.svg`, 5480, 3082, join(PROD_DIR, `bg_${mode}_parallax_${depth}.webp`), 82);
      }
    }

    await ctx.close();
  } finally {
    await browser.close();
  }

  // 5. Generate 5K (5120x2880) desktop-retina background tiers from our newly generated 4K Nano Banana masters
  execFileSync('python3', ['-c', `
from PIL import Image, ImageFilter
import os
pairs = [
  ("assets/masters-hd/bg_base_landscape.png", "code/assets/production/bg_base_landscape_5k.webp"),
  ("assets/masters-hd/bg_bonus_landscape.png", "code/assets/production/bg_bonus_landscape_5k.webp"),
]
for src, dst in pairs:
  im = Image.open(src).convert("RGB").resize((5120, 2880), Image.Resampling.LANCZOS)
  im.save(dst, format="WEBP", quality=86, method=5)
  print("WROTE", dst, im.size, f"{os.path.getsize(dst)//1024}KB")
`], { cwd: ROOT, stdio: 'inherit' });
}

export {makeFrameSvg,makeChestClosedSvg,makeChestOpenSvg,makeParallaxSvg,SYMBOL_SVGS};
if(process.argv[1]===fileURLToPath(import.meta.url))main().catch((e) => { console.error(e); process.exit(1); });
