import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {Worker} from 'node:worker_threads';
import type {DigestWorkerReply} from './evidence-digest-worker.ts';

/** One validation invocation only. Expected hashes are still checked by every
 * caller; completion re-reads all observed bytes, never trusting file timestamps. */
export class CheckedEvidenceDigests {
  readonly #digests=new Map<string,string>();
  readonly #errors=new Map<string,unknown>();
  #busy=false;
  readonly #resources=new Int32Array(new SharedArrayBuffer(4*Int32Array.BYTES_PER_ELEMENT));
  #requests=0;
  #reads=0;
  #bytes=0;
  #read(path:string):string {
    const bytes=readFileSync(path);this.#reads++;this.#bytes+=bytes.length;
    return createHash('sha256').update(bytes).digest('hex');
  }
  hash(path:string):string {
    this.#idle();
    this.#requests++;
    const absolute=resolve(path),prior=this.#digests.get(absolute);
    if(this.#errors.has(absolute))throw this.#errors.get(absolute);
    if(prior!==undefined)return prior;
    const value=this.#read(absolute);this.#digests.set(absolute,value);return value;
  }
  verifyUnchanged():void {
    this.#idle();
    for(const[path,digest]of this.#digests)
      assert.equal(this.#read(path),digest,'Evidence changed during validation: '+path);
  }
  #idle():void {
    if(this.#busy)throw new Error('Evidence digest operation is already in progress');
  }
  async #readAll(paths:string[]) {
    const results:Array<{digest:string}|{error:unknown}>=[];
    const count=Math.min(4,paths.length),workers:Worker[]=[];
    try {
      await Promise.all(Array.from({length:count},(_,workerIndex)=>new Promise<void>((done,fail)=>{
        const selected=paths.flatMap((path,index)=>index%count===workerIndex?[{path,index}]:[]);
        const worker=new Worker(new URL('./evidence-digest-worker.ts',import.meta.url),{
          workerData:{paths:selected,resources:this.#resources.buffer},
        });
        workers.push(worker);
        let received=false;
        worker.once('message',(reply:DigestWorkerReply)=>{
          received=true;
          this.#reads+=reply.reads;this.#bytes+=reply.bytes;
          for(const result of reply.results){
            if('error'in result){
              const error=Object.assign(new Error(result.error.message),result.error);
              results[result.index]={error};
            } else results[result.index]={digest:result.digest};
          }
        });
        worker.once('error',fail);
        worker.once('exit',code=>{
          if(code===0&&received)done();else fail(new Error('Evidence digest worker exited without completion: '+code));
        });
      })));
    } finally {
      await Promise.all(workers.map(worker=>worker.terminate()));
    }
    return results;
  }
  /** Errors remain ordered by the caller's original synchronous hash requests. */
  async prefetch(paths:readonly string[]):Promise<void> {
    this.#idle();this.#busy=true;
    try {
      const selected=[...new Set(paths.map(path=>resolve(path)))].filter(path=>!this.#digests.has(path)&&!this.#errors.has(path));
      const results=await this.#readAll(selected);
      for(const [index,result]of results.entries()){
        if('error'in result)this.#errors.set(selected[index]!,result.error);
        else this.#digests.set(selected[index]!,result.digest);
      }
    } finally {this.#busy=false;}
  }
  async verifyUnchangedAsync():Promise<void> {
    this.#idle();this.#busy=true;
    try {
      const entries=[...this.#digests],results=await this.#readAll(entries.map(([path])=>path));
      for(const [index,result]of results.entries()){
        if('error'in result)throw result.error;
        const [path,digest]=entries[index]!;
        assert.equal(result.digest,digest,'Evidence changed during validation: '+path);
      }
    } finally {this.#busy=false;}
  }
  get resources(){return{openFiles:Atomics.load(this.#resources,0),peakOpenFiles:Atomics.load(this.#resources,1),buffers:Atomics.load(this.#resources,2),peakBuffers:Atomics.load(this.#resources,3),bufferBytes:1048576};}
  get work(){return{requests:this.#requests,uniqueFiles:this.#digests.size,hashReads:this.#reads,bytesRead:this.#bytes};}
}
