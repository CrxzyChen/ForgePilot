/** Acceptance recipe: returns source text for ordinary editing; never writes a project. */
export function sceneGameplaySource(manifest:any, scene:any) {
 const actors=scene.objects.filter((o:any)=>o.name==='Actor');
 if(actors.length!==2)throw Error('Create and instantiate Actor through authoring first');
 const menu=scene.objects.find((o:any)=>o.name==='Menu');
 const ui=menu.components.find((c:any)=>c.type==='ui:state');
 const bindings=actors.map((o:any)=>({system:'game:actor',object:o.id,state:o.components.find((c:any)=>c.type==='core:transform2d').id}));
 const m=structuredClone(manifest);
 m.modules=[{id:'game:play',source:'scripts/play.ts'}];
 m.systems=[{id:'game:menu',module:'game:play',export:'menu',object_namespace:null,writable:[{object:menu.id,component:ui.id}]},{id:'game:flow',module:'game:play',export:'flow',object_namespace:null,writable:[]},{id:'game:actor',module:'game:play',export:'actor',object_namespace:null,writable:bindings.map((b:any)=>({object:b.object,component:b.state}))}];
 m.behaviors={version:'native-object-behavior/2',bindings};
 m.persistence='native-persistence-mailbox/2';
 m.input_actions={'input:play':'number','input:menu':'number','input:move':'number','input:primary-action':'number'};
 m.game_pause={version:'native-game-pause/1',owner:'game:menu',systems:{'game:menu':'control','game:flow':'gameplay','game:actor':'gameplay'},actions:{'input:play':'gameplay','input:menu':'control','input:move':'gameplay','input:primary-action':'control'},events:{'game:life':'gameplay','game:status':'control'}};
 m.game_flow={version:'native-game-flow/1',schema:'game:progress/1',system:'game:flow',fields:{coins:{kind:'number',default:0,carry_on_restart:true},health:{kind:'number',default:10,carry_on_restart:false},stage:{kind:'number',default:0,carry_on_restart:true}}};
 m.ui={version:'native-ui-catalog/4',source:'ui/catalog.json'};
 const node=(id:string,kind:string,text:string,y:number)=>({id,parent:null,kind,anchors_min:[0,0],anchors_max:[0,0],offsets:[24,y,600,y+48],visible:true,enabled:true,clip_children:false,text});
 const files:Record<string,string>={};const put=(p:string,v:unknown)=>files[p]=JSON.stringify(v,null,2)+'\n';
 put('scripts/runtime.json',m);
 put('input/actions.json',{schemaVersion:'1.0.0',actions:[{id:'input:play',bindings:['Space']},{id:'input:menu',bindings:['Escape']},{id:'input:move',bindings:['KeyD']},{id:'input:primary-action',bindings:[]}]});
 put('ui/catalog.json',{version:'native-ui-catalog/4',entry:'ui:main',documents:[{id:'ui:main',source:'ui/main.json',bindings:[{node:'pause',action:'input:primary-action'}],stateBindings:[{node:'status',key:{object:menu.id,component:ui.id},maxTextBytes:256}]}]});
 put('ui/main.json',{version:'native-ui-document/1',nodes:[node('status','label','Ready',24),node('pause','button','Pause / Resume',90)]});
 files['scripts/play.ts']=`import {defineBehavior,defineSystem} from '@aigame/sdk';
export const actor=defineBehavior({
 onInitialize(ctx){ctx.emit('game:life',{hook:'init',object:ctx.behavior!.object});},
 onEnable(ctx){ctx.emit('game:life',{hook:'enable',object:ctx.behavior!.object});},
 onRestore(ctx){ctx.emit('game:life',{hook:'restore',object:ctx.behavior!.object});},
 onDestroy(ctx){if(!ctx.behavior!.retired||'writeField' in ctx)throw Error('retired authority');ctx.emit('game:life',{hook:'destroy'});},
 onFixedUpdate(ctx){const b=ctx.behavior!;if(b.version!=='native-object-behavior/2')throw Error('behavior selection');ctx.writeField(b.object,b.stateComponent,'/position/x',Number(ctx.readField(b.object,b.stateComponent,'/position/x'))+0.001+Number(ctx.readInput('input:move')||0)*0.001);}
});
export const menu=defineSystem({onEvent(e,ctx){if(e.type==='game:status'){const s=(ctx.getState()??{}) as any;s.status=e.payload;ctx.setState(s);}},onFixedUpdate(ctx){
 const s=(ctx.getState()??{}) as any,c=ctx.getGamePause!();s.ticks=(s.ticks??0)+1;
 const x=ctx.readField(${JSON.stringify(bindings[0].object)},${JSON.stringify(bindings[0].state)},'/position/x');
 if(c.paused){if(s.frozen===undefined){s.frozen=x;s.clock=c.gameplayTick;s.pausedTicks=0;}if(s.frozen!==x||s.clock!==c.gameplayTick)throw Error('pause leaked');s.pausedTicks++;}else delete s.frozen;
 const a=Number(ctx.readInput('input:menu')||0);if(a!==s.last){s.last=a;if(a===1)ctx.setGamePaused!(true);if(a===2){if(!c.paused||s.pausedTicks<2)throw Error('resume without pause');s.resumed=true;ctx.setGamePaused!(false);}}
 if(ctx.inputEvents().some(e=>e.action==='input:primary-action'&&Number(e.value)===1))ctx.setGamePaused!(!c.paused);
 ctx.writeField(${JSON.stringify(menu.id)},${JSON.stringify(ui.id)},'/text',(c.paused?'Paused':'Running')+' / '+(s.status??'Space: collect, next, restart')+' / gameplay '+c.gameplayTick);ctx.setState(s);
}});
export const flow=defineSystem({
 onEvent(e,ctx){if(e.type==='game:life'){const s=(ctx.getState()??{}) as any,h=(e.payload as any).hook;s[h]=(s[h]??0)+1;ctx.setState(s);}},
 onFixedUpdate(ctx){const s=(ctx.getState()??{}) as any,p=ctx.getGameState!() as any;const raw=Number(ctx.readInput('input:play')||0),a=raw===1?p.stage+1:raw;
 if(raw!==s.last){s.last=raw;
  if(a===1){if(p.stage!==0)throw Error('goal source');ctx.setGameState!({coins:3,health:7,stage:1});s.won=true;}
  if(a===2){if(p.coins!==3||p.stage!==1)throw Error('win goal');ctx.setGameState!({...p,stage:2});ctx.requestGameFlow!('game:second','continue');}
  if(a===3){if(p.coins!==3||p.health!==7||p.stage!==2)throw Error('continue handoff');ctx.setGameState!({...p,health:0,stage:3});ctx.requestGameFlow!('game:second','restart');}
  if(a===4){if(p.coins!==3||p.health!==10||p.stage!==3||s.init!==2||s.enable!==2)throw Error('restart/lifecycle '+JSON.stringify({p,s}));s.verified=true;s.save=ctx.requestSave!('verified');}
 }
 if(s.save){const r=ctx.takePersistenceResult!(s.save);if(r){if(r.outcome.status!=='saved')throw Error('save failed');delete s.save;}}
 if(ctx.tick%20===0)ctx.emit('game:status','coins '+p.coins+' / health '+p.health+' / stage '+p.stage);ctx.setState(s);
 }});\n`;
 return files;
}
