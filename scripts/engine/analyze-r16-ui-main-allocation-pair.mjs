import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';

const require=createRequire(import.meta.url),{SourceMapConsumer}=require('source-map-js');
const contractPath=resolve(process.argv[2]),gatePath=resolve(process.argv[3]);
const bindings={},cases=[],rows=[];let failure;const summary={};
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
const read=p=>{bindings[resolve(p)]=sha(p);return JSON.parse(readFileSync(p,'utf8'));};
const spec=read(contractPath),out=spec.out;
const median=v=>{const x=[...v].sort((a,b)=>a-b);return x.length%2?x[Math.floor(x.length/2)]:(x[x.length/2-1]+x[x.length/2])/2;};
try{
 const gate=read(gatePath);assert.equal(gate.status,'PASS');assert.equal(gate.identity,spec.identity);assert.equal(gate.cases.length,7);assert(gate.cases.every(c=>c.status==='PASS'));assert.deepEqual(gate.changedInputs,[]);assert.deepEqual(gate.skips,[]);
 for(const[p,h]of Object.entries({...gate.hashes,...gate.artifactHashes})){assert.equal(sha(p),h,p);bindings[resolve(p)]=h;}
 assert.deepEqual(spec.order,['B','C','C','B','B','C']);assert.deepEqual(spec.decision.pairs,[[0,1],[3,2],[4,5]]);assert.equal(spec.decision.minimumReductionPercent,5);
 const admission=read(join(out,'build-admission.json'));assert.equal(admission.status,'PASS');assert.equal(admission.differentSources.length,2);cases.push({id:'both-current-builds-exact-two-module-difference-and-immutable-bindings',status:'PASS'});
 const seen=new Set(),uiSources=new Set(spec.classification.uiSourcePaths.map(p=>resolve(p).toLowerCase()));
 for(const run of spec.runs){
  let reversed=readFileSync(run.probe,'utf8');for(const edit of [...run.edits].reverse()){assert.equal(reversed.split(edit.after).length,2);reversed=reversed.replace(edit.after,()=>edit.before);}assert.equal(reversed,readFileSync(spec.originalProbe,'utf8').replaceAll('\r\n','\n'));
  const cycles=read(join(run.out,'cycles.json')),observations=read(join(run.out,'process-observations.json')),start=read(join(run.out,'sampling-start.json')),end=read(join(run.out,'main-profile.json')),identity=read(join(run.out,'parent-identity.json')),process=read(join(run.out,'process.json'));
  assert.equal(cycles.length,3);assert.equal(observations.length,7);assert.equal(process.exit,0);assert.equal(process.timedOut,false);assert.equal(process.pid,identity.pid);const key=identity.pid+':'+identity.creationTime;assert(!seen.has(key));seen.add(key);
  assert.equal(start.afterCycle,0);assert.equal(end.afterCycle,2);assert.equal(start.gcInterference,true);assert.equal(end.gcInterference,true);assert.deepEqual(start.sampling,{samplingInterval:32768,stackDepth:64,includeObjectsCollectedByMajorGC:true,includeObjectsCollectedByMinorGC:true});assert(start.started>=cycles[0].frames.at(-1).completedAt&&start.completed<cycles[1].frames[0].completedAt&&end.started>=cycles[2].frames.at(-1).completedAt);
  for(const[i,c]of cycles.entries()){
   assert.equal(c.cycle,i);assert.equal(c.frames.length,120);assert.equal(new Set(c.frames.map(f=>f.captureSha256)).size,120);assert(c.committedTicks>=120);assert.equal(c.completedFrames,120);assert.equal(c.committedTicks,c.lastTick-c.firstTick);assert.equal(c.audioClosed.starts,(i+1)*32);assert.equal(c.audioClosed.starts,c.audioClosed.stops);assert.deepEqual(c.audioClosed.contexts,[]);assert.equal(c.audioClosed.liveCursors,0);assert.equal(c.audioReady.decodes,4);assert.equal(c.audioReady.resourceRequests,(i+1)*4);assert.equal(c.audioReady.wavHashes,(i+1)*8);assert.deepEqual(c.retiredObserver,{width:0,height:0});assert(!c.closedFonts.some(f=>f.family.startsWith('NativeUiPinned')));assert(c.closeMs<=2000);
   for(const[f,row]of c.frames.entries()){const dpi=[1,1.5,2][(i+Number(f>=60))%3];assert.equal(row.dpi,dpi);assert.deepEqual(row.physical,[200*dpi,24*dpi]);}
   const native=c.beforeCloseTree.processes.filter(p=>/^(game-runtime|ui-runtime-v2)[.]exe$/i.test(p.name));assert(native.length>=2);for(const p of native)assert(!c.afterCloseTree.processes.some(n=>n.pid===p.pid&&n.birthFileTime100ns===p.birthFileTime100ns));assert(!c.afterCloseTree.processes.some(p=>['game-runtime.exe','ui-runtime-v2.exe','studio-host-clock.exe'].includes(p.name)));
  }
  const identities=[];for(const o of observations){assert(!o.attempts.at(-1).error);const t=JSON.parse(o.attempts.at(-1).stdout);assert.equal(t.rssBytes,t.processes.reduce((n,p)=>n+p.rssBytes,0));assert.equal(t.status,'MEASURED');identities.push(t.rootPid+':'+t.rootBirth);}assert.equal(new Set(identities).size,1);
  const sources=read(join(run.out,'script-sources.json')),scripts=new Map(sources.rows.map(r=>[r.scriptId,r]));assert(sources.rows.every(s=>s.status==='CAPTURED'));for(const s of sources.rows){const p=join(run.out,s.file);assert.equal(sha(p),s.sha256);bindings[resolve(p)]=s.sha256;}
  const maps=new Map(),cache=new Map(),verified=new Set(),nodes=new Map(),classified=[];
  function location(frame){
   const key=JSON.stringify(frame);if(cache.has(key))return cache.get(key);const loc={generated:frame,source:null,captured:scripts.get(frame.scriptId)?.status??null};
   if(frame.url&&frame.lineNumber>=0&&frame.columnNumber>=0){const bundle=frame.url.startsWith('file:')?fileURLToPath(frame.url):frame.url;const prefix=resolve(spec.arms[run.arm].buildRoot).toLowerCase()+'\\';if(resolve(bundle).toLowerCase().startsWith(prefix)&&existsSync(bundle+'.map')){
    const path=bundle+'.map';let map=maps.get(path);if(!map){bindings[resolve(bundle)]=sha(bundle);bindings[resolve(path)]=sha(path);map=new SourceMapConsumer(JSON.parse(readFileSync(path,'utf8')));maps.set(path,map);}const position=map.originalPositionFor({line:frame.lineNumber+1,column:frame.columnNumber});
    if(position.source){const p=resolve(dirname(path),position.source),override=spec.sources.find(r=>r.source.toLowerCase()===p.toLowerCase()),actual=run.arm==='B'&&override?override.before:p;
     if(!verified.has(p)){assert.equal(readFileSync(actual,'utf8'),map.sourceContentFor(position.source),p);bindings[resolve(actual)]=sha(actual);verified.add(p);}loc.source={path:p,line:position.line,column:position.column,name:position.name};}
   }}cache.set(key,loc);return loc;
  }
  const studio=resolve('studio').toLowerCase()+'\\';
  function visit(node,parents){assert(!nodes.has(node.id));const loc=location(node.callFrame),chain=[...parents,loc],owner=[...chain].reverse().find(l=>l.source?.path.toLowerCase().startsWith(studio)),ui=[...chain].reverse().find(l=>l.source&&uiSources.has(l.source.path.toLowerCase()));const row={id:node.id,selfBytes:node.selfSize,sampleBytes:0,location:loc,parents:parents.slice(-12),owner:owner?.source.path??node.callFrame.url??'(native/anonymous root)',ui:!!ui};nodes.set(node.id,row);classified.push(row);for(const child of node.children??[])visit(child,chain);}const profile=end.reply.profile;visit(profile.head,[]);
  const ordinals=new Set(),owners=new Map();let total=0,uiBytes=0;for(const s of profile.samples){assert(s.size>0&&!ordinals.has(s.ordinal));ordinals.add(s.ordinal);assert(nodes.has(s.nodeId),'Unknown sample node');const row=nodes.get(s.nodeId);row.sampleBytes+=s.size;total+=s.size;if(row.ui)uiBytes+=s.size;const owner=row.owner||'(native/anonymous root)';owners.set(owner,(owners.get(owner)??0)+s.size);}assert.equal([...owners.values()].reduce((n,v)=>n+v,0),total);assert.equal(classified.reduce((n,r)=>n+r.sampleBytes,0),total);
  const classifiedPath=join(run.out,'classified-nodes.json');writeFileSync(classifiedPath,JSON.stringify({rows:classified,total,unknownSamples:0},null,2)+'\n',{flag:'wx'});bindings[resolve(classifiedPath)]=sha(classifiedPath);
  const ticks=cycles.slice(1).reduce((n,c)=>n+c.committedTicks,0);
  rows.push({index:run.index,arm:run.arm,out:run.out,parent:identity,cycles:3,frames:360,ticks:cycles.reduce((n,c)=>n+c.committedTicks,0),sampledTicks:ticks,sampledElapsedMs:end.started-start.completed,sampleBytes:total,sampleBytesPerCommittedTick:total/ticks,uiSampleBytes:uiBytes,uiSampleBytesPerCommittedTick:uiBytes/ticks,samples:profile.samples.length,capturedScripts:sources.rows.length,unknownSamples:0,owners:[...owners].map(([source,bytes])=>({source,bytes})).sort((a,b)=>b.bytes-a.bytes),maximumCloseMs:Math.max(...cycles.map(c=>c.closeMs))});
 }
 assert.equal(seen.size,6);cases.push({id:'all-six-independent-original-full-workloads-and-retirements',status:'PASS'});cases.push({id:'all-main-samples-counted-once-with-exact-source-maps-and-unknowns-explicit',status:'PASS'});
 const B=rows.filter(r=>r.arm==='B'),C=rows.filter(r=>r.arm==='C');assert.equal(B.length,3);assert.equal(C.length,3);
 const b=median(B.map(r=>r.sampleBytesPerCommittedTick)),c=median(C.map(r=>r.sampleBytesPerCommittedTick)),rawB=median(B.map(r=>r.sampleBytes)),rawC=median(C.map(r=>r.sampleBytes)),uiB=median(B.map(r=>r.uiSampleBytesPerCommittedTick)),uiC=median(C.map(r=>r.uiSampleBytesPerCommittedTick));
 const pairs=spec.decision.pairs.map(([bi,ci])=>({baselineIndex:bi,candidateIndex:ci,reductionPercent:100*(1-rows[ci].sampleBytesPerCommittedTick/rows[bi].sampleBytesPerCommittedTick)})),direction=pairs.filter(p=>p.reductionPercent>0).length;
 const reduction=100*(1-c/b),rawIncrease=100*(rawC/rawB-1),material=reduction>=spec.decision.minimumReductionPercent&&rawIncrease<=spec.decision.rawMedianMaximumIncreasePercent&&direction>=spec.decision.directionRequiredPairs;
 summary.matrix={rows,parents:6,cycles:18,distinctFrames:2160,audioPairs:576,processBoundaries:42,totalTicks:rows.reduce((n,r)=>n+r.ticks,0),sampledTicks:rows.reduce((n,r)=>n+r.sampledTicks,0)};
 summary.allocation={baselineMedianBytesPerTick:b,candidateMedianBytesPerTick:c,reductionPercent:reduction,baselineMedianSampleBytes:rawB,candidateMedianSampleBytes:rawC,rawMedianIncreasePercent:rawIncrease,baselineUiMedianBytesPerTick:uiB,candidateUiMedianBytesPerTick:uiC,uiReductionPercent:100*(1-uiC/uiB),pairs,directionPairs:direction};
 summary.decision=material?'MATERIAL_MAIN_CUMULATIVE_ALLOCATION_REDUCTION_IN_THIS_DIAGNOSTIC':'NO_MATERIAL_MAIN_CUMULATIVE_ALLOCATION_REDUCTION_UNDER_FROZEN_RULE';
}catch(error){failure=String(error.stack??error);}
bindings[fileURLToPath(import.meta.url)]=sha(fileURLToPath(import.meta.url));bindings[require.resolve('source-map-js')]=sha(require.resolve('source-map-js'));
const result={identity:'r16-current-ui-main-allocation-pair-analysis/1',status:failure?'FAIL':'PASS',failure,cases,...summary,bindings,gate:gatePath,contract:contractPath,qualification:'NOT_RUN',productChanged:false,memoryLeakRootCause:'UNRESOLVED',limits:spec.limits};
writeFileSync(join(out,'analysis.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({status:result.status,failure,cases,decision:result.decision,allocation:result.allocation,matrix:result.matrix?{...result.matrix,rows:result.matrix.rows.map(r=>({...r,owners:r.owners.slice(0,4)}))}:undefined,bindings:Object.keys(bindings).length}));process.exitCode=failure?1:0;
