import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const manifestPath=resolve(process.argv[2]),manifest=JSON.parse(readFileSync(manifestPath,'utf8'));
const renderer=manifest.sources.find(r=>r.path.endsWith('webgl3d-renderer.ts'));assert.equal(hashFile(renderer.candidate),renderer.sha256);
const source=resolve('scripts/engine-product/check-block128-integration.mjs');let code=readFileSync(source,'utf8');
const readAnchor="let contents=readFileSync(frozen.get(args.path)??args.path,'utf8');";
const readCandidate=`let contents=readFileSync(!frozenRenderer&&args.path.endsWith('webgl3d-renderer.ts')?${JSON.stringify(renderer.candidate.replaceAll('\\','/'))}:frozen.get(args.path)??args.path,'utf8');`;
const forceMarker='drawCompletions.set(input.canvas,{input:pending.input,scope:pending.scope,';
const forceCode=`contents=contents.replace(${JSON.stringify(forceMarker)},${JSON.stringify('globalThis.__n08ForceMainFence=true;'+forceMarker)});const guard=`;
const fixturePatches=[
 ['remaining:forceNextFence?3:0','created:performance.now(),main:Boolean(globalThis.__n08ForceMainFence),remaining:forceNextFence||globalThis.__n08ForceMainFence?3:0'],
 ['if(forceNextFence)probe.delayedFences++;forceNextFence=false;', 'if(forceNextFence||globalThis.__n08ForceMainFence)probe.delayedFences++;forceNextFence=false;globalThis.__n08ForceMainFence=false;'],
 ['const row=syncs.get(sync);if(row&&','const row=syncs.get(sync);if(row?.main&&performance.now()-row.created>250)row.remaining=0;if(row&&'],
];
const probePatches=[['const guard=',forceCode],['code=code.replace(/(^import',fixturePatches.map(([a,b])=>`replace(${JSON.stringify(a)},${JSON.stringify(b)});`).join('\n')+'\ncode=code.replace(/(^import']];
const changes=[
 ['(skin-output-certificate|selected-skin-output-pool)[.]ts$','(selected-animation-cadence|webgl-controller-model-resource)[.]ts$'],
 ["'block128-picture','ISOLATED_BLOCK128_GAME_SCENE_IDLE_RESIZE_DEVICE_PIXELS'","'pose-lead-picture','STATIONARY_CURRENT_POSE_LEAD_GAME_SCENE_DEVICE_ORACLE'"],
 ["resolve('docs/development/contracts/N08-CERTIFICATE-BLOCK128.json')","resolve('docs/development/contracts/N08-POSE-LEAD.json'),resolve('docs/development/contracts/N08-CADENCE-PHASES-MAIN-FENCE-PROBE.json'),resolve('docs/development/contracts/N08-CADENCE-PHASES-ACTIVE-FENCE-PROBE.json')"],
 ["}else{\n  replace(\"const contract=", `}else{\n  replace(${JSON.stringify(readAnchor)},${JSON.stringify(readCandidate)});\n`+probePatches.map(([a,b])=>`  replace(${JSON.stringify(a)},${JSON.stringify(b)});`).join('\n')+`\n  replace("const contract=`],
];
code=code.replaceAll('\r\n','\n');for(const[a,b]of changes){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);}
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/pose-lead-picture-')),generated=join(out,'check.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),changes,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
