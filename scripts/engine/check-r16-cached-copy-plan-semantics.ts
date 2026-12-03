import assert from 'node:assert/strict';
import { cachedCopyPlan } from './r16-cached-copy-plan.ts';
import { runEngineGate } from './evidence.ts';

await runEngineGate('R16', 'r16-cached-copy-plan/1', 'cached-copy-plan-semantics', 'EXPERIMENTAL_PLAIN_GRAPH_CLONE_NOT_TRANSPORT_ADMISSION', [
  { id: 'complete-plain-graph-values-aliases-and-sparse-arrays', run() {
    const shared = Object.freeze({ number: -0, missing: undefined, text: '中文😀' });
    // eslint-disable-next-line unicorn/no-new-array -- Sparse holes are the tested input.
    const sparse = new Array(5); sparse[2] = shared;
    const special = Object.create(null); special.value = shared;
    Object.defineProperty(special, '__proto__', { value: shared, enumerable: true });
    const root = Object.freeze({ render: shared, audio: shared, sparse: Object.freeze(sparse), special: Object.freeze(special) });
    const copy = cachedCopyPlan(root)() as typeof root;
    assert.deepEqual(copy, structuredClone(root));
    assert.equal(copy.render, copy.audio); assert.equal(copy.render, copy.sparse[2]);
    assert.equal(copy.render, copy.special.__proto__); assert.notEqual(copy.render, shared);
    assert.ok(Object.is(copy.render.number, -0)); assert.ok(Object.hasOwn(copy.render, 'missing'));
    assert.equal(Object.getPrototypeOf(copy.special), Object.prototype);
    assert.equal(Object.hasOwn(copy.sparse, 0), false); assert.equal(copy.sparse.length, 5);
    const cycle: { self?: object } = {}; cycle.self = cycle;
    const cloned = cachedCopyPlan(Object.freeze(cycle))() as typeof cycle;
    assert.equal(cloned.self, cloned); assert.notEqual(cloned, cycle);
    return { exactStructuredCloneValue: true, crossRootAliases: true, sparseHoles: true, cycles: true };
  } },
  { id: 'independent-mutable-results-and-captured-primitive-inputs', run() {
    const original = { child: { x: 1 }, array: [1, 2] };
    const copy = cachedCopyPlan(original);
    const first = copy() as typeof original, second = copy() as typeof original;
    first.child.x = 19; first.array.push(3); original.child.x = 31; original.array.length = 0;
    const third = copy() as typeof original;
    assert.deepEqual(second, { child: { x: 1 }, array: [1, 2] }); assert.deepEqual(third, second);
    assert.notEqual(first, second); assert.notEqual(second.child, third.child); assert.notEqual(second.array, third.array);
    assert.equal(Object.isFrozen(second.child), false);
    return { callbacks: 3, outputMutationIsolated: true, subsequentInputMutationIsolated: true };
  } },
  { id: 'unsupported-inputs-never-execute-getters', run() {
    let calls = 0;
    const getter = Object.defineProperty({}, 'child', { enumerable: true, get() { calls++; return {}; } });
    assert.throws(() => cachedCopyPlan(getter), /COPY_PLAN_ACCESSOR/); assert.equal(calls, 0);
    for (const value of [new Date(), new Map(), new Uint8Array(8)])
      assert.throws(() => cachedCopyPlan({ value }), /COPY_PLAN_PLAIN_DATA_ONLY/);
    for (const value of [() => {}, Symbol('unsupported')])
      assert.throws(() => cachedCopyPlan({ value }), /COPY_PLAN_VALUE/);
    assert.throws(() => cachedCopyPlan(null), /COPY_PLAN_ROOT/);
    return { rejected: 7, getterCalls: calls };
  } },
  { id: 'unchanged-plan-does-not-enumerate-again', run() {
    const plan = cachedCopyPlan({ rows: Array.from({ length: 32 }, (_, i) => ({ id: `voice:${i}`, state: { playing: true, volume: 0.5 } })) });
    const originalKeys = Object.keys, originalDescriptor = Object.getOwnPropertyDescriptor;
    let enumerations = 0, descriptors = 0;
    try {
      Object.keys = ((value: object) => { enumerations++; return originalKeys(value); }) as typeof Object.keys;
      Object.getOwnPropertyDescriptor = (object, key) => { descriptors++; return originalDescriptor(object, key); };
      for (let i = 0; i < 120; i++) plan();
    } finally { Object.keys = originalKeys; Object.getOwnPropertyDescriptor = originalDescriptor; }
    assert.equal(enumerations, 0); assert.equal(descriptors, 0);
    return { copies: 120, rows: 32, enumerations, descriptors, scope: 'Work count, not bytes or timing.' };
  } },
], ['scripts/engine/check-r16-cached-copy-plan-semantics.ts', 'scripts/engine/r16-cached-copy-plan.ts', 'scripts/engine/evidence.ts', 'docs/testing/R16-CACHED-COPY-PLAN.json']);
