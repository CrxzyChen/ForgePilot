// Addressable bounded byte reads. Hash/version policy belongs to Resources.
export class ContentPort {
  #base;
  constructor(base){this.#base=new URL(base);}
  async read(path,limit){
    if(!/^[\w./-]+$/.test(path)||path.includes('..')||!Number.isInteger(limit)||limit<1||limit>64*1024*1024)throw Error('WEB_CONTENT_ADDRESS');
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),30000);
    try{
      const r=await fetch(new URL(path,this.#base),{signal:controller.signal,cache:'no-store'});if(!r.ok)throw Error('WEB_CONTENT_READ');
      if(Number(r.headers.get('content-length'))>limit)throw Error('WEB_CONTENT_LIMIT');
      const reader=r.body.getReader(),chunks=[];let size=0;
      for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();throw Error('WEB_CONTENT_LIMIT');}chunks.push(value);}
      const result=new Uint8Array(size);let offset=0;for(const chunk of chunks){result.set(chunk,offset);offset+=chunk.length;}return result;
    }finally{clearTimeout(timer);}
  }
}
