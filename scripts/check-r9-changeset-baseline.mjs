import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';

const output = mkdtempSync(resolve('artifacts/r9-changeset-baseline-'));
mkdirSync(join(output, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const checks = [];
for (const mode of [
  'normal',
  'edit',
  'create',
  'delete',
  'noop',
  'noop-conflict',
]) {
  manager.closeProject();
  const { root } = manager.createProject({
    parentDirectory: join(output, 'projects'),
    directoryName: mode,
    name: 'R9 complete baseline',
    preset: 'empty-3d',
    initializeGit: false,
  });
  writeFileSync(join(root, 'review.txt'), 'initial');
  writeFileSync(join(root, 'dependency.txt'), 'dependency-v1');
  const options = {
    projectRoot: root,
    kernelCliPath: resolve('target/debug/kernelctl.exe'),
  };
  const registry = new StudioCommandRegistry(options);
  const changes = new StudioChangeSetService({ ...options, registry });
  const content = mode.startsWith('noop') ? 'initial' : 'approved';
  const proposal = await changes.propose({
    summary: mode,
    operations: [
      {
        command: 'project.file.write',
        input: {
          path: 'review.txt',
          content,
          baseHash: createHash('sha256').update('initial').digest('hex'),
        },
      },
    ],
  });
  changes.approve(proposal.id);
  const original = registry.applyApprovedFiles.bind(registry);
  const conflict = !['normal', 'noop'].includes(mode);
  let calls = 0;
  registry.applyApprovedFiles = (...args) => {
    calls++;
    if (conflict) {
      // A separate process commits after the service preflight and before lock acquisition.
      const path = mode === 'create' ? 'new-dependency.txt' : 'dependency.txt';
      const content = mode === 'delete' ? null : 'concurrent';
      const child = spawnSync(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          `import {StudioCommandRegistry} from ${JSON.stringify(pathToFileURL(resolve('studio/workspace/studio-command-registry.ts')).href)}; const r=new StudioCommandRegistry(${JSON.stringify(options)}); r.applyApprovedFiles('B dependency',[{path:${JSON.stringify(path)},content:${content === null ? 'null' : `Buffer.from(${JSON.stringify(content)})`}}]);r.dispose();`,
        ],
        { encoding: 'utf8', windowsHide: true, timeout: 15000 },
      );
      assert.equal(child.status, 0, child.stderr);
    }
    return original(...args);
  };
  if (conflict) {
    assert.throws(() => changes.apply(proposal.id), {
      code: 'CHANGESET_BASE_CHANGED',
    });
    assert.equal(readFileSync(join(root, 'review.txt'), 'utf8'), 'initial');
    const history = JSON.parse(
      readFileSync(join(root, '.aigame/local/workspace-history.json'), 'utf8'),
    );
    assert.equal(history.entries.length, 1);
    assert.equal(history.cursor, 1);
  } else {
    assert.equal(changes.apply(proposal.id).status, 'applied');
    assert.equal(readFileSync(join(root, 'review.txt'), 'utf8'), content);
  }
  assert.equal(calls, 1, 'No-op must also enter the lock');
  assert.equal(
    existsSync(join(root, '.aigame/local/pending-workspace-transaction.json')),
    false,
  );
  registry.dispose();
  checks.push({ mode, passed: true });
}
manager.closeProject();
const sources = Object.fromEntries(
  [
    'scripts/check-r9-changeset-baseline.mjs',
    'studio/workspace/workspace-fingerprint.ts',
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
