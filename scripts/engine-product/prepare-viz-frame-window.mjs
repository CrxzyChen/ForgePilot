/** Reuse four GPU intervals, adding browser-clock marks after the ordinary warmup. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-VIZ-FRAME-WINDOW.json');
const spec=JSON.parse(readFileSync(contract,'utf8'));
for(const[p,h]of Object.entries(spec.sourceHashes))assert.equal(hashFile(p),h,p);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/complete-frame-build-adapter-'));
const original=resolve('scripts/engine-product/main-frame-gpu-observer.ts');
let observerCode=readFileSync(original,'utf8');const edits=[];
function patch(a,b){assert.equal(observerCode.split(a).length,2,a);observerCode=observerCode.replace(a,()=>b);edits.push({before:a,after:b});}
patch("  private status='IDLE';",`  private marks:Array<{name:string;at:number;frames:number}>=[];
  private mark(name:string){const frames=this.rows.length,at=performance.now();performance.mark(name,{startTime:at,detail:{frames}});this.marks.push({name,at,frames});}
  private status='IDLE';`);
patch("this.status='COLLECTING';}", "this.status='COLLECTING';this.mark('n08-complete-frame-start');}");
patch('  stop(){for(const h of this.handles)',"  stop(){this.mark('n08-complete-frame-end');for(const h of this.handles)");
patch("report(){return{version:'n08-main-frame-gpu/1',","report(){return{marks:this.marks,version:'n08-main-frame-gpu/1',");
const observer=join(out,'observer.ts');writeFileSync(observer,observerCode);
const source=resolve('scripts/engine-product/prepare-main-frame-gpu.mjs');
let code=readFileSync(source,'utf8').replace('N08-MAIN-FRAME-GPU.json','N08-VIZ-FRAME-WINDOW.json');
const anchor="observer=resolve('scripts/engine-product/main-frame-gpu-observer.ts')";
assert.equal(code.split(anchor).length,2);code=code.replace(anchor,()=>`observer=${JSON.stringify(observer)}`);
assert.equal(code.split('new MainFrameGpuObserver(128)').length,2);code=code.replace('new MainFrameGpuObserver(128)','new MainFrameGpuObserver(32)');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,
  (_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const generated=join(out,'prepare.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'method.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,
  contractSha256:hashFile(contract),observer,observerSha256:hashFile(observer),original,
  originalSha256:hashFile(original),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
