import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { resolveNativePreviewResource } from '../../studio/compiler/native-preview-resource.ts';

const root = resolve(process.argv[2]!);
mkdirSync(join(root, 'scripts'), { recursive: true });
const files = new Map<string, Buffer>();
const reads = new Map<string, number>();
const put = (path: string, value: unknown) =>
  files.set(path, Buffer.from(JSON.stringify(value)));
const hash = 'a'.repeat(64);
const resource = {
  id: 'mesh:test',
  kind: 'mesh',
  sourceHash: hash,
  projectPath: 'assets/test.glb',
};
const manifest = (path?: string) => ({
  version: 'game-project/7',
  ...(path ? { resource_catalog: path } : {}),
});
const catalog = (resources: unknown[]) => ({
  version: 'native-resource-catalog/1',
  resources,
});
const lookup = () =>
  resolveNativePreviewResource(root, resource.id, hash, (path) => {
    reads.set(path, (reads.get(path) ?? 0) + 1);
    assert(files.has(path), `Unexpected read ${path}`);
    return files.get(path)!;
  });
put('scripts/runtime.json', manifest('scripts/entry-resources.json'));
put('scripts/entry-resources.json', catalog([resource]));
assert.equal(lookup().resource.sourceHash, hash);
assert.equal(reads.size, 2);
writeFileSync(join(root, 'scripts/scenes.json'), '{}'); // existence only; injected reader supplies bytes
put('scripts/scenes.json', {
  version: 'native-scene-catalog/1',
  scenes: {
    'scene:a': { manifest: 'scripts/a.json' },
    'scene:alias': { manifest: 'scripts/a.json' },
    'scene:z': { manifest: 'scripts/z.json' },
  },
});
put('scripts/a.json', manifest());
put('scripts/z.json', manifest('scripts/resources.json'));
put('scripts/resources.json', catalog([resource]));
for (const entries of [[], [{ ...resource, sourceHash: 'b'.repeat(64) }]]) {
  put('scripts/entry-resources.json', catalog(entries));
  reads.clear();
  const selected = lookup();
  assert.equal(selected.resource.sourceHash, hash);
  assert.deepEqual(
    selected.dependencies.map((d) => d.path),
    ['scripts/z.json', 'scripts/resources.json', 'scripts/scenes.json'],
  );
  assert.equal(reads.get('scripts/a.json'), 1);
  assert(selected.dependencies.every((d) => d.bytes instanceof Uint8Array));
}
put('scripts/resources.json', catalog([]));
assert.throws(lookup, /No declared scene/);
put('scripts/scenes.json', {
  version: 'native-scene-catalog/1',
  scenes: { 'scene:bad': { manifest: '../outside.json' } },
});
assert.throws(lookup);
put('scripts/scenes.json', { version: 'bad', scenes: {} });
assert.throws(lookup, /Invalid scene catalog/);
files.set('scripts/runtime.json', Buffer.alloc(1024 * 1024 + 1));
assert.throws(lookup, /metadata/);
put('scripts/runtime.json', manifest());
const scenes: Record<string, { manifest: string }> = {};
for (let i = 0; i < 65; i++) {
  const path = `scripts/p${String(i).padStart(2, '0')}.json`;
  scenes[`scene:p${i}`] = { manifest: path };
  files.set(
    path,
    Buffer.from(JSON.stringify(manifest()).padEnd(1024 * 1024, ' ')),
  );
}
put('scripts/scenes.json', {
  version: 'native-scene-catalog/1',
  scenes,
});
assert.throws(lookup, /metadata/);
console.log('PASS preview resolver identity, paths, deduplication and budgets');
