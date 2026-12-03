import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import ts from 'typescript';
import evolution from '../../docs/design/ENGINE-CONTRACT-EVOLUTION.json' with {type:'json'};
import {preservedSchemaSource} from '../r10/contract-evolution.ts';
import {digest} from '../r10/architecture-inventory.ts';
import {runEngineGate} from './evidence.ts';

const root=process.cwd(),base=resolve('artifacts/engine-functional/r17-contract-portability-repair');
const out=mkdtempSync(join(base,'links-')),schema='schemas/game-sdk-description.schema.json';
const chain=evolution.entries.filter(row=>row.path===schema),entry=chain.find(row=>row.kind==='ADD_PROJECT10_AUDIO2_DISCOVERY'),originalEntry=structuredClone(entry);
assert(entry);assert.equal(chain.length,3);
const files=[schema,...new Set(chain.flatMap(row=>[row.beforeSnapshot,row.contract,...(row.deliveryContract?[row.deliveryContract]:[])]))];
const originals=new Map(files.map(path=>[path,readFileSync(path)]));
const restore=()=>{for(const[path,bytes]of originals){const target=join(out,path);mkdirSync(dirname(target),{recursive:true});writeFileSync(target,bytes);}for(const key of Object.keys(entry))delete entry[key];Object.assign(entry,structuredClone(originalEntry));};
const beforeSha=chain.find(row=>row.round==='R14').beforeSha256;
function withFixture(run){restore();process.chdir(out);try{return run();}finally{process.chdir(root);restore();}}
const write=(path,value)=>writeFileSync(path,JSON.stringify(value,null,2)+'\n');
const parse=path=>JSON.parse(readFileSync(path,'utf8'));
await runEngineGate('R17','r17-contract-portability-repair/1','portability-links','REGRESSION',[
  {id:'exact-r16-r15-r14-schema-chain',run(){return withFixture(()=>{const result=preservedSchemaSource(schema,beforeSha);assert.equal(result.exactCurrentSha256,digest(originals.get(schema)));assert.equal(digest(readFileSync(result.source)),beforeSha);assert.equal(result.contract,entry.contract);return{links:3,baselineSha256:beforeSha,currentSchemaUnchanged:true};});}},
  {id:'missing-duplicate-or-unrelated-schema-deltas-rejected-even-with-new-after-hash',run(){
    const mutations=[
      ['missing-manifest',v=>v.allOf[0].then.properties.manifestVersion.enum=v.allOf[0].then.properties.manifestVersion.enum.filter(x=>x!=='game-project/10')],
      ['duplicate-manifest',v=>v.allOf[0].then.properties.manifestVersion.enum.push('game-project/10')],
      ['missing-audio',v=>v.properties.operations.items.properties.requiredCapability.enum=v.properties.operations.items.properties.requiredCapability.enum.filter(x=>x!=='native-scene-audio/2')],
      ['duplicate-audio',v=>v.properties.operations.items.properties.requiredCapability.enum.push('native-scene-audio/2')],
      ['unrelated-field',v=>{v.additionalProperties=true;}],
    ];
    for(const[,mutate]of mutations)withFixture(()=>{const value=parse(schema);mutate(value);write(schema,value);entry.afterSha256=digest(readFileSync(schema));assert.throws(()=>preservedSchemaSource(schema,beforeSha));});
    return{rejected:mutations.map(([name])=>name)};
  }},
  {id:'forged-hashes-pointers-authorities-and-predecessors-rejected',run(){
    const mutations=[
      ['after-hash',()=>{entry.afterSha256='0'.repeat(64);}],
      ['before-hash',()=>{entry.beforeSha256='0'.repeat(64);}],
      ['manifest-pointer',()=>{entry.manifestPointer='/unknown';}],
      ['capability-pointer',()=>{entry.capabilityPointer='/unknown';}],
      ['declared-additions',()=>{entry.added.push('unapproved/1');}],
      ['unfrozen-contract',()=>{const c=parse(entry.contract);c.frozen=false;write(entry.contract,c);}],
      ['wrong-audio-contract',()=>{const c=parse(entry.contract);c.sdk.targetSelection.audio='native-scene-audio/1';write(entry.contract,c);}],
      ['wrong-delivery-manifest',()=>{const c=parse(entry.deliveryContract);c.versions.manifest='game-project/9';write(entry.deliveryContract,c);}],
      ['forged-r15-predecessor-with-matching-r16-delta',()=>{for(const path of [schema,entry.beforeSnapshot]){const c=parse(path);c.unapproved='same-on-both-sides';write(path,c);}entry.beforeSha256=digest(readFileSync(entry.beforeSnapshot));entry.afterSha256=digest(readFileSync(schema));}],
    ];
    for(const[,mutate]of mutations)withFixture(()=>{mutate();assert.throws(()=>preservedSchemaSource(schema,beforeSha));});
    return{rejected:mutations.map(([name])=>name),diskLedgerUnchanged:true};
  }},
  {id:'delivery-signal-compatible-with-real-node-and-dom-hosts',run(){
    const path=join(out,'signal-compatibility.ts');writeFileSync(path,`import type {NativeUiDeliveryV2} from ${JSON.stringify(resolve('studio/contracts/native-ui-session-v2.ts').replaceAll('\\','/'))};
const signal:Parameters<NativeUiDeliveryV2>[1]=new AbortController().signal;
const listener=()=>{};signal.addEventListener('abort',listener,{once:true});signal.removeEventListener('abort',listener);signal.throwIfAborted();
const deliver:NativeUiDeliveryV2=(_publication,received)=>{const stopped:boolean=received.aborted;const reason:unknown=received.reason;void stopped;void reason;};
const host:(publication:Parameters<NativeUiDeliveryV2>[0],signal:AbortSignal)=>void|Promise<void>=deliver;void host;
`);
    const modes=[['node',['node'],['lib.es2022.d.ts']],['dom',[],['lib.es2022.d.ts','lib.dom.d.ts']]];
    for(const[mode,types,lib]of modes){const program=ts.createProgram([path,resolve('studio/contracts/platform-globals.d.ts')],{strict:true,noEmit:true,skipLibCheck:false,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler,allowImportingTsExtensions:true,types,lib});const diagnostics=ts.getPreEmitDiagnostics(program);assert.equal(diagnostics.length,0,mode+': '+diagnostics.map(d=>ts.flattenDiagnosticMessageText(d.messageText,'\n')).join('\n'));}
    const controller=new AbortController(),signal=controller.signal,reason=new Error('retired');let called=0,removed=0;const listener=()=>called++,detached=()=>removed++;signal.addEventListener('abort',listener,{once:true});signal.addEventListener('abort',detached);signal.removeEventListener('abort',detached);controller.abort(reason);controller.abort();assert(signal.aborted);assert.equal(signal.reason,reason);assert.throws(()=>signal.throwIfAborted(),e=>e===reason);assert.equal(called,1);assert.equal(removed,0);
    return{typeEnvironments:['node','dom'],realAbortDeliveredOnce:true,removedListenerNotCalled:true,reasonPreserved:true};
  }},
],[process.argv[1],process.execPath,...files,'studio/contracts/native-ui-session-v2.ts','studio/contracts/platform-globals.d.ts','scripts/r10/contract-evolution.ts','docs/design/ENGINE-CONTRACT-EVOLUTION.json','docs/design/R17-CONTRACT-PORTABILITY-REPAIR-v1.json']);
