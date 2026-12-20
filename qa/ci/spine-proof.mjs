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
// Character registration diagnostics from the original rig. Never export atlas pixels.
{
 const data=new S.SkeletonBinary(new S.AtlasAttachmentLoader(atlas)).readSkeletonData(read('rig/character.skel'));
 const s=new S.Skeleton(data),st=new S.AnimationState(new S.AnimationStateData(data));
 st.setAnimation(0,'idle',true);st.update(0);st.apply(s);s.updateWorldTransform(S.Physics.reset);
 const bindings=[];
 for(const slot of s.drawOrder.appliedPose){
  const pose=slot.appliedPose,a=pose.getAttachment();if(!a?.sequence||!slot.bone.active)continue;
  const region=a instanceof S.RegionAttachment,xy=new Float32Array(region?8:a.worldVerticesLength);
  if(region)a.computeWorldVertices(slot,a.getOffsets(pose),xy,0,2);
  else a.computeWorldVertices(s,slot,0,xy.length,xy,0,2);
  const x=xy.filter((_,i)=>!(i%2)),y=xy.filter((_,i)=>i%2);
  const area=(i,j,k)=>Math.abs((x[i]-x[k])*(y[j]-y[k])-(x[j]-x[k])*(y[i]-y[k]))*.5;
  const triangles=region?[0,1,2,2,3,0]:[...a.triangles];
  let total=0;for(let i=0;i<triangles.length;i+=3)total+=area(...triangles.slice(i,i+3));
  const coverage=total/((Math.max(...x)-Math.min(...x))*(Math.max(...y)-Math.min(...y)));
  const bones=new Set();
  if(a.bones)for(let i=0;i<a.bones.length;){let count=a.bones[i++];while(count-->0)bones.add(s.bones[a.bones[i++]].data.name);}
  const row={slot:slot.data.name,attachment:a.name,index:slot.data.index,bone:slot.bone.data.name,
    kind:region?'Region':'Mesh',coverage,xy:[...xy],weights:hash(JSON.stringify([a.bones,a.vertices])),influences:[...bones],
    triangles,uv:region?[0,1,0,0,1,0,1,1]:[...a.regionUVs]};
  bindings.push(row);
  if(/^character_(body|head|dress|[bf]_(arm|hand|forearm|hair_3|leg|headwing_\d))$/.test(row.slot))console.log('NATIVE',row.slot,row.kind,x.length,coverage.toFixed(3),row.influences.join(','));
 }
 fs.writeFileSync(process.argv[2]+'/native-bindings.json',JSON.stringify(bindings));
}
