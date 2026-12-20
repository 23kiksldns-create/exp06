// Test the centre of every nontransparent original pixel against exactly
// the triangle list submitted to the GPU (including semi-transparent edges).
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
export function coverage(layers,root,contours){
  const forms={},parts=[];
  const alpha=(src,trim)=>execFileSync('python3',['-c',
    'from PIL import Image;import sys;a=Image.open(sys.argv[1]).getchannel("A");p=Image.new("L",(790,1098)) if len(sys.argv)>2 else a;p.paste(a,tuple(map(int,sys.argv[2:4]))) if p is not a else None;sys.stdout.buffer.write(p.tobytes())',join(root,src),...(trim||[]).map(String)]);
  for(const {src,id,trim,indices,uv,source:[w,h]} of layers){
    const mask=alpha(src,trim),inside=new Uint8Array(mask.length),outline=[];
    const visible=new Set();
    const master=src.split('_rig_')[0]+'_idle.png';
    const merged=forms[master]??=new Uint8Array(mask.length);
    for(let i=0;i<indices.length;i+=3){
      const a=indices[i]*2,b=indices[i+1]*2,c=indices[i+2]*2;
      const X=uv[a]*w,Y=uv[a+1]*h,bx=uv[b]*w-X,by=uv[b+1]*h-Y,cx=uv[c]*w-X,cy=uv[c+1]*h-Y;
      const det=bx*cy-cx*by;
      if(!det)continue;
      const l=Math.max(0,Math.floor(X+Math.min(0,bx,cx))),r=Math.min(w,Math.ceil(X+Math.max(0,bx,cx)));
      const t=Math.max(0,Math.floor(Y+Math.min(0,by,cy))),d=Math.min(h,Math.ceil(Y+Math.max(0,by,cy)));
      for(let y=t;y<d;y++)for(let x=l;x<r;x++){
        const dx=x+.5-X,dy=y+.5-Y,f=(dx*cy-dy*cx)/det,g=(dy*bx-dx*by)/det;
        if(f>=-1e-8&&g>=-1e-8&&f+g<=1.00000001){
          const q=y*w+x;
          if(mask[q]){
            visible.add(a);visible.add(b);visible.add(c);
            if(!inside[q]&&(!mask[q-w]||!mask[q+w]||!mask[q-1]||!mask[q+1]))outline.push([a,b,c,1-f-g,f,g]);
          }
          inside[q]=1;
        }
      }
    }
    let painted=0,lost=0,first;
    for(let i=0;i<mask.length;i++)if(mask[i]){
      painted++;
      if(!inside[i]){lost++;first??=[i%w,Math.floor(i/w)];}
      else if(id!=='lining'&&id!=='smile'&&!id.startsWith('blink'))merged[i]=1;
    }
    contours.set(src,{visible:[...visible],outline,mask});
    parts.push({src,painted,lost,first,vertices:visible.size,outline:outline.length});
  }
  for(const [src,merged] of Object.entries(forms)){
    const mask=alpha(src);let painted=0,lost=0;
    for(let i=0;i<mask.length;i++)if(mask[i]){painted++;if(!merged[i])lost++;}
    parts.push({src,painted,lost});
  }
  return parts;
}
