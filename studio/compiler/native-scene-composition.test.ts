import test from 'node:test';
import assert from 'node:assert/strict';
import { compileSceneComposition, compileObjectBehaviors } from './native-scene-composition.ts';
const scene={version:'native-scene-composition/1',definitions:['source:pair']};
const behaviors={version:'native-object-behavior/1',bindings:[{system:'game:actor',object:'spawn:a'}]};
await test('scene selection rejects unknown models, missing catalogs, regions and unbounded membership declarations',()=>{
 const compile=(value:unknown,version='game-project/5',regions?:unknown)=>compileSceneComposition(value,version,{'source:pair':{}},regions);
 assert.equal(compile(undefined),undefined);assert.deepEqual(compile(scene),scene);
 for(const value of [null,{}, {...scene,version:'unknown/1'},{...scene,definitions:[]},{...scene,definitions:['source:missing']},
  {...scene,definitions:['source:pair','source:pair']},{...scene,definitions:Array(257).fill('source:pair')},{...scene,owner:'spawn:a'}]) assert.throws(()=>compile(value),{code:'NATIVE_SCENE_BEHAVIOR_INVALID'});
 assert.throws(()=>compile(scene,'game-project/4'));assert.throws(()=>compile(scene,'game-project/5',{}));
 assert.throws(()=>compileSceneComposition(scene,'game-project/5',undefined,undefined));
});
await test('object behavior binds only declared schedules and does not add permission declarations',()=>{
 const compile=(value:unknown,version='game-project/5')=>compileObjectBehaviors(value,version,[{id:'game:actor'}]);
 assert.equal(compile(undefined),undefined);assert.deepEqual(compile(behaviors),behaviors);
 for(const value of [null,{}, {...behaviors,version:'unknown/1'},{...behaviors,bindings:[]},{...behaviors,bindings:[...behaviors.bindings,...behaviors.bindings]},
  {...behaviors,bindings:[{system:'game:missing',object:'spawn:a'}]},{...behaviors,bindings:[{system:'game:actor',object:'bad'}]},
  {...behaviors,bindings:[{...behaviors.bindings[0],writable:[]}]},{...behaviors,bindings:Array(257).fill(behaviors.bindings[0])}]) assert.throws(()=>compile(value),{code:'NATIVE_SCENE_BEHAVIOR_INVALID'});
 assert.throws(()=>compile(behaviors,'game-project/4'));
});

await test('Behavior/2 shares a definition but narrows slots to declared own state permissions',()=>{
 const systems=[{id:'game:actor',writable:[{object:'spawn:a',component:'instance:state'},{object:'spawn:b',component:'instance:state'}]}];
 const selected={version:'native-object-behavior/2',bindings:['spawn:a','spawn:b'].map(object=>({system:'game:actor',object,state:'instance:state'}))};
 const compile=(v:unknown)=>compileObjectBehaviors(v,'game-project/9',systems);
 assert.deepEqual(compile(selected),selected);
 for(const binding of [{...selected.bindings[0],state:null},{system:'game:actor',object:'spawn:a'},{...selected.bindings[0],state:'instance:unknown'},{...selected.bindings[0],attach:true}])assert.throws(()=>compile({...selected,bindings:[binding]}));
 assert.throws(()=>compile({...selected,bindings:[selected.bindings[0],selected.bindings[0]]}));
 assert.throws(()=>compileObjectBehaviors(selected,'game-project/9',[{id:'game:actor',writable:[]} ]));
 assert.throws(()=>compile({...behaviors,bindings:[{...behaviors.bindings[0],state:null}]}));
});
