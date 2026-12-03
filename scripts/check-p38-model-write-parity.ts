import type { StudioChangeSet } from '../studio/contracts/commands/changesets.ts';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { modelSourceHash } from '../studio/model/model-build.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';

// Real stdio writes compared with the shared human command boundary.
// This is not a renderer interaction or a claim of Copilot-authored art.
const scratch = mkdtempSync(join(tmpdir(), 'p38-model-write-parity-'));
mkdirSync(join(scratch, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(scratch, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const { root } = manager.createProject({
  parentDirectory: join(scratch, 'projects'),
  directoryName: 'parity',
  name: 'Model write parity',
  preset: 'empty-3d',
  initializeGit: false,
});
const options = { bundled: process.argv.includes('--bundled') };
const registry = new StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
});
const changes = new StudioChangeSetService({
  projectRoot: root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  registry,
});
const snapshot = (path: string) =>
  existsSync(join(root, path)) ? readFileSync(join(root, path), 'utf8') : null;
const cases: string[] = [];
function compare(
  command: string,
  input: Record<string, unknown>,
  path: string,
) {
  const before = snapshot(path);
  registry.execute(command, input);
  const expected = snapshot(path);
  assert.notEqual(expected, before);
  registry.execute('history.undo');
  assert.equal(snapshot(path), before);
  const proposal = callImportMcp<StudioChangeSet>(
    root,
    'change.propose',
    {
      summary: `Parity ${command}`,
      operations: [{ command, input }],
    },
    options,
  );
  assert.equal(
    snapshot(path),
    before,
    'Proposal must not write authored source',
  );
  assert.equal(
    callImportMcp<StudioChangeSet>(
      root,
      'change.read',
      { id: proposal.id },
      options,
    ).files.find((file) => file.path === path)?.afterText,
    expected,
  );
  const denied = callImportMcp<{ code: string }>(
    root,
    'change.apply',
    { id: proposal.id },
    { ...options, expectError: true },
  );
  assert.equal(denied.code, 'CHANGESET_APPROVAL_REQUIRED');
  assert.equal(snapshot(path), before);
  changes.approve(proposal.id); // Host approval; never an agent MCP capability.
  const applied = callImportMcp<StudioChangeSet>(
    root,
    'change.apply',
    { id: proposal.id },
    options,
  );
  assert.equal(applied.status, 'applied');
  assert.equal(
    snapshot(path),
    expected,
    'Actual MCP write must match human bytes',
  );
  cases.push(command);
}
try {
  const path = 'models/block.model.json';
  compare(
    'model.create',
    {
      path,
      expectedSourceHash: null,
      recipe: {
        schemaVersion: '1.0.0',
        generatorVersion: 'forgepilot-static-1',
        modelId: 'model:block',
        name: 'Block',
        units: 'meters',
        coordinateSystem: 'right-handed-y-up',
        parameters: [],
        materials: [
          { id: 'material:wood', name: 'Wood', baseColor: [0.4, 0.2, 0.1, 1] },
        ],
        parts: [
          {
            id: 'part:body',
            name: 'Body',
            parentId: null,
            materialId: 'material:wood',
            geometry: { kind: 'box', size: [1, 1, 1] },
            transform: {
              translation: [0, 0, 0],
              rotation: [0, 0, 0, 1],
              scale: [1, 1, 1],
            },
          },
        ],
      },
    },
    path,
  );
  compare(
    'model.edit',
    {
      path,
      expectedSourceHash: modelSourceHash(snapshot(path)!),
      operations: [
        { kind: 'model.rename', name: 'Edited block' },
        {
          kind: 'part.update',
          partId: 'part:body',
          patch: { name: 'Stable body' },
        },
      ],
    },
    path,
  );
  const source = snapshot(path)!;
  compare(
    'model.duplicate',
    {
      sourcePath: path,
      path: 'models/copy.model.json',
      expectedSourceHash: modelSourceHash(source),
      modelId: 'model:copy',
      name: 'Copy',
    },
    'models/copy.model.json',
  );
  assert.equal(snapshot(path), source, 'Duplicate must preserve original');
  const unknown = callImportMcp<{ code: string }>(
    root,
    'model.sculpt',
    {},
    { ...options, expectError: true },
  );
  assert.equal(unknown.code, 'ENGINE_MCP_TOOL_NOT_FOUND');
  assert.equal(snapshot(path), source);
  console.log(
    JSON.stringify({
      gate: 'P38 actual MCP model write parity',
      root,
      bundled: options.bundled,
      cases,
      providerCalls: 0,
      result: 'passed',
    }),
  );
} finally {
  registry.dispose();
  manager.closeProject();
}
