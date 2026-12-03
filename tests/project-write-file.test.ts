/// <reference types="node" />
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import { callImportMcp } from '../scripts/fixtures/check-import-mcp-preview.ts';
import { composeProject } from '../studio/project/template-composer.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';

void test('MCP text replacement is bound to the version its caller edited', () => {
  const root = mkdtempSync(join(tmpdir(), 'mcp-text-write-'));
  composeProject({
    destination: root,
    templateRoot: resolve('templates'),
    name: 'MCP source revision',
    namespace: 'revision-test',
    engineVersion: '0.4.0-preview.1',
    preset: 'empty-3d',
  });
  const kernelCliPath = resolve(
    'target/debug',
    process.platform === 'win32' ? 'kernelctl.exe' : 'kernelctl',
  );
  const registry = new StudioCommandRegistry({
    projectRoot: root,
    kernelCliPath,
  });
  const changes = new StudioChangeSetService({
    projectRoot: root,
    kernelCliPath,
    registry,
  });
  const path = 'scenes/main.game.json';
  const read = () =>
    callImportMcp<{ hash: string; source: string }>(root, 'project.read_file', {
      path,
    });
  try {
    const initial = read();
    const rename = (source: string) =>
      JSON.stringify({ ...JSON.parse(source), name: 'Garden' });
    const oldDraft = { path, source: rename(initial.source) };
    registry.execute('scene.object.create', {
      scene: path,
      id: 'test:exit',
      name: 'Exit Gate',
    });
    const current = registry.readText(path);
    const originalProposals = changes.listStatuses();

    const missing = callImportMcp<{ code: string }>(
      root,
      'project.write_file',
      oldDraft,
      { expectError: true },
    );
    assert.equal(missing.code, 'ENGINE_MCP_ARGUMENT_INVALID');
    const stale = callImportMcp<{ code: string }>(
      root,
      'project.write_file',
      { ...oldDraft, baseHash: initial.hash },
      { expectError: true },
    );
    assert.equal(stale.code, 'WORKSPACE_BASE_CHANGED');
    assert.deepEqual(changes.listStatuses(), originalProposals);
    assert.equal(registry.readText(path).hash, current.hash);

    const refreshed = read();
    const proposal = callImportMcp<{ id: string; status: string }>(
      root,
      'project.write_file',
      {
        path,
        source: rename(refreshed.source),
        baseHash: refreshed.hash,
      },
    );
    assert.equal(proposal.status, 'awaitingApproval');
    const [file] = changes.read(proposal.id).files;
    assert.equal(file.path, path);
    assert.equal(file.beforeHash, current.hash);
    const candidate = JSON.parse(file.afterText!);
    assert.equal(candidate.name, 'Garden');
    assert.deepEqual(candidate.objects, JSON.parse(current.source).objects);
    assert.equal(registry.readText(path).hash, current.hash);
  } finally {
    registry.dispose();
  }
});
