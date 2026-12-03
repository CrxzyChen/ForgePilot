import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { StudioFileDiff } from '../../studio/contracts/commands/changesets.ts';
import { NATIVE_HIERARCHY_TEST, NATIVE_3D_TEST, NATIVE_PREFAB_TEST, NATIVE_UI_TEST, NATIVE_ANIMATION_TEST, NATIVE_CAPABILITY_LIFECYCLE_TEST } from '../../studio/capabilities/installed-authoring-test-protocol.ts';
import type { runInstalledAuthoringTest } from '../../studio/capabilities/installed-authoring-test-host.ts';

/** Independently inspect receipts rather than accepting the worker's PASS label. */
export function verifyAuthoringResult(
  result: Awaited<ReturnType<typeof runInstalledAuthoringTest>>,
  recipe: string,
) {
  assert.equal(result.status, 'completed');
  assert.equal(result.recipe, recipe);
  const scenario = result.scenario;
  assert.equal(scenario.correctness, 'PASS');
  assert.equal(scenario.qualification, 'NOT_RUN');
  if (recipe === NATIVE_CAPABILITY_LIFECYCLE_TEST) {
    assert('recovery' in scenario);
    assert.equal(scenario.processes.length, 3);
    assert.equal(new Set(scenario.processes).size, 3);
    assert.deepEqual(scenario.reviewed.files, scenario.approved.files);
    assert.equal(scenario.applied.status, 'applied');
    assert.equal(
      scenario.applied.approval!.contentHash,
      scenario.approved.approval!.contentHash,
    );
    assert.equal(scenario.applied.proposalHash, scenario.reviewed.proposalHash);
    assert.equal(scenario.retry.code, 'CHANGESET_APPROVAL_REQUIRED');
    assert.equal(scenario.invalid.code, 'CAPABILITY_UNKNOWN');
    assert.equal(scenario.rolledBack.status, 'applied');
    assert.equal(
      scenario.rolledBack.proposalHash,
      scenario.inverse.proposalHash,
    );
    assert.equal(scenario.reviewed.files.length, 2);
    assert.equal(scenario.inverse.files.length, 2);
    for (const change of [scenario.reviewed, scenario.inverse]) {
      for (const file of change.files) {
        for (const side of ['before', 'after'] as const) {
          const text = file[`${side}Text`];
          assert.equal(
            file[`${side}Hash`],
            text === null
              ? null
              : createHash('sha256').update(text).digest('hex'),
          );
        }
      }
    }
    for (const file of scenario.inverse.files) {
      const forward: StudioFileDiff | undefined = scenario.reviewed.files.find(
        (f) => f.path === file.path,
      )!;
      assert(forward);
      assert.equal(file.beforeHash, forward.afterHash);
      assert.equal(file.afterHash, forward.beforeHash);
    }
    assert.deepEqual(scenario.recovery, {
      kind: 'injected-prepared-journal',
      files: 2,
      partialAfterImages: 1,
      restored: true,
      journalRemoved: true,
      idempotent: true,
    });
    assert.deepEqual(
      scenario.skills.map((skill) => skill.capability),
      ['core', '2d', '3d', 'ui'],
    );
    for (const capability of scenario.capabilities) {
      assert.equal(capability.contract?.implementation, 'partial');
      assert.equal(capability.admission?.declaration, 'INCOMPLETE');
    }
    return {
      operations: scenario.operations,
      skills: scenario.skills,
      recovery: scenario.recovery,
    };
  }
  if (recipe === NATIVE_ANIMATION_TEST) {
    assert('authored' in scenario);
    assert.equal(scenario.descriptor.type, 'animation:clock');
    assert.equal(scenario.descriptor.runtimeSupport?.state, 'available');
    assert.deepEqual(
      { ...scenario.authored, id: null },
      { ...scenario.human, id: null },
    );
    assert.equal(scenario.receipts.length, 2);
    assert.equal(scenario.transactionReceipts.length, 2);
    for (const receipt of scenario.transactionReceipts) {
      assert.deepEqual(receipt.reviewed.files, receipt.approved.files);
      assert.equal(receipt.applied.status, 'applied');
      assert.equal(
        receipt.applied.approval!.contentHash,
        receipt.approved.approval!.contentHash,
      );
      for (const file of receipt.approved.files)
        assert.equal(
          createHash('sha256').update(file.afterText!).digest('hex'),
          file.afterHash,
        );
    }
    assert.equal(scenario.processes.length, 3);
    assert.equal(new Set(scenario.processes).size, 3);
    assert.equal(scenario.checkpoints.length, 3);
    assert.deepEqual(scenario.checkpoints[0], scenario.checkpoints[1]);
    assert.deepEqual(scenario.checkpoints[0], scenario.checkpoints[2]);
    assert.deepEqual(scenario.restoredCheckpoints, scenario.checkpoints);
    // Only generated component ID is normalized, as in the frozen source fixture.
    return { ...scenario.authored, id: null };
  }
  if (recipe === NATIVE_UI_TEST) {
    assert('semanticReceipt' in scenario);
    const semantic = scenario.semanticReceipt;
    assert.equal(semantic.descriptor.type, 'ui:state');
    assert.equal(semantic.descriptor.runtimeSupport?.state, 'not-selected');
    assert.deepEqual(
      { ...semantic.aiComponent, id: null },
      { ...semantic.humanComponent, id: null },
    );
    assert.equal(scenario.operations.length, 5);
    const receipt = scenario.writeReceipt;
    assert.deepEqual(receipt.reviewed.files, receipt.approved.files);
    assert.equal(receipt.applied.status, 'applied');
    assert.equal(
      receipt.applied.approval!.contentHash,
      receipt.approved.approval!.contentHash,
    );
    for (const file of receipt.approved.files) {
      assert.equal(
        createHash('sha256').update(file.afterText!).digest('hex'),
        file.afterHash,
      );
      assert.equal(scenario.projectHashes[file.path], file.afterHash);
    }
    assert.equal(receipt.retry.code, 'CHANGESET_APPROVAL_REQUIRED');
    assert.equal(scenario.invalid.code, 'WORKSPACE_FILE_EXISTS');
    assert.equal(scenario.rejected.code, 'CHANGESET_BASE_CHANGED');
    assert.equal(scenario.processes.length, 3);
    assert.equal(new Set(scenario.processes).size, 3);
    assert.equal(scenario.checkpoints.length, 3);
    assert.deepEqual(scenario.checkpoints[1], scenario.checkpoints[0]);
    assert.deepEqual(scenario.checkpoints[2], scenario.checkpoints[0]);
    assert.deepEqual(
      scenario.uiStates,
      Array.from({ length: 3 }, () => [
        {
          node: 'score',
          fields: { text: '分数2', visible: true, enabled: true },
        },
      ]),
    );
    return scenario.operations.map((op) => ({
      command: op.command,
      path: op.input.path,
    }));
  }
  if (recipe === NATIVE_PREFAB_TEST) {
    assert('sourceIds' in scenario);
    assert.deepEqual(
      scenario.receipts.map((r) => r.name),
      [
        'Create prefab subtree',
        'Instantiate prefab subtree',
        'Apply root override to source',
        'Revert root override',
        'Register native prefab catalog and gameplay',
      ],
    );
    assert.equal(scenario.receipts.flatMap((r) => r.operations).length, 8);
    for (const receipt of scenario.receipts) {
      assert.deepEqual(receipt.reviewed.files, receipt.approved.files);
      assert.equal(receipt.applied.status, 'applied');
      assert.equal(
        receipt.applied.approval!.contentHash,
        receipt.approved.approval!.contentHash,
      );
      assert.equal(receipt.retry.code, 'CHANGESET_APPROVAL_REQUIRED');
      for (const file of receipt.approved.files) {
        const hash = createHash('sha256').update(file.afterText!).digest('hex');
        assert.equal(hash, file.afterHash);
        assert.equal(receipt.humanHashes[file.path], hash);
      }
    }
    assert.equal(scenario.invalid.code, 'WORKSPACE_FILE_EXISTS');
    assert.equal(scenario.conflict.code, 'CHANGESET_BASE_CHANGED');
    assert.equal(
      scenario.render.drawables.filter((d) => d.primitive === 'shape2d').length,
      6,
    );
    // Instance IDs are generated independently per fixture. Each complete scenario
    // already compares full human/MCP bytes and retains IDs within its own run.
    return scenario.receipts.map((r) => ({
      name: r.name,
      commands: r.operations.map((o) => o.command),
    }));
  }
  assert(recipe === NATIVE_HIERARCHY_TEST || recipe === NATIVE_3D_TEST);
  assert('proposal' in scenario);
  assert.equal(
    scenario.operations.length,
    recipe === NATIVE_HIERARCHY_TEST ? 22 : 9,
  );
  assert.deepEqual(scenario.approved.files, scenario.proposal.files);
  assert.equal(
    scenario.applied.approval!.contentHash,
    scenario.approved.approval!.contentHash,
  );
  assert.equal(scenario.wrongHash.code, 'CHANGESET_PROPOSAL_CHANGED');
  assert.equal(scenario.stale.code, 'CHANGESET_BASE_CHANGED');
  assert.equal(scenario.retry.code, 'CHANGESET_APPROVAL_REQUIRED');
  return scenario.operations;
}
