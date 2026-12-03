import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { hashFile } from '../engine/evidence.ts';

// The original resource cases accept a measured coverage receipt. Their default
// names an obsolete font; refresh that input without changing any assertion.
mkdirSync('artifacts/engine-product/N02',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-product/N02/current-ui-resources-'));
const prior='artifacts/engine-functional/r16-font-coverage/run-Wv6v7R';
const priorReceipt=JSON.parse(readFileSync(prior+'/result.json','utf8'));
const executable='target/r16-font-coverage/debug/r16-font-coverage-probe.exe';
assert.equal(hashFile(executable),priorReceipt.hashes[resolve(prior,'r16-font-coverage-probe.exe')]);
assert.equal(hashFile('scripts/engine/r16-font-coverage-probe.rs'),hashFile(prior+'/probe/src/main.rs'));
assert.equal(hashFile(prior+'/probe/Cargo.lock'),priorReceipt.hashes[resolve(prior,'probe/Cargo.lock')]);
const font='third-party/ai-game-sans-sc/AIGameSansSC.ttf';
const output=out+'/coverage.json';
const measured=spawnSync(executable,[font,output],{encoding:'utf8',windowsHide:true,timeout:60000});
writeFileSync(out+'/measure.json',JSON.stringify({status:measured.status,stdout:measured.stdout,stderr:measured.stderr},null,2));
assert.equal(measured.status,0);
const coverage=JSON.parse(readFileSync(output,'utf8'));
assert.equal(coverage.unicodeScalars,1112064);assert.equal(coverage.supported.length,30891);assert.equal(coverage.replacementGlyph,31036);
const inputs=[output,font,executable,prior+'/result.json',prior+'/probe/Cargo.lock','scripts/engine/r16-font-coverage-probe.rs',import.meta.filename];
const adapter=out+'/coverage-adapter.json';
writeFileSync(adapter,JSON.stringify({status:'PASS',output,scope:'Current pinned font native coverage; original resource assertions unchanged.',hashes:Object.fromEntries(inputs.map(p=>[p,hashFile(p)]))},null,2));
const regression=spawnSync(process.execPath,['scripts/engine/check-r16-ui-resources-v2.ts',adapter],{encoding:'utf8',windowsHide:true,timeout:180000});
writeFileSync(out+'/regression.json',JSON.stringify({status:regression.status,stdout:regression.stdout,stderr:regression.stderr},null,2));
console.log(out);console.log(regression.stdout);assert.equal(regression.status,0,regression.stderr);
