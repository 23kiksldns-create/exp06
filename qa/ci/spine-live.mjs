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
    const screens=args.compact?[[960,540,1],[540,960,1]]:args.fps?[[2560,1440,2],[425,812,2],[1920,1080,1]]:args.film?[[1920,1080,1],[425,812,1]]:ENGINE==='webkit'?[[1024,576,1],[425,812,2]]:[[2560,1440,2],[425,812,2]];
    for(const [width,height,dpr] of screens){
      const size={width,height},id=width+'x'+height+'-'+dpr;
      const ctx=await browser.newContext({viewport:size,deviceScaleFactor:dpr,...(args.film?{recordVideo:{dir:'build/record',size:{width:width+(width%2),height}}}:{})});
      const page=await ctx.newPage(),result={id};results.push(result);
      page.on('pageerror',e=>{raw.errors.push(String(e));console.log(e.stack);});
      page.on('console',m=>{if(m.type()==='error')raw.errors.push(m.text());});
      page.on('request',r=>{if(/\.(mp4|webm|mov)\b/.test(r.url()))raw.errors.push(r.url());});
      const loaded=[];
      page.on('response',r=>{
        if(!r.ok())raw.errors.push([r.status(),r.url()]);
        if(r.request().method()==='GET')loaded.push([new URL(r.url()).pathname,Number(r.headers()['content-length'])]);
      });
      await page.addInitScript(({sizes,immediate})=>{
        window.sizes=sizes;
        window.trace=[];window.metrics={};window.pixels={};window.unknown={};window.pendingCanvas={};
        let matrices=new Map();
        const matrix=el=>{
          if(!el)return new DOMMatrix();
          if(matrices.has(el))return matrices.get(el);
          const cs=getComputedStyle(el);
          let m=matrix(el.parentElement);
          if(cs.rotate&&cs.rotate!=='none'){
            if(!/^-?[.0-9]+deg$/.test(cs.rotate))unknown['rotation:'+cs.rotate]=el.id||el.className;
            else m=m.rotate(parseFloat(cs.rotate));
          }
          if(cs.scale&&cs.scale!=='none'){
            const [sx,sy=sx]=cs.scale.split(' ').map(Number);m=m.scale(sx,sy);
          }
          if(cs.transform!=='none')m=m.multiply(new DOMMatrix(cs.transform));
          matrices.set(el,m);return m;
        };
        const inspectSource=(f,el,b,fit)=>{
          const src=window.sizes[f];
          if(!src){unknown[f]=el.id||el.className||el.tagName;return;}
          const [w,h]=src,cs=getComputedStyle(el);
          const width=parseFloat(cs.width)||el.offsetWidth,height=parseFloat(cs.height)||el.offsetHeight;
          if(!width||!height){unknown[f]='no intrinsic layout';return;}
          let x=width/w,y=height/h;
          if(fit==='contain')x=y=Math.min(x,y);
          else if(fit==='cover')x=y=Math.max(x,y);
          else if(fit==='auto'||fit==='auto auto')x=y=1;
          else if(/^[0-9.]+%( auto)?$/.test(fit))x=y=x*parseFloat(fit)/100;
          else if(fit!=='fill'&&fit!=='100% 100%')unknown[f]='fit '+fit;
          const {a,b:B,c,d}=matrix(el).scale(x,y);
          const peak=(Math.hypot(a+d,c-B)+Math.hypot(a-d,B+c))/2;
          if(!Number.isFinite(peak)){unknown[f]='matrix';return;}
          if(peak>0){
            record(f,1/peak/devicePixelRatio);
            if(f.startsWith('win_emblem_')&&window.metrics[f].min===1/peak/devicePixelRatio){
              const dpr=devicePixelRatio;
              window.metrics[f].peak={
                panel:el.closest('.bw')?.className, label:el.closest('.stage-label')?.className||null,
                layout:[width,height],matrix:[a,B,c,d],dpr,
                axes:[w*Math.hypot(a,B)*dpr,h*Math.hypot(c,d)*dpr],
                bounds:[(w*Math.abs(a)+h*Math.abs(c))*dpr,(w*Math.abs(B)+h*Math.abs(d))*dpr]
              };
            }
          }
        };
        const record=(key,n,t)=>{
          const a=window.metrics[key]??={min:Infinity,count:0};
          a.count++;if(n<a.min){a.min=n;a.at=performance.now();a.triangle=t;}
        };
        const poses={},bones=['character_f_hand','character_body21','character_bird','character_f_leg5'];
        let current;
        window.__spinePose=({skeleton,state},form,scene)=>{
          const joints=bones.map(name=>{
            const {worldX,worldY}=skeleton.findBone(name).appliedPose;
            if(!Number.isFinite(worldX+worldY))throw Error('joint '+name);
            return [name,worldX,worldY];
          });
          const track=e=>e&&({index:e.trackIndex,clip:e.animation.name,time:e.getAnimationTime(),trackTime:e.trackTime,
            mixTime:e.mixTime,mixDuration:e.mixDuration,alpha:e.alpha,timeScale:e.timeScale,from:track(e.mixingFrom)});
          current=poses[scene==='main'?'main':form]={skeleton:scene+'/character/'+form,form,at:performance.now(),
            joints,mix:state.tracks.map(track),character:state.tracks.map(e=>e&&[e.animation.name,e.trackTime]),parts:{}};
        };
        window.__spineMeasure=(src,xy,d,meta)=>{
          if(!meta.point)throw Error('H09 registration misses '+src);
          if(current)current.parts[meta.id]={slot:meta.slot,attachment:meta.attachment,alpha:meta.alpha,uv:meta.probe,xy:meta.point};
          record(src,d.density,d.triangle);
          window.pixels[src]=meta.point;
        };
        function capturePlay(){
          const play=document.getElementById('splashPlay');
          if(!play||play.hidden||play.disabled||window.playReady||!window.__exp06?.splash().ready)return;
          const r=play.getBoundingClientRect();
          if(!document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('#splashPlay'))return;
          window.playReady=performance.now();
          if(immediate){window.playClick=performance.now();play.click();}
        }
        // A slow software frame can outlast the remaining auto-dismiss window.
        // Observe availability at the actual DOM change as well as on RAF.
        new MutationObserver(capturePlay).observe(document,{subtree:true,attributes:true,attributeFilter:['hidden']});
        function frame(time){
          requestAnimationFrame(frame);
          const app=document.querySelector('#app');if(!app)return;
          capturePlay();
          const spin=document.getElementById('btnSpin');
          if(!window.spinReady&&spin&&!spin.disabled&&!app.classList.contains('booting')&&window.__exp06?.state.life==='IDLE'){
            const b=spin.getBoundingClientRect();
            if(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)?.closest('#btnSpin'))window.spinReady=performance.now();
          }
          const hero=window.__exp06?.hero();
          const phase=[app.className,document.querySelector('#overlay>div')?.className,hero?.pose].join('|');
          const actors=app.classList.contains('booting')?[poses.angel,poses.devil].filter(Boolean):[poses.main].filter(Boolean);
          const active=actors[0];
          const bounds=document.getElementById(app.classList.contains('booting')?'splashCanvas':'spineHero')?.getBoundingClientRect();
          trace.push({time,phase,tracks:{...hero?.tracks,character:active?.character??[]},points:{...pixels},
            joints:active?.joints??[],form:active?.form,skeleton:active?.skeleton,actors,
            bounds:bounds&&[bounds.x,bounds.y,bounds.width,bounds.height]});
          matrices.clear();
          for(const el of document.querySelectorAll('img,canvas,.chestIco,.symbol-attachment,.vimg,.bw-crest,.intro-plaque,#title,#splash,#splashTitle,#btnModes *,#modal *,#overlay *')){
            const style=getComputedStyle(el),b=el.getBoundingClientRect();
            if(!b.width||!b.height||style.visibility==='hidden'||style.opacity==='0')continue;
            const key=el.id||el.className;
            if(el.tagName==='CANVAS'){
              if(!el.width||!el.height){pendingCanvas[key]=(pendingCanvas[key]||0)+1;continue;}
              record(key,Math.min(el.width/b.width,el.height/b.height)/devicePixelRatio);
              continue;
            }
            const im=el.tagName==='IMG';
            const urls=im?[el.currentSrc||el.src]:[...style.backgroundImage.matchAll(/url\(["']?([^"')]+)["']?\)/g)].map(m=>m[1]);
            for(const url of urls)if(url)inspectSource(url.split('/').pop(),el,b,im?style.objectFit:style.backgroundSize);
          }
        }
        requestAnimationFrame(frame);
      }, {sizes:JSON.parse((await import('node:fs')).readFileSync('build/sizes.json')),immediate:ENGINE==='webkit'||!!args.fps});
      const sid='motion-'+id+'-'+Date.now();
      // The dedicated still capture holds the intro until the screenshot
      // returns. WebKit readiness and fixed-rate runs use ordinary startup.
      const hold=ENGINE!=='webkit'&&!args.fps;
      const url=baseUrl+'/index.html?'+(hold?'splash=1&':'')+'sessionID='+sid+'&rgs_url='+encodeURIComponent(baseUrl)+'&lang=en&currency=USD';
      const shot=async label=>page.screenshot({path:join(out,id+'-'+label+'.jpg'),quality:90,scale:'css'});
      const start=Date.now();
      await page.goto(url,{waitUntil:'domcontentloaded'});
      try{
        await page.waitForFunction(()=>window.playReady,null,{timeout:25000});
      }catch(e){
        result.diagnostic=await page.evaluate(()=>({play:document.getElementById('splashPlay')?.outerHTML,
          app:document.querySelector('#app')?.className,splash:window.__exp06?.splash(),life:window.__exp06?.state.life,
          frames:window.trace.length,resources:performance.getEntriesByType('resource').length}));
        console.log('BOOT',result.diagnostic);await shot('failed');throw e;
      }
      result.playReady=await page.evaluate(()=>window.playReady);
      if(ENGINE!=='webkit'&&!args.fps){
      await shot('intro');
      await page.evaluate(()=>{
        const btn=document.getElementById('splashPlay');
        if(!btn||btn.hidden||btn.disabled||!document.querySelector('#app.booting'))throw Error('play expired before input');
        window.playClick=performance.now();btn.click();
      });
      }
      await page.waitForFunction(()=>{
        const btn=document.querySelector('#btnSpin'),r=btn.getBoundingClientRect();
        return !document.querySelector('#app.booting')&&!btn.disabled&&window.__exp06.state.life==='IDLE'&&document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('#btnSpin');
      },null,{timeout:15000});
      await page.waitForFunction(()=>window.spinReady,null,{timeout:10000});
      result.menuMs=await page.evaluate(()=>window.spinReady);
      result.waitForInput=await page.evaluate(()=>window.playClick-window.playReady);
      result.readyMs=result.menuMs-result.waitForInput;
      result.requests=loaded.slice();
      result.bytes=result.requests.reduce((sum,[,n])=>sum+n,0);
      result.transferSize=await page.evaluate(()=>performance.getEntriesByType('resource').reduce((n,r)=>n+r.transferSize,0));
      await page.evaluate(async()=>{
        const {Stage}=await import('./lib/presentation/spine-mesh.js');
        const draw=Stage.prototype.draw,shots=window.h09Frames={};
        const observe=window.__spinePose;
        let actor;
        window.__spinePose=(view,form,kind)=>{
          observe(view,form,kind);
          actor={form,kind,entry:view.state.tracks[0]};
        };
        Stage.prototype.draw=function(...args){
          const result=draw.apply(this,args);
          if(actor?.kind==='main'){
            const {entry,form}=actor,clip=entry.animation.name;
            const key=form+'-'+clip+(clip==='win'&&entry.trackTime>=1.15?'-peak':'');
            if(!shots[key])shots[key]={form,clip,time:entry.trackTime,at:performance.now(),
              renderer:this.gl?'webgl2':'canvas2d',png:this.canvas.toDataURL('image/png').split(',')[1]};
          }
          return result;
        };
      });
      await page.waitForTimeout(500);await shot('base');
      if(args.fps){
        const {series}=await import('./series.mjs');
        result.series=await series({page,baseUrl,sid,fps:Number(args.fps),out,id,shot});
      }else{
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
      }
      result.details=await page.evaluate(()=>window.h09Frames);
      for(const [key,detail] of Object.entries(result.details)){
        writeFileSync(join(out,id+'-detail-'+key+'.png'),Buffer.from(detail.png,'base64'));
        delete detail.png;
      }
      Object.assign(result,await page.evaluate(()=>({metrics,unknown,pendingCanvas,events:window.__exp06.hero().events,trace})));
      writeFileSync(join(out,id+'-tracks.json'),JSON.stringify(result.trace));
      result.frames=result.trace.length;
      result.forms=['angel','devil'].map(f=>Object.keys(result.metrics).filter(x=>x.includes('_'+f+'_rig_')));
      result.moving=['angel','devil'].map((f,i)=>result.forms[i].filter(x=>new Set(result.trace.map(s=>s.points[x]?.join(',')).filter(Boolean)).size>1));
      delete result.trace;
      result.loadedArt=[...new Set(loaded.map(([url])=>url).filter(url=>url.includes('/assets/art/')))];
      if(args.compact){
        for(const phase of ['base','bonus']){
          const file='bg_'+phase+'_'+(width>height?'landscape':'portrait')+'_960.webp';
          if(!result.metrics[file]?.count||!result.loadedArt.some(s=>s.endsWith('/'+file)))raw.errors.push('absent '+file);
        }
      }
      result.min=Math.min(...Object.values(result.metrics).map(m=>m.min));
      result.pass=(!args.fps||result.series?.pass===true)&&result.moving.every(x=>['torso','arm','legs','hair','wing_l','wing_r','upper','hand','head','front_hair','back_leg','back_upper','back_arm','back_hand','skirt','lining','mouth','eye','back_eye'].every(id=>x.some(src=>src.endsWith('_rig_'+id+'.png'))))&&result.min>=1&&!Object.keys(result.unknown).length&&result.readyMs<=(ENGINE==='webkit'?4000:3000)&&result.bytes>0&&result.bytes<=15000000;
      console.log('Minimums',JSON.stringify(Object.fromEntries(Object.entries(result.metrics).filter(([,v])=>v.min<1.01).map(([k,v])=>[k,v.min]))),'unknown',result.unknown,'bytes',result.bytes);
      console.log(id,result.readyMs,result.min,result.moving.map(x=>x.length));
      const video=page.video();await ctx.close();
      if(video){
        const src=await video.path(),dest=join(out,id+'.mp4');
        // Chromium records into an even-sized buffer. Retain the exact 425
        // CSS pixels by cropping the right-hand padding after 4:4:4 conversion.
        const probe=file=>JSON.parse(execSync('ffprobe -v error -select_streams v:0 -show_entries stream=width,height,pix_fmt,duration -of json '+file)).streams[0];
        result.capture=probe(src);
        if(result.capture.width!==width+width%2||result.capture.height!==height)throw Error('unexpected capture buffer');
        execSync('ffmpeg -v error -i '+src+' -t 20 -vf format=yuv444p,crop='+width+':'+height+':0:0:exact=1 -c:v libx264 -preset fast -crf 15 -pix_fmt yuv444p '+dest);
        result.stream=probe(dest);result.filmSeconds=Number(result.stream.duration);
        console.log('STREAM',JSON.stringify(result.stream));
        if(result.filmSeconds!==20||result.stream.width!==width||result.stream.height!==height||result.stream.pix_fmt!=='yuv444p')result.pass=false;
        const captured=JSON.parse((await import('node:fs')).readFileSync(join(out,id+'-tracks.json')));
        result.worldSamples=['angel','devil'].map(form=>captured.filter(f=>f.skeleton==='main/character/'+form&&f.joints.length===4&&f.tracks.character[0]).length);
        if(result.worldSamples.some(n=>n<2))result.pass=false;
      }
    }
    raw.pass=results.length===screens.length&&results.every(r=>r.pass)&&raw.errors.length===0;
  }catch(e){raw.errors.push(String(e));console.error(e);raw.pass=false;}
  finally{
    writeFileSync(OUT,JSON.stringify(raw,null,2));await browser?.close();srv.kill();
    if(!raw.pass)process.exitCode=1;
  }
}
await main();
