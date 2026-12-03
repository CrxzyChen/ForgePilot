import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { ProjectManager } from '../../../studio/project/project-manager.ts';
import { NativeProjectSession } from '../../../studio/workspace/project-session-service.ts';
import { prepareNativeProjectDefinition } from '../../../studio/compiler/native-project-loader.ts';
import { prepareNativePlayerPackage } from '../../../studio/workspace/player-build-service.ts';
import { describeRuntimeSdk } from '../../../studio/capabilities/game-sdk-description.ts';

const prepareOnly=process.argv[2]==='--prepare-only';
const bindingPath=prepareOnly ? '' : resolve(process.argv[2]!);
const binding=prepareOnly ? null : JSON.parse(readFileSync(bindingPath,'utf8'));
const binary=prepareOnly ? '' : join(dirname(bindingPath),binding.executable);
const hash=(path:string)=>createHash('sha256').update(readFileSync(path)).digest('hex');
if(!prepareOnly) {
 assert.equal(hash(binary),binding.sha256);
 for(const [path,sha] of Object.entries(binding.sources)) assert.equal(hash(path),sha,path);
}
const output=mkdtempSync(resolve('artifacts/engine-product/N11/upper-vertical-'));
const manager=new ProjectManager({templateRoot:resolve('templates'),storageDirectory:join(output,'studio'),engineVersion:'0.4.0-preview.1'});
const project=manager.createProject({parentDirectory:output,name:'Scene Behavior',directoryName:'project',preset:'empty-2d',initializeGit:false});
cpSync(resolve('fixtures/r10/native-render-2d'),project.root,{recursive:true});
const put=(path:string,data:unknown)=>writeFileSync(join(project.root,path),JSON.stringify(data,null,2));
// The historical /2 fixture used a custom shape schema; /5 selects current built-ins.
const scene=JSON.parse(readFileSync(join(project.root,'scenes/main.game.json'),'utf8'));
for(const object of scene.objects) for(const component of object.components) {
 if(component.type==='render:shape2d') component.data.shape='rectangle';
}
put('scenes/main.game.json',scene);
assert.match(readFileSync(join(project.root,'.agents/skills/author-gameplay-feature/references/scene-composition.md'),'utf8'),/native-object-behavior\/1/);
assert.match(readFileSync(join(project.root,'scripts/game-sdk.d.ts'),'utf8'),/SceneContext/);
const manifest=JSON.parse(readFileSync(join(project.root,'scripts/runtime.json'),'utf8'));
Object.assign(manifest,{version:'game-project/5',builtin_components:['core:transform2d','render:camera2d','render:shape2d'],prefabs:['prefabs/pair.prefab.json'],
 modules:[{id:'game:module',source:'scripts/gameplay.ts'}],systems:['create','actor','inspect'].map(name=>({id:`game:${name}`,module:'game:module',export:name,writable:[],object_namespace:'spawn'})),
 scene_composition:{version:'native-scene-composition/1',definitions:['source:pair']},behaviors:{version:'native-object-behavior/1',bindings:[{system:'game:actor',object:'spawn:a'}]}});
put('scripts/runtime.json',manifest);
put('capabilities/native-components.json',{schemaVersion:'2.0.0-alpha.1',components:[{type:'game:counter',label:'Counter',fields:[{name:'n',type:'number',default:0}]}]});
mkdirSync(join(project.root,'prefabs'),{recursive:true});
put('prefabs/pair.prefab.json',{schemaVersion:'2.0.0-alpha.1',id:'source:pair',name:'Pair',rootObjectIds:['source:root'],objects:[
 {id:'source:root',name:'Root',parentId:null,enabled:true,visible:true,locked:false,order:1,components:[{id:'instance:counter',type:'game:counter',enabled:true,data:{n:0}}]},
 {id:'source:child',name:'Child',parentId:'source:root',enabled:true,visible:false,locked:false,order:2,components:[]}]});
writeFileSync(join(project.root,'scripts/gameplay.ts'),`
import {defineSystem,defineBehavior} from '@aigame/sdk';
let hidden=0;
export const create=defineSystem({onFixedUpdate(ctx){
 if(ctx.tick===0){ctx.scene!.instantiate('source:pair','spawn:a');ctx.scene!.instantiate('source:pair','spawn:b');if(ctx.scene!.describe('spawn:a')!==null)throw Error('early visibility');}
 if(ctx.tick===1)ctx.scene!.unload('spawn:a');
 if(ctx.tick===2)ctx.scene!.instantiate('source:pair','spawn:a');
}});
export const actor=defineBehavior({onFixedUpdate(ctx){if(++hidden!==1||ctx.behavior!.object!=='spawn:a')throw Error('hidden state');ctx.setState(Number(ctx.getState()||0)+1);}});
export const inspect=defineSystem({onFixedUpdate(ctx){
 let s=ctx.getState() as any;
 if(ctx.tick===0){s={a:ctx.scene!.reference('spawn:a','source:root'),b:ctx.scene!.reference('spawn:b','source:child')};}
 else if(ctx.scene!.resolve(s.a)!==null||ctx.scene!.resolve(s.b)===null)throw Error('reference lifetime');
 ctx.setState(s);
}});
`);
const definition=prepareNativeProjectDefinition(project.root);
assert.deepEqual(definition.command.scene_composition,manifest.scene_composition);
assert.deepEqual(definition.command.behaviors,manifest.behaviors);
const description=describeRuntimeSdk(project.root);
for(const name of ['ctx.scene.instantiate','ctx.scene.unload','ctx.scene.resolve','ctx.behavior']) assert.equal(description.operations.find(o=>o.name===name)?.state,'available');
const sourceBytes=readFileSync(join(project.root,'scripts/runtime.json'));
for(const change of [{scene_composition:{...manifest.scene_composition,version:'unknown/1'}},{behaviors:{...manifest.behaviors,bindings:[{system:'missing',object:'spawn:a'}]}},{scene_composition:{...manifest.scene_composition,definitions:['source:missing']}},{version:'game-project/4'}]){
 put('scripts/runtime.json',{...manifest,...change});assert.throws(()=>prepareNativeProjectDefinition(project.root));
}
writeFileSync(join(project.root,'scripts/runtime.json'),sourceBytes);
if(prepareOnly) { manager.closeProject(); writeFileSync(join(output,'prepare.json'),JSON.stringify({status:'PREPARED_NOT_EXECUTED',definition},null,2)); console.log(JSON.stringify({status:'PREPARED_NOT_EXECUTED',output})); process.exit(0); }
const runtimeBindingPath=resolve(process.argv[3]!);
const runtimeBinding=JSON.parse(readFileSync(runtimeBindingPath,'utf8'));
const runtime=join(dirname(runtimeBindingPath),runtimeBinding.executable);
assert.equal(runtimeBinding.version,'n11-runtime-build/1');
assert.equal(hash(runtime),runtimeBinding.sha256);
assert.deepEqual(runtimeBinding.sources,binding.sources);

const studio=await NativeProjectSession.open(project.root,runtime);
let restored:NativeProjectSession|undefined;
try {
 const first=await studio.advance([[]]);assert.equal(first.failure,null);
 const saved=await studio.checkpoint();
 restored=await NativeProjectSession.open(project.root,runtime);await restored.restore(saved);
 const a=await studio.advance([[],[],[],[]]);const b=await restored.advance([[],[],[],[]]);
 assert.equal(a.failure,null);assert.equal(b.failure,null);assert.deepEqual(a.ticks,b.ticks);
 const checkpoint=await studio.checkpoint();assert.deepEqual(checkpoint,await restored.checkpoint());
 const capsule=prepareNativePlayerPackage(project.root,{id:project.manifest.id,name:'Scene Behavior',version:project.manifest.engine.projectFormat},'scenes/main.game.json','0.4.0-preview.1');
 const packagePath=join(output,'player-package.json');writeFileSync(packagePath,JSON.stringify(capsule.payload));
 const request=join(output,'request.json');writeFileSync(request,JSON.stringify({ticks:5,inputs:[]}));
 const observed=join(output,'player-observation.json');
 const result=spawnSync(binary,['--package',packagePath,'--observe-runtime',observed,'--request',request],{windowsHide:true,encoding:'utf8',timeout:60000,maxBuffer:16*1024*1024});
 writeFileSync(join(output,'player.log'),result.stdout+result.stderr);assert.equal(result.error,undefined);assert.equal(result.status,0,result.stderr);
 const player=JSON.parse(readFileSync(observed,'utf8'));assert.deepEqual(player.checkpoint,checkpoint);
 const smoke=spawnSync(binary,['--package',packagePath,'--smoke','3','--smoke-tick','3','--smoke-capture',join(output,'player.png')],{windowsHide:true,encoding:'utf8',timeout:60000,maxBuffer:16*1024*1024});
 writeFileSync(join(output,'smoke.log'),smoke.stdout+smoke.stderr);assert.equal(smoke.error,undefined);assert.equal(smoke.status,0,smoke.stderr);
 const receipt={version:'n11-upper-vertical/1',status:'PASS',output,checks:['new project installs SDK and referenced template','strict compiler capability/source admission','SDK discovery selection','two instances','callback boundary','weak reference unload/recreation','object Behavior in same VM','fresh module locals','Studio independent process restore/replay','ordinary exported Player exact checkpoint parity','actual GPU Player smoke'],binding:bindingPath,binarySha256:hash(binary),runtimeBinding:runtimeBindingPath,runtimeSha256:hash(runtime),scriptSha256:hash('scripts/engine-product/layered/upper-vertical.ts'),checkpoint,first,continued:a};
 writeFileSync(join(output,'result.json'),JSON.stringify(receipt,null,2));console.log(JSON.stringify({status:'PASS',output,checks:receipt.checks}));
} finally {await restored?.close();await studio.close();manager.closeProject();}
