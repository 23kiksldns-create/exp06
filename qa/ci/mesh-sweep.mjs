// Sweep the shipped meshes at their maximum physical size. This exercises the
// identical skin weights and original runtime, including chains of short mixes.
import * as S from '../../code/spine/core/index.js';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
globalThis.spine=S;
const root='build/spine-restored';
const read=f=>readFileSync(join(root,f));
const {bind,MAX_PHYSICAL_HEIGHT}=await import(pathToFileURL(join(root,'lib/presentation/spine-mesh.js')));
const {rasterMinimum}=await import(pathToFileURL(join(root,'lib/presentation/density.mjs')));
const {heroineRig:rig}=JSON.parse(read('game-config.json')).skin.assets;
const atlas=new S.TextureAtlas(read('lib/spine/rig/sd_master.atlas').toString());
const data=new S.SkeletonBinary(new S.AtlasAttachmentLoader(atlas)).readSkeletonData(read('lib/spine/rig/character.skel'));
const {reactToWin}=await import(pathToFileURL(join(root,'lib/presentation/character-track.js')));
const {attachChoreography}=await import(pathToFileURL(join(root,'lib/spine/controller/choreography.mjs')));
const curves=new S.AnimationStateData(data);
curves.setMix('idle','win',.1);curves.setMix('win','idle',.1);
const result={repeats:0,maxJump:0,height:MAX_PHYSICAL_HEIGHT,samples:0,worst:{},pass:true};
const schedules={normal:[[0,'idle'],[8,'win'],[11,'idle']],interrupt:[[0,'idle'],[.7,'win'],[1.2,'idle'],[1.25,'win'],[1.4,'idle'],[2,'win'],[2.5,'win'],[3.3,'idle']]};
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
  let index=1;
  for(let n=0;n<=(clips.at(-1)[0]+1.5)*fps/speed;n++){
    const t=n*speed/fps;
    if(index<clips.length&&t>=clips[index][0]){
      const clip=clips[index++][1];
      if(clip==='idle')st.setAnimation(0,'idle',true);
      else{
        const before=pose();
        const first=reactToWin(view,controls,'smallWin');
        const next=reactToWin(view,controls,'bigWin');
        if(!next.continued||first.entry!==next.entry)throw Error('repeated event restarted track');
        if(first.continued)result.repeats++;
        const after=pose();
        for(const [i,[x,y]] of before.entries()){
          const jump=Math.hypot(after[i][0]-x,after[i][1]-y)*MAX_PHYSICAL_HEIGHT/2920;
          result.maxJump=Math.max(result.maxJump,jump);
        }
      }
    }
    step(n?speed/fps:0);
    for(const {a,xy,src,slot,id,source} of layers){
      if(!slot.bone.active||!slot.appliedPose.color.a||id==='blink'&&!slot.appliedPose.getAttachment())continue;
      a.computeWorldVertices(sk,slot,0,xy.length,xy,0,2);
      for(let j=0;j<xy.length;j++)xy[j]*=MAX_PHYSICAL_HEIGHT/2920;
      const [width,height]=source;
      const d=rasterMinimum({xy,uv:a.regionUVs,indices:a.triangles,width,height,dpr:1,sourceWidth:width,sourceHeight:height});
      if(!result.worst[src]||result.worst[src].density>d.density)result.worst[src]={...d,fps,speed,t,schedule};
      result.samples++;if(!(d.density>=1))result.pass=false;
    }
  }
}
result.pass&&=Object.keys(result.worst).length===14&&result.repeats>0&&result.maxJump<=1;
writeFileSync(join(process.argv[2],'sweep.json'),JSON.stringify(result,null,2));
console.log('Mesh sweep',result.samples,result.repeats,result.maxJump,Object.entries(result.worst).sort((a,b)=>a[1].density-b[1].density).slice(0,3));
if(!result.pass)process.exitCode=1;
