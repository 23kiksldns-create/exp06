"""Read canonical PNG layer extents and verify owner hashes. No pixel conversion."""
import hashlib,json
from pathlib import Path
from PIL import Image
root=Path(__file__).resolve().parents[2]
src=root/'assets/owner-final/heroine-h09'
out=root/'build/native'
out.mkdir(parents=True,exist_ok=True)
forms=json.loads((src/'h09-canonical-rig-provenance.json').read_text())['forms']
art={}
for form,spec in forms.items():
    w,h=spec['meta']['canvas']
    layers=[]
    art[form]=dict(layers=layers)
    def region(file,expected=None):
        p=root/file
        digest=hashlib.sha256(p.read_bytes()).hexdigest()
        if expected:assert digest==expected,p
        with Image.open(p) as im:
            assert im.size==(w,h),p
            x,y,r,b=im.getchannel('A').getbbox()
            # Preserve a two-pixel transparent gutter within the native canvas.
            x=max(0,x-2);y=max(0,y-2);r=min(w,r+2);b=min(h,b+2)
            return dict(src='assets/art/'+p.name,box=[x/w,y/h,(r-x)/w,(b-y)/h],
                        source=[w,h],sha256=digest)
    art[form]['idle']=region(spec['masterIdle'],spec['masterIdleSha256'])
    for key in ('wingL','wingR','legs','body','hair','arm'):
        layer=spec['layers'][key]
        x,y=spec['meta']['pivots'][key]
        layers.append(dict(id=key,pivot=[x/w,y/h],**region(layer['file'],layer['sha256'])))
    smile=src/f'heroine_{form}_rig_mouth_smile.png'
    expected={'angel':'c54ccb8abbe1f9bd8802f2c12095e686b6c51bc607333cf910779418a471571d',
              'devil':'2d6558c7bf5ff7ee4df0560e40cdfc1e56c085f84890c704b8958a31305f8fe4'}
    art[form]['smile']=region(str(smile.relative_to(root)),expected[form])
    (out/smile.name).write_bytes(smile.read_bytes())
    art[form]['blink']=region(str((src/f'heroine_{form}_rig_face_blink.png').relative_to(root)))
(out/'h09.json').write_text(json.dumps(art))
print('Native H09',[(k,[(l['id'],[round(x,3) for x in l['box']]) for l in v['layers']]) for k,v in art.items()])
