import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname,join,resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashFile,runEngineGate } from './evidence.ts';

const contract='docs/testing/R16-STUDIO-UI-OBSERVATION-WINDOW.json',spec=JSON.parse(readFileSync(contract,'utf8'));
const bound=new Set<string>([process.argv[1]!,contract]);
const receipts=[spec.sourceInput,spec.runtimeBuild].map((p:string)=>{
  bound.add(p);const r=JSON.parse(readFileSync(p,'utf8'));assert.equal(r.status,'PASS');assert.deepEqual(r.changedInputs,[]);
  for(const [file,sha]of Object.entries({...r.hashes,...r.artifactHashes})){assert.equal(hashFile(file),sha,file);bound.add(file);}return r;
});
assert.equal(hashFile(spec.source),spec.sourceSha256);
const source=dirname(Object.keys(receipts[0].artifactHashes).find(p=>p.endsWith('input-latency.player.json'))!);
const base=resolve('artifacts/engine-functional/r16-studio-ui-observation-window');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'run-'));const all=(p:string)=>readdirSync(p,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name));
for(const dir of ['studio','schemas','templates',source])for(const p of all(dir))bound.add(p);
const originals=['scripts/build-electron.mjs','scripts/mikktspace-bundle-plugin.mjs','scripts/copy-installed-authoring-fixtures.mjs','scripts/engine/r16-studio-input-latency-probe.mjs','scripts/engine/r16-studio-ui-observation-probe.mjs','scripts/engine/owned-process-tree.py','package-lock.json'];originals.forEach(p=>bound.add(p));
const electron=createRequire(import.meta.url)('electron') as string;bound.add(electron);
const native=['target/release/game-runtime.exe','target/release/ai-game-player.exe','target/debug/ui-runtime-v2.exe','target/debug/kernelctl.exe','target/debug/studio-host-clock.exe'];native.forEach(p=>bound.add(p));
const apps:Record<string,string>={};const files:string[]=[];
const buildOriginal=readFileSync('scripts/build-electron.mjs','utf8');
let instrumented=buildOriginal;
for(const name of ['mikktspace-bundle-plugin.mjs','copy-installed-authoring-fixtures.mjs'])instrumented=instrumented.replace("'./"+name+"'",JSON.stringify(pathToFileURL(resolve('scripts',name)).href));
const anchor='plugins: [mikktspaceBundlePlugin(), ...(options.plugins ?? [])],';assert.equal(instrumented.split(anchor).length,2);
const plugin=`{name:'r16-existing-ui-work-configuration',enforce:'pre',transform(code,id){if(id.replaceAll('\\\\','/').split('?')[0]!==${JSON.stringify(resolve(spec.source).replaceAll('\\','/'))})return;for(const e of ${JSON.stringify(spec.edits)}){if(code.split(e.before).length!==2)throw Error('UI_WORK_CONFIGURATION_SOURCE_MISMATCH');code=code.replace(e.before,e.after);}return{code,map:null};}}`;
instrumented=instrumented.replace(anchor,`plugins: [${plugin}, mikktspaceBundlePlugin(), ...(options.plugins ?? [])],`);
const buildCandidate=join(out,'build-observed.mjs');writeFileSync(buildCandidate,instrumented);files.push(buildCandidate);
writeFileSync(join(out,'specialization.json'),JSON.stringify({source:spec.source,sourceSha256:spec.sourceSha256,edits:spec.edits,originalBuild:'scripts/build-electron.mjs',originalBuildSha256:hashFile('scripts/build-electron.mjs'),candidateBuild:buildCandidate,productChange:false,originalProbe:'scripts/engine/r16-studio-input-latency-probe.mjs',originalProbeSha256:hashFile('scripts/engine/r16-studio-input-latency-probe.mjs')},null,2));files.push(join(out,'specialization.json'));
async function run(exe:string,args:string[],env:NodeJS.ProcessEnv,folder:string,timeout:number){
  const child=spawn(exe,args,{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';
  child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);
  const timer=setTimeout(()=>child.kill(),timeout);
  const exit=await new Promise<number|null>((yes,no)=>{child.on('close',yes);child.on('error',no);}).finally(()=>clearTimeout(timer));
  const path=join(folder,'process.json');writeFileSync(path,JSON.stringify({exe,args,exit,stdout,stderr},null,2));files.push(path);return {exit,stdout,stderr};
}
await runEngineGate('R16',spec.identity,'studio-ui-observation-window','ISOLATED_BUILD_UI_COUNTER_CONFIG_ORIGINAL_WINDOW_JOURNEY_NOT_FULL_QUALIFICATION',[
  {id:'two-isolated-builds-only-existing-ui-work-configuration-differs',async run(){
    for(const mode of ['off','on']){
      const root=join(out,'app-'+mode);apps[mode]=root;mkdirSync(join(root,'target/debug'),{recursive:true});
      for(const p of native)cpSync(p,join(root,'target/debug',p.split('/').at(-1)!));
      for(const name of ['templates','schemas','third-party','assets'])symlinkSync(resolve(name),join(root,name),'junction');
      const r=await run(process.execPath,[mode==='on'?buildCandidate:'scripts/build-electron.mjs'],{...process.env,AIGAME_STUDIO_BUILD_OUTPUT:join(root,'dist/electron')},root,300000);
      assert.equal(r.exit,0,r.stderr);files.push(...all(join(root,'dist/electron')),...all(join(root,'target')));
    }
    return {apps,specialization:join(out,'specialization.json')};
  }},
  ...[1,1.5,2].flatMap(dpi=>['off','on'].map(mode=>({id:'original-twenty-inputs-dpr-'+dpi+'-'+mode,async run(){
    const destination=join(out,'dpi-'+dpi+'-'+mode);mkdirSync(destination);const root=join(destination,'project');cpSync(source,root,{recursive:true});
    const config=join(destination,'config.json');writeFileSync(config,JSON.stringify({out:destination,root,appRoot:apps[mode],dpi,repetition:0,observed:mode==='on',originalProbe:resolve('scripts/engine/r16-studio-input-latency-probe.mjs'),processObserver:resolve('scripts/engine/owned-process-tree.py')},null,2));
    const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;for(const key of Object.keys(env))if(key.startsWith('AIGAME_STUDIO_')&&key.includes('GATE'))delete env[key];
    const r=await run(electron,[resolve('scripts/engine/r16-studio-ui-observation-probe.mjs'),config],env,destination,90000);files.push(...all(destination));
    assert.equal(r.exit,0,r.stdout+r.stderr);const result=JSON.parse(readFileSync(join(destination,'result.json'),'utf8'));
    assert.equal(result.status,'PASS');assert.equal(result.actions.length,20);assert(result.p95UpperBoundMs<=100);
    const observation=JSON.parse(readFileSync(join(destination,'ui-observation.json'),'utf8'));
    assert(observation.publications.length>20);for(const p of observation.publications)assert.equal(p.work!==null,mode==='on');
    assert(observation.summaries.length>0);for(const summary of observation.summaries)assert.equal(summary.observeWork,mode==='on');
    console.log(JSON.stringify({dpi,mode,actions:20,publications:observation.publications.length,p95:result.p95UpperBoundMs}));
    return {receipt:join(destination,'result.json'),observation:join(destination,'ui-observation.json'),dpi,mode};
  }}))),
],[...bound],()=>files);
