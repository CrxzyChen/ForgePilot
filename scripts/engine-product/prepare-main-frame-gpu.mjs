import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-MAIN-FRAME-GPU.json'),observer=resolve('scripts/engine-product/main-frame-gpu-observer.ts');
for(const[p,h]of Object.entries(JSON.parse(readFileSync(contract,'utf8')).sourceHashes))assert.equal(hashFile(p),h,p);
const source=resolve('scripts/engine-product/prepare-studio-engine-profile.mjs');let code=readFileSync(source,'utf8');
const o='(globalThis as any).__n08MainGpu';
const patches={
 'webgl3d-renderer.ts':[
  ['  const gpuPass = gpuPassObservers.get(gl);','  let n08MainFrame:any;const gpuPass = gpuPassObservers.get(gl);'],
  ["if(asyncIdentity){cpuPhases?.pause();yield 'draw-ready';cpuPhases?.resume();clearSurface();}",`if(asyncIdentity){cpuPhases?.pause();yield 'draw-ready';cpuPhases?.resume();n08MainFrame=${o}?.begin(gl,snapshot.tick);clearSurface();}`],
  ["  cpuPhases?.mark('shadow_prepare_submit');",`  ${o}?.next(n08MainFrame,'main-setup');cpuPhases?.mark('shadow_prepare_submit');`],
  ['  gpuPass?.begin(snapshot.tick);',`  ${o}?.next(n08MainFrame,'main-draw');gpuPass?.begin(snapshot.tick);`],
  ["  cpuPhases?.mark('main_draw');",`  ${o}?.next(n08MainFrame,'overlay-composite');cpuPhases?.mark('main_draw');`],
  ["  cpuPhases?.mark('overlay_composite');",`  ${o}?.end(n08MainFrame);cpuPhases?.mark('overlay_composite');`],
  ['  finally{if(!completed){',`  finally{if(!completed){${o}?.abort(n08MainFrame);`],
 ],
 'controller-gpu-candidate.ts':[
  ['  private sync:WebGLSync|null=null;','  private n08MainFrame=0;private sync:WebGLSync|null=null;'],
  ['      gl.flush();',`      gl.flush();if(this.timeoutPolicy==='pending')this.n08MainFrame=${o}?.fence(gl)??0;`],
  ['      const status=this.gl.clientWaitSync(this.sync!,0,0);',`      const status=this.gl.clientWaitSync(this.sync!,0,0);if(this.timeoutPolicy==='pending')${o}?.poll(this.gl,this.n08MainFrame,status);`],
 ],
};
const hook=`const p=${JSON.stringify(patches)}[file.split(String.fromCharCode(92)).join('/').split('/').at(-1)];if(p){for(const[before,after]of p){assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after});code=code.replace(before,()=>after);}return code;}\n`;
const append=`\nimport {MainFrameGpuObserver} from ${JSON.stringify(observer.replaceAll('\\','/'))};Object.assign(globalThis,{__n08MainGpu:new MainFrameGpuObserver(128)});`;
const anchor='code = code.replace(/';assert.equal(code.split(anchor).length,2);
const extra=`replace('  if (resolve(file) === main) {',${JSON.stringify(hook+'  if (resolve(file) === main) {')});\nreplace('return code + append;',${JSON.stringify('return code + append + '+JSON.stringify(append)+';')});\nreplace('const edits = [];',${JSON.stringify('const edits = [];'+[import.meta.filename,observer,contract].map(p=>`bindings[${JSON.stringify(p)}]=hashFile(${JSON.stringify(p)});`).join(''))});\n`;
code=code.replace(anchor,()=>extra+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/main-frame-gpu-build-adapter-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,patches,append,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
