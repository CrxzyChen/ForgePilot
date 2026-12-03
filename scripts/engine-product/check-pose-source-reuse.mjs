/** Real current SDK mixed runtime parity against a frozen pre-change binary. */
import assert from 'node:assert/strict';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {dirname,join,relative,resolve} from 'node:path';
import {build} from 'esbuild';
import {NativeRuntimeClient} from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {hashFile} from '../engine/evidence.ts';
import {rustInputs} from '../r10/architecture-rust-regression.ts';
const baseline=process.argv[2]==='--baseline';
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const contract=resolve('docs/development/contracts/N08-POSE-SOURCE-REUSE.json');
const preparedPath=resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-TqL4Ji/prepared.json'),prepared=read(preparedPath);
const frozen=baseline?undefined:read(process.argv[2]);
const buildPath=baseline?undefined:resolve(process.argv[3]),receipt=buildPath?read(buildPath):undefined;
if(receipt){assert.equal(receipt.status,'PASS');assert.deepEqual(receipt.changedInputs,[]);for(const[p,h]of Object.entries(receipt.hashes))assert.equal(hashFile(p),h,p);}
const runtime=baseline?prepared.runtime.path:Object.keys(receipt.binaries).find(p=>p.endsWith('game-runtime.exe'));
assert(runtime);assert.equal(hashFile(runtime),baseline?prepared.runtime.sha256:receipt.binaries[runtime]);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/pose-source-'+(baseline?'before-':'after-'))),root=join(out,'project'),bindings={};
function bind(p,h=hashFile(p)){assert.equal(hashFile(p),h,p);bindings[resolve(p)]=h;}
for(const[p,h]of Object.entries(prepared.projectHashes)){bind(p,h);const rel=relative(prepared.project,p);assert(!rel.startsWith('..')&&!rel.includes(':'));const dest=join(root,rel);mkdirSync(dirname(dest),{recursive:true});copyFileSync(p,dest);bind(dest,h);}
const deps=await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const player=join(prepared.app,'target/debug/ai-game-player.exe');
for(const p of [...Object.keys(deps.metafile.inputs),...rustInputs(),contract,preparedPath,runtime,player,process.execPath])bind(p);
if(buildPath)bind(buildPath);
if(frozen){bind(process.argv[2]);assert.equal(frozen.status,'VERIFIED_BASELINE_NOT_IMPLEMENTATION');assert.equal(frozen.rows.length,2);assert(frozen.rows.every(r=>r.status==='PASS'&&r.closed));}
const snapshots=[];
if(baseline)for(const p of ['crates/animation/src/controller_pose.rs','crates/engine-runtime/src/native_execution/animation_clock/presentation.rs']){const dest=join(out,p.split('/').at(-1));copyFileSync(p,dest);snapshots.push({source:p,snapshot:dest,sha256:hashFile(p)});}
const rows=[];let canonical=frozen?.rows[0].actorHashes;
writeFileSync(join(out,'method.json'),JSON.stringify({identity:'n08-pose-source-reuse/1',baseline,contract,runtime,bindings,snapshots,ticks:600,repetitions:2,seed:1801,qualification:'NOT_RUN'},null,2));
for(let repetition=0;repetition<2;repetition++){
 const client=new NativeRuntimeClient({projectRoot:root,executable:runtime}),request=client.requestDecoded.bind(client);
 const row={repetition,status:'RUNNING',poses:[],advances:[],actorHashes:[],closed:false};rows.push(row);
 client.requestDecoded=async(command,decode,installed)=>{assert.equal(command.op,'observe_animation_poses');assert.equal(installed.command.delivery,'native-animation-pose-deflate-f64/1');let decoderMs=0;const start=performance.now();const value=await request(command,decode,{...installed,decode(v){const t=performance.now();try{return installed.decode(v);}finally{decoderMs+=performance.now()-t;}}});row.poses.push({tick:command.request.expected_tick,totalMs:performance.now()-start,decoderMs});return value;};
 let host;
 function capture(){const actors=host.renderSnapshot(1,host.tick).payload.controller.observation.actors;assert.equal(actors.length,32);row.actorHashes.push(createHash('sha256').update(JSON.stringify(actors)).digest('hex'));}
 try{host=await NativeProjectSession.open(root,runtime,{client,render:true,observe:false,seed:1801,compilerBackend:{imageInspectorExecutable:player,uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')}});capture();
  for(let tick=1;tick<=600;tick++){const start=performance.now(),reply=await host.advance([[]]);row.advances.push({tick,totalMs:performance.now()-start});assert.equal(reply.failure,null);assert.equal(reply.next_tick,tick);capture();}
  assert.equal(row.poses.length,601);if(canonical)assert.deepEqual(row.actorHashes,canonical);else canonical=[...row.actorHashes];row.status='PASS';
 }finally{await(host?.close()??client.dispose());await client.closed;row.closed=client.residency.childProcesses===0&&client.residency.activeRequests===0&&client.residency.queuedRequests===0;writeFileSync(join(out,'observations.json'),JSON.stringify(rows,null,2));}
 assert(row.closed);
}
const stats=v=>{v.sort((a,b)=>a-b);assert.equal(v.length,480);return{samples:v.length,p50Ms:v[239],p95Ms:v[Math.ceil(v.length*.95)-1],maxMs:v.at(-1)};};
const summary=rows.map(r=>{const p=r.poses.filter(x=>x.tick>120);return{repetition:r.repetition,pose:stats(p.map(x=>x.totalMs)),decode:stats(p.map(x=>x.decoderMs)),outsideDecoder:stats(p.map(x=>x.totalMs-x.decoderMs)),advance:stats(r.advances.filter(x=>x.tick>120).map(x=>x.totalMs))};});
for(const[p,h]of Object.entries(bindings))assert.equal(hashFile(p),h,p);
const result=join(out,'result.json');writeFileSync(result,JSON.stringify({identity:'n08-pose-source-reuse/1',status:baseline?'VERIFIED_BASELINE_NOT_IMPLEMENTATION':'VERIFIED_RUNTIME_PARITY_NOT_WINDOW_QUALIFICATION',bindings,snapshots,rows,summary,normalCloses:2,qualification:'NOT_RUN'},null,2));
console.log(JSON.stringify({result,summary}));
