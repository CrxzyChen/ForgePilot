import {NativeControllerBounds} from '../../animation/native-controller-bounds.ts';
import {isOwnedNativeControllerPaletteFrame,type NativeControllerPaletteFrame} from '../../animation/native-controller-palette.ts';
import type {RenderBounds} from '../../engine-math/conservative-frustum.ts';
type Row={bounds:RenderBounds;bytes:number};
/** One context owns one exact immutable pose frame. Derived values never escape. */
export class ControllerFrameBoundsCache{
  private frame:NativeControllerPaletteFrame|undefined;
  private readonly batches=new Map<NativeControllerBounds,ReturnType<NativeControllerBounds['jointBatch']>>();
  private readonly rows=new Map<NativeControllerBounds,Map<string,Row>>();
  private entries=0;private bytes=0;private prepared=0;private reused=0;
  begin(){this.prepared=0;this.reused=0;}
  clear(){this.batches.clear();this.rows.clear();this.frame=undefined;this.entries=0;this.bytes=0;}
  transformed(cold:NativeControllerBounds,frame:NativeControllerPaletteFrame,instance:string,skin:string){
    if(!isOwnedNativeControllerPaletteFrame(frame)||!(cold instanceof NativeControllerBounds)||!Object.isFrozen(cold))
      throw Error('CONTROLLER_FRAME_BOUNDS_OWNER_INVALID');
    if(this.frame!==frame){this.clear();const bytes=frame.report().bytes;if(bytes<128*1024){this.frame=frame;this.bytes=bytes;}}
    const key=JSON.stringify([instance,skin]),row=this.frame===frame?this.rows.get(cold)?.get(key):undefined;
    if(row){this.reused++;return{bounds:{min:[...row.bounds.min] as [number,number,number],max:[...row.bounds.max] as [number,number,number]},jointCornerTransforms:0};}
    let batch=this.frame===frame?this.batches.get(cold):undefined;
    if(!batch&&this.frame===frame&&this.bytes+8192<=128*1024){batch=cold.jointBatch();this.batches.set(cold,batch);this.bytes+=8192;}
    const packed=frame.packedPalette(instance,skin),result=batch?batch(packed):cold.transformed(packed);this.prepared++;
    const bytes=key.length*2+48+256;
    if(this.frame===frame&&this.entries<128&&this.bytes+bytes<=128*1024){
      let rows=this.rows.get(cold);if(!rows){rows=new Map();this.rows.set(cold,rows);}
      rows.set(key,{bounds:{min:[...result.bounds.min] as [number,number,number],max:[...result.bounds.max] as [number,number,number]},bytes});this.entries++;this.bytes+=bytes;
    }
    return result;
  }
  report(){return{prepared:this.prepared,reused:this.reused,entries:this.entries,retainedBytesEstimate:this.bytes};}
}
