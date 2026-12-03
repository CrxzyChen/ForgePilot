import assert from 'node:assert/strict';
import { encodeState, decodeState } from './r16-full-state-text-codec.mjs';
import { runEngineGate } from './evidence.ts';

await runEngineGate('R16', 'r16-full-state-text-diagnostic/1', 'full-state-text-codec', 'EXPERIMENT_SUPPORTED_GRAPHS_NOT_PRODUCT_ADMISSION', [
  { id: 'structured-clone-parity-for-data-graphs-and-special-scalars', run() {
    const shared = { text: '中文😀', missing: undefined };
    const cycle = { shared, again: shared }; cycle.self = cycle;
    const sparse = new Array(5); sparse[2] = undefined; sparse.extra = shared;
    const proto = Object.create(null); proto.a = undefined;
    Object.defineProperty(proto, '__proto__', { value: shared, enumerable: true });
    const hidden = {visible:1}; Object.defineProperty(hidden, 'hidden', {value:2}); hidden[Symbol('ignored')] = 3;
    const vectors = [undefined,null,true,false,'',[1,-0,NaN,Infinity,-Infinity,1n,-12345678901234567890n],cycle,sparse,proto,hidden];
    for (const value of vectors) assert.deepEqual(decodeState(encodeState(value)), structuredClone(value));
    const decoded = decodeState(encodeState(cycle));
    assert.equal(decoded.self,decoded); assert.equal(decoded.shared,decoded.again);
    const array = decodeState(encodeState(sparse));
    assert.equal(array.length,5); assert(!Object.hasOwn(array,0)); assert(Object.hasOwn(array,2));
    return {vectors:vectors.length,aliasAndCycle:true,sparseHoles:true};
  } },
  { id: 'fresh-callback-graphs-and-source-mutation-isolation', run() {
    const source = {nested:{value:1},ownUndefined:undefined};
    const text = encodeState(source), first = decodeState(text), second = decodeState(text);
    source.nested.value=2; first.nested.value=3; first.ownUndefined=4;
    assert.deepEqual(second,{nested:{value:1},ownUndefined:undefined});
    assert(Object.hasOwn(second,'ownUndefined')); assert.notEqual(first.nested,second.nested);
    return {sourceAndTwoCallbacksIndependent:true};
  } },
  { id: 'unsupported-values-reject-instead-of-lossy-success', run() {
    const getter = {}; let reads=0; Object.defineProperty(getter,'v',{enumerable:true,get(){reads++;return 1;}});
    const rejected=[new Date(),new Map(),new Set(),new Uint8Array(2),new ArrayBuffer(2),Symbol('value'),()=>{},getter];
    for(const value of rejected)assert.throws(()=>encodeState(value),/TEXT_CODEC_UNSUPPORTED/u);
    assert.equal(reads,0);
    return {unsupported:rejected.length,accessorNeverCalled:true};
  } },
], [process.argv[1], 'scripts/engine/r16-full-state-text-codec.mjs', 'docs/testing/R16-FULL-STATE-TEXT-DIAGNOSTIC.json', 'scripts/engine/evidence.ts'], () => []);
