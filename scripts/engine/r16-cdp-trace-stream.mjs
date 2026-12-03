import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {open,rename,stat,writeFile} from 'node:fs/promises';

async function bounded(action,milliseconds,label){
 let timer;
 try{return await Promise.race([action(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(label)),Math.max(1,milliseconds));})]);}
 finally{clearTimeout(timer);}
}

export async function drainCdpTrace(command,handle,target){
 const partial=target+'.partial',receipt=target+'.stream-result.json';
 for(const path of [target,partial,receipt]){
  const exists=await stat(path).then(()=>true,error=>{if(error.code==='ENOENT')return false;throw error;});
  assert(!exists,'TRACE_OUTPUT_ALREADY_USED:'+path);
 }
 const start=performance.now(),deadline=start+30000,hash=createHash('sha256');
 const result={identity:'r16-cdp-trace-stream/1',status:'FAIL',qualification:'NOT_RUN',bytes:0,chunks:0,maxChunkBytes:0,eof:false,streamClosed:false,fileClosed:false,errors:[],partial,target};
 const file=await open(partial,'wx');
 try{
  for(;;){
   assert(performance.now()<deadline,'TRACE_DRAIN_TIMEOUT');
   const row=await bounded(()=>command('IO.read',{handle,size:1024*1024}),deadline-performance.now(),'TRACE_READ_TIMEOUT');
   assert.equal(typeof row.data,'string');
   const bytes=Buffer.from(row.data,row.base64Encoded?'base64':'utf8');
   assert(bytes.length<=4*1024*1024,'UNBOUNDED_TRACE_CHUNK');
   let offset=0;
   while(offset<bytes.length){const written=await file.write(bytes,offset,bytes.length-offset);assert(written.bytesWritten>0,'TRACE_WRITE_NO_PROGRESS');offset+=written.bytesWritten;}
   hash.update(bytes);result.bytes+=bytes.length;result.chunks++;result.maxChunkBytes=Math.max(result.maxChunkBytes,bytes.length);
   if(row.eof){result.eof=true;break;}
  }
 }catch(error){result.errors.push(String(error.stack??error));}
 finally{
  try{await file.close();result.fileClosed=true;}catch(error){result.errors.push('FILE_CLOSE:'+String(error));}
  try{await bounded(()=>command('IO.close',{handle}),5000,'TRACE_CLOSE_TIMEOUT');result.streamClosed=true;}catch(error){result.errors.push('STREAM_CLOSE:'+String(error));}
 }
 result.sha256=hash.digest('hex');result.elapsedMilliseconds=performance.now()-start;
 if(result.eof&&result.fileClosed&&result.streamClosed&&result.errors.length===0){
  try{await rename(partial,target);result.status='PASS';}catch(error){result.errors.push('FINALIZE:'+String(error));}
 }
 await writeFile(receipt,JSON.stringify(result,null,2),{flag:'wx'});
 if(result.status!=='PASS')throw Object.assign(Error('TRACE_STREAM_FAILED:'+receipt),{traceStreamResult:result});
 return result;
}
