import { createRequire } from 'node:module';
import { spawn, execSync } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';

const require = createRequire(import.meta.url);
const { chromium, webkit } = require('playwright');

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith('--') ? [...a, [v.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : 'true']] : a), []));
const ENGINE = args.engine || 'chromium';
const ROUNDS = Number(args.rounds || 20);
const DIST = resolve(ROOT, args.dist || 'build/dist-1.8.3');
const MATH = resolve(ROOT, args.math || 'artifacts/math/fast-mobile-premium');
const OUT = resolve(ROOT, args.out || 'ci-results/smoke/smoke-report.json');
const USD_RE = /^\$(?:0|[1-9]\d{0,2}(?:,\d{3})*)\.\d{2}$/;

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
  throw new Error('RGS health timeout');
}
async function main() {
  mkdirSync(dirname(OUT), { recursive: true });
  const port = await getFreePort();
  const srv = spawn(process.execPath, [
    join(ROOT, 'code/scripts/mock-rgs-server.mjs'), '--math', MATH, '--static', DIST, '--port', String(port), '--modes', 'BASE,HALO_AWAKENING',
  ], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  const baseUrl = `http://127.0.0.1:${port}`;
  const bType = ENGINE === 'webkit' ? webkit : chromium;
  let browser;
  const out=dirname(OUT),results=[];
  const raw={engine:ENGINE,results,errors:[]};
  try{
    await waitHealth(baseUrl);
    browser=await bType.launch({headless:true});
    const screens=args.film?[[1920,1080,1],[425,812,1]]:ENGINE==='webkit'?[[1024,576,1],[425,812,2]]:[[2560,1440,2],[425,812,2]];
    for(const [width,height,dpr] of screens){
      const size={width,height},id=width+'x'+height+'-'+dpr;
      const ctx=await browser.newContext({viewport:size,deviceScaleFactor:dpr,...(args.film?{recordVideo:{dir:'build/record',size}}:{})});
      const page=await ctx.newPage(),result={id};results.push(result);
      page.on('pageerror',e=>{raw.errors.push(String(e));console.log(e.stack);});
      page.on('console',m=>{if(m.type()==='error')raw.errors.push(m.text());});
      page.on('request',r=>{if(/\.(mp4|webm|mov)\b/.test(r.url()))raw.errors.push(r.url());});
      await page.addInitScript(()=>{
        window.trace=[];window.metrics={};window.pixels={};
        const record=(key,n,t)=>{
          const a=window.metrics[key]??={min:Infinity,count:0};
          a.count++;if(n<a.min){a.min=n;a.at=performance.now();a.triangle=t;}
        };
        window.__spineMeasure=(src,xy,d)=>{
          record(src,d.density,d.triangle);
          window.pixels[src]=[xy[0],xy[1],xy[xy.length-2],xy[xy.length-1]];
        };
        function frame(time){
          requestAnimationFrame(frame);
          const app=document.querySelector('#app');if(!app)return;
          const hero=window.__exp06?.hero();
          const phase=[app.className,document.querySelector('#overlay>div')?.className,hero?.pose].join('|');
          trace.push({time,phase,tracks:hero?.tracks,points:{...pixels}});
          for(const el of document.querySelectorAll('img,canvas,.symbol-attachment,.vimg,.bw-crest,.intro-plaque,#title,#splashTitle,#btnModes .chest,.ich i')){
            const style=getComputedStyle(el),b=el.getBoundingClientRect();
            if(!b.width||!b.height||style.visibility==='hidden'||style.opacity==='0')continue;
            const key=el.id||el.className;
            if(el.tagName==='CANVAS'){
              if(el.width&&el.height)record(key,Math.min(el.width/b.width,el.height/b.height)/devicePixelRatio);
              continue;
            }
            const im=el.tagName==='IMG'?el:null;
            const url=im?.currentSrc||style.backgroundImage.match(/url\("([^"]+)"\)/)?.[1];
            if(!url)continue;
            const f=url.split('/').pop(),src=window.sizes?.[f];
            if(!src)continue;
            const [w,h]=src,fit=im?style.objectFit:style.backgroundSize;
            const sx=w/b.width,sy=h/b.height;
            const den=fit==='contain'?Math.max(sx,sy):fit.includes('84%')?sx/.84:Math.min(sx,sy);
            record(f,den/devicePixelRatio);
          }
        }
        requestAnimationFrame(frame);
      });
      const sid='motion-'+id+'-'+Date.now();
      const url=baseUrl+'/index.html?sessionID='+sid+'&rgs_url='+encodeURIComponent(baseUrl)+'&lang=en&currency=USD';
      const shot=async label=>page.screenshot({path:join(out,id+'-'+label+'.jpg'),quality:90,scale:'css'});
      const start=Date.now();
      await page.goto(url+(ENGINE==='webkit'?'&nosplash=1':'&splash=1'));
      await page.evaluate(s=>window.sizes=s,JSON.parse((await import('node:fs')).readFileSync('build/sizes.json')));
      if(ENGINE!=='webkit'){
        await page.waitForFunction(()=>window.__exp06?.splash().ready);
        await page.waitForTimeout(600);await shot('intro');
        await page.click('#splashPlay');
      }
      await page.waitForFunction(()=>window.__exp06?.state&&!document.querySelector('#app').classList.contains('booting'));
      result.readyMs=await page.evaluate(()=>performance.now());
      await page.waitForTimeout(500);await shot('base');
      await page.click('#btnModes');
      await page.click('.mode[data-m="HALO_AWAKENING"]');
      await page.click('button[data-a="ok"]');
      await page.waitForFunction(()=>document.querySelector('#app').classList.contains('wiping'),null,{timeout:45000});
      await shot('wipe');
      await page.waitForFunction(()=>document.querySelector('#app').classList.contains('bonus'),null,{timeout:45000});
      await shot('bonus-in');
      await page.waitForFunction(()=>!document.querySelector('#app').classList.contains('wiping'),null,{timeout:45000});
      await shot('bonus');
      await page.waitForTimeout(Math.max(1800, args.film?21500-(Date.now()-start):0));
      Object.assign(result,await page.evaluate(()=>({metrics,events:window.__exp06.hero().events,trace})));
      writeFileSync(join(out,id+'-tracks.json'),JSON.stringify(result.trace));
      result.frames=result.trace.length;
      result.forms=['angel','devil'].map(f=>Object.keys(result.metrics).filter(x=>x.includes('_'+f+'_rig_')));
      result.moving=['angel','devil'].map((f,i)=>result.forms[i].filter(x=>new Set(result.trace.map(s=>s.points[x]?.join(',')).filter(Boolean)).size>1));
      delete result.trace;
      result.min=Math.min(...Object.values(result.metrics).map(m=>m.min));
      result.pass=result.moving.every(x=>x.length>=7)&&result.min>=1&&(ENGINE!=='webkit'||result.readyMs<=4000);
      console.log(id,result.readyMs,result.min,result.moving.map(x=>x.length));
      const video=page.video();await ctx.close();
      if(video){
        const src=await video.path(),dest=join(out,id+'.mp4');
        execSync('ffmpeg -v error -i '+src+' -t 20 -c:v libx264 -preset fast -crf 15 -pix_fmt yuv444p '+dest);
        result.filmSeconds=Number(execSync('ffprobe -v error -show_entries format=duration -of csv=p=0 '+dest));
        if(result.filmSeconds<20)result.pass=false;
      }
    }
    raw.pass=results.length===2&&results.every(r=>r.pass)&&raw.errors.length===0;
  }catch(e){raw.errors.push(String(e));console.error(e);raw.pass=false;}
  finally{
    writeFileSync(OUT,JSON.stringify(raw,null,2));await browser?.close();srv.kill();
    if(!raw.pass)process.exitCode=1;
  }
}
await main();
