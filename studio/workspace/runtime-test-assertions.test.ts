import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseRuntimeAssertions,
  evaluateRuntimeAssertions,
} from './runtime-test-assertions.ts';
import { parseNativeProjectTest } from './native-test-admission.ts';
import type { ProjectRuntimeResult } from '../contracts/runtime-observation-types.ts';

const target = {
  objectId: 'test:actor',
  componentId: 'test:transform',
  field: 'position.x',
};
const assertion = {
  id: 'test:position',
  tick: 1,
  target,
  operator: 'greaterThan',
  expected: 1,
};
function result() {
  return {
    status: 'completed',
    diagnostics: [],
    snapshots: [
      {
        tick: 0,
        scene: {
          objects: [
            {
              id: 'test:actor',
              components: [
                { id: 'test:transform', data: { position: { x: 2 } } },
              ],
            },
          ],
        },
      },
      {
        tick: 1,
        scene: {
          objects: [
            {
              id: 'test:actor',
              components: [
                { id: 'test:transform', data: { position: { x: 2 } } },
              ],
            },
          ],
        },
      },
    ],
  } as unknown as ProjectRuntimeResult;
}
void test('native assertions admit documented nested component fields and read committed values', () => {
  const definition = parseNativeProjectTest({
    version: 'native-project-test/1',
    seed: 7,
    ticks: 1,
    assertions: [assertion],
  });
  const actual = result();
  evaluateRuntimeAssertions(actual, definition.assertions, 'nested.test.json');
  assert.equal(actual.status, 'completed');
  assert.equal(actual.diagnostics.length, 0);
  const comparison = parseRuntimeAssertions([
    { id: 'test:compare', tick: 1, target, operator: 'equals', compareTick: 0 },
  ]);
  evaluateRuntimeAssertions(actual, comparison, 'nested.test.json');
  assert.equal(actual.diagnostics.length, 0);
  evaluateRuntimeAssertions(
    actual,
    parseRuntimeAssertions([{ ...assertion, expected: 3 }]),
    'nested.test.json',
  );
  assert.equal(actual.status, 'failed');
  assert.equal(actual.diagnostics[0]?.code, 'TEST_ASSERTION_FAILED');
});
void test('nested paths retain forbidden-segment rejection and own-property reads', () => {
  for (const field of [
    'position..x',
    '.position.x',
    'position.x.',
    'position/../x',
    'position../runtimex',
    'position.__proto__.x',
    'constructor.name',
    'position.prototype.x',
  ]) {
    assert.throws(
      () =>
        parseRuntimeAssertions([
          { ...assertion, target: { ...target, field } },
        ]),
      { code: 'TEST_ASSERTION_INVALID' },
    );
  }
  const actual = result();
  actual.snapshots[1]!.scene.objects[0]!.components[0]!.data = {
    position: Object.create({ x: 2 }),
  };
  evaluateRuntimeAssertions(
    actual,
    [assertion] as ReturnType<typeof parseRuntimeAssertions>,
    'inherited.test.json',
  );
  assert.equal(actual.status, 'failed');
  assert.equal(actual.diagnostics[0]?.code, 'TEST_ASSERTION_FAILED');
});
