/** Count only candidate interning calls across real clock changes and transforms. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {runEngineGate,hashFile} from '../engine/evidence.ts';
const recordPath=resolve('artifacts/engine-product/N08/animation-state-change-candidate-fu1sx4qb/candidate.json'),record=JSON.parse(readFileSync(recordPath,'utf8'));
for(const [path,digest]of [[record.source,record.sourceSha256],[record.candidate,record.candidateSha256],[record.helper,record.helperSha256]])assert.equal(hashFile(path),digest,path);
const preparedPath=resolve('artifacts/engine-product/N08/input-capture-page-prepared-qjvSRZ/prepared.json'),prepared=JSON.parse(readFileSync(preparedPath,'utf8'));
for(const[path,digest]of Object.entries(prepared.projectHashes))assert.equal(hashFile(path),digest,path);
assert.equal(hashFile(prepared.runtime.path),prepared.runtime.sha256);
const player=Object.keys(prepared.artifactHashes).find(p=>p.endsWith('ai-game-player.exe'));assert.equal(hashFile(player),prepared.artifactHashes[player]);
const font=resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'),out=mkdtempSync(resolve('artifacts/engine-product/N08/animation-state-change-work-')),artifacts=[];
let helper=readFileSync(record.helper,'utf8');assert.equal(helper.split('export function createAnimationStatePool()').length,2);
helper=helper.replace('export function createAnimationStatePool()','function createCorePool()')+`
const counts={calls:0,hits:0,pools:0};
export const animationStatePoolCounts=()=>({...counts});
export function createAnimationStatePool(){counts.pools++;const pool=createCorePool();return{get work(){return pool.work;},clear:()=>pool.clear(),intern<T>(value:T):T{counts.calls++;const result=pool.intern(value);if(result!==value)counts.hits++;return result;}};}
`;
const entry=join(out,'entry.mjs'),bundle=join(out,'bundle.mjs');
writeFileSync(entry,'export {NativeProjectSession} from '+JSON.stringify(resolve('studio/workspace/project-session-service.ts').replaceAll('\\','/'))+';\nexport {animationStatePoolCounts} from '+JSON.stringify(record.helper.replaceAll('\\','/'))+';\n');
const built=await build({entryPoints:[entry],outfile:bundle,bundle:true,platform:'node',format:'esm',packages:'external',metafile:true,logLevel:'silent',plugins:[{name:'state-change-work',setup(b){b.onLoad({filter:/\.ts$/},args=>resolve(args.path)===resolve(record.source)?{contents:readFileSync(record.candidate,'utf8'),loader:'ts',resolveDir:dirname(record.source)}:resolve(args.path)===resolve(record.helper)?{contents:helper,loader:'ts',resolveDir:dirname(record.helper)}:undefined);}}]});
const meta=join(out,'build.json');writeFileSync(meta,JSON.stringify({metafile:built.metafile,helper,record,entrySha256:hashFile(entry),bundleSha256:hashFile(bundle)},null,2));artifacts.push(entry,bundle,meta);
await runEngineGate('N08','engine-product-development/1','animation-state-change-work','REAL_CLOCK_INVALIDATION_WITHOUT_TRANSFORM_ONLY_POOL_WORK',[
 {id:'624ticks-625state-graphs-clock-changes-and-zero-unchanged-state-interns',async run(){
  const {NativeProjectSession,animationStatePoolCounts}=await import(pathToFileURL(bundle).href);
  const session=await NativeProjectSession.open(prepared.project,prepared.runtime.path,{render:true,seed:1801,componentObservation:'presentation-audio2-components/1',compilerBackend:{imageInspectorExecutable:player,uiFontPath:font}});
  let previous,previousCalls=0,unchangedTicks=0,changedValues=0,closed=false;const transitions=[];
  try{for(let tick=0;tick<=624;tick++){
   if(tick){const value=await session.advanceForHost([[]]);assert.equal(value.summary.failure,null);}
   const rows=session.renderSnapshot(1,tick).payload.drawables.filter(d=>d.animation),states=rows.map(d=>d.animation.state),values=new Map(rows.map(d=>[d.id,JSON.stringify(d.animation.state)]));
   assert.equal(rows.length,128);assert.equal(new Set(states).size,new Set(values.values()).size);assert.equal(new Set(states).size,32);
   const count=animationStatePoolCounts(),changed=previous?rows.filter(d=>previous.get(d.id)!==values.get(d.id)).length:128;
   assert.equal(count.calls-previousCalls,changed,'Only changed admitted binding states may invoke the tree pool');
   if(!changed)unchangedTicks++;else{changedValues+=changed;transitions.push({tick,changed,calls:count.calls,hits:count.hits});}
   previous=values;previousCalls=count.calls;
  }}finally{await session.close();closed=true;}
  assert(unchangedTicks>600&&transitions.length>2);assert.equal(animationStatePoolCounts().pools,1);
  return{ticks:624,fullGraphs:625,unchangedTicks,changedValues,transitions,counts:animationStatePoolCounts(),closed,noTransformOnlyInterning:true};
 }},
],[import.meta.filename,recordPath,record.source,record.candidate,record.helper,record.contract,preparedPath,prepared.runtime.path,player,font,...Object.keys(prepared.projectHashes)],()=>artifacts);
