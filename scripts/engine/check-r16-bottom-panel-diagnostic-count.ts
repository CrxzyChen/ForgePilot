import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createWorkbenchRuntimeStore } from '../../studio/electron/renderer/workbench-runtime-store.ts';
import type { RuntimeSessionSummary as Summary } from '../../studio/workspace/workspace-types.ts';
import { hashFile, runEngineGate } from './evidence.ts';
const contract='docs/testing/R16-BOTTOM-PANEL-DIAGNOSTIC-COUNT.json',spec=JSON.parse(readFileSync(contract,'utf8'));
const file='studio/electron/renderer/workbench-panel-runtime-source.ts';
const baseline=process.argv.includes('--baseline'),source=baseline?spec.source[file].snapshot:file;
if(baseline)assert.equal(hashFile(source),spec.source[file].sha256);
const {createWorkbenchPanelRuntimeSource:create}=await import(pathToFileURL(resolve(source)).href);
const count=(value:{diagnosticCount?:number;diagnostics?:unknown[]})=>baseline?(value.diagnostics?.length??0):value.diagnosticCount;
const initial:Summary={backend:'game-runtime',sessionId:'session:diagnostic-count',generation:1,sequence:0,tick:0,seed:16,stateHash:null,durationMs:null,status:'running'};
const diagnostic=(tick:number)=>({code:'NATIVE_ADVANCE_OVER_BUDGET',severity:'info' as const,tick,message:'notice '+tick,phase:'game-runtime',systemId:null,objectId:null,moduleId:null,file:'',line:0,column:0});
await runEngineGate('R16',spec.identity,baseline?'bottom-panel-diagnostic-count-baseline':'bottom-panel-diagnostic-count',baseline?'BASELINE':'VISIBLE_DIAGNOSTIC_COUNT_AND_ROWS_NOT_RSS',[
 {id:'five-panels-ignore-600-same-count-diagnostic-detail-changes',run(){
  const results=[];
  for(const panel of ['console','tasks','tests','debug','event-timeline']){
   const store=createWorkbenchRuntimeStore({...initial,diagnostics:[diagnostic(0)]}),view=create(store,panel);let changes=0;const before=view.getSnapshot();const off=view.subscribe(()=>changes++);
   for(let tick=1;tick<=600;tick++)store.publish({...initial,sequence:tick,tick,diagnostics:[diagnostic(tick)]});
   off();results.push({panel,changes});assert.equal(changes,0);assert.equal(view.getSnapshot(),before);
   assert.equal(count(view.getSnapshot()),1);assert.equal(store.getSnapshot().diagnostics?.[0]?.tick,600);
  }
  return{results,fullStoreLatestTick:600};
 }},
 {id:'count-add-clear-mutable-reuse-and-latest-problems-switch',run(){
  const store=createWorkbenchRuntimeStore(initial),view=create(store,'console');let changes=0;const off=view.subscribe(()=>changes++);
  const rows=[diagnostic(1)];store.publish({...initial,sequence:1,diagnostics:rows});assert.equal(count(view.getSnapshot()),1);
  rows[0]!.message='latest';store.publish({...initial,sequence:2,diagnostics:rows});assert.equal(changes,1);
  const problems=create(store,'problems');assert.equal(problems.getSnapshot().diagnostics[0].message,'latest');
  rows.push(diagnostic(3));store.publish({...initial,sequence:3,diagnostics:rows});assert.equal(count(view.getSnapshot()),2);
  rows.length=0;store.publish({...initial,sequence:4,diagnostics:rows});assert.equal(count(view.getSnapshot()),0);
  assert.equal(changes,3);off();return{visibleCountUpdates:3,latestProblemsMessage:'latest'};
 }},
 {id:'problems-keeps-every-detail-and-profiler-every-tick',run(){
  const store=createWorkbenchRuntimeStore(initial),problems=create(store,'problems'),profiler=create(store,'profiler');let a=0,b=0;
  const offA=problems.subscribe(()=>a++),offB=profiler.subscribe(()=>b++);
  for(let tick=1;tick<=600;tick++){
   store.publish({...initial,sequence:tick,tick,diagnostics:[diagnostic(tick)]});
   assert.equal(problems.getSnapshot().diagnostics[0].tick,tick);assert.equal(profiler.getSnapshot().tick,tick);
  }
  assert.equal(a,600);assert.equal(b,600);offA();offB();return{problemDetails:a,profilerTicks:b};
 }},
], [process.argv[1]!,contract,source,'studio/electron/renderer/workbench-runtime-store.ts']);
