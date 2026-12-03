import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {webFixture} from '../web/fixture.mjs';
import {prepareWebPlayerPackage} from '../../../studio/workspace/web-player-service.ts';
const [bindingArg,attempt,nativeProject]=process.argv.slice(2),binding=JSON.parse(readFileSync(bindingArg));
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
for(const[p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);
const wasm=resolve(bindingArg,'..',binding.binary);assert.equal(sha(wasm),binding.sha256);
const dir=resolve('artifacts/engine-product/N13','extensions-web-fixture-'+attempt),f=webFixture(dir),options=join(dir,'options.json');writeFileSync(options,JSON.stringify(f.options));
assert.throws(()=>prepareWebPlayerPackage(resolve(nativeProject),{width:640,height:360,inputBindings:{}}),e=>e.code==='WEB_CAPABILITY_UNSUPPORTED');
const out=resolve('artifacts/engine-product/N13','extensions-web-export-'+attempt);
for(const[script,args]of [['packaging/web/export.mjs',[f.root,wasm,out,options]],['scripts/engine-product/web/contracts.mjs',[out,f.root,options,join(dir,'contracts.json')]],['scripts/engine-product/web/browser.mjs',[out,'n13-extensions-'+attempt]]]){
 const r=spawnSync(process.execPath,[script,...args],{encoding:'utf8',windowsHide:true});writeFileSync(join(dir,script.split('/').at(-1)+'.log'),r.stdout+r.stderr);assert.equal(r.status,0,r.stderr);
}
writeFileSync(join(dir,'result.json'),JSON.stringify({status:'PASS',nativeImageRejected:true,build:bindingArg,binarySha256:binding.sha256,scope:'Existing rectangle Web profile; imported textures remain explicitly unsupported.'},null,2));
