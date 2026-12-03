import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { createChangeCommandContext } from '../studio/commands/host-contexts.ts';
import { changeCommands } from '../studio/commands/domains/changesets.ts';
const output = mkdtempSync(resolve('artifacts/change-file-review-'));
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(output, 'compute');
mkdirSync(join(output, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const { root } = manager.createProject({
  parentDirectory: join(output, 'projects'),
  directoryName: 'game',
  name: 'Review',
  preset: 'empty-3d',
  initializeGit: false,
});
const registry = new StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
});
const changes = new StudioChangeSetService({
  projectRoot: root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  registry,
});
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const before = '原始🙂'.repeat(70000),
  after = before + '最终变更';
writeFileSync(join(root, 'large.txt'), before);
try {
  const proposal = await changes.propose({
    summary: 'Large file review',
    operations: [
      {
        command: 'project.file.write',
        input: { path: 'large.txt', content: after, baseHash: hash(before) },
      },
    ],
  });
  assert.equal(proposal.files[0].afterText, null);
  const args = {
    id: proposal.id,
    proposalHash: proposal.proposalHash,
    path: 'large.txt',
    side: 'after' as const,
  };
  const context = createChangeCommandContext(changes);
  const page = await changeCommands.execute(
    'change.read_file',
    { ...args, limit: 13 },
    context,
  );
  assert.equal(page.text, after.slice(0, 13));
  assert.equal(page.nextOffset, 13);
  assert.equal(changes.read(proposal.id).status, 'awaitingApproval');
  assert.equal(readFileSync(join(root, 'large.txt'), 'utf8'), before);
  let reconstructed = '',
    offset = 0;
  do {
    const p = changes.readFile({ ...args, offset, limit: 32768 });
    reconstructed += p.text;
    if (p.nextOffset === null) break;
    offset = p.nextOffset;
  } while (offset < after.length);
  assert.equal(reconstructed, after);
  assert.equal(hash(reconstructed), proposal.files[0].afterHash);
  assert.equal(
    changes.readFile({ ...args, side: 'before', offset: before.length - 10 })
      .text,
    before.slice(-10),
  );
  assert.throws(() => changes.readFile({ ...args, proposalHash: 'wrong' }), {
    code: 'CHANGESET_REVIEW_STALE',
  });
  assert.throws(() => changes.readFile({ ...args, path: '../secret' }), {
    code: 'CHANGESET_REVIEW_FILE_NOT_FOUND',
  });
  assert.throws(
    () =>
      changeCommands.execute(
        'change.read_file',
        { ...args, limit: 32769 },
        context,
      ),
    { code: 'CHANGESET_ARGUMENT_INVALID' },
  );
  const second = await changes.propose({
    summary: 'Unavailable historical preview',
    operations: [
      {
        command: 'project.file.write',
        input: {
          path: 'large.txt',
          content: after + 'second',
          baseHash: hash(before),
        },
      },
    ],
  });
  writeFileSync(join(root, 'unrelated.txt'), 'base changed');
  assert.equal(
    changes.readFile({ ...args, limit: 13 }).text,
    after.slice(0, 13),
    'Captured hash-bound evidence survives source changes',
  );
  assert.throws(
    () =>
      changes.readFile({
        ...args,
        id: second.id,
        proposalHash: second.proposalHash,
      }),
    { code: 'CHANGESET_REVIEW_BASE_CHANGED' },
  );
  writeFileSync(
    join(
      root,
      '.aigame/local/changes/review-content',
      proposal.files[0].afterHash!,
    ),
    'corrupt',
  );
  assert.throws(() => changes.readFile(args), {
    code: 'CHANGESET_REVIEW_HASH_MISMATCH',
  });
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        passed: true,
        bytes: Buffer.byteLength(after),
        characters: after.length,
        proposal: proposal.id,
        sourceUnchanged: true,
        scope:
          'Large Unicode pagination, exact hashes, unchanged-base reconstruction, cached immutable evidence, stale/missing/corrupt rejection, no approval or IR write',
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ output, passed: true }));
} finally {
  registry.dispose();
  manager.closeProject();
}
