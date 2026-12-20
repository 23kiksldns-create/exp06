from pathlib import Path
import runpy,sys,hashlib,zipfile,json
out=Path(sys.argv[1])
root=Path('build/dist-1.8.3')
rels=sorted(f.relative_to(root).as_posix() for f in root.rglob('*') if f.is_file())
assert not any(f.endswith(('.mp4','.webm','.mov','.gif','heroine-mesh.js','heroine-anim.js','splash-scene.js')) for f in rels)
assert sum(f.endswith('.skel') for f in rels)==7
z=out/'frontend.zip'
runpy.run_path('code/scripts/package-release.py')['write_zip'](z,root,rels)
sha=hashlib.sha256(z.read_bytes()).hexdigest()
(out/'SHA256SUMS').write_text(sha+'  frontend.zip\n')
print(sha,z.stat().st_size)
with zipfile.ZipFile(z) as f:
 assert f.testzip() is None
 f.extractall('build/spine-restored')
 for n in rels:assert (root/n).read_bytes()==(Path('build/spine-restored')/n).read_bytes()
 for n in json.load(open('qa/ci/timelines.json')):
  assert f.read('lib/spine/rig/'+n+'.skel')==Path('code/spine/rig/'+n+'.skel').read_bytes()
from PIL import Image
native=json.load(open('build/native/vectors.json'))
slots=json.load(open('build/native/slots.json'))
parts={Path(l['src']).name:l for spec in slots.values() for l in spec['layers']}
lids={Path(l['src']).name:l for spec in slots.values() for l in (spec['blink'],spec['blinkBack'])}
sources={}
def restored(path):
 layer=parts[path.name]
 x,y,w,h=layer['trim']
 assert min(x,y)>=0 and w>0 and h>0 and x+w<=790 and y+h<=1098
 with Image.open(path) as patch:
  assert patch.size==(w,h)
  full=Image.new('RGBA',(790,1098))
  full.paste(patch,(x,y))
  return full
for f in (root/'assets/art').iterdir():
 size=list(Image.open(f).size)
 if f.name in lids:
  assert size==lids[f.name]['source'] and hashlib.sha256(f.read_bytes()).hexdigest()==lids[f.name]['sha256']
  kind='H09 vector eyelids'
 elif f.name in parts:
  layer=parts[f.name]
  assert size==layer["trim"][2:] and hashlib.sha256(f.read_bytes()).hexdigest()==layer['sha256']
  master=Path('assets/owner-final/heroine-h09')/('_'.join(f.stem.split('_')[:2])+'_idle.png')
  assert hashlib.sha256(master.read_bytes()).hexdigest()==layer['master']
  with restored(f) as cut, Image.open(master) as idle:
   assert cut.size==idle.size
   count=0
   face={}
   if layer['id']=='head':
    for feature in ('eye','back_eye','mouth'):
     with restored(f.with_name(f.name.replace('_head.png','_'+feature+'.png'))) as detail:
      for i,pixel in enumerate(detail.convert('RGBA').getdata()):
       if pixel[3]:
        assert i not in face
        face[i]=pixel
   for i,(a,b) in enumerate(zip(cut.convert('RGBA').getdata(),idle.convert('RGBA').getdata())):
    if i in face:
     assert a[3]==b[3] and all(abs(x-y)*a[3]<=255 for x,y in zip(a,(248,211,202,b[3])))
     a=face.pop(i)
    if layer['id']=='lining' and a[3]:
     assert b[3]==255 and i//790 in range(480,810)
     count+=1
     continue
    if a[3]:
     assert a[3]==b[3] and all(abs(x-y)*a[3]<=255 for x,y in zip(a,b)),(f,a,b)
     count+=1
   assert not face and count==layer['count']
  kind='H09 vector lining' if layer['id']=='lining' else 'H09 native crop '+layer['master']
 elif f.name.startswith('heroine_'):
  assert size==[790,1098] and f.read_bytes()==(Path('assets/owner-final/heroine-h09')/f.name).read_bytes()
  kind='H09 native'
 else:
  assert size==native[f.name] and f.read_bytes()==(Path('build/native')/f.name).read_bytes()
  kind='vector'
 sources[f.name]=dict(kind=kind,dimensions=size,sha256=hashlib.sha256(f.read_bytes()).hexdigest())
(out/'sources.json').write_text(json.dumps(sources,indent=2))
Path('build/sizes.json').write_text(json.dumps({k:v['dimensions'] for k,v in sources.items()}))
