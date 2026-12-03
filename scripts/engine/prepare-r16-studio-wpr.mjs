import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {cpSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,symlinkSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {hashFile} from './evidence.ts';
import {verifiedRustRegression} from '../r10/architecture-rust-regression.ts';

const receiptPath=resolve(process.argv[2]);
const delivery=JSON.parse(readFileSync(receiptPath,'utf8'));
assert.equal(delivery.status,'PASS');assert.deepEqual(delivery.changedInputs,[]);
assert.equal(delivery.cases.length,6);assert(delivery.cases.every(c=>c.status==='PASS'));
for(const [path,hash]of Object.entries({...delivery.hashes,...delivery.artifactHashes}))assert.equal(hashFile(path),hash,path);
const rust=verifiedRustRegression();
const base=resolve('artifacts/engine-functional/r16-studio-wpr-window');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'run-')),root=join(out,'project'),appRoot=join(out,'app'),control=join(out,'wpr-control');
const source=dirname(delivery.cases.find(c=>c.id==='ordinary-project10-mixed-sdk-player15').details.package);
cpSync(source,root,{recursive:true});mkdirSync(join(appRoot,'dist/electron'),{recursive:true});mkdirSync(join(appRoot,'target/debug'),{recursive:true});mkdirSync(control);
for(const name of ['templates','schemas','third-party','assets'])symlinkSync(resolve(name),join(appRoot,name),'junction');
for(const name of ['game-runtime.exe','ai-game-player.exe','ui-runtime-v2.exe','kernelctl.exe','studio-host-clock.exe'])cpSync(resolve('target',name==='game-runtime.exe'?'release':'debug',name),join(appRoot,'target/debug',name));
const nonce=randomUUID().replaceAll('-','');
const config=join(out,'config.json');writeFileSync(config,JSON.stringify({out,root,appRoot,observer:resolve('scripts/engine/owned-process-tree.py'),wprControl:control,wprNonce:nonce}));
const original=resolve('scripts/engine/r16-studio-steady-trace-probe.mjs');
let probe=readFileSync(original,'utf8');
function replaceOnce(before,after){assert.equal(probe.split(before).length,2,before);probe=probe.replace(before,after);}
replaceOnce('import {readFileSync,writeFileSync}', 'import {readFileSync,writeFileSync,existsSync}');
replaceOnce('const {out,root,appRoot,observer}=', 'const {out,root,appRoot,observer,wprControl,wprNonce}=');
const hooks=`
const wprEnabled=process.env.R16_WPR_CAPTURE==='1';
const wprCue=(name)=>{if(wprEnabled)writeFileSync(wprControl+'/'+name+'.json',JSON.stringify({nonce:wprNonce,pid:process.pid,birth:rootBirth,unixMs:Date.now(),monoNs:process.hrtime.bigint().toString()}));};
async function wprState(wanted){if(!wprEnabled)return;for(let i=0;i<450;i++){if(existsSync(wprControl+'/state.json')){const s=JSON.parse(readFileSync(wprControl+'/state.json','utf8'));assert.equal(s.nonce,wprNonce);if(s.state==='FAILED')throw Error('WPR:'+s.failure);if(s.state===wanted)return s;}await new Promise(r=>setTimeout(r,100));}throw Error('WPR_STATE_TIMEOUT:'+wanted);}
`;
replaceOnce("const write=(n,v)=>writeFileSync(out+'/'+n+'.json',JSON.stringify(v,null,2));", "const write=(n,v)=>writeFileSync(out+'/'+n+'.json',JSON.stringify(v,null,2));"+hooks);
replaceOnce("report.warm=await sample('warm',120,120);write('warm',report.warm);", "report.warm=await sample('warm',120,120);write('warm',report.warm);wprCue('start');report.wprStart=await wprState('CAPTURING');");
replaceOnce("report.measured=await sample('measured',600,600);write('measured',report.measured);", "report.measured=await sample('measured',600,600);write('measured',report.measured);wprCue('stop');report.wprStop=await wprState('STOPPED');");
replaceOnce("}finally{\r\n  await stopTrace()", "}finally{\r\n  wprCue('stop');\r\n  await stopTrace()");
const entry=join(out,'probe.mjs');writeFileSync(entry,probe);
const syntax=spawnSync(process.execPath,['--check',entry],{encoding:'utf8',windowsHide:true});assert.equal(syntax.status,0,syntax.stderr);
const walk=path=>readdirSync(path,{withFileTypes:true}).flatMap(e=>{
 const p=join(path,e.name);if(e.isDirectory())return ['target','node_modules','.git'].includes(e.name)?[]:walk(p);return e.isFile()?[p]:[];
});
const electron=createRequire(import.meta.url)('electron');
const inputs=[receiptPath,...Object.keys({...delivery.hashes,...delivery.artifactHashes}),...Object.keys(rust.hashes),rust.report,process.argv[1],original,entry,config,...walk(root).filter(p=>!p.includes('\\.aigame\\local\\')),...walk('studio'),...walk('schemas'),...walk('templates'),...walk(join(appRoot,'target')),process.execPath,electron,resolve(process.env.SystemRoot,'System32/wpr.exe'),'scripts/build-electron.mjs','scripts/mikktspace-bundle-plugin.mjs','scripts/copy-installed-authoring-fixtures.mjs','scripts/engine/capture-r16-studio-wpr.py','scripts/engine/run-r16-studio-wpr.mjs','docs/testing/R16-STUDIO-WPR-WINDOW.json','docs/testing/R16-STUDIO-STEADY-TRACE.json','package-lock.json'];
const before=Object.fromEntries([...new Set(inputs.map(p=>resolve(p)))].map(p=>[p,hashFile(p)]));
const build=spawnSync(process.execPath,['scripts/build-electron.mjs'],{env:{...process.env,AIGAME_STUDIO_BUILD_OUTPUT:join(appRoot,'dist/electron')},encoding:'utf8',windowsHide:true,timeout:180000,maxBuffer:32*1024*1024});
writeFileSync(join(out,'build.json'),JSON.stringify({status:build.status,error:build.error?.message,stdout:build.stdout,stderr:build.stderr},null,2));
assert(!build.error,build.error?.message);assert.equal(build.status,0,build.stderr);
for(const [p,h]of Object.entries(before))assert.equal(hashFile(p),h,p);
const hashes={...before,...Object.fromEntries(walk(join(appRoot,'dist/electron')).map(p=>[p,hashFile(p)]))};
const request={identity:'r16-studio-wpr-window/1',nonce,control,config,entry,electron,hashes,toolPaths:[process.execPath,electron,resolve(process.env.SystemRoot,'System32/wpr.exe')],qualification:'NOT_RUN',scope:'Prepared ordinary mixed workload; no privileged recording or performance qualification yet.'};
const requestPath=join(out,'capture-request.json');writeFileSync(requestPath,JSON.stringify(request,null,2));
console.log(JSON.stringify({request:requestPath,config,entry,bindings:Object.keys(hashes).length,status:'PREPARED_NOT_RUN'}));
