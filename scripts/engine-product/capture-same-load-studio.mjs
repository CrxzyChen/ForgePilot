/** Current autonomous native loop, original ordinary draw/ledger/retirement checks. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashFile } from '../engine/evidence.ts';
const source = resolve('scripts/engine-product/check-studio-engine-profile.mjs');
const contract = resolve('docs/development/contracts/N08-SAME-LOAD-COMPARISON.json');
let code = readFileSync(source, 'utf8');
const patches = [
  ["assert(state.runningProcesses.nativeIdentities.some(r => r.args.includes('--host-schedule')), 'SCHEDULER_PROCESS_NOT_OBSERVED'); assert(state.runningProcesses.nativeIdentities.some(r => !r.args.includes('--host-schedule')), 'EXECUTION_PROCESS_NOT_OBSERVED');",
    "assert.equal(state.runningProcesses.nativeIdentities.length,1,'ONE_NATIVE_OWNER');assert(state.runningProcesses.nativeIdentities[0].args.includes('--run-loop'),'AUTONOMOUS_RUN_LOOP_REQUIRED');"],
  ["'studio-engine-profile-window'", "'same-load-studio-window'"],
  ["const picture = await cdp.call('Page.captureScreenshot', { format: 'png' });", "state.deliveryCoverage=await evaluate('window.__n08SameLoadCoverage()');const picture = await cdp.call('Page.captureScreenshot', { format: 'png' });"],
  ["assert(await evaluate('window.__n08BeginDraws()')); await command('runtime.resume', { continuous: true });",
    "state.rendererAttributes=await evaluate('document.querySelector(\".game-runtime-editor .engine-viewport-webgl\").getContext(\"webgl2\").getContextAttributes()');assert(state.rendererAttributes.preserveDrawingBuffer&&!state.rendererAttributes.desynchronized);assert(await evaluate('window.__n08BeginDraws()')); await command('runtime.resume', { continuous: true });"],
];
const anchor = 'code = code.replace(/(^import';
assert.equal(code.split(anchor).length, 2);
code = code.replace(anchor, patches.map(([a,b]) => `replace(${JSON.stringify(a)},${JSON.stringify(b)});`).join('\n') +
  `\nreplace("[process.argv[1],import.meta.filename,",${JSON.stringify('[process.argv[1],import.meta.filename,'+[import.meta.filename,source,contract].map(p=>JSON.stringify(p)).join(',')+',')});\n`+anchor);
code = code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm, (_m,p,_q,f) => p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out = mkdtempSync(resolve('artifacts/engine-product/N08/same-load-studio-capture-'));
const generated = join(out, 'capture.mjs');
writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,patches,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
