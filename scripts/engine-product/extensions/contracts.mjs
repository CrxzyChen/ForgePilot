import test from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { decodeQoi } from '../../../studio/resource-validation/qoi.ts';
import { ContentExtensionRegistry } from '../../../studio/compiler/content-extensions.ts';
import { QOI_EXTENSION, QOI_SELECTION, importBuiltinQoi } from '../../../studio/compiler/builtin-content-extensions.ts';
const header=(w,h,channels=4,color=0)=>{const b=Buffer.alloc(14);b.write('qoif');b.writeUInt32BE(w,4);b.writeUInt32BE(h,8);b[12]=channels;b[13]=color;return b;};
const qoi=(w,h,data,channels=4,color=0)=>Buffer.concat([header(w,h,channels,color),Buffer.from(data),Buffer.from([0,0,0,0,0,0,0,1])]);
const code=c=>e=>e.code===c;
const pixel={width:1,height:1,rgba:Uint8Array.from([1,2,3,255]),colorspace:'srgb'};
const grants=['selected-bytes','image-output'];
const install=(r,decode=decodeQoi,m=QOI_EXTENSION)=>r.install(m,{decode_rgba8:decode},grants);
test('QOI independently checks RGB/RGBA/index/diff/luma/run, wrapping and alpha',()=>{
 const data=[254,10,20,30,255,40,50,60,80,9,118,161,105,194];
 // index9 refers to [10,20,30,255]; diff -> [11,19,30]; luma -> [10,20,32]; run repeats 3 times.
 const expected=[10,20,30,255,40,50,60,80,10,20,30,255,11,19,30,255,10,20,32,255,...Array(3).fill([10,20,32,255]).flat()];
 assert.deepEqual([...decodeQoi(qoi(8,1,data)).rgba],expected);
 assert.deepEqual([...decodeQoi(qoi(1,1,[64])).rgba],[254,254,254,255]);
 assert.deepEqual([...decodeQoi(qoi(1,1,[0],3)).rgba],[0,0,0,0]);
});
test('QOI rejects truncation, trailing data, invalid run/index/header and unsupported color',()=>{
 const valid=qoi(1,1,[255,10,20,30,40]);
 for(let n=0;n<valid.length;n++)assert.throws(()=>decodeQoi(valid.subarray(0,n)));
 for(const v of [qoi(1,1,[193]),qoi(1,1,[254,1,2]),qoi(2,1,[0,0]),qoi(1,1,[192,192]),
   qoi(0,1,[192]),qoi(2049,1,[192]),qoi(1,1,[192],2),qoi(1,1,[192],4,1),Buffer.concat([valid,Buffer.from([0])])])assert.throws(()=>decodeQoi(v));
 const magic=Buffer.from(valid);magic[0]=0;assert.throws(()=>decodeQoi(magic));
 const marker=Buffer.from(valid);marker[marker.length-1]=0;assert.throws(()=>decodeQoi(marker));
});
test('QOI exact maximum budget is finite and the next dimension is rejected',()=>{
 const pixels=2048*2048,runs=Array(Math.floor(pixels/62)).fill(253);if(pixels%62)runs.push(192+pixels%62-1);
 const v=decodeQoi(qoi(2048,2048,runs));assert.equal(v.rgba.length,16*1024*1024);
 assert.deepEqual([...v.rgba.subarray(-4)],[0,0,0,255]);
 assert.throws(()=>decodeQoi(qoi(2048,2049,[192])),code('CONTENT_IMAGE_BUDGET'));
});
test('registry admits exact installed ABI and rejects version, license, permission and symbol conflicts',()=>{
 const r=new ContentExtensionRegistry(),token=install(r);
 assert.equal(r.select(QOI_SELECTION,'image/qoi'),token);
 assert.throws(()=>install(r),code('CONTENT_EXTENSION_ALREADY_INSTALLED'));
 assert.throws(()=>install(r,decodeQoi,{...QOI_EXTENSION,revision:2}),code('CONTENT_EXTENSION_VERSION_CONFLICT'));
 for(const [field,value,error]of [['abi','content-image-import/2','ABI'],['license','unknown','LICENSE'],['symbol','execute','SYMBOL'],['permissions',['filesystem'],'PERMISSION'],['mime','image/../../bad','FORMAT']]){
  const x=new ContentExtensionRegistry();assert.throws(()=>install(x,decodeQoi,{...QOI_EXTENSION,[field]:value}),code('CONTENT_EXTENSION_'+error));assert.equal(x.report().installed,0);
 }
 assert.throws(()=>r.select({...QOI_SELECTION,revision:2},'image/qoi'),code('CONTENT_EXTENSION_VERSION_CONFLICT'));
 assert.throws(()=>r.select({...QOI_SELECTION,module:'evil.js'},'image/qoi'),code('CONTENT_EXTENSION_SELECTION'));
 assert.throws(()=>r.select(QOI_SELECTION,'image/png'),code('CONTENT_EXTENSION_FORMAT'));
 assert.throws(()=>new ContentExtensionRegistry().install(QOI_EXTENSION,{decode_rgba8:decodeQoi},['selected-bytes']),code('CONTENT_EXTENSION_PERMISSION'));
 assert.throws(()=>new ContentExtensionRegistry().install(QOI_EXTENSION,{other:decodeQoi},grants),code('CONTENT_EXTENSION_SYMBOL'));
 r.retire();assert.deepEqual(r.report(),{installed:0,activeCalls:0,retired:true});
 assert.throws(()=>install(r),code('CONTENT_EXTENSION_RETIRED'));
});
test('registry generations cannot be forged, resurrected or returned after reentrant retirement',()=>{
 const r=new ContentExtensionRegistry(),token=install(r),bytes=qoi(1,1,[192]);
 const original=r.invoke(token,bytes);assert.equal(original.receipt.sourceBytes,bytes.length);
 assert.throws(()=>r.invoke({...token},bytes),code('CONTENT_EXTENSION_RETIRED'));
 r.uninstall(token);const next=install(r);assert(next.generation>token.generation);
 assert.throws(()=>r.invoke(token,bytes),code('CONTENT_EXTENSION_RETIRED'));
 assert.deepEqual([...original.image.rgba],[0,0,0,255]);
 r.retire();assert.throws(()=>r.invoke(next,bytes),code('CONTENT_EXTENSION_RETIRED'));
 const pending=new ContentExtensionRegistry();let t;t=install(pending,()=>{pending.uninstall(t);return pixel;});
 assert.throws(()=>pending.invoke(t,bytes),code('CONTENT_EXTENSION_RETIRED'));
 assert.equal(pending.report().activeCalls,0);assert.equal(pending.report().installed,0);
});
test('registry bounds registrations, calls and output without leaking a busy slot on failure',()=>{
 const r=new ContentExtensionRegistry();for(let n=0;n<16;n++)install(r,()=>pixel,{...QOI_EXTENSION,id:'test:p'+n});
 assert.throws(()=>install(r),code('CONTENT_EXTENSION_CAPACITY'));r.retire();
 const v=new ContentExtensionRegistry(),t=install(v,()=>({...pixel,rgba:new Uint8Array(3)}));
 assert.throws(()=>v.invoke(t,new Uint8Array(1)),code('CONTENT_EXTENSION_OUTPUT'));assert.equal(v.report().activeCalls,0);
 assert.throws(()=>v.invoke(t,new Uint8Array(24*1024*1024+1)),code('CONTENT_IMAGE_BUDGET'));
 const nested=new ContentExtensionRegistry();let nt;nt=install(nested,()=>nested.invoke(nt,new Uint8Array(1)).image);
 assert.throws(()=>nested.invoke(nt,new Uint8Array(1)),code('CONTENT_EXTENSION_BUSY'));assert.equal(nested.report().activeCalls,0);
});
test('ordinary builtin produces independent PNG pixels and complete provenance after unload',()=>{
 const bytes=qoi(2,1,[255,255,0,0,128,254,0,128,255]),v=importBuiltinQoi(bytes);
 assert.deepEqual([...v.bytes.subarray(0,8)],[137,80,78,71,13,10,26,10]);
 const chunks=[];for(let p=8;p<v.bytes.length;){const n=v.bytes.readUInt32BE(p),kind=v.bytes.toString('ascii',p+4,p+8);if(kind==='IDAT')chunks.push(v.bytes.subarray(p+8,p+8+n));p+=n+12;}
 assert.deepEqual([...inflateSync(Buffer.concat(chunks))],[0,255,0,0,128,0,128,255,128]);
 assert.equal(v.receipt.sourceSha256,createHash('sha256').update(bytes).digest('hex'));
 assert.equal(v.receipt.outputSha256,createHash('sha256').update(v.bytes).digest('hex'));
 assert.deepEqual(v.receipt.retirement,{installed:0,activeCalls:0,retired:true});
 assert.throws(()=>importBuiltinQoi(bytes,{...QOI_SELECTION,revision:2}),code('CONTENT_EXTENSION_VERSION_CONFLICT'));
});
