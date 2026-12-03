// Browser transaction owner. Bytes are opaque: Storage validates the container.
export const SLOT_BYTES=1024*1024, TOTAL_BYTES=8*SLOT_BYTES, MAX_SLOTS=8;
export class StoragePort {
  #db; #closed=false; #transactions=new Set();
  async open() {
    if(this.#closed)throw Error('WEB_STORAGE_CLOSED');
    this.#db=await new Promise((resolve,reject)=>{const r=indexedDB.open('ai-game-web-storage-v1',1);r.onupgradeneeded=()=>r.result.createObjectStore('slots',{keyPath:'key'}).createIndex('game','game');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('WEB_STORAGE_BUSY'));});
    this.#db.onversionchange=()=>this.close();
  }
  execute(request) {
    if(this.#closed||!this.#db)return Promise.reject(Error('WEB_STORAGE_CLOSED'));
    const {game,slot,operation}=request;
    if(typeof game!=='string'||game.length>200||!/^\w[\w:./-]*$/.test(game)||!/^\w[\w-]{0,63}$/.test(slot)||!['read','write'].includes(operation))return Promise.reject(Error('WEB_STORAGE_ADDRESS'));
    const bytes=request.bytes===null?null:new Uint8Array(request.bytes);
    if(operation==='write'&&(!bytes||bytes.length>SLOT_BYTES))return Promise.reject(Error('WEB_SAVE_SIZE_LIMIT'));
    return new Promise((resolve,reject)=>{
      const tx=this.#db.transaction('slots',operation==='read'?'readonly':'readwrite',{durability:'strict'});this.#transactions.add(tx);
      let result,error;const store=tx.objectStore('slots'),key=JSON.stringify([game,slot]);
      tx.oncomplete=()=>{this.#transactions.delete(tx);resolve(result)};
      tx.onabort=tx.onerror=()=>{this.#transactions.delete(tx);reject(Error(error??(tx.error?.name==='QuotaExceededError'?'WEB_STORAGE_QUOTA':'WEB_STORAGE_IO')))};
      if(operation==='read') {const r=store.get(key);r.onsuccess=()=>{if(r.result&&(!(r.result.bytes instanceof ArrayBuffer)||r.result.bytes.byteLength>SLOT_BYTES)){error='WEB_SAVE_SIZE_LIMIT';tx.abort();return;}result=r.result?{bytes:Array.from(new Uint8Array(r.result.bytes))}:{missing:true}};}
      else {
        const r=store.index('game').getAll(IDBKeyRange.only(game),MAX_SLOTS+1);r.onsuccess=()=>{
          const own=r.result.filter(v=>v.game===game&&v.key!==key);
          if(own.length>=MAX_SLOTS||own.reduce((n,v)=>n+v.bytes.byteLength,bytes.length)>TOTAL_BYTES){error='WEB_STORAGE_QUOTA';tx.abort();return;}
          store.put({key,game,bytes:bytes.buffer});result={committed:true};
        };
      }
    });
  }
  close(){this.#closed=true;for(const tx of this.#transactions){try{tx.abort()}catch{}}this.#transactions.clear();this.#db?.close();this.#db=null;}
}
