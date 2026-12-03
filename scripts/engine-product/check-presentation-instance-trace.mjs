import assert from 'node:assert/strict';
import { installPresentationInstanceTrace } from './diagnostic-presentation-instance-trace.ts';
import { runEngineGate } from '../engine/evidence.ts';

await runEngineGate('N08', 'engine-product-development/1', 'presentation-instance-trace',
  'DIAGNOSTIC_INSTANCE_LIFETIME_AND_BOUNDS_NOT_PERFORMANCE', [{
    id: 'same-tick-identities-yield-error-end-and-capacity', run() {
      let enabled = false;
      const root = { __n08FenceTrace: {
        begin() { assert(!enabled); enabled = true; },
        end() { enabled = false; }, report() { return { unchanged: true }; },
      } };
      const trace = installPresentationInstanceTrace(root);
      const pending = () => ({ input: { snapshot: { tick: 42, sequence: 8 } } });
      const a = pending(), b = pending();
      trace.start(a, 0);
      const before = { done: false, value: 'gpu-pending' };
      assert.equal(trace.step(a, () => before), before);
      assert.equal(root.__n08FenceTrace.report().instances.rows.length, 0);
      root.__n08FenceTrace.begin();
      trace.start(a, 0); trace.start(b, 1);
      assert.throws(() => trace.start(a, 0), /DUPLICATE/u);
      assert.equal(trace.step(a, () => { trace.fence(20, 0); return before; }), before);
      trace.step(a, () => ({ done: false, value: 'draw-ready' }));
      trace.step(a, () => ({ done: true, value: [] }));
      const fence = {};
      assert.equal(trace.main(a, () => { trace.fence(21, 1); return fence; }), fence);
      trace.publish(a);
      const failure = Error('original-failure');
      assert.throws(() => trace.step(b, () => { throw failure; }), error => error === failure);
      trace.cancel(b);
      trace.step(pending(), () => before);
      const report = root.__n08FenceTrace.report();
      assert.equal(report.unchanged, true);
      assert.equal(report.instances.active, 0);
      assert.equal(report.instances.untrackedSteps, 1);
      assert.deepEqual(report.instances.rows.filter(r => r[0] === 1).map(r => r.slice(2)),
        [[1, 42, 8, 0], [2, 42, 8, 1]]);
      assert.deepEqual(report.instances.rows.filter(r => r[0] === 6).map(r => r.slice(2)),
        [[1, 20, 0, 0], [1, 21, 1, 0]]);
      assert.deepEqual(report.instances.rows.filter(r => r[0] === 3).map(r => r[3]), [0, 1, 2, 3]);
      for (let i = 0; i < 40000; i++) trace.start(pending(), 0);
      const full = root.__n08FenceTrace.report().instances;
      assert.equal(full.created, 40002); assert.equal(full.rows.length, 32768);
      assert(full.overflow > 0);
      root.__n08FenceTrace.end();
      const overflow = full.overflow;
      trace.start(pending(), 0); trace.cancel(a);
      assert.equal(root.__n08FenceTrace.report().instances.overflow, overflow);
      return { sameTickDistinctInstances: 2, fenceRoles: 2, stages: [0, 1, 2, 3],
        retainedOriginalException: true, boundedRows: full.rows.length,
        capacityOverflowObserved: full.overflow, untrackedBoundaryStep: 1 };
    },
  }], [import.meta.filename, 'scripts/engine-product/diagnostic-presentation-instance-trace.ts']);
