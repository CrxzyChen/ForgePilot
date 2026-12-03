import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-studio-engine-profile.mjs'),contract=resolve('docs/development/contracts/N08-ORDINARY-FRAME-CHAIN.json');
let code=readFileSync(source,'utf8');const patches=[
 ["assert(state.runningProcesses.nativeIdentities.some(r => r.args.includes('--host-schedule')), 'SCHEDULER_PROCESS_NOT_OBSERVED'); assert(state.runningProcesses.nativeIdentities.some(r => !r.args.includes('--host-schedule')), 'EXECUTION_PROCESS_NOT_OBSERVED');", "assert.equal(state.runningProcesses.nativeIdentities.length,1,'ONE_NATIVE_OWNER');assert(state.runningProcesses.nativeIdentities[0].args.includes('--run-loop'),'AUTONOMOUS_RUN_LOOP_REQUIRED');"],
 ["'studio-engine-profile-window'","'ordinary-frame-chain'"],
 ["assert(await evaluate('window.__n08BeginDraws()')); await command('runtime.resume', { continuous: true });", "assert(await evaluate('window.__n08BeginDraws()'));await evaluate('window.__n08FrameChain.begin()'); await command('runtime.resume', { continuous: true });"],
 ["assert(captured, 'DRAW_CAPTURE_TIMEOUT');", "assert(captured, 'DRAW_CAPTURE_TIMEOUT');state.frameChain=await evaluate('window.__n08FrameChain.end();window.__n08FrameChain.report()');assert.equal(state.frameChain.overflow,0);assert(state.frameChain.published>=1202);const chainPath=join(out,'frame-chain.json');writeFileSync(chainPath,JSON.stringify(state.frameChain));artifacts.push(chainPath);"],
];
const anchor='code = code.replace(/';assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,()=>patches.map(([a,b])=>`replace(${JSON.stringify(a)},${JSON.stringify(b)});`).join('\n')+`\nreplace("[process.argv[1],import.meta.filename,",${JSON.stringify("[process.argv[1],import.meta.filename,"+[import.meta.filename,source,contract].map(p=>JSON.stringify(p)).join(',')+',')});\n`+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/ordinary-frame-chain-capture-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),contract,patches,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
