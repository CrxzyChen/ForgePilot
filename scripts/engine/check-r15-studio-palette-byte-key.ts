import assert from 'node:assert/strict';
import {selectedPaletteByteKey} from '../../studio/electron/renderer/selected-palette-byte-key.ts';
import {runEngineGate} from './evidence.ts';
const original=(bytes:Uint8Array)=>{const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),bits=[];
  for(let i=0;i<bytes.byteLength;i+=4)bits.push(view.getUint32(i,true));return bits.join(',');};
await runEngineGate('R15','r15-render-animation/1','studio-palette-byte-key','PURE_EXACT_KEY_NOT_GPU_ACCEPTANCE',[{
  id:'exact-original-equivalence-signedzero-every-byte-offset-and-max-palette',run(){
    const rows:Uint8Array[]=[];
    for(let r=0;r<128;r++){const bytes=new Uint8Array(1024);for(let i=0;i<bytes.length;i++)bytes[i]=(i*17+r*13)%256;rows.push(bytes);}
    const originalKeys=new Map<string,string>(), byteKeys=new Map<string,string>();
    for(const bytes of rows){const a=original(bytes),b=selectedPaletteByteKey(bytes);
      assert.equal(b.length,bytes.length);for(let i=0;i<bytes.length;i++)assert.equal(b.charCodeAt(i),bytes[i]);
      if(originalKeys.has(a))assert.equal(originalKeys.get(a),b);if(byteKeys.has(b))assert.equal(byteKeys.get(b),a);
      originalKeys.set(a,b);byteKeys.set(b,a);
      const offset=new Uint8Array(1031);offset.set(bytes,3);assert.equal(selectedPaletteByteKey(offset.subarray(3,1027)),b);
      assert.equal(original(offset.subarray(3,1027)),a);
    }
    const zero=new Uint8Array(64),negative=zero.slice();new DataView(negative.buffer).setFloat32(0,-0,true);
    assert.notEqual(selectedPaletteByteKey(zero),selectedPaletteByteKey(negative));assert.notEqual(original(zero),original(negative));
    const base=rows[0],key=selectedPaletteByteKey(base);
    for(let i=0;i<base.length;i++){const next=base.slice();next[i]^=1;assert.notEqual(selectedPaletteByteKey(next),key);assert.notEqual(original(next),original(base));}
    const maximum=new Uint8Array(16384*64);for(let i=0;i<maximum.length;i++)maximum[i]=i%256;
    const maxKey=selectedPaletteByteKey(maximum);assert.equal(maxKey.length,maximum.length);
    for(let i=0;i<maximum.length;i++)assert.equal(maxKey.charCodeAt(i),maximum[i]);
    maximum[16384]^=1;assert.notEqual(selectedPaletteByteKey(maximum),maxKey);assert.equal(maxKey.charCodeAt(16384),0);
    return{referenceRows:128,allByteMutations:1024,offset:3,maximumPaletteBytes:maximum.length,
      scope:'Injective actual byte representation, not validation/GPU/frame qualification'};
  }
}],['scripts/engine/check-r15-studio-palette-byte-key.ts','studio/electron/renderer/selected-palette-byte-key.ts',
  'studio/electron/renderer/selected-skin-output-pool.ts','docs/design/R15-STUDIO-PALETTE-BYTE-KEY-CONTRACT.json']);
