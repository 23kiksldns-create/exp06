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
const {bind,projectLayer,MAX_PHYSICAL_HEIGHT}=await import(pathToFileURL(join(root,'lib/presentation/spine-mesh.js')));
const {rasterMinimum}=await import(pathToFileURL(join(root,'lib/presentation/density.mjs')));
const {heroineRig:rig}=JSON.parse(read('game-config.json')).skin.assets;
const atlas=new S.TextureAtlas(read('lib/spine/rig/sd_master.atlas').toString());
const data=new S.SkeletonBinary(new S.AtlasAttachmentLoader(atlas)).readSkeletonData(read('lib/spine/rig/character.skel'));
const {reactToWin,reactToIdle,flushReaction}=await import(pathToFileURL(join(root,'lib/presentation/character-track.js')));
const {attachChoreography}=await import(pathToFileURL(join(root,'lib/spine/controller/choreography.mjs')));
const curves=new S.AnimationStateData(data);
curves.setMix('idle','win',.1);curves.setMix('win','idle',.1);
const result={repeats:0,changes:[],maxJump:0,height:MAX_PHYSICAL_HEIGHT,samples:0,worst:{},pass:true};
const heat={};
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
  const native=[...new Map(layers.map(l=>[l.a,l])).values()].map(({slot,a,xy})=>{
    const ref=xy.slice();
    const key=slot.data.name;
    const peak=heat[key]??={xy:Array.from(ref),indices:Array.from(a.triangles),max:[]};
    return {slot,a,xy,ref,peak};
  });
  const inspect=()=>layers.map(({id,a,slot,src,indices})=>{
    if(a!==slot.appliedPose.getAttachment())throw Error('replaced '+id);
    return {src,id,slot:slot.data.name,attachment:a.name,bone:slot.bone.data.name,
      weights:hash([a.bones,a.vertices]),topology:hash(a.triangles),originalUV:hash(a.regionUVs),
      nativeTriangles:a.triangles.length/3,drawn:indices.length/3};
  });
  if(!result.coverage){
    result.coverage=coverage(layers,root);
    result.pass&&=result.coverage.every(l=>l.painted>0&&!l.lost);
    console.log('Coverage',JSON.stringify(result.coverage.filter(l=>l.lost)));
  }
  const original=inspect();
  result.bindings=original;
  let index=1;
  for(let n=0;n<=(clips.at(-1)[0]+1.5)*fps/speed;n++){
    const t=n*speed/fps;
    const requested=index<clips.length&&t>=clips[index][0]?clips[index++][1]:null;
    if(requested||view.pendingReaction){
      const before=pose(),from=st.tracks[0].animation.name;
      let reaction;
      if(requested==='win'){
        reaction=reactToWin(view,controls,'smallWin');
        const next=reactToWin(view,controls,'bigWin');
        if(!next.continued||reaction.entry!==next.entry)throw Error('repeated event restarted track');
        if(reaction.continued)result.repeats++;
      }else reaction=requested?reactToIdle(view):flushReaction(view,controls);
      const after=pose(),to=st.tracks[0].animation.name;
      let peak=0;
      for(const [i,[x,y]] of before.entries()){
        const jump=Math.hypot(after[i][0]-x,after[i][1]-y)*MAX_PHYSICAL_HEIGHT/2920;
        peak=Math.max(peak,jump);
        if(jump>result.maxJump){
          result.jump={schedule,t,fps,speed,bone:sk.bones[i].data.name,from,to,requested};
          result.maxJump=jump;
        }
      }
      if(requested||from!==to)result.changes.push({schedule,fps,speed,t,requested,from,to,peak,delay:reaction.delay,pending:!!reaction.pending});
    }
    step(n?speed/fps:0);
    if(fps===60&&speed===1){
      for(const {a,slot,xy,ref,peak} of native){
        a.computeWorldVertices(sk,slot,0,xy.length,xy,0,2);
        for(let i=0;i<a.triangles.length;i+=3){
          const tri=a.triangles.subarray?a.triangles.subarray(i,i+3):a.triangles.slice(i,i+3);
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
  }
  if(view.pendingReaction){(result.unresolved??=[]).push({schedule,fps,speed,...view.pendingReaction});result.pass=false;}
  if(hash(inspect())!==hash(original))throw Error('Spine attachment mutation');
}
result.pass&&=['idle','win'].every(to=>result.changes.some(c=>c.to===to&&c.from!==to));
result.maxDelay=Math.max(...result.changes.map(c=>c.delay||0));
result.pass&&=Object.keys(result.worst).length===20&&result.repeats>0&&result.maxJump<=1;
writeFileSync(join(process.argv[2],'strain.json'),JSON.stringify(heat));
writeFileSync(join(process.argv[2],'sweep.json'),JSON.stringify(result,null,2));
console.log('Boundary',result.maxDelay,result.jump,result.unresolved);
console.log('Mesh sweep',result.samples,result.repeats,result.maxJump,Object.entries(result.worst).sort((a,b)=>a[1].density-b[1].density).slice(0,3));
if(!result.pass)process.exitCode=1;
