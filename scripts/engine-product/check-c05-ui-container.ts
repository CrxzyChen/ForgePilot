import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync,writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { prepareNativeUiLayoutSourceV2 } from '../../studio/compiler/native-ui-prepared-source-v2.ts';
import { NativeUiHostV2 } from '../../studio/runtime-host/native-ui-host-v2.ts';
import { NativeUiPublicationReceiverV2 } from '../../studio/presentation/native-ui-publication-v2.ts';
import type { NativeUiPublicationV2 } from '../../studio/contracts/native-ui-publication-v2.ts';
const out=resolve(process.argv[2]??'artifacts/c05-ui-container-layout-20261105');mkdirSync(out,{recursive:true});
const doc={version:'native-ui-document/2',font:{face:'font:noto-sans-sc',missingFace:'reject',missingGlyph:'reject'},nodes:[
  {id:'root',parent:null,kind:'panel',anchors_min:[0,0],anchors_max:[1,1],offsets:[0,0,0,0],visible:true,enabled:true,clip_children:true,text:'',text_style:null,image:null,fixed_list:null,
    layout:{version:'native-ui-container/1',direction:'row',gap:10,padding:[10,10,10,10],align:'stretch'}},
  ...['a','b'].map((id,i)=>({id,parent:'root',kind:'button',anchors_min:[0,0],anchors_max:[0,0],offsets:[0,0,0,0],visible:true,enabled:true,clip_children:false,
    text:'北岸货站 Timber depot and riverside market with cargo',text_style:{size:20,align:'left',flow:{version:'native-ui-text-flow/1',wrap:'word',overflow:'ellipsis',max_lines:3}},image:null,fixed_list:null,
    layout_item:{version:'native-ui-layout-item/1',size:[100,40],grow:i?3:1}}))]};
const prepare=(value:unknown)=>{const text=JSON.stringify(value);return prepareNativeUiLayoutSourceV2(text,createHash('sha256').update(text).digest('hex'));};
const source=prepare(doc),publications:NativeUiPublicationV2[]=[],checks:string[]=[];
let host:NativeUiHostV2|undefined;
try {
  host=await NativeUiHostV2.open({executable:resolve('target/debug/ui-runtime-v2.exe'),projectRoot:out,observeWork:true,publish:p=>{publications.push(p);}},source,[430,100]);
  const receiver=new NativeUiPublicationReceiverV2({token:host.token,documentSha256:source.sha256,nodes:source.nodes,observeWork:true});receiver.apply(publications[0]);
  assert.deepEqual(receiver.node('a')!.bounds,{x:10,y:10,width:150,height:80});assert.deepEqual(receiver.node('b')!.bounds,{x:170,y:10,width:250,height:80});
  const wide=receiver.node('b')!.text_layout?.text;checks.push('actual native source admission and existing publication deliver weighted rectangles and shared text flow');
  await host.request({op:'resize',viewport:[150,100]});receiver.apply(publications.at(-1));assert.deepEqual(receiver.node('b')!.clipped,{x:120,y:10,width:30,height:80});assert.notEqual(receiver.node('b')!.text_layout?.text,wide);
  for(const [point,activated] of [[[140,20],'b'],[[160,20],null]] as const){await host.request({op:'input',event:{type:'pointer_down',point:[...point]}});receiver.apply(publications.at(-1));const r=await host.request({op:'input',event:{type:'pointer_up',point:[...point]}});receiver.apply(publications.at(-1));assert.equal(r.routed?.activated,activated);}
  checks.push('resize updates shared geometry; clipped overflow cannot activate invisible button area');
  const bounds=receiver.node('b')!.bounds,work=receiver.work!.layoutNodes;
  await host.request({op:'patch',id:'a',visible:false});receiver.apply(publications.at(-1));assert.deepEqual(receiver.node('b')!.bounds,bounds);assert.equal(receiver.work!.layoutNodes,work);
  checks.push('hidden state preserves layout slots without new geometry work');
  const saved=receiver.snapshot();await assert.rejects(host.request({op:'resize',viewport:[1e9+1,100]}));await host.request({op:'snapshot'});receiver.apply(publications.at(-1));assert.deepEqual(receiver.snapshot(),saved);
  checks.push('out-of-budget viewport rejects resize atomically and keeps session usable');
  await assert.rejects(NativeUiHostV2.open({executable:resolve('artifacts/c05-ui-text-flow-20261105/candidate/target/debug/ui-runtime-v2.exe'),projectRoot:out,observeWork:false,publish:()=>{throw Error('unsupported source published');}},source,[430,100]));
  checks.push('preserved old executable rejects new source selection');
  const malformed=structuredClone(doc);Object.assign(malformed.nodes[1]!,{layout_item:null});await assert.rejects(NativeUiHostV2.open({executable:resolve('target/debug/ui-runtime-v2.exe'),projectRoot:out,observeWork:false,publish:()=>{throw Error('malformed source published');}},prepare(malformed),[430,100]));
  checks.push('actual native process rejects null item without publication');
  receiver.close();await host.dispose();assert.equal(receiver.size,0);assert(Object.values(host.residency).every(n=>n===0));checks.push('native process retained records and queued bytes retire');
  writeFileSync(resolve(out,'native-container-checks.json'),JSON.stringify({status:'PASS',checks,residency:host.residency},null,2));console.log('PASS',checks.length);
}catch(error){writeFileSync(resolve(out,`native-failure-${Date.now()}.json`),JSON.stringify({status:'FAIL',checks,error:String(error)},null,2));throw error;}finally{await host?.dispose();}
