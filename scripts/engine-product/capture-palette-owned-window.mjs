/** Unchanged ordinary 4200 callbacks, timing and lifecycle assertions. */
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-block128-promoted-window.mjs');
let code=readFileSync(source,'utf8').replace('N08-BLOCK128-PROMOTED-WINDOW.json','N08-PALETTE-OWNED-WINDOW.json')
 .replace("'block128-promoted-window','BLOCK128_PROMOTED_ORDINARY_ORIGINAL4200_WINDOW'","'palette-owned-window','PALETTE_OWNED_ORDINARY_ORIGINAL4200_WINDOW'");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/palette-owned-window-adapter-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
