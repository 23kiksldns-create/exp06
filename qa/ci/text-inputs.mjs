// Public runner only attests EXP06 inputs. All reference comparisons are private.
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const [zip,dir]=process.argv.slice(2);
const sha=f=>createHash('sha256').update(readFileSync(f)).digest('hex');
const read=f=>JSON.parse(readFileSync(f));
const inputs=['code/src/runtime/locales-17.js','code/src/app/i18n.js',
  'code/skins/halo-mischief/skin.json','code/skins/mischief-night/skin.json',
  'artifacts/math/fast-mobile-premium/index.json','code/profiles/fast-mobile-premium/math-model.json'];
const hashes=Object.fromEntries(inputs.map(f=>[f,sha(f)]));
const dist='build/spine-restored/';
assert.equal(sha(dist+'lib/runtime/locales-17.js'),hashes[inputs[0]]);
const text=f=>readFileSync(f,'utf8');
assert.equal(text(dist+'i18n.js'),text(inputs[1]).replace(/(['"])\.\.\/runtime\//g,'$1./lib/runtime/'));
const cfg=read(dist+'game-config.json'),skin=read(inputs[2]);
for(const k of ['id','title','terms','vaultName','symbols','modeNames','variantNames'])assert.deepEqual(cfg.skin[k],skin[k]);
assert.deepEqual(cfg.modes.map(m=>m.id),read(inputs[5]).modeOrder);
writeFileSync(join(dir,'text-inputs.json'),JSON.stringify({
  zip:sha(zip),commit:process.env.CI_COMMIT,hashes,pass:true
},null,2)+'\n',{flag:'wx'});
