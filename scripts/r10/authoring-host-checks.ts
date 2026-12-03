import { verifyAuthoringResult } from './authoring-result-checks.ts';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { NATIVE_HIERARCHY_TEST, NATIVE_3D_TEST, NATIVE_PREFAB_TEST, NATIVE_UI_TEST, NATIVE_ANIMATION_TEST, NATIVE_CAPABILITY_LIFECYCLE_TEST, type AuthoringTestProcessEvent } from '../../studio/capabilities/installed-authoring-test-protocol.ts';
import type { runInstalledAuthoringTest as Run } from '../../studio/capabilities/installed-authoring-test-host.ts';

export async function verifyAuthoringHost(
  runInstalledAuthoringTest: typeof Run,
  onProgress?: (cases: Array<Record<string, unknown>>) => void,
) {
  const cases: Array<Record<string, unknown>> = [];
  const notRunning = (pid: number) => {
    assert.throws(
      () => process.kill(pid, 0),
      { code: 'ESRCH' },
      `Owned PID ${pid} remains alive`,
    );
  };
  for (const mode of [
    'hierarchy',
    '3d',
    'capability',
    'capability-pre-aborted',
    'capability-cancel-ready',
    'capability-cancel-mcp',
    'capability-kill-worker',
    'animation',
    'animation-pre-aborted',
    'animation-cancel-ready',
    'animation-cancel-mcp',
    'animation-kill-worker',
    'ui',
    'ui-pre-aborted',
    'ui-cancel-ready',
    'ui-cancel-mcp',
    'ui-kill-worker',
    'prefab',
    'prefab-pre-aborted',
    'prefab-cancel-ready',
    'prefab-cancel-mcp',
    'prefab-kill-worker',
    'pre-aborted',
    'cancel-ready',
    'cancel-mcp',
    'kill-worker',
  ]) {
    const phase = mode.replace(/^(prefab|ui|animation|capability)-/u, '');
    const recipe = mode.startsWith('capability')
      ? NATIVE_CAPABILITY_LIFECYCLE_TEST
      : mode.startsWith('animation')
        ? NATIVE_ANIMATION_TEST
        : mode.startsWith('ui')
          ? NATIVE_UI_TEST
          : mode.startsWith('prefab')
            ? NATIVE_PREFAB_TEST
            : mode === '3d'
              ? NATIVE_3D_TEST
              : NATIVE_HIERARCHY_TEST;
    const controller = new AbortController();
    const reason = new Error(`fixture-cancel:${mode}`);
    const events: AuthoringTestProcessEvent[] = [];
    let workerPid: number | undefined;
    if (phase === 'pre-aborted') controller.abort(reason);
    const pending = runInstalledAuthoringTest(
      recipe,
      controller.signal,
      (event) => {
        events.push(event);
        if (event.type === 'spawned') workerPid = event.pid;
        if (
          (phase === 'cancel-ready' && event.type === 'ready') ||
          (phase === 'cancel-mcp' && event.type === 'mcp-started')
        )
          controller.abort(reason);
        if (phase === 'kill-worker' && event.type === 'mcp-started')
          process.kill(workerPid!);
      },
    );
    let result;
    if (
      ['hierarchy', '3d', 'prefab', 'ui', 'animation', 'capability'].includes(
        mode,
      )
    ) {
      result = await pending;
      verifyAuthoringResult(result, recipe);
    } else
      await assert.rejects(pending, (error) => {
        if (phase === 'kill-worker')
          assert.match(String(error), /exited.*without a result/);
        else assert.equal(error, reason);
        return true;
      });
    if (phase === 'pre-aborted') assert.deepEqual(events, []);
    else {
      assert(events.some((e) => e.type === 'ready'));
      for (const event of events) {
        notRunning(event.pid);
        if (event.type === 'ready') notRunning(event.guardPid);
        if (event.type === 'spawned')
          assert.equal(
            existsSync(event.root),
            false,
            'Scratch must be removed after process ownership closes',
          );
      }
    }
    cases.push({ mode, status: 'PASS', events, ...(result ? { result } : {}) });
    onProgress?.(cases);
  }
  await assert.rejects(
    runInstalledAuthoringTest(
      'project:arbitrary-script',
      new AbortController().signal,
    ),
    /Unknown installed authoring recipe/,
  );
  return cases;
}
