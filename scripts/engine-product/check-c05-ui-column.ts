import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {prepareNativeUiLayoutSourceV2} from '../../studio/compiler/native-ui-prepared-source-v2.ts';
import {NativeUiHostV2} from '../../studio/runtime-host/native-ui-host-v2.ts';
import {NativeUiPublicationReceiverV2} from '../../studio/presentation/native-ui-publication-v2.ts';
import type {NativeUiPublicationV2} from '../../studio/contracts/native-ui-publication-v2.ts';
const out=resolve(process.argv[2]??'artifacts/c05-ui-column-layout-20261105');mkdirSync(out,{recursive:true});
const doc={version:'native-ui-document/2',font:{face:'font:noto-sans-sc',missingFace:'reject',missingGlyph:'reject'},nodes:[
 {id:'root',parent:null,kind:'panel',anchors_min:[0,0],anchors_max:[1,1],offsets:[0,0,0,0],visible:true,enabled:true,clip_children:true,text:'',text_style:null,image:null,fixed_list:null,
  layout:{version:'native-ui-container/1',direction:'column',gap:10,padding:[10,10,10,10],align:'stretch'}},
 ...['a','b'].map((id,i)=>({id,parent:'root',kind:'button',anchors_min:[0,0],anchors_max:[0,0],offsets:[0,0,0,0],visible:true,enabled:true,clip_children:false,
 text:'北岸货站\nTimber depot\nCargo arrives',text_style:{size:20,align:'left',flow:{version:'native-ui-text-flow/1',wrap:'word',overflow:'ellipsis',max_lines:4}},image:null,fixed_list:null,
 layout_item:{version:'native-ui-layout-item/1',size:[140,i?40:0],grow:0,...(!i?{content_height:{version:'native-ui-content-height/1'}}:{})}}))]};
const prepare=(v:unknown)=>{const t=JSON.stringify(v);return prepareNativeUiLayoutSourceV2(t,createHash('sha256').update(t).digest('hex'));};
const source=prepare(doc),publications:NativeUiPublicationV2[]=[],checks:string[]=[];let host:NativeUiHostV2|undefined;
try {
 host=await NativeUiHostV2.open({executable:resolve('target/debug/ui-runtime-v2.exe'),projectRoot:out,observeWork:true,publish:p=>{publications.push(p);}},source,[500,200]);
 const receiver=new NativeUiPublicationReceiverV2({token:host.token,documentSha256:source.sha256,nodes:source.nodes,observeWork:true});receiver.apply(publications[0]);
 const initial=receiver.node('a')!,sibling=receiver.node('b')!,work=receiver.work!.layoutNodes;
 assert.equal(initial.text_layout?.lines,3);assert(initial.bounds.height>40);checks.push('actual native process derives text-leaf height from the same displayed lines');
 await host.request({op:'patch',id:'a',text:'One'});receiver.apply(publications.at(-1));assert(receiver.node('a')!.bounds.height<initial.bounds.height);assert(receiver.node('b')!.bounds.y<sibling.bounds.y);assert.equal(receiver.work!.layoutNodes,work+3);
 await host.request({op:'input',event:{type:'pointer_down',point:[20,sibling.bounds.y+30]}});receiver.apply(publications.at(-1));const hit=await host.request({op:'input',event:{type:'pointer_up',point:[20,sibling.bounds.y+30]}});receiver.apply(publications.at(-1));assert.equal(hit.routed?.activated,null);
 checks.push('dynamic source text reflows column siblings and retires the old hit region');
 const stable=receiver.snapshot();await assert.rejects(host.request({op:'patch',id:'a',text:'\u{10ffff}'}));await host.request({op:'snapshot'});receiver.apply(publications.at(-1));assert.deepEqual(receiver.snapshot(),stable);
 const sequence=receiver.sequence;assert.throws(()=>receiver.apply(publications[0]));assert.equal(receiver.sequence,sequence);checks.push('glyph failure and stale publication leave retained content geometry unchanged');
 await host.request({op:'patch',id:'a',text:''});receiver.apply(publications.at(-1));assert.equal(receiver.node('a')!.bounds.height,0);
 await host.request({op:'input',event:{type:'blur'}});receiver.apply(publications.at(-1));await host.request({op:'input',event:{type:'key_down',key:'tab',shift:false}});receiver.apply(publications.at(-1));assert.equal(receiver.focus,'b');checks.push('empty content leaves zero minimum height and keyboard navigation skips its empty bounds');
 await assert.rejects(NativeUiHostV2.open({executable:resolve('artifacts/c05-ui-content-height-20261105/candidate/target/debug/ui-runtime-v2.exe'),projectRoot:out,observeWork:false,publish:()=>{throw Error('unsupported selection published');}},source,[500,200]));
 const invalid=structuredClone(doc);assert('layout' in invalid.nodes[0]!);invalid.nodes[0].layout.direction='row';await assert.rejects(NativeUiHostV2.open({executable:resolve('target/debug/ui-runtime-v2.exe'),projectRoot:out,observeWork:false,publish:()=>{throw Error('unsupported dependency published');}},prepare(invalid),[500,200]));checks.push('row-only baseline rejects column source; current build rejects competing row height stretch');
 receiver.close();await host.dispose();assert.equal(receiver.size,0);assert(Object.values(host.residency).every(v=>v===0));checks.push('native process retained data and queued payload retire');
 writeFileSync(resolve(out,'native-column-checks.json'),JSON.stringify({status:'PASS',checks,residency:host.residency},null,2));console.log('PASS',checks.length);
}catch(error){writeFileSync(resolve(out,`native-failure-${Date.now()}.json`),JSON.stringify({status:'FAIL',checks,error:String(error)},null,2));throw error;}finally{await host?.dispose();}
