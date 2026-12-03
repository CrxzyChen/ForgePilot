import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {networkFixture} from './fixture.mjs';
import {parseNetworkDefinition} from '../../../studio/compiler/network-session.ts';
import {prepareNativeProjectSourceDefinition} from '../../../studio/compiler/native-project-loader.ts';
import {runProjectDoctor} from '../../../studio/project/project-doctor.ts';
import {NativeProjectSession} from '../../../studio/workspace/project-session-service.ts';
const out=resolve('artifacts/engine-product/N13','network-source-'+process.argv[2]);mkdirSync(out);
const root=join(out,'project'),fixture=networkFixture(root),m=fixture.manifest;
const parse=(v,version=m.version,caps=m.capabilities)=>parseNetworkDefinition(v,version,m.systems,caps);
assert.deepEqual(parse(m.network),m.network);const cases=['valid-explicit-source'];
for(const [name,mutate]of [
 ['null',()=>null],['version',v=>({...v,version:'network-session/2'})],['unknown',v=>({...v,token:'no-project-credentials'})],
 ['missing-writer',v=>({...v,authority_system:'game:missing'})],['field-count',v=>({...v,fields:Array(17).fill(v.fields[0])})],
 ['duplicate-field',v=>({...v,fields:[v.fields[0],v.fields[0]]})],['field-type',v=>({...v,fields:[{...v.fields[0],initial:'bad'}]})],
 ['utf8-budget',v=>({...v,fields:[{...v.fields[0],kind:'text',initial:'汉'.repeat(50)}]})],
]){assert.throws(()=>parse(mutate(structuredClone(m.network))));cases.push(name);}
assert.throws(()=>parse(m.network,'game-project/9'));cases.push('old-version-reject');assert.throws(()=>parse(m.network,m.version,{features:[]}));cases.push('missing-required-capability');
const definition=prepareNativeProjectSourceDefinition(root,'scripts/runtime.json').definition;assert.deepEqual(definition.network,m.network);
const report=runProjectDoctor(root);assert.equal(report.ok,true,JSON.stringify(report));
await assert.rejects(NativeProjectSession.open(root,'not-started-headless-executable'),e=>e.code==='NETWORK_HOST_UNSUPPORTED');cases.push('headless-reject-before-spawn');
writeFileSync(join(out,'result.json'),JSON.stringify({status:'PASS',cases,project:root,doctor:report,scope:'Source/Compiler admission only; ordinary execution separately required'},null,2)+'\n',{flag:'wx'});
console.log('PASS',cases.length,'network source controls');
