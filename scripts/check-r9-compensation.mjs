import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';

const output = mkdtempSync(resolve('artifacts/r9-compensation-'));
mkdirSync(join(output, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const checks = [];
for (const mode of ['unrelated-B', 'same-file-B', 'inactive-A']) {
  manager.closeProject();
  const { root } = manager.createProject({
    parentDirectory: join(output, 'projects'),
    directoryName: mode,
    name: mode,
    preset: 'empty-3d',
    initializeGit: false,
  });
  writeFileSync(join(root, 'review.txt'), 'initial');
  const options = {
    projectRoot: root,
    kernelCliPath: resolve('target/debug/kernelctl.exe'),
  };
  let registry = new StudioCommandRegistry(options);
  const other = new StudioCommandRegistry(options);
  const historyPath = join(root, '.aigame/local/workspace-history.json');
  if (mode === 'same-file-B') {
    const changes = new StudioChangeSetService({ ...options, registry });
    const proposal = await changes.propose({
      summary: 'A',
      operations: [
        {
          command: 'project.file.write',
          input: {
            path: 'review.txt',
            content: 'A',
            baseHash: createHash('sha256').update('initial').digest('hex'),
          },
        },
      ],
    });
    changes.approve(proposal.id);
    const original = registry.applyApprovedFiles.bind(registry);
    let id;
    registry.applyApprovedFiles = (...args) => {
      id = original(...args);
      other.applyApprovedFiles('B', [
        { path: 'review.txt', content: Buffer.from('B') },
      ]);
      return id;
    };
    assert.throws(() => changes.apply(proposal.id), {
      code: 'CHANGESET_APPLY_DIVERGED',
    });
    registry.dispose();
    registry = new StudioCommandRegistry(options);
    const reopened = new StudioChangeSetService({ ...options, registry });
    const state = reopened.read(proposal.id);
    assert.equal(state.status, 'failed');
    assert.equal(state.transactionId, id);
    assert.equal(state.compensation.status, 'conflict');
    const beforeRetry = readFileSync(historyPath);
    assert.throws(() => reopened.rollback(proposal.id));
    assert.deepEqual(readFileSync(historyPath), beforeRetry);
    assert.equal(readFileSync(join(root, 'review.txt'), 'utf8'), 'B');
    assert.equal(JSON.parse(beforeRetry).entries.length, 2);
  } else {
    const id = registry.applyApprovedFiles('A', [
      { path: 'review.txt', content: Buffer.from('A') },
    ]);
    if (mode === 'inactive-A') {
      registry.execute('history.undo');
      const history = readFileSync(historyPath);
      assert.throws(() => registry.compensateTransaction(id), {
        code: 'WORKSPACE_TRANSACTION_NOT_ACTIVE',
      });
      assert.deepEqual(readFileSync(historyPath), history);
    } else {
      const b = other.applyApprovedFiles('B', [
        { path: 'unrelated.txt', content: Buffer.from('B') },
      ]);
      registry.dispose();
      registry = new StudioCommandRegistry(options);
      const inverse = registry.compensateTransaction(id);
      const history = JSON.parse(readFileSync(historyPath, 'utf8'));
      assert.deepEqual(
        history.entries.map((entry) => entry.id),
        [id, b, inverse],
      );
      assert.equal(history.cursor, 3);
      assert.equal(readFileSync(join(root, 'review.txt'), 'utf8'), 'initial');
      assert.equal(readFileSync(join(root, 'unrelated.txt'), 'utf8'), 'B');
      registry.execute('history.undo');
      assert.equal(readFileSync(join(root, 'review.txt'), 'utf8'), 'A');
      registry.execute('history.redo');
      assert.equal(readFileSync(join(root, 'review.txt'), 'utf8'), 'initial');
      assert.equal(readFileSync(join(root, 'unrelated.txt'), 'utf8'), 'B');
    }
  }
  registry.dispose();
  other.dispose();
  checks.push({ mode, passed: true });
}
manager.closeProject();
const sources = Object.fromEntries(
  [
    'scripts/check-r9-compensation.mjs',
    'studio/workspace/studio-command-registry.ts',
    'studio/workspace/changesets/index.ts',
  ].map((path) => [
    path,
    createHash('sha256').update(readFileSync(path)).digest('hex'),
  ]),
);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      node: process.version,
      platform: process.platform,
      sources,
      checks,
      passed: true,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ output, checks, passed: true }, null, 2));
