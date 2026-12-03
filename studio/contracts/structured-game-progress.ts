/** Pure source/wire validation. No live progress, compiler resources or Host state. */
export type GameProgressValue = boolean | number | string | GameProgressValue[] | { [key: string]: GameProgressValue };
export type ProgressShape = {kind:'boolean'|'number'} | {kind:'string';max_bytes:number} | {kind:'record';fields:Record<string,ProgressShape>} | {kind:'array';items:ProgressShape;max_items:number};
export type StructuredGameFlow = {version:'native-game-flow/2';schema:string;system:string;fields:Record<string,{shape:ProgressShape;default:GameProgressValue;carry_on_restart:boolean}>};
export type StructuredGameFlowTransfer = {version:'native-game-flow-transfer/2';schema:string;signature:string;mode:'new_game'|'restart'|'continue';values:Record<string,GameProgressValue>};
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const own=(v:object)=>{const names=Reflect.ownKeys(v);if(names.some(k=>typeof k!=='string')||names.length!==Object.keys(v).length)throw Error('Non-data keys');return names as string[];};
const exact=(v:Record<string,unknown>,keys:string)=>own(v).sort().join(',')===keys;
const key=(k:string)=>/^[A-Za-z0-9_]{1,128}$/.test(k)&&!['__proto__','prototype','constructor'].includes(k);
const semantic=(v:unknown):v is string=>typeof v==='string'&&v.length<=256&&/^[A-Za-z0-9_./-]+:[A-Za-z0-9_:./-]+$/.test(v);
const number=(n:unknown)=>typeof n==='number'&&Number.isFinite(n)&&(!Number.isInteger(n)||Number.isSafeInteger(n));
export function progressUtf8(s:string){let n=0;for(const c of s){const v=c.codePointAt(0)!;if(v>=0xd800&&v<=0xdfff)throw Error('Invalid Unicode');n+=v<=127?1:v<=2047?2:v<=65535?3:4;}return n;}
const bounded=(v:unknown)=>progressUtf8(JSON.stringify(v))<=65536;
function shape(v:unknown,depth:number,b:{nodes:number}):v is ProgressShape {
 if(++b.nodes>256||depth>8||!record(v))return false;
 if(v.kind==='boolean'||v.kind==='number')return exact(v,'kind');
 if(v.kind==='string')return exact(v,'kind,max_bytes')&&Number.isSafeInteger(v.max_bytes)&&Number(v.max_bytes)>=1&&Number(v.max_bytes)<=8192;
 if(v.kind==='array')return exact(v,'items,kind,max_items')&&Number.isSafeInteger(v.max_items)&&Number(v.max_items)>=1&&Number(v.max_items)<=256&&shape(v.items,depth+1,b);
 if(v.kind==='record')return exact(v,'fields,kind')&&record(v.fields)&&own(v.fields).length>0&&own(v.fields).length<=64&&own(v.fields).every(k=>key(k)&&shape((v.fields as Record<string,unknown>)[k],depth+1,b));
 return false;
}
function accepts(s:ProgressShape,v:unknown):boolean{
 switch(s.kind){
  case'boolean':return typeof v==='boolean';case'number':return number(v);
  case'string':return typeof v==='string'&&progressUtf8(v)<=s.max_bytes;
  case'array':return Array.isArray(v)&&v.length<=s.max_items&&v.every(x=>accepts(s.items,x));
  case'record':return record(v)&&own(v).length===own(s.fields).length&&own(v).every(k=>Object.hasOwn(s.fields,k)&&accepts(s.fields[k]!,v[k]));
 }
}
/** Separate depth, nodes, array elements, text and final JSON byte accounting. */
export function validProgressValues(v:unknown):v is Record<string,GameProgressValue>{
 try{
  if(!record(v))return false;const active=new Set<object>();const b={nodes:0,elements:0,text:0};
  const visit=(v:unknown,d:number):boolean=>{
   if(++b.nodes>4096||d>8)return false;
   if(typeof v==='boolean'||number(v))return true;
   if(typeof v==='string'){const n=progressUtf8(v);b.text+=n;return n<=8192&&b.text<=32768;}
   if(!v||typeof v!=='object'||active.has(v))return false;active.add(v);let ok=false;
   if(Array.isArray(v)){
    b.elements+=v.length;const keys=Reflect.ownKeys(v);ok=Object.getPrototypeOf(v)===Array.prototype&&v.length<=256&&b.elements<=1024&&keys.length===v.length+1&&keys.every(k=>k==='length'||(typeof k==='string'&&String(Number(k))===k&&Number.isInteger(Number(k))&&Number(k)>=0&&Number(k)<v.length))&&Object.keys(v).length===v.length&&v.every(x=>visit(x,d+1));
   }else if(record(v)){const keys=own(v);ok=keys.length<=(d===0?256:64)&&keys.every(k=>{b.text+=progressUtf8(k);return key(k)&&b.text<=32768&&visit(v[k],d+1);});}
   active.delete(v);return ok;
  };return visit(v,0)&&bounded(v);
 }catch{return false;}
}
export function validStructuredGameFlow(v:unknown):v is StructuredGameFlow{
 try{
  if(!record(v)||!exact(v,'fields,schema,system,version')||v.version!=='native-game-flow/2'||!semantic(v.schema)||!semantic(v.system)||!record(v.fields))return false;
  const keys=own(v.fields),b={nodes:0},defaults:Record<string,unknown>=Object.create(null);
  if(!keys.length||keys.length>256)return false;
  for(const k of keys){const f=v.fields[k];if(!key(k)||!record(f)||!exact(f,'carry_on_restart,default,shape')||typeof f.carry_on_restart!=='boolean'||!shape(f.shape,1,b)||!accepts(f.shape,f.default))return false;defaults[k]=f.default;}
  return validProgressValues(defaults)&&bounded(v);
 }catch{return false;}
}
export function validStructuredGameFlowTransfer(v:unknown):v is StructuredGameFlowTransfer{
 try{return record(v)&&exact(v,'mode,schema,signature,values,version')&&v.version==='native-game-flow-transfer/2'&&semantic(v.schema)&&typeof v.signature==='string'&&/^[a-f0-9]{64}$/.test(v.signature)&&['new_game','restart','continue'].includes(String(v.mode))&&validProgressValues(v.values)&&(v.mode!=='new_game'||Object.keys(v.values).length===0)&&bounded(v);}catch{return false;}
}
