import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import { parseNativeUiFontCoverageV2 } from '../../studio/resource-validation/native-ui-font-v2.ts';
import { NATIVE_UI_FONT_V2 } from '../../studio/contracts/native-ui-resources-v2.ts';
import { hashFile, runEngineGate } from './evidence.ts';
const font='third-party/ai-game-sans-sc/AIGameSansSC.ttf';
const gc=global.gc;
assert.equal(typeof gc,'function','Run with node --expose-gc; collection is diagnostic only.');
assert.equal(hashFile(font),NATIVE_UI_FONT_V2.sha256);
await runEngineGate('R16','r16-game-ui-audio/1','font-coverage-input-retirement','ISOLATED_FORCED_GC_RETAINER_REGRESSION_NOT_PERFORMANCE',[
 {id:'coverage-retains-owned-cmap-groups-without-input-buffers',async run(){
  const weak:Array<WeakRef<ArrayBufferLike>>=[];
  const collect=async()=>{for(let i=0;i<4;i++){await setImmediate();gc!();}};
  await collect();const before=process.memoryUsage();
  function make(){const bytes=readFileSync(font);weak.push(new WeakRef(bytes.buffer));return parseNativeUiFontCoverageV2(bytes);}
  const coverage=Array.from({length:4},make);await collect();const after=process.memoryUsage();
  const reachable=weak.map(w=>Boolean(w.deref()));assert.deepEqual(reachable,[false,false,false,false]);
  const ownedBytes=coverage.reduce((n,c)=>n+c.retainedBytes,0),arrayBufferDelta=after.arrayBuffers-before.arrayBuffers;
  assert(arrayBufferDelta<=ownedBytes+65536,'Unexpected retained backing storage after input retirement.');
  for(const c of coverage){assert(c.supports(0x56fd));assert(c.glyphId(0x56fd)>0);assert.equal(c.glyphId(0x10ffff),0);assert.equal(c.supports(0xd800),false);assert.equal(c.retainedBytes,c.groups*12);}
  return{before,after,arrayBufferDelta,ownedBytes,inputBackingBuffersReachable:reachable,fonts:4,node:process.versions,scope:'Forced GC is restricted to this isolated diagnostic. No runtime GC, RSS/performance or UI acceptance claim.'};
 }}
],['scripts/engine/check-r16-font-coverage-retention.ts','studio/resource-validation/native-ui-font-v2.ts','studio/resource-validation/native-ui-publication-v2.ts','studio/contracts/native-ui-resources-v2.ts',font]);
