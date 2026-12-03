import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
import { MODEL_LIMITS } from '../../studio/model/model-recipe.ts';

/** Installed only in the isolated drill copy, at the existing development gate. */
export async function verifyDocumentSession(
  window: BrowserWindow,
  output: string,
  _ports?: { approveProject(root: string): void },
) {
  const evaluate = <T>(code: string): Promise<T> =>
    window.webContents.executeJavaScript(code);
  const deadline = Date.now() + 30_000;
  while (
    !(await evaluate<boolean>('!!document.querySelector(".activity-bar")'))
  ) {
    assert(Date.now() < deadline, 'Actual Workbench did not mount');
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  const result = await evaluate<{
    commands: string[];
    success: { ok: boolean; value: { changed: boolean; data: unknown } };
    invalid: { ok: boolean; error: { code: string } };
    unknown: { ok: boolean };
  }>(`(async () => {
    const api = window.aiGameStudio.workspace;
    const snapshot = await api.snapshot();
    if (!snapshot.ok) throw Error(JSON.stringify(snapshot));
    const name = snapshot.value.commands.find(name => name === 'model.build.limits');
    if (!name) throw Error('Extension was not discovered through snapshot IPC');
    return {
      commands: snapshot.value.commands,
      success: await api.execute(name, {}),
      invalid: await api.execute(name, { injected: true }),
      unknown: await api.execute('model.build.unregistered', {}),
    };
  })()`);
  assert.equal(
    result.commands.filter((name) => name === 'model.build.limits').length,
    1,
  );
  assert.equal(result.success.ok, true);
  assert.equal(result.success.value.changed, false);
  assert.deepEqual(result.success.value.data, {
    sourceBytes: MODEL_LIMITS.sourceBytes,
    parts: MODEL_LIMITS.parts,
    materials: MODEL_LIMITS.materials,
  });
  assert.equal(result.invalid.ok, false);
  assert.equal(result.invalid.error.code, 'MODEL_JOB_ARGUMENT');
  assert.equal(result.unknown.ok, false);
  const closed = await evaluate<{ ok: boolean }>(
    'window.aiGameStudio.projects.close()',
  );
  assert(closed.ok);
  const afterClose = await evaluate<{ ok: boolean }>(
    "window.aiGameStudio.workspace.execute('model.build.limits', {})",
  );
  assert.equal(
    afterClose.ok,
    false,
    'Extension must respect workspace lifetime',
  );
  writeFileSync(
    join(output, 'ui-result.json'),
    JSON.stringify(
      {
        passed: true,
        actualStudio: true,
        actualPreloadAndIpc: true,
        discoveredThroughSnapshot: true,
        closedWorkspaceRejected: true,
        ...result,
      },
      null,
      2,
    ),
  );
}
