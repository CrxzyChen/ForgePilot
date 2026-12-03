import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {compositionTape as dynamicTape,compositionState as dynamicState,assertComposition as assertDynamic} from './n15-dynamic-behavior-source.mjs';
import {sceneSaveState} from './engine/scene-save-state.ts';
/** Ordinary project migration: one progress owner, explicit shapes, no JSON strings. */
export function structuredProgressSource(root,sdkContent){
 const read=p=>JSON.parse(readFileSync(join(root,p),'utf8')),files={},put=(p,v)=>files[p]=typeof v==='string'?v:JSON.stringify(v,null,2)+'\n';
 put('scripts/game-sdk.d.ts',sdkContent);
 const manifests=[...new Set(['scripts/runtime.json',...Object.values(read('scripts/scenes.json').scenes).map(s=>s.manifest)])];
 const inventory={kind:'array',max_items:128,items:{kind:'record',fields:{id:{kind:'string',max_bytes:64},quantity:{kind:'number'},equipped:{kind:'boolean'}}}};
 const quests={kind:'array',max_items:64,items:{kind:'record',fields:{id:{kind:'string',max_bytes:64},done:{kind:'boolean'},goals:{kind:'array',max_items:8,items:{kind:'number'}}}}};
 const scenes=new Set();
 for(const p of manifests){const m=read(p);if(m.game_flow.version!=='native-game-flow/1')throw Error('Explicit scalar source migration required');
  m.game_flow.version='native-game-flow/2';m.game_flow.schema='game:structured-progress/2';for(const f of Object.values(m.game_flow.fields)){f.shape=f.kind==='string'?{kind:'string',max_bytes:8192}:{kind:f.kind};delete f.kind;}
  m.game_flow.fields.inventory={shape:inventory,default:[],carry_on_restart:true};m.game_flow.fields.quests={shape:quests,default:[],carry_on_restart:false};
  m.input_actions['input:progress']='number';m.game_pause.actions['input:progress']='gameplay';
  m.systems.find(s=>s.id===m.game_flow.system).writable.push({object:'game:menu',component:'progress:ui'});
  if(!scenes.has(m.scene)){scenes.add(m.scene);const scene=read(m.scene);scene.objects.find(o=>o.id==='game:menu').components.push({id:'progress:ui',type:'ui:state',enabled:true,data:{schemaVersion:'native-ui-state/1',text:'Inventory 0 / Quests 0',visible:true,enabled:true}});put(m.scene,scene);}put(p,m);
 }
 const input=read('input/actions.json');input.actions.push({id:'input:progress',bindings:['KeyI']});put('input/actions.json',input);
 const ui=read('ui/main.json'),label=ui.nodes.find(n=>n.kind==='label'),button=ui.nodes.find(n=>n.kind==='button');ui.nodes.push({...structuredClone(label),id:'progress-status',parent:'wave-panel',text:'Inventory 0 / Quests 0',offsets:[20,190,-20,250]}, {...structuredClone(button),id:'progress-fill',parent:'wave-panel',text:'Fill inventory / quests (I)',offsets:[20,255,390,315]});ui.nodes.find(n=>n.id==='wave-panel').offsets[3]=355;put('ui/main.json',ui);
 const catalog=read('ui/catalog.json');catalog.documents[0].bindings.push({node:'progress-fill',action:'input:progress'});catalog.documents[0].stateBindings.push({node:'progress-status',key:{object:'game:menu',component:'progress:ui'},maxTextBytes:256});put('ui/catalog.json',catalog);
 let script=readFileSync(join(root,'scripts/save-recovery.ts'),'utf8').replace("import {defineSystem}","import {defineSystem,type GameProgressRecord}");
 script=script.replace('export const saveRecovery=',`type Progress=GameProgressRecord & {coins:number;stage:number;inventory:{id:string;quantity:number;equipped:boolean}[];quests:{id:string;done:boolean;goals:number[]}[]};
const seed=(s:Progress):Progress=>({...s,inventory:Array.from({length:64},(_,i)=>({id:'item:'+i,quantity:i+1,equipped:i===0})),quests:Array.from({length:32},(_,i)=>({id:'quest:'+i,done:i%2===0,goals:[1,2,3,4]}))});
const check=(s:Progress,items:number,quests:number)=>{if(s.inventory.length!==items||s.quests.length!==quests||(items&&s.inventory[63].quantity!==64)||(quests&&s.quests[31].goals[3]!==4))throw Error('Structured progress handoff mismatch');};
export const saveRecovery=`);
 script=script.replace('ctx.setGameState({coins,stage:coins===3?2:0})','ctx.setGameState({...ctx.getGameState<Progress>(),coins,stage:coins===3?2:0})');
 script=script.replace(' const coins=Number(ctx.getGameState().coins);',` const progressAction=Number(ctx.readInput('input:progress')||0);const last=Number((state as any).progressLast||0);(state as any).progressLast=progressAction;
 if(progressAction&&progressAction!==last){const s=ctx.getGameState<Progress>();
  if(progressAction===1)ctx.setGameState(seed(s));
  if(progressAction===2){check(s,64,32);ctx.requestGameFlow('fixture:recovered','continue');}
  if(progressAction===3){check(s,64,32);ctx.requestGameFlow('chapter:room1','restart');}
  if(progressAction===4){check(s,64,0);ctx.requestGameFlow('fixture:recovered','new_game');}
  if(progressAction===5){check(s,0,0);ctx.setGameState(seed(s));}
  if(progressAction===6){check(s,64,32);state.pending=ctx.requestSave('progress');}
  if(progressAction===7){ctx.setGameState({...s,inventory:[],quests:[]});ctx.requestLoad('progress');}
  if(progressAction===8){check(s,64,32);state.pending=ctx.requestSave('progressproof');}
  if(progressAction===9)ctx.requestLoad('progress');
  if(progressAction===10){check(s,64,32);state.pending=ctx.requestSave('progress-exit');}
 }
 const progress=ctx.getGameState<Progress>();ctx.writeField('game:menu','progress:ui','/text','Inventory '+progress.inventory.length+' / Quests '+progress.quests.length);
 const coins=Number(ctx.getGameState().coins);`);put('scripts/save-recovery.ts',script);
 return files;
}
export function compositionTape(reopen=false){
 const tape=dynamicTape(reopen),shift=reopen?8000:24000;for(const e of tape.events)e.atMs+=shift;
 // Functional settlement, not a latency qualification; preserve the older 400ms tape.
 for(const e of tape.events)if(e.action==='input:pause-menu'&&e.value===0)e.atMs+=1600;
 const actions=reopen?[9,10]:[1,2,3,4,5,6,7,8];for(let i=0;i<actions.length;i++)tape.events.push({atMs:2000+i*2800,action:'input:progress',value:actions[i]},{atMs:4200+i*2800,action:'input:progress',value:0});
 tape.events.sort((a,b)=>a.atMs-b.atMs);return tape;
}
function checkpoint(v){if(v?.version==='native-physics-persistent-save/1'||v?.physicsCheckpoint)return checkpoint(sceneSaveState(v).state);if(v?.state?.persistence?.game_flow&&Array.isArray(v.components))return v;for(const x of Object.values(v??{})){if(x&&typeof x==='object'){const p=checkpoint(x);if(p)return p;}else if(typeof x==='string'&&x.startsWith('{')){try{const p=checkpoint(JSON.parse(x));if(p)return p;}catch{}}}return null;}
export function progressState(v){return checkpoint(v)?.state.persistence.game_flow;}
export function assertProgress(assert,v){const p=progressState(v);assert(p);assert.equal(p.definition.version,'native-game-flow/2');assert.equal(p.values.inventory.length,64);assert.equal(p.values.quests.length,32);for(let i=0;i<64;i++)assert.deepEqual(p.values.inventory[i],{id:'item:'+i,quantity:i+1,equipped:i===0});for(let i=0;i<32;i++)assert.deepEqual(p.values.quests[i],{id:'quest:'+i,done:i%2===0,goals:[1,2,3,4]});}
export function compositionState(v){return {...dynamicState(v),progress:progressState(v)};}
export function assertComposition(assert,state,reopen=false){assertDynamic(assert,state,reopen);assertProgress(assert,{state:{persistence:{game_flow:state.progress}},components:[]});}
