/** Isolated source transformation. No production file is edited by this module. */
export const bindingContentPatches=[
 ["type Row={binding:Binding;control:string;bytes:number;visit:object};",
 `type Row={input:object;semanticKey?:string;binding:Binding;control:string;bytes:number;visit:object};
const bindingCanonicalStringify=JSON.stringify;
// Only module-proven immutable receiver values reach this comparison. A prior
// complete parser admission establishes the expected six/ten/two own-key shapes.
function sameBindingRecord(previous:object,next:unknown,count:number,nested?:'state'|'speed'):boolean{
 if(!next||typeof next!=='object'||Array.isArray(next))return false;
 const before=previous as Record<string,unknown>,after=next as Record<string,unknown>,keys=Object.keys(after);
 if(keys.length!==count)return false;
 for(const key of keys){
  if(!Object.hasOwn(before,key))return false;
  if(key===nested){
   if(!sameBindingRecord(before[key] as object,after[key],nested==='state'?10:2,nested==='state'?'speed':undefined))return false;
  }else if(!Object.is(before[key],after[key]))return false;
 }
 return true;
}
function bindingContentKey(value:object):string|undefined{
 const row=value as Record<string,unknown>,state=row.state;
 if(row.schemaVersion!=='1.9.0'||!state||typeof state!=='object'||Array.isArray(state))return undefined;
 const instance=(state as Record<string,unknown>).instanceId,skin=row.skinId;
 if(typeof instance!=='string'||instance.length>160||typeof skin!=='string'||skin.length>160)return undefined;
 return instance.length+':'+instance+skin;
}`],
 ['  private controls=new WeakMap<object,string>();',
  '  private controls=new WeakMap<object,string>();\n  private semantic=new Map<string,Row>();\n  private contentReused=0;'],
 ['finally{for(const [key,row]of this.rows)if(row.visit!==this.visit){this.rows.delete(key);this.controls.delete(row.binding);this.bytes-=row.bytes;}}',
  'finally{for(const [key,row]of this.rows)if(row.visit!==this.visit){this.rows.delete(key);this.controls.delete(row.binding);if(row.semanticKey!==undefined&&this.semantic.get(row.semanticKey)===row)this.semantic.delete(row.semanticKey);this.bytes-=row.bytes;}}'],
 ['    const binding=parseAnimationSceneBinding(value);this.parsed++;',
 `    const canonicalStable=JSON.stringify===bindingCanonicalStringify&&!('toJSON' in Object.prototype)&&!('toJSON' in Array.prototype);
    const semanticKey=privateInput&&canonicalStable?bindingContentKey(value):undefined;
    const admitted=semanticKey===undefined?undefined:this.semantic.get(semanticKey);
    if(admitted&&sameBindingRecord(admitted.input,value,6,'state')){
      // Relocate the existing row, retaining neither past inputs nor alias lists.
      this.rows.delete(admitted.input);admitted.input=value as object;admitted.visit=this.visit;
      this.rows.set(admitted.input,admitted);this.contentReused++;return admitted.binding;
    }
    const binding=parseAnimationSceneBinding(value);this.parsed++;`],
 ['    const bytes=JSON.stringify(binding).length*4+control.length*2+1024;',
  '    const bytes=JSON.stringify(binding).length*4+control.length*2+1024+(semanticKey===undefined?0:semanticKey.length*2+256);'],
 ['      this.rows.set(value,{binding,control,bytes,visit:this.visit});this.controls.set(binding,control);this.bytes+=bytes;',
 `      const row:Row={input:value,semanticKey,binding,control,bytes,visit:this.visit};
      this.rows.set(value,row);if(semanticKey!==undefined)this.semantic.set(semanticKey,row);
      this.controls.set(binding,control);this.bytes+=bytes;`],
 ['  clear(){this.rows.clear();this.controls=new WeakMap();this.bytes=0;this.visit={};}',
  '  clear(){this.rows.clear();this.semantic.clear();this.controls=new WeakMap();this.bytes=0;this.visit={};}'],
 ['  report(){return{parsed:this.parsed,reused:this.reused,entries:this.rows.size,retainedBytesEstimate:this.bytes};}',
  '  report(){return{parsed:this.parsed,reused:this.reused,contentReused:this.contentReused,semanticEntries:this.semantic.size,entries:this.rows.size,retainedBytesEstimate:this.bytes};}'],
];
