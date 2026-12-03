import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {webFixture} from '../web/fixture.mjs';
import {prepareNativeProjectDefinition} from '../../../studio/compiler/native-project-loader.ts';
import {prepareWebPlayerPackage} from '../../../studio/workspace/web-player-service.ts';
const out=resolve('artifacts/engine-product/N13',`media-devices-web-rejection-${process.argv[2]}`);mkdirSync(out);
const f=webFixture(out);assert.equal(prepareWebPlayerPackage(f.root,f.options).version,'web-player/1');
const path=join(f.root,'scripts/runtime.json'),manifest=JSON.parse(readFileSync(path));const cases=[];
for(const id of ['platform:camera-input','server:media-camera','server:media-video']){
 manifest.capabilities={version:'engine-capability-requirements/1',features:[{id,contract:1,fallback:'reject'}]};writeFileSync(path,JSON.stringify(manifest));
 assert.equal(prepareNativeProjectDefinition(f.root).capabilities.features[0].id,id);
 assert.throws(()=>prepareWebPlayerPackage(f.root,f.options),e=>e.code==='WEB_CAPABILITY_UNSUPPORTED');cases.push({id,status:'PASS'});
}
writeFileSync(join(out,'result.json'),JSON.stringify({status:'PASS',cases,scope:'Native required media capabilities remain explicitly rejected in the original Web profile; no browser camera/video or XR support inferred.'},null,2)+'\n',{flag:'wx'});
console.log('PASS',cases.length,'Web media capability rejection cases');
