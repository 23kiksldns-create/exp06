# Reassemble only ordered numeric parts. Read a clean archive, compare book bytes in chunks.
import hashlib,json,zipfile,shutil,sys
from pathlib import Path
src=Path('DELIVERY/FINAL')
out=Path(sys.argv[1])
parts=sorted(src.glob('math.zip.part[0-9][0-9]'))
assert len(parts)==6
target=Path('build/math-recovered.zip')
with target.open('xb') as f:
 for i,part in enumerate(parts):
  assert part.name==f'math.zip.part{i:02}'
  with part.open('rb') as p:shutil.copyfileobj(p,f)
def digest(f):
 with f as d:return hashlib.file_digest(d,'sha256').hexdigest()
sha=digest(target.open('rb'))
assert sha=='9203948148648b4bf949c3627f687ef9031fd1c8896645c2db56997c32e807b2'
with zipfile.ZipFile(target) as z:
 idx=json.loads(z.read('index.json'))
 files=['index.json']+[m[k] for m in idx['modes'] for k in ('events','weights')]
 assert sorted(files)==sorted(z.namelist())
 for rel in files:
  assert digest(z.open(rel))==digest((Path('artifacts/math/fast-mobile-premium')/rel).open('rb')),rel
pair=dict(frontend=digest((out/'frontend.zip').open('rb')),math=sha,parts=len(parts),files=len(files),modes=len(idx['modes']))
(out/'pair.json').write_text(json.dumps(pair))
print(pair)
