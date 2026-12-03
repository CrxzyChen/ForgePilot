import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {cpSync,existsSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {hashFile,runEngineGate} from './evidence.ts';
import {reconstructLifecycleRecords} from './lifecycle-record-writes.ts';

const contractPath=process.argv[2]!,spec=JSON.parse(readFileSync(contractPath,'utf8')),out=spec.out;
assert.equal(spec.status,'FROZEN_BEFORE_STUDIO_ACTORS');
const bindings=JSON.parse(readFileSync(join(out,'input-bindings.json'),'utf8'));
for(const[p,h]of Object.entries(bindings))assert.equal(hashFile(p),h,p);
assert(!existsSync(join(out,'execution-start.json')),'ONE_SHOT_ALREADY_STARTED');
writeFileSync(join(out,'execution-start.json'),JSON.stringify({pid:process.pid,at:new Date().toISOString(),contractSha256:hashFile(contractPath)}));
for(const run of spec.runs){let text=readFileSync(run.probe,'utf8');for(const e of [...run.edits].reverse()){assert.equal(text.split(e.after).length,2);text=text.replace(e.after,()=>e.before);}assert.equal(text,readFileSync(spec.originalProbe,'utf8').replaceAll('\r\n','\n'));assert(!/HeapProfiler|Tracing[.]|collectGarbage/.test(readFileSync(run.probe,'utf8')));cpSync(spec.sourceProject,run.root,{recursive:true});}
const electron=createRequire(import.meta.url)('electron') as string;
let admitted=false;
const artifacts=()=>[...readdirSync(out,{withFileTypes:true}).filter(f=>f.isFile()).map(f=>join(out,f.name)),...spec.runs.flatMap((r:any)=>readdirSync(r.out,{withFileTypes:true}).filter(f=>f.isFile()).map(f=>join(r.out,f.name)))];
const result=await runEngineGate('R16',spec.identity,'node-nursery-lifecycle','COUPLED_BROWSER_NODE_NURSERY_DIAGNOSTIC_NOT_RSS_QUALIFICATION',spec.runs.map((run:any)=>({id:run.index===0?'cap1-first-three-original-full-Workbench-cycles-functional-preflight':run.mode+'-fixed-nine-warm-thirty-measured-original-full-Workbench-cycles',async run(){
 if(run.index>0)assert(admitted,'LONG_PAIR_REQUIRES_FUNCTIONAL_PREFIX');
 const syntax=spawnSync(process.execPath,['--check',run.probe],{encoding:'utf8',windowsHide:true});assert.equal(syntax.status,0,syntax.stderr);
 const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;for(const k of Object.keys(env))if(k.startsWith('AIGAME_STUDIO_')&&k.includes('GATE'))delete env[k];
 const args=[...(run.mode==='cap1'?['--js-flags=--max-semi-space-size=1']:[]),run.probe];
 writeFileSync(join(run.out,'launch.json'),JSON.stringify({args,at:new Date().toISOString(),sourceBuildGate:spec.sourceBuildGate,productChanged:false}));
 const child=spawn(electron,args,{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='',timedOut=false;child.stdout.on('data',b=>{stdout+=b;process.stdout.write(b);});child.stderr.on('data',b=>stderr=(stderr+b).slice(-200000));
 const timer=setTimeout(()=>{timedOut=true;child.kill();},run.cycles===3?240000:1200000);
 const exit=await new Promise<number|null>((yes,no)=>{child.on('close',yes);child.on('error',no);}).finally(()=>clearTimeout(timer));
 writeFileSync(join(run.out,'process.json'),JSON.stringify({pid:child.pid,exit,timedOut,stdout,stderr},null,2));
 const records=reconstructLifecycleRecords(run.out);const raw=JSON.parse(readFileSync(join(run.out,'workbench-result.json'),'utf8'));assert.equal(exit,0,JSON.stringify(raw));assert(!timedOut);assert.equal(raw.status,'PASS');assert.deepEqual(raw.errors,[]);assert.equal(raw.cycles,run.cycles);assert.equal(records.cycles,run.cycles);assert.equal(records.observations,1+run.cycles*2);
 const cycles=JSON.parse(readFileSync(join(run.out,'cycles.json'),'utf8'));
 let maxNewSpace=0;for(const[c,row]of cycles.entries()){
  assert.equal(row.cycle,c);assert.equal(row.completedFrames,120);assert.equal(row.frames.length,120);assert.equal(new Set(row.frames.map((f:any)=>f.captureSha256)).size,120);assert(row.committedTicks>=120);assert(row.closeMs<=2000);
  assert.equal(row.audioReady.decodes,4);assert.equal(row.audioReady.resourceRequests,(c+1)*4);assert.equal(row.audioReady.wavHashes,(c+1)*8);assert.equal(row.audioClosed.starts,(c+1)*32);assert.equal(row.audioClosed.stops,(c+1)*32);assert.deepEqual(row.audioClosed.contexts,[]);assert.equal(row.audioClosed.liveCursors,0);assert.deepEqual(row.retiredObserver,{width:0,height:0});
  const spaces=JSON.parse(readFileSync(join(run.out,'main-spaces-'+c+'.json'),'utf8'));assert.equal(spaces.cycle,c);assert.equal(spaces.pid,child.pid);assert.equal(spaces.forcedGc,false);assert.equal(spaces.sampling,false);const young=spaces.spaces.find((s:any)=>s.space_name==='new_space');assert(young);maxNewSpace=Math.max(maxNewSpace,young.space_size);
 }
 const startup=JSON.parse(readFileSync(join(run.out,'nursery-startup.json'),'utf8'));assert.equal(startup.rendererArg,'');assert.equal(startup.arg,run.mode==='cap1'?'--max-semi-space-size=1':'');
 if(run.mode==='cap1')assert(maxNewSpace<=2097152,'Actual main nursery exceeded predeclared2MiB bound');
 if(run.index===0){admitted=true;writeFileSync(join(out,'functional-admission.json'),JSON.stringify({status:'PASS',out:run.out,cycles:3,maximumMainNewSpaceBytes:maxNewSpace,workerEffect:'COUPLED_NOT_MAIN_ONLY',qualification:'NOT_RUN'}));}
 return{out:run.out,mode:run.mode,cycles:run.cycles,frames:run.cycles*120,ticks:cycles.reduce((n:number,c:any)=>n+c.committedTicks,0),maximumMainNewSpaceBytes:maxNewSpace,records,qualification:'NOT_RUN'};
}})),[process.argv[1]!,contractPath,join(out,'input-bindings.json'),...Object.keys(bindings),electron],artifacts);
writeFileSync(join(out,'collection-receipt.json'),JSON.stringify({receipt:join(result.output,'result.json'),status:result.report.status},null,2));
