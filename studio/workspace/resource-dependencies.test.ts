import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { SceneAuthoringService } from './scene-authoring-service.ts';

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'studio-reference-query-'));
  function write(path: string, value: unknown) {
    mkdirSync(dirname(join(root, path)), {recursive: true});
    writeFileSync(join(root, path), typeof value === 'string' ? value : JSON.stringify(value));
  }
  const service = new SceneAuthoringService(root);
  return {root, write, query: (path: string) => service.dependencies(path)};
}

void test('direct referrers distinguish registered files, exact text links and catalog-only uses in a secondary scene', () => {
  const {root, write, query} = fixture();
  const wav = 'assets/进场.wav', spare = 'assets/spare.wav', unimported = '外置.wav';
  const manifest = 'assets/asset-manifest.json', entryCatalog = 'assets/entry.json';
  const secondary = 'chapters/side.json', sideCatalog = 'chapters/sounds.catalog';
  write(manifest, {assets: [{path: wav}, {path: spare, source: {originalName: unimported}}]});
  const catalog = (paths: string[]) => ({version: 'native-resource-catalog/2', resources: paths.map(projectPath => ({projectPath}))});
  write('scripts/runtime.json', {resource_catalog: entryCatalog});
  write('scripts/scenes.json', {version:'native-scene-catalog/1', scenes:{'chapter:two':{manifest:secondary}}});
  write(secondary, {resource_catalog: sideCatalog});
  write(entryCatalog, catalog([wav]));
  write(sideCatalog, catalog([wav, wav, unimported]));
  write('settings/audio.json', {direct: wav, similar: wav + '.bak', [spare]: 'label'});
  write('scripts/example.ts', 'export const cue = "' + wav + '";');
  write('scripts/game-sdk.d.ts', '// "' + wav + '"');
  write('out/bundle.json', {file: wav});
  write(wav, 'fixture');write(spare, 'fixture');write(unimported, 'fixture');
  const uses = [manifest, entryCatalog, sideCatalog, 'scripts/example.ts', 'settings/audio.json'].sort();
  assert.deepEqual(query(wav), {path: wav, references: [], referencedBy: uses});
  if (process.platform === 'win32') assert.deepEqual(query(wav.toUpperCase()).referencedBy, uses);
  assert.deepEqual(query(spare).referencedBy, [manifest]);
  assert.deepEqual(query(unimported).referencedBy, [sideCatalog]);
  assert.deepEqual(query(manifest).references, [wav,spare].sort());
  assert.deepEqual(query(sideCatalog), {path: sideCatalog, references: [wav,unimported].sort(), referencedBy: [secondary]});
  assert(query(secondary).references.includes(sideCatalog));
  write(sideCatalog, catalog([spare]));
  assert.deepEqual(query(spare).referencedBy, [manifest,sideCatalog].sort());
  renameSync(join(root,secondary), join(root,secondary+'.missing'));
  assert.deepEqual(query(spare).referencedBy, [manifest]);
  assert.deepEqual(query(wav).referencedBy, uses.filter(path => path !== sideCatalog));
});

void test('readable source references remain inspectable while another catalog needs repair', () => {
  const {write,query}=fixture();
  const wav='assets/cue.wav', catalog='assets/cues.json';
  write('scripts/runtime.json',{resource_catalog:catalog});
  write('scripts/scenes.json','{');
  write('scenes/main.game.json',{sound:wav});
  write(catalog,{version:'native-resource-catalog/2',resources:[{projectPath:wav}]});
  assert.deepEqual(query(wav).referencedBy,[catalog,'scenes/main.game.json']);
  write(catalog,'{"version":"native-resource-catalog/2", "resources":');
  assert.deepEqual(query(wav).referencedBy,['scenes/main.game.json']);
});
