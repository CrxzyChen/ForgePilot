import type {WebGlBitmapImage} from './webgl-surface.ts';

export type ViewportWorkerImages = {
  version:'viewport-worker-images/1';revision:number;
  entries:{path:string;bitmap:ImageBitmap;flipped:ImageBitmap}[];
};

/** Image resources belong to one channel lifetime. The renderer is retired
 * before disposal; decoded orientations match the original HTML upload path. */
export class ViewportWorkerImageOwner {
  readonly materials=new Map<string,WebGlBitmapImage>();
  readonly sprites=new Map<string,ImageBitmap>();
  #bitmaps=new Set<ImageBitmap>();#closed=false;#installed=false;#bytes=0;
  get work(){return{closed:this.#closed,images:this.materials.size,bitmaps:this.#bitmaps.size,bytes:this.#bytes};}
  install(packet:ViewportWorkerImages,revision:number,sources:Readonly<Record<string,string>>,otherDecodedBytes:number){
    const incoming=new Set<ImageBitmap>();
    if(Array.isArray(packet?.entries))for(const row of packet.entries)for(const value of [row?.bitmap,row?.flipped])
      if(typeof ImageBitmap!=='undefined'&&value instanceof ImageBitmap)incoming.add(value);
    try{
      if(this.#closed||this.#installed)throw Error('VIEWPORT_WORKER_IMAGES_CLOSED');
      if(!packet||Object.keys(packet).sort().join()!=='entries,revision,version'||packet.version!=='viewport-worker-images/1'||packet.revision!==revision||
          !Number.isSafeInteger(revision)||revision<1||!Array.isArray(packet.entries)||packet.entries.length>256||
          !Number.isSafeInteger(otherDecodedBytes)||otherDecodedBytes<0)throw Error('VIEWPORT_WORKER_IMAGES_PACKET');
      const materials=new Map<string,WebGlBitmapImage>();let bytes=0;
      for(const row of packet.entries){
        if(!row||Object.keys(row).sort().join()!=='bitmap,flipped,path'||typeof row.path!=='string'||!row.path.length||row.path.length>32768||
            !Object.hasOwn(sources,row.path)||materials.has(row.path)||!incoming.has(row.bitmap)||!incoming.has(row.flipped)||row.bitmap===row.flipped||
            row.bitmap.width<1||row.bitmap.height<1||row.bitmap.width!==row.flipped.width||row.bitmap.height!==row.flipped.height)
          throw Error('VIEWPORT_WORKER_IMAGE');
        bytes+=row.bitmap.width*row.bitmap.height*8;
        if(!Number.isSafeInteger(bytes)||bytes+otherDecodedBytes>256*1024*1024)throw Error('VIEWPORT_WORKER_IMAGE_BOUND');
        materials.set(row.path,{source:sources[row.path]!,bitmap:row.bitmap,flipped:row.flipped});
      }
      for(const [path,image] of materials){this.materials.set(path,image);this.sprites.set(path,image.bitmap);}
      this.#bitmaps=incoming;this.#bytes=bytes;this.#installed=true;
    }catch(error){for(const bitmap of incoming)if(!this.#bitmaps.has(bitmap))bitmap.close();throw error;}
  }
  dispose(){if(this.#closed)return;this.#closed=true;for(const b of this.#bitmaps)b.close();this.#bitmaps.clear();this.materials.clear();this.sprites.clear();this.#bytes=0;}
}
