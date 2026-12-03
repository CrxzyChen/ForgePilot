import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashFile } from '../engine/evidence.ts';
const out = mkdtempSync(resolve('artifacts/engine-product/N08/ready-input-build-adapter-')), records = [];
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
  const before = '  ["  const owner=input.presentationOwner;",';
  const patch = ['    pending.task.return([]);', '    (globalThis as any).__n08FenceTrace?.event(13,pending.input.snapshot.tick,input.snapshot.tick,pending.stage===\'draw-ready\'?1:0);pending.task.return([]);'];
  replace(before, '  ' + JSON.stringify(patch) + ',\n' + before);
});
const presentation = derive('presentation', resolve('scripts/engine-product/prepare-presentation-load-control.mjs'), replace => {
  replace("const earlySource=resolve('scripts/engine-product/prepare-early-candidate-timeline.mjs');", 'const earlySource=' + JSON.stringify(early) + ';');
});
const overlap = derive('overlap', resolve('scripts/engine-product/prepare-production-publication-overlap.mjs'), replace => {
  replace("resolve('scripts/engine-product/prepare-presentation-load-control.mjs')", JSON.stringify(presentation));
});
const contract = resolve('docs/development/contracts/N08-READY-INPUT-CANDIDATE.json');
writeFileSync(join(out, 'method.json'), JSON.stringify({ contract, contractSha256: hashFile(contract), observer: import.meta.filename, observerSha256: hashFile(import.meta.filename), event13: 'oldTick,newTick,readyStageFlag; existing first20-input trace only', records }, null, 2));
await import(pathToFileURL(overlap).href);
