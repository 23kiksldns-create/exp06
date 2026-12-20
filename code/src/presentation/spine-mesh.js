// H09 parts in the original idle coordinate system. All motion is from Spine.
import { rasterMinimum } from './density.mjs';
const S = globalThis.spine;
export const MAX_PHYSICAL_HEIGHT=706;
// H09 registration in idle world coordinates, in skeleton units per source
// pixel. Keep the actual Spine attachments, including weighted bind vertices,
// triangle IDs, deform timelines, draw alpha, and slot ownership. The H09 back
// wings belong to the shoulder garment. The head ornaments and bird are separate.
const placements={
 wingL:['body',-104,1130,.38],wingR:['body',32,1130,.38],
 body:['body',-45,1120,.28],legs:['f_leg',120,458,.23],
 head:['head',-104,1725,.12],hair:['b_hair_3',-56,1510,.45],
 upper:['f_forearm',139,1222,1.14],arm:['f_arm',302,650,.67],
 hand:['f_hand',282,356,.65],
 backLeg:['b_leg',-555,45,.19],skirt:['dress',158,611,.28],
 backUpper:['b_forearm',-209,1085,.71],backArm:['b_arm',-541,1100,.73],backHand:['b_hand',-494,1358,1.05],
 frontHair:['f_hair_3',306,1124,.26],
 eye:['f_pupil',-90,1608,.74],backEye:['b_pupil',-241,1555,.7],mouth:['mouth',-160,1478,.67],smile:['mouth',-155,1478,.55],
 blink:['f_eyelid_closed',-109,1642,.32],blinkBack:['b_eyelid_closed',-261,1590,.32]
};
const quad=new Uint16Array([0,1,2,2,3,0]);
function world(s,l){
  const {slot,a,xy,region}=l;
  if(region)a.computeWorldVertices(slot,a.getOffsets(slot.appliedPose),xy,0,2);
  else a.computeWorldVertices(s,slot,0,xy.length,xy,0,2);
}
// Keep only original triangles intersecting the texture's nonempty rectangle.
// The UV test also bounds the Canvas2D fallback, where texture clamping is unavailable.
function textured(uv,tri,box){
  const out=[],pad=.003,[x,y,w,h]=box;
  for(let i=0;i<tri.length;i+=3){
    const a=tri[i]*2,b=tri[i+1]*2,c=tri[i+2]*2;
    if(Math.max(uv[a],uv[b],uv[c])<x-pad||Math.min(uv[a],uv[b],uv[c])>x+w+pad||
       Math.max(uv[a+1],uv[b+1],uv[c+1])<y-pad||Math.min(uv[a+1],uv[b+1],uv[c+1])>y+h+pad)continue;
    out.push(tri[i],tri[i+1],tri[i+2]);
  }
  if(!out.length)throw Error('Empty attachment');
  return new Uint16Array(out);
}
// QA only. Sample a painted pixel inside a rendered Spine triangle.
export function texturePoint({indices,uv,xy},[u,v]){
  for(let i=0;i<indices.length;i+=3){
    const a=indices[i]*2,b=indices[i+1]*2,c=indices[i+2]*2;
    const dx=u-uv[a],dy=v-uv[a+1],bx=uv[b]-uv[a],by=uv[b+1]-uv[a+1],cx=uv[c]-uv[a],cy=uv[c+1]-uv[a+1];
    const det=bx*cy-cx*by;
    if(!det)continue;
    const f=(dx*cy-dy*cx)/det,g=(dy*bx-dx*by)/det;
    if(f<0||g<0||f+g>1)continue;
    return [0,1].map(j=>(1-f-g)*xy[a+j]+f*xy[b+j]+g*xy[c+j]);
  }
  return null;
}
export function bind(s,rig){
  const head=rig.layers.find(l=>l.id==='head').box;
  return [...rig.layers,{...rig.mouths.smile,id:'smile'},{...rig.blink,id:'blink'},{...rig.blinkBack,id:'blinkBack'}].map(({id,box,src,source,probe,crop})=>{
    const [name,cx,cy,units]=placements[id];
    const slot=s.findSlot('character_'+name);
    const a=id==='smile'?s.getAttachment(slot.data.index,'character_mouth_smile'):slot.appliedPose.getAttachment();
    if(!(a instanceof S.MeshAttachment||a instanceof S.RegionAttachment))throw Error('Missing native '+name);
    const region=a instanceof S.RegionAttachment,n=region?8:a.worldVerticesLength;
    const xy=new Float32Array(n),uv=new Float32Array(n),data=new Float32Array(n*2);
    const layer={a,slot,region,xy,uv,data,id,src,source};
    world(s,layer);
    const [x,y,w,h]=box,[W,H]=[790,1098];
    const sign=rig.skeleton.facing===1?-1:1;
    const u=x+w/2,v=y+h/2;
    // Register the painting once. The entire native mesh has a single
    // conversion of units and a single translation around its registration
    // point. No per-vertex adjustments are applied to animated geometry.
    for(let i=0;i<n;i+=2){
      uv[i]=u+sign*(xy[i]-cx)/(units*W);
      uv[i+1]=v-(xy[i+1]-cy)/(units*H);
    }
    const indices=textured(uv,region?quad:a.triangles,box);
    if(crop)for(let i=0;i<uv.length;i+=2){
      uv[i]=(uv[i]-x)/w;uv[i+1]=(uv[i+1]-y)/h;
    }
    if(!crop){
      const left=Math.max(0,Math.floor(x*W)-16),top=Math.max(0,Math.floor(y*H)-16);
      const width=Math.min(W,Math.ceil((x+w)*W)+16)-left,height=Math.min(H,Math.ceil((y+h)*H)+16)-top;
      layer.trim=[left,top,width,height];
      layer.trimUV=uv.map((n,i)=>i%2?(n*H-top)/height:(n*W-left)/width);
    }
    // Register the face details at constant offsets in their own slot
    // bone coordinates. Spine itself transforms those offsets, so they
    // rotate with the face without changing the bind vertices or weights.
    if(['eye','backEye','mouth','smile','blink','blinkBack'].includes(id)){
      const dx=placements.head[1]+sign*(u-head[0]-head[2]/2)*W*2920/H-cx;
      const dy=placements.head[2]-(v-head[1]-head[3]/2)*2920-cy;
      const {a:A,b:B,c:C,d:D}=slot.bone.appliedPose,det=A*D-B*C;
      if(!det)throw Error('singular face registration '+id);
      layer.offset={x:(D*dx-B*dy)/det,y:(A*dy-C*dx)/det,dx,dy};
    }
    return Object.assign(layer,{indices,sign,k:2920/H/units,probe:probe||[u,v],center:crop?[.5,.5]:[u,v],
      ox:(u-.5)*W*2920/H-sign*cx,oy:(.5-v)*2920+460-cy});
  });
}
export function projectLayer(s,l){
  const {a,slot,xy,k,sign,ox,oy}=l,p=slot.appliedPose;
  if(!slot.bone.active||!p.color.a||!p.getAttachment())return 0;
  if(p.getAttachment()!==a){
    if((l.id==='smile'||l.id==='mouth')&&['character_mouth_smile','character_mouth'].includes(p.getAttachment().name))return 0;
    throw Error('Unregistered attachment switch '+slot.data.name+' '+p.getAttachment().name);
  }
  world(s,l);
  const point=texturePoint(l,l.center);
  if(!point)throw Error('Missing registration center '+l.src+' on '+slot.data.name);
  const [x,y]=point;
  let tx=ox+sign*x*(1-k),ty=oy+y*(1-k);
  if(l.offset){
    const q=l.offset,m=slot.bone.appliedPose;
    tx+=sign*(m.a*q.x+m.b*q.y-q.dx);
    ty+=m.c*q.x+m.d*q.y-q.dy;
  }
  for(let i=0;i<xy.length;i+=2){
    xy[i]=tx+sign*k*xy[i];
    xy[i+1]=ty+k*xy[i+1];
  }
  return p.color.a*a.color.a;
}
function shader(gl,program,type,source){
  const sh=gl.createShader(type);gl.shaderSource(sh,source);gl.compileShader(sh);
  if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh));
  gl.attachShader(program,sh);
}
export class Stage {
  constructor(canvas){
    this.canvas=canvas;
    const g=this.gl=canvas.getContext('webgl2',{alpha:true,antialias:false,depth:false,stencil:false});
    if(!g){this.ctx=canvas.getContext('2d');return;}
    const p=g.createProgram();
    shader(g,p,g.VERTEX_SHADER,`#version 300 es
layout(location=0) in vec4 vertex;
out vec2 uv;
uniform vec2 size;
void main(){uv=vertex.zw;gl_Position=vec4((vertex.xy/size*2.-1.)*vec2(1.,-1.),0.,1.);}`);
    shader(g,p,g.FRAGMENT_SHADER,`#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D tex;
uniform float alpha;
void main(){color=alpha*texture(tex,uv);}`);
    g.linkProgram(p);if(!g.getProgramParameter(p,g.LINK_STATUS))throw Error(g.getProgramInfoLog(p));
    g.useProgram(p);g.enable(g.BLEND);g.blendFunc(g.ONE,g.ONE_MINUS_SRC_ALPHA);
    g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
    g.bindBuffer(g.ARRAY_BUFFER,g.createBuffer());g.bindBuffer(g.ELEMENT_ARRAY_BUFFER,g.createBuffer());
    g.enableVertexAttribArray(0);g.vertexAttribPointer(0,4,g.FLOAT,false,0,0);
    this.alpha=g.getUniformLocation(p,'alpha');this.size=g.getUniformLocation(p,'size');
    this.textures=new WeakMap();
  }
  clear(w,h){
    const c=this.canvas,dpr=devicePixelRatio||1,g=this.gl;
    if(c.width!==Math.ceil(w*dpr)||c.height!==Math.ceil(h*dpr)){
      c.width=Math.ceil(w*dpr);c.height=Math.ceil(h*dpr);
    }
    if(!g){this.ctx.setTransform(dpr,0,0,dpr,0,0);this.ctx.clearRect(0,0,w,h);return;}
    g.viewport(0,0,c.width,c.height);g.uniform2f(this.size,w,h);g.clear(g.COLOR_BUFFER_BIT);
  }
  draw(s,layers,images,x,y,h,report){
    for(const layer of layers){
      const {xy,data,id,src,source,uv,indices,slot,a}=layer;
      const image=images.get(src),alpha=projectLayer(s,layer);
      if(!image||!alpha)continue;
      const {bitmap:im,trimmed}=image;
      const gpuUV=trimmed?layer.trimUV:uv;
      for(let j=0;j<xy.length;j+=2){
        data[j*2]=xy[j]=x+xy[j]*h/2920;
        data[j*2+1]=xy[j+1]=y+(460-xy[j+1])*h/2920;
        data[j*2+2]=gpuUV[j];data[j*2+3]=gpuUV[j+1];
      }
      if(report)report(src,xy,rasterMinimum({xy,uv:gpuUV,indices,width:im.width,height:im.height,sourceWidth:trimmed?layer.trim[2]:source[0],sourceHeight:trimmed?layer.trim[3]:source[1],dpr:devicePixelRatio}),{id,uv,indices,alpha,probe:layer.probe,point:texturePoint(layer,layer.probe),slot:slot.data.name,attachment:a.name});
      const g=this.gl;
      if(!g){paintTriangles(this.ctx,im,xy,gpuUV,indices,alpha);continue;}
      if(!this.textures.has(im)){
        const tex=g.createTexture();this.textures.set(im,tex);g.bindTexture(g.TEXTURE_2D,tex);
        g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE);
        g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE);
        g.texImage2D(g.TEXTURE_2D,0,g.RGBA,g.RGBA,g.UNSIGNED_BYTE,im);g.generateMipmap(g.TEXTURE_2D);
      }
      g.bindTexture(g.TEXTURE_2D,this.textures.get(im));g.uniform1f(this.alpha,alpha);
      g.bufferData(g.ARRAY_BUFFER,data,g.STREAM_DRAW);g.bufferData(g.ELEMENT_ARRAY_BUFFER,indices,g.STREAM_DRAW);
      g.drawElements(g.TRIANGLES,indices.length,g.UNSIGNED_SHORT,0);
    }
  }
}
function paintTriangles(c,im,xy,uv,idx,alpha){
  c.globalAlpha=alpha;
  for(let i=0;i<idx.length;i+=3){
    const a=2*idx[i],b=2*idx[i+1],d=2*idx[i+2];
    const ux=(uv[b]-uv[a])*im.width,uy=(uv[b+1]-uv[a+1])*im.height;
    const vx=(uv[d]-uv[a])*im.width,vy=(uv[d+1]-uv[a+1])*im.height,det=ux*vy-vx*uy;
    const x=xy[a],y=xy[a+1],bx=xy[b]-x,by=xy[b+1]-y,dx=xy[d]-x,dy=xy[d+1]-y;
    c.save();c.beginPath();c.moveTo(x,y);c.lineTo(x+bx,y+by);c.lineTo(x+dx,y+dy);c.closePath();c.clip();
    c.transform((bx*vy-dx*uy)/det,(by*vy-dy*uy)/det,(dx*ux-bx*vx)/det,(dy*ux-by*vx)/det,x,y);
    const sx=uv[a]*im.width,sy=uv[a+1]*im.height;
    const left=Math.floor(sx+Math.min(0,ux,vx)),top=Math.floor(sy+Math.min(0,uy,vy));
    const w=Math.ceil(sx+Math.max(0,ux,vx))-left,h=Math.ceil(sy+Math.max(0,uy,vy))-top;
    c.drawImage(im,left,top,w,h,left-sx,top-sy,w,h);c.restore();
  }
}
