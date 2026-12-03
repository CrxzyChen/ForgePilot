// Imported by the diagnostic-only Vite transform into the actual module graph.
const rows=[],seen=new WeakSet();let cycle=-1;
function track(kind,value){if(seen.has(value))return;seen.add(value);rows.push({kind,cycle,ref:new WeakRef(value)});}
const sentinel={control:'intentionally-retained'};track('sentinel',sentinel);
window.r16UiRetentionSentinel=sentinel;
window.r16UiRetentionCycle=value=>{if(!Number.isInteger(value)||value!==cycle+1)throw Error('Invalid cycle');cycle=value;};
export function observeUiClass(kind,Class){
 const method={view:'start',surface:'apply',resources:'load','glyph-cache':'prepare'}[kind];
 const original=Class.prototype[method];if(typeof original!=='function')throw Error('Missing method '+kind);
 Class.prototype[method]=function(...args){
  track(kind,this);const result=original.apply(this,args);
  if(kind==='glyph-cache')for(const row of result.glyphs)track('glyph-bitmap',row.glyph.canvas);
  if(kind==='surface')for(const canvas of document.querySelectorAll('[data-game-ui] canvas'))track('dom-canvas',canvas);
  return result;
 };
 if(kind==='resources'){
  const image=Class.prototype.image;Class.prototype.image=function(...args){const value=image.apply(this,args);track('image-bitmap',value);return value;};
 }
}
window.r16UiRetentionSnapshot=()=>{
 const groups={},owners=[];
 for(const row of rows){
  const group=groups[row.kind]??={created:0,alive:0,collected:0,oldestLiveCycle:null,storageBytes:0};group.created++;
  const value=row.ref.deref();if(!value){group.collected++;continue;}
  group.alive++;group.oldestLiveCycle=group.oldestLiveCycle===null?row.cycle:Math.min(group.oldestLiveCycle,row.cycle);
  if(row.kind.endsWith('bitmap')||row.kind==='dom-canvas')group.storageBytes+=value.width*value.height*4;
  if(row.kind==='view')owners.push({cycle:row.cycle,work:value.work});
 }
 if(groups.sentinel.alive!==1)throw Error('Positive retention control lost');
 return{cycle,groups,owners};
};
