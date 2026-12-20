// The source controller deliberately defines only idle <-> win mixes.
// A second win on the same entry must not return to the first win key.
export function reactToWin(view,controls,source) {
  const active=view.state.tracks[0],fullClip=source!=='smallWin';
  if(active?.animation.name==='win'){
    if(fullClip&&active.next?.animation.name==='idle'){
      const handoff=active.animation.duration-active.next.mixDuration;
      active.next.delay=Math.max(active.next.delay,handoff);
    }
    return {entry:active,continued:true};
  }
  // The runtime recomputes hold modes when a third entry interrupts a mix.
  // Wait for that original mix to finish. Multiple requests during one mix
  // share a single pending reaction, with the longer cue taking precedence.
  if(active?.mixingFrom){
    const pending=view.pendingWin;
    if(!pending)view.pendingWin={source};
    else if(fullClip)pending.source=source;
    return {entry:view.pendingWin,continued:!!pending,pending:true};
  }
  return {entry:controls.playCharacterWin({source,fullClip}),continued:false};
}

export function flushReaction(view,controls){
  if(view.pendingWin&&!view.state.tracks[0]?.mixingFrom){
    const {source}=view.pendingWin;
    view.pendingWin=null;
    return reactToWin(view,controls,source);
  }
}
