// Sweep the shipped meshes at their maximum physical size. This exercises the
// identical skin weights and original runtime, including chains of short mixes.
import {coverage} from './coverage.mjs';
import {createHash} from 'node:crypto';
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
import * as S from '../../code/spine/core/index.js';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
globalThis.spine=S;
const root='build/spine-restored';
const read=f=>readFileSync(join(root,f));
const {bind,projectLayer,texturePoint,MAX_PHYSICAL_HEIGHT}=await import(pathToFileURL(join(root,'lib/presentation/spine-mesh.js')));
const {rasterMinimum}=await import(pathToFileURL(join(root,'lib/presentation/density.mjs')));
const {heroineRig:rig}=JSON.parse(read('game-config.json')).skin.assets;
const quad=[0,1,2,2,3,0];
const atlas=new S.TextureAtlas(read('lib/spine/rig/sd_master.atlas').toString());
const data=new S.SkeletonBinary(new S.AtlasAttachmentLoader(atlas)).readSkeletonData(read('lib/spine/rig/character.skel'));
const {reactToWin,reactToIdle,flushReaction}=await import(pathToFileURL(join(root,'lib/presentation/character-track.js')));
const {attachChoreography}=await import(pathToFileURL(join(root,'lib/spine/controller/choreography.mjs')));
const curves=new S.AnimationStateData(data);
curves.setMix('idle','win',.1);curves.setMix('win','idle',.1);
const result={repeats:0,changes:[],maxJump:0,height:MAX_PHYSICAL_HEIGHT,samples:0,worst:{},pass:true};
const heat={},contours=new Map();
// Physical positions on the rendered triangles. Remove translation and
// rotation using two solid bodice landmarks, leaving relative garment motion.
result.motion={};
function relativeMotion(layers,t,schedule,fps,speed,origin){
  for(const form of ['angel','devil']){
    const parts=layers.filter(l=>l.src.includes('_'+form+'_'));
    const torso=parts.find(l=>l.id==='body');
    const base=texturePoint(torso,torso.probe);
    const offset=form==='angel'?[-16,22]:[16,22];
    const ref=texturePoint(torso,[torso.probe[0]+offset[0]/790,torso.probe[1]+offset[1]/1098]);
    const a=ref[0]-base[0],b=ref[1]-base[1],norm=Math.hypot(a,b);
    for(const l of parts){
      if(!l.slot.appliedPose.color.a||l.slot.appliedPose.getAttachment()!==l.a)continue;
      const p=texturePoint(l,l.probe);
      if(!p||!(norm>0))throw Error('Missing motion sample '+l.src);
      const x=p[0]-base[0],y=p[1]-base[1];
      const u=(x*a+y*b)/norm,v=(y*a-x*b)/norm;
      const id=form+'/'+l.id;
      const start=origin[id]??={u,v,p};
      const d=Math.hypot(u-start.u,v-start.v),raw=Math.hypot(p[0]-start.p[0],p[1]-start.p[1]);
      const row=result.motion[id]??={samples:0,relative:0,motion:0};
      row.samples++;row.motion=Math.max(row.motion,raw);
      if(row.relative<d)Object.assign(row,{relative:d,t,schedule,fps,speed});
    }
  }
}
// Inside each opaque waist test the actual overlap of the two painted
// strips in the output, in physical pixels, at each animation step.
result.skirt={samples:0,minOverlap:Infinity};
function skirt(layers,t,schedule,fps,speed){
  for(const form of ['angel','devil']){
    const get=id=>layers.find(l=>l.id===id&&l.src.includes('_'+form+'_'));
    const upper=get('body'),lower=get('skirt');
    // Compare the actual alpha-bearing edges at the same projected X.
    // Use the central painted band to avoid confusing a scallop with a tear.
    function band(layer,y){
      const samples=[],{mask}=contours.get(layer.src);
      const center=form==='angel'?352:460;
      for(let x=center-52;x<=center+52;x++){
        if(mask[y*790+x]<128)continue;
        const pt=texturePoint(layer,[(x+.5)/790,(y+.5)/1098]);
        if(!pt)throw Error('Missing waist triangle '+layer.src);
        samples.push(pt);
      }
      if(samples.length<2)throw Error('Empty opaque band '+layer.src);
      return samples.sort((a,b)=>a[0]-b[0]);
    }
    const a=band(upper,form==='angel'?481:506),b=band(lower,380);
    const left=Math.max(a[0][0],b[0][0]),right=Math.min(a.at(-1)[0],b.at(-1)[0]);
    if(!(right>left)){
      result.pass=false;result.skirt.detached??={t,schedule,fps,speed,form};continue;
    }
    function at(row,x){
      const j=row.findIndex(p=>p[0]>=x);
      if(j===0)return row[0][1];
      const [x0,y0]=row[j-1],[x1,y1]=row[j];
      return y0+(y1-y0)*(x-x0)/(x1-x0);
    }
    for(let i=1;i<10;i++){
      const x=left+(right-left)*i/10;
      const overlap=at(b,x)-at(a,x);
      if(overlap<result.skirt.minOverlap)Object.assign(result.skirt,{minOverlap:overlap,t,schedule,fps,speed,form,x});
      if(!(overlap>0))result.pass=false;
      result.skirt.samples++;
    }
  }
}
result.maxVisible=0;result.maxContour=0;
function rendered(sk,layers){
  return layers.map(l=>projectLayer(sk,l)?l.xy.slice():null);
}
function seams(layers,before,after){
  let vertices=0,contour=0,count=0,points=0,worst=null;
  for(let n=0;n<layers.length;n++){
    const a=before[n],b=after[n],{src}=layers[n];
    if(!a&&!b)continue;
    if(!a||!b){
      // A discrete Spine attachment key replaces the whole mouth. Never
      // pair vertices belonging to two different meshes. Check the same
      // slot-space lip landmark, plus exclusive visibility on both sides.
      const l=layers[n];
      if(l.slot.data.name!=='character_mouth'){result.pass=false;(result.visibilityChanges??=[]).push(src);continue;}
      const other=layers.findIndex((m,j)=>j!==n&&m.slot===l.slot&&m.src.split('_rig_')[0]===src.split('_rig_')[0]);
      if(other<0||!!before[other]===!!a||!!after[other]===!!b)throw Error('Missing or duplicated mouth at boundary');
      if(!a)continue;
      const into=layers[other];
      const uv=src.includes('_angel_')?[342/790,152/1098]:[459/790,136/1098];
      const start=texturePoint({...l,xy:a},uv),end=texturePoint({...into,xy:after[other]},uv);
      if(!start||!end)throw Error('Lost lip landmark');
      const jump=Math.hypot(start[0]-end[0],start[1]-end[1])*MAX_PHYSICAL_HEIGHT/2920;
      (result.mouthBoundaries??=[]).push({src,to:into.src,jump});
      if(jump>1)result.pass=false;
      continue;
    }
    const {visible,outline}=contours.get(src);
    const delta=b.map((v,i)=>(v-a[i])*MAX_PHYSICAL_HEIGHT/2920);
    for(const i of visible){
      vertices=Math.max(vertices,Math.hypot(delta[i],delta[i+1]));count++;
    }
    for(const [i,j,k,x,y,z] of outline){
      const dx=x*delta[i]+y*delta[j]+z*delta[k],dy=x*delta[i+1]+y*delta[j+1]+z*delta[k+1];
      const jump=Math.hypot(dx,dy);points++;
      if(jump>contour){contour=jump;worst=src;}
    }
  }
  result.maxVisible=Math.max(result.maxVisible,vertices);
  result.maxContour=Math.max(result.maxContour,contour);
  if(!count||!points||vertices>1||contour>1)result.pass=false;
  return {vertices,contour,count,points,worst};
}
const schedules={reverse:[[0,'idle'],[.1,'win'],[1.32,'idle']],normal:[[0,'idle'],[8,'win'],[11,'idle']],interrupt:[[0,'idle'],[.7,'win'],[1.2,'idle'],[1.25,'win'],[1.4,'idle'],[2,'win'],[2.5,'win'],[3.3,'idle']]};
for(const [schedule,clips] of Object.entries(schedules))for(const fps of [30,60])for(const speed of [1,1.85]){
  const sk=new S.Skeleton(data),st=new S.AnimationState(curves);
  const step=dt=>{st.update(dt);st.apply(sk);sk.update(dt);sk.updateWorldTransform(dt?S.Physics.update:S.Physics.reset);};
  const view={state:st,skeleton:sk};
  const controls=attachChoreography({views:{character:view,backgrounds:view,reelhouse:view}});
  step(0);
  const pose=()=>{
    st.apply(sk);sk.updateWorldTransform(S.Physics.pose);
    return sk.bones.map(b=>[b.appliedPose.worldX,b.appliedPose.worldY]);
  };
  const layers=[...bind(sk,rig.heroine),...bind(sk,rig.heroineBonus)];
  const native=[...new Map(layers.map(l=>[l.a,l])).values()].map(({slot,a,xy,region})=>{
    const ref=xy.slice();
    const key=slot.data.name+(a.name==='character_mouth_smile'?'/smile':'');
    const peak=heat[key]??={xy:Array.from(ref),indices:Array.from(region?quad:a.triangles),max:[]};
    return {slot,a,xy,ref,peak,region};
  });
  const inspect=()=>layers.map(({id,a,slot,src,indices,region})=>{
    if(a!==sk.getAttachment(slot.data.index,id==='smile'?'character_mouth_smile':slot.data.attachmentName)&&a!==slot.appliedPose.getAttachment())throw Error('replaced '+id);
    return {src,id,slot:slot.data.name,attachment:a.name,bone:slot.bone.data.name,
      kind:region?'Region':'Mesh',
      weights:region?null:hash([a.bones,a.vertices]),
      offsets:region?hash(a.getOffsets(slot.appliedPose)):null,
      topology:hash(region?quad:a.triangles),
      originalUV:hash(region?a.sequence.getUVs(a.sequence.resolveIndex(slot.appliedPose)):a.regionUVs),
      nativeTriangles:region?2:a.triangles.length/3,drawn:indices.length/3};
  });
  if(!result.coverage){
    result.coverage=coverage(layers,root,contours);
    result.pass&&=result.coverage.every(l=>l.painted>0&&!l.lost);
    console.log('Coverage',JSON.stringify(result.coverage.filter(l=>l.lost)));
  }
  const original=inspect();
  result.bindings=original;
  const origin={};
  let previousMouth;
  let index=1;
  for(let n=0;n<=(clips.at(-1)[0]+1.5)*fps/speed;n++){
    const t=n*speed/fps;
    const requested=index<clips.length&&t>=clips[index][0]?clips[index++][1]:null;
    const current=st.tracks[0];
    const automatic=!requested&&!view.pendingReaction&&current?.next&&current.nextTrackLast>=current.next.delay;
    if(requested||view.pendingReaction||automatic){
      const before=pose(),start=rendered(sk,layers),from=st.tracks[0].animation.name;
      let reaction;
      if(requested==='win'){
        reaction=reactToWin(view,controls,'smallWin');
        const next=reactToWin(view,controls,'bigWin');
        if(!next.continued||reaction.entry!==next.entry)throw Error('repeated event restarted track');
        if(reaction.continued)result.repeats++;
      }else if(automatic){
        // Consume an already-due queued entry at the same instant, before
        // measuring the next integration step. No time advances here.
        st.update(0);reaction={delay:0};
      }else reaction=requested?reactToIdle(view):flushReaction(view,controls);
      const after=pose(),to=st.tracks[0].animation.name;
      const visible=seams(layers,start,rendered(sk,layers));
      let peak=0;
      for(const [i,[x,y]] of before.entries()){
        const jump=Math.hypot(after[i][0]-x,after[i][1]-y)*MAX_PHYSICAL_HEIGHT/2920;
        peak=Math.max(peak,jump);
        if(jump>result.maxJump){
          result.jump={schedule,t,fps,speed,bone:sk.bones[i].data.name,from,to,requested};
          result.maxJump=jump;
        }
      }
      if(requested||from!==to)result.changes.push({schedule,fps,speed,t,requested,from,to,peak,visible,automatic:!!automatic,delay:reaction.delay,pending:!!reaction.pending});
    }
    step(n?speed/fps:0);
    const mouths=layers.filter(l=>l.slot.data.name==='character_mouth'&&l.a===l.slot.appliedPose.getAttachment());
    if(mouths.length!==2||mouths[0].id!==mouths[1].id)throw Error('Expected one mouth per actor');
    const activeMouth=mouths[0].id;
    if(activeMouth!==previousMouth){
      (result.mouthSwitches??=[]).push({schedule,fps,speed,t,from:previousMouth,to:activeMouth,clip:st.tracks[0].animation.name});
      previousMouth=activeMouth;
    }
    if(fps===60&&speed===1){
      for(const {a,slot,xy,ref,peak,region} of native){
        if(a!==slot.appliedPose.getAttachment())continue;
        if(region)a.computeWorldVertices(slot,a.getOffsets(slot.appliedPose),xy,0,2);
        else a.computeWorldVertices(sk,slot,0,xy.length,xy,0,2);
        for(let i=0;i<peak.indices.length;i+=3){
          const tri=peak.indices.slice(i,i+3);
          const d=rasterMinimum({xy,uv:ref,indices:tri,width:1,height:1,dpr:1});
          peak.max[i/3]=Math.max(peak.max[i/3]||0,d.peak);
        }
      }
    }
    for(const l of layers){
      const {xy,src,source,uv,indices}=l;
      if(!projectLayer(sk,l))continue;
      for(let j=0;j<xy.length;j++)xy[j]*=MAX_PHYSICAL_HEIGHT/2920;
      const [width,height]=source;
      const d=rasterMinimum({xy,uv,indices,width,height,dpr:1,sourceWidth:width,sourceHeight:height});
      if(!result.worst[src]||result.worst[src].density>d.density)result.worst[src]={...d,fps,speed,t,schedule};
      result.samples++;if(!(d.density>=1))result.pass=false;
    }
    relativeMotion(layers,t,schedule,fps,speed,origin);
    skirt(layers,t,schedule,fps,speed);
  }
  if(view.pendingReaction){(result.unresolved??=[]).push({schedule,fps,speed,...view.pendingReaction});result.pass=false;}
  if(hash(inspect())!==hash(original))throw Error('Spine attachment mutation');
}
result.pass&&=['idle','win'].every(to=>result.changes.some(c=>c.to===to&&c.from!==to));
result.allBonePass=result.maxJump<=1;
result.maxDelay=Math.max(...result.changes.map(c=>c.delay||0));
result.pass&&=['idle','win'].every(clip=>['mouth','smile'].every(to=>result.mouthSwitches.some(m=>m.from&&m.clip===clip&&m.to===to)));
result.pass&&=Object.keys(result.motion).length===44&&Object.values(result.motion).every(m=>m.motion>0);
result.pass&&=Object.keys(result.worst).length===44&&result.repeats>0&&result.maxJump<=1;
writeFileSync(join(process.argv[2],'strain.json'),JSON.stringify(heat));
writeFileSync(join(process.argv[2],'sweep.json'),JSON.stringify(result,null,2));
console.log('Boundary',result.maxVisible,result.maxContour,result.maxDelay,result.jump,result.unresolved);
console.log('Mesh sweep',result.samples,result.repeats,result.maxJump,Object.entries(result.worst).sort((a,b)=>a[1].density-b[1].density).slice(0,3));
if(!result.pass)process.exitCode=1;
