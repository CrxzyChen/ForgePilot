import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  statSync,
  utimesSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  StudioLanguageService,
  type ProjectReferenceIndex,
  type ProjectSymbol,
} from './studio-language-service.ts';
import {
  createProjectReferenceGraph,
  projectSymbolKey,
} from './project-reference-graph.ts';
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'c05-refs-'));
  for (const p of ['scenes', 'prefabs', 'scripts', 'capabilities'])
    mkdirSync(join(root, p));
  const write = (path: string, value: unknown) =>
    writeFileSync(join(root, path), JSON.stringify(value));
  const document = (id: string, script: string) => ({
    id,
    name: id,
    objects: [
      {
        id: 'game:actor',
        name: 'Actor',
        components: [
          { id: 'game:transform', type: 'core:transform3d', data: {} },
          { id: 'game:script', type: 'core:script', data: { path: script } },
        ],
      },
    ],
  });
  write('scenes/a.game.json', document('game:scene/a', 'scripts/a.ts'));
  write('prefabs/a.prefab.json', document('game:prefab/a', 'scripts/b.ts'));
  writeFileSync(join(root, 'scripts/a.ts'), 'export const value = 1;');
  writeFileSync(join(root, 'scripts/b.ts'), 'export const value = 2;');
  write('scripts/runtime.json', {
    modules: [{ id: 'game:module/a', source: 'scripts/a.ts' }],
    systems: [{ id: 'game:system/a', module: 'game:module/a' }],
  });
  return { root, write, service: new StudioLanguageService(root) };
}
void test('same semantic IDs in source scene and prefab remain separately addressable', () => {
  const f = fixture(),
    index = f.service.references();
  const actors = index.symbols.filter(
    (s) => s.kind === 'object' && s.id === 'game:actor',
  );
  assert.equal(actors.length, 2);
  assert.notEqual(actors[0]!.key, actors[1]!.key);
  for (const path of ['scenes/a.game.json', 'prefabs/a.prefab.json']) {
    const local = f.service.references({ id: 'game:actor', path });
    assert.equal(local.symbols.filter((s) => s.kind === 'object').length, 1);
    assert(
      local.symbols
        .filter((s) => s.kind === 'component')
        .every((s) => s.path === path),
    );
  }
});
void test('object closure preserves script module and system links without reaching another instance of a shared type', () => {
  const f = fixture(),
    index = f.service.references(),
    graph = createProjectReferenceGraph(index);
  const links = graph.objectLinks('scenes/a.game.json', 'game:actor');
  assert(links.some((s) => s.kind === 'script' && s.path === 'scripts/a.ts'));
  assert(links.some((s) => s.kind === 'module' && s.id === 'game:module/a'));
  assert(links.some((s) => s.kind === 'system' && s.id === 'game:system/a'));
  assert(
    !links.some(
      (s) =>
        s.kind === 'object' ||
        (s.kind === 'component' && s.path === 'prefabs/a.prefab.json') ||
        s.path === 'scripts/b.ts',
    ),
  );
  assert.deepEqual(
    graph.objectLinks('scenes/missing.game.json', 'game:actor'),
    [],
  );
});
void test('file and ID queries preserve source scope, missing filters return empty, full graph remains accessible', () => {
  const f = fixture();
  assert.equal(
    f.service
      .references({ id: 'game:actor' })
      .symbols.filter((s) => s.kind === 'object').length,
    2,
  );
  const file = f.service.references({ path: 'scenes/a.game.json' });
  assert(file.symbols.some((s) => s.kind === 'scene'));
  assert(
    !file.symbols.some(
      (s) => s.kind === 'object' && s.path !== 'scenes/a.game.json',
    ),
  );
  assert.deepEqual(f.service.references({ id: 'missing' }), {
    symbols: [],
    references: [],
  });
});
void test('unchanged-size and mtime edit invalidates cached identity and leaves prefab source intact', () => {
  const f = fixture();
  f.service.references();
  const file = join(f.root, 'scenes/a.game.json'),
    before = statSync(file);
  const source = readFileSync(file, 'utf8').replaceAll(
    'game:actor',
    'game:other',
  );
  writeFileSync(file, source);
  utimesSync(file, before.atime, before.mtime);
  const changed = f.service.references();
  assert(
    !changed.symbols.some(
      (s) =>
        s.kind === 'object' &&
        s.path === 'scenes/a.game.json' &&
        s.id === 'game:actor',
    ),
  );
  assert(
    changed.symbols.some(
      (s) =>
        s.kind === 'object' &&
        s.path === 'prefabs/a.prefab.json' &&
        s.id === 'game:actor',
    ),
  );
});
void test('large shared-type fanout and duplicated cyclic relations remain a local closure', () => {
  const path = 'scenes/a.game.json',
    symbols: ProjectSymbol[] = [],
    references: ProjectReferenceIndex['references'] = [];
  const symbol = (kind: ProjectSymbol['kind'], id: string) => {
    const key = projectSymbolKey(kind, id, path);
    symbols.push({ key, kind, id, path, label: id, line: 1, column: 1 });
    return key;
  };
  const type = symbol('component-type', 'core:transform3d');
  for (let i = 0; i < 6000; i++) {
    const object = symbol('object', `game:o${i}`),
      component = symbol('component', `game:c${i}`);
    references.push(
      { from: object, to: component, relation: 'contains' },
      { from: component, to: type, relation: 'instance-of' },
    );
  }
  const script = symbol('script', 'scripts/a.ts'),
    moduleKey = symbol('module', 'game:module/a');
  references.push(
    { from: moduleKey, to: script, relation: 'declares-source' },
    { from: moduleKey, to: script, relation: 'declares-source' },
  );
  const graph = createProjectReferenceGraph({ symbols, references });
  for (let i = 0; i < 100; i++)
    assert.equal(graph.objectLinks(path, 'game:o0').length, 2);
  assert.equal(graph.select({ id: 'scripts/a.ts' }).symbols.length, 2);
});
