import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {compositionTape as pauseTape,compositionState as pauseState,assertComposition as assertPause} from './n15-pause-composition-source.mjs';
import {sceneSaveState} from './engine/scene-save-state.ts';
/** Ordinary editable prefab, schema, script and UI sources; never compiled IDs. */
export function dynamicBehaviorSource(root,sdkContent){
 const read=p=>JSON.parse(readFileSync(join(root,p),'utf8')),files={},put=(p,v)=>files[p]=typeof v==='string'?v:JSON.stringify(v,null,2)+'\n';
 put('scripts/game-sdk.d.ts',sdkContent);
 const fields=['steps','initializations','restores'].map(name=>({name,type:'number',default:0}));
 const registry=read('capabilities/components.json');registry.components.push({type:'wave:state',label:'Prefab actor instance',fields});put('capabilities/components.json',registry);
 put('prefabs/wave.prefab.json',{schemaVersion:'2.0.0-alpha.1',id:'prefab:wave',name:'Dynamic parent and child',rootObjectIds:['source:parent'],objects:['parent','child'].map((role,i)=>({id:'source:'+role,name:role,parentId:i?'source:parent':null,enabled:true,visible:true,order:i,components:[{id:'wave:state',type:'wave:state',enabled:true,data:{steps:0,initializations:0,restores:0}}]}))});
 const manifests=[...new Set(['scripts/runtime.json',...Object.values(read('scripts/scenes.json').scenes).map(s=>s.manifest)])],scenes=new Set();
 for(const p of manifests){const m=read(p);if(m.behaviors)throw Error('Existing behaviors require explicit migration');
  m.modules.push({id:'wave:module',source:'scripts/dynamic-wave.ts'});
  m.systems.push({id:'wave:manager',module:'wave:module',export:'manager',object_namespace:'wave',writable:[{object:'wave:manager',component:'wave:ui'}]},
   {id:'wave:actor',module:'wave:module',export:'actor',object_namespace:null,writable:[]});
  m.behaviors={version:'native-object-behavior/3',templates:['parent','child'].map(role=>({id:'behavior:'+role,system:'wave:actor',prefab:'prefab:wave',object:'source:'+role,state:'wave:state',writable:['wave:state']}))};
  m.prefabs.push('prefabs/wave.prefab.json');m.input_actions['input:wave-toggle']='number';m.game_pause.systems['wave:manager']='gameplay';m.game_pause.systems['wave:actor']='gameplay';m.game_pause.actions['input:wave-toggle']='gameplay';
  if(!scenes.has(m.scene)){scenes.add(m.scene);const scene=read(m.scene);scene.objects.push({id:'wave:manager',name:'Dynamic wave display',parentId:null,enabled:true,visible:true,order:501,components:[{id:'wave:ui',type:'ui:state',enabled:true,data:{schemaVersion:'native-ui-state/1',text:'Creating prefab wave',visible:true,enabled:true}}]});put(m.scene,scene);}put(p,m);
 }
 const input=read('input/actions.json');input.actions.push({id:'input:wave-toggle',bindings:['KeyB']});put('input/actions.json',input);
 const ui=read('ui/main.json'),label=ui.nodes.find(n=>n.kind==='label'),button=ui.nodes.find(n=>n.kind==='button');ui.nodes.push({...structuredClone(ui.nodes.find(n=>n.kind==='panel')),id:'wave-panel',parent:null,anchors_min:[1,0],anchors_max:[1,0],offsets:[-430,12,-12,205]}, {...structuredClone(label),id:'wave-status',parent:'wave-panel',text:'Creating prefab wave',text_style:{...label.text_style,flow:{...label.text_style.flow,max_lines:3}},offsets:[20,8,-20,100]}, {...structuredClone(button),id:'wave-toggle',parent:'wave-panel',text:'Toggle actor wave (B)',offsets:[20,110,390,170]});put('ui/main.json',ui);
 const catalog=read('ui/catalog.json');catalog.documents[0].bindings.push({node:'wave-toggle',action:'input:wave-toggle'});catalog.documents[0].stateBindings.push({node:'wave-status',key:{object:'wave:manager',component:'wave:ui'},maxTextBytes:256});put('ui/catalog.json',catalog);
 put('scripts/dynamic-wave.ts',`import {defineSystem,defineBehavior,type GameContext,type SemanticId} from '@aigame/sdk';
// The source declares two local prefab roles, never the spawned instance IDs.
export const manager=defineSystem({onFixedUpdate(ctx){
 const s=(ctx.getState()??{frame:0,wave:0,created:0,roots:[],members:[],enabled:true,toggles:0,last:0}) as {frame:number;wave:number;created:number;roots:SemanticId[];members:SemanticId[];enabled:boolean;toggles:number;last:number};
 if(s.wave<5&&s.frame%6===0){s.wave++;s.roots=[];s.members=[];for(let i=0;i<64;i++){const id=('wave:actor-'+s.wave+'-'+i) as SemanticId;const mapping=ctx.instantiatePrefab('prefab:wave',id);s.roots.push(id);s.members.push(...Object.values(mapping));s.created+=Object.keys(mapping).length;}}
 if(s.wave<5&&s.frame%6===4){for(const id of s.roots)ctx.destroy(id);s.roots=[];s.members=[];}
 const action=Number(ctx.readInput('input:wave-toggle')||0);if(action&&!s.last&&s.wave===5){s.enabled=!s.enabled;s.toggles++;for(const id of s.roots)ctx.writeObjectState(id,{...ctx.readObject(id).local,enabled:s.enabled});}s.last=action;
 if(s.frame%6===2)ctx.writeField('wave:manager','wave:ui','/text','Prefab wave '+s.wave+' / '+s.members.length+' actors / '+s.created+' created / '+(s.enabled?'active':'disabled'));
 s.frame++;ctx.setState(s);
}});
function own(c:GameContext){const b=c.behavior;if(!b||b.version!=='native-object-behavior/3')throw Error('Behavior/3 required');return b;}
export const actor=defineBehavior({
 onInitialize(c){const b=own(c);if(b.parent&&Number(c.readField(b.parent,'wave:state','/initializations'))!==1)throw Error('parent first');c.writeField(b.object,b.stateComponent,'/initializations',1);},
 onFixedUpdate(c){const b=own(c);c.writeField(b.object,b.stateComponent,'/steps',Number(c.readField(b.object,b.stateComponent,'/steps'))+1);},
 onRestore(c){const b=own(c);c.writeField(b.object,b.stateComponent,'/restores',Number(c.readField(b.object,b.stateComponent,'/restores'))+1);},
 onDestroy(c){if((c.behavior.state as {initializations:number}).initializations!==1)throw Error('retire uninitialized');}
});\n`);
 return files;
}
export function compositionTape(reopen=false){const tape=pauseTape(reopen);if(!reopen)tape.events.push(...[2500,3200].flatMap(atMs=>[{atMs,action:'input:wave-toggle',value:1},{atMs:atMs+150,action:'input:wave-toggle',value:0}]));tape.events.sort((a,b)=>a.atMs-b.atMs);return tape;}
function checkpoint(v){if(v?.version==='native-physics-persistent-save/1'||v?.physicsCheckpoint)return checkpoint(sceneSaveState(v).state);if(v?.state?.behavior&&Array.isArray(v.components))return v;for(const x of Object.values(v??{})){if(x&&typeof x==='object'){const s=checkpoint(x);if(s)return s;}else if(typeof x==='string'&&x.startsWith('{')){try{const s=checkpoint(JSON.parse(x));if(s)return s;}catch{}}}return null;}
export function compositionState(v){const p=checkpoint(v);return {...pauseState(v),dynamic:p?{behavior:p.state.behavior,manager:p.state.systems['wave:manager'],components:p.components.filter(([k])=>k.component==='wave:state')}:null};}
export function assertComposition(assert,state,reopen=false){assertPause(assert,state,reopen);const d=state.dynamic;assert(d);assert.equal(d.behavior.source.version,'native-object-behavior/3');assert.equal(d.behavior.source.templates.length,2);assert(!JSON.stringify(d.behavior.source).includes('wave:actor-'));assert.equal(Object.keys(d.behavior.facts.live).length,128);assert.equal(Object.keys(d.behavior.initialized).length,128);assert.equal(d.behavior.facts.next_generation,641);assert.equal(d.behavior.facts.pending.length,0);assert.equal(d.manager.created,640);assert.equal(d.manager.wave,5);assert(d.manager.enabled);assert.equal(d.manager.toggles,2);assert.equal(d.components.length,128);for(const [,data]of d.components){assert.equal(data.value.initializations,1);assert(data.value.steps>0);assert(data.value.restores>=1);}}
