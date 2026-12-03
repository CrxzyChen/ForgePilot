import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { queryModelResourceReferences } from '../studio/model/model-resource-references.ts';

const root = mkdtempSync(join(tmpdir(), 'forgepilot-model-refs-'));
const put = (path: string, value: unknown) =>
  writeFileSync(join(root, path), JSON.stringify(value));
mkdirSync(join(root, 'worlds'));
mkdirSync(join(root, 'prefabs'));
mkdirSync(join(root, 'scripts'));
put('project.aigame.json', { paths: { scenes: 'worlds' } });
const document = {
  schemaVersion: '2.0.0-alpha.1',
  id: 'scene:first',
  name: 'asset:shared (metadata only)',
  objects: [
    {
      id: 'object:shared',
      name: 'Target',
      enabled: false,
      components: [
        {
          id: 'component:shared',
          type: 'render:mesh3d',
          enabled: false,
          data: { mesh: 'asset:shared' },
        },
        {
          id: 'component:other',
          type: 'render:mesh3d',
          data: { mesh: 'asset:shared-other', notes: 'asset:shared' },
        },
        {
          id: 'component:script',
          type: 'core:script',
          data: { mesh: 'asset:shared' },
        },
      ],
    },
  ],
};
put('worlds/a.json', document);
put('prefabs/a.json', { ...document, id: 'prefab:first' });
writeFileSync(join(root, 'scripts/a.ts'), 'const unused = "asset:shared";');
const before = readFileSync(join(root, 'worlds/a.json'));
const query = () =>
  queryModelResourceReferences(root, { resourceId: 'asset:shared' });
const result = query();
assert.equal(result.complete, true);
assert.equal(result.references.length, 2);
assert.deepEqual(
  result.references.map((item) => item.documentPath),
  ['prefabs/a.json', 'worlds/a.json'],
);
assert(
  result.references.every(
    (item) =>
      !item.objectEnabled &&
      !item.componentEnabled &&
      item.componentId === 'component:shared' &&
      /^[a-f0-9]{64}$/.test(item.sourceHash),
  ),
);
assert.deepEqual(query(), result);
assert.deepEqual(readFileSync(join(root, 'worlds/a.json')), before);
assert.equal(
  queryModelResourceReferences(root, { resourceId: 'asset:missing' }).references
    .length,
  0,
);
assert.throws(
  () => queryModelResourceReferences(root, { resourceId: '../asset' }),
  /stable/,
);
const owner = document.objects[0]!;
const qualifiedPath = 'worlds/qualified.json';
put(qualifiedPath, {
  ...document,
  objects: [...document.objects, { ...owner, id: 'object:second' }],
});
const qualified = query();
assert.equal(qualified.complete, true);
assert.deepEqual(
  qualified.references.filter(r => r.documentPath === qualifiedPath).map(r => r.objectId).sort(),
  [owner.id, 'object:second'].sort(),
);
put(qualifiedPath, {
  ...document,
  objects: [{ ...owner, components: [...owner.components, ...owner.components] }],
});
const ambiguous = query();
assert.equal(ambiguous.complete, false);
assert(ambiguous.diagnostics.some(d => d.path === qualifiedPath && d.message.includes('duplicate component')));
assert(!ambiguous.references.some(r => r.documentPath === qualifiedPath));
unlinkSync(join(root, qualifiedPath));
put('worlds/duplicate.json', {
  ...document,
  objects: [...document.objects, ...document.objects],
});
let invalid = query();
assert.equal(invalid.complete, false);
assert.equal(
  invalid.references.length,
  2,
  'Ambiguous documents yield no actionable partial references.',
);
assert(
  invalid.diagnostics.some((item) => item.path === 'worlds/duplicate.json'),
);
writeFileSync(join(root, 'worlds/broken.json'), '{');
invalid = query();
assert(invalid.diagnostics.some((item) => item.path === 'worlds/broken.json'));
const outside = mkdtempSync(join(tmpdir(), 'forgepilot-model-refs-outside-'));
writeFileSync(join(outside, 'external.json'), JSON.stringify(document));
symlinkSync(
  outside,
  join(root, 'worlds/linked'),
  process.platform === 'win32' ? 'junction' : 'dir',
);
invalid = query();
assert(
  invalid.diagnostics.some(
    (item) =>
      item.code === 'MODEL_REFERENCE_PATH' && item.path === 'worlds/linked',
  ),
);
assert(
  !invalid.references.some((item) => item.documentPath.includes('linked')),
);
put('project.aigame.json', { paths: { scenes: 'absent' } });
assert.equal(
  query().complete,
  false,
  'Missing scene directory is not an empty complete scan.',
);
put('project.aigame.json', { paths: { scenes: 'worlds' } });
writeFileSync(
  join(root, 'worlds/oversize.json'),
  Buffer.alloc(8 * 1024 * 1024 + 1),
);
assert(
  query().diagnostics.some(
    (item) =>
      item.path === 'worlds/oversize.json' && item.message.includes('budget'),
  ),
);
for (let index = 0; index < 513; index++)
  put(`worlds/budget-${index}.json`, {
    ...document,
    id: `scene:budget-${index}`,
    objects: [],
  });
const exhausted = query();
assert.equal(exhausted.complete, false);
assert(
  exhausted.diagnostics.some((item) => item.code === 'MODEL_REFERENCE_BUDGET'),
);
console.log(
  'PASS exact stable mesh references, configured scene path, document-qualified identities, disabled references, read-only determinism, metadata exclusion, malformed/ambiguous documents and link/missing-directory diagnostics.',
);
