import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runEngineGate} from './evidence.ts';
const input='artifacts/engine-functional/R15/controller-studio-input-pixel/run-mMetB2/result.json',closing='artifacts/engine-functional/R15/P83-02/run-6Lzkz2/result.json',diagnostic='artifacts/engine-functional/R15/studio-input-final-diagnostic/run-IO1Goi/result.json',source='studio/electron/renderer/EngineViewport.tsx';
await runEngineGate('R15','r15-render-animation/1','viewport-commit-scheduling-before','BASELINE',[
 {id:'actual-three-default-input-samples-two-failures-and-original-passive-draw-registration-with-unattributed-frame-wait',run(){
  const r=JSON.parse(readFileSync(input,'utf8')),c=JSON.parse(readFileSync(closing,'utf8')),d=JSON.parse(readFileSync(diagnostic,'utf8')),rows=r.cases[0].details.measurements;
  assert.equal(r.status,'PASS');assert.equal(rows.length,3);assert.deepEqual(rows.map((m:any)=>m.inputBudget),['FAIL','FAIL','PASS']);assert.deepEqual(rows.map((m:any)=>m.inputSamples),[120,120,120]);assert.equal(c.status,'FAIL');assert.deepEqual(c.cases.map((m:any)=>m.status),['PASS','FAIL','PASS','PASS']);assert.equal(d.status,'PASS');
  const body=readFileSync(source,'utf8');assert(/useEffect\(\(\) => \{\s+const canvas = canvasRef.current;\s+const webGlCanvas = webGlCanvasRef.current;/.test(body));assert(!body.includes('useLayoutEffect'));
  return{input,closing,diagnostic,rows,sourceRegistration:'Passive draw effect after React commit',exclusiveEffectCost:'NOT_MEASURED',frameWaitAttribution:'NOT_MEASURED',qualification:'FAIL_DEFAULT_INPUT_BUDGET; instrumented diagnostic not acceptance'};
 }}
],['scripts/engine/baseline-r15-viewport-commit-scheduling.ts','docs/design/R15-VIEWPORT-COMMIT-SCHEDULING-CONTRACT.json',source,input,closing,diagnostic]);
