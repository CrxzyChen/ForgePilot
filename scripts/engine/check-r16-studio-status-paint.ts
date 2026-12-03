import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {cpSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,symlinkSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {hashFile,runEngineGate} from './evidence.ts';

const paths=process.argv.slice(2);assert.equal(paths.length,3,'Current Workbench/public/runtime receipts required');
const receipts=paths.map(p=>{const r=JSON.parse(readFileSync(p,'utf8'));assert.equal(r.status,'PASS');assert.deepEqual(r.changedInputs,[]);for(const[f,h]of Object.entries({...r.hashes,...r.artifactHashes}))assert.equal(hashFile(f),h,f);return r;});
const prior=dirname(receipts[0].cases[0].details.receipt);
const source=dirname(receipts[1].cases.find((c:{id:string})=>c.id==='ordinary-project10-mixed-sdk-player15').details.package);
const base=resolve('artifacts/engine-functional/r16-studio-status-paint');mkdirSync(base,{recursive:true});
const output=mkdtempSync(join(base,'run-'));
const entry=resolve('scripts/engine/r16-studio-status-paint-probe.mjs');
const syntax=spawnSync(process.execPath,['--check',entry],{encoding:'utf8',windowsHide:true});assert.equal(syntax.status,0,syntax.stderr);
const electron=createRequire(import.meta.url)('electron') as string;
const artifacts:string[]=[];
const all=(p:string)=>readdirSync(p,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name));
const runs=Array.from({length:1},(_,repetition)=>{
 const out=join(output,String(repetition+1)),root=join(out,'project'),appRoot=join(out,'app');
 cpSync(source,root,{recursive:true});mkdirSync(join(appRoot,'dist'),{recursive:true});mkdirSync(join(appRoot,'target/debug'),{recursive:true});
 for(const name of ['templates','schemas','third-party','assets'])symlinkSync(resolve(name),join(appRoot,name),'junction');
 symlinkSync(join(prior,'app/dist/electron'),join(appRoot,'dist/electron'),'junction');
 for(const name of ['game-runtime.exe','ai-game-player.exe','ui-runtime-v2.exe','kernelctl.exe','studio-host-clock.exe'])cpSync(resolve('target',name==='game-runtime.exe'?'release':'debug',name),join(appRoot,'target/debug',name));
 const config=join(out,'config.json');writeFileSync(config,JSON.stringify({out,root,appRoot,prior,observer:resolve('scripts/engine/owned-process-tree.py')}));
 return{out,root,appRoot,config,repetition:repetition+1};
});
await runEngineGate('R16','r16-game-ui-audio/1','studio-status-paint','SCOPED_UI_GEOMETRY_PIXEL_INTERACTION_NOT_PERFORMANCE_QUALIFICATION',runs.map(run=>({
 id:`ordinary-status-paint-repetition-${run.repetition}`,
 async run(){
  const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;for(const k of Object.keys(env))if(k.startsWith('AIGAME_STUDIO_')&&k.includes('GATE'))delete env[k];
  const child=spawn(electron,[entry,run.config],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';
  child.stdout.on('data',b=>{stdout+=b;process.stdout.write(b);});child.stderr.on('data',b=>stderr+=b);
  const timer=setTimeout(()=>child.kill(),180000);const exit=await new Promise<number|null>((yes,no)=>{child.once('close',yes);child.once('error',no);}).finally(()=>clearTimeout(timer));
  writeFileSync(join(run.out,'process.json'),JSON.stringify({exit,stdout,stderr},null,2));
  artifacts.push(...readdirSync(run.out).filter(n=>/[.](json|png)$/.test(n)).map(n=>join(run.out,n)));
  const result=JSON.parse(readFileSync(join(run.out,'result.json'),'utf8'));assert.equal(exit,0,JSON.stringify(result));assert.equal(result.status,'PASS');assert.deepEqual(result.errors,[]);
  return{receipt:join(run.out,'result.json'),repetition:run.repetition,qualification:'NOT_RUN'};
 }
})),[process.argv[1]!,entry,...paths,...receipts.flatMap(r=>Object.keys({...r.hashes,...r.artifactHashes})),...runs.flatMap(r=>[r.config,...all(r.root),...all(join(r.appRoot,'target'))]),electron,'docs/design/R16-STUDIO-STATUS-PAINT-CONTRACT.json','docs/design/R16-HOST-CLOCK-CONTRACT.json','scripts/engine/owned-process-tree.py'],()=>artifacts);
