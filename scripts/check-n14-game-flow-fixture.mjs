import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {composeProject} from '../studio/project/template-composer.ts';
export function gameFlowFixture(root){
  composeProject({destination:root,templateRoot:resolve('templates'),name:'N14 Scene progress',namespace:'n14-flow',engineVersion:'0.4.0-preview.1',preset:'empty-2d'});
  const put=(p,v)=>writeFileSync(join(root,p),JSON.stringify(v,null,2)+'\n');
  const manifest=JSON.parse(readFileSync(join(root,'scripts/runtime.json')));
  const source=JSON.parse(readFileSync('fixtures/r10/native-render-2d/scenes/main.game.json'));
  for(const object of source.objects)for(const component of object.components)if(component.type==='render:shape2d')component.data.shape='rectangle';
  const system={id:'fixture:flow',module:'fixture:flow',export:'run',object_namespace:'fixture',writable:[{object:'fixture:actor',component:'instance:transform'}]};
  manifest.modules=[{id:'fixture:flow',source:'scripts/flow.ts'}];manifest.systems=[system];manifest.input_actions={...manifest.input_actions,'input:flow':'number'};
  manifest.persistence='native-persistence-mailbox/2';
  manifest.game_flow={version:'native-game-flow/1',schema:'fixture:progress/1',system:system.id,fields:{coins:{kind:'number',default:0,carry_on_restart:true},health:{kind:'number',default:10,carry_on_restart:false},stage:{kind:'number',default:0,carry_on_restart:true}}};
  manifest.builtin_components=[...new Set([...manifest.builtin_components,...source.objects.flatMap(o=>o.components.map(c=>c.type))])];
  source.id='fixture:a';manifest.scene='scenes/flow-a.game.json';put(manifest.scene,source);put('scripts/runtime.json',manifest);
  const project=JSON.parse(readFileSync(join(root,'project.aigame.json')));project.entry.scene=manifest.scene;put('project.aigame.json',project);
  const b=structuredClone(manifest);b.scene='scenes/flow-b.game.json';b.game_flow.fields.health.default=20;const sceneB=structuredClone(source);sceneB.id='fixture:b';put(b.scene,sceneB);put('scripts/flow-b.json',b);
  put('scripts/scenes.json',{version:'native-scene-catalog/1',scenes:{'fixture:a':{manifest:'scripts/runtime.json'},'fixture:b':{manifest:'scripts/flow-b.json'}}});
  writeFileSync(join(root,'scripts/flow.ts'),`import {defineSystem} from '@aigame/sdk';
export const run=defineSystem({onFixedUpdate(ctx){
 if(!ctx.getGameState||!ctx.setGameState||!ctx.requestGameFlow||!ctx.requestSave||!ctx.requestLoad||!ctx.takePersistenceResult)throw Error('flow selection missing');
 const progress=ctx.getGameState() as {coins:number;health:number;stage:number};
 const state=(ctx.getState() as {last?:number;save?:string}|null)??{};
 const action=Number(ctx.readInput('input:flow')||0);
 if(state.save){const result=ctx.takePersistenceResult(state.save as never);if(result){if(result.outcome.status!=='saved')throw Error('save failed');delete state.save;}}
 if(action!==state.last){state.last=action;
  if(action===1){if(progress.coins!==0||progress.health!==10)throw Error('new source defaults');ctx.setGameState({coins:7,health:3,stage:1});ctx.requestGameFlow('fixture:b','continue');}
  if(action===2){if(progress.coins!==7||progress.health!==3||progress.stage!==1)throw Error('continue lost state');ctx.setGameState({...progress,stage:2});ctx.requestGameFlow('fixture:b','restart');}
  if(action===3){if(progress.coins!==7||progress.health!==20||progress.stage!==2)throw Error('restart policy');ctx.requestGameFlow('fixture:a','new_game');}
  if(action===4){if(progress.coins!==0||progress.health!==10||progress.stage!==0)throw Error('new game retained progress');ctx.setGameState({coins:19,health:8,stage:4});state.save=ctx.requestSave('flow');}
  if(action===5){if(progress.coins!==19||progress.health!==8||progress.stage!==4)throw Error('save state');ctx.setGameState({coins:99,health:1,stage:5});ctx.requestLoad('flow');}
  if(action===6||action===8){if(progress.coins!==19||progress.health!==8||progress.stage!==4)throw Error('load state differs');state.save=ctx.requestSave(action===6?'verified':'exitproof');}
  if(action===7)ctx.requestLoad('verified');
 }
 ctx.setState(state);
 ctx.writeField('fixture:actor','instance:transform','/position/x',Number(ctx.getGameState().coins)/10);
}});\n`);
  return {root,manifest,sceneIds:['fixture:a','fixture:b'],script:join(root,'scripts/flow.ts')};
}
