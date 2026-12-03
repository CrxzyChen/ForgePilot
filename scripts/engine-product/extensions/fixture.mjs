import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync,readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {startSharedAssetOperation} from '../../../studio/model/model-import-preview-executor.ts';
import {renderingFixture} from '../rendering-features/fixture.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
// Deliberately simple independent encoder: RGB opcodes only, two opaque colors.
export function qoiFixture(){
 const header=Buffer.alloc(14);header.write('qoif');header.writeUInt32BE(16,4);header.writeUInt32BE(16,8);header[12]=4;
 const pixels=[];for(let y=0;y<16;y++)for(let x=0;x<16;x++)pixels.push(254,...((x<8)===(y<8)?[230,80,20]:[20,100,230]));
 return Buffer.concat([header,Buffer.from(pixels),Buffer.from([0,0,0,0,0,0,0,1])]);
}
export async function importedFixture(folder,exe){
 const library=join(folder,'library'),cache=join(folder,'cache');mkdirSync(library);mkdirSync(cache);
 const source=join(folder,'checker.qoi'),bytes=qoiFixture();writeFileSync(source,bytes);
 let serial=0;const operation=async(op,input)=>{
  const task=startSharedAssetOperation({kind:'shared-assets',requestId:'extensions-'+(++serial),libraryRoot:library,cacheRoot:cache,inspectorExecutable:exe,operation:op,input});
  try{return (await task.result).value;}finally{await task.closed;}
 };
 await operation('initialize',{});
 const input={metadata:{name:'Imported QOI checker',tags:[],note:''},license:'Synthetic test fixture; Apache-2.0',source:{files:[source]},dependencies:[]};
 const draft=await operation('sourceDraft',input),content=draft.release.content,receipt=content.provenance.find(p=>p.type==='content-extension');
 assert.equal(content.kind,'texture');assert(receipt);assert.equal(receipt.sourceSha256,hash(bytes));assert.deepEqual(receipt.retirement,{installed:0,activeCalls:0,retired:true});
 const record=content.assets.find(a=>a.id===content.resourceId);assert.equal(record.mime,'image/png');assert(record.path.endsWith('.png'));
 const png=readFileSync(join(library,'blobs/sha256',record.sha256));assert.equal(hash(png),receipt.outputSha256);assert.equal(record.sha256,receipt.outputSha256);
 const originalDrafts=readdirSync(join(library,'drafts'));
 await assert.rejects(()=>operation('sourceDraft',{...input,extension:{id:'engine:qoi',revision:2,abi:'content-image-import/1'}}),e=>e.code==='CONTENT_EXTENSION_VERSION_CONFLICT');
 writeFileSync(source,bytes.subarray(0,20));await assert.rejects(()=>operation('sourceDraft',input),e=>e.code==='CONTENT_QOI_INVALID');
 writeFileSync(source,bytes);await assert.rejects(()=>operation('sourceDraft',{...input,module:'untrusted.js'}));
 assert.deepEqual(readdirSync(join(library,'drafts')),originalDrafts);assert.deepEqual(readdirSync(cache),[]);
 // Original PNG entry must still create a draft without requiring an extension.
 const pngSource=join(folder,'ordinary.png');writeFileSync(pngSource,png);
 const old=await operation('sourceDraft',{...input,source:{files:[pngSource]}});assert(!old.release.content.provenance.some(p=>p.type==='content-extension'));
 const parent=join(folder,'project');mkdirSync(parent);const f=renderingFixture(parent,'base');
 writeFileSync(join(f.root,'assets/feature-mask.png'),png);f.resources.find(r=>r.kind==='image').sourceHash=hash(png);
 f.put('assets/native-resources.json',{version:'native-resource-catalog/5',resources:f.resources});
 return {...f,receipt,draftHash:draft.draftHash,negativeCases:3,legacyPngDraft:old.draftHash};
}
