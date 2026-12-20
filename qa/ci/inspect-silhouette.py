"""Measure opaque islands in captured game frames, retaining native pixel resolution."""
import json,sys,hashlib
from pathlib import Path
from PIL import Image
root=Path(sys.argv[1])
report={'zip':hashlib.sha256((root/'frontend.zip').read_bytes()).hexdigest(),'frames':{}}
details={r['id']:r['details'] for r in json.loads((root/'live.json').read_text())['results'] if 'details' in r}
for f in sorted(root.glob('*-detail-*.png')):
 with Image.open(f) as image:
  alpha=image.getchannel('A')
  box=alpha.getbbox()
  if not box: raise ValueError(f'No rendered actor {f.name}')
  cut=alpha.crop(box)
  image.crop(box).save(root/('native-'+f.name))
  w,h=cut.size
  # Eight-connected alpha >= 32. Neighbouring rows share pixels also diagonally.
  buf=bytearray(cut.point(lambda a:int(a>=32)).tobytes())
  islands=[]
  for i,on in enumerate(buf):
   if not on:continue
   todo=[i];buf[i]=0;count=0;x0=w;y0=h;x1=y1=0
   while todo:
    p=todo.pop();y,x=divmod(p,w)
    count+=1;x0=min(x0,x);y0=min(y0,y);x1=max(x1,x);y1=max(y1,y)
    for row in range(max(0,y-1),min(y+2,h)):
     for q in range(row*w+max(x-1,0),row*w+min(x+2,w)):
      if buf[q]:buf[q]=0;todo.append(q)
   islands.append([count,x0,y0,x1+1,y1+1])
  islands.sort(reverse=True)
  if not islands:raise ValueError(f'No solid pixels {f.name}')
  report['frames'][f.name]=dict(box=box,largest=islands[0],others=islands[1:21],
   componentCount=len(islands),areaOutsideLargest=sum(c[0] for c in islands[1:]),
   time=details[f.stem.split('-detail-')[0]][f.stem.split('-detail-')[1]]['time'])
  print('Silhouette',f.name,w,h,islands[:4])
if not report['frames']:raise ValueError('No captured frame')
(root/'silhouettes.json').write_text(json.dumps(report,indent=2))
