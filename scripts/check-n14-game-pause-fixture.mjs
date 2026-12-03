import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fontFixture} from './engine-product/fonts/fixture.mjs';
export function pauseFixture(root){
 const f=fontFixture(root),put=(p,v)=>writeFileSync(join(root,p),JSON.stringify(v,null,2)+'\n');
 const m=JSON.parse(readFileSync(join(root,'scripts/runtime.json'))),scene=JSON.parse(readFileSync('fixtures/r10/native-render-2d/scenes/main.game.json'));
 for(const o of scene.objects)for(const c of o.components)if(c.type==='render:shape2d')c.data.shape='rectangle';
 scene.id='fixture:pause';scene.objects.push({id:'fixture:menu',name:'Menu',enabled:true,visible:true,parentId:null,order:10,components:[{id:'instance:ui',type:'ui:state',enabled:true,data:{schemaVersion:'native-ui-state/1',text:'Running',visible:true,enabled:true}}]});
 m.builtin_components=[...new Set([...m.builtin_components,...scene.objects.flatMap(o=>o.components.map(c=>c.type).filter(t=>t!=='ui:state'))])];
 m.input_actions={'input:menu':'number','input:move':'number','input:primary-action':'number'};
 put('input/actions.json',{schemaVersion:'1.0.0',actions:[{id:'input:menu',bindings:[]},{id:'input:move',bindings:['KeyD']},{id:'input:primary-action',bindings:['Space']}]});
 m.modules=[{id:'fixture:pause',source:'scripts/pause.ts'}];m.systems=[{id:'fixture:menu',module:'fixture:pause',export:'menu',object_namespace:null,writable:[{object:'fixture:menu',component:'instance:ui'}]},{id:'fixture:play',module:'fixture:pause',export:'play',object_namespace:null,writable:[{object:'fixture:actor',component:'instance:transform'}]}];
 m.game_pause={version:'native-game-pause/1',owner:'fixture:menu',systems:{'fixture:menu':'control','fixture:play':'gameplay'},actions:{'input:menu':'control','input:move':'gameplay','input:primary-action':'control'},events:{'fixture:notice':'gameplay'}};
 m.persistence='native-persistence-mailbox/2';
 const label={...f.doc.nodes[0],id:'status',text:'Running'},button={...f.doc.nodes[1],id:'toggle',kind:'button',text:'Pause / Resume',offsets:[24,140,350,205]};
 f.doc.nodes=[label,button];f.catalog.documents[0].bindings=[{node:'toggle',action:'input:primary-action'}];f.catalog.documents[0].stateBindings=[{node:'status',key:{object:'fixture:menu',component:'instance:ui'},maxTextBytes:256}];
 put('ui/main.json',f.doc);put('ui/catalog.json',f.catalog);put(m.scene,scene);put('scripts/runtime.json',m);
 const other=structuredClone(m);other.scene='scenes/other.game.json';const otherScene=structuredClone(scene);otherScene.id='fixture:other';put(other.scene,otherScene);put('scripts/other.json',other);
 put('scripts/scenes.json',{version:'native-scene-catalog/1',scenes:{'fixture:pause':{manifest:'scripts/runtime.json'},'fixture:other':{manifest:'scripts/other.json'}}});
 writeFileSync(join(root,'scripts/pause.ts'),`import {defineSystem} from '@aigame/sdk';
export const play=defineSystem({onFixedUpdate(ctx){const x=Number(ctx.readField('fixture:actor','instance:transform','/position/x'));ctx.writeField('fixture:actor','instance:transform','/position/x',x+Number(ctx.readInput('input:move')||0)*0.001);const s=(ctx.getState()??{}) as any;ctx.setState({updates:(s.updates??0)+1,clock:ctx.getGamePause!(),input:ctx.readInput('input:move')});}});
export const menu=defineSystem({onFixedUpdate(ctx){
 const c=ctx.getGamePause!(),s=(ctx.getState()??{}) as any,x=ctx.readField('fixture:actor','instance:transform','/position/x');s.menuTicks=(s.menuTicks??0)+1;
 if(c.paused){if(s.freeze===undefined){s.freeze=x;s.frozenTick=c.gameplayTick;s.pausedTicks=0;}if(s.freeze!==x||s.frozenTick!==c.gameplayTick)throw Error('gameplay moved during pause');s.pausedTicks++;}else{delete s.freeze;}
 if(ctx.inputEvents().some(e=>e.action==='input:primary-action'&&Number(e.value)===1))ctx.setGamePaused!(!c.paused);
 const action=Number(ctx.readInput('input:menu')||0);if(action!==s.last){s.last=action;
  if(action===1)ctx.setGamePaused!(true);
  if(action===2){if(!c.paused||s.pausedTicks<2)throw Error('pause not observed');s.savedTick=c.gameplayTick;s.save=ctx.requestSave!('flow');}
  if(action===3)ctx.requestLoad!('flow');
  if(action===4){if(!c.paused||c.gameplayTick!==s.savedTick)throw Error('paused load changed time');s.loadedPaused=true;ctx.setGamePaused!(false);}
  if(action===5){if(c.paused||!s.loadedPaused||c.gameplayTick<=s.savedTick)throw Error('resume time');s.verified=true;s.save=ctx.requestSave!('verified');}
  if(action===6)ctx.requestLoad!('verified');
  if(action===7){if(!c.paused||s.pausedTicks<2)throw Error('exit pause');s.exitproof=true;s.save=ctx.requestSave!('exitproof');}
  if(action===8)ctx.requestScene!('fixture:other');
 }
 if(s.save){const r=ctx.takePersistenceResult!(s.save);if(r){if(r.outcome.status!=='saved')throw Error('save failed');delete s.save;}}
 if(ctx.tick%20===0)ctx.writeField('fixture:menu','instance:ui','/text',(c.paused?'Paused ':'Running ')+s.menuTicks+' / gameplay '+c.gameplayTick);
 s.clock=c;s.globalTick=ctx.tick;ctx.setState(s);
}});\n`);
 return {root,manifest:m,script:join(root,'scripts/pause.ts')};
}
export function pauseState(value){if(value?.state?.game_pause)return {clock:value.state.game_pause.clock,menu:value.state.systems['fixture:menu'],play:value.state.systems['fixture:play'],pending:value.state.pending_events};for(const v of Object.values(value??{})){if(v&&typeof v==='object'){const r=pauseState(v);if(r)return r;}if(typeof v==='string'&&v.startsWith('{')){try{const r=pauseState(JSON.parse(v));if(r)return r;}catch{}}}return null;}
export function assertPauseState(assert,s,reopen){assert(s);assert(s.menu.menuTicks>0);assert.equal(s.clock.paused,reopen);assert(s.menu[reopen?'exitproof':'verified']);assert(s.menu.pausedTicks>=2);if(!reopen){assert(s.menu.loadedPaused);assert(s.clock.gameplay_tick>s.menu.savedTick);}assert(s.menu.globalTick>=s.clock.gameplay_tick-1);}
