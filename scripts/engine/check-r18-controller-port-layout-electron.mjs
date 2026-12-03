import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve,relative} from 'node:path';
import {hashFile} from './evidence.ts';

const parent=resolve('scripts/engine/check-r16-runtime-port-electron.ts');let code=readFileSync(parent,'utf8');
const base=resolve('artifacts/engine-functional/r18-controller-port-layout');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'electron-driver-')),edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
// Preserve the original15 real Electron assertions, with the same production
// registration/preload/renderer. Repack fixture wires in their sending realm so
// they have exactly the metadata proof used by the installed producer.
replace("export {IPC_CHANNELS} from './studio/electron/contracts.ts';", "export {IPC_CHANNELS} from './studio/electron/contracts.ts';export {packNativeControllerRender} from './studio/presentation/native-controller-wire.ts';export {ownEncodedNativeControllerRender} from './studio/resource-validation/native-controller-render.ts';");
replace('const{registerRuntimePublicationPort,IPC_CHANNELS}=require(', 'const{registerRuntimePublicationPort,IPC_CHANNELS,packNativeControllerRender,ownEncodedNativeControllerRender}=require(');
replace("let workspace={lifetimeSignal:abort.signal,refreshRuntimePublication(){refreshes++;broker.publish(currentFull);}};", `function repack(value){if(value.version!=='runtime-controller-publication/1')return value;return{...value,controller:packNativeControllerRender(ownEncodedNativeControllerRender(value.controller))};}
for(const name of ['full','delta','refresh','reopen'])fixture[name]=repack(fixture[name]);currentFull=fixture.full;
let workspace={lifetimeSignal:abort.signal,refreshRuntimePublication(){refreshes++;broker.publish(currentFull);}};`);
replace("check('controller-delta-preserves-all-original-fields',{tick:1});", "assert(globalThis.__r18LayoutReuses>=1);check('controller-delta-preserves-all-original-fields',{tick:1,actualCompressedDeliveries:globalThis.__r18LayoutReuses});");
replace('const bad=structuredClone(fixture.delta);','const bad=repack(structuredClone(fixture.delta));');
replace("check('invalid-controller-delta-suppressed-original-single-flight-refresh',{refreshes:1});", "assert(globalThis.__r18LayoutReuses>=2);check('invalid-controller-delta-suppressed-original-single-flight-refresh',{refreshes:1,actualCompressedDeliveries:globalThis.__r18LayoutReuses});");
replace("writeFileSync(out+'/result.json',JSON.stringify({status:'PASS',cases,refreshes,owner:broker.work,versions:process.versions,qualification:'NOT_RUN'},null,2));", `await js('window.start()');await until(async()=>await js('window.values.length')===1,'malformed full owner');await settled();
const refreshBeforeMalformed=refreshes;broker.publish({...currentFull,controller:undefined});
await until(()=>refreshes===refreshBeforeMalformed+1,'malformed full refresh');await until(async()=>await js('window.values.length')===2,'malformed full baseline restored');await settled();
assert.deepEqual(await js('window.errors'),[]);assert.deepEqual(await js('window.values[1]'),fixture.reopened);
await js('window.stop()');await until(()=>!broker.work.active,'malformed full owner retired');check('malformed-original-full-still-requests-refresh-without-port-retirement',{});
writeFileSync(out+'/result.json',JSON.stringify({status:'PASS',cases,refreshes,owner:broker.work,versions:process.versions,qualification:'NOT_RUN'},null,2));`);
replace('assert.equal(result.cases.length,15);','assert.equal(result.cases.length,16);');
replace("outfile:hostModule,bundle:true,platform:'node',format:'cjs',external:['electron'],metafile:true,logLevel:'silent'",`outfile:hostModule,bundle:true,platform:'node',format:'cjs',external:['electron'],metafile:true,logLevel:'silent',plugins:[{name:'private-layout-count',setup(api){api.onLoad({filter:/runtime-publication-port-owner\\.ts$/},args=>{const source=readFileSync(args.path,'utf8'),marker='this.#layout.encode(delivery,serial)';assert.equal(source.split(marker).length,2);return{contents:source.replace(marker,'((value)=>{if(value.version==="runtime-controller-layout-reuse/1")(globalThis as any).__r18LayoutReuses=((globalThis as any).__r18LayoutReuses??0)+1;return value;})('+marker+')'),loader:'ts',resolveDir:resolve(args.path,'..')};});}}]`);
replace("'artifacts/engine-functional/r16-runtime-port-electron'","'artifacts/engine-functional/r18-controller-port-layout/electron'");
replace("'R16','r16-runtime-publication-port/1','runtime-port-electron'","'R18','r18-engine-qualification/1','controller-port-layout-electron'");
replace("'docs/testing/R16-RUNTIME-PUBLICATION-PORT.json'","'docs/testing/R16-RUNTIME-PUBLICATION-PORT.json','docs/testing/R18-CONTROLLER-PORT-LAYOUT-v1.json'");
// Resolve only actual module imports; fixture build strings keep their root paths.
code=code.replace(/^(import[^\r\n]+?from )(['"])(\.[^'"\n]+)\2;/gmu,(_all,prefix,_quote,path)=>prefix+JSON.stringify(relative(out,resolve(dirname(parent),path)).replaceAll('\\','/'))+';');
const driver=join(out,'check.ts');writeFileSync(driver,code);
writeFileSync(join(out,'edits.json'),JSON.stringify({parent,parentSha256:hashFile(parent),generator:resolve(process.argv[1]),generatorSha256:hashFile(process.argv[1]),driver,driverSha256:hashFile(driver),edits},null,2));
execFileSync(process.execPath,[driver],{windowsHide:true,stdio:'inherit'});
