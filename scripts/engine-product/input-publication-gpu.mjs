/** Opt-in non-overlapping GPU command intervals, with actual query retirement. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
process.env.N08_PUBLICATION_CONTRACT='docs/development/contracts/N08-PUBLICATION-GPU.json';
const source=resolve('scripts/engine-product/input-publication-waits.mjs');let code=readFileSync(source,'utf8');
const helper=`
const n08Sections=new Map<string,WebGlGpuPassObserver>();let n08Gl:WebGL2RenderingContext|undefined,n08Make:any,n08Remove:any,n08Created=0,n08Deleted=0;const n08Owned=new Set<WebGLQuery>();
function n08Section(name:string,action:string,gl:WebGL2RenderingContext,tick:number){
 if(!(globalThis as any).__n08GpuSectionsEnabled)return;
 if(!n08Gl){n08Gl=gl;n08Make=gl.createQuery;n08Remove=gl.deleteQuery;gl.createQuery=function(){const q=n08Make.call(gl);if(q){n08Created++;n08Owned.add(q);}return q;};gl.deleteQuery=function(q){if(q){if(!n08Owned.delete(q))throw Error('N08_QUERY_FOREIGN_DELETE');n08Deleted++;}return n08Remove.call(gl,q);};}
 if(n08Gl!==gl)throw Error('N08_QUERY_FOREIGN_CONTEXT');
 if(action==='commit'){for(const o of n08Sections.values())o.present(0);return;}
 if(action==='abort'){for(const o of n08Sections.values())o.abort();return;}
 let o=n08Sections.get(name);if(!o){o=new WebGlGpuPassObserver(gl);n08Sections.set(name,o);}if(action==='begin')o.begin(tick);else if(action==='end')o.end();else throw Error('N08_QUERY_ACTION');
}
(globalThis as any).__n08GpuSectionsFinish=()=>{
 const phases=Object.fromEntries([...n08Sections].map(([name,o])=>[name,o.report()]));
 for(const o of n08Sections.values())o.dispose();n08Sections.clear();
 if(n08Gl){n08Gl.createQuery=n08Make;n08Gl.deleteQuery=n08Remove;}
 if(n08Owned.size||n08Created!==n08Deleted)throw Error('N08_QUERY_RETIREMENT');
 return{phases,created:n08Created,deleted:n08Deleted,live:n08Owned.size,scope:'GPU command interval elapsed, includes command-stream idle; no compositor or scanout'};
};
`;
const changes=[
 ['const gpuPassObservers = new WeakMap<WebGL2RenderingContext, WebGlGpuPassObserver>();','const gpuPassObservers = new WeakMap<WebGL2RenderingContext, WebGlGpuPassObserver>();'+helper],
 ['cpuPhases?.resume();clearSurface();}',"cpuPhases?.resume();n08Section('prepare-shadow','begin',gl,snapshot.tick);clearSurface();}"],
 ['  gpuPass?.begin(snapshot.tick);',"  if(asyncIdentity){n08Section('prepare-shadow','end',gl,snapshot.tick);n08Section('main','begin',gl,snapshot.tick);}gpuPass?.begin(snapshot.tick);"],
 ['  gpuPass?.end();',"  gpuPass?.end();if(asyncIdentity){n08Section('main','end',gl,snapshot.tick);n08Section('overlay-composite','begin',gl,snapshot.tick);}"],
 ['  input.animationBatch?.onStats?.({',"  if(asyncIdentity)n08Section('overlay-composite','end',gl,snapshot.tick);input.animationBatch?.onStats?.({"],
 ['  selectedPresenter.frame++;',"  if(asyncIdentity)n08Section('', 'commit',gl,snapshot.tick);selectedPresenter.frame++;"],
 ['  } catch (error) { gpuPass?.abort(); throw error; }',"  } catch (error) { if(asyncIdentity)n08Section('','abort',gl,snapshot.tick);gpuPass?.abort(); throw error; }"],
];
const anchor="if(resolve(file)===resolve('studio/electron/renderer/webgl3d-renderer.ts')){\n const changes=[";
// Apply the original boundary substitution first, then instrument its exact result.
changes[1]=["cpuPhases?.resume();(globalThis as any).__n08FenceTrace?.event(26,1,snapshot.tick,0);clearSurface();}","cpuPhases?.resume();(globalThis as any).__n08FenceTrace?.event(26,1,snapshot.tick,0);n08Section('prepare-shadow','begin',gl,snapshot.tick);clearSurface();}"];
const appendix=`
{const trace=(globalThis as any).__n08FenceTrace,begin=trace.begin,end=trace.end,report=trace.report;let gpuSections:any;
 trace.begin=()=>{begin();(globalThis as any).__n08GpuSectionsEnabled=true;};
 trace.end=()=>{(globalThis as any).__n08GpuSectionsEnabled=false;gpuSections=(globalThis as any).__n08GpuSectionsFinish();end();};
 trace.report=()=>({...report(),gpuSections});}
`;
// Existing transform runs changes in array order, so append the phase edits after the boundary edits.
const marker="code=code.replace(marker,";assert.equal(code.split(marker).length,2);
const injected=`  replace(${JSON.stringify(anchor)},${JSON.stringify(anchor+'\n'+changes.map(c=>JSON.stringify(c).replaceAll('\\n','\\\\n')).join(',')+',')});\n  replace('end:()=>{enabled=false;}}});}', 'end:()=>{enabled=false;}}});}'+${JSON.stringify(appendix)});\n`;
// The later boundary insertion prepends its change, before these GPU changes.
code=code.replace(marker,marker+JSON.stringify(injected)+'+');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-publication-gpu-adapter-')),generated=join(out,'run.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),changes,appendix,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
