import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createWriteStream, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve, join } from 'node:path';
import { createMcpOutputStream } from '../../../studio/server/mcp-output-stream.ts';

const payload = Buffer.alloc(2 * 1024 * 1024, 0x78);
if (process.argv[2] === '--writer') {
  // The MCP parent initializes stdout while creating its request Worker. On
  // POSIX this puts the shared pipe descriptor into nonblocking mode.
  void process.stdout;
  const sink = process.argv[3] === 'old' ? createWriteStream('', {fd:1,autoClose:false}) : createMcpOutputStream();
  let beats = 0, reported = false;const timer = setInterval(()=>beats++,5);
  const finish = error => { if(reported)return;reported=true;clearInterval(timer);process.stderr.write(JSON.stringify({error:error?.code??null,beats})+'\n');if(error)process.exitCode=1; };
  sink.on('error',finish);sink.end(payload,()=>finish());
} else {
  const out=resolve('artifacts/engine-product/N13','restricted-pipe-'+process.argv[2]);mkdirSync(out);
  const results=[];
  for (const method of ['old','current']) {
    const child=spawn(process.execPath,[fileURLToPath(import.meta.url),'--writer',method],{stdio:['ignore','pipe','pipe'],windowsHide:true});
    let bytes=0,stderr='';const hash=createHash('sha256');child.stdout.pause();
    child.stdout.on('data',chunk=>{bytes+=chunk.length;hash.update(chunk);});child.stderr.on('data',b=>stderr+=b);
    const resumed=setTimeout(()=>child.stdout.resume(),250),deadline=setTimeout(()=>child.kill(),10000);
    const exit=await new Promise((ok,fail)=>{child.once('error',fail);child.once('close',ok);});clearTimeout(resumed);clearTimeout(deadline);
    const row={method,exit,bytes,sha256:hash.digest('hex'),stderr};results.push(row);
    if(method==='current') {
      assert.equal(exit,0,stderr);assert.equal(bytes,payload.length);assert.equal(row.sha256,createHash('sha256').update(payload).digest('hex'));
      assert(JSON.parse(stderr).beats>0,'request loop remained responsive while reader paused');
    }
  }
  writeFileSync(join(out,'result.json'),JSON.stringify({status:'PASS_CURRENT_PIPE',target:process.platform,results,scope:'2 MiB exact delivery under 250 ms reader pause, no performance or device qualification; old writer outcome retained.'},null,2)+'\n',{flag:'wx'});
  console.log('PASS exact current pipe delivery; old outcome',results[0].exit);
}
