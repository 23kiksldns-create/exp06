// Fixed-rate Spine sampling over real UI and mock-RGS events. The presentation
// is stepped explicitly. Browser RAF times are retained separately from clip time.
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
export async function series({page,baseUrl,sid,fps,out,id,shot}){
  const qa=async(op,body={})=>{
    const r=await fetch(baseUrl+'/__qa/'+op,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({sessionID:sid,...body})});
    if(!r.ok)throw Error(op+' '+r.status);return r.json();
  };
  await page.evaluate(async fps=>{
    const {SpineScene}=await import('./lib/presentation/spine.js');
    const {MAX_PHYSICAL_HEIGHT,projectLayer,texturePoint}=await import('./lib/presentation/spine-mesh.js');
    const p=SpineScene.prototype,step=p.stepAndRender;
    const series=window.series={fps,frames:[],seams:[],scenes:[],min:{},issues:[]};
    series.labels=[];series.symbols={};
    window.__spineLabels=(clip,time,layers)=>series.labels.push({clip,time,layers});
    window.__spineSymbol=(clip,slot,[a,b,c,d],alpha)=>{
      const scale=(Math.hypot(a+d,c-b)+Math.hypot(a-d,b+c))/2;
      const r=series.symbols[clip]??={slot,peak:0,frames:0};r.frames++;
      r.peak=Math.max(r.peak,scale);
    };
    const measure=window.__spineMeasure;
    let accum=0,frame;
    window.__spineMeasure=(src,xy,d,meta)=>{
      measure(src,xy,d,meta);
      if(!frame)return;
      if(!d.nativeChecked)series.issues.push('missing native geometry '+src);
      const {id,uv,alpha}=meta,pts=[];
      const probes={wingL:['wingRootL','wingTipL'],wingR:['wingRootR','wingTipR'],head:['head'],body:['neck','shoulderNear','shoulderFar','spine','pelvis'],arm:['elbowFar'],hand:['handFar'],legs:['kneeL','kneeR','ankleL','ankleR'],hair:['hairRoot']};
      for(const name of probes[id]||[]){
        const [u,v]=window.landmarks[frame.form][name];
        let best=Infinity,index=0;
        for(let i=0;i<uv.length;i+=2){
          const dist=(u-uv[i])**2+(v-uv[i+1])**2;
          if(dist<best){best=dist;index=i;}
        }
        pts.push([name,uv[index],uv[index+1],xy[index],xy[index+1]]);
      }
      pts.push(['painted',...meta.probe,...meta.point]);
      frame.layers[id]={pts,alpha,min:d.density,worst:d.triangle};
      const key=frame.form+'/'+frame.pose+'/'+id;
      series.min[key]=Math.min(series.min[key]??Infinity,d.density);
    };
    const rig=(await (await fetch('./game-config.json')).json()).skin.assets.heroineRig;
    window.landmarks={angel:rig.heroine.skeleton,devil:rig.heroineBonus.skeleton};
    // Same physical instant, before and after the requested change. Do not
    // advance the clock or reset physics for the boundary observation.
    // Spine can switch the mouth to a different topology at mix alpha 0.
    // Preserve identity, as in mesh-sweep, instead of zipping flat arrays.
    const pose=scene=>{
      const c=scene.views.character,s=c.skeleton;
      c.state.apply(s);s.updateWorldTransform(spine.Physics.pose);
      const points=new Map(),lips=[];
      for(const layer of c[scene.form]){
        if(layer.id.startsWith('blink')||!projectLayer(s,layer))continue;
        if(layer.slot.data.name==='character_mouth')lips.push(layer);
        if(points.has(layer.id))throw Error('duplicate '+layer.id);
        points.set(layer.id,{...layer,xy:layer.xy.slice()});
      }
      if(points.size!==19||lips.length!==1||!['mouth','smile'].includes(lips[0].id))
        throw Error('missing or duplicated H09 mesh '+[...points.keys()]);
      return {points,lip:lips[0].id,clip:c.state.tracks[0].animation.name};
    };
    const set=p.setPose;
    p.setPose=function(name,...args){
      if(!this.initialized)return set.call(this,name,...args);
      const prev=this.pose,a=pose(this),ret=set.call(this,name,...args),b=pose(this);
      const scale=Math.min(this.h*.93,this.w*1.25,MAX_PHYSICAL_HEIGHT/devicePixelRatio)*devicePixelRatio/2920;
      let max=0,vertices=0,lipJump=null;
      for(const [id,l] of a.points){
        if(id===a.lip&&a.lip!==b.lip){
          const into=b.points.get(b.lip);
          if(l.slot!==into.slot)throw Error('mouth changed slot');
          const uv=this.form==='angel'?[342/790,152/1098]:[459/790,136/1098];
          const from=texturePoint(l,uv),to=texturePoint(into,uv);
          if(!from||!to)throw Error('missing lip landmark');
          lipJump=Math.hypot(from[0]-to[0],from[1]-to[1])*scale;
          max=Math.max(max,lipJump);
          continue;
        }
        const target=b.points.get(id);
        if(!target||target.a!==l.a||l.indices!==target.indices)throw Error('mesh changed '+id);
        for(const i of l.indices){
          max=Math.max(max,Math.hypot(l.xy[2*i]-target.xy[2*i],l.xy[2*i+1]-target.xy[2*i+1])*scale);
          vertices++;
        }
      }
      if(!vertices||!Number.isFinite(max)||!(scale>0))throw Error('invalid mesh at '+name);
      series.seams.push({time:this.t,prev,name,form:this.form,px:max,vertices,lipJump,
        from:a.clip,to:b.clip,mouth:[a.lip,b.lip]});
      return ret;
    };
    p.stepAndRender=function(dt){
      if(!dt||!this.initialized)return step.call(this,dt);
      accum+=dt;
      while(accum+1e-8>=1/fps){
        accum-=1/fps;
        frame={n:series.frames.length,at:performance.now(),form:this.form,pose:this.pose,skip:this.clock.skip,speed:this.clock.speed,layers:{}};
        step.call(this,1/fps);
        frame.t=this.t;
        frame.clip=this.views.character.state.tracks[0]?.animation.name;
        const screen=this.screen,overlay=document.querySelector('#overlay .bw,#overlay .intro');
        if(screen&&overlay){
          const b=overlay.getBoundingClientRect();
          frame.screen=[screen.tier,!!screen.total,b.width,b.height,Number(getComputedStyle(overlay).opacity)];
          if(b.width>1&&b.height>1&&frame.screen[4]>.1)series.scenes.push(screen.total?'total':screen.tier);
        }
        series.frames.push(frame);frame=null;
      }
    };
  },fps);
  const rounds=[],issues=[];
  for(const name of ['rules','sound','auto','modes']){
    if(name==='auto'||name==='modes')await page.click(name==='auto'?'#btnAuto':'#btnModes');
    else{await page.click('#btnMenu');await page.click('#modal [data-a="'+name+'"]');}
    await shot(name);
    await page.click('#modal [data-a="close"]');
    await page.waitForFunction(()=>document.querySelector('#modal').hidden,null,{timeout:6000});
  }
  let snap=await qa('snapshot');
  const cases=[['small',1,12],['big',20,49.99],['super',50,99.99],['mega',100,499.99],['epic',500,24999.99],['cap',25000,25000],['skip',1,19],['interrupt',20,49],['bonus',1,150]];
  try{
    for(const [tier,minX,maxX] of cases){
      let mode=tier==='bonus'?'HALO_AWAKENING':'BASE';
      let {bookId}=await qa('find',{mode,minX,maxX,noBonus:mode==='BASE'});
      if(bookId==null){
        for(const candidate of ['BASE','HALO_AWAKENING']){
          const book=await qa('find',{mode:candidate,minX,maxX});
          if(book.bookId!=null){mode=candidate;bookId=book.bookId;break;}
        }
      }
      const bonus=mode!=='BASE';
      if(bookId==null){issues.push('no book '+tier);continue;}
      await qa('force',{mode,bookId});
      const before=await page.evaluate(()=>window.__exp06.state.rounds);
      if(tier==='super')await page.click('#btnTurbo');
      if(bonus){
        await page.click('#btnModes');await page.click('.mode[data-m="HALO_AWAKENING"]');await page.click('button[data-a="ok"]');
      }else await page.click('#btnSpin');
      await page.waitForFunction(()=>window.__exp06.state.busy,null,{timeout:10000});
      if(tier==='skip'){
        await page.waitForFunction(()=>window.__exp06.state.life==='PRESENTING',null,{timeout:15000});
        const skipped=await page.evaluate(()=>{document.querySelector('#btnSpin').click();return window.__exp06.state.skip;});
        if(!skipped)issues.push('missed skip');
      }else if(tier!=='small'){
        const selector=tier==='bonus'?'.intro':'.bw:not(.fs).t-'+(tier==='interrupt'?'big':tier);
        await page.waitForSelector('#overlay '+selector,{timeout:150000,state:'attached'});
        if(tier==='interrupt')await page.keyboard.press('Enter');
        else{
          const slot={big:'big',super:'super',mega:'mega',epic:'epic',cap:'cap'}[tier];
          if(slot)await page.waitForFunction(t=>{
            const el=document.querySelector('#overlay .stage-label.t-'+t);
            return el&&Number(getComputedStyle(el).opacity)>.75;
          },slot,{timeout:20000});
          else await page.waitForTimeout(650);
          await shot(tier);
          if(tier==='bonus'){
            await page.waitForSelector('#overlay .bw.fs',{timeout:120000,state:'attached'});
            await page.waitForTimeout(500);await shot('total');
          }
        }
      }
      await page.waitForFunction(n=>!window.__exp06.state.busy&&window.__exp06.state.rounds===n+1,before,{timeout:90000});
      const next=await qa('snapshot'),row=next.ledger.at(-1),last=await page.evaluate(()=>window.__exp06.lastRound());
      if(next.active||next.ledger.length!==snap.ledger.length+1||!row?.settled||row.betID!==last?.betID||String(row.bookId)!==String(bookId)||row.mode!==mode||snap.balance-row.debit+row.payout!==next.balance||last.presented?.payout!==last.payoutMultiplier)issues.push('ledger '+tier);
      rounds.push({tier,bookId,row,last});snap=next;
      console.log('series',id,fps,tier,row.betID,row.payout);
    }
  }finally{
    const data=await page.evaluate(()=>window.series);
    writeFileSync(join(out,id+'-series-'+fps+'.json'),JSON.stringify({...data,rounds,roundIssues:issues}));
    console.log('seams',data.seams.slice().sort((a,b)=>b.px-a.px).slice(0,3),'scenes',[...new Set(data.scenes)],'issues',issues);
  }
  const metrics=await page.evaluate(()=>{
    const {frames,seams,min,scenes,issues}=window.series;
    const maxSeam=Math.max(...seams.map(s=>s.px)),minDensity=Math.min(...Object.values(min));
    const forms=[...new Set(frames.map(f=>f.form))],clips=[...new Set(frames.map(f=>f.clip))];
    for(const f of frames)if(!(!!f.layers.mouth!==!!f.layers.smile)||!['wingL','wingR','hair','arm','body','legs','upper','hand','head','frontHair','backLeg','backUpper','backArm','backHand','skirt','lining','eye','backEye'].every(id=>f.layers[id]?.alpha>0)){issues.push('missing layer at '+f.n);break;}
    const peaks={},stages={};
    for(const {clip,layers} of window.series.labels)for(const l of layers){
      peaks[l.slot]=Math.max(peaks[l.slot]||0,l.scale);
      (stages[clip]??={})[l.slot]=((stages[clip]??{})[l.slot]||0)+1;
    }
    for(const [clip,ids] of Object.entries({bigwin:[12],superwin:[12,75],megawin:[12,75,144],epicwin:[12,75,144,216],maxwin:[12,75,144,216,254],bonus_intro:[479],total_win_start:[415]}))
      for(const slot of ids)if(!stages[clip]?.[slot])issues.push('missing '+clip+' '+slot);
    const lipChanges=seams.filter(s=>s.lipJump!==null);
    return {lipChanges:lipChanges.length,maxLipJump:Math.max(0,...lipChanges.map(s=>s.lipJump)),peaks,stages,symbols:window.series.symbols,frames:frames.length,maxSeam,minDensity,forms,clips,scenes:[...new Set(scenes)],issues,seams:seams.length};
  });
  console.log('SERIES',JSON.stringify(metrics));
  const pass=!issues.length&&!metrics.issues.length&&metrics.maxSeam<=1&&metrics.minDensity>=1&&metrics.forms.length===2&&metrics.clips.includes('win')&&metrics.seams>0&&['big','super','mega','epic','cap','bonus','total'].every(x=>metrics.scenes.includes(x));
  return {fps,metrics,issues,rounds:rounds.length,pass};
}
