import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { nativeProjectInputTypes } from '../../studio/compiler/native-project-input-types.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { readNativePhysicalActions } from '../../studio/runtime-host/native-physical-actions.ts';
import { ProjectManager } from '../../studio/project/project-manager.ts';
import { runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
mkdirSync('artifacts/engine-functional/r16-scene-input-admission', {recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r16-scene-input-admission/run-'));
const manager=new ProjectManager({templateRoot:resolve('templates'),storageDirectory:join(out,'settings'),engineVersion:'test'});
const project=manager.createProject({parentDirectory:out,directoryName:'project',name:'Scene bindings',preset:'empty-2d',initializeGit:false});
const root=project.root;
cpSync('fixtures/r10/native-render-2d',root,{recursive:true});
const main=JSON.parse(readFileSync(join(root,'scripts/runtime.json'),'utf8'));
main.input_actions['input:shared']='vec2';
const next=structuredClone(main);
next.input_actions['input:next']='boolean';
next.input_actions['input:shared']='number';
const put=(path:string,value:unknown)=>writeFileSync(join(root,path),JSON.stringify(value));
put('scripts/runtime.json',main);
put('scripts/next.json',next);
put('scripts/scenes.json',{version:'native-scene-catalog/1',scenes:{'scene:main':{manifest:'scripts/runtime.json'},'scene:next':{manifest:'scripts/next.json'}}});
const current=prepareNativeProjectDefinition(root).command.input_actions;
const types=(actions:string[])=>Promise.resolve(nativeProjectInputTypes(root,actions,current,'scripts/runtime.json'));
const load=()=>readNativePhysicalActions(root,id=>current[id],types);
const bindings={actions:[{id:'input:move',bindings:['KeyM']},{id:'input:next',bindings:['KeyN']},{id:'input:shared',bindings:['KeyS']}]};
const initialFixture=join(out,'initial-project');
cpSync(root,initialFixture,{recursive:true});
const fixtureInputs=readdirSync(initialFixture,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name));
await runEngineGate('R16','r16-game-ui-audio/1','scene-input-admission','COLD_PROJECT_BINDING_ADMISSION_NOT_PERFORMANCE',[
 {id:'catalog-only-and-vector-to-scalar-bindings-admitted',async run(){put('input/actions.json',bindings);assert.deepEqual([...(await load())],bindings.actions.map(a=>a.id));return{retained:3,currentShared:current['input:shared'],nextShared:'number'};}},
 {id:'undeclared-project-binding-still-rejected',async run(){for(const id of ['input:missing','toString','constructor','__proto__']){put('input/actions.json',{actions:[{id,bindings:['KeyZ']}]});await assert.rejects(load(),(e:{code?:string})=>e.code==='NATIVE_PLAYER_INPUT_DECLARATION');}return{rejected:4};}},
 {id:'invalid-other-scene-is-not-admitted-from-raw-manifest',async run(){put('input/actions.json',bindings);put('scripts/next.json',{...next,version:'game-project/999'});await assert.rejects(load(),(e:{code?:string})=>e.code==='NATIVE_PROJECT_VERSION');put('scripts/next.json',next);assert.equal((await load()).size,3);return{invalidRejected:true,repairedSourceRevalidated:true};}},
 {id:'bounds-and-duplicate-rejected-before-worker-query',async run(){for(const actions of [Array(257).fill(bindings.actions[0]),[bindings.actions[0],bindings.actions[0]]]){put('input/actions.json',{actions});let queried=false;await assert.rejects(readNativePhysicalActions(root,id=>current[id],async()=>{queried=true;return{};}),(e:{code?:string})=>e.code==='NATIVE_PLAYER_INPUT_DECLARATION');assert.equal(queried,false);}return{rejected:2};}},
], [...nativeRuntimeEvidenceSources(),...fixtureInputs,'scripts/engine/check-r16-scene-input-admission.ts','studio/compiler/native-project-input-types.ts']);
