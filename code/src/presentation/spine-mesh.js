// H09 parts in the original idle coordinate system. All motion is from Spine.
import { rasterMinimum } from './density.mjs';
const S = globalThis.spine;
export const MAX_PHYSICAL_HEIGHT=706;
const slots = {wingL:'b_headwing_1',wingR:'b_headwing_2',body:'body',legs:'f_leg',
  arm:'f_arm',armNear:'b_arm',hair:'b_hair_3',blink:'f_eyelid_closed'};
const clamp = x => Math.min(1,Math.max(0,x));
const split = (a,b,t) => [[a,1-t],[b,t]];
function weights(id,x,y,rig,pivot) {
  const B='body4',H='body21',P='body2';
  // H09 has one continuous dress to y=.60. Spread the spine influence over
  // the full cloth, including the side panels, and lock the hem to the pelvis.
  const neck=clamp((.365-y)/.21),hip=clamp((y-.365)/.218);
  const base=[[B,1-hip-neck],[H,neck],[P,hip]];
  if(id==='legs')return split(P,'f_leg2',clamp((y-.606)/.31)*.28);
  if(id==='wingL'||id==='wingR'){
    const left=id==='wingL',root=pivot;
    return split(B,left?'b_headwing_1':'b_headwing_5',.25*clamp(Math.abs(x-root[0])/.28));
  }
  if(id==='hair')return split(H,'b_hair_15',.44*clamp((y-.10)/.30));
  if(id==='armNear')return split(B,'body8',.22*clamp(Math.hypot(x-rig.skeleton.shoulderNear[0],y-.215)/.16));
  // The long sleeve overlaps the hip but is sewn to the shoulder. It
  // must never inherit the pelvis or neck weights from the corset.
  if(id==='arm')return split(B,'f_forearm2',.08+.16*clamp((y-.20)/.32));
  return base;
}
export function bind(s,rig){
  return [...rig.layers,{...rig.blink,id:'blink'}].map(({id,box,src,source,pivot})=>{
    const slot=s.findSlot('character_'+slots[id]),a=new S.MeshAttachment(slot.data.name,null);
    const [x0,y0,w,h]=box,cols=Math.ceil(w*16),rows=Math.ceil(h*27);
    const uv=[],idx=[],bones=[],vertices=[];
    for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
      const u=i/cols,v=j/rows,x=x0+w*u,y=y0+h*v;
      const X=(x-.5)*2100,Y=(.5-y)*2920+460;
      const links=weights(id,x,y,rig,pivot).filter(([,w])=>w>0);
      bones.push(links.length);
      for(const [name,weight] of links){
        const bone=s.findBone('character_'+name),p=bone.appliedPose;
        const dx=X-p.worldX,dy=Y-p.worldY,d=p.a*p.d-p.c*p.b;
        bones.push(bone.data.index);
        vertices.push((dx*p.d-dy*p.b)/d,(dy*p.a-dx*p.c)/d,weight);
      }
      uv.push(x,y);
      const k=j*(cols+1)+i;
      if(j<rows&&i<cols)idx.push(k,k+1,k+cols+1,k+1,k+cols+2,k+cols+1);
    }
    a.bones=bones;a.vertices=new Float32Array(vertices);a.worldVerticesLength=uv.length;
    a.triangles=new Uint16Array(idx);a.regionUVs=new Float32Array(uv);a.path=src;
    return {id,a,slot,src,source,xy:new Float32Array(uv.length),data:new Float32Array(uv.length*2)};
  });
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
    for(const {a,xy,data,slot,id,src,source} of layers){
      const im=images.get(src),alpha=slot.appliedPose.color.a;
      if(!im||alpha<.001||!slot.bone.active||id==='blink'&&!slot.appliedPose.getAttachment())continue;
      a.computeWorldVertices(s,slot,0,xy.length,xy,0,2);
      const uv=a.regionUVs,indices=a.triangles;
      for(let j=0;j<xy.length;j+=2){
        data[j*2]=xy[j]=x+xy[j]*h/2920;
        data[j*2+1]=xy[j+1]=y+(460-xy[j+1])*h/2920;
        data[j*2+2]=uv[j];data[j*2+3]=uv[j+1];
      }
      if(report)report(src,xy,rasterMinimum({xy,uv,indices,width:im.naturalWidth,height:im.naturalHeight,sourceWidth:source[0],sourceHeight:source[1],dpr:devicePixelRatio}),{id,uv,indices,alpha});
      const g=this.gl;
      if(!g){paintTriangles(this.ctx,im,xy,uv,indices,alpha);continue;}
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
