import assert from 'node:assert/strict';
import { executeWorkspaceCommand } from '../../studio/electron/workspace-command-bridge.ts';
import type { WorkspaceSnapshot, WorkspaceCommandResult } from '../../studio/workspace/workspace-types.ts';
import { runEngineGate } from './evidence.ts';

const current = { root: 'owned-project', runtime: { tick: 2 } } as WorkspaceSnapshot;
function fixture(refresh: 'none' | 'runtime' | 'authoring' | 'files' = 'none', changed = false) {
  const calls: string[] = [];
  const owner = {
    async executeAsync(command: string, input: unknown): Promise<WorkspaceCommandResult> {
      calls.push(command);
      const result = { command, changed, message: 'executed', data: input };
      switch (refresh) {
        case 'authoring': return { ...result, refresh, snapshot: current };
        case 'runtime': return { ...result, refresh, runtime: current.runtime };
        case 'files': return { ...result, refresh, files: [] };
        case 'none': return { ...result, refresh };
      }
    },
    async querySnapshot() { throw Error('Bridge must not request another projection'); },
  };
  return { owner, calls };
}
await runEngineGate('R16', 'r16-game-ui-audio/1', 'workspace-command-bridge', 'COMMAND_OWNERSHIP_AND_PROJECT_LIFETIME_REGRESSION', [
  { id: 'eight-runtime-controls-preserve-current-command-result-without-Git-query', async run() {
    const commands = ['runtime.start','runtime.pause','runtime.resume','runtime.stop','runtime.step_tick','runtime.advance_ticks','runtime.restart','runtime.hot_reload'];
    for (const command of commands) {
      const { owner, calls } = fixture('runtime'), input = { ticks: 2 };
      const result = await executeWorkspaceCommand(owner, command, input, () => true);
      assert.deepEqual(calls, [command]); assert.equal(result.runtime, current.runtime); assert.equal(result.data, input);
      assert.equal(result.command, command); assert.equal(result.message, 'executed'); assert(!('snapshot' in result));
    }
    return { commands };
  } },
  { id: 'owner-delivers-authoring-and-partial-update-once', async run() {
    for (const [command, refresh, changed] of [['project.file.create','authoring',true],['project.search','none',false],['source-control.status','files',false]] as const) {
      const { owner, calls } = fixture(refresh, changed);
      const result = await executeWorkspaceCommand(owner, command, {}, () => true);
      assert.deepEqual(calls, [command]); assert.equal(result.refresh, refresh);
      if (refresh === 'authoring') assert.equal(result.snapshot, current);
      else assert(!('snapshot' in result));
    }
    // Real registry checks own fresh Git/file delivery and unknown-command rejection.
  } },
  { id: 'reference-data-is-computed-each-call-without-Git-annotation-query', async run() {
    const { owner, calls } = fixture();
    const first = await executeWorkspaceCommand(owner, 'project.references', { id: 'scene:a' }, () => true);
    const second = await executeWorkspaceCommand(owner, 'project.references', { id: 'scene:b' }, () => true);
    assert.deepEqual(calls, ['project.references','project.references']);
    assert.deepEqual(first.data, { id: 'scene:a' }); assert.deepEqual(second.data, { id: 'scene:b' });
    assert.equal(first.refresh, 'none'); assert.equal(second.refresh, 'none');
  } },
  { id: 'workspace-replacement-rejects-both-runtime-and-refreshed-results', async run() {
    for (const [command,refresh] of [['runtime.stop','runtime'],['project.file.create','authoring']] as const) {
      const { owner } = fixture(refresh);
      await assert.rejects(executeWorkspaceCommand(owner, command, {}, () => false), /项目已切换/);
    }
    const { owner } = fixture(); let active = true;
    owner.executeAsync = async command => { active = false; return { command, changed: false, message: 'completed', refresh: 'authoring', snapshot: current }; };
    await assert.rejects(executeWorkspaceCommand(owner, 'project.refresh', {}, () => active), /项目已切换/);
  } },
  { id: 'command-and-refresh-errors-are-not-converted-to-success', async run() {
    const { owner, calls } = fixture();
    owner.executeAsync = async () => { throw Error('operation failed'); };
    await assert.rejects(executeWorkspaceCommand(owner, 'runtime.start', {}, () => true), /operation failed/);
    assert.deepEqual(calls, []);
    const next = fixture('authoring'); next.owner.executeAsync = async () => { throw Error('refresh failed'); };
    await assert.rejects(executeWorkspaceCommand(next.owner, 'project.file.create', {}, () => true), /refresh failed/);
  } },
], [process.argv[1]!, 'studio/electron/workspace-command-bridge.ts', 'docs/testing/R16-RUNTIME-COMMAND-GIT.json', 'scripts/engine/evidence.ts']);
