import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  existsSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { StudioCommandRegistry } from './studio-command-registry.ts';
import { StudioChangeSetService } from './changesets/index.ts';
await test('reviewed rename preserves large binary bytes and rejects invalid model destinations', async () => {
  const root = mkdtempSync(resolve('artifacts/file-rename-'));
  cpSync(resolve('fixtures/authoring/tank-arena'), root, {
    recursive: true,
    filter: (p) =>
      !['.aigame', '.git', 'out'].includes(p.split(/[\\/]/u).at(-1) ?? ''),
  });
  const bytes = Buffer.alloc(5 * 1024 * 1024);
  for (let i = 0; i < bytes.length; i++) bytes[i] = i % 256;
  writeFileSync(join(root, 'assets/move.bin'), bytes);
  const registry = new StudioCommandRegistry({
    projectRoot: root,
    kernelCliPath: resolve('target/debug/kernelctl.exe'),
  });
  const changes = new StudioChangeSetService({
    projectRoot: root,
    registry,
    kernelCliPath: resolve('target/debug/kernelctl.exe'),
    defaultReviewProtocol: 'changeset-review/2',
  });
  try {
    const proposed = await changes.propose({
      summary: 'Move bounded binary fixture',
      operations: [
        {
          command: 'project.file.rename',
          input: { from: 'assets/move.bin', to: 'assets/moved.bin' },
        },
      ],
    });
    changes.approve(proposed.id);
    assert.equal(changes.apply(proposed.id).status, 'applied');
    assert(!existsSync(join(root, 'assets/move.bin')));
    assert.deepEqual(readFileSync(join(root, 'assets/moved.bin')), bytes);
    await assert.rejects(
      changes.propose({
        summary: 'Reject binary as model',
        operations: [
          {
            command: 'project.file.rename',
            input: {
              from: 'assets/moved.bin',
              to: 'models/invalid.model.json',
            },
          },
        ],
      }),
    );
    assert.deepEqual(readFileSync(join(root, 'assets/moved.bin')), bytes);
    assert(!existsSync(join(root, 'models/invalid.model.json')));
    const rollback = await changes.proposeRollback({
      summary: 'Restore exact binary fixture',
      id: proposed.id,
      expectedProposalHash: proposed.proposalHash,
    });
    changes.approve(rollback.id);
    assert.equal(changes.apply(rollback.id).status, 'applied');
    assert.deepEqual(readFileSync(join(root, 'assets/move.bin')), bytes);
    assert(!existsSync(join(root, 'assets/moved.bin')));
  } finally {
    registry.dispose();
  }
});
