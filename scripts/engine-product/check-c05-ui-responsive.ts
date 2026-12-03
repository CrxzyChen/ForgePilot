import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {prepareNativeUiLayoutSourceV2} from '../../studio/compiler/native-ui-prepared-source-v2.ts';
import {NativeUiHostV2} from '../../studio/runtime-host/native-ui-host-v2.ts';
import {NativeUiPublicationReceiverV2} from '../../studio/presentation/native-ui-publication-v2.ts';
import type {NativeUiPublicationV2} from '../../studio/contracts/native-ui-publication-v2.ts';
const out=resolve(process.argv[2]??'artifacts/c05-ui-viewport-adaptation-20261105');mkdirSync(out,{recursive:true});
const doc={version:'native-ui-document/2',font:{face:'font:noto-sans-sc',missingFace:'reject',missingGlyph:'reject'},nodes:[
 {id:'root',parent:null,kind:'panel',anchors_min:[0,0],anchors_max:[1,1],offsets:[0,0,0,0],visible:true,enabled:true,clip_children:true,text:'',text_style:null,image:null,fixed_list:null,
 layout:{version:'native-ui-container/1',direction:'column',gap:10,padding:[10,10,10,10],align:'stretch',responsive:{version:'native-ui-responsive/1',rules:[{min_width:600,direction:'row',gap:10,padding:[10,10,10,10],align:'start'}]}}},
 ...['a','b'].map((id,i)=>({id,parent:'root',kind:'button',anchors_min:[0,0],anchors_max:[0,0],offsets:[0,0,0,0],visible:true,enabled:true,clip_children:false,text:'北岸货站\nTimber depot\nCargo arrives',text_style:{size:20,align:'left',flow:{version:'native-ui-text-flow/1',wrap:'word',overflow:'ellipsis',max_lines:4}},image:null,fixed_list:null,
 layout_item:{version:'native-ui-layout-item/1',size:[140,i?40:0],grow:0,...(!i?{content_height:{version:'native-ui-content-height/1'}}:{})}}))]};
const prepare=(v:unknown)=>{const t=JSON.stringify(v);return prepareNativeUiLayoutSourceV2(t,createHash('sha256').update(t).digest('hex'));};
const source=prepare(doc),publications:NativeUiPublicationV2[]=[],checks:string[]=[];let host:NativeUiHostV2|undefined;
try{
 host=await NativeUiHostV2.open({executable:resolve('target/debug/ui-runtime-v2.exe'),projectRoot:out,observeWork:true,publish:p=>{publications.push(p);}},source,[599,300]);
 const receiver=new NativeUiPublicationReceiverV2({token:host.token,documentSha256:source.sha256,nodes:source.nodes,observeWork:true});receiver.apply(publications[0]);
 const apply=async(command:Parameters<NativeUiHostV2['request']>[0])=>{const r=await host!.request(command);receiver.apply(publications.at(-1));return r;};
 const original=receiver.snapshot();assert(receiver.node('b')!.bounds.y>receiver.node('a')!.bounds.y);
 await apply({op:'resize',viewport:[600,300]});assert(receiver.node('b')!.bounds.x>receiver.node('a')!.bounds.x);assert.equal(receiver.node('b')!.bounds.y,receiver.node('a')!.bounds.y);
 await apply({op:'resize',viewport:[599,300]});assert.deepEqual(receiver.snapshot(),original);checks.push('actual native process selects inclusive breakpoint and returns to exact base layout');
 await apply({op:'patch',id:'a',text:'One'});const b=receiver.node('b')!;assert(b.bounds.y<original.find(n=>n.id==='b')!.bounds.y);
 const oldPoint:[number,number]=[20,original.find(n=>n.id==='b')!.bounds.y+30];await apply({op:'input',event:{type:'pointer_down',point:oldPoint}});assert.equal((await apply({op:'input',event:{type:'pointer_up',point:oldPoint}})).routed?.activated,null);
 await apply({op:'resize',viewport:[600,300]});const sibling=receiver.node('b')!;await apply({op:'patch',id:'a',text:'One\nTwo\nThree'});assert.deepEqual(receiver.node('b'),sibling);checks.push('dynamic text uses selected column or row dependencies and old hit position is retired');
 const stable=receiver.snapshot();await assert.rejects(host.request({op:'resize',viewport:[1e9+1,300]}));await apply({op:'snapshot'});assert.deepEqual(receiver.snapshot(),stable);
 const sequence=receiver.sequence;assert.throws(()=>receiver.apply(publications[0]));assert.equal(receiver.sequence,sequence);checks.push('invalid viewport and stale publication preserve current selected layout');
 await assert.rejects(NativeUiHostV2.open({executable:resolve('artifacts/c05-ui-column-layout-20261105/candidate/target/debug/ui-runtime-v2.exe'),projectRoot:out,observeWork:false,publish:()=>{throw Error('old executable accepted responsive source');}},source,[599,300]));
 const bad=structuredClone(doc);assert('layout' in bad.nodes[0]!);bad.nodes[0].layout.responsive.rules[0]!.align='stretch';await assert.rejects(NativeUiHostV2.open({executable:resolve('target/debug/ui-runtime-v2.exe'),projectRoot:out,observeWork:false,publish:()=>{throw Error('invalid unselected branch published');}},prepare(bad),[599,300]));checks.push('old executable rejects explicit responsive source and current executable rejects invalid unselected branch');
 await apply({op:'input',event:{type:'blur'}});await apply({op:'input',event:{type:'key_down',key:'tab',shift:false}});assert.equal(receiver.focus,'a');checks.push('semantic keyboard navigation remains available after branch and text changes');
 receiver.close();await host.dispose();assert.equal(receiver.size,0);assert(Object.values(host.residency).every(v=>v===0));checks.push('native UI process and retained queued payloads retire');
 writeFileSync(resolve(out,'native-responsive-checks.json'),JSON.stringify({status:'PASS',checks,residency:host.residency},null,2));console.log('PASS',checks.length);
}catch(error){writeFileSync(resolve(out,`native-failure-${Date.now()}.json`),JSON.stringify({status:'FAIL',checks,error:String(error)},null,2));throw error;}finally{await host?.dispose();}
