/** A fresh ordinary owner retries the exact retained source after real blob cancellation. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync,existsSync,readdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import {NativePreviewService} from '../studio/workspace/native-preview-service.ts';
const [cancelArg,bindingArg,attempt]=process.argv.slice(2),cancel=resolve(cancelArg),binding=JSON.parse(readFileSync(bindingArg));
const previous=JSON.parse(readFileSync(join(cancel,'result.json')));assert.equal(previous.status,'PASS_REAL_PARTIAL_BLOB_CANCEL_SCOPED');
assert(!existsSync(previous.prepare.scratch));assert.equal(readdirSync(join(cancel,'temp')).length,0);
const config=JSON.parse(readFileSync(cancel+'-config.json')),fixture=JSON.parse(readFileSync(config.projectBinding));
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex'),project=join(cancel,'project');
for(const [p,h]of Object.entries(fixture.sources))assert.equal(sha(join(project,p)),h,p);
const executable=resolve(bindingArg,'..',binding.executable);assert.equal(sha(executable),binding.sha256);
for(const [p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);
const out=resolve('artifacts/engine-product/N14/06-save-recovery',attempt);mkdirSync(out);
const obs=join(out,'observation');mkdirSync(obs);
const service=new NativePreviewService({projectRoot:project,executable,uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'),observation:{version:'native-game-host-observation/1',frames:32768,directory:obs}});
try{
 const started=await service.execute('player.preview.start',{quality:'high'});assert.equal(started.status,'running');
 await new Promise(r=>setTimeout(r,1800));const paused=await service.execute('player.preview.pause',{});assert.equal(paused.status,'paused');
 const stopped=await service.execute('player.preview.stop',{});assert(stopped.processRetired&&!stopped.forced);
 const report=JSON.parse(readFileSync(join(obs,readdirSync(obs)[0])));assert.equal(report.failure,null);assert(report.framesPresented>0);assert(Object.values(report.retirement).every(Boolean));
 for(const [p,h]of Object.entries(fixture.sources))assert.equal(sha(join(project,p)),h,p);
 writeFileSync(join(out,'result.json'),JSON.stringify({status:'PASS',cancel,cancelHash:sha(join(cancel,'result.json')),binding:bindingArg,sourceFiles:fixture.sources,started,paused,stopped,frames:report.framesPresented,retirement:report.retirement,scope:'Fresh ordinary owner after proven previous owner/child retirement; unchanged retained project. No delay injected into writer.'},null,2));
 console.log(JSON.stringify({status:'PASS',out,frames:report.framesPresented}));
}finally{await service.dispose();}
