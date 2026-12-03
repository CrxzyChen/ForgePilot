import {createHash} from 'node:crypto';
import {openSync,readSync,closeSync} from 'node:fs';
import {workerData,parentPort} from 'node:worker_threads';

type ReadError={name:string;message:string;stack?:string;code?:string;errno?:number;path?:string;syscall?:string};
export type DigestWorkerReply={reads:number;bytes:number;results:Array<{index:number;digest:string}|{index:number;error:ReadError}>};
const {paths,resources}=workerData as {paths:Array<{path:string;index:number}>;resources:SharedArrayBuffer};
const counters=new Int32Array(resources),reply:DigestWorkerReply={reads:0,bytes:0,results:[]};
function acquired(slot:number){
  const current=Atomics.add(counters,slot,1)+1;
  let peak=Atomics.load(counters,slot+1);
  while(current>peak){
    const observed=Atomics.compareExchange(counters,slot+1,peak,current);
    if(observed===peak)break;
    peak=observed;
  }
}
const buffer=Buffer.allocUnsafe(1048576);acquired(2);
try {
  for(const {path,index} of paths){
    try {
      const file=openSync(path,'r');acquired(0);
      try {
        const hash=createHash('sha256');let size=0;
        for(;;){
          const bytes=readSync(file,buffer,0,buffer.length,null);
          if(!bytes)break;
          hash.update(buffer.subarray(0,bytes));size+=bytes;
        }
        reply.reads++;reply.bytes+=size;
        reply.results.push({index,digest:hash.digest('hex')});
      } finally {try {closeSync(file);} finally {Atomics.sub(counters,0,1);}}
    } catch(caught){
      const error=caught as NodeJS.ErrnoException;
      reply.results.push({index,error:{name:error.name,message:error.message,stack:error.stack,code:error.code,errno:error.errno,path:error.path,syscall:error.syscall}});
    }
  }
} finally {Atomics.sub(counters,2,1);}
parentPort!.postMessage(reply);
