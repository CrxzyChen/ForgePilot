import assert from 'node:assert/strict';
import {cpSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'vite';
import {build as dependencyBuild} from 'esbuild';
import {mikktspaceBundlePlugin} from '../mikktspace-bundle-plugin.mjs';
import {hashFile,readJson} from './evidence.ts';

const contractPath=resolve('docs/testing/R17-CURRENT-CANDIDATE-FUNCTIONAL-v1.json'),contract=readJson(contractPath);
const nativePath=resolve(contract.nativeBuild),native=readJson(nativePath),integration=readJson(contract.integration);
assert.equal(native.status,'PASS_CURRENT_PRIVATE_RELEASE_BUILD_ONLY');
assert.equal(integration.status,'VERIFIED_CURRENT_IK_CANDIDATE_AFFECTED_PATHS');
assert.equal(integration.build.sha256,hashFile(nativePath));
for(const[p,h]of Object.entries({...native.sourceHashes,...native.protectedHashes}))assert.equal(hashFile(p),h,p);
const desktopPath=resolve('artifacts/engine-functional/r18-ik-candidate-windows/prepared-dwtdyeto/delivery.json'),desktop=readJson(desktopPath);
const launcherPath=resolve('artifacts/engine-functional/r17-current-authorization/prepared-v80a5wxc/prepared.json'),launcher=readJson(launcherPath);
const base=resolve('artifacts/engine-functional/r17-current-candidate-functional');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'prepared-')),app=join(out,'app');mkdirSync(app);
const files=dir=>readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(join(dir,e.name)):[join(dir,e.name)]);
const sources={},copied={};
const bind=(p,h=hashFile(p))=>{p=resolve(p);assert.equal(hashFile(p),h,p);assert(!sources[p]||sources[p]===h,p);sources[p]=h;};
for(const p of[process.argv[1],contractPath,nativePath,contract.integration,desktopPath,launcherPath,'scripts/build-electron.mjs','scripts/mikktspace-bundle-plugin.mjs','package-lock.json'])bind(p);
for(const[p,h]of Object.entries(native.sourceHashes))bind(p,h);
for(const name of['assets','schemas','templates','third-party','package.json']){
 const source=resolve(name);for(const p of name==='package.json'?[source]:files(source))bind(p);
 cpSync(source,join(app,name),{recursive:true});
}
mkdirSync(join(app,'bin'));
for(const name of['kernelctl','studio-compute-guard','ui-runtime-v2']){
 const source=join(desktop.applicationRoot,'target/debug',name+'.exe');assert.equal(typeof desktop.hashes[source],'string');bind(source,desktop.hashes[source]);
 cpSync(source,join(app,'bin',name+'.exe'));copied[source]=hashFile(source);
}
for(const binary of native.executables){bind(binary.path,binary.sha256);cpSync(binary.path,join(app,'bin',binary.name+'.exe'));copied[binary.path]=binary.sha256;}
const old=new Map(Object.entries({...launcher.sources,...launcher.copied,...launcher.hashes}).map(([p,h])=>[resolve(p),h]));
for(const p of['crates/engine-mcp/src/main.rs','crates/engine-mcp/Cargo.toml']){assert(old.has(resolve(p)));bind(p,old.get(resolve(p)));}
const launcherBinary=join(launcher.applicationRoot,'bin/aigame-mcp.exe');assert(old.has(resolve(launcherBinary)));bind(launcherBinary,old.get(resolve(launcherBinary)));cpSync(launcherBinary,join(app,'bin/aigame-mcp.exe'));copied[launcherBinary]=hashFile(launcherBinary);
const entries=[['import-preview-worker','studio/model/model-import-preview-worker.ts','worker.js'],['engine-mcp','studio/server/engine-mcp-server.ts','server.js'],['native-session-worker','studio/workspace/runtime-session-worker.ts','worker.js'],['compute-service','studio/workspace/compute-service-host.ts','host.js'],['changeset-preview-worker','studio/workspace/changesets/preview-worker.ts','worker.js'],['workspace-lock-worker','studio/workspace/workspace-write-lock-worker.ts','worker.js']];
const deps=await dependencyBuild({entryPoints:entries.map(e=>e[1]),bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
for(const p of[...Object.keys(deps.metafile.inputs),...files(resolve('node_modules/typescript')),...files(resolve('node_modules/electron/dist'))])bind(p);
writeFileSync(join(out,'prebuild.json'),JSON.stringify({sources,copied,entries,actorsStarted:0},null,2));
for(const[directory,entry,name]of entries)await build({configFile:false,logLevel:'error',plugins:[mikktspaceBundlePlugin()],build:{outDir:join(app,'dist/electron',directory),emptyOutDir:true,target:'node22',sourcemap:true,lib:{entry:resolve(entry),formats:['es'],fileName:()=>name},rolldownOptions:{external:id=>id==='electron'||id==='typescript'||id.startsWith('node:')}}});
for(const[p,h]of Object.entries(sources))assert.equal(hashFile(p),h,p);
const preparedPath=join(out,'prepared.json');writeFileSync(preparedPath,JSON.stringify({identity:contract.identity,status:'PREPARED_NOT_EXECUTED',applicationRoot:app,runtimeExecutable:resolve('node_modules/electron/dist/electron.exe'),sources,copied,hashes:Object.fromEntries(files(app).map(p=>[p,hashFile(p)])),nativeBuild:{path:nativePath,sha256:hashFile(nativePath)},qualification:'NOT_RUN',formalAdmission:false},null,2));
const playerBuild=join(out,'player-build.json');writeFileSync(playerBuild,JSON.stringify({executableSha256:native.executables.find(b=>b.name==='ai-game-player').sha256,sourceHashes:native.sourceHashes,originalBuild:nativePath,originalBuildSha256:hashFile(nativePath)},null,2));
const manifest={};
for(const kind of['host','revision']){
 const original=resolve(kind==='host'?contract.actors[0]:contract.actors[1]);
 const originalProfile=resolve(kind==='host'?'docs/testing/R17-HOST-INTEGRATION-v1.json':'docs/testing/R17-RUNTIME-REVISION-INTEGRATION-v1.json');
 const profile={...readJson(originalProfile),preparedDelivery:preparedPath,...(kind==='host'?{playerBuild}:{}),currentCandidateContract:{path:contractPath,sha256:hashFile(contractPath)}};
 const profilePath=join(out,kind+'-profile.json');writeFileSync(profilePath,JSON.stringify(profile,null,2));
 let code=readFileSync(original,'utf8');const edits=[];
 const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};
 if(kind==='host'){
  replace("const out = mkdtempSync(join(base, 'run-')), artifacts: string[] = [];","const out = mkdtempSync(join(base, 'run-')), artifacts: string[] = [];\nprocess.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, 'source-compute-owner');");
  replace('envelopeClient(seed.roots.mcp, transcript, prepared)','envelopeClient(seed.roots.mcp, transcript, { ...prepared, env: { AIGAME_COMPUTE_SERVICE_DIRECTORY: join(out, "bundled-compute-owner") } })');
 }else{
  replace("const out = mkdtempSync(join(base, 'run-')), artifacts = [];","const out = mkdtempSync(join(base, 'run-')), artifacts = [];\nprocess.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, 'source-compute-owner');");
  replace('envelopeClient(root, transcript, prepared)','envelopeClient(root, transcript, { ...prepared, env: { AIGAME_COMPUTE_SERVICE_DIRECTORY: join(out, "bundled-compute-owner") } })');
 }
 code=code.replace(/from (['"])(\.{1,2}\/[^'"]+)\1/gu,(_all,_quote,path)=>'from '+JSON.stringify(pathToFileURL(resolve(dirname(original),path)).href));
 const actor=join(out,kind+(kind==='host'?'.ts':'.mjs'));writeFileSync(actor,code);
 manifest[kind]={actor,profile:profilePath,prepared:preparedPath,original:{path:original,sha256:hashFile(original)},edits,assertions:'ORIGINAL_UNCHANGED'};
}
writeFileSync(join(out,'manifest.json'),JSON.stringify(manifest,null,2));
console.log(JSON.stringify({out,manifest:join(out,'manifest.json'),...manifest}));
