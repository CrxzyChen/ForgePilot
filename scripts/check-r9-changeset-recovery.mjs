import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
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
import { changeTransactionIdentity } from '../studio/workspace/workspace-transaction-receipts.ts';

const output = mkdtempSync(resolve('artifacts/r9-changeset-recovery-'));
mkdirSync(join(output, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const registryUrl = pathToFileURL(
  resolve('studio/workspace/studio-command-registry.ts'),
).href;
const changesUrl = pathToFileURL(
  resolve('studio/workspace/changesets/index.ts'),
).href;
const hash = (text) => createHash('sha256').update(text).digest('hex');
const checks = [];
for (const action of ['apply', 'rollback']) {
  for (const boundary of [
    'first-file',
    'applied-journal',
    'receipt',
    'after-commit',
  ]) {
    manager.closeProject();
    const { root } = manager.createProject({
      parentDirectory: join(output, 'projects'),
      directoryName: `${action}-${boundary}`,
      name: 'R9 recovery',
      preset: 'empty-3d',
      initializeGit: false,
    });
    const options = {
      projectRoot: root,
      kernelCliPath: resolve('target/debug/kernelctl.exe'),
    };
    let registry = new StudioCommandRegistry(options);
    let changes = new StudioChangeSetService({ ...options, registry });
    const paths = ['first.txt', 'second.txt'];
    paths.forEach((path) => writeFileSync(join(root, path), 'initial'));
    const proposal = await changes.propose({
      summary: 'A',
      operations: paths.map((path) => ({
        command: 'project.file.write',
        input: { path, content: 'A', baseHash: hash('initial') },
      })),
    });
    const approved = changes.approve(proposal.id);
    if (action === 'rollback') changes.apply(proposal.id);
    registry.dispose();
    const journal = join(
      root,
      '.aigame/local/pending-workspace-transaction.json',
    );
    const identity = changeTransactionIdentity(
      proposal.id,
      approved.approval.contentHash,
      action,
    );
    const receiptPath = join(
      root,
      '.aigame/local/transaction-receipts',
      `${identity.id}.json`,
    );
    const script = `import fs from 'node:fs';import {syncBuiltinESMExports} from 'node:module';import {StudioCommandRegistry} from ${JSON.stringify(registryUrl)};import {StudioChangeSetService} from ${JSON.stringify(changesUrl)};
      const rename=fs.renameSync;fs.renameSync=function(from,to,...args){const result=rename(from,to,...args);const stop=${JSON.stringify(boundary)};if((stop==='first-file'&&to===${JSON.stringify(join(root, paths[0]))})||(stop==='applied-journal'&&to===${JSON.stringify(journal)}&&JSON.parse(fs.readFileSync(to,'utf8')).phase==='applied')||(stop==='receipt'&&to===${JSON.stringify(receiptPath)}))process.exit(77);return result};syncBuiltinESMExports();
      const registry=new StudioCommandRegistry(${JSON.stringify(options)});const changes=new StudioChangeSetService({...${JSON.stringify(options)},registry});const original=registry.applyApprovedFiles.bind(registry);registry.applyApprovedFiles=(...args)=>{const result=original(...args);if(${JSON.stringify(boundary)}==='after-commit')process.exit(77);return result};changes[${JSON.stringify(action)}](${JSON.stringify(proposal.id)});process.exit(2);`;
    const child = spawnSync(
      process.execPath,
      ['--input-type=module', '-e', script],
      { encoding: 'utf8', windowsHide: true, timeout: 20000 },
    );
    assert.equal(child.status, 77, child.stderr);
    registry = new StudioCommandRegistry(options);
    changes = new StudioChangeSetService({ ...options, registry });
    const historyBranched = action === 'apply' && boundary === 'after-commit';
    if (historyBranched) {
      registry.execute('history.undo');
      registry.applyApprovedFiles('B replaces redo branch', [
        ...paths.map((path) => ({ path, content: Buffer.from('A') })),
        { path: 'unrelated.txt', content: Buffer.from('B') },
      ]);
      const branched = JSON.parse(
        readFileSync(
          join(root, '.aigame/local/workspace-history.json'),
          'utf8',
        ),
      );
      assert(!branched.entries.some((entry) => entry.id === identity.id));
    }
    const committed = boundary !== 'first-file';
    const expectedStatus =
      action === 'apply'
        ? committed
          ? 'applied'
          : 'approved'
        : committed
          ? 'rolledBack'
          : 'applied';
    assert.deepEqual(changes.listStatuses(), [
      { id: proposal.id, status: expectedStatus },
    ]);
    assert.equal(changes.read(proposal.id).status, expectedStatus);
    const expectedBytes =
      action === 'apply'
        ? committed
          ? 'A'
          : 'initial'
        : committed
          ? 'initial'
          : 'A';
    paths.forEach((path) =>
      assert.equal(readFileSync(join(root, path), 'utf8'), expectedBytes),
    );
    assert.equal(existsSync(journal), false);
    assert.equal(existsSync(receiptPath), committed);
    if (!committed) changes[action](proposal.id);
    const historyPath = join(root, '.aigame/local/workspace-history.json');
    const history = readFileSync(historyPath);
    assert.throws(() => changes[action](proposal.id));
    assert.deepEqual(
      readFileSync(historyPath),
      history,
      'Retry cannot duplicate a committed transaction',
    );
    if (action === 'apply') {
      // Idempotent low-level replay is bound to exact approved bytes, even after a later edit.
      registry.applyApprovedFiles('B', [
        { path: 'unrelated.txt', content: Buffer.from('B') },
      ]);
      const beforeReplay = readFileSync(historyPath);
      assert.equal(
        registry.applyApprovedFiles(
          'retry A',
          paths.map((path) => ({ path, content: Buffer.from('A') })),
          undefined,
          undefined,
          identity,
        ),
        identity.id,
      );
      assert.deepEqual(readFileSync(historyPath), beforeReplay);
      assert.throws(
        () =>
          registry.applyApprovedFiles(
            'wrong replay',
            [{ path: paths[0], content: Buffer.from('wrong') }],
            undefined,
            undefined,
            identity,
          ),
        { code: 'WORKSPACE_TRANSACTION_REPLAY_MISMATCH' },
      );
      changes.rollback(proposal.id);
      assert.equal(readFileSync(join(root, 'unrelated.txt'), 'utf8'), 'B');
    }
    paths.forEach((path) =>
      assert.equal(readFileSync(join(root, path), 'utf8'), 'initial'),
    );
    registry.dispose();
    checks.push({
      action,
      boundary,
      historyBranched,
      childExit: child.status,
      passed: true,
    });
  }
}
manager.closeProject();
const sources = Object.fromEntries(
  [
    'scripts/check-r9-changeset-recovery.mjs',
    'studio/workspace/workspace-transaction-receipts.ts',
    'studio/workspace/studio-command-registry.ts',
    'studio/workspace/changesets/index.ts',
  ].map((path) => [path, hash(readFileSync(path))]),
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
