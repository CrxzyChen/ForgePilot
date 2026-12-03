/** Add CPU/ELU deltas to the same ten-millisecond diagnostic pulse. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashFile } from '../engine/evidence.ts';
const source = resolve('scripts/engine-product/prepare-studio-schedule-timeline.mjs');
const contract = resolve('docs/development/contracts/N08-MAIN-PULSE-CPU.json');
const out = mkdtempSync(resolve('artifacts/engine-product/N08/pulse-cpu-adapter-'));
let code = readFileSync(source, 'utf8');
function replace(a, b) { assert.equal(code.split(a).length, 2, a); code = code.replace(a, b); }
const state = 'const n08CpuRing=new Float64Array(512*8);let n08CpuSeen=0,n08CpuFrozen=false,n08CpuTick=0,n08CpuPrevious=process.cpuUsage(),n08EluPrevious=performance.eventLoopUtilization();function n08CpuCapture(now){if(n08CpuFrozen)return;const cpu=process.cpuUsage(),elu=performance.eventLoopUtilization(),ordinal=n08CpuSeen++,at=(ordinal%512)*8;n08CpuRing.set([ordinal,n08LastPulse,now,cpu.user-n08CpuPrevious.user,cpu.system-n08CpuPrevious.system,elu.active-n08EluPrevious.active,elu.idle-n08EluPrevious.idle,n08CpuTick],at);n08CpuPrevious=cpu;n08EluPrevious=elu;}';
replace('globalThis.__n08ScheduleTrace=(kind,start,end,id,aux=0)=>{', state + 'globalThis.__n08ScheduleTrace=(kind,start,end,id,aux=0)=>{if(kind===4)n08CpuTick=id;if(kind===5){n08CpuCapture(performance.now());n08CpuFrozen=true;}}'.slice(0, -1));
replace('const now=performance.now();if(now-n08LastPulse>25)', 'const now=performance.now();n08CpuCapture(now);if(now-n08LastPulse>25)');
replace("finalCount++;clearInterval(n08Pulse);const n08rows=[];", "finalCount++;clearInterval(n08Pulse);const n08CpuRows=[];for(let ordinal=Math.max(0,n08CpuSeen-512);ordinal<n08CpuSeen;ordinal++){const at=(ordinal%512)*8;n08CpuRows.push(Array.from(n08CpuRing.subarray(at,at+8)));}writeFileSync(out+'/main-pulse-cpu.json',JSON.stringify({version:'n08-main-pulse-cpu/1',timeOrigin:performance.timeOrigin,capacity:512,seen:n08CpuSeen,overwritten:Math.max(0,n08CpuSeen-512),frozenAtOverload:n08CpuFrozen,fields:['ordinal','startMs','endMs','processUserUs','processSystemUs','eventLoopActiveMs','eventLoopIdleMs','lastPublishedTick'],rows:n08CpuRows}));const n08rows=[];");
replace('[source,contract,import.meta.filename].map', '[source,contract,import.meta.filename,' + [source, contract, import.meta.filename].map(p => JSON.stringify(p.replaceAll('\\', '/'))).join(',') + '].map');
replace("profile.scheduleTimeline='fixed4096scalar-ring';", "profile.mainPulseCpu='fixed512scalar-rolling-ring';profile.scheduleTimeline='fixed4096scalar-ring';");
code = code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm, (_m, prefix, _q, p) => prefix + JSON.stringify(pathToFileURL(resolve(dirname(source), p)).href));
const generated = join(out, 'prepare.mjs'); writeFileSync(generated, code);
writeFileSync(join(out, 'derivation.json'), JSON.stringify({source, sourceSha256: hashFile(source), contract, contractSha256: hashFile(contract), generated, generatedSha256: hashFile(generated)}, null, 2));
await import(pathToFileURL(generated).href);
