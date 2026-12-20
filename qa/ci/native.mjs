// CI export from vector paths. Each resolution has its own rasterization.
import {createRequire} from 'node:module';
import {writeFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {panorama} from '../../code/scripts/panorama.mjs';
import {crest} from '../../code/scripts/crest.mjs';
import {makeFrameSvg,makeChestClosedSvg,makeChestOpenSvg,makeParallaxSvg,SYMBOL_SVGS} from '../../code/scripts/build-v2-vector-art.mjs';
import {cutH09} from '../../code/scripts/h09-slots.mjs';
const {chromium}=createRequire(import.meta.url)('playwright');
const browser=await chromium.launch();
const out='build/native',sources={};
mkdirSync(out,{recursive:true});
try{
  const page=await browser.newPage({deviceScaleFactor:1});
  await cutH09(page,out);
  async function draw(name,source,width,height,q=92){
    if(/<image|data:image/i.test(source))throw Error('embedded raster '+name);
    const svg=source.replace(/<\?xml[^>]*\?>/,'').replace('<svg ','<svg style="display:block;width:100%;height:100%" ');
    await page.setViewportSize({width,height});
    await page.setContent('<!doctype html><body style="margin:0;width:100vw;height:100vh;overflow:hidden">'+svg+'</body>');
    await page.screenshot({path:out+'/'+name+'.png',omitBackground:true,clip:{x:0,y:0,width,height}});
    execFileSync('python3',['-c',`from PIL import Image
import sys
a=Image.open(sys.argv[1]+'.png')
assert a.size==(int(sys.argv[2]),int(sys.argv[3]))
a.save(sys.argv[1]+'.webp',quality=int(sys.argv[4]),method=4)`,out+'/'+name,String(width),String(height),String(q)]);
    sources[name+'.webp']=[width,height];
  }
  for(const [suffix,w,h] of [['landscape_5k',5120,2880],['landscape',2560,1440],['landscape_960',960,540],['portrait',1440,2560],['portrait_960',540,960]]){
    for(const mode of ['base','bonus'])await draw('bg_'+mode+'_'+suffix,panorama(mode==='bonus',h>w).replace('<svg ','<svg preserveAspectRatio="xMidYMid slice" '),w,h,94);
  }
  for(const mode of ['base','bonus'])for(const depth of ['mid','fore']){
    const svg=makeParallaxSvg(mode,depth),name='bg_'+mode+'_parallax_'+depth;
    await draw(name,svg,5480,3082,84);await draw(name+'_hd',svg,3200,1800,84);
  }
  await draw('frame',makeFrameSvg(),2480,2986);
  for(const [name,fn] of Object.entries(SYMBOL_SVGS))await draw(name,fn(),768,768);
  await draw('chest_closed',makeChestClosedSvg(),640,492);
  await draw('chest_open',makeChestOpenSvg(),600,640);
  await draw('logo_crest',crest('logo'),1520,764);
  await draw('bonus_plaque_crest',crest('bonus'),4096,2410);
  await draw('win_emblem_crest',crest('big'),2688,1693);
  await draw('win_emblem_mega',crest('mega'),2688,1693);
  writeFileSync(out+'/vectors.json',JSON.stringify(sources));
}finally{await browser.close();}
