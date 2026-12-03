/** Original complete-state oracle, extended through the bounded diagnostic window. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-native-compound-cost.mjs');let code=readFileSync(source,'utf8');const edits=[];
function replace(a,b){assert.equal(code.split(a).length,2,a);code=code.replace(a,b);edits.push({before:a,after:b});}
replace("const executable = resolve('target/debug/game-runtime.exe');","const executable=resolve(process.argv[2]),baseline=resolve('target/release/game-runtime.exe');");
replace("spawn(executable, enabled ? ['--trace-compound-cost'] : []", "spawn(enabled?executable:baseline, enabled ? ['--trace-compound-cost','--trace-compound-after-tick=600'] : []");
replace('tick <= 66','tick <= 666');replace('assert.equal(lines.length, 128);','assert.equal(lines.length,192);assert.equal(lines.filter(r=>r.version===\'native-tick-phases/1\').length,32);assert.equal(lines.filter(r=>r.version===\'native-controller-phases/1\').length,32);');
replace('assert.equal(row.sequence, sequence); assert.equal(row.tick, sequence + 1);','assert.equal(row.sequence, sequence+600); assert.equal(row.tick, sequence+601);');
replace('byteRows[sequence].bytes','byteRows[sequence+600].bytes');
replace("'native-compound-cost', 'TRACE_BEHAVIOR_EQUIVALENCE_NOT_PERFORMANCE_QUALIFICATION'","'native-tick-phases-parity','ORIGINAL_BASELINE_VS_DIAGNOSTIC666_COMPLETE_EQUIVALENCE'");
replace("'trace-disabled-quiet-enabled64cap-complete66tick32actor-values-and-physics-equal'","'baseline-vs-isolated666ticks-complete32actors-audio-ui-physics-save-equal'");
replace('return {ticks: 66,','return {ticks: 666,');
replace('executable, preparedPath,','executable,baseline,preparedPath,');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/native-tick-phases-parity-adapter-')),generated=join(out,'check.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
