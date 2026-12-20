// Source-space cuts from R's H09 master. Unscaled native cuts with skin backing beneath the facial features.
// Positions are pixels in the two different, non-mirrored paintings.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const cuts={
 angel:{
  nearLeg:[[316,529],[417,538],[358,673],[354,699],[394,776],[427,892],[507,945],[500,1078],[414,1078],[403,983],[383,933],[374,864],[301,721],[295,681]],
  rearLeg:[[265,533],[327,536],[351,742],[378,936],[409,1000],[401,1098],[307,1098],[306,985],[349,975],[337,869],[311,725],[301,680],[288,636]],
  raised:[[282,190],[309,172],[341,151],[346,155],[316,182],[362,184],[359,197],[335,194],[345,216],[338,222],[319,205],[293,223],[280,244],[295,346],[270,394],[238,358],[238,274],[249,208]],
  wristY:218, wristX:284,
  fringe:[[438,90],[465,142],[483,211],[473,318],[443,368],[415,295],[390,204],[411,137]],
  features:[[379,121,22,10,.21],[330,118,12,9,.01],[344,152,8,7,.4]],
  head:[[296,14],[464,14],[471,164],[429,197],[378,210],[352,200],[333,175],[296,162]],
  sleeve:[[374,235],[392,202],[421,193],[435,203],[442,226],[446,278],[457,323],[470,369],[497,419],[525,472],[541,495],[545,502],[641,487],[638,578],[531,570],[489,497],[433,417],[416,363],[406,307],[396,284]],
  elbow:[417,362,475,341],cuff:[529,534,541,497],
  left:[[28,89],[287,90],[281,143],[270,165],[268,194],[251,214],[246,295],[234,322],[252,368],[262,398],[139,522],[127,705],[26,705]],
  right:[[519,97],[769,97],[767,692],[617,691],[572,484],[508,358],[481,248],[501,188]],
  hair:[[424,57],[513,47],[590,203],[508,243],[566,292],[576,461],[518,457],[473,368],[433,282],[427,203]]
 },
 devil:{
  nearLeg:[[369,525],[458,531],[482,650],[486,706],[407,940],[426,980],[411,1097],[317,1097],[316,945],[381,889],[431,690],[420,652]],
  rearLeg:[[447,545],[533,538],[509,662],[482,728],[440,914],[491,991],[498,1097],[414,1097],[406,1007],[410,901],[440,715]],
  raised:[[463,178],[489,177],[515,180],[499,133],[506,135],[532,178],[551,191],[573,204],[584,298],[572,368],[510,335],[534,276],[527,219],[509,212],[488,232],[485,218],[504,194],[465,192]],
  wristY:220, wristX:539,
  fringe:[[351,86],[320,193],[312,268],[348,344],[377,286],[389,204],[380,140]],
  features:[[405,122,21,10,-.46],[455,101,12,9,-.41],[459,135,6,9,.25]],
  head:[[328,20],[491,17],[483,168],[462,191],[427,209],[357,197],[325,160]],
  sleeve:[[399,203],[378,202],[357,214],[342,272],[334,314],[310,380],[294,418],[257,468],[234,496],[158,501],[157,580],[239,582],[278,523],[341,439],[365,375],[386,310],[408,257],[414,230]],
  elbow:[318,354,364,378],cuff:[234,498,252,535],
  left:[[23,93],[253,92],[241,211],[309,266],[273,323],[230,392],[144,499],[111,602],[20,602]],
  right:[[513,104],[778,109],[776,625],[625,588],[573,377],[582,325],[570,191]],
  hair:[[328,45],[356,54],[369,174],[350,255],[348,331],[304,444],[232,463],[227,334],[230,199],[269,80]]
 }
};
export async function cutH09(page,dir){
 const spec=JSON.parse(readFileSync(dir+'/h09.json'));
 for(const [form,art] of Object.entries(spec)){
  const read=l=>readFileSync('assets/owner-final/heroine-h09/'+l.src.split('/').pop()).toString('base64');
  // Closed eyes painted as two vector shapes on H09's original coordinate
  // grid. Rasterize the small crop directly. No raster input or resampling.
  const crop=form==='angel'?[310,100,92,38]:[378,84,98,58];
  for(const back of [false,true]){
  const lids=await page.evaluate(({form,crop,back})=>{
   const [x,y,w,h]=crop,canvas=document.createElement('canvas');
   canvas.width=2*w;canvas.height=2*h;
   const c=canvas.getContext('2d');c.setTransform(2,0,0,2,-2*x,-2*y);
   const shapes=form==='angel'?[
    [327,117,9,8,.01],[374,120,19,8,.21]
   ]:[[404,123,18,8,-.46],[453,101,12,8,-.41]];
   for(const [u,v,a,b,r] of [shapes[Number(back===(form==='devil'))]]){
    c.save();c.translate(u,v);c.rotate(r);
    const g=c.createLinearGradient(0,-b,0,b);
    g.addColorStop(0,'#eebdbb');g.addColorStop(.55,'#f9d8d1');g.addColorStop(1,'#f7d1c9');
    c.fillStyle=g;c.beginPath();c.ellipse(0,0,a,b,0,0,Math.PI*2);c.fill();
    c.beginPath();c.moveTo(-a-1,-1.7);c.bezierCurveTo(-a*.4,1,a*.35,1.8,a+1,-1.4);
    c.bezierCurveTo(a*.57,3.8,-a*.6,4.2,-a-1,-1.7);c.fillStyle='#653a43';c.fill();
    c.restore();
   }
   return canvas.toDataURL().split(',')[1];
  },{form,crop,back});
  const name='heroine_'+form+(back?'_rig_face_blink_back.png':'_rig_face_blink.png');
  const png=Buffer.from(lids,'base64');
  writeFileSync(dir+'/'+name,png);
  const point=cuts[form].features[Number(back)];
  art[back?'blinkBack':'blink']={src:'assets/art/'+name,source:[crop[2]*2,crop[3]*2],crop,probe:[(point[0]-crop[0])/crop[2],(point[1]-crop[1])/crop[3]],
    box:crop.map((n,i)=>n/(i%2?1098:790)),sha256:createHash('sha256').update(png).digest('hex')};
 }
  const originals=Object.fromEntries(art.layers.map(l=>[l.id,l]));
  const parts=await page.evaluate(async ({cut,idle,wings,hair})=>{
   const decode=async b=>{const im=new Image();im.src='data:image/png;base64,'+b;await im.decode();return im;};
   const master=await decode(idle),w=master.width,h=master.height;
   const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
   const ctx=canvas.getContext('2d',{willReadFrequently:true});
   const pixels=im=>{ctx.clearRect(0,0,w,h);ctx.drawImage(im,0,0);return ctx.getImageData(0,0,w,h);};
   const src=pixels(master),result={};
   const poly=list=>{const p=new Path2D();for(const [x,y] of list)p.lineTo(x,y);p.closePath();return p;};
   const mask=list=>{ctx.clearRect(0,0,w,h);ctx.fill(poly(list));return ctx.getImageData(0,0,w,h).data;};
   const face=mask(cut.head),sleeve=mask(cut.sleeve),lock=mask(cut.hair);
   const left=mask(cut.left),right=mask(cut.right);
   const raised=mask(cut.raised),nearLeg=mask(cut.nearLeg),rearLeg=mask(cut.rearLeg),fringe=mask(cut.fringe);
   const features=cut.features.map(([x,y,a,b,r])=>{
     const dx=Math.cos(r),dy=Math.sin(r);
     return (u,v)=>(((u-x)*dx+(v-y)*dy)/a)**2+(((v-y)*dx-(u-x)*dy)/b)**2;
   });
   const wl=pixels(await decode(wings[0])).data,wr=pixels(await decode(wings[1])).data;
   const strand=pixels(await decode(hair)).data;
   function distance([a,b,c,d],x,y){
    return ((y-b)*(c-a)-(x-a)*(d-b))/Math.hypot(c-a,d-b);
   }
   const angel=cut.elbow[0]>400;
   // The inner lining sits behind both moving thighs. Restrict its shape
   // to the dress opening and draw hidden folds at native H09 resolution.
   ctx.clearRect(0,0,w,h);
   const fabric=ctx.createLinearGradient(angel?266:372,0,angel?421:526,0);
   const palette=angel?['#a66f86','#e3b2bb','#a16e7d','#e4b7c1','#9f6b84']:['#573247','#ad7184','#573144','#9e6273','#572d47'];
   palette.forEach((v,i)=>fabric.addColorStop(i/4,v));
   ctx.fillStyle=fabric;
   ctx.fill(poly(angel?[[241,508],[423,484],[416,691],[393,758],[363,733],[349,790],[319,753],[298,802],[267,727]]:
      [[353,500],[554,487],[517,781],[486,745],[467,804],[437,775],[416,801],[385,765],[367,696]]));
   const lining=ctx.getImageData(0,0,w,h).data;
   for(const id of ['wingL','wingR','hair','lining','backLeg','legs','skirt','backUpper','body','head','frontHair','backArm','backHand','eye','backEye','mouth','upper','arm','hand']){
    const dst=ctx.createImageData(w,h);
    let L=w,T=h,R=0,B=0,count=0;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
     const i=4*(y*w+x)+3;if(!src.data[i])continue;
     const far=!!sleeve[i],high=!!(raised[i]&&!far),curl=!!(lock[i]&&strand[i]&&!far&&!high);
     const bang=curl&&fringe[i]&&y>155;
     // The H09 wing masks have a few uncovered tips. Include these
     // contours in the wing cut, never on a separate dress/leg attachment.
     const edgeL=x<(cut.elbow[0]>400?163:153)&&y<709;
     const edgeR=x>(cut.elbow[0]>400?620:647)&&y<693;
     const l=!!((edgeL||left[i]&&wl[i])&&!far&&!curl&&!high),r=!!((edgeR||right[i]&&wr[i])&&!far&&!curl&&!high);
     const elbow=distance(cut.elbow,x,y),wrist=distance(cut.cuff,x,y);
     let keep=false,underpaint=false;
     if(id==='lining')keep=!!lining[i]&&src.data[i]===255;
     else if(id==='wingL')keep=l;
     else if(id==='wingR')keep=r;
     else if(id==='hair')keep=curl&&(!bang||y<198||y>302);
     else if(id==='frontHair')keep=!!bang;
     else if(id==='backHand')keep=high&&(y<cut.wristY+5&&(cut.elbow[0]>400?x>cut.wristX-12:x<cut.wristX+12));
     else if(id==='backArm')keep=high&&y<=cut.wristY+86&&!(y<cut.wristY&&(cut.elbow[0]>400?x>cut.wristX:x<cut.wristX));
     else if(id==='backUpper')keep=high&&y>cut.wristY+66;
     else if(id==='upper')keep=far&&elbow<15;
     else if(id==='arm')keep=far&&elbow>=-16&&wrist<9;
     else if(id==='hand')keep=far&&wrist>=-11;
     else if(!l&&!r&&!curl&&!far&&!high){
      if(face[i]){
       const f=features.findIndex(fn=>fn(x+.5,y+.5)<=1);
       if(id==='head'){keep=true;underpaint=f>=0;}
       else if(f>=0&&id===['eye','backEye','mouth'][f])keep=true;
      }
      // The DEVIL corset lifts relative to the front thigh around
      // win 1.2 s. Carry the upper ruffle below the waist cut.
      if(id==='body')keep=(!face[i]||y>167)&&y<(cut.elbow[0]>400?485:510);
      const feet=y>=(angel?933:922);
      const near=feet?(angel?x>=405:x<414):!!nearLeg[i];
      const rear=feet?!near:!!(rearLeg[i]&&!near);
      if(id==='legs')keep=near;
      if(id==='backLeg')keep=rear;
      if(id==='skirt')keep=y>=377&&(!near&&!rear||y<548);
     }
     // The neighbouring cut overlaps the shoulder and temple inside the
     // original silhouette. These pixels stay underneath the moving locks.
     if(id==='body'&&curl&&y>147&&y<338&&(cut.elbow[0]>400?x<475:x>322))keep=true;
     if(id==='head'&&curl&&y<189&&(cut.elbow[0]>400?x<461:x>327))keep=true;
     if(id==='wingL'&&high&&wl[i]&&x<285&&y>200)keep=true;
     if(id==='wingR'&&high&&wr[i]&&x>551&&y>200)keep=true;
     if(!keep)continue;
     // The eye and lip pixels are on their respective foreground slots.
     // Only underneath their exact footprints add a skin-colour backing.
     dst.data.set(id==='lining'?lining.subarray(i-3,i+1):underpaint?[248,211,202,src.data[i]]:src.data.subarray(i-3,i+1),i-3);count++;
     L=Math.min(L,x);T=Math.min(T,y);R=Math.max(R,x+1);B=Math.max(B,y+1);
    }
    if(!count)throw Error('Empty cut '+id);

    let probe,best=Infinity;
    for(let y=T;y<B;y++)for(let x=L;x<R;x++){
     const d=(x-(L+R)/2)**2+(y-(T+B)/2)**2;
     if(dst.data[(y*w+x)*4+3]>192&&d<best){best=d;probe=[(x+.5)/w,(y+.5)/h];}
    }
    if(!probe)throw Error('Missing solid pixel '+id);
    const cropX=Math.max(0,L-16),cropY=Math.max(0,T-16);
    const bitmap=document.createElement('canvas');
    bitmap.width=Math.min(w,R+16)-cropX;bitmap.height=Math.min(h,B+16)-cropY;
    bitmap.getContext('2d').putImageData(dst,-cropX,-cropY);
    result[id]={probe,box:[L/w,T/h,(R-L)/w,(B-T)/h],count,
      trim:[cropX,cropY,bitmap.width,bitmap.height],png:bitmap.toDataURL().split(',')[1]};
   }
   return result;
  },{idle:read(art.idle),cut:cuts[form],hair:read(originals.hair),wings:[read(originals.wingL),read(originals.wingR)]});
  art.layers=Object.entries(parts).map(([id,{box,count,png,probe,trim}])=>{
   const name='heroine_'+form+'_rig_'+({wingL:'wing_l',wingR:'wing_r',body:'torso'}[id]||id.replace(/[A-Z]/g,c=>'_'+c.toLowerCase()))+'.png';
   const raw=Buffer.from(png,'base64');writeFileSync(dir+'/'+name,raw);
   return {id,box,probe,trim,source:art.idle.source,pivot:originals[id]?.pivot||[box[0]+box[2]/2,box[1]+box[3]/2],
    src:'assets/art/'+name,master:art.idle.sha256,sha256:createHash('sha256').update(raw).digest('hex'),count};
  });
 }
 writeFileSync(dir+'/slots.json',JSON.stringify(spec));
}
