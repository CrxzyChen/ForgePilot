import assert from 'node:assert/strict';
import {cpSync,existsSync,mkdirSync,readFileSync,writeFileSync,symlinkSync} from 'node:fs';
import {resolve,join,relative,sep,dirname} from 'node:path';
import {StudioGameBuildService} from '../studio/workspace/studio-game-build-service.ts';
const [bindingArg,sourceArg,attempt]=process.argv.slice(2);assert(bindingArg&&sourceArg&&attempt);
const out=resolve('artifacts/engine-product/N14/07-offline-delivery',attempt);assert(!existsSync(out));mkdirSync(out,{recursive:true});
const root=join(out,'project'),source=resolve(sourceArg);cpSync(source,root,{recursive:true,filter:p=>!relative(source,p).split(sep).some(x=>['out','.aigame','.git'].includes(x))});
for(const[p,text]of Object.entries({'tests/case.json':'{"test":"retained"}','tests/case.ts':'export const retained = true;','tests/.env':'SYNTHETIC_PRIVATE_SENTINEL=not-a-real-secret','tests/nested/.ai/config.json':'{"syntheticPrivateSentinel":true}','replays/.aigame/private.json':'{"syntheticPrivateSentinel":true}','replays/session.json':'{"replay":"retained"}'})){mkdirSync(dirname(join(root,p)),{recursive:true});writeFileSync(join(root,p),text)}
const b=JSON.parse(readFileSync(bindingArg));
try{
 const builder=new StudioGameBuildService({projectRoot:root,runtimeExecutablePath:resolve(dirname(bindingArg),b.executable),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'),engineVersion:'0.4.0-preview.1'});
 const report=await builder.build('development');
 writeFileSync(join(out,'report.json'),JSON.stringify(report,null,2));
 assert(report.files['diagnostics/tests/case.json']);assert(report.files['diagnostics/tests/case.ts']);assert(report.files['diagnostics/replays/session.json']);
 const privateFiles=Object.keys(report.files).filter(p=>/(^|\/)(\.env|\.ai|\.aigame)(\/|$)/.test(p));assert.deepEqual(privateFiles,[],'Declared private exclusions apply to Development diagnostics too');
 const receipt=readFileSync(join(root,'.aigame/local/builds/development.json'),'utf8');
 const external=join(out,'outside-diagnostics');mkdirSync(external);writeFileSync(join(external,'sentinel.json'),'{}');symlinkSync(external,join(root,'tests/linked'),'junction');
 await assert.rejects(builder.build('development'),e=>e.code==='RUNTIME_INPUT_LOG_LINK_UNSUPPORTED');
 assert.equal(readFileSync(join(root,'.aigame/local/builds/development.json'),'utf8'),receipt);
 assert(existsSync(report.zipPath));
 writeFileSync(join(out,'result.json'),JSON.stringify({status:'PASS',checks:7,privateFiles,core:report.reproducibleCoreHash,link:'original-source-guard-rejects-before-output-selection',priorOutputRetained:true},null,2));console.log('PASS diagnostics private boundary and original link guard');
}catch(e){writeFileSync(join(out,'failure.json'),JSON.stringify({status:'FAIL',error:String(e),stack:e.stack},null,2));throw e}
