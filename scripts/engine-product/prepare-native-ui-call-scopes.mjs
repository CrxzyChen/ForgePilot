/** Isolated scalar scopes for the previously unmapped Electron IPC callbacks. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-NATIVE-UI-CALL-SCOPES.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
for(const[p,h]of Object.entries(spec.sourceHashes))assert.equal(hashFile(p),h,p);
const derivation=resolve('artifacts/engine-product/N08/cadence-build-adapter-pkGrw8/derivation.json'),prior=JSON.parse(readFileSync(derivation,'utf8'));
assert.equal(hashFile(prior.generated),prior.generatedSha256);
const event='(globalThis as any).__n08Cadence';
const patches={...prior.patches,
  'native-ui-view-v2.ts':[
    ['          const publication = this.#receiver.apply(value);',`          const publication = this.#receiver.apply(value);${event}?.event('native-ui',uiScope,1);`],
    ['          this.#surface!.apply(publication, this.#receiver);',`          this.#surface!.apply(publication, this.#receiver);${event}?.event('native-ui',uiScope,2);`],
    ["        if (this.#closed) throw Error('NATIVE_UI_VIEW_CLOSED');",`        if (this.#closed) throw Error('NATIVE_UI_VIEW_CLOSED');const uiScope=${event}?.next()??0;${event}?.event('native-ui',uiScope,0);`],
    ['        } // Failed paint must never acknowledge delivery.',`        }finally{${event}?.event('native-ui',uiScope,3);} // Failed paint must never acknowledge delivery.`],
  ],
  'native-ui-surface-v2.ts':[
    ['        staged.set(node.id, this.#build(node, spare));',`        const buildScope=${event}?.next()??0;${event}?.event('native-ui-build',buildScope,0);staged.set(node.id, this.#build(node, spare));${event}?.event('native-ui-build',buildScope,1);`],
    ['          paint.run = this.#glyphs.prepare(',`          const glyphScope=${event}?.next()??0;${event}?.event('native-ui-glyph',glyphScope,0);paint.run = this.#glyphs.prepare(`],
    ['            this.#generation,\n          );',`            this.#generation,\n          );${event}?.event('native-ui-glyph',glyphScope,1);`],
    ["          context.fillStyle = getComputedStyle(this.#root)",`          const colorScope=${event}?.next()??0;${event}?.event('native-ui-color',colorScope,0);context.fillStyle = getComputedStyle(this.#root)`],
    ['            .trim();',`            .trim();${event}?.event('native-ui-color',colorScope,1);`],
  ],
};
const append=prior.append.replace('++frames===256','++frames===128');assert.notEqual(append,prior.append);
const source=resolve('scripts/engine-product/prepare-studio-engine-profile.mjs');let code=readFileSync(source,'utf8');
const hook=`const diagnosticPatches=${JSON.stringify(patches)}[file.split(String.fromCharCode(92)).join('/').split('/').at(-1)];if(diagnosticPatches){for(const[before,after]of diagnosticPatches){assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after});code=code.replace(before,()=>after);}return code;}\n`;
const anchor='code = code.replace(/';assert.equal(code.split(anchor).length,2);
const extra=`replace('  if (resolve(file) === main) {',${JSON.stringify(hook+'  if (resolve(file) === main) {')});\nreplace('return code + append;',${JSON.stringify('return code + append + '+JSON.stringify(append)+';')});\nreplace('const edits = [];',${JSON.stringify('const edits = [];'+[import.meta.filename,derivation,prior.generated,contract].map(p=>`bindings[${JSON.stringify(p)}]=hashFile(${JSON.stringify(p)});`).join(''))});\n`;
code=code.replace(anchor,()=>extra+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/native-ui-call-build-adapter-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),prior:derivation,priorSha256:hashFile(derivation),patches,append,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
