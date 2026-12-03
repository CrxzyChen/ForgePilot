import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {sceneSaveState} from './engine/scene-save-state.ts';
const text=v=>JSON.stringify(v,null,2)+'\n';
/** A small original WAV asset, prepared before the menu authoring transaction. */
export function preparePauseTone(root){
 mkdirSync(join(root,'audio'),{recursive:true});
 const frames=8000,b=Buffer.alloc(44+frames*2);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(8000,24);b.writeUInt32LE(16000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(frames*2,40);
 for(let i=0;i<frames;i++)b.writeInt16LE(Math.round(Math.sin(i*Math.PI*2*330/8000)*1200),44+i*2);
 const p=join(root,'assets/pause-tone.wav');mkdirSync(dirname(p),{recursive:true});writeFileSync(p,b);
}
/** Ordinary editable source changes: original gameplay remains in its own domain. */
export function pauseCompositionSource(root,sdkContent){
 const read=p=>JSON.parse(readFileSync(join(root,p),'utf8')),files={},put=(p,v)=>files[p]=typeof v==='string'?v:text(v);
 if(sdkContent!==undefined)put('scripts/game-sdk.d.ts',sdkContent);
 const catalog=existsSync(join(root,'scripts/scenes.json'))?read('scripts/scenes.json'):null;
 const manifests=[...new Set(['scripts/runtime.json',...Object.values(catalog?.scenes??{}).map(s=>s.manifest)])];
 const scenePaths=new Set(),clockPaths=new Set(),resourcePaths=new Set();
 const voice=(id)=>({schemaVersion:'native-audio-voice/1',voiceId:id,clipId:'clip:pause-tone',busId:'bus:master',anchorTick:0,positionUnits:0,playSequence:0,playing:false,loop:true,volume:.15});
 const clockKey={object:'pause:menu',component:'pause:clock'},voiceKey={object:'pause:menu',component:'pause:voice'};
 let gameInstances;
 for(const p of manifests){
  const m=read(p),clocks=read(m.animation.source);gameInstances=clocks.bindings.map(b=>b.id);
  if(m.audio||m.game_pause)throw Error('Use an explicit source migration for already selected audio/pause');
  m.modules.push({id:'pause:module',source:'scripts/pause-menu.ts'});
  m.systems.push({id:'pause:menu',module:'pause:module',export:'menu',writable:[clockKey,voiceKey,{object:'pause:menu',component:'pause:ui'}],object_namespace:null},
   {id:'pause:game-audio',module:'pause:module',export:'gameAudio',writable:[{object:'pause:game-audio',component:'pause:voice'}],object_namespace:null});
  m.input_actions['input:pause-menu']='number';m.input_actions['input:pause-toggle']='number';
  m.game_pause={version:'native-game-pause/2',owner:'pause:menu',systems:Object.fromEntries(m.systems.map(s=>[s.id,s.id==='pause:menu'?'control':'gameplay'])),actions:Object.fromEntries(Object.keys(m.input_actions).map(id=>[id,id.startsWith('input:pause-')?'control':'gameplay'])),events:{},outputs:{animations:Object.fromEntries([...gameInstances.map(id=>[id,'gameplay']),['animation-instance:pause-menu','control']]),audio:{'voice:pause-game':'gameplay','voice:pause-menu':'control'}}};
  m.audio={version:'native-scene-audio/2',source:'audio/pause-voices.json'};m.persistence='native-persistence-mailbox/2';
  if(!clockPaths.has(m.animation.source)){clockPaths.add(m.animation.source);clocks.bindings.push({id:'animation-instance:pause-menu',key:clockKey,animation:clocks.catalog[0].id});put(m.animation.source,clocks);}
  if(!resourcePaths.has(m.resource_catalog)){resourcePaths.add(m.resource_catalog);const r=read(m.resource_catalog);r.resources.push({id:'clip:pause-tone',kind:'audio',projectPath:'assets/pause-tone.wav',sourceHash:createHash('sha256').update(readFileSync(join(root,'assets/pause-tone.wav'))).digest('hex')});put(m.resource_catalog,r);}
  if(!scenePaths.has(m.scene)){scenePaths.add(m.scene);const scene=read(m.scene),add=(id,components)=>scene.objects.push({id,name:id,parentId:null,enabled:true,visible:true,order:500,components:components.map(([type,id,data])=>({id,type,data,enabled:true}))});
   add('pause:menu',[
    ['animation:clock','pause:clock',{schemaVersion:'animation-instance/1',instanceId:'animation-instance:pause-menu',animationId:clocks.catalog[0].id,clipId:clocks.catalog[0].clips[0].id,simulationTicksPerSecond:60,anchorTick:0,positionTick:0,speedNumerator:1,speedDenominator:1,playing:true,loop:true}],
    ['audio:voice','pause:voice',voice('voice:pause-menu')],['ui:state','pause:ui',{schemaVersion:'native-ui-state/1',text:'Pause menu ready',visible:true,enabled:true}]]);
   // Reuse the admitted clock schema's exact version instead of inventing one.
   scene.objects.at(-1).components[0].data.schemaVersion=scene.objects.flatMap(o=>o.components).find(c=>c.type==='animation:clock'&&c.data.instanceId!=='animation-instance:pause-menu').data.schemaVersion;
   add('pause:game-audio',[['audio:voice','pause:voice',voice('voice:pause-game')]]);
   add('pause:output',[['audio:bus','pause:bus',{schemaVersion:'native-audio-bus/1',busId:'bus:master',volume:1,muted:false}],['audio:listener','pause:listener',{schemaVersion:'native-audio-listener/1',position:{x:0,y:0,z:0}}]]);
   put(m.scene,scene);
  }put(p,m);
 }
 put('audio/pause-voices.json',{version:'native-audio-bindings/2',buses:[{id:'bus:master',key:{object:'pause:output',component:'pause:bus'}}],listener:{object:'pause:output',component:'pause:listener'},voices:[{id:'voice:pause-game',key:{object:'pause:game-audio',component:'pause:voice'},emitter:null},{id:'voice:pause-menu',key:voiceKey,emitter:null}]});
 const input=read('input/actions.json');input.actions.push({id:'input:pause-toggle',bindings:['Escape']},{id:'input:pause-menu',bindings:[]});put('input/actions.json',input);
 const ui=read('ui/main.json'),label=ui.nodes.find(n=>n.kind==='label'),button=ui.nodes.find(n=>n.kind==='button');
 ui.nodes.push({...structuredClone(label),id:'pause-status',text:'Pause menu ready',offsets:[20,480,-20,550]},
  {...structuredClone(button??label),id:'pause-toggle',kind:'button',text:'Pause / Resume',offsets:[20,555,310,615]});put('ui/main.json',ui);
 const uc=read('ui/catalog.json');uc.documents[0].bindings.push({node:'pause-toggle',action:'input:pause-toggle'});uc.documents[0].stateBindings.push({node:'pause-status',key:{object:'pause:menu',component:'pause:ui'},maxTextBytes:256});put('ui/catalog.json',uc);
 put('scripts/pause-menu.ts',`import {defineSystem,type SemanticId} from '@aigame/sdk';
const instances=${JSON.stringify(gameInstances)} as SemanticId[];
export const gameAudio=defineSystem({onFixedUpdate(ctx){if(ctx.getGamePause!().gameplayTick===0)ctx.controlAudio!({voice:'voice:pause-game',control:{op:'play',clip:'clip:pause-tone',looping:true}});}});
export const menu=defineSystem({onFixedUpdate(ctx){
 const c=ctx.getGamePause!(),s=(ctx.getState()??{}) as any;
 const clocks=instances.map(id=>ctx.readAnimation!(id).absoluteTick),audio=ctx.readAudio!('voice:pause-game'),menu=ctx.readAnimation!('animation-instance:pause-menu');
 if(c.paused){if(s.frozen===undefined){s.frozen=clocks;s.frozenAudio=audio.frame;s.pausedTicks=0;s.menuAtPause=menu.absoluteTick;}
  if(clocks.some((n,i)=>n!==s.frozen[i])||audio.frame!==s.frozenAudio)throw Error('gameplay advanced during pause');s.pausedTicks++;s.controlAdvanced=menu.absoluteTick>s.menuAtPause;
 }else{delete s.frozen;}
 if(ctx.tick===0)ctx.controlAudio!({voice:'voice:pause-menu',control:{op:'play',clip:'clip:pause-tone',looping:true}});
 if(ctx.inputEvents().some(e=>e.action==='input:pause-toggle'&&Number(e.value)===1))ctx.setGamePaused!(!c.paused);
 const action=Number(ctx.readInput('input:pause-menu')||0);if(action!==s.last){s.last=action;
  if(action===1)ctx.setGamePaused!(true);
  if(action===2){if(!c.paused||s.pausedTicks<2||!s.controlAdvanced)throw Error('pause not observed');s.savedTick=c.gameplayTick;s.save=ctx.requestSave!('pause');}
  if(action===3)ctx.requestLoad!('pause');
  if(action===4){if(!c.paused||(!s.loadedPaused&&c.gameplayTick!==s.savedTick))throw Error('paused restore time');s.loadedPaused=true;ctx.setGamePaused!(false);}
  if(action===5){if(c.paused||!s.loadedPaused||c.gameplayTick<=s.savedTick)throw Error('resume time');s.verified=true;s.save=ctx.requestSave!('composition');}
  if(action===6)ctx.requestLoad!('composition');
  if(action===7){if(!c.paused||s.pausedTicks<2)throw Error('exit pause');s.exitproof=true;s.save=ctx.requestSave!('exitproof');}
 }
 if(s.save){const r=ctx.takePersistenceResult!(s.save);if(r){if(r.outcome.status!=='saved')throw Error('save failed');delete s.save;}}
 if(ctx.tick%6===0)ctx.writeField('pause:menu','pause:ui','/text',(c.paused?'Paused ':'Running ')+'.'.repeat(Math.floor(menu.absoluteTick/6)%4)+' menu '+Math.floor(menu.absoluteTick)+' / game '+c.gameplayTick);
 s.clock=c;s.globalTick=ctx.tick;s.menu=menu.absoluteTick;s.menuFrame=ctx.readAudio!('voice:pause-menu').frame;s.gameFrame=audio.frame;ctx.setState(s);
}});\n`);
 return files;
}
export function compositionTape(reopen=false){const actions=reopen?[6,1,7]:[1,2,3,4,1,4,5];return{version:'native-input-replay/1',events:actions.flatMap((value,i)=>[{atMs:4000+i*2500,action:'input:pause-menu',value},{atMs:4400+i*2500,action:'input:pause-menu',value:0}])};}
export function compositionState(v){if(v?.version==='native-physics-persistent-save/1'||v?.physicsCheckpoint)return compositionState(sceneSaveState(v).state);if(v?.state?.game_pause)return{clock:v.state.game_pause.clock,menu:v.state.systems['pause:menu']};for(const x of Object.values(v??{})){if(x&&typeof x==='object'){const s=compositionState(x);if(s)return s;}else if(typeof x==='string'&&x.startsWith('{')){try{const s=compositionState(JSON.parse(x));if(s)return s;}catch{}}}return null;}
export function assertComposition(assert,state,reopen=false){assert(state);assert.equal(state.clock.version,'native-game-pause/2');assert(state.menu[reopen?'exitproof':'verified']);assert(state.menu.controlAdvanced);assert(state.menu.pausedTicks>=2);assert.equal(state.clock.paused,reopen);assert(state.menu.loadedPaused);assert(state.menu.globalTick>state.clock.gameplay_tick);}
