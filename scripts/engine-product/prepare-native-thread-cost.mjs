/** Add only bounded stderr capture and the diagnostic flag to a full ordinary build. */
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-studio-engine-profile.mjs');
const contract=resolve('docs/development/contracts/N08-NATIVE-THREAD-COST.json');
for(const[p,h]of Object.entries(JSON.parse(readFileSync(contract,'utf8')).sources))assert.equal(hashFile(p),h,p);
const patches={
 'spawn-native-worker-pipes.ts':[['return spawn(executable, [], {',"return spawn(executable, ['--trace-thread-cost'], {"]],
 'native-session-host.ts':[['spawn(this.#executable, [], {',"spawn(this.#executable, ['--trace-thread-cost'], {"]],
 'native-runtime-client.ts':[['      this.#stderrBytes += chunk.length;',`      const trace=(globalThis as any).__n08ThreadCost??=((globalThis as any).__n08ThreadCost={bytes:0,text:'',nativePid:this.#child.pid,overflow:0});
      trace.bytes+=chunk.length;if(trace.nativePid!==this.#child.pid)trace.overflow++;
      if(trace.bytes<=65536)trace.text+=chunk.toString('utf8');else trace.overflow++;
      this.#stderrBytes += chunk.length;`]],
 'runtime-session-worker.ts':[
  ['let uiStateEncoder = new NativeUiStateEncoder();',`import {writeFileSync as __n08WriteThreadCost} from 'node:fs';\nlet uiStateEncoder = new NativeUiStateEncoder();`],
  ['        await session.close();',`        await session.close();
        __n08WriteThreadCost(process.env.N08_WINDOW_OUTPUT+'/native-thread-cost.json',JSON.stringify((globalThis as any).__n08ThreadCost??null),{flag:'wx'});`]
 ]
};
const transform=`  {const pairs=${JSON.stringify(patches)}[file.split(/[\\\\/]/u).at(-1)];if(pairs){let changed=code.replaceAll('\\r\\n','\\n');for(const[before,after]of pairs){assert.equal(changed.split(before).length,2,before);changed=changed.replace(before,()=>after);edits.push({path:resolve(file),before,after});}return changed;}}\n`;
let code=readFileSync(source,'utf8');
const anchor='code = code.replace(/(^import';
assert.equal(code.split(anchor).length,2);
const injection=`replace('  if (resolve(file) === main) {',${JSON.stringify(transform+'  if (resolve(file) === main) {')});
replace('const inputs = new Set([',${JSON.stringify('const inputs = new Set(['+[import.meta.filename,source,contract].map(p=>JSON.stringify(p)).join(',')+',')});
replace("identity: 'n08-studio-engine-profile-prepared/1', profile","identity: 'n08-studio-engine-profile-prepared/1', threadCost:'bounded60x120/1', profile");
`;
code=code.replace(anchor,injection+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/native-thread-cost-prepare-'));
const generated=join(out,'prepare.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'method.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),patches,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
