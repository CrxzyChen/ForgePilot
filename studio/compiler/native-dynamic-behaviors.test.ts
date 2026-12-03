import test from 'node:test';
import assert from 'node:assert/strict';
import {compileObjectBehaviors} from './native-scene-composition.ts';
const template={id:'behavior:actor',system:'game:actor',prefab:'source:actor',object:'source:root',state:'instance:state',writable:['instance:state']};
const source={version:'native-object-behavior/3',templates:[template]};
const systems=[{id:'game:actor',writable:[]}];
const catalog={'source:actor':{root:'source:root',objects:[{id:'source:root',state:{enabled:true},components:{'instance:state':{component_type:'game:counter',value:{n:0}}}}]}};
await test('Behavior/3 authorizes prefab members without preenumerating runtime IDs',()=>{
 assert.deepEqual(compileObjectBehaviors(source,'game-project/10',systems,catalog),source);
 assert(!JSON.stringify(source).includes('spawn:'));
 for(const bad of [null,{}, {...source,bindings:[]},{...source,templates:[]},{...source,templates:null},{...source,templates:[template,template]},
  ...[{...template,writable:[]},{...template,writable:['instance:other']},{...template,writable:['instance:state','instance:state']},{...template,object:'spawn:a'},
  {...template,system:'game:unknown'},{...template,prefab:'source:missing'},{...template,object_namespace:'spawn'},{...template,state:null}].map(t=>({...source,templates:[t]}))])
  assert.throws(()=>compileObjectBehaviors(bad,'game-project/10',systems,catalog),{code:'NATIVE_SCENE_BEHAVIOR_INVALID'});
 for(const system of [{...systems[0],object_namespace:'spawn'},{...systems[0],writable:[{object:'spawn:a',component:'instance:state'}]}])
  assert.throws(()=>compileObjectBehaviors(source,'game-project/10',[system],catalog));
 assert.throws(()=>compileObjectBehaviors(source,'game-project/4',systems,catalog));
 assert.throws(()=>compileObjectBehaviors(source,'game-project/10',systems,{}));
 assert.throws(()=>compileObjectBehaviors({...source,templates:Array(257).fill(template)},'game-project/10',systems,catalog));
});
