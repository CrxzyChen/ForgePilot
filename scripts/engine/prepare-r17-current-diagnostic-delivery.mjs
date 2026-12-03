import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve,extname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile,readJson} from './evidence.ts';

// Rebind existing functional actors to one current candidate. No assertion,
// fixture size, timeout, error code or performance limit is changed.
const buildPath=resolve('artifacts/engine-functional/r18-current-release/prepared-QgucB9/build-binding.json');
const preparedPath=resolve('artifacts/engine-functional/r17-current-candidate-functional/prepared-PfMzZ6/prepared.json');
const build=readJson(buildPath),prepared=readJson(preparedPath);
assert.equal(build.status,'PASS_CURRENT_PRIVATE_RELEASE_BUILD_ONLY');
const bindings={};
function bind(p,h=hashFile(p)){p=resolve(p);assert.equal(hashFile(p),h,p);bindings[p]=h;}
for(const[p,h]of Object.entries({...build.sourceHashes,...build.protectedHashes,...prepared.sources,...prepared.copied,...prepared.hashes}))bind(p,h);
for(const p of[process.argv[1],buildPath,preparedPath])bind(p);
const native=Object.fromEntries(build.executables.map(b=>{bind(b.path,b.sha256);return[b.name,b.path];}));
const base=resolve('artifacts/engine-functional/r17-current-diagnostic-delivery');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'prepared-')),derived=[];
const replacements=new Map();
function derive(original,name,extra=[]){
 original=resolve(original);bind(original);let source=readFileSync(original,'utf8');const edits=[];
 for(const[before,after]of[...Object.entries(native).map(([name,path])=>["'target/debug/"+name+".exe'",JSON.stringify(path)]),...extra]){
  const count=source.split(before).length-1;assert(count>0,before);source=source.replaceAll(before,after);edits.push({before,after,count});
 }
 const imports=[];
 source=source.replace(/from (['"])(\.{1,2}\/[^'"]+)\1/gu,(all,quote,path)=>{
  const target=resolve(dirname(original),path),replacement=replacements.get(target)??target;
  const after='from '+JSON.stringify(pathToFileURL(replacement).href);imports.push({before:all,after});return after;
 });
 const path=join(out,name+extname(original));writeFileSync(path,source);bind(path);
 derived.push({original,originalSha256:hashFile(original),path,sha256:hashFile(path),edits,imports});
 replacements.set(original,path);return path;
}
// All helper native selections are explicit. Source owners are private to this
// execution directory, preventing cross-run compute service attachment.
derive('scripts/r10/native-mcp-client.ts','native-mcp-client');
derive('scripts/engine/r17-measurement-mcp-client.mjs','measurement-client');
derive('scripts/engine/r17-cold-build-client.mjs','cold-client');
const fixture=resolve('artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json');bind(fixture);
const budgetOriginal=resolve('docs/testing/R17-DIAGNOSTIC-BUDGET-ENTRIES-v2.json');bind(budgetOriginal);
const budgetPath=join(out,'budget-profile.json');writeFileSync(budgetPath,JSON.stringify({...readJson(budgetOriginal),preparedDelivery:preparedPath},null,2));bind(budgetPath);
const specs=[
 ['replay','check-r17-native-source-replay.ts',[fixture],3],
 ['logs','check-r17-native-input-log-v2.ts',[fixture],5],
 ['costs','check-r17-cost-commands.mjs',[preparedPath],9],
 ['errors','check-r17-build-resource-diagnostics.mjs',[preparedPath],9],
 ['budgets','check-r17-diagnostic-budget-entries.mjs',[budgetPath],9],
 ['builds','check-r17-game-build-phases.mjs',[],4],
 ['mcpBuilds','check-r17-mcp-build-phases.mjs',[preparedPath],7],
];
// Some actors do not directly name both native binaries. Restrict replacement
// candidates to existing literals while retaining exact counts in the manifest.
const actors=[];
for(const[name,file,args,expectedCases]of specs){
 const original=resolve('scripts/engine',file);let source=readFileSync(original,'utf8');
 const saved={...native};for(const key of Object.keys(native))if(!source.includes("'target/debug/"+key+".exe'"))delete native[key];
 const path=derive(original,name);Object.assign(native,saved);
 actors.push({name,path,args,expectedCases,computeDirectory:join(out,name+'-compute')});
}
const manifest={identity:'r17-current-diagnostic-delivery/1',status:'FROZEN_BEFORE_EXECUTION',originalCases:['P88-02-C1','P88-02-C2','P88-02-C3','P88-02-C4','P89-02-C1'],build:buildPath,prepared:preparedPath,fixture,budgetOriginal,budgetPath,actors,derived,bindings,method:'Original actors and assertions; exact native/bundle path and import substitutions only. Private compute owner environment. Current independent cold-build parity follows the successful current service build gate.',qualification:'NOT_RUN',formalAdmission:false};
writeFileSync(join(out,'manifest.json'),JSON.stringify(manifest,null,2));
console.log(JSON.stringify({manifest:join(out,'manifest.json'),actors}));
