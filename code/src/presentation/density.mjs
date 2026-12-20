// CPU diagnostic for an already transformed, visible textured triangle list.
// xy in final CSS pixels. uv normalized to the whole *actual* texture, not the
// untrimmed sprite, unless width and height refer to the useful sprite region.
// The caller supplies real geometry for each frame and each sampled display mode.
export function rasterMinimum({xy,uv,indices,width,height,dpr,sourceWidth,sourceHeight}) {
  if(!(Number.isFinite(dpr)&&dpr>0) || ![width,height].every(x=>Number.isSafeInteger(x)&&x>0))throw Error('texture dimensions or DPR');
  if(!xy?.length||xy.length%2||xy.length!==uv?.length||!indices?.length||indices.length%3)throw Error('mesh dimensions');
  if((sourceWidth==null)!==(sourceHeight==null))throw Error('missing source dimension');
  if(sourceWidth!=null&&![sourceWidth,sourceHeight].every(n=>Number.isSafeInteger(n)&&n>0))throw Error('original dimensions');
  if(sourceWidth!=null&&(width>sourceWidth||height>sourceHeight))throw Error('texture exceeds native crop');
  let peak=0,worst=null,visible=0;
  for(let i=0;i<indices.length;i+=3) {
    const ia=indices[i],ib=indices[i+1],ic=indices[i+2];
    for(const n of [ia,ib,ic])if(!Number.isInteger(n)||n<0||2*n+1>=xy.length)throw Error('mesh index');
    const a=ia*2,b=ib*2,c=ic*2;
    const u=(uv[b]-uv[a])*width,v=(uv[c]-uv[a])*width,p=(uv[b+1]-uv[a+1])*height,q=(uv[c+1]-uv[a+1])*height;
    const x=(xy[b]-xy[a])*dpr,y=(xy[c]-xy[a])*dpr,r=(xy[b+1]-xy[a+1])*dpr,s=(xy[c+1]-xy[a+1])*dpr;
    if(![x,y,r,s,u,v,p,q].every(Number.isFinite))throw Error('non-finite mesh');
    if(x*s===y*r)continue;
    const det=u*q-v*p;
    if(!det)throw Error('visible triangle with degenerate UV');
    visible++;
    const A=(x*q-y*p)/det,B=(-x*v+y*u)/det,C=(r*q-s*p)/det,D=(-r*v+s*u)/det;
    const sigma=(Math.hypot(A+D,C-B)+Math.hypot(A-D,B+C))/2;
    if(!Number.isFinite(sigma)||sigma===0)throw Error('non-finite derivative');
    if(sigma>peak){peak=sigma;worst=i/3}
  }
  if(!visible)throw Error('no visible triangle');
  return {density:1/peak,peak,triangle:worst,visible,nativeChecked:sourceWidth!=null};
}
