import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {NativeUiHostV2} from '../../studio/runtime-host/native-ui-host-v2.ts';
import {prepareNativeUiLayoutSourceV2} from '../../studio/compiler/native-ui-prepared-source-v2.ts';
import {NativeUiPublicationReceiverV2} from '../../studio/presentation/native-ui-publication-v2.ts';
import {copyNativeUiPublicationV2} from '../../studio/resource-validation/native-ui-publication-v2.ts';
import {nativeUiPaintColors,nativeUiCssColor} from '../../studio/presentation/native-ui-paint.ts';
import type {NativeUiPublicationV2} from '../../studio/contracts/native-ui-publication-v2.ts';

const out=resolve(process.argv[2]??'artifacts/c05-ui-paint-20261105');mkdirSync(out,{recursive:true});
const color=(v:number)=>({background:[v,0,0,1],text:[0,1,0,1],border:[0,0,1,1]});
const style={normal:color(.25),focused:color(.5),pressed:color(.75),disabled:color(.125),border_width:3,padding:[5,8,9,12]};
const theme={version:'native-ui-theme/1',panel:[.25,.25,.25,1],button:[.5,.25,0,1],focused:[0,.5,.25,1],text:[1,.5,.25,1]};
const document={version:'native-ui-document/2',font:{face:'font:noto-sans-sc',missingFace:'reject',missingGlyph:'replacement'},
 theme,styles:{version:'native-ui-styles/1',rules:{'ui:test':style}},nodes:['styled','plain'].map((id,i)=>({id,parent:null,kind:'button',style:i===0?'ui:test':undefined,
 anchors_min:[0,0],anchors_max:[0,0],offsets:[10+i*200,10,180+i*200,100],visible:true,enabled:true,clip_children:false,
 text:'Test',text_style:{size:16,align:'left'},image:null,fixed_list:null}))};
const text=JSON.stringify(document),source=prepareNativeUiLayoutSourceV2(text,createHash('sha256').update(text).digest('hex'));
const publications:NativeUiPublicationV2[]=[],checks:string[]=[];
let host:NativeUiHostV2|undefined;
try {
 host=await NativeUiHostV2.open({executable:resolve('target/debug/ui-runtime-v2.exe'),projectRoot:out,observeWork:true,
   presentation:'native-ui-paint-state/1',publish:p=>{publications.push(p);}},source,[640,360]);
 const initial=publications[0]!,receiver=new NativeUiPublicationReceiverV2({token:host.token,documentSha256:source.sha256,nodes:source.nodes,observeWork:true,presentation:'native-ui-paint-state/1'});
 receiver.apply(initial);assert.deepEqual(receiver.paint!.theme,theme);assert.deepEqual(receiver.node('styled')!.style,style);
 checks.push('actual native theme and style are source-owned');
 assert.throws(()=>copyNativeUiPublicationV2(initial));
 const legacy: Record<string,unknown>=structuredClone(initial);delete legacy.paint;
 assert.throws(()=>receiver.apply(legacy));assert.throws(()=>new NativeUiPublicationReceiverV2({token:host!.token,documentSha256:source.sha256,nodes:source.nodes,observeWork:true,presentation:'bad' as never}));
 checks.push('explicit capability rejects missing, unsolicited and unknown paint');
 await host.request({op:'input',event:{type:'pointer_down',point:[30,40]}});
 const down=publications.at(-1)!;assert.equal(down.paint!.pressed,'styled');assert.equal(down.updates.length,0);
 receiver.apply(down);assert.equal(nativeUiPaintColors(receiver.node('styled')!,receiver.paint!,receiver.focus).background[0],.75);
 checks.push('state-only native press selects pressed style without geometry work');
 const seq=receiver.sequence,ownedTheme=receiver.paint!.theme;
 for(const mutate of [(p:NativeUiPublicationV2)=>{(p.paint!.theme.panel as number[])[0]=.8;},(p:NativeUiPublicationV2)=>{(p.paint as {pressed:string}).pressed='missing';},(p:NativeUiPublicationV2)=>{(p.paint as {version:string}).version='native-ui-paint-state/2';}]) {
   const bad=structuredClone(down) as {sequence:number;baseSequence:number}&NativeUiPublicationV2;bad.sequence++;bad.baseSequence=seq!;mutate(bad);assert.throws(()=>receiver.apply(bad));assert.equal(receiver.sequence,seq);assert.equal(receiver.paint!.theme,ownedTheme);
 }
 checks.push('invalid pressed, source-theme change and version reject atomically');
 await host.request({op:'snapshot'});receiver.apply(publications.at(-1));assert.equal(receiver.paint!.pressed,'styled');
 await host.request({op:'input',event:{type:'pointer_up',point:[30,40]}});receiver.apply(publications.at(-1));assert.equal(receiver.paint!.pressed,null);
 assert.equal(nativeUiPaintColors(receiver.node('styled')!,receiver.paint!,receiver.focus).background[0],.5);
 await host.request({op:'patch',id:'styled',enabled:false});receiver.apply(publications.at(-1));assert.equal(nativeUiPaintColors(receiver.node('styled')!,receiver.paint!,receiver.focus).background[0],.125);
 await host.request({op:'input',event:{type:'pointer_down',point:[230,40]}});receiver.apply(publications.at(-1));assert.equal(receiver.paint!.pressed,'plain');
 await host.request({op:'input',event:{type:'blur'}});receiver.apply(publications.at(-1));assert.equal(receiver.paint!.pressed,null);
 await host.request({op:'patch',id:'plain',enabled:false});receiver.apply(publications.at(-1));assert.equal(nativeUiPaintColors(receiver.node('plain')!,receiver.paint!,receiver.focus).text[3],.5);
 checks.push('snapshot, release, disabled styles, blur and fallback text alpha');
 const copied=copyNativeUiPublicationV2(initial,'native-ui-paint-state/1');assert(Object.isFrozen(copied.paint!.theme.panel));assert.equal(nativeUiCssColor([1,0,0,1]),'rgba(255, 0, 0, 1)');
 checks.push('owned immutable paint and linear-to-sRGB boundaries');
 receiver.close();assert.equal(receiver.paint,undefined);assert.equal(receiver.size,0);await host.dispose();
 assert(Object.values(host.residency).every(v=>v===0));checks.push('native child, queues, retained state and receiver retire');
 writeFileSync(resolve(out,'paint-checks.json'),JSON.stringify({status:'PASS',checks,publications:publications.length,residency:host.residency},null,2));
 console.log('PASS',checks.length);
} catch(error) {writeFileSync(resolve(out,'paint-failure.json'),JSON.stringify({status:'FAIL',checks,error:String(error)},null,2));throw error;}
finally{await host?.dispose();}
