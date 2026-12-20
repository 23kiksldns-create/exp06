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
  return {entry:controls.playCharacterWin({source,fullClip}),continued:false};
}
