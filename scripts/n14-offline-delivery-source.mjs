/** Authored game used by the real editor and offline-delivery acceptance. */
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
export function offlineDeliverySource(root) {
 const read=p=>JSON.parse(readFileSync(join(root,p),'utf8'));
 const files={};
 for(const path of ['scripts/runtime.json','scripts/recovered.json']){
  const value=read(path);value.input_actions={...value.input_actions,'input:collect':'number','input:save':'number','input:load':'number','input:proof':'number'};
  files[path]=JSON.stringify(value,null,2)+'\n';
 }
 files['input/actions.json']=JSON.stringify({schemaVersion:'1.0.0',actions:[
  {id:'input:primary-action',bindings:['KeyX']},{id:'input:collect',bindings:['KeyG']},
  {id:'input:save',bindings:['KeyS']},{id:'input:load',bindings:['KeyL']},{id:'input:proof',bindings:['KeyV']},
 ]},null,2)+'\n';
 for(const os of ['windows','desktop'])for(const profile of ['development','release'])files[`build/${os}.${profile}.json`]=JSON.stringify({version:'1.0.0'},null,2)+'\n';
 files['scripts/save-recovery.ts']=`import {defineSystem} from '@aigame/sdk';
export const saveRecovery=defineSystem({onFixedUpdate(ctx){
 if(!ctx.getGameState||!ctx.setGameState||!ctx.requestSave||!ctx.requestLoad||!ctx.requestGameFlow||!ctx.takePersistenceResult)throw Error('persistence contract missing');
 const state=(ctx.getState()??{held:{}}) as {held:Record<string,boolean>;pending?:string;receipt?:unknown};
 if(state.pending){const receipt=ctx.takePersistenceResult(state.pending as never);if(receipt){state.receipt=receipt;delete state.pending;if(receipt.outcome.status==='failed')throw Error(JSON.stringify(receipt));}}
 const pressed=(name:string)=>{const down=Number(ctx.readInput(name)||0)!==0;const hit=ctx.inputEvents().some(e=>e.action===name&&Number(e.value)===1)||(down&&!state.held[name]);state.held[name]=down;return hit;};
 if(pressed('input:collect')&&Number(ctx.getGameState().coins)<3){const coins=Number(ctx.getGameState().coins)+1;ctx.setGameState({coins,stage:coins===3?2:0});if(coins===3)ctx.requestGameFlow('fixture:recovered','continue');}
 if(pressed('input:save'))state.pending=ctx.requestSave('campaign');
 if(pressed('input:load'))ctx.requestLoad('campaign');
 if(pressed('input:proof'))state.pending=ctx.requestSave('proof');
 const coins=Number(ctx.getGameState().coins);ctx.writeField('game:menu','game:hud','/text',coins===3?'Goal reached 3/3':'Collect '+coins+'/3');ctx.setState(state);
}});
`;
 const ui=read('ui/main.json'),caption=ui.nodes.find(n=>n.id==='caption');
 caption.text='G: collect 3 coins';caption.offsets=[20,15,-20,85];
 for(const [id,text,y]of [['help-animation','X: animate',85],['help-save','S: save / L: load',155]])ui.nodes.push({...structuredClone(caption),id,text,offsets:[20,y,-20,y+70]});
 ui.nodes.find(n=>n.id==='bidi').offsets=[20,235,-20,305];
 ui.nodes.find(n=>n.id==='collect').offsets=[20,325,300,385];
 ui.nodes.find(n=>n.id==='hud').offsets=[20,405,-20,475];
 files['ui/main.json']=JSON.stringify(ui,null,2)+'\n';
 const catalog=read('ui/catalog.json');catalog.documents.find(d=>d.id==='ui:main').bindings.find(b=>b.node==='collect').action='input:collect';files['ui/catalog.json']=JSON.stringify(catalog,null,2)+'\n';
 const character=readFileSync(join(root,'scripts/character-review.ts'),'utf8');
 if(!character.includes('if(held&&!old.held){'))throw Error('Unexpected character authoring source');
 files['scripts/character-review.ts']=character.replace('if(held&&!old.held){',"if((held&&!old.held)||ctx.inputEvents().some(e=>e.action==='input:primary-action'&&Number(e.value)===1)){");
 return files;
}
export const deliveryTape=restore=>({version:'native-input-replay/1',events:(restore?[[3000,'input:load'],[8500,'input:proof']]:[[2000,'input:collect'],[2800,'input:collect'],[3600,'input:collect'],[7300,'input:primary-action'],[9000,'input:save']]).flatMap(([atMs,action])=>[{atMs,action,value:1},{atMs:atMs+(action==='input:load'||action==='input:collect'&&atMs===3600?2500:180),action,value:0}])});
