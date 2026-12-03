import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { prepareNativeProjectDefinition, prepareNativeSessionDefinition } from '../studio/compiler/native-project-loader.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';

const base = resolve('artifacts/r10-ui-catalog-v1');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')),
  root = join(out, 'project');
cpSync('fixtures/r10/native-project', root, { recursive: true });
cpSync('tests/fixtures/r10-ui-source/menu.ui.json', join(root, 'menu.ui.json'));
const hash = (bytes: string | Buffer) =>
  createHash('sha256').update(bytes).digest('hex');
const files = [
  ...nativeRuntimeEvidenceSources(),
  'scripts/check-r10-ui-catalog.ts',
  'docs/testing/R10-UI-CATALOG-v1.json',
];
const hashes = () =>
  Object.fromEntries(files.map((p) => [p, hash(readFileSync(p))]));
const before = hashes(),
  cases: string[] = [];
const manifestPath = join(root, 'scripts/runtime.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const catalogPath = join(root, 'ui-catalog.json');
const catalog = {
  version: 'native-ui-catalog/1',
  documents: [{ id: 'ui:menu', source: 'menu.ui.json' }],
};
const write = (path: string, value: unknown) =>
  writeFileSync(path, JSON.stringify(value));
const prepare = () => prepareNativeProjectDefinition(root);
let error: string | undefined;
try {
  assert.equal(prepare().ui, undefined);
  write(manifestPath, {
    ...manifest,
    ui: { version: 'native-ui-catalog/1', source: 'ui-catalog.json' },
  });
  write(catalogPath, catalog);
  const first = prepare();
  const cached = prepareNativeSessionDefinition(root);
  assert.equal(prepareNativeSessionDefinition(root), cached);
  assert(Object.isFrozen(cached.ui?.documents));
  assert.equal(
    first.ui?.documents[0]?.sha256,
    hash(readFileSync(join(root, 'menu.ui.json'))),
  );
  assert.equal(first.ui?.documents[0]?.id, 'ui:menu');
  assert(
    !Object.hasOwn(first.command, 'ui'),
    'Host catalog must not leak into native simulation protocol',
  );
  cases.push('ordinary-manifest-source-admission-and-content-identity');
  const source = JSON.parse(readFileSync(join(root, 'menu.ui.json'), 'utf8'));
  source.nodes[1].text = '新的中文标题';
  write(join(root, 'menu.ui.json'), source);
  const changed = prepare();
  const cachedChanged = prepareNativeSessionDefinition(root);
  assert.notEqual(cachedChanged, cached);
  assert.equal(
    cachedChanged.ui?.documents[0]?.sha256,
    changed.ui?.documents[0]?.sha256,
  );
  assert.notEqual(
    changed.command.project_revision,
    first.command.project_revision,
  );
  assert.notEqual(
    changed.ui?.documents[0]?.sha256,
    first.ui?.documents[0]?.sha256,
  );
  assert.equal(
    prepare().command.project_revision,
    changed.command.project_revision,
  );
  cases.push('document-content-changes-project-revision');
  cases.push('cached-definition-reused-then-invalidated-by-ui-source');
  for (const invalid of [
    { ...catalog, documents: [catalog.documents[0], catalog.documents[0]] },
    { ...catalog, documents: [{ id: 'ui:menu', source: '../menu.ui.json' }] },
    { ...catalog, version: 'native-ui-catalog/999' },
    { ...catalog, extra: true },
    {
      ...catalog,
      documents: Array.from({ length: 65 }, (_, i) => ({
        id: `ui:item${i}`,
        source: `item${i}.json`,
      })),
    },
  ]) {
    write(catalogPath, invalid);
    assert.throws(prepare, { code: 'NATIVE_UI_CATALOG_INVALID' });
  }
  write(catalogPath, catalog);
  writeFileSync(join(root, 'menu.ui.json'), Buffer.from([0xff]));
  assert.throws(prepare);
  write(join(root, 'menu.ui.json'), { version: 'other', nodes: [] });
  assert.throws(prepare, { code: 'NATIVE_UI_CATALOG_INVALID' });
  cases.push('invalid-catalog-traversal-duplicates-bounds-and-utf8-rejected');
  write(join(root, 'menu.ui.json'), source);
  write(manifestPath, {...manifest, ui:{version:'native-ui-catalog/3',source:'ui-catalog.json'}});
  const startup = {version:'native-ui-catalog/3',entry:'ui:menu',documents:[{...catalog.documents[0],bindings:[]}]};
  write(catalogPath, startup);
  assert.equal(prepare().ui?.entry, 'ui:menu');
  for (const entry of [null, '', 'ui:missing', 3]) {
    write(catalogPath, {...startup,entry});
    assert.throws(prepare, {code:'NATIVE_UI_CATALOG_INVALID'});
  }
  write(catalogPath, {version:startup.version,documents:startup.documents});
  assert.throws(prepare, {code:'NATIVE_UI_CATALOG_INVALID'});
  cases.push('version-three-requires-declared-startup-document');
  assert.deepEqual(hashes(), before);
} catch (e) {
  error = String(e instanceof Error ? e.stack : e);
}
writeFileSync(
  join(out, 'result.json'),
  JSON.stringify(
    {
      status: error ? 'FAIL' : 'PASS',
      error,
      cases,
      before,
      after: hashes(),
      kernelNodeValidation: 'NOT_RUN',
      guestSdk: false,
      player: false,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ status: error ? 'FAIL' : 'PASS', out, error }));
if (error) process.exitCode = 1;
