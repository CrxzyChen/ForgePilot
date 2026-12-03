import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {composeProject} from '../studio/project/template-composer.ts';
export function behaviorFixture(root){
 composeProject({destination:root,templateRoot:resolve('templates'),name:'N14 Behavior lifecycle',namespace:'n14-life',engineVersion:'0.4.0-preview.1',preset:'empty-2d'});
 const put=(p,v)=>writeFileSync(join(root,p),JSON.stringify(v,null,2)+'\n');
 const manifest=JSON.parse(readFileSync(join(root,'scripts/runtime.json'))),scene=JSON.parse(readFileSync('fixtures/r10/native-render-2d/scenes/main.game.json'));
 for(const o of scene.objects)for(const c of o.components)if(c.type==='render:shape2d')c.data.shape='rectangle';
 const actor=structuredClone(scene.objects.find(o=>o.id==='fixture:actor'));actor.id='source:actor';actor.visible=true;
 mkdirSync(join(root,'prefabs'),{recursive:true});put('prefabs/actor.json',{schemaVersion:'2.0.0-alpha.1',id:'source:actor',name:'Behavior actor',rootObjectIds:[actor.id],objects:[actor]});
 scene.objects=scene.objects.filter(o=>o.id!=='fixture:actor');
 manifest.modules=[{id:'fixture:life',source:'scripts/life.ts'}];
 manifest.systems=[{id:'fixture:control',module:'fixture:life',export:'control',object_namespace:'fixture',writable:[]},{id:'fixture:actor',module:'fixture:life',export:'actor',object_namespace:'fixture',writable:['fixture:a','fixture:b'].map(object=>({object,component:'instance:transform'}))}];
 manifest.prefabs=['prefabs/actor.json'];manifest.behaviors={version:'native-object-behavior/2',bindings:['fixture:a','fixture:b'].map(object=>({system:'fixture:actor',object,state:'instance:transform'}))};
 manifest.persistence='native-persistence-mailbox/2';manifest.input_actions={...manifest.input_actions,'input:life':'number'};
 manifest.builtin_components=[...new Set([...manifest.builtin_components,...scene.objects.flatMap(o=>o.components.map(c=>c.type)),...actor.components.map(c=>c.type)])];put(manifest.scene,scene);put('scripts/runtime.json',manifest);
 writeFileSync(join(root,'scripts/life.ts'),`import {defineBehavior,defineSystem} from '@aigame/sdk';
let closing=false;
function binding(ctx:any){if(ctx.behavior?.version!=='native-object-behavior/2')throw Error('behavior selection');return ctx.behavior;}
function mark(ctx:any,hook:string){const b=binding(ctx);ctx.emit('fixture:life',{hook,object:b.object,generation:b.generation});}
export const actor=defineBehavior({
 onInitialize(ctx){const b=binding(ctx);ctx.writeField(b.object,b.stateComponent,'/position/x',b.object==='fixture:a'?1:3);mark(ctx,'init');},
 onEnable(ctx){mark(ctx,'enable');},onDisable(ctx){mark(ctx,'disable');},onParentChanged(ctx){mark(ctx,'parent');},onRestore(ctx){mark(ctx,'restore');},
 onDestroy(ctx){if(closing)throw Error('Guest cannot cooperate at process retirement');if('writeField' in ctx||'requestSave' in ctx||!ctx.behavior.retired)throw Error('retired authority');mark(ctx,'destroy');},
 onFixedUpdate(ctx){if([7,9].includes(Number(ctx.readInput('input:life'))))closing=true;const b=binding(ctx);ctx.writeField(b.object,b.stateComponent,'/position/y',Number(ctx.readField(b.object,b.stateComponent,'/position/y'))+0.0001);}
});
export const control=defineSystem({
 onEvent(event,ctx){if(event.type!=='fixture:life')return;const s=(ctx.getState()??{}) as Record<string,any>;const p=event.payload as Record<string,any>;s[p.hook]=(s[p.hook]??0)+1;s.generation=Math.max(s.generation??0,p.generation);ctx.setState(s);},
 onFixedUpdate(ctx){const s=(ctx.getState()??{}) as Record<string,any>;
 if(ctx.tick===0){ctx.instantiatePrefab('source:actor','fixture:a');ctx.instantiatePrefab('source:actor','fixture:b');}
 if(ctx.tick===1)ctx.writeObjectState!('fixture:b',{...ctx.readObject!('fixture:b').local,parent:'fixture:a'});
 if(s.save){const result=ctx.takePersistenceResult!(s.save);if(result){if(result.outcome.status!=='saved')throw Error('save failed');delete s.save;}}
 const action=Number(ctx.readInput('input:life')||0);
 if(action!==s.last){s.last=action;
  if(action===1){if(s.init!==2||s.enable!==2||s.parent!==1)throw Error('initial lifecycle '+JSON.stringify(s));ctx.writeObjectState!('fixture:a',{...ctx.readObject!('fixture:a').local,enabled:false});}
  if(action===2){if(s.disable!==2)throw Error('disable lifecycle');ctx.writeObjectState!('fixture:a',{...ctx.readObject!('fixture:a').local,enabled:true});}
  if(action===3){if(s.enable!==4)throw Error('enable lifecycle');ctx.destroy('fixture:a');}
  if(action===4){if(s.destroy!==2||s.disable!==4)throw Error('retire lifecycle');ctx.instantiatePrefab('source:actor','fixture:a');ctx.instantiatePrefab('source:actor','fixture:b');}
  if(action===5){if(s.init!==4||s.enable!==6||s.generation!==4)throw Error('ABA lifecycle');s.save=ctx.requestSave!('flow');}
  if(action===6)ctx.requestLoad!('flow');
  if(action===7||action===9){if(s.init!==4||s.destroy!==2||s.restore!==(action===7?2:4))throw Error('restore lifecycle '+JSON.stringify(s));s.save=ctx.requestSave!(action===7?'verified':'exitproof');}
  if(action===8)ctx.requestLoad!('verified');
 }ctx.setState(s);
 }});\n`);
 return {root,manifest,script:join(root,'scripts/life.ts')};
}
export function assertLifecycleState(assert,s,restores){assert.equal(s.init,4);assert.equal(s.enable,6);assert.equal(s.disable,4);assert.equal(s.destroy,2);assert.equal(s.parent,1);assert.equal(s.restore,restores);assert.equal(s.generation,4);}
