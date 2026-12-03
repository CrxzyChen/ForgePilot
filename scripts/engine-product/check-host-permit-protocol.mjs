/** Original protocol assertions retained, with diagnostic fields checked separately. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const buildPath=resolve(process.argv[2]),build=JSON.parse(readFileSync(buildPath,'utf8'));
assert.equal(build.status,'PASS');assert.equal(hashFile(build.binary),build.binarySha256);
const source=resolve('scripts/engine-product/check-host-protocol.ts');
let code=readFileSync(source,'utf8');const edits=[];
function replace(a,b){assert.equal(code.split(a).length,2,a);code=code.replace(a,b);edits.push({before:a,after:b});}
replace("resolve('target/debug/game-runtime.exe')",JSON.stringify(build.binary));
replace("['--host-schedule']","['--host-schedule','--trace-host-permits']");
replace("resolve('artifacts/engine-product/N01')","resolve('artifacts/engine-product/N08')");
replace("join(base, 'protocol-')","join(base, 'host-permit-protocol-')");
replace("      messages.push(JSON.parse(buffer.slice(0, end)));",`      const message=JSON.parse(buffer.slice(0,end));
      if(message.status==='ack'||message.status==='tick'){
        assert.equal(message.trace.version,'n08-host-permit/1');
        const ns=(v:unknown)=>{assert.equal(typeof v,'string');assert(/^\\d+$/.test(v as string));const n=Number(v);assert(Number.isSafeInteger(n)&&n>=0);return n;};
        const at=ns(message.trace.atNs);
        if(message.status==='tick'){const due=ns(message.trace.dueNs),decided=ns(message.trace.decisionNs);assert(due<=decided&&decided<=at);if(message.trace.wait){const w=message.trace.wait;assert(ns(w.startNs)<=ns(w.endNs)&&ns(w.endNs)<=decided);if(w.requestedNs!==null)assert(ns(w.requestedNs)>0);assert.equal(typeof w.timeout,'boolean');}}
        else assert(ns(message.trace.handledNs)<=at);
        delete message.trace;
      }else assert.equal(message.trace,undefined);
      messages.push(message);`);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/host-permit-protocol-adapter-')),generated=join(out,'check.ts');writeFileSync(generated,code);
writeFileSync(join(out,'method.json'),JSON.stringify({source,sourceSha256:hashFile(source),buildPath,buildHash:hashFile(buildPath),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
