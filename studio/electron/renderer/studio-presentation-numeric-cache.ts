import {conservativeFrustumVisible,type RenderBounds} from '../../engine-math/conservative-frustum.ts';
import {isPrivateRuntimeRenderData} from '../../workspace/native-runtime-publication.ts';

// Only retained numeric copies enter this provenance set, never caller scratch.
const privateMatrices=new WeakSet<Float32Array>();
export function isPrivatePresentationMatrix(matrix:Float32Array){return privateMatrices.has(matrix);}

export function exactPresentationNumericLanes(a:readonly unknown[],b:ArrayLike<unknown>){
  if(a.length!==b.length)return false;
  if(a.length===3)return Object.is(a[0],b[0])&&Object.is(a[1],b[1])&&Object.is(a[2],b[2]);
  if(a.length===16)return Object.is(a[0],b[0])&&Object.is(a[1],b[1])&&Object.is(a[2],b[2])&&Object.is(a[3],b[3])
    &&Object.is(a[4],b[4])&&Object.is(a[5],b[5])&&Object.is(a[6],b[6])&&Object.is(a[7],b[7])
    &&Object.is(a[8],b[8])&&Object.is(a[9],b[9])&&Object.is(a[10],b[10])&&Object.is(a[11],b[11])
    &&Object.is(a[12],b[12])&&Object.is(a[13],b[13])&&Object.is(a[14],b[14])&&Object.is(a[15],b[15]);
  for(let i=0;i<a.length;i++)if(!Object.is(a[i],b[i]))return false;
  return true;
}
const equal=exactPresentationNumericLanes;
// Tokens carry no DTO, resource or handle. Only this module resolves a token to
// its private copied matrix; callers cannot forge a validated numeric version.
const versionMatrices=new WeakMap<object,Float32Array>();
export function isPrivatePresentationMatrixVersion(value:unknown):value is object {
  return value!==null&&typeof value==='object'&&versionMatrices.has(value);
}
function matrixVersion(matrix:Float32Array){const token=Object.freeze({});versionMatrices.set(token,matrix);return token;}
type PrivateMatrixValues=readonly number[]|WeakRef<readonly unknown[]>;
function privateMatrixValues(values:readonly unknown[]):PrivateMatrixValues|undefined{
  if(!isPrivateRuntimeRenderData(values))return undefined;
  // A numeric-only immutable array replaces the row's already charged numeric
  // copy. Other private inputs retain the original weak identity and copy.
  if(Array.isArray(values)&&Object.getPrototypeOf(values)===Array.prototype&&Reflect.ownKeys(values).length===values.length+1){
    let numeric=true;
    for(let i=0;i<values.length;i++){
      const descriptor=Object.getOwnPropertyDescriptor(values,i);
      if(!descriptor||!Object.hasOwn(descriptor,'value')||typeof descriptor.value!=='number'){numeric=false;break;}
    }
    if(numeric)return values;
  }
  return new WeakRef(values);
}
/** Context/generation-owned copied numeric results. No DTO/resource/GL handle retained. */
export class StudioPresentationMatrixCache<T extends object>{
  private rows=new Map<string,{kind:string;values:readonly unknown[];privateValues?:PrivateMatrixValues;matrix:Float32Array;version:object;bytes:number;visit:object}>();
  // A row stamp replaces separate seen-Set membership within its existing charge.
  // Rotating identity also invalidates version() after finish, without overflow.
  private visit:object={};private bytes=0;private prepared=0;private reused=0;private identityReused=0;
  private readonly prepare:(input:T)=>Float32Array;
  constructor(prepare:(input:T)=>Float32Array){this.prepare=prepare;}
  begin(){this.visit={};this.prepared=0;this.reused=0;this.identityReused=0;}
  getInto(key:string,input:T,kind:string,values:readonly unknown[],output:Float32Array){
    if(!(output instanceof Float32Array)||output.length!==16)throw Error('STUDIO_MATRIX_OUTPUT_SHAPE');
    output.set(this.resolve(key,input,kind,values));return output;
  }
  /** Renderer-only read-only borrow. Every consumer must read or copy before retaining. */
  borrowPrivate(key:string,input:T,kind:string,values:readonly unknown[],output:Float32Array){
    if(!(output instanceof Float32Array)||output.length!==16)throw Error('STUDIO_MATRIX_OUTPUT_SHAPE');
    if(!isPrivateRuntimeRenderData(input))return this.getInto(key,input,kind,values,output);
    return this.resolve(key,input,kind,values);
  }
  private resolve(key:string,input:T,kind:string,values:readonly unknown[]){
    const row=this.rows.get(key);
    const samePrivateValues=row?.kind===kind&&(row.privateValues===values||(row.privateValues instanceof WeakRef&&row.privateValues.deref()===values));
    if(row?.kind===kind&&(samePrivateValues||equal(row.values,values))){
      if(samePrivateValues)this.identityReused++;
      else {row.privateValues=privateMatrixValues(values);if(Array.isArray(row.privateValues))row.values=row.privateValues;}
      row.visit=this.visit;this.reused++;return row.matrix;
    }
    const matrix=this.prepare(input);this.prepared++;
    const bytes=key.length*2+kind.length*2+values.length*8+matrix.byteLength+352,next=this.bytes-(row?.bytes??0)+bytes;
    if((row||this.rows.size<4096)&&next<=4*1024*1024){const owned=matrix.slice(),privateValues=privateMatrixValues(values);privateMatrices.add(owned);this.rows.set(key,{kind,values:Array.isArray(privateValues)?privateValues:[...values],privateValues,matrix:owned,version:matrixVersion(owned),bytes,visit:this.visit});this.bytes=next;return owned;}
    else if(row){this.rows.delete(key);this.bytes-=row.bytes;}
    return matrix;
  }
  version(key:string){const row=this.rows.get(key);return row?.visit===this.visit?row.version:undefined;}
  /** Retire the incomplete frame stamp; exact copied rows remain bounded and reusable. */
  cancelFrame(){this.visit={};}
  finish(){for(const[key,row]of this.rows)if(row.visit!==this.visit){this.rows.delete(key);this.bytes-=row.bytes;}this.visit={};}
  clear(){this.rows.clear();this.visit={};this.bytes=0;}
  report(){return{prepared:this.prepared,reused:this.reused,identityReused:this.identityReused,entries:this.rows.size,retainedBytesEstimate:this.bytes};}
}
type ClipDepth='zero-to-one'|'minus-one-to-one';
/** Exact previously validated frustum results; changed inputs always call the oracle. */
export class StudioPresentationFrustumCache{
  private rows=new Map<string,{min:number[];max:number[];matrix?:number[];projected?:{projection:object;model:object};depth:ClipDepth;outline:number;visible:boolean;bytes:number;visit:object}>();
  // Only bounded rows can retain an old empty token; no frame history is kept.
  private visit:object={};private bytes=0;private prepared=0;private reused=0;
  private projections=new Map<'main'|'shadow',{matrix:Float32Array;version:object}>();
  private readonly multiply:((left:Float32Array,right:Float32Array)=>Float32Array)|undefined;
  constructor(multiply?:(left:Float32Array,right:Float32Array)=>Float32Array){this.multiply=multiply;}
  projectionVersion(kind:'main'|'shadow',matrix:Float32Array){
    if((kind!=='main'&&kind!=='shadow')||!(matrix instanceof Float32Array)||matrix.length!==16||!matrix.every(Number.isFinite))throw Error('STUDIO_FRUSTUM_PROJECTION_INVALID');
    const old=this.projections.get(kind);if(old&&equal(Array.from(old.matrix),matrix))return old.version;
    const owned=matrix.slice(),version=matrixVersion(owned);this.projections.set(kind,{matrix:owned,version});return version;
  }
  begin(){this.visit={};this.prepared=0;this.reused=0;}
  visible(key:string,bounds:RenderBounds,matrix:ArrayLike<number>,depth:ClipDepth,outline=0){
    const row=this.rows.get(key);
    if(row?.matrix&&row.depth===depth&&Object.is(row.outline,outline)&&equal(row.min,bounds.min)&&equal(row.max,bounds.max)&&equal(row.matrix,matrix)){
      row.visit=this.visit;this.reused++;return row.visible;
    }
    const visible=conservativeFrustumVisible(bounds,matrix,depth,outline);this.prepared++;
    const bytes=key.length*2+22*8+256,next=this.bytes-(row?.bytes??0)+bytes;
    if((row||this.rows.size<8192)&&next+512<=4*1024*1024){this.rows.set(key,{min:[...bounds.min],max:[...bounds.max],matrix:Array.from(matrix),depth,outline,visible,bytes,visit:this.visit});this.bytes=next;}
    else if(row){this.rows.delete(key);this.bytes-=row.bytes;}
    return visible;
  }
  visibleProjected(key:string,bounds:RenderBounds,projection:object,model:object,depth:ClipDepth,outline=0){
    const row=this.rows.get(key);
    // Exact token identity also reuses this row's completed version admission.
    // The retained row keeps both private tokens (and their mappings) alive.
    if(row?.projected?.projection===projection&&row.projected.model===model&&row.depth===depth&&Object.is(row.outline,outline)&&equal(row.min,bounds.min)&&equal(row.max,bounds.max)){
      row.visit=this.visit;this.reused++;return row.visible;
    }
    const left=versionMatrices.get(projection),right=versionMatrices.get(model);
    if(!left||!right||!this.multiply)throw Error('STUDIO_FRUSTUM_VERSION_INVALID');
    const visible=conservativeFrustumVisible(bounds,this.multiply(left.slice(),right.slice()),depth,outline);this.prepared++;
    // Each row is charged for both potentially retired matrix versions, even
    // when several rows share their actual storage. Two live projections add512B.
    const bytes=key.length*2+6*8+2*64+320,next=this.bytes-(row?.bytes??0)+bytes;
    if((row||this.rows.size<8192)&&next+512<=4*1024*1024){this.rows.set(key,{min:[...bounds.min],max:[...bounds.max],projected:{projection,model},depth,outline,visible,bytes,visit:this.visit});this.bytes=next;}
    else if(row){this.rows.delete(key);this.bytes-=row.bytes;}
    return visible;
  }
  /** Retire the incomplete frame stamp; exact copied rows remain bounded and reusable. */
  cancelFrame(){this.visit={};}
  finish(){for(const[key,row]of this.rows)if(row.visit!==this.visit){this.rows.delete(key);this.bytes-=row.bytes;}this.visit={};}
  clear(){this.rows.clear();this.visit={};this.projections.clear();this.bytes=0;}
  report(){return{prepared:this.prepared,reused:this.reused,entries:this.rows.size,retainedBytesEstimate:this.bytes+this.projections.size*256};}
}
