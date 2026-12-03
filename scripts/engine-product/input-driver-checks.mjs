/** Measure existing synchronous GL error checks without changing their boundaries. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const mode=process.argv[2];assert(['prepare','capture'].includes(mode));
const source=resolve('scripts/engine-product/input-renderer-blocks.mjs');
const contract=resolve('docs/development/contracts/N08-INPUT-DRIVER-CHECKS.json');
for(const row of JSON.parse(readFileSync(contract,'utf8')).sources)assert.equal(hashFile(row.path),row.sha256,row.path);
let code=readFileSync(source,'utf8');const edits=[];
const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};
replace("const contract=resolve('docs/development/contracts/N08-INPUT-RENDERER-BLOCKS.json');",`const contract=resolve(${JSON.stringify(contract)});`);
replace("replace('docs/development/contracts/N08-CURRENT-PRESENTATION-QUEUE.json','docs/development/contracts/N08-INPUT-RENDERER-BLOCKS.json');",`replace('docs/development/contracts/N08-CURRENT-PRESENTATION-QUEUE.json',${JSON.stringify(contract.replaceAll('\\','/'))});`);
const driverHook=`
{
 const roles={
  'studio/electron/renderer/studio-main-draw-state.ts':'1',
  'studio/electron/renderer/controller-gpu-candidate.ts':"this.timeoutPolicy==='pending'?2:3",
  'studio/electron/renderer/skin-output-certificate.ts':'4',
 };
 for(const[path,role]of Object.entries(roles))if(resolve(file)===resolve(path)){
  const before='this.gl.getError()',after='((globalThis as any).__n08DriverChecks?.getError(this.gl,'+role+')??this.gl.getError())';
  assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after});code=code.replace(before,after);
  if(!path.endsWith('/controller-gpu-candidate.ts'))return code;
 }
}
`;
const driverAppend=`
{let enabled=false,sequence=0,overflow=0;const rows:number[][]=[];
Object.assign(globalThis,{__n08DriverChecks:{
 begin(){if(enabled||rows.length)throw Error('N08_DRIVER_TRACE_ALREADY_STARTED');enabled=true;},
 getError(gl:WebGL2RenderingContext,role:number){if(!enabled)return gl.getError();const started=performance.now();let result=-1,threw=1;try{result=gl.getError();threw=0;return result;}finally{const ended=performance.now();sequence++;if(rows.length<8192)rows.push([role,started,ended,result,threw,sequence]);else overflow++;}},
 end(){enabled=false;return{identity:'n08-input-driver-checks/1',rows,overflow,sequence};},
}});}
`;
if(mode==='prepare'){
 replace('JSON.stringify(receiverHook)',`JSON.stringify(${JSON.stringify(driverHook)}+receiverHook)`);
 replace(" const changes=[",` replace('const append=\x60','const append='+${JSON.stringify(JSON.stringify(driverAppend))}+'+\x60');\n const changes=[`);
}else{
 replace("'input-renderer-blocks','CURRENT120_RECEIVER_CALLBACK_AND_RAF_QUEUE_DIAGNOSTIC_NOT_QUALIFICATION'","'input-driver-checks','CURRENT120_EXISTING_GL_ERROR_CALL_WALL_INTERVALS_NOT_QUALIFICATION'");
 replace('r[4]>=0&&r[4]<=r[1]','r[4]>=0&&r[4]<=r[1]+0.000001');
 replace("state.receiverTraceIdentity='n08-input-renderer-blocks/1';","state.receiverTraceIdentity='n08-input-renderer-blocks/1';state.rafClockPrecisionMs=0.000001;state.driverChecks=state.presentationInputTrace.driverChecks;assert.equal(state.driverChecks.identity,'n08-input-driver-checks/1');assert.equal(state.driverChecks.overflow,0);assert(state.driverChecks.rows.length>0&&state.driverChecks.rows.length<=8192);assert.equal(state.driverChecks.sequence,state.driverChecks.rows.length);assert.deepEqual([...new Set(state.driverChecks.rows.map(r=>r[0]))].sort(),[1,2,3,4]);");
 const endReplacement='replace('+JSON.stringify('window.__n08FenceTrace.end();return window.__n08FenceTrace.report();')+','+JSON.stringify('window.__n08FenceTrace.end();return {...window.__n08FenceTrace.report(),driverChecks:window.__n08DriverChecks.end()};')+');\n';
 replace("replace(marker,'replace('+JSON.stringify(before)+','+JSON.stringify(after)+');\\n'+marker);",`replace(marker,${JSON.stringify(endReplacement)}+'replace('+JSON.stringify(before)+','+JSON.stringify(after)+');\\n'+marker);`);
 // Current collector's literal begin expression appears twice: replacement key
 // and replacement value. Alter only the latter generated begin invocation.
 const needle=' const marker=';
 const extra="replace(\"await evaluate('window.__n08FenceTrace.begin()');`);\",\"await evaluate('window.__n08FenceTrace.begin();window.__n08DriverChecks.begin()');`);\");\n";
 replace(needle,extra+needle);
}
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-driver-checks-adapter-')),generated=join(out,mode+'.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),adapter:import.meta.filename,adapterSha256:hashFile(import.meta.filename),generated,generatedSha256:hashFile(generated),edits},null,2));
await import(pathToFileURL(generated).href);
