import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { runtimeReportView } from '../../studio/workspace/runtime-report-view.ts';
import { testReportView } from '../../studio/workspace/runtime-test-report-view.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { hashFile, readJson, runEngineGate, type EngineCase } from './evidence.ts';
const baseline=process.argv.includes('--baseline'),limit=1048576;
const contractPath='docs/design/R17-TRACE-RETURN-CONTRACT-v2.json',contract=readJson<{cases:string[]}>(contractPath);
const fixturePath='artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const fixture=readJson<{presets:{preset:string;root:string;sourceHashes:Record<string,string>}[]}>(fixturePath).presets.find(p=>p.preset==='2d')!;
for(const[p,h]of Object.entries(fixture.sourceHashes))assert.equal(hashFile(join(fixture.root,p)),h);
const base=resolve('artifacts/engine-functional/r17-trace-return');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-')),root=join(out,'project');cpSync(fixture.root,root,{recursive:true});
const scenePath=join(root,'scenes/main.game.json');const scene=readJson<{objects:unknown[]}>(scenePath);
const components=Array.from({length:160},(_,index)=>({object:`fixture:trace-${index}`,component:`fixture:data-${index}`}));
for(const[order,item]of components.entries())scene.objects.push({id:item.object,name:item.object,enabled:true,visible:true,parentId:null,order:100+order,components:[{id:item.component,type:'fixture:trace-data',enabled:true,data:{text:'x'.repeat(8*1024)}}]});
writeFileSync(scenePath,JSON.stringify(scene,null,2));writeFileSync(join(root,'capabilities/components.json'),JSON.stringify({schemaVersion:'2.0.0-alpha.1',components:[{type:'fixture:trace-data',label:'Trace data',fields:[{name:'text',type:'string',default:''}]}]},null,2));
const bytes=(value:unknown)=>Buffer.byteLength(JSON.stringify(value));
const trace=(text:string)=>({status:'paused',tick:1,sessionId:'session:neutral',generation:1,diagnostics:[],text});
const complete=(report:ReturnType<typeof trace>)=>({...report,traceId:`trace:${createHash('sha256').update(JSON.stringify(report)).digest('hex')}`});
const exact=trace('x'.repeat(limit-bytes(complete(trace(''))))),over=trace(exact.text+'x');assert.equal(bytes(complete(exact)),limit);assert.equal(bytes(complete(over)),limit+1);
const snapshots=Array.from({length:24},(_,tick)=>({tick,scene:{objects:[{id:'fixture:row',text:'中'.repeat(30000)}]}}));
const paged={status:'completed',tick:24,sessionId:'session:neutral',generation:1,snapshots,diagnostics:[]};
const observations:unknown[]=[];
const expectError=(id:string,actor:()=>unknown,code:string)=>{let result;try{const value=actor();result={status:'ACCEPTED',bytes:bytes(value)};}catch(reason){const e=reason as Error&{code?:string};result={status:'REJECTED',code:e.code};}observations.push({id,...result});assert.equal('code'in result?result.code:undefined,code,JSON.stringify(result));return result;};
const cases:EngineCase[]=[
  {id:'native-component-observation-boundary',async run(){
    const registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe'),worldRuntimePath:resolve('target/debug/game-runtime.exe'),playerExecutablePath:resolve('artifacts/engine-functional/r16-player-gpu-error-scope-build/prepared-8iip8ij7/current-release-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')},'memory');
    const fingerprint=workspaceFingerprint(root);
    try{
      await registry.executeAsync('runtime.start',{ticks:1,continuous:false});
      const before=registry.snapshot().runtime;
      let outcome;
      try{const data=(await registry.executeAsync('runtime.read_trace',{components})).data;outcome={status:'ACCEPTED',bytes:bytes(data)};}catch(reason){const e=reason as Error&{code?:string};outcome={status:'REJECTED',code:e.code};}
      observations.push({id:'native-component-observation-boundary',...outcome});
      const small=(await registry.executeAsync('runtime.read_trace',{components:components.slice(0,1)})).data as {observation:{components:unknown[];tick:number};hostPid:number};
      assert.equal(small.observation.tick,before.tick);assert.equal(small.observation.components.length,1);assert(bytes(small)<limit);assert.equal(registry.snapshot().runtime.sessionId,before.sessionId);assert.equal(workspaceFingerprint(root),fingerprint);
      assert.equal('code'in outcome?outcome.code:undefined,'SDK_OBSERVATION_LIMIT',JSON.stringify(outcome));
      return{components:160,smallComponents:1,hostPid:small.hostPid,tick:before.tick,unchangedSession:true,sourceWrites:0};
    }finally{await registry.executeAsync('runtime.stop');registry.dispose();}
  }},
  {id:'trace-all-exact',run(){const result=runtimeReportView(exact,{section:'all'});assert.deepEqual(result,complete(exact));assert.equal(bytes(result),limit);return{bytes:bytes(result)};}},
  {id:'trace-all-plus-one',run(){return expectError('trace-all-plus-one',()=>runtimeReportView(over,{section:'all'}),'RUNTIME_TRACE_RESPONSE_LIMIT');}},
  {id:'trace-auto-summary',run(){const result=runtimeReportView(over) as {view:string};observations.push({id:'trace-auto-summary',bytes:bytes(result),view:result.view});assert.equal(result.view,'summary');assert(bytes(result)<=limit);return{view:result.view,bytes:bytes(result)};}},
  {id:'trace-paged-reconstruction',run(){let offset=0;const recovered:unknown[]=[];let pages=0;for(;;){const page=runtimeReportView(paged,{section:'snapshots',offset,limit:100}) as {items:unknown[];nextOffset:number|null};observations.push({id:'trace-paged-reconstruction',offset,bytes:bytes(page)});assert(bytes(page)<=limit);recovered.push(...page.items);pages++;if(page.nextOffset===null)break;assert(page.nextOffset>offset);offset=page.nextOffset;}assert.deepEqual(recovered,snapshots);return{pages,rows:recovered.length};}},
  {id:'trace-large-item',run(){return expectError('trace-large-item',()=>runtimeReportView({snapshots:[{tick:1,scene:{objects:[{id:'fixture:large',text:'x'.repeat(limit)}]}}]},{section:'snapshots'}),'RUNTIME_TRACE_ITEM_LIMIT');}},
  {id:'trace-summary-identity',run(){return expectError('trace-summary-identity',()=>runtimeReportView({status:'paused',tick:1,sessionId:'x'.repeat(limit),diagnostics:[]},{section:'summary'}),'RUNTIME_TRACE_RESPONSE_LIMIT');}},
  {id:'test-summary-identity',run(){return expectError('test-summary-identity',()=>testReportView({testRunId:'test-run:neutral',path:'x'.repeat(2*limit),result:{status:'failed',diagnostics:[]}},{section:'summary'}),'TEST_RESULT_RESPONSE_LIMIT');}},
  {id:'test-all-exact',run(){const report={testRunId:'test-run:neutral',path:'tests/neutral.json',result:{status:'passed',text:''}};report.result.text='x'.repeat(2*limit-bytes(report));const value=testReportView(report,{section:'all'});assert.deepEqual(value,report);assert.equal(bytes(value),2*limit);return{bytes:bytes(value)};}},
  {id:'trace-stale-identity',run(){return expectError('trace-stale-identity',()=>runtimeReportView(trace(''),{expectedTraceId:'trace:stale'}),'RUNTIME_TRACE_CHANGED');}},
];
assert.deepEqual(cases.map(c=>c.id),contract.cases);
const deps=await build({entryPoints:[process.argv[1]!],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const preactor=join(out,'preactor.json');writeFileSync(preactor,JSON.stringify({actorsStarted:0,baseline,cases:cases.map(c=>c.id),nativeComponents:160,componentTextBytes:8192,traceBytes:limit,testBytes:2*limit,formalAdmission:false,qualification:'NOT_RUN'},null,2));
await runEngineGate('R17','r17-studio-ai-delivery/1','P88-02-trace-return',baseline?'BASELINE':'NATIVE_TRACE_AND_REPORT_PROJECTION_BOUNDS',cases,[process.argv[1]!,contractPath,fixturePath,preactor,...Object.keys(deps.metafile!.inputs),...Object.keys(fixture.sourceHashes).map(p=>join(root,p)),'target/debug/game-runtime.exe','target/debug/kernelctl.exe','artifacts/engine-functional/r16-player-gpu-error-scope-build/prepared-8iip8ij7/current-release-player.exe','third-party/ai-game-sans-sc/AIGameSansSC.ttf','node_modules/typescript/lib/typescript.js','package-lock.json'],()=>{const path=join(out,'observations.json');writeFileSync(path,JSON.stringify({observations,formalAdmission:false,qualification:'NOT_RUN'},null,2));return[path];});
