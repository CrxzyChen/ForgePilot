import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { NativeGameHostClient } from '../studio/runtime-host/adapters/native-game-host-client.ts';

const folder=resolve(process.argv[2]);
const evidence=JSON.parse(readFileSync(join(folder,'electron-result.json'),'utf8'));
assert.equal(evidence.status,'PASS');
const sha=(path:string)=>createHash('sha256').update(readFileSync(path)).digest('hex');
const results:unknown[]=[];
for(const row of evidence.cases.filter((c:{report?:unknown})=>c.report)) {
  const report=row.report, root=report.outputDirectory;
  assert.equal(sha(report.zipPath),report.zipSha256);
  for(const [path,hash] of Object.entries(report.files))assert.equal(sha(join(root,path)),hash,path);
  const owner='preview:n14-package-'+report.profile;
  const child=spawn(join(root,report.executable),['--package',join(root,'game/player-package.json'),
    '--native-host-stdio','native-game-host/1','--native-host-owner',owner,'--save-root',join(folder,report.profile+'-saves')],
    {cwd:root,windowsHide:true,stdio:['pipe','pipe','pipe']});
  let stderr='';child.stderr.on('data',b=>{stderr+=b;});
  const exit=new Promise((accept,reject)=>{child.once('close',(code,signal)=>accept({code,signal}));child.once('error',reject);});
  const client=new NativeGameHostClient(child,owner);
  const watchdog=setTimeout(()=>child.kill(),60000);
  try {
    const ready=await client.ready;
    await client.request('pause');const step=await client.request('step');await client.request('resume');
    await client.request('close');const closed=await exit;assert.deepEqual(closed,{code:0,signal:null});
    assert(client.terminal?.workerReleased&&client.terminal.audioReleased&&client.terminal.rendererReleased&&client.terminal.windowReleased);
    results.push({profile:report.profile,status:'PASS',projectRevision:report.projectRevision,zipSha256:report.zipSha256,ready,step,closed,terminal:client.terminal});
  } finally {clearTimeout(watchdog);if(child.exitCode===null)child.stdin.end();writeFileSync(join(folder,report.profile+'-package-player.log'),stderr);}
}
assert.equal(results.length,2);
writeFileSync(join(folder,'package-ordinary.json'),JSON.stringify({status:'PASS',results,scope:'Ordinary packaged Player launch and retirement. Full game authoring/offline delivery stays N14-07; no performance/device qualification.'},null,2)+'\n');
console.log(JSON.stringify({status:'PASS',cases:results.length,folder}));
