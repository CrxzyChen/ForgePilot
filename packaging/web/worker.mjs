// Thin Player entry: bounded transport and execution pumping, no game semantics.
import {createWasi} from './platform/wasi.mjs';
let wasm, timer, active=false, closed=false, lastStorage=0, sequence=0, frameCredit=true, frameDirty=false;
const decoder=new TextDecoder(), encoder=new TextEncoder();
const output=()=>JSON.parse(decoder.decode(new Uint8Array(wasm.memory.buffer,wasm.web_output(),wasm.web_output_len())));
function call(value){const bytes=encoder.encode(JSON.stringify(value));if(bytes.length>8*1024*1024)throw Error('WEB_MESSAGE_LIMIT');const p=wasm.web_input(bytes.length);if(!p)throw Error('WEB_MESSAGE_LIMIT');new Uint8Array(wasm.memory.buffer,p,bytes.length).set(bytes);wasm.web_call();const r=output();if(!r.ok)throw Error(r.error);return r.value;}
function frame(){frameDirty=true;if(!frameCredit)return;const length=wasm.web_frame_len();if(length>1540)throw Error('WEB_FRAME_LIMIT');const values=new Float64Array(wasm.memory.buffer,wasm.web_frame(),length).slice();frameCredit=false;frameDirty=false;postMessage({kind:'frame',values},[values.buffer]);}
function storage(){if(wasm.web_pending()){const request=output();if(request.token!==lastStorage){lastStorage=request.token;postMessage({kind:'storage',request});}}}
function pump(){
  if(closed||!active)return;
  try{const changed=wasm.web_tick();if(changed<0)throw Error(output().error);if(changed)frame();storage();timer=setTimeout(pump,8);}
  catch(error){active=false;postMessage({kind:'failure',error:String(error)});}
}
onmessage=async({data})=>{
  if(data.kind==='frame-ack'){if(closed)return;frameCredit=true;if(frameDirty)frame();return;}
  const {id,request}=data;
  try {
    if(!Number.isSafeInteger(id)||id!==sequence+1||closed)throw Error('WEB_SEQUENCE');sequence=id;
    let value;
    if(request.op==='boot') {
      if(wasm)throw Error('WEB_ALREADY_OPEN');
      const wasi=createWasi({log:text=>postMessage({kind:'log',text})});
      const binary=request.wasmBytes;if(!(binary instanceof ArrayBuffer)||binary.byteLength>64*1024*1024)throw Error('WEB_WASM_LIMIT');
      const module=await WebAssembly.compile(binary);wasi.validate(module);
      if(WebAssembly.Module.exports(module).map(e=>e.name).sort().join(',')!=='memory,web_call,web_frame,web_frame_len,web_input,web_output,web_output_len,web_pending,web_tick')throw Error('WEB_WASM_ABI');
      wasm=(await WebAssembly.instantiate(module,{wasi_snapshot_preview1:wasi.imports})).exports;
      wasi.bind(wasm.memory);wasm._initialize?.();
      value=call({op:'open',package:request.package});frame();
      active=true;timer=setTimeout(pump,8);
    }else{
      if(!wasm)throw Error('WEB_NOT_OPEN');value=call(request);storage();
      if(request.op==='close'){closed=true;active=false;clearTimeout(timer);}
      else if(request.op==='storage-complete')frame();
    }
    postMessage({kind:'reply',id,ok:true,value});
  }catch(error){postMessage({kind:'reply',id,ok:false,error:String(error)});}
};
