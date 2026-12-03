import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';

const base = resolve(process.argv[2] ?? 'artifacts/workspace-save-read-isolation');
fs.mkdirSync(base, { recursive: true });
const out = fs.mkdtempSync(join(base, 'run-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(out, 'settings'),
  engineVersion: 'test',
});
const paths = ['docs/review-alpha.md', 'docs/review-beta.md'];
const before = 'arch-review-state-before-unique';
const after = 'arch-review-state-after-unique';
const results = [];

function open(root) {
  return new StudioCommandRegistry({
    projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe'),
  });
}

function view(reader) {
  const search = (query) =>
    reader.execute('project.search', { query }).data.map((hit) => hit.path).sort();
  return {
    text: paths.map((path) => reader.readText(path).source),
    beforeHits: search(before),
    afterHits: search(after),
  };
}

function expectedView(value) {
  return {
    text: [value, value],
    beforeHits: value === before ? paths : [],
    afterHits: value === after ? paths : [],
  };
}

async function captureError(action) {
  try {
    await action();
    return null;
  } catch (error) {
    return { code: error.code, message: error.message, details: error.details };
  }
}

async function withSecondWriteFailure(root, persistent, action) {
  const targets = new Set(paths.map((path) => join(root, path)));
  const rename = fs.renameSync;
  const attempts = [];
  fs.renameSync = function (source, destination, ...options) {
    if (targets.has(destination)) {
      attempts.push(destination);
      if (attempts.length === 2 || (persistent && attempts.length > 2)) {
        throw Object.assign(new Error('simulated disk full during source replacement'), { code: 'ENOSPC' });
      }
    }
    return rename(source, destination, ...options);
  };
  syncBuiltinESMExports();
  try {
    await action();
    assert.deepEqual(attempts.slice(0, 2).sort(), [...targets].sort());
  } finally {
    fs.renameSync = rename;
    syncBuiltinESMExports();
  }
}

async function run(name, scenario) {
  const { root } = manager.createProject({
    parentDirectory: out, directoryName: name, name,
    preset: 'empty-2d', initializeGit: false,
  });
  manager.closeProject();
  for (const path of paths) fs.writeFileSync(join(root, path), before);
  const writer = open(root);
  const reader = open(root);
  const historyPath = join(root, '.aigame/local/workspace-history.json');
  function history() {
    const saved = fs.existsSync(historyPath)
      ? JSON.parse(fs.readFileSync(historyPath, 'utf8')) : { cursor: 0, entries: [] };
    return { cursor: saved.cursor, entries: saved.entries.length };
  }
  const replace = () => writer.execute('project.replace', { query: before, replacement: after });
  const observations = {};
  try {
    assert.deepEqual(view(reader), expectedView(before));
    await scenario({ root, writer, reader, replace, history, observations });
    results.push({ name, status: 'PASS', observations });
  } catch (error) {
    results.push({ name, status: 'FAIL', observations, error: error.stack });
  } finally {
    reader.dispose();
    writer.dispose();
  }
}

for (const operation of ['project.replace', 'history.undo', 'history.redo']) {
  await run(operation.replace('.', '-'), async ({ root, writer, reader, replace, history, observations }) => {
    if (operation !== 'project.replace') replace();
    if (operation === 'history.redo') writer.execute('history.undo', {});
    const initial = operation === 'history.undo' ? after : before;
    const command = operation === 'project.replace' ? replace : () => writer.execute(operation, {});
    const initialHistory = history();
    await withSecondWriteFailure(root, false, async () => {
      observations.failure = await captureError(command);
    });
    assert.equal(observations.failure?.code, 'ENOSPC');
    observations.writer = view(writer);
    observations.reader = view(reader);
    observations.history = history();
    assert.deepEqual(observations.writer, expectedView(initial));
    assert.deepEqual(observations.reader, expectedView(initial));
    assert.deepEqual(observations.history, initialHistory);
    const retry = command();
    if (operation === 'project.replace') assert.equal(retry.data.replacements, 2);
    const expected = expectedView(initial === before ? after : before);
    observations.afterRetry = view(reader);
    assert.deepEqual(observations.afterRetry, expected);
    assert.deepEqual(history(), { entries: 1, cursor: operation === 'history.undo' ? 0 : 1 });
    const reopened = open(root);
    try { assert.deepEqual(view(reopened), expected); } finally { reopened.dispose(); }
  });
}

await run('failed-rollback', async ({ root, writer, reader, replace, history, observations }) => {
  const journal = join(root, '.aigame/local/pending-workspace-transaction.json');
  const build = new StudioGameBuildService({
    projectRoot: root,
    runtimeExecutablePath: resolve('target/debug', process.platform === 'win32' ? 'ai-game-player.exe' : 'ai-game-player'),
    uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'),
    engineVersion: 'test',
  });
  await withSecondWriteFailure(root, true, async () => {
    observations.failure = await captureError(replace);
    assert(observations.failure);
    observations.pending = JSON.parse(fs.readFileSync(journal, 'utf8')).phase;
    assert.equal(observations.pending, 'prepared');
    const reads = [
      ['writerText', () => writer.readText(paths[0])],
      ['readerDocument', () => reader.readDocumentText(paths[0])],
      ['readerSearch', () => reader.execute('project.search', { query: after })],
      ['readerSnapshot', () => reader.querySnapshot()],
      ['build', () => build.execute('build.native', { profile: 'release' })],
      ['reopenedDocument', async () => {
        const reopened = open(root);
        try { await reopened.readDocumentText(paths[0]); } finally { reopened.dispose(); }
      }],
    ];
    observations.blocked = {};
    for (const [name, read] of reads) observations.blocked[name] = await captureError(read);
    assert.equal(observations.failure.details?.write?.code, 'ENOSPC');
    assert.equal(observations.failure.details?.recovery?.code, 'ENOSPC');
    for (const [name, failure] of Object.entries(observations.blocked)) {
      assert(failure, name + ' returned data while rollback was blocked');
      assert(['ENOSPC', 'WORKSPACE_RECOVERY_REQUIRED'].includes(failure.code), name + ': ' + failure.message);
    }
    assert(fs.existsSync(journal));
    assert.deepEqual(history(), { entries: 0, cursor: 0 });
  });
  assert.equal(replace().data.replacements, 2);
  observations.afterRetry = view(reader);
  assert.deepEqual(observations.afterRetry, expectedView(after));
  assert.deepEqual(history(), { entries: 1, cursor: 1 });
  assert(!fs.existsSync(journal));
});

const pass = results.every(({ status }) => status === 'PASS');
const report = join(out, 'result.json');
fs.writeFileSync(report, JSON.stringify({ status: pass ? 'PASS' : 'FAIL', results }, null, 2) + '\n');
console.log(report);
if (!pass) process.exitCode = 1;
