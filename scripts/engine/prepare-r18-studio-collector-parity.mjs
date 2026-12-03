import assert from 'node:assert/strict';
import {cpSync,copyFileSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {build} from 'vite';
import {mikktspaceBundlePlugin} from '../mikktspace-bundle-plugin.mjs';
import {readJson,hashFile} from './evidence.ts';

const priorPath=resolve('artifacts/engine-functional/r18-studio-continuous-collection/prepared-rpIur2/prepared.json'),prior=readJson(priorPath);
const reviewPath=resolve('artifacts/engine-functional/r18-studio-continuous-collection/review-5h1cgwbp/record.json'),review=readJson(reviewPath);
assert.equal(hashFile(reviewPath),'a67b4567df59499637e9755530163983a6bbc2c54e2d45ea405f29bed98b2a3d');
for(const row of review.bindings)assert.equal(hashFile(row.path),row.actual,row.path);
const contract=resolve('docs/testing/R18-STUDIO-COLLECTOR-PARITY-v1.json');
const base=resolve('artifacts/engine-functional/r18-studio-collector-parity');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'prepared-')),app=join(out,'app');cpSync(prior.app,app,{recursive:true});
const sourceHashes={...prior.sourceHashes,[priorPath]:hashFile(priorPath),[reviewPath]:hashFile(reviewPath),[contract]:hashFile(contract),[process.argv[1]]:hashFile(process.argv[1])};
for(const delta of review.postRunSourceApplicability)if(sourceHashes[delta.path])sourceHashes[delta.path]=delta.currentSha256;
const main=resolve('studio/electron/main.ts'),control=resolve('studio/workspace/runtime-control-service.ts'),edits=[];
const transforms=new Map([
 [main,['  workspace = new StudioCommandRegistry({\n    projectRoot,','  workspace = new StudioCommandRegistry({\n    ...(process.env.R18_COLLECT === "1" ? {nativeCommitCollection: {version:"studio-commit-collection/1" as const, retired(report:unknown) {(globalThis as any).__r18CommitFinal(report);}}}:{}),\n    projectRoot,']],
 [control,['    this.#root = root;','    this.#root = root;\n    (globalThis as any).__r18ParitySave = () => this.#require().savePersistent("observer");']],
]);
await build({configFile:false,plugins:[{name:'private-parity-selection',enforce:'pre',transform(code,id){const p=resolve(id.split('?')[0]);if(!id.includes('?')){try{sourceHashes[p]=hashFile(p);}catch{assert(p.includes('\0')||p.includes('virtual:'),p);}}const edit=transforms.get(p);if(edit){const text=code.replaceAll('\r\n','\n');assert.equal(text.split(edit[0]).length,2);edits.push({path:p,before:edit[0],after:edit[1]});return text.replace(edit[0],edit[1]);}}},mikktspaceBundlePlugin()],logLevel:'warn',build:{outDir:join(app,'dist/electron/main'),emptyOutDir:true,target:'node22',sourcemap:true,lib:{entry:main,formats:['es'],fileName:()=>'main.js'},rolldownOptions:{external:id=>id==='electron'||id==='typescript'||id.startsWith('node:')}}});
const wrapper=join(out,'main.mjs');
let entry=readFileSync(prior.entry,'utf8');
assert(entry.includes(JSON.stringify(join(prior.app,'dist/electron/main/main.js'))));
entry=entry.replace(JSON.stringify(join(prior.app,'dist/electron/main/main.js')),JSON.stringify(join(app,'dist/electron/main/main.js')));
entry=entry.replace('let finalCount=0;','let finalCount=0;writeFileSync(process.env.R18_LEDGER,JSON.stringify({finalCount:0,report:null}));');
entry=entry.replace('await import(pathToFileURL(',`let request='';let requested=false;process.stdin.setEncoding('utf8');process.stdin.on('data',chunk=>{request+=chunk;if(request.length>256)throw Error('PRIVATE_REQUEST_CAPACITY');if(request.endsWith('\\n')){if(requested||request!==JSON.stringify({op:'save'})+'\\n')throw Error('PRIVATE_REQUEST_INVALID');requested=true;void(async()=>{try{const receipt=await globalThis.__r18ParitySave();writeFileSync(process.env.R18_SAVE,JSON.stringify({status:'PASS',receipt}));}catch(e){writeFileSync(process.env.R18_SAVE,JSON.stringify({status:'FAIL',error:String(e.stack??e)}));}})();}});await import(pathToFileURL(`);
writeFileSync(wrapper,entry);
const profile=readJson('docs/testing/R18-WORKBENCH-LONG-RUN-v1.json');assert.equal(hashFile(profile.sourceJourney.path),profile.sourceJourney.sha256);
sourceHashes[profile.sourceJourney.path]=profile.sourceJourney.sha256;
const projects={};
for(const seed of readJson(profile.sourceJourney.path)){
 const project=join(out,'projects',seed.id);for(const [name,h]of Object.entries(seed.completedSource)){const from=join(seed.root,name),to=join(project,name);assert.equal(hashFile(from),h);mkdirSync(dirname(to),{recursive:true});copyFileSync(from,to);sourceHashes[from]=h;}
 projects[seed.id]={project,projectHashes:seed.completedSource};
}
const files=readdirSync(app,{recursive:true,withFileTypes:true}).filter(x=>x.isFile()).map(x=>join(x.parentPath,x.name));
const artifactHashes=Object.fromEntries([...files,wrapper].map(p=>[p,hashFile(p)]));
const record={identity:'r18-studio-collector-parity-prepared/1',out,app,entry:wrapper,electron:prior.electron,seed:prior.seed,runtime:prior.runtime,sourceHashes,artifactHashes,projects,edits,qualification:'NOT_RUN',formalAdmission:false};
writeFileSync(join(out,'prepared.json'),JSON.stringify(record,null,2));console.log(JSON.stringify({prepared:join(out,'prepared.json')}));
