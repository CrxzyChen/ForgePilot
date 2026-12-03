import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  statSync,
  utimesSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { prepareNativeProjectDefinition, prepareNativeSessionDefinition } from '../studio/compiler/native-project-loader.ts';
import { prepareNativeResources, NATIVE_RESOURCE_LIMITS } from '../studio/compiler/native-resource-catalog.ts';
import { prepareNativePlayerPackage } from '../studio/workspace/player-build-service.ts';

const base = resolve('artifacts/r10-native-resource-catalog-v2');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const tracked = [
  'scripts/check-r10-native-resource-catalog.ts',
  'studio/compiler/native-resource-catalog.ts',
  'studio/compiler/native-project-loader.ts',
  'studio/workspace/player-build-service.ts',
  'docs/testing/R10-NATIVE-RESOURCE-CATALOG-v2.json',
];
const hash = (bytes: string | Buffer) =>
  createHash('sha256').update(bytes).digest('hex');
const hashes = Object.fromEntries(
  tracked.map((p) => [p, hash(readFileSync(p))]),
);
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'studio'),
  engineVersion: 'test',
});
const { root } = manager.createProject({
  parentDirectory: output,
  directoryName: 'project',
  name: 'Resource catalog',
  preset: 'empty-2d',
  initializeGit: false,
});
const put = (p: string, value: unknown) =>
  writeFileSync(join(root, p), JSON.stringify(value));
const manifest = JSON.parse(
  readFileSync(join(root, 'scripts/runtime.json'), 'utf8'),
);
Object.assign(manifest, {
  version: 'game-project/7',
  prefabs: [],
  resource_catalog: 'assets/native-resources.json',
});
put('scripts/runtime.json', manifest);
const bytes = 'v -0.5 -0.5 0\nv 0.5 -0.5 0\nv 0 0.5 0\nf 1 2 3\n';
writeFileSync(join(root, 'assets/mesh.obj'), bytes);
const resource = {
  id: 'fixture:mesh',
  kind: 'mesh',
  projectPath: 'assets/mesh.obj',
  sourceHash: hash(bytes),
};
const catalog = { version: 'native-resource-catalog/1', resources: [resource] };
put('assets/native-resources.json', catalog);
const first = prepareNativeSessionDefinition(root);
assert.deepEqual(first.resources, [resource]);
assert(Object.isFrozen(first.resources[0]));
assert.equal(prepareNativeSessionDefinition(root), first);
assert(!JSON.stringify(first.command).includes('assets/mesh.obj'));
const detached = prepareNativeProjectDefinition(root);
assert.notEqual(detached.resources, first.resources);
const packaged = prepareNativePlayerPackage(
  root,
  { id: 'fixture:project', name: 'fixture', version: '1' },
  manifest.scene,
  'test',
);
assert.deepEqual(packaged.resources, first.resources);
assert.equal(packaged.payload.runtime.native.version, 'native-player/3');
assert.deepEqual(packaged.reachability.assets, ['assets/mesh.obj']);
put('assets/native-resources.json', {
  ...catalog,
  resources: [
    resource,
    { ...resource, id: 'fixture:missing', projectPath: 'assets/missing.obj' },
  ],
});
assert.throws(() => prepareNativeSessionDefinition(root));
put('assets/native-resources.json', catalog);
const oldStat = statSync(join(root, 'assets/mesh.obj'));
const changed = bytes.replace('0.5', '0.8');
writeFileSync(join(root, 'assets/mesh.obj'), changed);
utimesSync(join(root, 'assets/mesh.obj'), oldStat.atime, oldStat.mtime);
assert.throws(() => prepareNativeSessionDefinition(root), {
  code: 'NATIVE_RESOURCE_HASH_MISMATCH',
});
resource.sourceHash = hash(changed);
put('assets/native-resources.json', catalog);
const next = prepareNativeSessionDefinition(root);
assert.notEqual(next.command.project_revision, first.command.project_revision);
assert.equal(first.resources[0]!.sourceHash, hash(bytes));
assert.equal(next.resources[0]!.sourceHash, hash(changed));
assert.equal(prepareNativeSessionDefinition(root), next);
const admission = (value: unknown, version = 'game-project/7') =>
  prepareNativeResources(
    'catalog.json',
    version,
    () => JSON.stringify(value),
    () => ({ hash: resource.sourceHash, bytes: changed.length }),
  );
assert.throws(() => admission(catalog, 'game-project/6'), {
  code: 'NATIVE_RESOURCE_VERSION',
});
for (const entry of [
  { ...resource, projectPath: '../mesh.obj' },
  { ...resource, sourceHash: 'bad' },
  { ...resource, kind: 'image' },
  { ...resource, extra: true },
])
  assert.throws(() => admission({ ...catalog, resources: [entry] }), {
    code: 'NATIVE_RESOURCE_ENTRY',
  });
assert.throws(
  () => admission({ ...catalog, resources: [resource, resource] }),
  { code: 'NATIVE_RESOURCE_ENTRY' },
);
assert.throws(
  () =>
    admission({
      ...catalog,
      resources: Array.from(
        { length: NATIVE_RESOURCE_LIMITS.entries + 1 },
        () => resource,
      ),
    }),
  { code: 'NATIVE_RESOURCE_CATALOG' },
);
// Aggregate admission passes a decreasing read budget; reader enforces it before reading bytes.
const budgets: number[] = [];
const many = Array.from({ length: 5 }, (_, i) => ({
  ...resource,
  id: `fixture:m${i}`,
  projectPath: `assets/m${i}.obj`,
}));
assert.throws(
  () =>
    prepareNativeResources(
      'catalog.json',
      'game-project/7',
      () => JSON.stringify({ ...catalog, resources: many }),
      (_, limit) => {
        budgets.push(limit);
        if (limit < NATIVE_RESOURCE_LIMITS.fileBytes)
          throw Error('budget reached');
        return {
          hash: resource.sourceHash,
          bytes: NATIVE_RESOURCE_LIMITS.fileBytes,
        };
      },
    ),
  /budget reached/u,
);
assert.deepEqual(budgets, [67108864, 67108864, 67108864, 67108864, 0]);
for (const p of tracked) assert.equal(hash(readFileSync(p)), hashes[p]);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      qualification: 'NOT_RUN',
      hashes,
      hashesVerified: true,
      firstRevision: first.command.project_revision,
      nextRevision: next.command.project_revision,
      budgets,
      scope:
        'catalog admission and real project definition cache, not presentation/async/full lifecycle',
    },
    null,
    2,
  ),
);
console.log(`PASS native resource catalog ${output}`);
