import {composeProject} from '../../../studio/project/template-composer.ts';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
export function networkFixture(root){
 composeProject({destination:root,templateRoot:resolve('templates'),name:'N13 Authority and Replica',namespace:'network',engineVersion:'0.4.0-preview.1',preset:'empty-2d'});
 const path=join(root,'scripts/runtime.json'),manifest=JSON.parse(readFileSync(path));
 manifest.version='game-project/10';manifest.rendering={version:'native-scene-render/1'};manifest.persistence='native-persistence-mailbox/1';
 manifest.capabilities={version:'engine-capability-requirements/1',features:[{id:'server:network-session',contract:1,fallback:'reject'}]};
 manifest.network={version:'network-session/1',authority_system:'game:network',client_system:'game:network',fields:[{id:'state:x',kind:'number',initial:0},{id:'state:accepted',kind:'number',initial:0}],intents:[{id:'intent:move',kind:'number',initial:0}]};
 manifest.modules=[{id:'game:network',source:'scripts/network.ts'}];manifest.systems=[{id:'game:network',module:'game:network',export:'update',object_namespace:'network',writable:[{object:'network:actor',component:'instance:transform'}]}];
 const scene=JSON.parse(readFileSync(join(root,manifest.scene)));
 const transform=(x,y)=>({position:{x,y},rotation:0,scale:{x:1,y:1}});
 const component=(id,type,data)=>({id,type,enabled:true,data});
 const object=(id,components)=>({id,name:id,parentId:null,enabled:true,visible:true,locked:false,order:0,components});
 scene.objects=[object('network:camera',[component('instance:transform','core:transform2d',transform(0,0)),component('instance:camera','render:camera2d',{primary:true,zoom:1,clearColor:'#102030'})]),object('network:actor',[component('instance:transform','core:transform2d',transform(0,0)),component('instance:shape','render:shape2d',{shape:'rectangle',size:{x:80,y:50},color:'#49cddd',layer:0})])];
 const code=`import {defineSystem} from '@aigame/sdk';
export const update=defineSystem({onFixedUpdate(c){
 const n=c.network;if(!n)throw Error('network missing');const status=n.status();
 const s=(c.getState() as {generation:number;sent:number;received:number;peak:number;connected:number;denied:number}|null)??{generation:0,sent:0,received:0,peak:0,connected:0,denied:0};
 if(status.connected)s.connected++;s.generation=Math.max(s.generation,status.generation);
 if(status.role==='authority'){
  let x=n.read('state:x') as number,accepted=n.read('state:accepted') as number;
  for(const m of n.messages()){if(m.id!=='intent:move'||m.value!==2)throw Error('unadmitted intent');x+=m.value;accepted++;s.received++;}
  n.publish('state:x',x);n.publish('state:accepted',accepted);
 }else{
  if(status.connected && c.tick%30===0){n.send('intent:move',2);s.sent++;}
  s.peak=Math.max(s.peak,n.read('state:accepted') as number);
 }
 if(c.tick===1){let rejected=false;try{if(status.role==='client')n.publish('state:x',900);else n.send('intent:move',900);}catch{rejected=true;}if(!rejected)throw Error('role bypass');s.denied++;
  rejected=false;try{c.requestSave!('online-forbidden');}catch{rejected=true;}if(!rejected)throw Error('online save');s.denied++;}
 c.writeField('network:actor','instance:transform','/position/x',(n.read('state:x') as number)%400);
 if(c.tick===600 && (!s.connected||status.role==='authority'&&s.received<2||status.role==='client'&&(s.sent<2||s.peak<2)||s.denied!==2))throw Error('network vertical not consumed '+JSON.stringify(s));
 c.setState(s);
}});`;
 for(const [p,v]of [['scripts/runtime.json',manifest],[manifest.scene,scene]])writeFileSync(join(root,p),JSON.stringify(v,null,2)+'\n');
 const script=join(root,'scripts/network.ts');writeFileSync(script,code);return {root,manifest,scene,script};
}
