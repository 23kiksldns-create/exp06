// Fixed 60 Hz presentation clock on the restored release. A frame is read
// from Chromium between two ticks, while application RAF and timers are held.
import {spawn,execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {chromium} from 'playwright';
const [out,mode]=process.argv.slice(2);
const width=mode==='sync_mobile'?425:1920,height=width===425?812:1080;
const digest=b=>createHash('sha256').update(b).digest('hex');
const zip=digest(readFileSync(join(out,'frontend.zip')));
const record={zip,width,height,extra:false,frames:0,fps:30,hz:60,duplicateFrames:[],errors:[],pass:false};
const tracks={zip,width,height,samples:[],frames:[],actions:[]};
const json=(name,data)=>writeFileSync(join(out,name+'.json'),JSON.stringify(data));
const server=spawn(process.execPath,['code/scripts/mock-rgs-server.mjs','--math','artifacts/math/fast-mobile-premium',
 '--static','build/spine-restored','--port','18269','--modes','BASE,HALO_AWAKENING'],{stdio:'ignore'});
const base='http://127.0.0.1:18269',sid='capture-'+mode;
async function mock(op,body={}){
 const res=await fetch(base+'/__qa/'+op,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({sessionID:sid,...body})});
 if(!res.ok)throw Error('Mock '+op+' '+res.status);return res.json();
}
function install(){
 let now=0,id=0,generation=0;
 const timers=new Map(),raf=new Map(),starts=new WeakMap(),running=new Set(),actors={};
 const realDate=Date.now();
 Date.now=()=>realDate+Math.floor(now);
 Object.defineProperty(performance,'now',{value:()=>now});
 window.requestAnimationFrame=fn=>{raf.set(++id,fn);return id;};
 window.cancelAnimationFrame=h=>raf.delete(h);
 const schedule=(fn,ms,args,repeat)=>{const wait=Math.max(0,+ms||0);timers.set(++id,{fn,args,due:now+wait,interval:repeat?Math.max(wait,1):0});return id;};
 window.setTimeout=(fn,ms,...a)=>schedule(fn,ms,a,false);
 window.setInterval=(fn,ms,...a)=>schedule(fn,ms,a,true);
 window.clearTimeout=window.clearInterval=h=>timers.delete(h);
 // Advance original animations through the browser's own timing functions.
 const pause=a=>{if(!starts.has(a)){starts.set(a,now);running.add(a);a.pause();a.currentTime=0;}return a;};
 const animate=Element.prototype.animate;
 Element.prototype.animate=function(...args){return pause(animate.apply(this,args));};
 const tickAnimations=()=>{
   for(const a of document.getAnimations())if(a.playState!=='finished'&&a.playState!=='idle')pause(a);
   // Detached cells also own awaited WAAPI promises. They may no longer
   // appear in document.getAnimations(), but still need their final tick.
   for(const a of running){
     if(a.playState==='finished'||a.playState==='idle'){running.delete(a);continue;}
     const t=now-starts.get(a),end=a.effect.getComputedTiming().endTime;
     if(t>=end){a.play();a.finish();running.delete(a);}else a.currentTime=t;
   }
 };
 const entry=e=>e&&({index:e.trackIndex,clip:e.animation.name,trackTime:e.trackTime,time:e.getAnimationTime(),loop:e.loop,
   alpha:e.alpha,mixDuration:e.mixDuration,mixTime:e.mixTime,timeScale:e.timeScale,mixingFrom:entry(e.mixingFrom)});
 let active,grid;
 window.__spinePose=({skeleton,state},form,scene)=>{
   const joints=['character_f_hand','character_body21','character_bird','character_f_leg5'].map(name=>{
     const p=skeleton.findBone(name).appliedPose;return [name,p.worldX,p.worldY];
   });
   active=actors[scene==='main'?'main':form]={form,skeleton:scene+'/character/'+form,
     sampleTime:now,mix:state.tracks.map(entry),joints,parts:{},draw:++generation};
 };
 window.__spineMeasure=(src,xy,d,meta)=>{
   if(!active||!meta.point)throw Error('missing painted point '+src);
   active.parts[meta.id]={slot:meta.slot,attachment:meta.attachment,alpha:meta.alpha,uv:meta.probe,xy:meta.point,density:d.density};
 };
 window.hook=async()=>{
   const {SpineScene}=await import('./lib/presentation/spine.js');
   // API.state reads Board.boardString synchronously. Take the live grid
   // at that point, including replacements after each cascade.
   const {Board}=await import('./lib/presentation/board.js');
   const stringify=Board.prototype.boardString;
   Board.prototype.boardString=function(...args){
     grid=this.grid;
     return stringify.apply(this,args);
   };
   const original=SpineScene.prototype.stepAndRender;
   SpineScene.prototype.stepAndRender=function(...args){
     const result=original.apply(this,args);
     window.liveScene=this;
     return result;
   };
 };
 window.advance=async()=>{
   now+=1000/60;
   const pending=[...raf];raf.clear();
   for(const [h,t] of [...timers])if(timers.has(h)&&t.due<=now){
     if(t.interval)t.due+=t.interval;else timers.delete(h);
     t.fn(...t.args);await Promise.resolve();
   }
   tickAnimations();
   for(const [,fn] of pending){fn(now);await Promise.resolve();}
   tickAnimations();
   return !!window.__exp06?.splash?.().ready&&!!document.querySelector('#splashPlay:not([hidden])')&&actors.angel&&actors.devil?true:false;
 };
 window.readPose=tick=>{
   const intro=document.querySelector('#app').classList.contains('booting');
   const rows=intro?[actors.angel,actors.devil]:[actors.main];
   const actor=rows[0];
   if(!actor||Math.abs(actor.sampleTime-now)>.0001)throw Error('no rendered actor '+tick+' '+now);
   const api=window.__exp06,scene=window.liveScene;
   const {life,rounds}=api.state;
   const state={},layers={},cells={},cellSource={},board=Array(25).fill(null);
   if(!intro&&scene){
     for(const [key,v] of Object.entries(scene.views)){
       layers[key]=v.state.tracks.map(entry);
       state[key]=v.state.tracks.map(t=>t&&[t.animation.name,t.trackTime]);
     }
     if(!grid)throw Error('missing board grid');
     const stage=document.querySelector('#boardStage').getBoundingClientRect();
     for(let row=0;row<5;row++)for(let col=0;col<5;col++){
       const cell=grid[col]?.[row],el=cell?.el.firstElementChild;
       if(!el?.isConnected||!el.checkVisibility({opacityProperty:true,visibilityProperty:true}))continue;
       const box=el.getBoundingClientRect();
       if(Math.min(box.right,stage.right,innerWidth)<=Math.max(box.left,stage.left,0)||
          Math.min(box.bottom,stage.bottom,innerHeight)<=Math.max(box.top,stage.top,0))continue;
       if(cell.col!==col||cell.row!==row)throw Error('grid position mismatch');
       const live=scene.cells.get(el),v=(live??scene.static[cell.sym])?.v;
       if(!v?.state.tracks[0])throw Error('missing symbol track '+cell.sym);
       const key=col+','+row;
       cells[key]=v.state.tracks.map(t=>t&&[t.animation.name,t.trackTime,t.alpha,t.loop]);
       cellSource[key]=live?'live':'static';
       board[row*5+col]=key;
     }
   }
   state.character=actor.mix.map(t=>t&&[t.clip,t.trackTime]);
   return {tick,ms:tick*1000/60,now,scene:intro?'splash':'main',form:actor.form,skeleton:actor.skeleton,
     state,cells,cellSource,boardCols:5,boardOrder:'row-major, top-left',board,characterTracks:actor.mix,joints:actor.joints,actors:rows,layers,
     life,rounds,pose:api.hero().pose,phase:document.querySelector('#app').className,
     overlay:document.querySelector('#overlay>div')?.className};
 };
 window.verifyDraw=()=>generation;
}
let browser;
try{
 for(let i=0;i<240;i++){try{if((await fetch(base+'/health')).ok)break;}catch{}await new Promise(r=>setTimeout(r,250));}
 browser=await chromium.launch();
 const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1});
 page.on('pageerror',e=>record.errors.push(String(e)));
 page.on('console',m=>{if(m.type()==='error')record.errors.push(m.text());});
 page.on('request',r=>{if(/\.(mp4|mov|webm)\b/i.test(r.url()))record.errors.push('video request');});
 await page.addInitScript(install);
 await page.goto(base+'/index.html?splash=1&sessionID='+sid+'&rgs_url='+encodeURIComponent(base)+'&currency=USD&lang=en',{waitUntil:'load'});
 await page.evaluate(()=>window.hook());
 for(let i=0;i<360;i++){
   if(await page.evaluate(()=>window.advance()))break;
   if(i===359)throw Error('no initialized splash');
   await new Promise(r=>setTimeout(r,20));
 }
 const stage='build/sync-frames';mkdirSync(stage,{recursive:true});
 const click=async(tick,selector)=>{
   await page.evaluate(selector=>{
     const el=document.querySelector(selector);
     if(!el||el.disabled||!el.getBoundingClientRect().width)throw Error('missing control '+selector);
     el.click();
   },selector);
   tracks.actions.push({tick,selector});
 };
 const force=async(mode,minX,maxX,noBonus)=>{
   const {bookId}=await mock('find',{mode,minX,maxX,noBonus});
   if(bookId==null)throw Error('missing book '+mode);
   await mock('force',{mode,bookId});
   return bookId;
 };
 const books=[await force('BASE',20,49,true)];
 let bonus=false;
 const seen=new Set();
 for(let tick=0;tick<1200;tick++){
   if(tick===114)await click(tick,'#splashPlay');
   if(tick===146)await click(tick,'#btnTurbo');
   if(tick===166)await click(tick,'#btnSpin');
   if(tick===450&&!bonus&&await page.evaluate(()=>window.__exp06.state.life==='PRESENTING'&&!window.__exp06.state.skip)){
     await click(tick,'#btnSpin');
   }
   if(tick>400&&!bonus&&await page.evaluate(()=>!window.__exp06.state.busy&&window.__exp06.state.rounds===1)){
     books.push(await force('HALO_AWAKENING',1,150,false));
     await click(tick,'#btnModes');
     await click(tick,'.mode[data-m="HALO_AWAKENING"]');await click(tick,'button[data-a="ok"]');bonus=true;
   }
   if(tick===1130&&bonus&&await page.evaluate(()=>window.__exp06.state.life==='PRESENTING'&&!window.__exp06.state.skip)){
     await click(tick,'#btnSpin');
   }
   const sample=await page.evaluate(async tick=>{await window.advance();return window.readPose(tick);},tick);
   tracks.samples.push(sample);
   if(tick%2===0){
     const index=tick/2;
     const png=await page.screenshot({type:'png',animations:'allow',timeout:15000});
     if(png.readUInt32BE(16)!==width||png.readUInt32BE(20)!==height)throw Error('incorrect viewport');
     if(await page.evaluate(()=>window.verifyDraw())!==sample.actors.at(-1).draw)throw Error('pose moved during exposure '+tick);
     const sha256=digest(png);
     if(seen.has(sha256))record.duplicateFrames.push(index);seen.add(sha256);
     writeFileSync(join(stage,String(index).padStart(4,'0')+'.png'),png);
     const sampleSHA=digest(JSON.stringify(sample));
     tracks.frames.push({index,tick,ms:sample.ms,sha256,sampleSHA,draw:sample.actors[0].draw,draws:sample.actors.map(row=>row.draw)});
     const clip=sample.characterTracks[0];
     if(sample.scene==='main'&&clip.clip==='win'){
       const key=sample.form+(clip.trackTime>=1.15?'-peak':'-start');
       const shots=record.detailFrames??={};
       if(!shots[key]){shots[key]={index,tick,sha256,sampleSHA};writeFileSync(join(out,'detail-'+key+'.png'),png);}
     }
     if(index%100===0)console.log('Exposure',index,sample.scene,sample.form,sample.pose,sample.life);
     record.frames++;
   }
   if(record.errors.length)throw Error('page '+record.errors[0]);
 }
 const occupied=tracks.samples.map(s=>s.board.filter(Boolean).length);
 record.fullBoards=occupied.filter(n=>n===25).length;
 if(!record.fullBoards||tracks.samples.some(s=>s.board.length!==25||s.board.some((k,i)=>k!==null&&
   (s.scene==='splash'||k!==i%5+','+Math.floor(i/5)||!s.cells[k]?.[0]))))throw Error('board mapping');
 const ledger=(await mock('snapshot')).ledger;
 if(ledger.length!==2||!ledger[1]?.settled||!ledger[0]?.settled||ledger[0].mode!=='BASE'||ledger[1]?.mode!=='HALO_AWAKENING'||ledger[0].betID===ledger[1].betID)record.errors.push('ledger mismatch');
 record.books=books;record.ledger=ledger;
 record.devilTicks=tracks.samples.filter(s=>s.skeleton==='main/character/devil').length;
 if(record.devilTicks<120||!tracks.samples.some(s=>s.state.screens?.[0]?.[0]==='bonus_intro'))record.errors.push('incomplete bonus transition');
 if(!bonus||books.some((b,i)=>String(ledger[i]?.bookId)!==String(b))||!tracks.samples.some(s=>s.skeleton==='main/character/devil'))throw Error('missing real bonus');
 const video=join(out,'EXP06-'+width+'x'+height+'.mp4');
 execFileSync('ffmpeg',['-v','error','-framerate','30','-i',stage+'/%04d.png','-frames:v','600','-c:v','libx264','-preset','fast','-crf','15','-pix_fmt','yuv444p',video]);
 const stream=record.stream=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-count_packets','-show_entries','stream=width,height,r_frame_rate,nb_frames,nb_read_packets,duration,pix_fmt','-of','json',video])).streams[0];
 record.mp4SHA=digest(readFileSync(video));
 if(stream.width!==width||stream.height!==height||stream.r_frame_rate!=='30/1'||+stream.nb_frames!==600||+stream.nb_read_packets!==600||+stream.duration!==20)throw Error('bad stream');
 record.pass=!record.errors.length&&!record.duplicateFrames.length&&tracks.samples.length===1200&&record.frames===600;
}catch(e){record.errors.push(String(e));console.error(e);}
finally{
 json('sync',record);json('tracks',tracks);
 json('timelines',{sha256:zip,rigs:JSON.parse(readFileSync('qa/ci/timelines.json'))});
 json('release-manifest',{frontend:{sha256:zip}});
 console.log('Sync',record.pass,record.frames,record.duplicateFrames.length,record.stream,record.errors.slice(0,3));
 await browser?.close();server.kill();
 if(!record.pass)process.exitCode=1;
}
