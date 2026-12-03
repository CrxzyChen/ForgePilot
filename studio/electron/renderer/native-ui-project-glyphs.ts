import type {NativeUiPublicationV2} from '../../contracts/native-ui-publication-v2.ts';
import type {NativeUiProjectRaster} from '../../contracts/native-ui-project-raster.ts';
import type {NativeUiTextRunV2} from './native-ui-glyph-cache-v2.ts';
type Glyph=NativeUiTextRunV2['glyphs'][number]['glyph'];
/** Native alpha and positioned runs only. No font loading, shaping or measurement.
 * Retained members and staged paints lease the same bounded bitmap entries. */
export class NativeUiProjectGlyphs {
  #entries=new Map<string,Glyph>();
  #runs=new Map<string,NativeUiTextRunV2>();
  #bytes=0;#peak=0;#peakEntries=0;#rasterizations=0;#evictions=0;
  #closed=false;
  get work(){return {entries:this.#entries.size,bytes:this.#bytes,rasterizations:this.#rasterizations,evictions:this.#evictions,metricContexts:0,metricPairs:0,measurementPixels:0,leases:[...this.#entries.values()].reduce((n,g)=>n+g.leases,0)};}
  get capacity(){return {version:'native-ui-glyph-capacity/1' as const,limits:{bytes:32*1024*1024,entries:2048,metricPairs:512},current:{residentBytes:this.#bytes,reservedBytes:0,entries:this.#entries.size},peaks:{residentBytes:this.#peak,reservedBytes:0,chargedBytes:this.#peak,entries:this.#peakEntries,metricPairs:0}};}
  #get(source:NativeUiProjectRaster['glyphs'][number]):Glyph {
    let glyph=this.#entries.get(source.key);
    if(glyph){this.#entries.delete(source.key);this.#entries.set(source.key,glyph);glyph.leases++;return glyph;}
    const bytes=source.width*source.height*4;
    while(this.#entries.size>=2048||this.#bytes+bytes>32*1024*1024){
      const victim=[...this.#entries].find(([,g])=>g.leases===0);
      if(!victim)throw Error('NATIVE_UI_GLYPH_CAPACITY');
      this.#entries.delete(victim[0]);this.#bytes-=victim[1].bytes;victim[1].canvas.close();this.#evictions++;
    }
    const scratch=new OffscreenCanvas(source.width,source.height);
    try {
      const context=scratch.getContext('2d')!;
      const rgba=new Uint8ClampedArray(bytes);
      for(let i=0;i<source.alpha.length/2;i++){
        rgba[i*4]=rgba[i*4+1]=rgba[i*4+2]=255;
        rgba[i*4+3]=parseInt(source.alpha.slice(i*2,i*2+2),16);
      }
      context.putImageData(new ImageData(rgba,source.width,source.height),0,0);
      glyph={canvas:scratch.transferToImageBitmap(),x:0,y:0,advance:0,bytes,leases:1};
      this.#entries.set(source.key,glyph);this.#bytes+=bytes;this.#rasterizations++;
      this.#peak=Math.max(this.#peak,this.#bytes);this.#peakEntries=Math.max(this.#peakEntries,this.#entries.size);
      return glyph;
    }finally{scratch.width=scratch.height=0;}
  }
  #lease(run:Omit<NativeUiTextRunV2,'release'>):NativeUiTextRunV2 {
    let released=false;
    return {...run,release(){if(released)return;released=true;for(const row of run.glyphs)row.glyph.leases--;}};
  }
  accept(publication:NativeUiPublicationV2){
    if(this.#closed)throw Error('NATIVE_UI_VIEW_CLOSED');
    const raster=publication.paint?.raster;
    if(!raster)throw Error('NATIVE_UI_PROJECT_RASTER_INVALID');
    const glyphs=new Map(raster.glyphs.map(g=>[g.key,g]));
    const staged=new Map<string,NativeUiTextRunV2>();
    try {
      for(const run of raster.runs){
        const placed:NativeUiTextRunV2['glyphs'][number][]=[];
        try{for(const p of run.glyphs)placed.push({glyph:this.#get(glyphs.get(p.key)!),x:p.x,y:p.y});}
        catch(error){for(const p of placed)p.glyph.leases--;throw error;}
        staged.set(run.node,this.#lease({...run,glyphs:placed}));
      }
    }catch(error){for(const run of staged.values())run.release();throw error;}
    if(publication.reset){for(const run of this.#runs.values())run.release();this.#runs.clear();}
    else for(const id of publication.removed){this.#runs.get(id)?.release();this.#runs.delete(id);}
    for(const [id,run]of staged){this.#runs.get(id)?.release();this.#runs.set(id,run);}
  }
  prepare(id:string):NativeUiTextRunV2 {
    const run=this.#runs.get(id);if(!run||this.#closed)throw Error('NATIVE_UI_PROJECT_RASTER_MISSING');
    for(const row of run.glyphs)row.glyph.leases++;
    return this.#lease(run);
  }
  dispose(){if(this.#closed)return;this.#closed=true;for(const run of this.#runs.values())run.release();this.#runs.clear();for(const g of this.#entries.values())g.canvas.close();this.#entries.clear();this.#bytes=0;}
}
