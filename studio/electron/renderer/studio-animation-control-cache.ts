import {parseAnimationSceneBinding} from '../../resource-validation/animation-scene-binding-parser.js';
import {selectedAnimationActors,selectedAnimationControl,type SelectedAnimationControlPreparation} from '../../presentation/selected-animation-actors.ts';
import {isPrivateRuntimeRenderData} from '../../workspace/native-runtime-publication.ts';
import type {RuntimeDrawableProjection} from '../../contracts/runtime-session-protocol.ts';

type Binding=NonNullable<ReturnType<typeof parseAnimationSceneBinding>>;
type Row={binding:Binding;control:string;bytes:number;visit:object};
/** Context/generation-owned immutable controls only; distance and Tick stay live. */
export class StudioAnimationControlCache implements SelectedAnimationControlPreparation{
  private rows=new Map<object,Row>();
  private controls=new WeakMap<object,string>();
  private bytes=0;private parsed=0;private reused=0;
  private visit:object={};
  actors(drawables:readonly RuntimeDrawableProjection[],camera:readonly number[],tick:number,generation:string){
    this.visit={};
    try{return selectedAnimationActors(drawables,camera,tick,generation,this);}
    finally{for(const [key,row]of this.rows)if(row.visit!==this.visit){this.rows.delete(key);this.controls.delete(row.binding);this.bytes-=row.bytes;}}
  }
  parse(value:unknown){
    const privateInput=isPrivateRuntimeRenderData(value);
    const previous=privateInput?this.rows.get(value):undefined;
    if(previous){previous.visit=this.visit;this.reused++;return previous.binding;}
    const binding=parseAnimationSceneBinding(value);this.parsed++;
    // This cache admits only the selected native contract; all other input keeps
    // the parser's ordinary detached return and never establishes an identity hit.
    if(!privateInput||binding?.schemaVersion!=='1.9.0')return binding;
    const control=selectedAnimationControl(binding);
    const bytes=JSON.stringify(binding).length*4+control.length*2+1024;
    if(this.rows.size<4096&&this.bytes+bytes<=4*1024*1024){
      Object.freeze(binding.state.speed);Object.freeze(binding.state);Object.freeze(binding);
      this.rows.set(value,{binding,control,bytes,visit:this.visit});this.controls.set(binding,control);this.bytes+=bytes;
    }
    return binding;
  }
  control(binding:Extract<Binding,{schemaVersion:'1.9.0'}>){return this.controls.get(binding)??selectedAnimationControl(binding);}
  clear(){this.rows.clear();this.controls=new WeakMap();this.bytes=0;this.visit={};}
  report(){return{parsed:this.parsed,reused:this.reused,entries:this.rows.size,retainedBytesEstimate:this.bytes};}
}
