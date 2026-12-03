import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join, relative, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { SceneAuthoringService } from '../studio/workspace/scene-authoring-service.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { WorkspaceTransactions } from '../studio/workspace/transactions/index.ts';

const base = resolve(process.argv[2] ?? 'artifacts/scene-transaction-writes');
fs.mkdirSync(base, { recursive: true });
const out = fs.mkdtempSync(join(base, 'run-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'), storageDirectory: join(out, 'settings'), engineVersion: 'test',
});
const command = {
  scene: 'scenes/main.game.json', path: 'scenes/next.game.json', name: 'Next room',
  runtime: { version: 'native-scene-source/1', sceneId: 'room:next', manifest: 'scripts/next.json' },
};
const catalog = 'scripts/scenes.json';
const changed = [command.path, catalog, command.runtime.manifest];
const report = { platform: process.platform, node: process.version, cases: [], sources: {} };
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
for (const path of [
  'studio/workspace/transactions/index.ts', 'studio/workspace/history/index.ts',
  'studio/workspace/scene-runtime-sources.ts', 'studio/workspace/scene-runtime-authoring.ts',
  'studio/workspace/studio-command-registry.ts', 'scripts/check-scene-transaction-writes.mjs',
]) report.sources[path] = hash(fs.readFileSync(path));
const read = (root, path) => JSON.parse(fs.readFileSync(join(root, path), 'utf8'));
const put = (root, path, value) => fs.writeFileSync(join(root, path), JSON.stringify(value, null, 2) + '\n');
const open = (root) => new StudioCommandRegistry({ projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe') });

function seed(count) {
  const { root } = manager.createProject({
    parentDirectory: out, name: 'rooms-' + count, directoryName: 'rooms-' + count,
    preset: 'empty-2d', initializeGit: false,
  });
  manager.closeProject();
  const scene = read(root, command.scene), runtime = read(root, 'scripts/runtime.json');
  const scenes = { [scene.id]: { manifest: 'scripts/runtime.json' } };
  for (let i = 1; i < count; i++) {
    const id = 'room:existing' + i, manifest = 'scripts/r' + i + '.json', path = 'scenes/r' + i + '.game.json';
    scenes[id] = { manifest };
    put(root, manifest, { ...runtime, scene: path });
    put(root, path, { ...scene, id, name: 'Existing ' + i });
  }
  put(root, catalog, { version: 'native-scene-catalog/1', scenes });
  return root;
}

function observe(root, name, action, failOn) {
  const row = { name, replacements: [], deletions: [] };
  report.cases.push(row);
  const rename = fs.renameSync, remove = fs.rmSync;
  const local = (path) => relative(root, path).replaceAll('\\', '/');
  fs.renameSync = function (from, to, ...args) {
    if (!String(from).endsWith('.aigame-tmp')) return rename(from, to, ...args);
    const path = local(to);
    if (path === failOn) throw Object.assign(new Error('simulated full disk at ' + path), { code: 'ENOSPC' });
    rename(from, to, ...args);
    row.replacements.push(path);
  };
  fs.rmSync = function (target, ...args) {
    const path = local(target);
    const source = !path.startsWith('.aigame/') && !path.endsWith('.aigame-tmp') && fs.existsSync(target);
    remove(target, ...args);
    if (source) row.deletions.push(path);
  };
  syncBuiltinESMExports();
  const start = performance.now();
  try {
    action();
  } catch (error) {
    row.error = { code: error.code, message: error.message };
  } finally {
    row.elapsedMs = performance.now() - start;
    fs.renameSync = rename;
    fs.rmSync = remove;
    syncBuiltinESMExports();
  }
  return row;
}

function expect(row, replacements, deletions = [], code) {
  if (code) assert.equal(row.error?.code, code, row.name);
  else assert.equal(row.error, undefined, row.name);
  const ordered = (paths) => [...paths].sort((left, right) => left.localeCompare(right));
  assert.deepEqual(ordered(row.replacements), ordered(replacements), row.name);
  assert.deepEqual(ordered(row.deletions), ordered(deletions), row.name);
}

function check(count) {
  const root = seed(count), countScenes = () => Object.keys(read(root, catalog).scenes).length;
  const oldCatalog = fs.readFileSync(join(root, catalog));
  let registry = open(root);
  const audit = () => registry.execute('audit.list', {}).data;
  const duplicate = () => registry.execute('scene.duplicate', command);
  const absent = () => {
    assert.equal(fs.existsSync(join(root, command.path)), false);
    assert.equal(fs.existsSync(join(root, command.runtime.manifest)), false);
    assert.deepEqual(fs.readFileSync(join(root, catalog)), oldCatalog);
  };
  const guard = join(root, 'scripts/r1.json'), original = fs.readFileSync(guard);
  const external = Buffer.concat([original, Buffer.from(' ')]);
  try {
    if (count === 255) {
      const candidate = new SceneAuthoringService(root).mutate('scene.duplicate', command);
      const tx = new WorkspaceTransactions(root, () => {});
      fs.writeFileSync(guard, external);
      expect(observe(root, 'stale proposal', () => tx.commit(candidate.label, candidate.before, candidate.after)),
        [], [], 'WORKSPACE_BASE_CHANGED');
      assert.deepEqual(fs.readFileSync(guard), external);
      fs.writeFileSync(guard, original);
      absent();
      expect(observe(root, 'failed manifest rolls back copy and catalog', duplicate, command.runtime.manifest),
        [command.path, catalog, catalog], [command.path], 'ENOSPC');
      absent();
      assert.equal(audit().events.length, 0);
    }
    const copy = observe(root, 'copy from ' + count, duplicate);
    copy.catalogCount = countScenes();
    copy.historyCount = audit().events.length;
    if (count === 256) {
      expect(copy, [], [], 'NATIVE_SCENE_CATALOG');
      assert.equal(copy.catalogCount, 256);
      assert.equal(copy.historyCount, 0);
      absent();
      return;
    }
    expect(copy, changed);
    assert.equal(copy.catalogCount, count + 1);
    assert.equal(copy.historyCount, 1);
    assert.equal(read(root, command.runtime.manifest).scene, command.path);
    assert.equal(read(root, command.path).id, command.runtime.sceneId);
    assert.equal(read(root, catalog).scenes[command.runtime.sceneId].manifest, command.runtime.manifest);

    if (count === 255) {
      const saved = changed.map(path => hash(fs.readFileSync(join(root, path))));
      registry.dispose();
      registry = open(root);
      for (const operation of ['undo', 'redo']) {
        fs.writeFileSync(guard, external);
        const travel = () => registry.execute('history.' + operation);
        const prior = audit();
        expect(observe(root, 'conflicting ' + operation, travel), [], [], 'WORKSPACE_HISTORY_CONFLICT');
        assert.deepEqual(audit(), prior);
        assert.deepEqual(fs.readFileSync(guard), external);
        fs.writeFileSync(guard, original);
        const retry = observe(root, 'retry ' + operation, travel);
        if (operation === 'undo') {
          expect(retry, [catalog], [command.path, command.runtime.manifest]);
          absent();
        } else {
          expect(retry, changed);
          assert.deepEqual(changed.map(path => hash(fs.readFileSync(join(root, path)))), saved);
        }
      }
    }
  } finally {
    registry.dispose();
  }
}

try {
  for (const count of [8, 64, 255, 256]) check(count);
  report.status = 'PASS';
} catch (error) {
  report.status = 'FAIL';
  report.failure = error.stack;
  process.exitCode = 1;
} finally {
  put(out, 'observations.json', report);
  console.log(join(out, 'observations.json'), report.status, report.failure ?? '');
}
