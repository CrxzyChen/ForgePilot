import {ProjectManager} from '../../../studio/project/project-manager.ts';
import {nativeBuiltinComponents} from '../../../studio/compiler/native-project-contract.ts';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
export function webFixture(parent){
  mkdirSync(parent,{recursive:true});const manager=new ProjectManager({templateRoot:resolve('templates'),storageDirectory:join(parent,'settings'),engineVersion:'0.4.0-preview.1'});
  const {root}=manager.createProject({parentDirectory:parent,directoryName:'web-project',name:'Web Runtime validation',preset:'empty',initializeGit:false});manager.closeProject();
  const put=(p,v)=>writeFileSync(join(root,p),JSON.stringify(v,null,2)+'\n');
  const manifest=JSON.parse(readFileSync(join(root,'scripts/runtime.json')));
  const component=(type,id,patch)=>({id,type,enabled:true,data:{...Object.fromEntries(nativeBuiltinComponents([type],'game-project/9')[0].fields.map(f=>[f.name,structuredClone(f.default)])),...patch}});
  const objects=[{id:'web:camera',name:'Camera',parentId:null,enabled:true,visible:true,locked:false,order:0,components:[component('core:transform2d','web:camera-transform',{position:{x:320,y:180}}),component('render:camera2d','web:camera-view',{zoom:0.05,primary:true,clearColor:'#18202b'})]},{id:'web:box',name:'Box',parentId:null,enabled:true,visible:true,locked:false,order:0,components:[
    component('core:transform2d','web:transform',{position:{x:160,y:240}}),component('render:shape2d','web:shape',{shape:'rectangle',size:{x:64,y:48},color:'#49cddd',layer:0})]}];
  put('scenes/main.game.json',{schemaVersion:'2.0.0-alpha.1',id:'web:scene',name:'Web scene',space:'2d',objects});
  Object.assign(manifest,{version:'game-project/9',rendering:{version:'native-scene-render/1'},builtin_components:['core:transform2d','render:shape2d','render:camera2d'],prefabs:[],modules:[{id:'web:module',source:'scripts/web.ts'}],systems:[{id:'web:system',module:'web:module',export:'update',object_namespace:null,writable:[{object:'web:box',component:'web:transform'}]}],input_actions:{'move:right':'boolean','move:left':'boolean','action:save':'boolean','action:load':'boolean'},persistence:'native-persistence-mailbox/1'});
  put('scripts/runtime.json',manifest);put('capabilities/components.json',{schemaVersion:'2.0.0-alpha.1',components:[]});
  put('input/actions.json',{actions:Object.keys(manifest.input_actions).map(id=>({id,bindings:[]}))});
  writeFileSync(join(root,'scripts/web.ts'),`import {defineSystem} from '@aigame/sdk';
let local=0;
export const update=defineSystem({onFixedUpdate(ctx){
  if(local++!==0)throw Error('module local leaked');
  const state=(ctx.getState()??{}) as {saveDown?:boolean,loadDown?:boolean,request?:ReturnType<NonNullable<typeof ctx.requestSave>>,outcome?:unknown};
  const x=ctx.readField('web:box','web:transform','/position/x') as number;
  const dx=(ctx.readInput('move:right')?2:0)-(ctx.readInput('move:left')?2:0);
  if(dx)ctx.writeField('web:box','web:transform','/position/x',Math.max(32,Math.min(608,x+dx)));
  const save=!!ctx.readInput('action:save'),load=!!ctx.readInput('action:load');
  if(save&&!state.saveDown)state.request=ctx.requestSave!('sdk');
  if(load&&!state.loadDown)ctx.requestLoad!('sdk');
  if(state.request){const outcome=ctx.takePersistenceResult!(state.request);if(outcome){state.outcome=outcome;delete state.request;}}
  state.saveDown=save;state.loadDown=load;ctx.setState(state);
}});\n`);
  return {root,options:{width:640,height:360,inputBindings:{ArrowRight:'move:right',ArrowLeft:'move:left',KeyS:'action:save',KeyL:'action:load',MouseLeft:'action:save'}}};
}
if(process.argv[1]===new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1')){const f=webFixture(resolve(process.argv[2]));writeFileSync(join(process.argv[2],'web-options.json'),JSON.stringify(f.options));console.log(f.root)}
