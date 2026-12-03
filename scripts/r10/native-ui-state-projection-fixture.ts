import assert from 'node:assert/strict';
import { NativeWorldProjection } from '../../studio/presentation/native-world-projection.ts';
import { NativeUiStateProjection } from '../../studio/presentation/native-ui-state-projection.ts';
import type { NativeUiStateDocument } from '../../studio/contracts/compiled-project.ts';

export function checkUiStateProjection() {
  const key = { object: 'fixture:actor', component: 'instance:ui' };
  const other = { object: key.object, component: 'instance:other' };
  const state = (text: string) => ({
    schemaVersion: 'native-ui-state/1',
    text,
    visible: true,
    enabled: true,
  });
  const world = new NativeWorldProjection({
    tick: 0,
    objects: [key.object],
    components: [
      [
        key,
        { component_type: 'ui:state', enabled: true, value: state('initial') },
      ],
      [
        other,
        {
          component_type: 'fixture:private',
          enabled: true,
          value: { count: 0 },
        },
      ],
    ],
  });
  const source: NativeUiStateDocument[] = [0, 1].map((index) => ({
    id: `ui:doc${index}`,
    staticTextBytes: 0,
    bindings: Array.from({ length: 50 }, (_, i) => ({
      node: `node:${i}`,
      key,
      maxTextBytes: 8,
    })),
  }));
  const projection = new NativeUiStateProjection(world, source);
  assert.deepEqual(projection.work, {
    convertedStates: 1,
    changedNodes: 100,
    pendingNodes: 100,
  });
  projection.drain();
  let tick = 0;
  const apply = (rows: unknown[][]) => {
    const changes = world.applyRecords([
      {
        world: {
          tick: ++tick,
          objects: [],
          component_format: 'component-records/1',
          components: rows,
        },
      },
    ]);
    projection.update(world, changes);
  };
  const initial = projection.work;
  apply([
    [other.object, other.component, 'fixture:private', true, { count: 1 }],
  ]);
  assert.deepEqual(projection.work, initial);
  assert.equal(projection.drain(), undefined);
  apply([[key.object, key.component, 'ui:state', true, state('next')]]);
  apply([[key.object, key.component, 'ui:state', true, state('last')]]);
  assert.equal(projection.work.convertedStates, 3);
  assert.equal(projection.work.pendingNodes, 100);
  const change = projection.drain()!;
  assert.equal(change.changes.length, 100);
  assert(change.changes.every((row) => row.fields.text === 'last'));
  const before = projection.work;
  apply([[key.object, key.component, 'ui:state', true, state('last')]]);
  assert.equal(projection.work.changedNodes, before.changedNodes);
  assert.equal(projection.drain(), undefined);
  apply([[key.object, key.component, 'ui:state', false, state('last')]]);
  assert(
    projection
      .drain()!
      .changes.every((row) => !row.fields.visible && !row.fields.enabled),
  );
  apply([[key.object, key.component, null, null, null]]);
  assert(
    projection
      .drain()!
      .changes.every(
        (row) =>
          row.fields.text === '' && !row.fields.visible && !row.fields.enabled,
      ),
  );
  apply([[key.object, key.component, 'ui:state', true, state('back')]]);
  assert(
    projection
      .drain()!
      .changes.every(
        (row) =>
          row.fields.text === 'back' &&
          row.fields.visible &&
          row.fields.enabled,
      ),
  );
  assert(Object.isFrozen(projection.snapshot('ui:doc0')[0]!.fields));
  return {
    sharedNodes: 100,
    initialComponentReads: 1,
    unrelatedReads: 0,
    coalescedPending: 100,
    disabledAndRemoved: true,
  };
}
