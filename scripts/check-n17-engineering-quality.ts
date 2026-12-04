import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {writeFileSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Ajv2020} from 'ajv/dist/2020.js';
import * as compiled from '../studio/resource-validation/native-audio-v3-schema.ts';
import {SourceHandoffUI} from '../studio/electron/renderer/features/documents/source-handoff-ui.ts';
import {DocumentSession} from '../studio/electron/renderer/features/documents/document-session.ts';
import {hasAsciiControl} from '../studio/contracts/ascii-control.ts';
import {validateCurrentSdk,validateSdkAgainstRegistration} from './r10/current-contract-evolution.ts';
import register from '../docs/design/ADR0029-CURRENT-EVOLUTION.json' with {type:'json'};

const base='artifacts/engine-product/N17/01-engineering-quality';
const args = process.argv.slice(2);
const current = args[0] === '--current';
assert(args.length === 0 || (current && args.length === 2), 'Use --current <new-report.json> for source verification.');
const output = current ? args[1]! : base + '/focused-regressions-01.json';
const sha=(s:string)=>createHash('sha256').update(s).digest('hex');
const passed:string[]=[];
const check=async(name:string,fn:()=>unknown)=>{await fn();passed.push(name);};
const deferred=<T>()=>{let resolve!:(value:T)=>void;const promise=new Promise<T>(r=>{resolve=r;});return{resolve,promise};};
function setup(root='D:/handoff-fixture'){
 const path='scripts/test.ts',session=new DocumentSession([{path,kind:'code',title:'test',pinned:false}]);
 session.installRead(path,session.generation(path),{source:'base',hash:sha('base')});
 const owner=new SourceHandoffUI(session,root);owner.activate();
 const dirty=()=>session.updateBuffers(v=>({...v,[path]:{...v[path]!,source:'draft'}}));
 return{session,owner,dirty};
}
await check('handoff UI clean dispatch and saved draft selection',async()=>{
 const f=setup();let writes=0;const save=async()=>{writes++;return true;};
 const first=await f.owner.run('run',save,async s=>s);assert.equal(first?.projectRoot,'D:/handoff-fixture');
 f.dirty();const next=f.owner.run('run',save,async s=>s);assert.equal(f.owner.getSnapshot().prompt?.dirty,1);f.owner.choose('saved');
 assert.equal((await next)?.files[0].hash,sha('base'));assert.equal(writes,0);assert.equal(f.owner.getSnapshot().pending,false);
});
await check('project switch retires old chooser without touching new project prompt',async()=>{
 const old=setup('D:/old');old.dirty();const task=old.owner.run('run',async()=>{throw Error('unexpected save');},async()=>{throw Error('unexpected dispatch');});
 const rejection=assert.rejects(task,/SOURCE_HANDOFF_CANCELLED/);old.owner.retire();
 const next=setup('D:/new');next.dirty();const fresh=next.owner.run('build',async()=>true,async s=>s);
 await rejection;assert.equal(next.owner.getSnapshot().prompt?.action,'build');assert.equal(next.owner.getSnapshot().pending,true);
 next.owner.choose('saved');assert.equal((await fresh)?.projectRoot,'D:/new');
});
await check('unmount cancels in-flight save and rejects late launch',async()=>{
 const f=setup();f.dirty();const disk=deferred<boolean>(),started=deferred<boolean>();let dispatches=0,notifications=0;
 f.owner.subscribe(()=>{notifications++;});const task=f.owner.run('run',async()=>{started.resolve(true);return disk.promise;},async()=>{dispatches++;});
 f.owner.choose('save');await started.promise;const before=notifications;f.owner.retire();const rejection=assert.rejects(task,/SOURCE_HANDOFF_CANCELLED/);disk.resolve(true);await rejection;
 assert.equal(dispatches,0);assert.equal(notifications,before);assert.deepEqual(f.owner.getSnapshot(),{prompt:null,pending:false});
});
await check('late dispatched completion cannot erase replacement owner; strict effect setup is reusable',async()=>{
 const old=setup(),done=deferred<string>();const task=old.owner.run('run',async()=>true,()=>done.promise);old.owner.retire();
 const next=setup();next.owner.retire();next.owner.activate();next.dirty();const fresh=next.owner.run('build',async()=>true,async s=>s);
 done.resolve('done');assert.equal(await task,'done');assert.equal(next.owner.getSnapshot().prompt?.action,'build');next.owner.cancel();await assert.rejects(fresh,/SOURCE_HANDOFF_CANCELLED/);
});
await check('ASCII boundary preserves every UTF-16 code unit and optional DEL exactly',()=>{
 for(let code=0;code<=65535;code++){const value='prefix'+String.fromCharCode(code)+'suffix';assert.equal(hasAsciiControl(value),code<32);assert.equal(hasAsciiControl(value,true),code<32||code===127);}
});
let audioCases=0;
const audioCheck = current
  ? 'static audio validators preserve schema results and complete errors across branch mutations'
  : 'static audio validators preserve old output and complete errors across branch mutations';
await check(audioCheck,async()=>{
 const previous = current ? undefined : await import(pathToFileURL(resolve(base,'before/studio/resource-validation/native-audio-v3-schema.ts')).href);
 const schema=JSON.parse(readFileSync('schemas/native-audio-source-v3.schema.json','utf8'));
 const ajv=new Ajv2020({strict:true,strictNumbers:true,allErrors:true});ajv.addSchema(schema);
 const key={object:'audio:object',component:'audio:component'};
 const fixtures={bindings:{version:'native-audio-bindings/3',buses:[{id:'bus:master',key}],listener:key,voices:[{id:'voice:main',key,emitter:null}]},bus:{schemaVersion:'native-audio-bus/2',busId:'bus:master',volume:1,muted:false,solo:false,bypass:false,send:'',sendGain:1,filterEnabled:false,cutoffHz:20000},listener:{schemaVersion:'native-audio-listener/2',position:{x:0,y:0,z:0},right:{x:1,y:0,z:0},spatialModel:'equal-power-stereo'}};
 for(const name of ['bindings','bus','listener']as const){
  const fixed=compiled[name],reference=ajv.getSchema(schema.$id+(name==='bindings'?'':'#/$defs/'+name))!;
  assert(fixed(fixtures[name]),JSON.stringify(fixed.errors));
  const candidates:unknown[]=[fixtures[name],null,true,0,'',[],{},NaN,Infinity];
  const mutations=[null,undefined,true,false,-1,0,1,Infinity,NaN,'','x','x'.repeat(241),'bus:main',[],{},[1,2,3]];
  function mutate(value:unknown,path:(string|number)[]=[]){
   if(!value||typeof value!=='object')return;
   for(const [k,child]of Object.entries(value)){
    const keys=[...path,k];
    for(const replacement of mutations){const copy=structuredClone(fixtures[name]);let parent:unknown=copy;for(const part of keys.slice(0,-1))parent=Reflect.get(parent as object,part);Reflect.set(parent as object,k,replacement);candidates.push(copy);}
    const copy=structuredClone(fixtures[name]);let parent:unknown=copy;for(const part of keys.slice(0,-1))parent=Reflect.get(parent as object,part);Reflect.deleteProperty(parent as object,k);candidates.push(copy);mutate(child,keys);
   }
  }
  mutate(fixtures[name]);
  for (const value of candidates) {
    const expected = reference(value);
    const errors = structuredClone(reference.errors);
    assert.equal(fixed(value), expected, name);
    assert.deepEqual(fixed.errors, errors, name);
    if (previous) {
      const old = previous[name];
      assert.equal(old(value), expected, name);
      assert.deepEqual(old.errors, errors, name);
    }
    audioCases++;
  }
 }
});
if (current) {
 await check('current Game SDK declaration matches its registered source', () => {
  assert.equal(sha(readFileSync(register.sdk.path, 'utf8')), register.sdk.afterSha256);
 });
} else await check('SDK current contract and changed hash alone cannot admit unregistered mutation',()=>{
 validateCurrentSdk();const source=readFileSync(register.sdk.path,'utf8');
 for(const [from,to]of [['getGamePause?()','getGamePause()'],['readonly origin?:','origin?:'],['number | string | readonly','number | string | null | readonly'],['read(pointer: string): Json;','read(pointer: string): unknown;']]){
  assert(source.includes(from));const changed=source.replace(from,to);assert.throws(()=>validateCurrentSdk(changed));
  const forged=structuredClone(register.sdk);forged.afterSha256=sha(changed);assert.throws(()=>validateSdkAgainstRegistration(changed,forged),/Only individually reviewed SDK changes/);
 }
});
const scope = current ? 'Current source handoff and audio schema' : 'Behavior and contract regression; no performance or device qualification';
writeFileSync(output, JSON.stringify({status:'PASS',cases:passed,audioCases,scope},null,2)+'\n', current ? {flag:'wx'} : undefined);
console.log({status:'PASS',cases:passed.length,audioCases});
