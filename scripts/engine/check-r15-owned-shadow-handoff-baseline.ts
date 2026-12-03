import assert from 'node:assert/strict';import{readFileSync}from'node:fs';import{runEngineGate,hashFile}from'./evidence.ts';
const measured='artifacts/engine-functional/R15/controller-qualified-studio-frames/run-1YK9q3/result.json',profile='artifacts/r15-renderer-cpu-profile-BtD5Ik/summary.json';
await runEngineGate('R15','r15-render-animation/1','owned-shadow-handoff-before','BASELINE',[{id:'original-shadow-external-state-capture-and-complete-cpu-failures',run(){
 const r=JSON.parse(readFileSync(measured,'utf8'));assert.equal(r.status,'PASS');for(const k of['failures','skips','changedInputs'])assert.deepEqual(r[k],[]);
 for(const[p,h]of Object.entries({...r.hashes,...r.artifactHashes}))assert.equal(hashFile(p),h,p);
 const cpu=r.cases[0].details.measurements.map((m:any)=>m.observations.find((o:any)=>o.mode==='cpu'));assert.equal(cpu.length,3);assert.equal(cpu.filter((o:any)=>o.cpuBudget==='FAIL').length,2);
 const s=readFileSync('studio/electron/renderer/model-shadow-pass.ts','utf8');assert(s.includes('viewport = gl.getParameter(gl.VIEWPORT)'));assert(!s.includes('drawOwnedFrame'));
 const p=JSON.parse(readFileSync(profile,'utf8'));assert.equal(p.scope,'ACTUAL_CDP_CPU_PROFILE_AFTER_COLD_NONMINIFIED_DIAGNOSTIC_NOT_DEFAULT_TIMING_ACCEPTANCE');
 return{measurements:cpu.map((o:any)=>({p95:o.frameProcessingP95Ms,budget:o.cpuBudget})),profile,scope:'Immutable preconstruction depth state-capture source and measured failures; not qualification.'};
}}],['scripts/engine/check-r15-owned-shadow-handoff-baseline.ts','docs/design/R15-OWNED-SHADOW-HANDOFF-CONTRACT.json','studio/electron/renderer/model-shadow-pass.ts','studio/electron/renderer/webgl3d-renderer.ts','studio/electron/renderer/studio-primitive-instance-pool.ts',measured,profile]);
