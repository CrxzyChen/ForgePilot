import assert from 'node:assert/strict';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { prepareNativeProjectDefinition } from '../studio/compiler/native-project-loader.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import type { SceneDocument } from '../studio/contracts/scene-documents.ts';

const output = resolve('artifacts/r10-native-scene-metadata-v1');
mkdirSync(output, { recursive: true });
const root = mkdtempSync(join(output, 'project-'));
cpSync(resolve('fixtures/r10/native-render-2d'), root, { recursive: true });
const path = join(root, 'scenes/main.game.json');
const source = JSON.parse(readFileSync(path, 'utf8')) as SceneDocument;
const initial = prepareNativeProjectDefinition(root);
const hidden = structuredClone(source);
const actor = hidden.objects.find((o) => o.id === 'fixture:actor')!;
actor.visible = false;
actor.locked = true;
actor.prefab = 'prefabs/source.prefab.json';
writeFileSync(path, JSON.stringify(hidden));
const definition = prepareNativeProjectDefinition(root);
assert.notEqual(
  definition.command.project_revision,
  initial.command.project_revision,
);
assert.deepEqual(definition.command.components, initial.command.components);
assert.deepEqual(definition.command.objects, initial.command.objects);
assert.equal(
  definition.scene.objects.find((o) => o.id === actor.id)!.prefab,
  actor.prefab,
);
// No source prefab file: the instance is materialized in Scene already.
const session = await NativeProjectSession.open(
  root,
  resolve('target/debug/game-runtime.exe'),
  { render: true },
);
let observed: unknown;
try {
  const before = session.renderSnapshot(1, 0)!;
  const drawable = (frame: typeof before) =>
    frame.payload.drawables.find((d) => d.objectId === actor.id)!;
  assert.equal(drawable(before).visible, false);
  await session.advance([[]]);
  assert.equal(session.renderWork.convertedObjects, 3);
  assert.equal(session.renderSnapshot(1, 1)!.payload, before.payload);
  await session.advance([[{ action: 'input:move', phase: 'value', value: 1 }]]);
  const moved = session.renderSnapshot(1, 2)!;
  assert.equal(drawable(moved).visible, false);
  assert.deepEqual(drawable(moved).transform2d!.position, [1, 0]);
  const checkpoint = await session.checkpoint();
  await session.advance([[]]);
  assert.deepEqual(
    drawable(session.renderSnapshot(1, 3)!).transform2d!.position,
    [2, 0],
  );
  await session.restore(checkpoint);
  const restored = session.renderSnapshot(2, 0)!;
  assert.equal(drawable(restored).visible, false);
  assert.deepEqual(restored.payload, moved.payload);
  observed = {
    before,
    moved,
    restored,
    convertedObjects: session.renderWork.convertedObjects,
  };
} finally {
  await session.close();
}

const rejected: string[] = [];
function invalid(
  name: string,
  edit: (scene: SceneDocument) => void,
  code = 'NATIVE_SCENE_METADATA',
) {
  const scene = structuredClone(source);
  edit(scene);
  writeFileSync(path, JSON.stringify(scene));
  assert.throws(() => prepareNativeProjectDefinition(root), { code });
  rejected.push(name);
}
invalid('blank name', (s) => {
  s.name = '';
});
invalid('oversized name', (s) => {
  s.objects[0]!.name = 'x'.repeat(121);
});
invalid('negative order', (s) => {
  s.objects[0]!.order = -1;
});
invalid('fractional order', (s) => {
  s.objects[0]!.order = 0.5;
});
invalid('invalid ID', (s) => {
  s.objects[0]!.id = 'Bad ID';
});
invalid('duplicate object', (s) => {
  s.objects.push(structuredClone(s.objects[0]!));
});
invalid('duplicate component', (s) => {
  s.objects[0]!.components.push(structuredClone(s.objects[0]!.components[0]!));
});
invalid('string visible', (s) => {
  (s.objects[0] as unknown as Record<string, unknown>).visible = 'false';
});
invalid('string locked', (s) => {
  (s.objects[0] as unknown as Record<string, unknown>).locked = 'true';
});
invalid('missing enabled', (s) => {
  delete (s.objects[0] as unknown as Record<string, unknown>).enabled;
});
invalid('string component enabled', (s) => {
  (s.objects[0]!.components[0] as unknown as Record<string, unknown>).enabled =
    'true';
});
invalid('missing parent', (s) => {
  delete (s.objects[0] as unknown as Record<string, unknown>).parentId;
});
invalid(
  'prefab traversal',
  (s) => {
    s.objects[0]!.prefab = '../outside.json';
  },
  'WORKSPACE_PATH_INVALID',
);
invalid(
  'hierarchy',
  (s) => {
    s.objects[1]!.parentId = s.objects[0]!.id;
  },
  'NATIVE_SCENE_SEMANTICS_UNSUPPORTED',
);
invalid(
  'disabled object',
  (s) => {
    s.objects[0]!.enabled = false;
  },
  'NATIVE_SCENE_SEMANTICS_UNSUPPORTED',
);
invalid(
  'disabled component',
  (s) => {
    s.objects[0]!.components[0]!.enabled = false;
  },
  'NATIVE_SCENE_SEMANTICS_UNSUPPORTED',
);
writeFileSync(path, JSON.stringify(hidden));
const files = [
  'docs/testing/R10-NATIVE-SCENE-METADATA-v1.json',
  'scripts/check-r10-native-scene-metadata.ts',
  'studio/compiler/native-project-loader.ts',
  'studio/presentation/native-render-projection.ts',
  'target/debug/game-runtime.exe',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      root,
      rejected,
      observed,
      sources: Object.fromEntries(
        files.map((f) => [
          f,
          createHash('sha256').update(readFileSync(f)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ),
);
console.log(
  'PASS native Scene metadata: hidden/locked actor keeps authoritative movement, immutable idle frame, restore, materialized prefab provenance, 16 invalid/unsupported cases',
);
