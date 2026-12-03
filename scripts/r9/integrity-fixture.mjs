import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { ProjectManager } from '../../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../../studio/workspace/changesets/index.ts';

const kernel = resolve('target/debug/kernelctl.exe');
const registryFor = (root) =>
  new StudioCommandRegistry({ projectRoot: root, kernelCliPath: kernel });
const serviceFor = (root, registry) =>
  new StudioChangeSetService({
    projectRoot: root,
    kernelCliPath: kernel,
    registry,
  });
const hash = (value) => createHash('sha256').update(value).digest('hex');
if (process.argv[2] === '--crash') {
  const root = process.argv[3],
    registry = registryFor(root),
    changes = serviceFor(root, registry);
  const original = registry.applyApprovedFiles.bind(registry);
  registry.applyApprovedFiles = (...args) => {
    original(...args);
    process.exit(77);
  };
  changes.apply(process.argv[4]);
  throw Error('Crash boundary not reached');
}
const output = mkdtempSync(resolve('artifacts/integrity-probe-'));
mkdirSync(join(output, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
function fixture(name) {
  manager.closeProject();
  const project = manager.createProject({
    parentDirectory: join(output, 'projects'),
    directoryName: name,
    name,
    preset: 'empty-3d',
    initializeGit: false,
  });
  const root = project.root;
  writeFileSync(join(root, 'review.txt'), 'initial');
  writeFileSync(join(root, 'dependency.txt'), 'dependency-v1');
  const registry = registryFor(root),
    changes = serviceFor(root, registry);
  return { root, registry, changes };
}
async function approved(f) {
  const proposed = await f.changes.propose({
    summary: 'Integrity review fixture',
    operations: [
      {
        command: 'project.file.write',
        input: {
          path: 'review.txt',
          content: 'approved-A',
          baseHash: hash('initial'),
        },
      },
    ],
  });
  return f.changes.approve(proposed.id);
}
function code(action) {
  try {
    action();
    return null;
  } catch (e) {
    return e.code ?? e.message;
  }
}
const results = [];
const checks = [];
function check(id, actual, expected) {
  checks.push({ id, actual, expected, passed: actual === expected });
}
{
  const f = fixture('undo-external');
  f.registry.execute('project.file.write', {
    path: 'review.txt',
    content: 'edit-A',
    baseHash: hash('initial'),
  });
  writeFileSync(join(f.root, 'review.txt'), 'external-newer');
  const error = code(() => f.registry.execute('history.undo'));
  const after = readFileSync(join(f.root, 'review.txt'), 'utf8');
  check('I01', Boolean(error) && after === 'external-newer', true);
  results.push({
    id: 'I01',
    scenario: 'ordinary text undo after external edit',
    error,
    after,
    externalEditLost: after !== 'external-newer',
  });
  f.registry.dispose();
}
{
  const f = fixture('approval-dependency');
  const c = await approved(f);
  const other = registryFor(f.root);
  const original = f.registry.applyApprovedFiles.bind(f.registry);
  f.registry.applyApprovedFiles = (...args) => {
    other.applyApprovedFiles(
      'Concurrent dependency update',
      [{ path: 'dependency.txt', content: Buffer.from('dependency-v2') }],
      { 'dependency.txt': hash('dependency-v1') },
    );
    original(...args);
  };
  let applied;
  const error = code(() => {
    applied = f.changes.apply(c.id);
  });
  check(
    'I02',
    Boolean(error) &&
      readFileSync(join(f.root, 'review.txt'), 'utf8') === 'initial',
    true,
  );
  results.push({
    id: 'I02',
    scenario: 'dependency changes between base validation and locked commit',
    error,
    status: applied?.status,
    target: readFileSync(join(f.root, 'review.txt'), 'utf8'),
    dependency: readFileSync(join(f.root, 'dependency.txt'), 'utf8'),
    method:
      'deterministic second-registry interleaving at public apply boundary; no monkeypatch of filesystem',
  });
  other.dispose();
  f.registry.dispose();
}
{
  const f = fixture('divergence-undo');
  const c = await approved(f);
  const other = registryFor(f.root);
  const original = f.registry.applyApprovedFiles.bind(f.registry);
  f.registry.applyApprovedFiles = (...args) => {
    const transactionId = original(...args);
    other.applyApprovedFiles(
      'Concurrent transaction B',
      [{ path: 'review.txt', content: Buffer.from('newer-B') }],
      { 'review.txt': hash('approved-A') },
    );
    return transactionId;
  };
  const error = code(() => f.changes.apply(c.id));
  const after = readFileSync(join(f.root, 'review.txt'), 'utf8');
  check('I03', Boolean(error) && after === 'newer-B', true);
  results.push({
    id: 'I03',
    scenario:
      'another transaction commits after A unlocks but before post-validation',
    error,
    after,
    newerBWasUndone: after !== 'newer-B',
    method:
      'deterministic second-registry interleaving at public apply boundary',
  });
  other.dispose();
  f.registry.dispose();
}
{
  const f = fixture('crash-status');
  const c = await approved(f);
  f.registry.dispose();
  const child = spawnSync(
    process.execPath,
    [fileURLToPath(import.meta.url), '--crash', f.root, c.id],
    { encoding: 'utf8', windowsHide: true, timeout: 15000 },
  );
  assert.equal(child.status, 77, child.stderr);
  const reopened = registryFor(f.root),
    changes = serviceFor(f.root, reopened);
  const after = readFileSync(join(f.root, 'review.txt'), 'utf8');
  const retry = code(() => changes.apply(c.id));
  const rollback = code(() => changes.rollback(c.id));

  const stored = changes.list().find((x) => x.id === c.id);
  check(
    'I04',
    after === 'approved-A' &&
      rollback === null &&
      readFileSync(join(f.root, 'review.txt'), 'utf8') === 'initial',
    true,
  );
  results.push({
    id: 'I04',
    scenario:
      'real process exit after file transaction, before ChangeSet status persistence',
    childExit: child.status,
    after,
    status: stored.status,
    retry,
    rollback,
  });
  reopened.dispose();
}
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      scope:
        'isolated projects; deterministic fault injection; passed means desired behavior',
      checks,
      results,
    },
    null,
    2,
  ),
);
manager.closeProject();
console.log(JSON.stringify({ output, checks, results }, null, 2));
