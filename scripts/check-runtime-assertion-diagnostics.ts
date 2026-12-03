import assert from 'node:assert/strict';
import { parseRuntimeAssertions } from '../studio/workspace/runtime-test-assertions.ts';
import { ProjectError } from '../studio/contracts/project.ts';

const first = {
  id: 'game:assert/reward',
  tick: 1,
  target: { objectId: 'game:hud/message', field: 'text' },
  operator: 'equals',
  expected: 'reward',
};
// The production reward-preview test omitted inset after a valid first assertion.
const fit = {
  id: 'game:assert/reward-fit',
  tick: 1,
  target: {
    objectId: 'game:hud/message',
    componentId: 'game:component/message',
  },
  operator: 'fitsUiContent',
  expected: {
    container: {
      objectId: 'game:hud/panel',
      componentId: 'game:component/panel',
    },
    viewport: { width: 960, height: 540 },
    minimumMargin: 8,
  },
};
assert.throws(
  () => parseRuntimeAssertions([first, fit]),
  (error: unknown) => {
    assert(error instanceof ProjectError);
    assert.equal(error.code, 'TEST_ASSERTION_INVALID');
    assert.equal(
      (error.details as { path: string }).path,
      'assertions[1].expected.inset',
    );
    assert.match(error.message, /left\/right\/top\/bottom/u);
    return true;
  },
);
const valid = {
  ...fit,
  expected: {
    ...fit.expected,
    inset: { left: 0, right: 0, top: 0, bottom: 0 },
  },
};
assert.equal(parseRuntimeAssertions([first, valid]).length, 2);
for (const invalid of [
  {
    ...valid,
    expected: {
      ...valid.expected,
      inset: { left: -1, right: 0, top: 0, bottom: 0 },
    },
  },
  {
    ...valid,
    expected: { ...valid.expected, viewport: { width: 0, height: 540 } },
  },
  { ...valid, expected: { ...valid.expected, extra: true } },
  { ...valid, target: { ...valid.target, field: 'text' } },
  { ...valid, compareTick: 0 },
]) {
  assert.throws(
    () => parseRuntimeAssertions([invalid]),
    (error: unknown) =>
      error instanceof ProjectError && error.code === 'TEST_ASSERTION_INVALID',
  );
}
console.log(
  'Assertion diagnostics: exact missing-inset location and unchanged rejection rules passed.',
);
