import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashFile } from '../engine/evidence.ts';
const out = mkdtempSync(resolve('artifacts/engine-product/N08/candidate-latency-build-adapter-')), records = [];
function derive(name, source, edit) {
  let code = readFileSync(source, 'utf8'); const edits = [];
  const replace = (before, after) => { assert.equal(code.split(before).length, 2, before); code = code.replace(before, after); edits.push({ before, after }); };
  edit(replace);
  code = code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm, (_m, pre, _q, path) => pre + JSON.stringify(pathToFileURL(resolve(dirname(source), path)).href));
  const generated = join(out, name + '.mjs'); writeFileSync(generated, code);
  records.push({ source, sourceSha256: hashFile(source), generated, generatedSha256: hashFile(generated), edits });
  return generated;
}
const early = derive('early', resolve('scripts/engine-product/prepare-early-candidate-timeline.mjs'), replace => {
  replace('if(rows.length>=16384)','if(rows.length>=32768)');
  replace("version:'n08-presentation-fence-timeline/2',rows","version:'n08-presentation-fence-timeline/3',capacity:32768,rows");
  const before = '  ["  const owner=input.presentationOwner;",';
  const patch = ["if(previous.fence.poll(previous.fence.identity).status==='pending')return false;","if(previous.fence.poll(previous.fence.identity).status==='pending'){(globalThis as any).__n08FenceTrace?.event(15,previous.input.snapshot.tick,input.snapshot.tick,0);return false;}"];
  const tracking=[["function* drawWebGl3DTransaction(input:WebGl3DInput,asyncIdentity?:string):Generator<PresentationYield,WebGlHitRegion[],void>{", "function* drawWebGl3DTransaction(input:WebGl3DInput,asyncIdentity?:string):Generator<PresentationYield,WebGlHitRegion[],void>{ if(asyncIdentity)(globalThis as any).__n08FenceTrace?.event(16,input.snapshot.tick,input.snapshot.sequence,0);"], ["  if(asyncIdentity){cpuPhases?.pause();yield 'draw-ready';", "  if(asyncIdentity){(globalThis as any).__n08FenceTrace?.event(17,snapshot.tick,snapshot.sequence,0);cpuPhases?.pause();yield 'draw-ready';"], ["    return{status:'ready',snapshot:pending.input.snapshot,regions:step.value};", "    (globalThis as any).__n08FenceTrace?.event(18,pending.input.snapshot.tick,input.snapshot.tick,pending.input.snapshot.sequence);return{status:'ready',snapshot:pending.input.snapshot,regions:step.value};"], ["  pendingPresentations.delete(canvas);pending.task.return([]);", "  (globalThis as any).__n08FenceTrace?.event(19,pending.input.snapshot.tick,pending.input.snapshot.sequence,pending.stage==='draw-ready'?1:0);pendingPresentations.delete(canvas);pending.task.return([]);"]];
  replace(before, '  ' + [patch,...tracking].map(p=>JSON.stringify(p)).join(',\n  ') + ',\n' + before);
});
const presentation = derive('presentation', resolve('scripts/engine-product/prepare-presentation-load-control.mjs'), replace => {
  replace("const earlySource=resolve('scripts/engine-product/prepare-early-candidate-timeline.mjs');", 'const earlySource=' + JSON.stringify(early) + ';');
});
const overlap = derive('overlap', resolve('scripts/engine-product/prepare-production-publication-overlap.mjs'), replace => {
  replace("resolve('scripts/engine-product/prepare-presentation-load-control.mjs')", JSON.stringify(presentation));
});
const contract = resolve('docs/development/contracts/N08-CANDIDATE-LATENCY.json');
writeFileSync(join(out, 'method.json'), JSON.stringify({ contract, contractSha256: hashFile(contract), observer: import.meta.filename, observerSha256: hashFile(import.meta.filename), event15: 'previous submitted Tick,requested Tick when main draw fence pending; existing callbacks only', records }, null, 2));
await import(pathToFileURL(overlap).href);
