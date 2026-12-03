/** Repair a diagnostic CRLF anchor; retain the original rejected build and source. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-native-ui-call-scopes.mjs');
let code=readFileSync(source,'utf8');
const anchor=code.split('\n').find(line=>line.includes("['            this.#generation,"));
assert(anchor);
const replacement="    ['          const align = node.text_style.align;',`${event}?.event('native-ui-glyph',glyphScope,1);const align = node.text_style.align;`],";
code=code.replace(anchor,replacement);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/native-ui-call-anchor-fix-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),anchor,replacement,generated,generatedSha256:hashFile(generated),reason:'Original multi-line LF anchor did not match CRLF source; use the unique following statement, same scope boundary, no production edit.'},null,2));
await import(pathToFileURL(generated).href);
