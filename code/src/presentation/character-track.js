// ScaleTimeline adopts the incoming sign even at mix alpha zero. Compare
// local signs with the actual first key, never edit a scale or curve.
const signs=new WeakMap();
function compatible(view,clip){
  const {skeleton:s}=view, S=globalThis.spine;
  let cache=signs.get(s.data);
  if(!cache){cache={};signs.set(s.data,cache);}
  if(!cache[clip]){
    const sk=new S.Skeleton(s.data),st=new S.AnimationState(new S.AnimationStateData(s.data));
    st.setAnimation(0,clip,clip==='idle');st.apply(sk);
    cache[clip]=sk.bones.filter(b=>/^character_bird_[fb]_wing/.test(b.data.name))
      .map(b=>[b.data.index,Math.sign(b.pose.scaleX),Math.sign(b.pose.scaleY)]);
  }
  return cache[clip].every(([i,x,y])=>{
    const p=s.bones[i].pose;
    return Math.sign(p.scaleX)===x&&Math.sign(p.scaleY)===y;
  });
}
function request(view,controls,source){
  const active=view.state.tracks[0],fullClip=source!=='smallWin',clip=source==='idle'?'idle':'win';
  const pending=view.pendingReaction;
  if(active?.animation.name===clip){
    view.pendingReaction=null;
    if(clip==='win'&&fullClip&&active.next?.animation.name==='idle'){
      const handoff=active.animation.duration-active.next.mixDuration;
      active.next.delay=Math.max(active.next.delay,handoff);
    }
    return {entry:active,continued:true};
  }
  if(active&&(active.mixingFrom||!compatible(view,clip))){
    if(pending?.clip===clip){
      if(fullClip)pending.source=source;
      return {entry:pending,continued:true,pending:true};
    }
    const entry=view.pendingReaction={source,clip,at:active.trackTime};
    return {entry,continued:false,pending:true};
  }
  view.pendingReaction=null;
  const delay=pending?.clip===clip?active.trackTime-pending.at:0;
  const entry=clip==='win'?controls.playCharacterWin({source,fullClip}):view.state.setAnimation(0,'idle',true);
  return {entry,continued:false,delay};
}
export function reactToWin(view,controls,source){return request(view,controls,source);}
export function reactToIdle(view){return request(view,null,'idle');}
export function flushReaction(view,controls){
  if(view.pendingReaction)return request(view,controls,view.pendingReaction.source);
}
