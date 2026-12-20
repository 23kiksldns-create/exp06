// CI-only export. Render each target from curves in device coordinates.
import {createRequire} from 'node:module';
import {writeFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {panorama} from '../../code/scripts/panorama.mjs';
const {chromium}=createRequire(import.meta.url)('playwright');
const browser=await chromium.launch();
const out='build/native';
mkdirSync(out,{recursive:true});
try{
  const page=await browser.newPage({deviceScaleFactor:1});
  for(const [suffix,width,height] of [['landscape_5k',5120,2880],['landscape',2560,1440],['landscape_960',960,540],['portrait',1440,2560],['portrait_960',540,960]]){
    for(const mode of ['base','bonus']){
      const svg=panorama(mode==='bonus',height>width).replace(/width="[0-9]+" height="[0-9]+"/,'width="'+width+'" height="'+height+'" preserveAspectRatio="xMidYMid slice"');
      const name='bg_'+mode+'_'+suffix;
      await page.setViewportSize({width,height});
      await page.setContent('<!doctype html><body style="margin:0">'+svg+'</body>');
      await page.screenshot({path:out+'/'+name+'.png',clip:{x:0,y:0,width,height}});
      execFileSync('python3',['-c',`from PIL import Image
import sys
a=Image.open(sys.argv[1]+'.png')
assert a.size==(int(sys.argv[2]),int(sys.argv[3]))
a.save(sys.argv[1]+'.webp',quality=94,method=4)`,out+'/'+name,String(width),String(height)]);
      console.log('Vector rasterized',name,width,height);
    }
  }
}finally{await browser.close();}
