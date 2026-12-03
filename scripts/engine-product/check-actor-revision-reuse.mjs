import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-ACTOR-REVISION-REUSE.json');
const spec=JSON.parse(readFileSync(contract,'utf8'));
for(const row of spec.sources)assert.equal(hashFile(row.snapshot),row.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/actor-revision-check-'));
const oldCache=join(out,'old-cache.mjs');
await build({stdin:{contents:readFileSync(spec.sources[1].snapshot,'utf8'),loader:'ts',resolveDir:dirname(spec.sources[1].path)},outfile:oldCache,bundle:true,format:'esm',platform:'node',packages:'external',logLevel:'silent',plugins:[{name:'frozen-shared-ownership',setup(api){
  api.onResolve({filter:/native-runtime-publication\.ts$/},()=>({path:pathToFileURL(resolve('studio/workspace/native-runtime-publication.ts')).href,external:true}));
  api.onLoad({filter:/selected-animation-actors\.ts$/},()=>({contents:readFileSync(spec.sources[0].snapshot,'utf8'),loader:'ts',resolveDir:dirname(spec.sources[0].path)}));
}}]});
const source=resolve('scripts/engine-product/check-actor-control-reuse.mjs');let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace('let captured;',`const {StudioAnimationControlCache:BeforeCache}=await import(${JSON.stringify(pathToFileURL(oldCache).href)});let captured;`);
replace("'actor-control-reuse','PRIVATE_CONTROL_WORK_AND_CURRENT_NATIVE_PARITY_NOT_INPUT_QUALIFICATION'","'actor-revision-reuse','CURRENT_NATIVE_REVISION_PARITY_BOUNDS_AND_PAIRED_CPU_FILTER'");
replace('const inputs=[import.meta.filename,', 'const inputs=[import.meta.filename,'+[import.meta.filename,contract,source,oldCache,...spec.sources.map(r=>r.snapshot)].map(p=>JSON.stringify(p)).join(',')+',');
const added=String.raw`
 {id:'revision-scalar-invalidation-shared-capacity-and-generic-fallback',run(){
  const base=captured.filter(r=>r.animation?.schemaVersion==='1.9.0'),cache=new StudioAnimationControlCache();
  const privateBase=own(structuredClone(base));cache.actors(privateBase,[0,0,0],1,'one');
  const first=cache.report();cache.actors(privateBase,[20,40,60],2,'one');assert.equal(cache.report().revisionReused,first.revisionReused+32);
  const variants=[r=>r.reverse(),r=>r[0].asset.projectPath+='x',r=>r[0].asset.id+='x',r=>r[0].asset.sourceHash='changed',r=>r[0].asset.derivedHash='changed',r=>r[0].animation.skinId+='x',r=>r.splice(0,1),r=>r[0].visible=false,
    r=>r[0].asset.id={a:1},r=>r[0].asset.id=undefined,r=>r[0].asset.id=1n];
  for(const edit of variants){const rows=structuredClone(base);edit(rows);own(rows);
    assert.deepEqual(attempt(()=>cache.actors(rows,[0,1,2],3,'two')),attempt(()=>original(rows,[0,1,2],3,'two')));}
  const generic=structuredClone(base);cache.actors(generic,[0,0,0],4,'g');const before=cache.report().revisionReused;
  generic[0].asset.projectPath+='mutable';assert.deepEqual(cache.actors(generic,[0,0,0],5,'g'),original(generic,[0,0,0],5,'g'));assert.equal(cache.report().revisionReused,before);
  const large=structuredClone(base);large[0].asset.id='x'.repeat(3*1024*1024);own(large);
  assert.deepEqual(cache.actors(large,[0,0,0],6,'large'),original(large,[0,0,0],6,'large'));assert(cache.report().retainedBytesEstimate<=4*1024*1024);
  cache.actors([],[],7,'large');assert.equal(cache.report().revisionEntries,0);assert.equal(cache.report().retainedBytesEstimate,0);
  cache.actors(privateBase,[0,0,0],8,'one');cache.clear();assert.equal(cache.report().revisionEntries,0);assert.equal(cache.report().retainedBytesEstimate,0);
  return{variants:variants.length,actualPrivateHit:true,genericAlwaysCanonical:true,shared4MiBBudget:true,emptyAndClearRetire:true};
 }},
 {id:'complete-actor-preparation-alternating-cpu-filter',run(){
  const before=new BeforeCache(),after=new StudioAnimationControlCache();const rows=captured;
  const invoke=(cache,n)=>{let check=0;for(let i=0;i<n;i++){
    const values=cache.actors(rows,[i%7,2,-40],i,'bench');check+=values.length+values[0].revision.length;
  }return check;};
  for(let i=0;i<5;i++){assert.equal(invoke(before,100),invoke(after,100));}
  const pairs=[];
  for(let i=0;i<40;i++){
    const run=cache=>{const begin=performance.now(),check=invoke(cache,200);return{ms:performance.now()-begin,check};};
    let a,b;if(i%2){b=run(after);a=run(before);}else{a=run(before);b=run(after);}assert.equal(a.check,b.check);pairs.push({beforeMs:a.ms,afterMs:b.ms});
  }
  const median=a=>{a.sort((a,b)=>a-b);return(a[19]+a[20])/2;};
  const beforeMs=median(pairs.map(p=>p.beforeMs)),afterMs=median(pairs.map(p=>p.afterMs));
  const result={pairs,beforeMs,afterMs,improvement:1-afterMs/beforeMs,work:after.report(),qualification:'NOT_RUN',scope:'Complete actor preparation on captured current native private1198drawable fixture; not frame or input performance.'};
  const p=join(out,'revision-cpu.json');writeFileSync(p,JSON.stringify(result,null,2));files.push(p);
  assert(result.improvement>=.10,'ACTOR_REVISION_CPU_FILTER:'+result.improvement);return result;
 }},
`;
replace('],inputs,()=>files);',added+'\n],inputs,()=>files);');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const generated=join(out,'check.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
