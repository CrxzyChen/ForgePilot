/** Expose existing cache work once after the ordinary capture; no per-frame probe. */
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-studio-engine-profile.mjs');
const contract=resolve('docs/development/contracts/N08-NUMERIC-LANE-IDENTITY.json');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/numeric-lane-window-adapter-'));
let code=readFileSync(source,'utf8');
const append=`\nimport {webGlSelectedAnimationWork} from './webgl3d-renderer.ts';
Object.assign(window,{__n08NumericWork:()=>webGlSelectedAnimationWork(document.querySelector<HTMLCanvasElement>('.game-runtime-editor .engine-viewport-webgl')!)?.numeric?.matrices});\n`;
const bindings=[source,contract,import.meta.filename].map(p=>p.replaceAll('\\','/'));
const extra=`
replace('return code + append;',${JSON.stringify('return code + append + '+JSON.stringify(append)+';')});
replace('bindings[origin]=hashFile(origin);',${JSON.stringify(bindings.map(p=>`bindings[${JSON.stringify(p)}]=hashFile(${JSON.stringify(p)});`).join('')+"profile.numericLaneWork='single-post-capture-read';bindings[origin]=hashFile(origin);")});
`;
const marker='code = code.replace(/(^import';assert.equal(code.split(marker).length,2);code=code.replace(marker,extra+'\n'+marker);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const generated=join(out,'prepare.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),append,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
