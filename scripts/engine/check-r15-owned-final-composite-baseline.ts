import assert from'node:assert/strict';import{readFileSync}from'node:fs';import{runEngineGate}from'./evidence.ts';
await runEngineGate('R15','r15-render-animation/1','owned-final-composite-before','BASELINE',[{id:'current-external-state-restoring-final-compose-and-unavailable-owned-entry',run(){
 const s=readFileSync('studio/electron/renderer/linear-composite-target.ts','utf8'),r=readFileSync('studio/electron/renderer/webgl3d-renderer.ts','utf8');
 assert(s.includes('const program = gl.getParameter(gl.CURRENT_PROGRAM)'));assert(s.includes('enabled = capabilities.map((c) => gl.isEnabled(c))'));assert(!s.includes('presentFinalFrame'));
 assert(r.includes('if (compositing) composites.get(gl)!.present(true);'));
 return{scope:'Original final and pending composition state restoration before owner-final entry; no qualification.'};
}}],['scripts/engine/check-r15-owned-final-composite-baseline.ts','docs/design/R15-OWNED-FINAL-COMPOSITE-CONTRACT.json','studio/electron/renderer/linear-composite-target.ts','studio/electron/renderer/webgl3d-renderer.ts']);
