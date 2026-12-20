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
Path('build/sizes.json').write_text(json.dumps({f.name:Image.open(f).size for f in (root/'assets/art').glob('*.webp')}))
