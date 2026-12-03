// Re-execute the original composition C1 body with source-bound before/after binaries.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
const [label,runtimeArg,playerArg]=process.argv.slice(2);
assert(/^[a-z0-9-]+$/u.test(label??''));assert(runtimeArg&&playerArg);
const out=resolve('artifacts/engine-product/N11','simulation-composition-'+label);mkdirSync(out);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const readBinding=arg=>{const path=resolve(arg),binding=JSON.parse(readFileSync(path)),exe=resolve(dirname(path),binding.executable);assert.equal(sha(readFileSync(exe)),binding.sha256);return {path,binding,exe};};
const runtime=readBinding(runtimeArg),player=readBinding(playerArg);
assert.equal(runtime.binding.buildProfile,'dev');assert.equal(player.binding.buildProfile,'release');
const sourcePath='scripts/check-r10-architecture-composition.ts',source=readFileSync(sourcePath,'utf8');
const original=source.slice(source.indexOf('    const scratch ='),source.indexOf('\n  } },'));
assert(original.includes('assert.deepEqual(normalized(runs[0]!.renderSnapshot.payload), normalized(session.renderSnapshot(1, 0)!.payload));'));
const replacements=[
 ["resolve('target/debug/ai-game-player.exe')",'playerExecutable'],
 ["resolve('target/debug/game-runtime.exe')",'runtimeExecutable'],
 ["resolve('artifacts/r10-architecture/headless-parity-')",'join(outputDirectory,"fixture-")'],
];
let body=original;
for(const [before,after] of replacements){assert.equal(body.split(before).length-1,1);body=body.replace(before,after);}
let header=source.slice(0,source.indexOf('\nfunction playerCases'));
header=header.replaceAll("'../studio/","'"+pathToFileURL(resolve('studio')).href+'/').replaceAll("'./r10/","'"+pathToFileURL(resolve('scripts/r10')).href+'/');
const entry=join(out,'original-c1.ts');
writeFileSync(entry,header+`\nconst outputDirectory=${JSON.stringify(out)},playerExecutable=${JSON.stringify(player.exe)},runtimeExecutable=${JSON.stringify(runtime.exe)};\nconst run=async()=>{\n${body}\n};\ntry{const details=await run();writeFileSync(join(outputDirectory,'result.json'),JSON.stringify({status:'PASS',details},null,2));}catch(error){writeFileSync(join(outputDirectory,'result.json'),JSON.stringify({status:'FAIL',error:String(error?.stack??error)},null,2));process.exitCode=1;}\n`);
const method={sourcePath,sourceSha256:sha(readFileSync(sourcePath)),originalBodySha256:sha(original),replacements,entrySha256:sha(readFileSync(entry)),runtimeBinding:runtime.path,runtimeSha256:runtime.binding.sha256,playerBinding:player.path,playerSha256:player.binding.sha256,scope:'Original C1 assertions/body unchanged; executable locations and scratch destination adapted. Paired runs both use dev runtime and release Player. This supplements, not replaces, the original dev-profile composition gate.'};
writeFileSync(join(out,'method.json'),JSON.stringify(method,null,2)+'\n');
const child=spawnSync(process.execPath,[entry],{cwd:process.cwd(),encoding:'utf8',windowsHide:true,timeout:90000,maxBuffer:8*1024*1024});
writeFileSync(join(out,'run.log'),child.stdout+child.stderr);
assert(!child.error,child.error?.message);
const result=JSON.parse(readFileSync(join(out,'result.json')));
assert.equal(result.status,'FAIL');assert(result.error.includes('+   streaming: {'));assert(result.error.includes("version: 'native-static-stream-observation/1'"));
assert.equal(sha(readFileSync(sourcePath)),method.sourceSha256);
console.log(JSON.stringify({out,originalC1:result.status,observed:'Player includes streaming observation; Runtime projection does not',bodySha256:method.originalBodySha256}));
