// The first driver remains frozen because the executed captures bind its bytes.
// This replay binds compiler method receivers and writes a separate receipt.
import ts from 'typescript';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
const methodPath=process.argv[2],method=JSON.parse(readFileSync(methodPath,'utf8')),out=dirname(methodPath);
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
const replacements=new Map([
  [resolve('studio/electron/renderer/native-audio-output-v2.ts'),readFileSync(join(out,'audio-output-candidate.ts'),'utf8')],
  [resolve('studio/electron/renderer/native-audio-web-device-v2.ts'),readFileSync(join(out,'web-device-candidate.ts'),'utf8')],
]);
for(const [p,h] of Object.entries({...method.productSources,...method.candidateSources}))assert.equal(sha(p),h,p);
const configPath=ts.findConfigFile(process.cwd(),p=>ts.sys.fileExists(p),'tsconfig.json');
const config=ts.readConfigFile(configPath,p=>ts.sys.readFile(p));
const parsed=ts.parseJsonConfigFileContent(config.config,ts.sys,dirname(configPath));
const options={...parsed.options,noEmit:true,incremental:false};
const host=ts.createCompilerHost(options),original=host.getSourceFile.bind(host);
host.getSourceFile=(name,version,onError,newFile)=>replacements.has(resolve(name))
  ?ts.createSourceFile(name,replacements.get(resolve(name)),version,true)
  :original(name,version,onError,newFile);
const program=ts.createProgram(parsed.fileNames,options,host);
const diagnostics=ts.getPreEmitDiagnostics(program);
const report={identity:'r16-scheduled-audio-virtual-candidate-full-typecheck/2',status:diagnostics.length?'FAIL':'PASS',qualification:'NOT_RUN',
  files:parsed.fileNames.length,rootProductChanged:false,compiler:ts.version,incrementalCacheUsed:false,
  diagnostics:diagnostics.map(d=>({code:d.code,file:d.file?.fileName,start:d.start,message:ts.flattenDiagnosticMessageText(d.messageText,'\n')})),
  hashes:{...method.productSources,...method.candidateSources,[methodPath]:sha(methodPath),[process.argv[1]]:sha(process.argv[1]),[configPath]:sha(configPath)},
  replayScope:'Same full project and two-module candidate overlay; compiler method receivers bound. First-driver lint findings retained; no candidate source or captured argument changed.'};
const path=join(out,'typecheck-receiver-v2.json');writeFileSync(path,JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({status:report.status,files:report.files,diagnostics:diagnostics.length,path}));
if(report.status!=='PASS')process.exitCode=1;
