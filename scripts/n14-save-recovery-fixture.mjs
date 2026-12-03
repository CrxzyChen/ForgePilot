import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync,cpSync,copyFileSync,readdirSync} from 'node:fs';
import {join,resolve,relative,sep,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {uiResourcesSource} from './n14-ui-resources-source.ts';
const root=resolve(process.argv[2]);assert(process.argv[2]);mkdirSync(root,{recursive:true});
const character=resolve('artifacts/engine-product/N14/02-character-authoring/prepared-retained-project');
cpSync(character,root,{recursive:true,filter:p=>!relative(character,p).split(sep).some(x=>['.git','.aigame','out','node_modules'].includes(x))&&!p.endsWith('.player.json')});
const uiRoot=resolve('artifacts/engine-product/N14/04-ui-resources/electron-R9rCT2/project');
const font=JSON.parse(readFileSync(join(uiRoot,'ui/catalog.json'))).font;
for(const f of font.fonts){mkdirSync(dirname(join(root,f.path)),{recursive:true});copyFileSync(join(uiRoot,f.path),join(root,f.path));}
copyFileSync('sdk/game-sdk/game-sdk.d.ts',join(root,'scripts/game-sdk.d.ts'));
const put=(p,v)=>{mkdirSync(dirname(join(root,p)),{recursive:true});writeFileSync(join(root,p),typeof v==='string'?v:JSON.stringify(v,null,2)+'\n');};
const original=JSON.parse(readFileSync(join(root,'scripts/runtime.json'))),scene=JSON.parse(readFileSync(join(root,original.scene)));
const files=uiResourcesSource(original,scene,font);for(const [p,v]of Object.entries(files))put(p,v);
const manifest=JSON.parse(files['scripts/runtime.json']),world=JSON.parse(files[original.scene]);
manifest.version='game-project/10';
manifest.modules=[...original.modules,{id:'fixture:save',source:'scripts/save-recovery.ts'}];
manifest.systems=[...original.systems,{id:'fixture:save',module:'fixture:save',export:'saveRecovery',writable:[{object:'game:menu',component:'game:hud'}],object_namespace:null}];
manifest.capabilities={version:'engine-capability-requirements/1',features:[{id:'server:text-project',contract:1,fallback:'reject'}]};
manifest.input_actions={...original.input_actions,'input:save-recovery':'number'};
manifest.persistence='native-persistence-mailbox/2';
manifest.game_flow={version:'native-game-flow/1',schema:'fixture:save-progress/1',system:'fixture:save',fields:{coins:{kind:'number',default:0,carry_on_restart:true},stage:{kind:'number',default:0,carry_on_restart:true}}};
put('scripts/runtime.json',manifest);const second=structuredClone(manifest);second.scene='scenes/recovered.game.json';const sceneB=structuredClone(world);sceneB.id='fixture:recovered';put(second.scene,sceneB);put('scripts/recovered.json',second);
put('scripts/scenes.json',{version:'native-scene-catalog/1',scenes:{'fixture:recovered':{manifest:'scripts/recovered.json'}}});
// Keep the actual skinned character visible beside the bounded project-font HUD.
const document=JSON.parse(files['ui/main.json']);document.nodes[0].anchors_max=[0,1];document.nodes[0].offsets=[10,10,370,-10];put('ui/main.json',document);
put('scripts/save-recovery.ts',`import {defineSystem} from '@aigame/sdk';
export const saveRecovery=defineSystem({onFixedUpdate(ctx){
 if(!ctx.getGameState||!ctx.setGameState||!ctx.requestSave||!ctx.requestLoad||!ctx.requestGameFlow||!ctx.takePersistenceResult)throw Error('persistence contract missing');
 const state=(ctx.getState()??{last:0}) as {last:number;pending?:string;receipt?:unknown};
 const action=Number(ctx.readInput('input:save-recovery')||0);
 if(state.pending){const receipt=ctx.takePersistenceResult(state.pending as never);if(receipt){state.receipt=receipt;delete state.pending;if(receipt.outcome.status==='failed')throw Error(JSON.stringify(receipt));}}
 if(action!==state.last){state.last=action;
  if(action===1){ctx.setGameState({coins:19,stage:2});ctx.requestGameFlow('fixture:recovered','continue');}
  if(action===2){if(ctx.getGameState().coins!==19)throw Error('scene carry lost');state.pending=ctx.requestSave('campaign');}
  if(action===3)ctx.requestLoad('campaign');
  if(action===4){if(ctx.getGameState().coins!==19||ctx.getGameState().stage!==2)throw Error('new process restoration lost');state.pending=ctx.requestSave('proof');}
 }
 ctx.writeField('game:menu','game:hud','/text','Saved coins '+ctx.getGameState().coins);ctx.setState(state);
}});\n`);
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
const paths=readdirSync(root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>relative(root,join(e.parentPath,e.name)).replaceAll('\\','/'));
writeFileSync(join(dirname(root),'fixture.json'),JSON.stringify({root,characterSource:character,uiSource:uiRoot,sourceFiles:Object.fromEntries(paths.map(p=>[p,sha(join(root,p))])),font,manifest,scene:'scenes/recovered.game.json'},null,2)+'\n');
console.log(JSON.stringify({root,files:paths.length}));
