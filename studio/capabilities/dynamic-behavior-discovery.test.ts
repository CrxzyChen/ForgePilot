import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {inspectGameRuntimeSelection} from './runtime-support.ts';
import {describeRuntimeSdk,validateRuntimeSdkDescription} from './game-sdk-description.ts';
import {validateNativeAuthoringSource} from '../workspace/native-authoring-source-validation.ts';
import {compileObjectBehaviors} from '../compiler/native-scene-composition.ts';

await test('dynamic behavior authoring and discovery share declaration checks without claiming prefab admission',()=>{
 const root=mkdtempSync(join(tmpdir(),'dynamic-behavior-discovery-'));mkdirSync(join(root,'scripts'));
 const template={id:'behavior:actor',system:'game:actor',prefab:'prefab:actor',object:'source:root',state:'actor:state',writable:['actor:state']};
 const behaviors={version:'native-object-behavior/3',templates:[template]};
 const systems=[{id:'game:actor',writable:[]}];
 const manifest={version:'game-project/8',builtin_components:[],systems,input_actions:{},behaviors};
 const select=(value:unknown)=>{const source=JSON.stringify(value);writeFileSync(join(root,'scripts/runtime.json'),source);return inspectGameRuntimeSelection(root,source);};
 assert.equal(select(manifest).problem,undefined);
 assert.doesNotThrow(()=>validateNativeAuthoringSource(root,'scripts/runtime.json',JSON.stringify(manifest)));
 const description=describeRuntimeSdk(root);validateRuntimeSdkDescription(description);
 assert.equal(description.state,'selection-checked');assert.equal(description.qualification,'NOT_EVALUATED');
 assert.equal(description.operations.find(op=>op.name==='ctx.behavior')?.state,'available');
 // Discovery cannot establish that the referenced prefab/member exists or grant runtime permissions.
 assert.throws(()=>compileObjectBehaviors(behaviors,manifest.version,systems,{}),{code:'NATIVE_SCENE_BEHAVIOR_INVALID'});
 for(const bad of [{...behaviors,bindings:[]},{...behaviors,templates:[]},{...behaviors,templates:[{...template,writable:[]}]},{...behaviors,templates:[{...template,system:'game:unknown'}]}]){
  assert(select({...manifest,behaviors:bad}).problem);
  assert.throws(()=>validateNativeAuthoringSource(root,'scripts/runtime.json',JSON.stringify({...manifest,behaviors:bad})),{code:'NATIVE_AUTHORING_SELECTION_INVALID'});
 }
 for(const field of ['activity','persistence_regions','physics_residency','network'])assert(select({...manifest,[field]:{}}).problem);
 for(const system of [{...systems[0],object_namespace:'spawn'},{...systems[0],writable:[{object:'spawn:a',component:'actor:state'}]}])assert(select({...manifest,systems:[system]}).problem);
 for(const version of ['native-object-behavior/1','native-object-behavior/2']){
  assert.equal(select({...manifest,systems:[{id:'game:actor',writable:[{object:'scene:a',component:'actor:state'}]}],behaviors:{version,bindings:[{system:'game:actor',object:'scene:a',...(version.endsWith('/2')?{state:'actor:state'}:{})}]}}).problem,undefined);
  const retained=describeRuntimeSdk(root);validateRuntimeSdkDescription(retained);assert.equal(retained.operations.find(op=>op.name==='ctx.behavior')?.state,'available');
 }
});
