import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {testInstalledSdkContract} from '../../../studio/capabilities/installed-sdk-contract-test.ts';
import {describeRuntimeSdk,validateRuntimeSdkDescription} from '../../../studio/capabilities/game-sdk-description.ts';
import {networkFixture} from './fixture.mjs';
const out=resolve('artifacts/engine-product/N13','network-sdk-'+process.argv[2]);mkdirSync(out);
const installedRoot=join(out,'installed');mkdirSync(installedRoot);const installed=testInstalledSdkContract(installedRoot);
writeFileSync(join(out,'installed.json'),JSON.stringify(installed,null,2)+'\n',{flag:'wx'});
assert.equal(installed.status,'completed',JSON.stringify(installed.diagnostics));
const root=join(out,'selected'),fixture=networkFixture(root),path=join(root,'scripts/runtime.json'),original=readFileSync(path);const cases=[];
function check(label,change,expected){const manifest=JSON.parse(original);change(manifest);writeFileSync(path,JSON.stringify(manifest));const actual=describeRuntimeSdk(root);validateRuntimeSdkDescription(actual);assert.equal(actual.state,expected);assert.equal(actual.qualification,'NOT_EVALUATED');assert.equal(actual.evidence.status,'NOT_BOUND');cases.push({label,state:actual.state});return actual;}
const selected=check('network-selected',()=>{},'selection-checked');const operation=selected.operations.find(x=>x.name==='ctx.network');assert(operation);assert.equal(operation.state,'available');assert.equal(operation.minManifest,10);assert.equal(operation.requiredCapability,'network-session/1');assert(operation.cost.includes('16')&&operation.visibility.includes('no dedicated headless networking'));
for(const [label,change]of [
 ['missing-required-capability',m=>{delete m.capabilities}],
 ['wrong-capability-contract',m=>{m.capabilities.features[0].contract=2}],
 ['disable-required-capability',m=>{m.capabilities.features[0].fallback='disable'}],
 ['wrong-network-version',m=>{m.network.version='network-session/2'}],
 ['unknown-network-field',m=>{m.network.token='forbidden'}],
 ['old-project-network',m=>{m.version='game-project/9'}],
 ['null-network',m=>{m.network=null}],
 ])check(label,change,'invalid-configuration');
writeFileSync(path,original);
const declaration=readFileSync('sdk/game-sdk/game-sdk.d.ts','utf8');const block=declaration.slice(declaration.indexOf('readonly network?:'),declaration.indexOf('readonly network?:')+1200);for(const method of ['status','read','publish','send','messages'])assert(block.includes(method+'('),method);
writeFileSync(join(out,'result.json'),JSON.stringify({status:'PASS',installedCases:installed.cases.length,installedDiagnostics:installed.diagnostics,cases,operation,scope:'Original installed SDK checks and expectation files retained; one explicitly versioned optional namespace, five nested methods; selection is not Host/device/performance qualification.'},null,2)+'\n',{flag:'wx'});
console.log('PASS original installed SDK',installed.cases.length,'cases and',cases.length,'network discovery selections');
