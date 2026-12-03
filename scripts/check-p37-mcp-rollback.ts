import type { StudioChangeSet } from '../studio/contracts/commands/changesets.ts';
import assert from 'node:assert/strict';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';

const projectRoot = join(
  mkdtempSync(join(tmpdir(), 'p37-mcp-rollback-')),
  'project',
);
cpSync(resolve('fixtures/authoring/tank-arena'), projectRoot, {
  recursive: true,
  filter: (source) =>
    !['.git', '.aigame', 'out', 'dist'].includes(
      source.split(/[\\/]/u).at(-1) ?? '',
    ),
});
const kernelCliPath = resolve('target/debug/kernelctl.exe');
const registry = new StudioCommandRegistry({ projectRoot, kernelCliPath });
const changes = new StudioChangeSetService({
  projectRoot,
  kernelCliPath,
  registry,
});
const call = (name: string, input: Record<string, unknown>) =>
  callImportMcp<StudioChangeSet>(projectRoot, name, input);
const owned = join(projectRoot, 'notes/rollback.txt');
const unrelated = join(projectRoot, 'unrelated.txt');
try {
  const forward = await changes.propose({
    summary: 'Owned test file',
    operations: [
      {
        command: 'project.file.create',
        input: { path: 'notes/rollback.txt', content: 'owned\n' },
      },
    ],
  });
  changes.approve(forward.id);
  changes.apply(forward.id);
  writeFileSync(unrelated, 'human work\n');
  const input = {
    id: forward.id,
    expectedProposalHash: forward.proposalHash,
    summary: 'Undo only owned file',
  };
  assert.throws(
    () =>
      call('change.propose_rollback', {
        ...input,
        expectedProposalHash: '0'.repeat(64),
      }),
    /CHANGESET_ROLLBACK_STALE/,
  );
  await assert.rejects(
    async () =>
      await changes.propose({
        summary: 'Bypass',
        operations: [{ command: 'change.rollback', input }],
      }),
    /不允许/,
  );
  const inverse = call('change.propose_rollback', input);
  assert.equal(inverse.status, 'awaitingApproval');
  assert.equal(readFileSync(owned, 'utf8'), 'owned\n');
  assert.throws(
    () => call('change.apply', { id: inverse.id }),
    /CHANGESET_APPROVAL_REQUIRED/,
  );
  changes.approve(inverse.id);
  writeFileSync(owned, 'new human edit\n');
  assert.throws(
    () => call('change.apply', { id: inverse.id }),
    /CHANGESET_BASE_CHANGED/,
  );
  assert.throws(
    () => call('change.propose_rollback', input),
    /CHANGESET_ROLLBACK_CONFLICT/,
  );
  assert.equal(readFileSync(owned, 'utf8'), 'new human edit\n');
  writeFileSync(owned, 'owned\n');
  assert.equal(call('change.apply', { id: inverse.id }).status, 'applied');
  assert(!existsSync(owned));
  assert.equal(readFileSync(unrelated, 'utf8'), 'human work\n');
  assert.throws(
    () => call('change.apply', { id: inverse.id }),
    /CHANGESET_APPROVAL_REQUIRED/,
  );
  const redoTarget = changes.read(inverse.id);
  const redo = call('change.propose_rollback', {
    id: inverse.id,
    expectedProposalHash: redoTarget.proposalHash,
    summary: 'Redo exact bytes',
  });
  changes.approve(redo.id);
  call('change.apply', { id: redo.id });
  assert.equal(readFileSync(owned, 'utf8'), 'owned\n');
  assert.equal(readFileSync(unrelated, 'utf8'), 'human work\n');
  const audit = readFileSync(join(projectRoot, '.aigame/audit.jsonl'), 'utf8');
  assert(audit.includes(inverse.id) && audit.includes(redo.id));
  console.log(
    JSON.stringify({
      gate: 'MCP exact inverse approval, conflict, unrelated preservation and redo',
      result: 'passed',
      projectRoot,
    }),
  );
} finally {
  registry.dispose();
}
