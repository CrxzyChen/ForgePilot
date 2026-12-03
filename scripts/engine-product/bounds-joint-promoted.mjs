/** Existing ordinary build/capture with the explicitly accepted palette hash. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const mode=process.argv.splice(2,1)[0];assert(['build','capture'].includes(mode));
const source=resolve('scripts/engine-product/'+(mode==='build'?'prepare':'capture')+'-block128-promoted.mjs');
let code=readFileSync(source,'utf8');
const anchor="for(const row of JSON.parse(readFileSync(contract,'utf8')).sources)";assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,()=>`Object.assign(promoted,{"D:\\\\game-creator\\\\studio\\\\animation\\\\native-controller-palette.ts":"935941eaebc80a7d4abe027b0865597030adaab058cef66878b61c688771f51f"});\n`+anchor);
code=code.replace(anchor,()=>"Object.assign(promoted,{\"D:\\\\game-creator\\\\studio\\\\animation\\\\native-controller-bounds.ts\": \"c7ba1b0b8b5bc34e2b5fc73427006fd1b21e1f6cd1080807c1f0ccf016cc1159\", \"D:\\\\game-creator\\\\studio\\\\electron\\\\renderer\\\\controller-frame-bounds-cache.ts\": \"99e57e240ea36a8599cc2d312ad38acef9737d792bfe3e1a299e23f57449e25b\"});\n"+anchor);
if(mode==='capture')code=code.replace("'block128-production','ORDINARY120_PRODUCTION_BLOCK128_FULL_UPPER_BOUND'","'bounds-joint-production','ORDINARY120_PRODUCTION_BOUNDS_JOINT_REUSE_FULL_UPPER_BOUND'");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/bounds-joint-promoted-'+mode+'-adapter-')),generated=join(out,mode+'.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),mode,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
