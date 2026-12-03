import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { parseAnimationInstance } from '../studio/animation/animation-instance.ts';
import { animationQueries } from '../studio/commands/domains/animation-queries.ts';
import { AnimationSourceError } from '../studio/contracts/animation-source.ts';

const source = parseAnimationSource(
  readFileSync(
    'tests/fixtures/animation/deformation-strip.animation.json',
    'utf8',
  ),
);
const expectPath = (call: () => unknown, path: string) =>
  assert.throws(
    call,
    (error) =>
      error instanceof AnimationSourceError &&
      error.diagnostics[0].path === path,
  );
const missing = structuredClone(source);
Reflect.deleteProperty(missing.skins[0], 'meshPartId');
expectPath(
  () => parseAnimationSource(JSON.stringify(missing)),
  '/skins/0/meshPartId',
);
const unknown = structuredClone(source);
Reflect.set(unknown.nodes[0].pose, 'invalid/name~', true);
expectPath(
  () => parseAnimationSource(JSON.stringify(unknown)),
  '/nodes/0/pose/invalid~1name~0',
);
expectPath(() => parseAnimationInstance('{}', source), '/schemaVersion');
expectPath(
  () =>
    animationQueries.execute(
      'animation.query',
      { path: 'animations/x.animation.json' },
      { read: () => null },
    ),
  '/expectedSourceHash',
);
expectPath(
  () =>
    animationQueries.execute(
      'animation.describe',
      { 'unexpected/key': true },
      { read: () => null },
    ),
  '/unexpected~1key',
);
console.log(
  'PASS exact animation diagnostic pointers: nested missing, unknown escaped property, instance and command fields.',
);
