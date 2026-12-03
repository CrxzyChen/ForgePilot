/** Exact isolated source transform; never edits the production modules. */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {hashFile} from '../engine/evidence.ts';
const contract=JSON.parse(readFileSync('docs/development/contracts/N08-POSE-INFLATE-OVERLAP.json','utf8'));
for(const[p,h]of Object.entries(contract.sourceHashes))assert.equal(hashFile(p),h,p);
const helper=readFileSync('scripts/engine-product/pose-inflate-preparation.ts.inc','utf8');
export const poseInflateFiles=[
 'studio/runtime-host/adapters/native-animation-pose-transport.ts',
 'studio/runtime-host/adapters/native-pose-layout-transport.ts',
 'studio/runtime-host/native-project-session.ts',
].map(p=>resolve(p));
export function poseInflateTransform(code,file){
 const index=poseInflateFiles.indexOf(resolve(file));if(index<0)return undefined;
 code=code.replaceAll('\r\n','\n');
 const replace=(a,b)=>{assert.equal(code.split(a).length,2,file+':'+a);code=code.replace(a,()=>b);};
 if(index===0){
  replace("import {inflateRawSync}","import {inflateRaw,inflateRawSync}");
  replace('identity: NativeObservationIdentity) {','identity: NativeObservationIdentity, prepared?: PreparedPoseInflation) {');
  replace('  try {\n    const inflated = inflateRawSync(', '  try {\n    if(prepared)values=consumePreparedPoseInflation(prepared,wire);\n    else {\n    const inflated = inflateRawSync(');
  replace('  } catch {fail();}','    }\n  } catch {fail();}');
  code+='\n'+helper;
 }else if(index===1){
  replace("import {decodeCommittedPoseTransport}","import {decodeCommittedPoseTransport,type PreparedPoseInflation}");
  replace('identity: NativeObservationIdentity) {','identity: NativeObservationIdentity, prepared?: PreparedPoseInflation) {');
  replace('},catalog,requests,identity);','},catalog,requests,identity,prepared);');
 }else{
  replace("import { decodeCommittedPoseTransport }","import { decodeCommittedPoseTransport, prepareCommittedPoseInflation }");
  replace('    this.#commitLedger?.record(result);','    this.#commitLedger?.record(result);\n    const preparedInflation=envelope && result.failure===null ? prepareCommittedPoseInflation(envelope.pose) : undefined;');
  replace('const packet = decodeCommittedPoseLayoutTransport(envelope.pose, combined.committedPoseCatalog!, requests, {...current, tick: result.next_tick});',
   'const prepared=preparedInflation ? await preparedInflation : undefined;\n          const packet = decodeCommittedPoseLayoutTransport(envelope.pose, combined.committedPoseCatalog!, requests, {...current, tick: result.next_tick},prepared);');
  replace('      await poses;\n      throw error;','      await poses;\n      await preparedInflation;\n      throw error;');
 }
 return code;
}
export const poseInflatePlugin={name:'isolated-pose-inflate-overlap',setup(build){
 build.onLoad({filter:/\.ts$/},args=>{
  if(!poseInflateFiles.includes(resolve(args.path)))return;
  return{contents:poseInflateTransform(readFileSync(args.path,'utf8'),args.path),loader:'ts',resolveDir:resolve(args.path,'..')};
 });
}};
