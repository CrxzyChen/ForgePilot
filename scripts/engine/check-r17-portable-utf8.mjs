import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {buildSync} from 'esbuild';
import {runEngineGate} from './evidence.ts';

function isolated(entry) {
  const source=buildSync({entryPoints:[entry],bundle:true,platform:'neutral',format:'cjs',target:'es2022',write:false}).outputFiles[0].text;
  const sandboxModule={exports:{}};
  const context={module:sandboxModule,exports:sandboxModule.exports,Buffer:undefined,TextEncoder:undefined,TextDecoder:undefined};
  runInNewContext(source,context,{timeout:1000});
  return {...sandboxModule.exports,parse:runInNewContext('(text)=>JSON.parse(text)',context)};
}
const portable=isolated('studio/contracts/utf8.ts');
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
function compare(bytes) {
  let expected;
  try { expected=decoder.decode(bytes); }
  catch { assert.throws(()=>portable.decodeUtf8Fatal(bytes),{name:'TypeError'});return false; }
  assert.equal(portable.decodeUtf8Fatal(bytes),expected);return true;
}
await runEngineGate('R17','r17-contract-portability-repair/1','portable-utf8','REGRESSION',[
  {id:'raw-and-json-utf8-accounting-without-host-globals',run(){
    const examples=['','ascii\0\n','中文😀','\ud800','\udfff','\ud800x\udc00','\ud800\udc00','\udbff\udfff','\ufeff','"\\\t\r\n'];
    for(let unit=0;unit<=0xffff;unit++)examples.push(String.fromCharCode(unit));
    for(const value of examples){assert.equal(portable.utf8ByteLength(value),Buffer.byteLength(value));const json=JSON.stringify(value);assert.equal(portable.utf8ByteLength(json),encoder.encode(json).byteLength);}
    assert.equal(portable.utf8ByteLength('\ud800'),3);assert.equal(portable.utf8ByteLength(JSON.stringify('\ud800')),8);
    return{strings:examples.length,rawAndSerializedCompared:true,hostGlobalsAbsent:true};
  }},
  {id:'all-unicode-scalars-bom-and-offset-views',run(){
    let scalars=0,units=[];
    const flush=()=>{if(!units.length)return;const value=String.fromCodePoint(...units),bytes=encoder.encode(value);assert.equal(portable.utf8ByteLength(value),bytes.length);assert(compare(bytes));units=[];};
    for(let scalar=0;scalar<=0x10ffff;scalar++){if(scalar>=0xd800&&scalar<=0xdfff)continue;units.push(scalar);scalars++;if(units.length===4096)flush();}flush();
    for(const value of ['','\0','\ufeff','\ufeff\ufeff{}','a\ufeffb','\u007f\u0080\u07ff\u0800\ud7ff\ue000\uffff😀']){const bytes=encoder.encode(value),surrounded=new Uint8Array(bytes.length+8).fill(255);surrounded.set(bytes,3);assert(compare(surrounded.subarray(3,3+bytes.length)));}
    const full=new Uint8Array(540672).fill(32);assert(compare(full));assert.equal(portable.decodeUtf8Fatal(full).length,540672);
    return{scalars,fullFrameBytes:full.length,leadingBomStrippedOnlyOnce:true,offsetViews:true};
  }},
  {id:'malformed-utf8-agrees-with-fatal-host-decoder',run(){
    const malformed=[[0xc0,0x80],[0xc1,0xbf],[0xe0,0x9f,0xbf],[0xed,0xa0,0x80],[0xed,0xbf,0xbf],[0xf0,0x8f,0xbf,0xbf],[0xf4,0x90,0x80,0x80],[0xf5,0x80,0x80,0x80],[0xe2,0x82],[0xf0,0x90,0x80],[0xe2,0x28,0xa1],[0xef,0xbb],[0xff]];
    for(const vector of malformed)assert.equal(compare(Uint8Array.from(vector)),false);
    let accepted=0,rejected=0;
    for(let first=0;first<256;first++)for(let second=-1;second<256;second++){const bytes=Uint8Array.from(second<0?[first]:[first,second]);if(compare(bytes))accepted++;else rejected++;}
    let state=0x81723;
    const random=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state;};
    for(let i=0;i<4096;i++){const bytes=Uint8Array.from({length:random()%129},()=>random()>>>24);if(compare(bytes))accepted++;else rejected++;}
    return{explicitMalformed:malformed.length,accepted,rejected,seed:0x81723};
  }},
  {id:'real-control-and-compile-contracts-without-host-globals',run(){
    const control=isolated('studio/contracts/native-player-control.ts');
    const fixture=JSON.parse(readFileSync('artifacts/engine-functional/r17-player-control/run-5ffwqbdv/result.json','utf8')).cases[0];
    for(const reply of [fixture.attached,fixture.requests[3].reply,fixture.close]){
      const wire=encoder.encode('\ufeff'+JSON.stringify(reply));assert.equal(JSON.stringify(control.decodePlayerControlFrame(wire)),JSON.stringify(reply));
    }
    for(const bytes of [[255],[0xc0,0x80],[0xef,0xbb,0xbf,0xff]])assert.throws(()=>control.decodePlayerControlFrame(Uint8Array.from(bytes)),{code:'PLAYER_CONTROL_PROTOCOL'});
    const compilation=isolated('studio/contracts/native-compile-error.ts');
    const row={path:'main.ts',code:'TS1000',message:'中文😀\ud800',severity:'error',source:'typescript',location:{status:'UNAVAILABLE'}};
    const error=new compilation.NativeCompileError('main.ts',['invalid source'],[compilation.parse(JSON.stringify(row))]);assert.equal(error.diagnosticDetails.diagnosticsStatus,'COMPLETE');assert.equal(JSON.stringify(error.diagnosticDetails.diagnostics),JSON.stringify([row]));
    const over=new compilation.NativeCompileError('main.ts',['large'],[compilation.parse(JSON.stringify({...row,message:'界'.repeat(400000)}))]);assert.equal(over.diagnosticDetails.diagnosticsStatus,'OMITTED_OVER_BUDGET');assert(!('diagnostics' in over.diagnosticDetails));
    return{controlReplies:3,malformedRejected:3,completeAndBoundedOmission:true,hostGlobalsAbsent:true};
  }},
],[process.argv[1],process.execPath,'studio/contracts/utf8.ts',...['native-player-control','native-player-diagnostics','native-compile-error','json-return-budget','project'].map(name=>'studio/contracts/'+name+'.ts'),'docs/design/R17-CONTRACT-PORTABILITY-REPAIR-v1.json','artifacts/engine-functional/r17-player-control/run-5ffwqbdv/result.json']);
