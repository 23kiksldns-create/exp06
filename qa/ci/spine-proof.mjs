import fs from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import * as S from '../../code/spine/core/index.js';
const hash=x=>createHash('sha256').update(x).digest('hex');
const read=f=>fs.readFileSync('code/spine/'+f), obj=f=>JSON.parse(read(f)), write=(f,x)=>fs.writeFileSync('code/spine/'+f,JSON.stringify(x));
const names='character backgrounds reelhouse symbols anticipation transition screens'.split(' ');
const test={};
for(const id of ['rig']){
 const atlas=new S.TextureAtlas(read(id+'/sd_master.atlas').toString());
 let sk={};
 for(const n of names){
  const b=read(id+'/'+n+'.skel'),d=new S.SkeletonBinary(new S.AtlasAttachmentLoader(atlas)).readSkeletonData(b);
  assert.equal(d.version,'4.3.23');
  const clips=d.animations.map(a=>{
   const timelines=a.timelines.map(t=>{
    let o={type:t.constructor.name};
    for(let k of Object.keys(t).sort()){
      if(k==='propertyIds'||k==='attachment')continue;
      if(k==='attachmentNames')o[k]=t[k].map(v=>v==null?null:1);
      else if(k==='events')o[k]=t[k].map(e=>[e.time,e.data?.name,e.intValue,e.floatValue,e.stringValue,e.volume,e.balance]);
      else o[k]=t[k];
    }
    return o;
   });
   return {name:a.name,seconds:a.duration,timelines:timelines.length,sha256:hash(JSON.stringify(timelines,(_,v)=>ArrayBuffer.isView(v)?[...v]:v))};
  });
  sk[n]={skel:hash(b),bones:d.bones.map(b=>[b.name,b.parent?.name??null,b.length]),slots:d.slots.map(s=>[s.name,s.boneData?.name??s.bone?.name]),clips};
 }
 test[id]=sk;
}

const expected=JSON.parse(fs.readFileSync('qa/ci/timelines.json'));
for(const [k,{skel,clips}] of Object.entries(test.rig))assert.deepEqual({skel,clips},expected[k]);
const atlas=new S.TextureAtlas(read('rig/sd_master.atlas').toString());
const samples={};
for(const n of names){
 const d=new S.SkeletonBinary(new S.AtlasAttachmentLoader(atlas)).readSkeletonData(read('rig/'+n+'.skel'));
 const s=new S.Skeleton(d),st=new S.AnimationState(new S.AnimationStateData(d));
 for(const clip of d.animations.filter(a=>!['reelhouse','symbols'].includes(n)||/static|spin_start|1_idle|reel_antic|chest_open$/.test(a.name))){
  st.clearTracks();s.setupPose?.();st.setAnimation(0,clip.name,false);
  const frames=[];
  for(let i=0;i<=Math.ceil(clip.duration*10);i++){
   const dt=i?.1:0;st.update(dt);st.apply(s);s.update(dt);s.updateWorldTransform(i?S.Physics.update:S.Physics.reset);
   const slots=[];
   for(const slot of s.drawOrder.appliedPose){
    const p=slot.appliedPose,a=p.getAttachment();if(!a?.sequence||!slot.bone.active||!p.color.a)continue;
    const r=a instanceof S.RegionAttachment,v=new Float32Array(r?8:a.worldVerticesLength);
    if(r)a.computeWorldVertices(slot,a.getOffsets(p),v,0,2);else a.computeWorldVertices(s,slot,0,v.length,v,0,2);
    const x=v.filter((_,i)=>!(i%2)),y=v.filter((_,i)=>i%2);
    slots.push([slot.data.index,slot.data.name,Math.min(...x),Math.max(...x),Math.min(...y),Math.max(...y),p.color.a]);
   }
   frames.push(slots);
  }
  samples[n+'/'+clip.name]=frames;
 }
}
fs.writeFileSync(process.argv[2]+'/bones.json',JSON.stringify(samples));
fs.writeFileSync(process.argv[2]+'/timelines.json',JSON.stringify(test.rig));
console.log('Verified',Object.keys(test.rig).length,'rigs, clips',Object.values(test.rig).reduce((n,r)=>n+r.clips.length,0));
