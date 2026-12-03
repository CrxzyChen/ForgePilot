import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';
import {fontFixture} from './engine-product/fonts/fixture.mjs';
import {NativeUiAuthoringService} from '../studio/workspace/native-ui-authoring-service.ts';
import {NativeUiHostV2} from '../studio/runtime-host/native-ui-host-v2.ts';
import {prepareNativeUiAuthoringSource} from '../studio/compiler/native-ui-authoring-source.ts';
import {copyNativeUiPublicationV2} from '../studio/resource-validation/native-ui-publication-v2.ts';
import {NativeUiPublicationReceiverV2} from '../studio/presentation/native-ui-publication-v2.ts';
import type {NativeUiPublicationV2} from '../studio/contracts/native-ui-publication-v2.ts';
import type {NativeUiAuthoringView} from '../studio/contracts/native-ui-authoring.ts';
const out=resolve(process.argv[2]??'artifacts/engine-product/N14/04-ui-resources/contracts-01');mkdirSync(out,{recursive:true});
const root=mkdtempSync(join(out,'project-'));const fixture=fontFixture(root);
const backend={imageInspectorExecutable:resolve('target/debug',process.platform==='win32'?'ai-game-player.exe':'ai-game-player')};
const executable=resolve('target/debug',process.platform==='win32'?'ui-runtime-v2.exe':'ui-runtime-v2');
const sha=(s:string|Buffer)=>createHash('sha256').update(s).digest('hex');
const put=(p:string,v:unknown)=>writeFileSync(join(root,p),JSON.stringify(v));
fixture.doc.nodes[0]!.kind='button';put('ui/main.json',fixture.doc);
const get=()=>{const draft=readFileSync(join(root,'ui/main.json'),'utf8');return {source:'ui/main.json',draft,baseHash:sha(draft),viewport:[960,640]};};
const publications:NativeUiPublicationV2[]=[],checks:string[]=[];
const service=new NativeUiAuthoringService(root,executable,backend,new AbortController().signal,p=>{publications.push(p);});
try{
 const view=await service.execute('authoring.ui.open',get()) as NativeUiAuthoringView;
 assert.equal(view.font,null);assert.equal(view.projectFont?.faces.length,4);assert.equal(view.presentation,'native-ui-project-paint/1');
 const p=publications.at(-1)!;assert.equal(p.paint!.raster!.runs.length,6);assert(p.paint!.raster!.glyphs.length>30);assert(p.updates.every(n=>n.text_layout?.version==='native-ui-text-layout/2'));
 const receiver=new NativeUiPublicationReceiverV2({...view,documentSha256:view.source.sha256});receiver.apply(p);
 assert.throws(()=>copyNativeUiPublicationV2(p,'native-ui-paint-state/1'));
 for(const mutate of [
  (p:any)=>p.paint.raster.glyphs[0].alpha='gg',
  (p:any)=>p.paint.raster.runs[0].node='missing',
  (p:any)=>p.paint.raster.runs[0].glyphs[0].key='missing',
  (p:any)=>p.paint.raster.scale=3,
  (p:any)=>p.paint.raster.glyphs[0].width=1e9,
  (p:any)=>p.updates[0].text_layout.version='native-ui-text-layout/1',
  (p:any)=>p.paint.raster.fontIdentity='a'.repeat(64),
 ]){const bad=structuredClone(p) as any;bad.sequence++;mutate(bad);assert.throws(()=>receiver.apply(bad));assert.equal(receiver.sequence,p.sequence);}
 let invoked=false;const getter=structuredClone(p);Object.defineProperty(getter.paint!.raster!,'scale',{enumerable:true,get(){invoked=true;return 2;}});assert.throws(()=>copyNativeUiPublicationV2(getter,view.presentation));assert.equal(invoked,false);
 checks.push('project-font-source-native-layout-raster-and-atomic-negative-publications');
 await service.execute('authoring.ui.input',{token:view.token,event:{type:'pointer_down',point:[30,35]}});
 assert.equal(publications.at(-1)!.paint!.pressed,'text-0');
 const up=await service.execute('authoring.ui.input',{token:view.token,event:{type:'pointer_up',point:[30,35]}}) as any;assert.equal(up.routed.activated,'text-0');
 await service.execute('authoring.ui.snapshot',{token:view.token});assert.equal(publications.at(-1)!.paint!.raster!.runs.length,6);
 await service.execute('authoring.ui.resize',{token:view.token,viewport:[420,360]});
 checks.push('isolated-input-focus-resize-snapshot-without-world-or-actions');
 const replaced=await service.execute('authoring.ui.open',get()) as NativeUiAuthoringView;assert.notEqual(replaced.token,view.token);
 await assert.rejects(service.execute('authoring.ui.snapshot',{token:view.token}));
 await service.close();assert.equal(service.owns(replaced.token),false);
 const pending=service.execute('authoring.ui.open',get());const rejected=assert.rejects(pending);await service.close();await rejected;
 checks.push('replacement-stale-token-cold-cancel-and-process-retirement');
 const catalog=readFileSync(join(root,'ui/catalog.json'));const fontPath=join(root,fixture.font.fonts[0]!.path),bytes=readFileSync(fontPath);
 try{const broken=Buffer.from(bytes);broken[broken.length-1]^=1;writeFileSync(fontPath,broken);await assert.rejects(service.execute('authoring.ui.open',get()),(e:any)=>e.code==='TEXT_FONT_CHANGED');}finally{writeFileSync(fontPath,bytes);}
 const invalid=structuredClone(fixture.catalog);invalid.entry='ui:unknown';put('ui/catalog.json',invalid);await assert.rejects(service.execute('authoring.ui.open',get()),(e:any)=>e.code==='NATIVE_UI_CATALOG_INVALID');writeFileSync(join(root,'ui/catalog.json'),catalog);
 const args=get();await assert.rejects(service.execute('authoring.ui.open',{...args,draft:args.draft.replace('"nodes":','"nodes":[],"nodes":')}));
 checks.push('font-byte-change-catalog-entry-and-original-duplicate-field-refusal');
 const prepared=await prepareNativeUiAuthoringSource(root,args.source,args.draft,args.baseHash,backend,()=>{},new AbortController().signal);
 assert('kind' in prepared.source);
 const host=await NativeUiHostV2.openWithProjectResources({projectRoot:root,executable,observeWork:false,publish:()=>{}},prepared.source,[960,640]);
 await host.request({op:'patch',id:'text-0',text:'office ffi á'});await host.request({op:'snapshot'});await host.dispose();assert(Object.values(host.residency).every(v=>v===0));
 checks.push('project-host-patch-source-consistency-and-zero-retired-residency');
 const old=structuredClone(fixture.catalog) as any;old.version='native-ui-catalog/5';delete old.font;put('ui/catalog.json',old);
 const manifest=JSON.parse(readFileSync(join(root,'scripts/runtime.json'),'utf8'));manifest.ui.version=old.version;put('scripts/runtime.json',manifest);
 const doc=structuredClone(fixture.doc);doc.font.face='font:noto-sans-sc';put('ui/main.json',doc);
 const legacy=await service.execute('authoring.ui.open',get()) as NativeUiAuthoringView;assert.equal(legacy.font!.id,'font:noto-sans-sc');assert.equal(legacy.presentation,'native-ui-paint-state/1');assert(!publications.at(-1)!.paint!.raster);await service.close();checks.push('catalog5-pinned-font-unchanged-explicit-legacy-selection');
 writeFileSync(join(out,'result.json'),JSON.stringify({status:'PASS',root,checks},null,2));console.log('PASS',checks.length,out);
}catch(error){writeFileSync(join(out,'failure.json'),JSON.stringify({status:'FAIL',checks,error:String(error),stack:(error as Error).stack},null,2));throw error;}finally{await service.close();}
