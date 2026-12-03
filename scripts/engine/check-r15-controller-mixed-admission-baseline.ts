import assert from'node:assert/strict';import{readFileSync}from'node:fs';import{runEngineGate,hashFile}from'./evidence.ts';
const failed='artifacts/engine-functional/R15/controller-mixed-overlay/run-pq8QgA/result.json';
await runEngineGate('R15','r15-render-animation/1','controller-mixed-admission-before','BASELINE',[{id:'actual-current-controller-followers-mixed-source-cold-admission-rejection',run(){
 const r=JSON.parse(readFileSync(failed,'utf8'));assert.equal(r.status,'FAIL');assert.equal(r.cases.length,1);assert.equal(r.failures.length,1);assert.deepEqual(r.skips,[]);assert.deepEqual(r.changedInputs,[]);
 assert.match(r.failures[0].error,/Controller attachments require root 3D followers/);
 const p='studio/compiler/native-controller-attachments.ts';assert.equal(hashFile(p),r.hashes[p]);assert(readFileSync(p,'utf8').includes("if(scene.space!=='3d')attachmentError"));
 return{actualFailure:failed,compiler:'REJECTED',runtime:'NOT_RUN',studio:'NOT_RUN',player:'NOT_RUN',scope:'Actual authored mixed controller/32root3D follower/64sprite fixture rejected before either host. Not availability or performance acceptance.'};
}}],['scripts/engine/check-r15-controller-mixed-admission-baseline.ts','docs/design/R15-CONTROLLER-MIXED-ADMISSION-CONTRACT.json','studio/compiler/native-controller-attachments.ts',failed]);
