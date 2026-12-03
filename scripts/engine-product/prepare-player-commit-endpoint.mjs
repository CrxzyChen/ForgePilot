/** Compile an isolated ordinary runtime fixture for the current source-bound Player. */
import assert from 'node:assert/strict';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {resolve,join,dirname,relative} from 'node:path';
import {build} from 'esbuild';
import {createNativePlayerPackagePreparer} from '../../studio/workspace/player-build-service.ts';
import {hashFile} from '../engine/evidence.ts';
import {referenceMachine} from '../engine/reference-machine.ts';
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const [receiptArg,preset]=process.argv.slice(2);assert(['mixed','3d','2d'].includes(preset));
const receiptPath=resolve(receiptArg),receipt=read(receiptPath);
assert.equal(receipt.status,'PASS');assert.deepEqual(receipt.changedInputs,[]);assert.equal(receipt.runs.length,4);
assert.deepEqual(receipt.runs[1].coverage,{passed:5,required:5,failedAndIgnoredZero:true});
assert.equal(receipt.identity,'n08-commit-endpoint-player-build/1');
assert.deepEqual(receipt.runs[0].coverage,{passed:3,required:3,failedAndIgnoredZero:true});
assert.deepEqual(receipt.runs[2].coverage,{passed:10,required:10,failedAndIgnoredZero:true});
const hashes={...receipt.hashes,...receipt.binaries,[receiptPath]:hashFile(receiptPath)};
for(const run of receipt.runs){assert.equal(run.status,'PASS');assert.equal(hashFile(run.log),run.logHash);hashes[run.log]=run.logHash;}
for(const[p,h]of Object.entries(hashes))assert.equal(hashFile(p),h,p);
const originalContract=resolve('docs/development/contracts/N08-ENGINE-PROFILE-WINDOW.json');
const source=read(originalContract).source;assert.equal(hashFile(source.path),source.sha256);
const selected=read(source.path).find(row=>row.id===preset);assert(selected);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/player-commit-endpoint-'));
const project=join(out,'fixture',preset);mkdirSync(project,{recursive:true});
for(const[name,h]of Object.entries(selected.completedSource)){
 assert(!name.includes('..')&&!/^[A-Za-z]:/.test(name));const from=join(selected.root,name),to=join(project,name);
 assert.equal(hashFile(from),h,from);mkdirSync(dirname(to),{recursive:true});copyFileSync(from,to);assert.equal(hashFile(to),h);hashes[from]=h;
}
const manifest=read(join(project,'scripts/runtime.json'));assert.equal(manifest.version,'game-project/10');
assert.equal(hashFile(join(project,'scripts/game-sdk.d.ts')),hashFile('sdk/game-sdk/game-sdk.d.ts'));
const objects=read(join(project,manifest.scene)).objects.length;assert.equal(objects,{mixed:1198,'3d':1196,'2d':1191}[preset]);
const binary=resolve('target/release/ai-game-player.exe');assert.equal(hashFile(binary),receipt.binaries[binary]);
const compiled=createNativePlayerPackagePreparer({imageInspectorExecutable:binary,uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')})(project,
 {id:'fixture:n08-engine-'+preset,name:'N08 engine '+preset,version:'1'},manifest.scene,'functional-n08-engine-profile');
assert.equal(compiled.payload.runtime.native.version,'native-player/15');
const packagePath=join(project,'engine-profile.player.json');writeFileSync(packagePath,JSON.stringify(compiled.payload));
for(const[name,h]of Object.entries(selected.completedSource))assert.equal(hashFile(join(project,name)),h,name);
const walk=dir=>readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(join(dir,e.name)):[join(dir,e.name)]);
const deps=await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
for(const p of [...Object.keys(deps.metafile.inputs),...walk(project),originalContract,source.path,'docs/development/contracts/N08-PLAYER-ENGINE-PROFILE.json'])hashes[resolve(p)]=hashFile(p);
const hardware=referenceMachine();const measurement=read('docs/design/R16-MEASUREMENT-CONTRACT.json');assert.equal(hardware.id,measurement.reference.id);
writeFileSync(join(out,'hardware.json'),JSON.stringify(hardware,null,2));
writeFileSync(join(out,'build-binding.json'),JSON.stringify({executable:binary,executableSha256:hashFile(binary),sourceHashes:hashes,protectedHashes:{}},null,2));
writeFileSync(join(out,'baseline.json'),JSON.stringify({identity:'n08-player-engine-profile/1',preset,objects,seed:1801,manifest:manifest.version,project,package:{path:packagePath,sha256:hashFile(packagePath)},qualification:'NOT_RUN',sourceReceipt:receiptPath,projectRelativeFiles:walk(project).map(p=>relative(project,p))},null,2));
console.log(JSON.stringify({prepared:out,preset,objects,files:Object.keys(hashes).length}));
