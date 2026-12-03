/** Full native actor path parity and timing for a cache-free scalar serializer. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-ACTOR-SCALAR-REVISION.json');
const spec=JSON.parse(readFileSync(contract,'utf8'));
for(const row of spec.sources){assert.equal(hashFile(row.path),row.sha256);assert.equal(hashFile(row.snapshot),row.sha256);}
assert.equal(hashFile(spec.candidate),spec.candidateSha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/actor-scalar-revision-check-')),products=[],dependencies=new Set();
for(const[name,path]of [['before',spec.sources[0].snapshot],['candidate',spec.candidate]]){
 const bundle=join(out,name+'.mjs');
 const result=await build({stdin:{contents:readFileSync(spec.sources[1].snapshot,'utf8'),loader:'ts',resolveDir:dirname(spec.sources[1].path)},outfile:bundle,bundle:true,platform:'node',format:'esm',packages:'external',metafile:true,logLevel:'silent',plugins:[{name:'shared-private-admission',setup(api){
  api.onResolve({filter:/native-runtime-publication\.ts$/},()=>({path:pathToFileURL(resolve('studio/workspace/native-runtime-publication.ts')).href,external:true}));
  api.onLoad({filter:/selected-animation-actors\.ts$/},()=>({contents:readFileSync(path,'utf8'),loader:'ts',resolveDir:dirname(spec.sources[0].path)}));
 }}]});
 const meta=join(out,name+'-meta.json');writeFileSync(meta,JSON.stringify(result.metafile));products.push(bundle,meta);
 for(const p of Object.keys(result.metafile.inputs))if(p!=='<stdin>')dependencies.add(resolve(p));
}
const source=resolve('scripts/engine-product/check-actor-control-reuse.mjs');let code=readFileSync(source,'utf8');const edits=[];
const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};
replace("'docs/development/contracts/N08-PRIVATE-ACTOR-CONTROL-REUSE.json'",JSON.stringify(contract));
replace("import {StudioAnimationControlCache} from '../../studio/electron/renderer/studio-animation-control-cache.ts';",
 `import {StudioAnimationControlCache} from ${JSON.stringify(pathToFileURL(join(out,'candidate.mjs')).href)};\nimport {StudioAnimationControlCache as BeforeCache} from ${JSON.stringify(pathToFileURL(join(out,'before.mjs')).href)};`);
replace("'actor-control-reuse','PRIVATE_CONTROL_WORK_AND_CURRENT_NATIVE_PARITY_NOT_INPUT_QUALIFICATION'","'actor-scalar-revision','NO_CACHE_SCALAR_REVISION_COMPLETE_NATIVE_PARITY_AND_CPU_FILTER'");
replace('const inputs=[import.meta.filename,','const inputs=[import.meta.filename,'+[import.meta.filename,source,spec.candidate,...products,...dependencies].map(p=>JSON.stringify(p)).join(',')+',');
const extra=String.raw`
 {id:'scalar-escapes-exotic-fields-and-prototype-hooks-parity',run(){
  const base=captured.filter(r=>r.animation?.schemaVersion==='1.9.0'),before=new BeforeCache(),after=new StudioAnimationControlCache();
  const edits=[r=>r[0].asset.id='quote" newline\n slash\\ 中文',r=>r[0].asset.id=undefined,
    r=>r[0].asset.id=null,r=>r[0].asset.id=NaN,r=>r[0].asset.id=-0,r=>r[0].asset.id=1n,
    r=>r[0].asset.id={z:2,a:1},r=>r[0].asset.id={toJSON(){return{z:2,a:1};}},
    r=>r[0].asset.id=Symbol('id'),r=>r[0].asset.id=()=>1,r=>r[0].asset.derivedHash='x',r=>r.reverse()];
  for(const edit of edits){const rows=structuredClone(base);edit(rows);
    assert.deepEqual(attempt(()=>after.actors(rows,[0,2,-40],137,'generation')),attempt(()=>before.actors(rows,[0,2,-40],137,'generation')));}
  const descriptor=Object.getOwnPropertyDescriptor(Array.prototype,'toJSON');
  try{
    Object.defineProperty(Array.prototype,'toJSON',{configurable:true,value:function(){return this.length===4&&this.every(x=>typeof x==='string')?{z:this[3],a:this[0]}:this;}});
    assert.deepEqual(after.actors(base,[0,2,-40],138,'generation'),before.actors(base,[0,2,-40],138,'generation'));
  }finally{if(descriptor)Object.defineProperty(Array.prototype,'toJSON',descriptor);else delete Array.prototype.toJSON;}
  const objectDescriptor=Object.getOwnPropertyDescriptor(Object.prototype,'toJSON');
  try{
    Object.defineProperty(Object.prototype,'toJSON',{configurable:true,value:function(){return Array.isArray(this)&&this.length===4&&this.every(x=>typeof x==='string')?{z:this[3],a:this[0]}:this;}});
    assert.deepEqual(after.actors(base,[0,2,-40],139,'generation'),before.actors(base,[0,2,-40],139,'generation'));
  }finally{if(objectDescriptor)Object.defineProperty(Object.prototype,'toJSON',objectDescriptor);else delete Object.prototype.toJSON;}
  return{fieldCases:edits.length,prototypeHooks:2,originalErrorsAndSerializationPreserved:true};
 }},
 {id:'complete-actor-preparation-alternating-cpu-filter',run(){
  const before=new BeforeCache(),after=new StudioAnimationControlCache();
  const invoke=(cache,n)=>{let sum=0;for(let i=0;i<n;i++){const actors=cache.actors(captured,[i%7,2,-40],i,'bench');sum+=actors.length+actors[0].revision.length;}return sum;};
  for(let i=0;i<5;i++)assert.equal(invoke(before,100),invoke(after,100));
  const pairs=[];for(let i=0;i<40;i++){
    const run=cache=>{const start=performance.now(),sum=invoke(cache,200);return{ms:performance.now()-start,sum};};
    let a,b;if(i%2){b=run(after);a=run(before);}else{a=run(before);b=run(after);}assert.equal(a.sum,b.sum);pairs.push({beforeMs:a.ms,afterMs:b.ms});
  }
  const median=values=>{const a=values.toSorted((a,b)=>a-b);return(a[19]+a[20])/2;};
  const beforeMs=median(pairs.map(p=>p.beforeMs)),afterMs=median(pairs.map(p=>p.afterMs)),reduction=1-afterMs/beforeMs;
  const result={pairs,beforeMs,afterMs,reduction,work:after.report(),productionChanged:false,decision:reduction>=.10?'ELIGIBLE_FOR_ORDINARY_TRIAL':'REJECT_LOCAL_BENEFIT_NOT_ESTABLISHED'};
  const p=join(out,'scalar-revision-cpu.json');writeFileSync(p,JSON.stringify(result,null,2));files.push(p);return result;
 }},
`;
replace('],inputs,()=>files);',extra+'\n],inputs,()=>files);');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const generated=join(out,'check.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
