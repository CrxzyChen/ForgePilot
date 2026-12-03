import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
import {patches,observer} from './selected-validation-observer.mjs';
const source=resolve('scripts/engine-product/prepare-renderer-receive-phases.mjs');let code=readFileSync(source,'utf8');
const start=code.indexOf('const measure='),end=code.indexOf('const early=',start);assert(start>0&&end>start);
// Continue through existing transforms so the pool's original GPU query hook
// still surrounds submission and retains its source-bound timer evidence.
const hook=`for(const item of ${JSON.stringify(patches)})if(resolve(file)===resolve(item.file)){for(const[before,after]of item.edits){assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after});code=code.replace(before,after);}}\n`;
code=code.slice(0,start)+'const patches='+JSON.stringify(patches)+';\nconst phaseHook='+JSON.stringify(hook)+';\nconst observer='+JSON.stringify(observer)+';\n'+code.slice(end);
code=code.replaceAll('N08-RENDERER-RECEIVE-PHASES','N08-SELECTED-VALIDATION-PHASES').replaceAll('renderer-receive-build-adapter-','selected-validation-build-adapter-');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/selected-validation-prepare-')),generated=join(out,'prepare.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),observer:resolve('scripts/engine-product/selected-validation-observer.mjs'),observerSha256:hashFile('scripts/engine-product/selected-validation-observer.mjs'),generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
