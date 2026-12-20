// Two complete independent browser passes in sequence on the same restored ZIP.
// Each invocation launches fresh browser processes and fresh mock sessions.
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
const out=process.argv[2],dist='build/spine-restored';
const sha=path=>createHash('sha256').update(readFileSync(path)).digest('hex');
const fingerprint=()=>createHash('sha256').update(JSON.stringify(readdirSync(dist,{recursive:true,withFileTypes:true})
 .filter(f=>f.isFile()).map(f=>[join(f.parentPath,f.name),sha(join(f.parentPath,f.name))]).sort())).digest('hex');
const zip=join(out,'frontend.zip'),digest=sha(zip),tree=fingerprint();
const report={zip:digest,tree,passes:[],pass:false};
const save=()=>writeFileSync(join(out,'clean.json'),JSON.stringify(report,null,2));
for(let n=1;n<=2;n++){
 const dir=join(out,'pass-'+n);mkdirSync(dir);
 const result={start:new Date().toISOString(),zip:sha(zip),tree:fingerprint(),tests:[]};
 if(result.zip!==digest||result.tree!==tree)throw Error('different input');
 report.passes.push(result);save();
 function check(name,cmd,argv,files=[]){
  const child=spawnSync(cmd,argv,{stdio:'inherit',env:{...process.env,EXP06_REPORTS:dir}});
  const metrics={};
  function failed(obj){return !!obj&&typeof obj==='object'&&(obj.pass===false||Object.values(obj).some(failed));}
  for(const file of files){
   try{const data=JSON.parse(readFileSync(join(dir,file)));metrics[file]=data.pass===true&&!failed(data);}
   catch{metrics[file]=false;}
  }
  result.tests.push({name,status:child.status,metrics,pass:child.status===0&&Object.values(metrics).every(Boolean)});save();
 }
 check('unit','npm',['--prefix','code','test']);
 // Private corpus stays out of the public job. A clean browser pair alone
 // cannot certify originality. Join by ZIP and audited input hashes privately.
 report.privateOriginality={required:true,zip:digest,status:'REQUIRES_PRIVATE_AUDIT'};
 check('originality-inputs','node',['qa/ci/text-inputs.mjs',zip,dir],['text-inputs.json']);
 check('curves','node',['qa/ci/spine-proof.mjs',dir]);
 check('mesh','node',['qa/ci/mesh-sweep.mjs',dir],['sweep.json']);
 for(const engine of ['chromium','webkit']){
  const file=engine+'.json';
  check('motion-'+engine,'node',['qa/ci/spine-live.mjs','--dist',dist,'--engine',engine,'--out',join(dir,file)],[file]);
  const smoke='rounds-'+file;
  check('money-'+engine,'node',['qa/ci/smoke.mjs','--dist',dist,'--engine',engine,'--rounds','20','--out',join(dir,smoke)],[smoke]);
 }
 for(const [name,extra] of [['hostile-network',[]],['occlusion',[]],['webkit-edges',['--sheet',join(dir,'edges.png')]]]){
  const file=name+'.json';
  check(name,'node',['qa/'+name+'.mjs','--dist',dist,'--out',join(dir,file),...extra],[file]);
 }
 check('no-video','node',['qa/no-video-audit.mjs','--zip',zip,'--out',join(dir,'no-video.json')],['no-video.json']);
 check('performance','node',['code/scripts/qa-v2-suite.mjs',dist],['optimization-v2.json','perf-v2.json','splash-v2.json']);
 const audio=JSON.parse(readFileSync('qa/AUDIO-CHECK.json'));
 const loops=audio.loops||[],sfx=audio.sfx||[],key=sfx.filter(x=>x.keyEvent);
 result.tests.push({name:'audio',pass:loops.length>=12&&loops.every(l=>l.lufs>=-19&&l.lufs<=-17&&l.seam?.seamDiff<=2*l.seam?.interiorP999)&&
   [...loops,...sfx].every(x=>x.truePeakDbtp<=-1)&&key.length>=10&&key.every(x=>Math.abs(x.deltaLuVsMusic)<=6)});
 result.end=new Date().toISOString();
 result.pass=sha(zip)===digest&&fingerprint()===tree&&result.tests.every(t=>t.pass);
 save();console.log('Clean pass',n,digest,result.pass,result.tests.filter(t=>!t.pass).map(t=>t.name));
 if(!result.pass)break;
}
report.pass=report.passes.length===2&&report.passes.every(p=>p.pass);
save();if(!report.pass)process.exitCode=1;
