import {reactToWin,reactToIdle,flushReaction} from './character-track.js';
import {attachChoreography} from '../spine/controller/choreography.mjs';
import {bind,Stage,MAX_PHYSICAL_HEIGHT} from './spine-mesh.js';
const S=globalThis.spine;
const $=id=>document.getElementById(id);
const names=['character','backgrounds','reelhouse','symbols','anticipation','transition','screens'];
const shared=load();
async function load(){
  const get=async f=>{
    const r=await fetch('./lib/spine/rig/'+f);
    if(!r.ok)throw Error('Missing Spine asset '+f);
    return r;
  };
  const atlasReady=get('sd_master.atlas').then(r=>r.text()).then(text=>new S.TextureAtlas(text));
  const data={};
  await Promise.all(names.map(async n=>{
    const bytes=new Uint8Array(await (await get(n+'.skel')).arrayBuffer());
    const atlas=await atlasReady;
    data[n]=new S.SkeletonBinary(new S.AtlasAttachmentLoader(atlas)).readSkeletonData(bytes);
    if(data[n].version!=='4.3.23')throw Error('Unexpected skeleton '+n);
  }));
  return data;
}
function view(data){
  const skeleton=new S.Skeleton(data),state=new S.AnimationState(new S.AnimationStateData(data));
  return {skeleton,state,play(name,loop=false,i=0){return state.setAnimation(i,name,loop);},
    step(dt,control){
      state.update(dt);state.apply(skeleton);skeleton.update(dt);
      control?.beforeCharacterWorldTransform();
      skeleton.updateWorldTransform(dt?S.Physics.update:S.Physics.reset);
    }};
}
const images=new Map(),pending=new Map();
function prepare(parts){
  return Promise.all(parts.map(({src,trim,source})=>{
    if(!pending.has(src)){
      const im=new Image();im.src=src;
      pending.set(src,im.decode().then(()=>{
        const [width,height]=trim?trim.slice(2):source;
        if(im.naturalWidth!==width||im.naturalHeight!==height)throw Error('Incorrect native size '+src);
        images.set(src,{bitmap:im,trimmed:!!trim});
      }));
    }
    return pending.get(src);
  }));
}
function actor(data,assets){
  const v=view(data.character);v.play('idle',true);v.step(0);
  const angel=bind(v.skeleton,assets.heroineRig.heroine);
  const devil=bind(v.skeleton,assets.heroineRig.heroineBonus);
  return Object.assign(v,{angel,devil});
}
function extent(v,index){
  const slot=v.skeleton.slots[index],p=slot.appliedPose,a=p.getAttachment();
  if(!a?.sequence||!slot.bone.active||!p.color.a)return null;
  const r=a instanceof S.RegionAttachment;
  const size=r?8:a.worldVerticesLength;
  const xy=v.scratch?.length===size?v.scratch:(v.scratch=new Float32Array(size));
  if(r)a.computeWorldVertices(slot,a.getOffsets(p),xy,0,2);
  else a.computeWorldVertices(v.skeleton,slot,0,xy.length,xy,0,2);
  let l=Infinity,t=l,b=-l,h=b;
  for(let i=0;i<xy.length;i+=2){l=Math.min(l,xy[i]);h=Math.max(h,xy[i]);t=Math.min(t,xy[i+1]);b=Math.max(b,xy[i+1]);}
  const m=slot.bone.appliedPose;
  return {x:(l+h)/2,y:(t+b)/2,w:h-l,h:b-t,alpha:p.color.a*a.color.a,
    axes:[m.a,-m.c,-m.b,m.d]};
}
// Screen-space change of basis from the symbol's static attachment.
// Use both local axes, including rotation, shear and nonuniform scales.
function relativeAxes(box,ref){
  const [a,b,c,d]=box.axes,[A,B,C,D]=ref.axes,k=A*D-B*C;
  if(!k)throw Error('singular symbol bind pose');
  return [(a*D-c*B)/k,(b*D-d*B)/k,(c*A-a*C)/k,(d*A-b*C)/k];
}
const labels=new Map([[12,'big'],[75,'super'],[144,'mega'],[216,'epic'],[254,'cap'],[415,'total'],[479,'bonus']]);
function paintLabels(scene,w,panel){
  const used=[];
  // Separate DOM art per source slot. Two titles may coexist during a mix.
  const entrance=scene.total||scene.tier==='bonus';
  if(!scene.layers){
    scene.layers=new Map();
    panel.classList.add('spine-panel');
    if(!entrance){
      for(const [slot,tier] of labels){
        if(slot>=415)continue;
        const el=document.createElement('div');el.className='stage-label t-'+tier;
        el.setAttribute('aria-hidden','true');
        const crest=document.createElement('div');crest.className='bw-crest';
        const title=document.createElement('div');title.className='big';title.textContent=scene.titles[tier];
        el.append(crest,title);panel.prepend(el);scene.layers.set(slot,el);
      }
    }else scene.layers.set(scene.total?415:479,panel);
  }
  for(const [slot,el] of scene.layers){
    const box=extent(w,slot);
    if(!box){el.style.opacity='0';continue;}
    const target=slot===479?2850:slot===415?3200:3840;
    const scale=box.w/target,[a,b,c,d]=box.axes,norm=Math.hypot(a,b);
    if(!norm||!scale){el.style.opacity='0';continue;}
    const m=[a,b,c,d].map(n=>n*scale/norm);
    el.style.transform='translate('+box.x/target*80+'%,'+((entrance?50:1100)-box.y)/target*70+'%) matrix('+m.join(',')+',0,0)';
    el.style.opacity=box.alpha;
    used.push({slot,tier:labels.get(slot),scale,m,alpha:box.alpha,center:[box.x,box.y]});
  }
  globalThis.__spineLabels?.(w.state.tracks[0].animation.name,w.state.tracks[0].trackTime,used);
}
const symbolNames=['l4','l3','l2','l1','h4','h3','h2','h1','bonus'];
const symbolSlots=[7,13,19,25,36,45,62,83,100];
export class SpineScene {
  constructor(wrap,assets,clock){
    this.clock=clock;this.pose='idle';this.wrap=wrap;this.form='angel';
    this.canvas=document.createElement('canvas');this.canvas.width=this.canvas.height=0;this.canvas.id='spineHero';wrap.replaceChildren(this.canvas);
    this.active=false;this.t=0;
    this.samples={};this.events=[];this.cells=new Map();this.symbolStarts=new Map();this.symbolUpdate=0;this.fx=[];this.usedEffects=0;
    this.ready=shared.then(async data=>{
      this.data=data;
      const views=this.views=Object.fromEntries(names.filter(n=>!['character','symbols'].includes(n)).map(n=>[n,view(data[n])]));
      views.character=actor(data,assets);
      this.controls=attachChoreography({views});
      views.reelhouse.play('1_idle',true,1);views.backgrounds.play('0_base_idle',true);
      for(const v of Object.values(views))v.step(0);
      this.frame0=extent(views.reelhouse,55);
      this.static=symbolNames.map((name,i)=>{
        const v=view(data.symbols);v.play(name+'_static',true);v.step(0);
        const slot=symbolSlots[i]??v.skeleton.slots.findIndex(s=>s.appliedPose.getAttachment()?.sequence&&/bonus|scatter/i.test(s.data.name));
        return {v,slot,box:slot>=0?extent(v,slot):null};
      });
      this.stage=new Stage(this.canvas);
      await prepare(views.character.angel);
      this.initialized=true;
    });
  }
  async warmTextures(form){
    await this.ready;
    const layers=this.views.character[form];
    await prepare(layers);
    if(this.stage.gl)this.stage.batch(layers,images);
  }
  loadBonus(){return this.warmTextures('devil');}
  layout(w,h,portrait){this.w=w;this.h=h;this.portrait=portrait;}
  note(event){if(this.events.length>=256)this.events.shift();this.events.push([this.t,event]);}
  setPose(pose){
    this.pose=pose;this.wrap.dataset.pose=pose;
    if(!this.controls)return;
    this.note(pose);
    if(['bigWin','megaWin','smallWin','bonus','arrive'].includes(pose)){
      const reaction=reactToWin(this.views.character,this.controls,pose);
      if(reaction.continued)this.note('continue-win/'+pose);
      if(pose==='bigWin'||pose==='megaWin')this.controls.playShake();
    }else if(pose==='loss'||pose==='idle')this.idle();
  }
  idle(){reactToIdle(this.views.character);}
  pulseIdle(){this.setPose('idle');}
  pulseAnticipate(){this.setPose('anticipate');}
  cancelPose(){
    if(!this.controls)return;
    this.setPose('idle');this.controls.playSkip();this.anticipate(false);this.transitioning=false;
    for(const el of this.cells.keys()){el.style.transform='';el.style.opacity='';}
    this.cells.clear();this.symbolStarts.clear();this.cleanEffects();
  }
  setReduced(v){this.reduced=v;}
  transition(){this.views.transition.play('transtion');this.transitioning=true;this.note('transtion');}
  scene(bonus){
    this.form=bonus?'devil':'angel';this.controls.setScene(bonus?'bonus':'base');
    this.views.reelhouse.play(bonus?'2_bonus_enter':'2_base_enter',false,2);
    this.note(this.form);
  }
  spin(){
    this.controls.playSpinStart();this.views.reelhouse.play('3_spin_start',false,3);
    this.note('spin');
  }
  anticipate(active){
    if(!this.views||!!this.waiting===active)return;
    this.waiting=active;
    const a=this.views.anticipation;
    if(active){
      a.play('start');a.state.addAnimation(0,'loop',true,0);
      this.views.reelhouse.play('3_reel_antic',false,3);
    }else a.play('end');
    this.note(active?'anticipation':'end');
  }
  symbol(cell,action){
    if(!this.initialized||this.clock.skip)return;
    const base=this.static[cell.sym],key=symbolNames[cell.sym];
    if(!base?.box)return;
    const clip=key+'_'+action;
    if(!this.data.symbols.findAnimation(clip))return;
    // Equal symbols requested before the same next update have the same
    // skeleton data, timeline and origin. Keep separate clocks for staggered
    // arrivals and never restart an earlier cell on a later request.
    let group=this.symbolStarts.get(clip);
    if(!group){
      const v=view(this.data.symbols);
      v.play(clip,action==='static');
      if(action!=='static')v.state.addAnimation(0,key+'_static',true,0);
      group={v,base,action};
      this.symbolStarts.set(clip,group);
    }
    this.cells.set(cell.el.firstElementChild,group);
    this.note(clip);
  }
  award(tier,total=false,titles={}){
    const v=this.views.screens;
    const name=total?'total_win_start':tier==='bonus'?'bonus_intro':tier==='cap'?'maxwin':tier+'win';
    v.play(name);
    if(total)v.state.addAnimation(0,'total_win_idle',true,0);
    this.screen={total,tier,titles};this.note(name);
    return v.state.tracks[0].animation.duration*1000;
  }
  stopAward(){
    if(!this.screen)return;
    const clip=this.screen.total?'total_win_end':this.screen.tier==='bonus'?'bonus_outro':null;
    if(clip&&!this.clock.skip){
      this.views.screens.play(clip);
      this.screen.exiting=true;
      this.note(clip);
    }else this.screen=null;
  }
  cleanEffects(){for(const el of this.fx)el.hidden=true;}
  info(){
    return {type:'Spine',renderer:this.stage?.gl?'webgl2':'canvas2d',pose:this.pose,form:this.form,t:this.t,
      tracks:Object.fromEntries(Object.entries(this.views||{}).map(([k,v])=>[k,v.state.tracks.map(e=>e&&[e.animation.name,e.trackTime])])),
      samples:this.samples,events:this.events};
  }
  start(){
    if(this.active)return;
    this.active=true;let then=performance.now();
    const update=now=>{
      if(!this.active)return;
      this.raf=requestAnimationFrame(update);
      if(!document.hidden&&!$('app').classList.contains('booting'))this.stepAndRender(Math.min(.1,(now-then)/1000));
      then=now;
    };
    this.raf=requestAnimationFrame(update);
  }
  stop(){this.active=false;cancelAnimationFrame(this.raf);}
  dispose(){this.stop();this.controls?.dispose();this.cleanEffects();}
  stepAndRender(delta){
    if(!this.initialized||!this.h||!this.w)return;
    const dt=Math.max(0,delta)*this.clock.speed;
    const {character:c,reelhouse:r,backgrounds:b,transition:t,anticipation:a,screens:w}=this.views;
    this.t+=dt;
    this.controls.setSpeed({skip:this.clock.skip,turbo:this.clock.speed>1});
    this.controls.advanceClock(dt);flushReaction(c,this.controls);c.step(dt,this.controls);
    if(!this.stage)this.stage=new Stage(this.canvas);
    this.stage.clear(Math.ceil(this.w),Math.ceil(this.h));
    const height=Math.min(this.h*.93,this.w*1.25,MAX_PHYSICAL_HEIGHT/devicePixelRatio);
    const report=globalThis.__spineMeasure;
    globalThis.__spinePose?.(c,this.form,'main');
    this.stage.draw(c.skeleton,c[this.form],images,this.w/2,this.h/2,height,report);
    b.step(dt);r.step(dt);
    this.paintScene(b,r);
    this.symbolStarts.clear();
    const update=++this.symbolUpdate;
    for(const [el,group] of this.cells){
      if(!el.isConnected){this.cells.delete(el);continue;}
      const {v,base,action}=group;
      if(group.update!==update){
        group.update=update;
        v.step(dt);
        group.box=extent(v,base.slot);
        const box=group.box,ref=base.box;
        if(box&&ref.w&&ref.h){
          const m=relativeAxes(box,ref);
          group.transform='translate('+100*(box.x-ref.x)/ref.w+'%,'+100*(ref.y-box.y)/ref.h+'%) matrix('+m.join(',')+',0,0)';
          group.matrix=m;
        }
      }
      if(group.box&&group.matrix){
        el.style.transform=group.transform;
        globalThis.__spineSymbol?.(v.state.tracks[0].animation.name,base.slot,group.matrix,group.box.alpha);
        el.style.opacity=group.box.alpha;
      }
      if(action!=='static'&&v.state.tracks[0].animation.name.endsWith('_static')){
        this.cells.delete(el);el.style.transform='';el.style.opacity='';
      }
    }
    this.paintEffects(t,a,w,dt);
  }
  paintScene(b,r){
    const ref=this.frame0,frame=extent(r,55);
    if(frame&&ref){
      const offset='translate('+100*(frame.x-ref.x)/ref.w+'%,'+100*(ref.y-frame.y)/ref.h+'%)';
      for(const id of ['frameArt','boardStage','boardBack','frameSheen','vaults'])$(id).style.translate=offset.slice(10,-1).replace(',',' ');
    }
    const bonus=this.form==='devil';
    for(const [suffix,slot] of [['Mid',bonus?21:1],['Fore',bonus?35:7]]){
      const cloud=extent(b,slot);if(!cloud)continue;
      this.samples[slot]??=cloud;
      const base=this.samples[slot];
      const el=$('bgPar'+suffix+(bonus?'Bonus':'Base'));
      el.style.translate=(cloud.x-base.x)/60+'% '+(base.y-cloud.y)/40+'%';
    }
    for(const [i,el] of (this.chests||[]).entries()){
      const box=extent(r,365+i)||extent(r,370+i);if(!box)continue;
      const ref=this.samples[365+i]??=box;
      el.style.translate=(box.x-ref.x)/ref.w*100+'% '+(ref.y-box.y)/ref.h*100+'%';
    }
  }
  resetVaults(rule,vaults){
    if(!this.controls)return;
    this.chests=vaults.map(v=>v.img);
    this.controls.resetChests();
    this.controls.setTier(rule==='MID3'?'epic':'bonus');
    this.rule=rule;
  }
  effect(k,kind,parent,box,css){
    let el=this.fx[k];
    if(!el){el=this.fx[k]=document.createElement('i');el.setAttribute('aria-hidden','true');}
    if(el.parentNode!==parent)parent.appendChild(el);
    if(el.className!=='spine-fx '+kind)el.className='spine-fx '+kind;
    if(el.hidden)el.hidden=false;
    el.style.cssText=css+';opacity:'+box.alpha;
  }
  paintEffects(t,a,w,dt){
    let k=0;
    if(this.transitioning){
      t.step(dt);
      for(const slot of t.skeleton.drawOrder.appliedPose){
        const name=slot.data.name,cloud=name.includes('cloud');
        if(!cloud&&!name.includes('feather'))continue;
        const b=extent(t,slot.data.index);if(!b)continue;
        this.effect(k++,cloud?'plume':'quill',$('wipe'),b,
          'left:'+(50+b.x/60)+'%;top:'+(50-b.y/40)+'%;width:'+b.w/60+'%;height:'+b.h/40+'%');
      }
      if(t.state.tracks[0].trackTime>=3.6)this.transitioning=false;
    }
    const entry=a.state.tracks[0];
    if(entry&&(this.waiting||entry.trackTime<entry.animation.duration)){
      a.step(dt);
      for(let i=0;i<6;i++){
        const b=extent(a,i);if(!b)continue;
        this.effect(k++,'ray',$('boardStage'),b,'left:'+(90+b.x/29)+'%;top:'+(50-b.y/35)+'%;width:'+b.w/29+'%;height:'+b.h/35+'%');
      }
    }
    if(this.screen){
      w.step(dt);
      const panel=$('overlay').querySelector('.intro,.bw');
      if(panel)paintLabels(this.screen,w,panel);
      if(w.state.tracks[0].trackTime>=w.state.tracks[0].animation.duration){
        if(this.screen.exiting)this.screen=null;
        else this.screen.done?.();
      }
      for(const slot of w.skeleton.drawOrder.appliedPose){
        if(!/spark|flare|radial/.test(slot.data.name))continue;
        const b=extent(w,slot.data.index);if(!b)continue;
        this.effect(k++,'flare',$('overlay'),b,'left:'+(50+b.x/64)+'%;top:'+(50-b.y/48)+'%;width:'+b.w/64+'%;height:'+b.h/48+'%');
      }
    }
    for(let i=k;i<this.usedEffects;i++)this.fx[i].hidden=true;
    this.usedEffects=k;
  }
}
export const SPLASH_EXIT_CUES_S=[2.4,5,7.6,10];
export class SplashScene{
  constructor(canvas){this.canvas=canvas;this.t=0;}
  setSkin(skin){
    this.ready=shared.then(async data=>{
      const c=actor(data,skin.assets);
      const d=actor(data,skin.assets);
      d.state.data.setMix('idle','win',.1);d.state.data.setMix('win','idle',.1);
      const r=view(data.reelhouse);r.play('1_splash_intro',false,1);r.state.addAnimation(1,'1_idle',true,0);
      await Promise.all([prepare(c.angel),prepare(d.devil)]);
      this.stage=new Stage(this.canvas);this.actors={c,d,r};this.switchPoses('idle','win');this.stepAndDraw(0);
    });
  }
  switchPoses(a,b){
    if(!this.actors)return;
    for(const [v,p] of [[this.actors.c,a],[this.actors.d,b]]){
      const play=p!=='idle';v.play(play?'win':'idle',!play);
      if(play)v.state.addAnimation(0,'idle',true,0);
    }
  }
  waitReady(){return this.ready;}
  info(){return {t:this.t,active:this.active,ready:!!this.actors,renderer:'Spine',splineOnly:true,videoElements:0};}
  start(){
    if(this.active)return;this.active=true;let last=performance.now();
    const update=now=>{
      if(!this.active)return;
      this.raf=requestAnimationFrame(update);
      if(!document.hidden)this.stepAndDraw(Math.min(.1,(now-last)/1000));
      last=now;
    };
    this.raf=requestAnimationFrame(update);
  }
  renderAt(t,dt){if(t<this.t){this.switchPoses('idle','win');this.t=0;}while(this.actors&&this.t<t)this.stepAndDraw(Math.min(dt,t-this.t));}
  stepAndDraw(dt){
    if(!this.actors)return;
    const {c,d,r}=this.actors;
    this.t+=Math.max(0,dt);
    c.step(dt);d.step(dt);r.step(dt);
    const w=innerWidth,h=innerHeight,mobile=h>w;
    const size=Math.min(h*.78,w*.63,MAX_PHYSICAL_HEIGHT/devicePixelRatio);
    const spread=mobile?.235:.225;
    this.stage.clear(w,h);
    for(const [v,key,side] of [[c,'angel',-1],[d,'devil',1]]){
      globalThis.__spinePose?.(v,key,'splash');
      this.stage.draw(v.skeleton,v[key],images,w*(.5+side*spread),h*(mobile?.49:.47),size,globalThis.__spineMeasure);
    }
    const bar=extent(r,55);if(bar)$('splashTitle').style.translate='0 '+(-bar.y/40)+'%';
  }
  stop(){this.active=false;cancelAnimationFrame(this.raf);}
  dispose(){this.stop();this.actors=null;}
}
