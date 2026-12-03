import {NativeUiViewV2} from '../../studio/electron/renderer/native-ui-view-v2.ts';
import {NativeUiSurfaceV2} from '../../studio/electron/renderer/native-ui-surface-v2.ts';
import {NativeUiPresentationResourcesV2} from '../../studio/electron/renderer/native-ui-resources-v2.ts';
import {NativeUiGlyphCacheV2} from '../../studio/electron/renderer/native-ui-glyph-cache-v2.ts';
import {NATIVE_UI_FONT_V2} from '../../studio/contracts/native-ui-resources-v2.ts';

const assert=(value,message)=>{if(!value)throw Error(message);};
const registry=[],seen=new WeakSet();let currentCycle=-1,fixture,fontBytes,imageBytes;
function track(kind,value){if(seen.has(value))return;seen.add(value);registry.push({kind,cycle:currentCycle,ref:new WeakRef(value)});}
// The registry contains only weak object references. Observations never return objects.
const sentinel={control:'intentional-strong-reference'};track('sentinel',sentinel);
window.retentionSentinel=sentinel;
for(const[kind,prototype,method]of[['surface',NativeUiSurfaceV2.prototype,'apply'],['resources',NativeUiPresentationResourcesV2.prototype,'load'],['glyph-cache',NativeUiGlyphCacheV2.prototype,'prepare']]){
 const original=prototype[method];prototype[method]=function(...args){track(kind,this);const result=original.apply(this,args);if(kind==='glyph-cache')for(const row of result.glyphs)track('glyph-bitmap',row.glyph.canvas);return result;};
}
const originalImage=NativeUiPresentationResourcesV2.prototype.image;
NativeUiPresentationResourcesV2.prototype.image=function(...args){const result=originalImage.apply(this,args);track('image-bitmap',result);return result;};
window.retentionInit=async value=>{fixture=value;fontBytes=new Uint8Array(await(await fetch('./font.ttf')).arrayBuffer());imageBytes=new Uint8Array(await(await fetch('./image.png')).arrayBuffer());};
window.retentionSnapshot=()=>{
 const result={};for(const row of registry){const group=result[row.kind]??={created:0,alive:0,collected:0,oldestLiveCycle:null,closedStorageBytes:0};group.created++;const value=row.ref.deref();if(value){group.alive++;group.oldestLiveCycle=group.oldestLiveCycle===null?row.cycle:Math.min(group.oldestLiveCycle,row.cycle);if(row.kind.endsWith('bitmap')||row.kind==='dom-canvas')group.closedStorageBytes+=value.width*value.height*4;}else group.collected++;}
 assert(result.sentinel.alive===1,'Weak observation positive control lost');return result;
};
window.retentionCycle=async cycle=>{
 currentCycle=cycle;const root=document.querySelector('#view'),token='ui-session:'+crypto.randomUUID();
 let publication={...structuredClone(fixture.publication),token},listener,closeCalls=0;
 const summary={version:'native-ui-view/2',token,source:{source:'ui/main.json',sha256:publication.documentSha256,bytes:1},nodes:publication.updates.map(({id,kind,text_style,image})=>({id,kind,text_style,image})),font:NATIVE_UI_FONT_V2,images:[fixture.image],observeWork:false};
 const failures=[];
 const api={
  async nativeUiResource(_project,requested,id){assert(requested===token,'Wrong token');const font=id===summary.font.id;return{ok:true,value:{token,kind:font?'font':'image',mime:font?'font/ttf':'image/png',metadata:font?summary.font:fixture.image,bytes:(font?fontBytes:imageBytes).slice()}};},
  async nativeUiFontVerification(_project,requested,id){assert(requested===token&&id===summary.font.id,'Wrong font owner');return{ok:true,value:{version:'native-ui-font-verification/1',token,kind:'font',mime:'font/ttf',metadata:summary.font}};},
  async subscribeNativeUi(_project,requested,callback){assert(requested===token,'Wrong subscription');listener=callback;return()=>{listener=undefined;};},
  async nativeUi(_project,name){if(name==='runtime.ui.snapshot'){assert(listener,'Snapshot without subscriber');listener(publication);return{ok:true,value:{}};}if(name==='runtime.ui.close'){closeCalls++;return{ok:true,value:{}};}throw Error('Unexpected request '+name);},
 };
 const view=new NativeUiViewV2(root,'controlled-normal-retention',summary,{deliver(){},resetGameInput(){},failed(error){failures.push(String(error));}},api);track('view',view);
 try{
  await view.start();assert(view.work.surface.nodes===24&&view.work.resources.images===1&&view.work.resources.fontRegistered,'Missing live resources');
  let ink=0;for(let frame=0;frame<12;frame++){
   publication={...publication,sequence:publication.sequence+1,baseSequence:publication.sequence,reset:false,order:null,updates:publication.updates.map(node=>node.text_style?{...node,text:`中立 ${cycle} / ${frame} / ${node.id}`}:{...node})};
   listener(publication);for(const canvas of root.querySelectorAll('canvas'))track('dom-canvas',canvas);
   assert(view.work.surface.created<=48&&view.work.surface.spareNodes<=24,'Unbounded paint owners');
   await new Promise(requestAnimationFrame);
  }
  for(const canvas of root.querySelectorAll('canvas')){const data=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;for(let i=3;i<data.length;i+=4)if(data[i])ink++;}
  assert(ink>100,'Missing actual painted ink');const before=view.work;
  await view.dispose();const after=view.work;
  assert(closeCalls===1&&!listener&&failures.length===0,'Unretired owner/callback or failure');
  assert(after.closed&&after.sequence===null&&after.input.pending===0,'View/receiver/input survived');
  const retiredKey=new KeyboardEvent('keydown',{key:'Enter',code:'Enter',bubbles:true,cancelable:true});root.dispatchEvent(retiredKey);
  assert(!retiredKey.defaultPrevented&&JSON.stringify(view.work.input)===JSON.stringify(after.input),'Retired input still intercepted');
  assert(after.surface.nodes===0&&after.surface.spareNodes===0&&after.surface.glyphs.entries===0&&after.surface.glyphs.bytes===0&&after.surface.glyphs.leases===0&&after.surface.glyphs.measurementPixels===0,'Surface/glyph storage survived');
  assert(after.resources.closed&&after.resources.images===0&&after.resources.decodedBytes===0&&!after.resources.fontRegistered&&after.resources.sharedFont.registeredOwners===0,'Resource storage survived');
  assert(after.resources.sharedFont.entries===1&&after.resources.sharedFont.realizations===1,'Warm font cache did not remain one entry');
  assert(root.childElementCount===0&&![...document.fonts].some(f=>f.family.startsWith('NativeUiPinned')),'DOM/font registration survived');
  for(const row of registry){if(row.cycle!==cycle||(!row.kind.endsWith('bitmap')&&row.kind!=='dom-canvas'))continue;const object=row.ref.deref();if(object)assert(object.width*object.height===0,'Closed canvas/bitmap still has storage');}
  return{cycle,dpi:devicePixelRatio,publications:12,ink,before,after,closeCalls,status:'PASS'};
 }finally{await view.dispose();}
};
