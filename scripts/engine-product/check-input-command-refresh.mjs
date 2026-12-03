import assert from 'node:assert/strict';
import {cpSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {executeWorkspaceCommand} from '../../studio/electron/workspace-command-bridge.ts';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import {ProjectManager} from '../../studio/project/project-manager.ts';
import {runEngineGate} from '../engine/evidence.ts';
const binary=resolve('target/debug/game-runtime.exe');
await runEngineGate('N08','engine-product-development/1','input-command-refresh','REAL_REGISTRY_INPUT_REFRESH_CONTRACT_NOT_LATENCY_QUALIFICATION',[
{id:'real-input-keeps-fresh-command-snapshot-and-receipt-without-SCM-query',async run(){
 const output=mkdtempSync(resolve('artifacts/engine-product/N08/input-refresh-check-')),manager=new ProjectManager({templateRoot:resolve('templates'),storageDirectory:join(output,'settings'),engineVersion:'test'}),project=manager.createProject({parentDirectory:output,directoryName:'project',name:'Input route',preset:'empty-2d',initializeGit:false});manager.closeProject();cpSync(resolve('fixtures/r10/native-render-2d'),project.root,{recursive:true});
 const registry=new StudioCommandRegistry({projectRoot:project.root,kernelCliPath:resolve('target/debug/kernelctl.exe'),worldRuntimePath:binary});let queries=0;
 registry.querySnapshot=async()=>{queries++;throw Error('UNEXPECTED_SCM_QUERY');};
 try {await registry.executeAsync('runtime.start',{ticks:1,continuous:false});const result=await executeWorkspaceCommand(registry,'runtime.input',{action:'input:move',value:1,source:'automation'},()=>true);assert.equal(queries,0);assert.equal(result.changed,false);assert.equal(result.command,'runtime.input');assert.equal(result.data.action,'input:move');assert.equal(result.data.value,1);assert.equal(result.data.tick,1);assert.equal(result.snapshot.runtime.tick,1);assert.equal(result.snapshot.runtime.nativeInput.accepted,1);await registry.executeAsync('runtime.step_tick',{});const trace=await registry.executeAsync('runtime.read_trace',{});assert.equal(trace.data.inputAudit.applied,1);return{SCMQueries:queries,accepted:1,applied:1,originalResultShape:true};}
 finally {await registry.executeAsync('runtime.stop',{});registry.dispose();}
}},
{id:'changed-input-still-refreshes-and-stale-input-result-rejects',async run(){let queries=0;const snapshot={root:'owned'},owner={async executeAsync(){return{command:'runtime.input',changed:true,data:{tick:1},snapshot};},async querySnapshot(){queries++;return snapshot;}};await executeWorkspaceCommand(owner,'runtime.input',{},()=>true);assert.equal(queries,1);await assert.rejects(()=>executeWorkspaceCommand(owner,'runtime.input',{},()=>false),/项目已切换/u);assert.equal(queries,2);owner.executeAsync=async()=>{throw Error('REJECTED_INPUT');};await assert.rejects(()=>executeWorkspaceCommand(owner,'runtime.input',{},()=>true),/REJECTED_INPUT/u);assert.equal(queries,2);return{changedRefresh:true,staleRejected:true,errorsPreserved:true};}},
],[import.meta.filename,'studio/electron/workspace-command-bridge.ts','studio/workspace/studio-command-registry.ts','studio/workspace/runtime-control-service.ts','studio/workspace/committed-publication-owner.ts','docs/development/contracts/N08-INPUT-COMMAND-REFRESH.json',binary]);
