import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve,extname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile,readJson} from './evidence.ts';

const base=resolve('artifacts/engine-functional/r17-current-authoring-closeout');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'prepared-')),bindings={},derived=[],actors=[];
function bind(p,h=hashFile(p)){p=resolve(p);assert.equal(hashFile(p),h,p);bindings[p]=h;}
const nativePath=resolve('artifacts/engine-functional/r18-current-release/prepared-QgucB9/build-binding.json');
const desktopPath=resolve('artifacts/engine-functional/r18-ik-candidate-windows/prepared-dwtdyeto/delivery.json');
const mcpPath=resolve('artifacts/engine-functional/r17-current-candidate-functional/prepared-PfMzZ6/prepared.json');
const native=readJson(nativePath),desktop=readJson(desktopPath),mcp=readJson(mcpPath);
for(const p of[process.argv[1],nativePath,desktopPath,mcpPath])bind(p);
for(const[p,h]of Object.entries({...native.sourceHashes,...native.protectedHashes,...desktop.sources,...desktop.copied,...desktop.hashes,...mcp.sources,...mcp.copied,...mcp.hashes}))bind(p,h);
const binaries=Object.fromEntries(native.executables.map(row=>{bind(row.path,row.sha256);return[row.name,row.path];}));
const deliveryPath=join(out,'desktop.json');writeFileSync(deliveryPath,JSON.stringify({...desktop,status:'PREPARED_CURRENT_BUILD_NOT_GUI_OR_LATENCY',provenance:{path:desktopPath,sha256:hashFile(desktopPath)}},null,2));bind(deliveryPath);
const originalFixture=resolve('artifacts/engine-functional/r17-ordinary-approval-isolation/regressions-1vaq7qpu/resource-fixture.json');bind(originalFixture);
const fixturePath=join(out,'resource-fixture.json');writeFileSync(fixturePath,JSON.stringify({...readJson(originalFixture),appRoot:desktop.applicationRoot},null,2));bind(fixturePath);
const originalDiscovery=resolve('docs/testing/R17-DISCOVERY-REVISION-v1.json');bind(originalDiscovery);
const discoveryProfile=join(out,'discovery-profile.json');writeFileSync(discoveryProfile,JSON.stringify({...readJson(originalDiscovery),preparedDelivery:mcpPath},null,2));bind(discoveryProfile);
const helperManifestPath=resolve('artifacts/engine-functional/r17-current-diagnostic-delivery/prepared-P66hw0/manifest.json');bind(helperManifestPath);
const helper=readJson(helperManifestPath).derived.find(r=>r.original.endsWith('r17-measurement-mcp-client.mjs'));bind(helper.path,helper.sha256);
for(const[name,originalPath,args,expectedCases]of[
 ['gui','artifacts/engine-functional/r17-ordinary-approval-isolation/regressions-1vaq7qpu/complete-review.mjs',[deliveryPath],1],
 ['templates','scripts/engine/check-r17-template-integration.mjs',[],3],
 ['admission','scripts/engine/check-r17-selected-source-admission.ts',[resolve('artifacts/engine-functional/r17-authoring-fixture-v4/prepared-A3ze5i/fixture.json')],10],
 ['discovery','scripts/engine/check-r17-discovery-revision.mjs',[discoveryProfile],9],
]){
 const original=resolve(originalPath);bind(original);let source=readFileSync(original,'utf8');const edits=[],imports=[];
 // GUI paths are relative to the verified application root. Its target/debug
 // names already contain the selected Release copies; replacing a join suffix
 // with an absolute candidate path would create an invalid executable path.
 const candidates=name==='gui'?[]:Object.entries(binaries).map(([n,p])=>["'target/debug/"+n+".exe'",JSON.stringify(p)]);
 if(name==='gui')candidates.push([JSON.stringify(originalFixture),JSON.stringify(fixturePath)]);
 for(const[before,after]of candidates){const count=source.split(before).length-1;if(count){source=source.replaceAll(before,after);edits.push({before,after,count});}}
 source=source.replace(/from (['"])(\.{1,2}\/[^'"]+)\1/gu,(all,quote,path)=>{
  const target=path==='./r17-measurement-mcp-client.mjs'?helper.path:resolve(dirname(original),path);
  const after='from '+JSON.stringify(pathToFileURL(target).href);imports.push({before:all,after});return after;
 });
 const path=join(out,name+extname(original));writeFileSync(path,source);bind(path);
 derived.push({original,originalSha256:hashFile(original),path,sha256:hashFile(path),edits,imports});
 actors.push({name,path,args,expectedCases,computeDirectory:join(out,name+'-compute')});
}
const manifest={identity:'r17-current-authoring-closeout/1',status:'FROZEN_BEFORE_EXECUTION',nativePath,desktopPath,mcpPath,deliveryPath,originalFixture,fixturePath,originalDiscovery,discoveryProfile,helperManifestPath,derived,actors,bindings,
 method:'Exact previous full GUI actor with unchanged18assertions and media fixtures, selecting the already verified current private desktop. Unchanged template/admission/discovery actors with only current native paths, private prepared delivery and relocated imports. No long timing/approval matrix repetition.',qualification:'NOT_RUN',formalAdmission:false};
writeFileSync(join(out,'manifest.json'),JSON.stringify(manifest,null,2));console.log(JSON.stringify({manifest:join(out,'manifest.json'),actors}));
