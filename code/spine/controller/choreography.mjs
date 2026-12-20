/** Presentation seam for existing Spine views; no renderer, timers, network or money. */
import {createSourceControllers,ORIGINAL_TIERS} from './original-choreography.generated.mjs';

export class FrameClock {
  time=0; #jobs=new Set(); #serial=0;
  delayedCall=(delay,callback)=>{
    if(!Number.isFinite(delay)||delay<0||typeof callback!=='function')throw new TypeError('INVALID_DELAY');
    const job={due:this.time+delay,serial:this.#serial++,callback};this.#jobs.add(job);
    return {kill:()=>this.#jobs.delete(job)};
  };
  get pending(){return this.#jobs.size;}
  clear(){this.#jobs.clear();}
  advance(delta){
    if(!Number.isFinite(delta)||delta<0)throw new TypeError('INVALID_DELTA');
    const end=this.time+delta;let count=0;
    while(true){
      let next;
      for(const job of this.#jobs)if(job.due<=end&&(!next||job.due<next.due||(job.due===next.due&&job.serial<next.serial)))next=job;
      if(!next)break;
      this.#jobs.delete(next);this.time=next.due;next.callback();
      if(++count>10000)throw new Error('UNBOUNDED_CALLBACK_CHAIN');
    }
    this.time=end;
  }
}

export function attachChoreography({views,onEvent=()=>{},onImpact=()=>{},onMultiplier=()=>{}}){
  for(const name of ['character','backgrounds','reelhouse'])if(!views[name]?.state||!views[name]?.skeleton)throw new TypeError('MISSING_SPINE_VIEW:'+name);
  const clock=new FrameClock(),speed={skip:false,turbo:false};let disposed=false;
  const active=()=>{if(disposed)throw new Error('DISPOSED');};
  const source=createSourceControllers({views,speed,emit:event=>{if(!disposed)onEvent(event);},
    delayedCall:(delay,callback)=>disposed?{kill(){}}:clock.delayedCall(delay,callback),
    impact:value=>{if(!disposed)onImpact(value);},setMultiplier:(...args)=>{if(!disposed)onMultiplier(...args);}});
  const {scene,chests}=source;
  const reelOK=reel=>{if(!Number.isInteger(reel)||reel<0||reel>4)throw new RangeError('INVALID_REEL');};
  const api={
    advanceClock(delta){active();clock.advance(delta);},
    // Existing renderer calls this AFTER AnimationState.apply, BEFORE world transforms.
    beforeCharacterWorldTransform(){active();scene.pollIdleBird();},
    playCharacterWin({fullClip=false,source='cluster'}={}){active();return scene.playCharacterWin(fullClip,source);},
    setScene(name){active();if(!['base','bonus','epic'].includes(name))throw new RangeError('INVALID_SCENE');scene.setScene(name);},
    setSpecialXMode(value){active();scene.setSpecialXMode(!!value);},
    playSpinStart(){active();scene.playSpinStart();},
    playShake(){active();scene.playShake();},
    playPush(){active();scene.playPush();},
    playSkip(){active();scene.playSkip();},
    resetChests(){
      active();
      for(const call of chests.openImpacts)call.kill();
      chests.openImpacts=[];chests.lit.clear();chests.activated.clear();chests.tier=null;
      for(let index=5;index<=39;index++)views.reelhouse.state.clearTrack(index);
    },
    setTier(tier){active();if(!ORIGINAL_TIERS.includes(tier))throw new RangeError('INVALID_TIER');if(chests.activeTier!==tier&&chests.lit.size)throw new Error('TIER_CHANGE_REQUIRES_RESET');chests.setTier(tier);},
    activateKey(reel,row,options={}){active();reelOK(reel);if(!Number.isInteger(row)||row<0||row>4)throw new RangeError('INVALID_ROW');chests.activateKey(reel,row,options);},
    openChest(reel,multiplier){active();reelOK(reel);if(!Number.isFinite(multiplier)||multiplier<=0)throw new RangeError('INVALID_MULTIPLIER');chests.openChest(reel,multiplier);},
    createSymbol(spine,info){
      active();const symbol=source.createSymbol(spine,info);
      if(!symbol.clipFor('static'))throw new RangeError('INVALID_SYMBOL');
      return Object.freeze({
        setAnimation(name='static'){active();if(!['static','land','win'].includes(name))throw new RangeError('INVALID_SYMBOL_STATE');symbol.setAnimation(name);},
        clipFor(name){active();return symbol.clipFor(name);},
        get playbackSpeed(){active();return symbol.playbackSpeed;}
      });
    },
    setSpeed({skip=false,turbo=false}={}){active();speed.skip=!!skip;speed.turbo=!!turbo;},
    reset(){
      active();clock.clear();chests.openImpacts=[];chests.lit.clear();chests.activated.clear();chests.tier=null;
      scene.resetFeatureFurniture();scene.setSpecialXMode(false);scene.setScene('base');
      views.character.state.setAnimation(0,'idle',true);scene.idleBirdEntry=null;scene.idleBirdLoop=-1;
    },
    dispose(){if(disposed)return;clock.clear();disposed=true;},
    get status(){return {disposed,pendingCallbacks:clock.pending,scene:scene.scene,tier:chests.activeTier,litKeys:chests.lit.size,activatedChests:chests.activated.size};}
  };
  return Object.freeze(api);
}
