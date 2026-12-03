import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ProjectManager } from '../project/project-manager.ts';
import { StudioCommandRegistry } from '../workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../workspace/changesets/index.ts';
import type { StudioChangeSet } from '../contracts/commands/changesets.ts';
import type { SceneDocument, PrefabDocument } from '../contracts/scene-documents.ts';
import { workspaceFingerprint } from '../workspace/workspace-fingerprint.ts';
import { NativeProjectSession } from '../workspace/project-session-service.ts';
import type { AuthoringParityMcp } from './authoring-parity-scenario.ts';
import { NATIVE_PREFAB_TEST } from './installed-authoring-test-protocol.ts';
import type { CapabilityDescriptor } from './capability-registry.ts';

/** Host-owned complete prefab transaction and native replay fixture.
 * Execute in an isolated host; project/tool inputs cannot select these ports.
 */
export async function runPrefabParityScenario(options: {
  output: string;
  templateRoot: string;
  kernelCliPath: string;
  runtimeExecutable: string;
  createMcp: (projectRoot: string) => AuthoringParityMcp;
  signal?: AbortSignal;
}) {
  options.signal?.throwIfAborted();
  const output = options.output;
  const manager = new ProjectManager({
    templateRoot: options.templateRoot,
    storageDirectory: join(output, 'studio'),
    engineVersion: 'test',
  });
  let ownedRegistry: StudioCommandRegistry | undefined;
  let ownedMcp: AuthoringParityMcp | undefined;
  let native: NativeProjectSession | undefined;
  let replay: NativeProjectSession | undefined;
  let mcpClosing: Promise<void> | undefined;
  let nativeClosing: Promise<void> | undefined;
  let replayClosing: Promise<void> | undefined;
  const closeMcp = () =>
    (mcpClosing ??= Promise.resolve().then(() => ownedMcp?.close()));
  const closeGame = () =>
    (nativeClosing ??= Promise.resolve().then(() => native?.close()));
  const closeReplay = () =>
    (replayClosing ??= Promise.resolve().then(() => replay?.close()));
  let registryDisposed = false;
  const disposeRegistry = () => {
    if (!ownedRegistry || registryDisposed) return;
    registryDisposed = true;
    ownedRegistry.dispose();
  };
  const cancel = () => {
    disposeRegistry();
    if (ownedMcp) void closeMcp().catch(() => {});
    if (native) void closeGame().catch(() => {});
    if (replay) void closeReplay().catch(() => {});
  };
  options.signal?.addEventListener('abort', cancel, { once: true });
  try {
    options.signal?.throwIfAborted();
    const project = manager.createProject({
      parentDirectory: output,
      directoryName: 'project',
      name: 'Prefab parity',
      preset: 'empty-2d',
      initializeGit: false,
    });
    const kernelCliPath = options.kernelCliPath;
    const binary = options.runtimeExecutable;
    const registry = new StudioCommandRegistry({
      projectRoot: project.root,
      kernelCliPath,
    });
    ownedRegistry = registry;
    const changes = new StudioChangeSetService({
      projectRoot: project.root,
      kernelCliPath,
      registry,
    });
    const client = options.createMcp(project.root);
    ownedMcp = client;
    options.signal?.throwIfAborted();
    const mcp = {
      async call<T>(
        name: string,
        input: Record<string, unknown>,
        expectError = false,
      ): Promise<T> {
        options.signal?.throwIfAborted();
        const result = await client.call<T>(name, input, expectError);
        options.signal?.throwIfAborted();
        return result;
      },
    };
    const scene = project.manifest.entry.scene,
      prefab = 'prefabs/tree.prefab.json';
    const read = (path: string) =>
      readFileSync(join(project.root, path), 'utf8');
    const sha = (bytes: string | Buffer) =>
      createHash('sha256').update(bytes).digest('hex');
    const document = () => JSON.parse(read(scene)) as SceneDocument;
    const prefabDocument = () => JSON.parse(read(prefab)) as PrefabDocument;
    type Operation = { command: string; input: Record<string, unknown> };
    const receipts: Array<{
      name: string;
      operations: Operation[];
      reviewed: StudioChangeSet;
      approved: StudioChangeSet;
      applied: StudioChangeSet;
      retry: { code: string };
      humanHashes: Record<string, string>;
    }> = [];

    async function stage(
      name: string,
      operations: Operation[],
      paths: string[],
    ) {
      const before = workspaceFingerprint(project.root);
      for (const op of operations) registry.execute(op.command, op.input);
      const human = Object.fromEntries(paths.map((p) => [p, read(p)]));
      for (let i = 0; i < operations.length; i++)
        registry.execute('history.undo');
      assert.equal(workspaceFingerprint(project.root), before, `${name}: undo`);
      const proposal = await mcp.call<StudioChangeSet>('change.propose', {
        summary: name,
        operations,
      });
      const reviewed = await mcp.call<StudioChangeSet>('change.read', {
        id: proposal.id,
      });
      assert.equal(
        workspaceFingerprint(project.root),
        before,
        `${name}: preview`,
      );
      for (const path of paths)
        assert.equal(
          reviewed.files.find((f) => f.path === path)?.afterText,
          human[path],
          `${name}: exact human/MCP bytes ${path}`,
        );
      assert.throws(() => changes.apply(proposal.id), {
        code: 'CHANGESET_APPROVAL_REQUIRED',
      });
      assert.equal(workspaceFingerprint(project.root), before);
      const approved = changes.approve(proposal.id);
      assert.deepEqual(approved.files, reviewed.files);
      const applied = await mcp.call<StudioChangeSet>('change.apply', {
        id: proposal.id,
        proposalHash: proposal.proposalHash,
      });
      assert.equal(applied.status, 'applied');
      for (const file of approved.files) {
        assert.equal(sha(read(file.path)), file.afterHash);
        assert.equal(read(file.path), file.afterText);
      }
      for (const path of paths) assert.equal(read(path), human[path]);
      const after = workspaceFingerprint(project.root),
        transactionId = changes.read(proposal.id).transactionId;
      const retry = await mcp.call<{ code: string }>(
        'change.apply',
        { id: proposal.id, proposalHash: proposal.proposalHash },
        true,
      );
      assert.equal(retry.code, 'CHANGESET_APPROVAL_REQUIRED');
      assert.equal(workspaceFingerprint(project.root), after);
      assert.equal(changes.read(proposal.id).transactionId, transactionId);
      receipts.push({
        name,
        operations,
        reviewed,
        approved,
        applied: changes.read(proposal.id),
        retry,
        humanHashes: Object.fromEntries(paths.map((p) => [p, sha(human[p]!)])),
      });
    }

    const discovery = await mcp.call<{ capabilities: CapabilityDescriptor[] }>(
      'capabilities.list',
      {},
    );
    assert.deepEqual(discovery.capabilities, registry.snapshot().capabilities);
    const core = discovery.capabilities.find((c) => c.id === 'core')!;
    for (const command of [
      'prefab.create',
      'prefab.instantiate',
      'prefab.apply',
      'prefab.revert',
    ])
      assert(core.semanticCommands.includes(command));
    assert(core.tests.includes(NATIVE_PREFAB_TEST));
    assert.equal(core.admission?.qualification, 'NOT_EVALUATED');
    const manifestPath = 'scripts/runtime.json';
    const manifest = JSON.parse(read(manifestPath));
    manifest.version = 'game-project/5';
    manifest.prefabs = [];
    writeFileSync(join(project.root, manifestPath), JSON.stringify(manifest));
    for (const [id, parentId, x] of [
      ['fixture:root', null, 2],
      ['fixture:child', 'fixture:root', 3],
    ] as const) {
      registry.execute('scene.object.create', {
        scene,
        id,
        name: id,
        parentId,
      });
      registry.execute('scene.transform.move', {
        scene,
        objectId: id,
        delta: { x, y: 0 },
      });
      registry.execute('scene.component.add', {
        scene,
        objectId: id,
        type: 'render:shape2d',
        data: { shape: 'rectangle', color: '#ffaa22' },
      });
    }
    registry.execute('scene.object.create', {
      scene,
      id: 'fixture:camera',
      name: 'Camera',
    });
    registry.execute('scene.component.add', {
      scene,
      objectId: 'fixture:camera',
      type: 'render:camera2d',
      data: { zoom: 1, primary: true },
    });
    await stage(
      'Create prefab subtree',
      [
        {
          command: 'prefab.create',
          input: {
            scene,
            objectId: 'fixture:root',
            objectIds: ['fixture:root'],
            name: 'Tree',
            path: prefab,
          },
        },
      ],
      [prefab],
    );
    const sourceIds = prefabDocument().objects.map((o) => [
      o.id,
      o.components.map((c) => c.id),
    ]);
    await stage(
      'Instantiate prefab subtree',
      [{ command: 'prefab.instantiate', input: { scene, path: prefab } }],
      [scene],
    );
    const instance = document().objects.find((o) =>
      o.components.some((c) => c.type === 'core:prefab-instance'),
    )!;
    assert(instance);
    const child = document().objects.find((o) => o.parentId === instance.id)!;
    assert(child);
    const instanceIds = instance.components.map((c) => c.id);
    await stage(
      'Apply root override to source',
      [
        {
          command: 'scene.transform.move',
          input: { scene, objectId: instance.id, delta: { x: 6, y: 0 } },
        },
        {
          command: 'scene.object.update',
          input: { scene, objectId: instance.id, name: 'Applied root' },
        },
        { command: 'prefab.apply', input: { scene, objectId: instance.id } },
      ],
      [scene, prefab],
    );
    assert.deepEqual(
      prefabDocument().objects.map((o) => [
        o.id,
        o.components.map((c) => c.id),
      ]),
      sourceIds,
    );
    registry.execute('scene.object.update', {
      scene,
      objectId: instance.id,
      name: 'Temporary override',
    });
    registry.execute('scene.transform.move', {
      scene,
      objectId: instance.id,
      delta: { x: 100, y: 0 },
    });
    await stage(
      'Revert root override',
      [{ command: 'prefab.revert', input: { scene, objectId: instance.id } }],
      [scene],
    );
    const reverted = document().objects.find((o) => o.id === instance.id)!;
    assert.equal(reverted.name, 'Applied root');
    assert.deepEqual(
      reverted.components.map((c) => c.id),
      instanceIds,
    );
    assert.equal(
      document().objects.find((o) => o.id === child.id)?.parentId,
      instance.id,
    );

    // Game runtime spawning consumes an explicit catalog, independently of authoring provenance.
    manifest.prefabs = [prefab];
    manifest.modules = [
      { id: 'fixture:module', source: 'scripts/prefab-parity.ts' },
    ];
    manifest.systems = [
      {
        id: 'fixture:spawn',
        module: 'fixture:module',
        export: 'spawn',
        writable: [],
        object_namespace: 'spawn',
      },
    ];
    const gameplay = `import {defineSystem} from '@aigame/sdk';\nexport const spawn=defineSystem({onFixedUpdate(ctx){if(ctx.tick===0)ctx.instantiatePrefab(${JSON.stringify(prefabDocument().id)},'spawn:tree');}});\n`;
    await stage(
      'Register native prefab catalog and gameplay',
      [
        {
          command: 'project.file.write',
          input: {
            path: manifestPath,
            baseHash: sha(read(manifestPath)),
            content: JSON.stringify(manifest, null, 2),
          },
        },
        {
          command: 'project.file.create',
          input: {
            path: 'scripts/prefab-parity.ts',
            content: gameplay,
          },
        },
      ],
      [manifestPath, 'scripts/prefab-parity.ts'],
    );
    native = await NativeProjectSession.open(project.root, binary, {
      render: true,
      signal: options.signal,
    });
    options.signal?.throwIfAborted();
    const advance = await native.advance([[], []]);
    options.signal?.throwIfAborted();
    assert.equal(advance.failure, null);
    assert.equal(advance.next_tick, 2);
    const render = native.renderSnapshot(0, 1)!.payload;
    const shapes = render.drawables.filter((d) => d.primitive === 'shape2d');
    assert.equal(shapes.length, 6);
    assert.equal(
      shapes.find((d) => d.objectId === 'fixture:root')?.transform2d
        ?.position[0],
      2,
    );
    assert.equal(
      shapes.find((d) => d.objectId === 'fixture:child')?.transform2d
        ?.position[0],
      5,
    );
    assert.equal(
      shapes.find((d) => d.objectId === instance.id)?.transform2d?.position[0],
      8,
    );
    assert.equal(
      shapes.find((d) => d.objectId === child.id)?.transform2d?.position[0],
      11,
    );
    assert.deepEqual(
      shapes
        .filter((d) => d.objectId.startsWith('spawn:'))
        .map((d) => d.transform2d?.position[0])
        .sort((a, b) => a! - b!),
      [8, 11],
    );
    const checkpoint = await native.checkpoint();
    replay = await NativeProjectSession.open(project.root, binary, {
      signal: options.signal,
    });
    options.signal?.throwIfAborted();
    assert.notEqual(replay.pid, native.pid);
    await replay.restore(checkpoint);
    assert.deepEqual(
      (await native.advance([[]])).ticks,
      (await replay.advance([[]])).ticks,
    );
    assert.deepEqual(await native.checkpoint(), await replay.checkpoint());

    const beforeInvalid = workspaceFingerprint(project.root);
    const invalid = await mcp.call<{ code: string }>(
      'change.propose',
      {
        summary: 'Atomic rejection',
        operations: [
          {
            command: 'scene.object.update',
            input: { scene, objectId: instance.id, name: 'Must not persist' },
          },
          {
            command: 'prefab.create',
            input: {
              scene,
              objectId: 'fixture:root',
              name: 'Duplicate',
              path: prefab,
            },
          },
        ],
      },
      true,
    );
    assert.equal(invalid.code, 'WORKSPACE_FILE_EXISTS');
    assert.equal(workspaceFingerprint(project.root), beforeInvalid);
    const stale = await mcp.call<StudioChangeSet>('change.propose', {
      summary: 'Stale prefab revert',
      operations: [
        { command: 'prefab.revert', input: { scene, objectId: instance.id } },
      ],
    });
    changes.approve(stale.id);
    registry.execute('scene.object.update', {
      scene,
      objectId: instance.id,
      name: 'New source revision',
    });
    registry.execute('prefab.apply', { scene, objectId: instance.id });
    const newer = workspaceFingerprint(project.root);
    const conflict = await mcp.call<{ code: string }>(
      'change.apply',
      { id: stale.id, proposalHash: stale.proposalHash },
      true,
    );
    assert.equal(conflict.code, 'CHANGESET_BASE_CHANGED');
    assert.equal(workspaceFingerprint(project.root), newer);
    assert(existsSync(join(project.root, prefab)));

    options.signal?.throwIfAborted();
    return {
      correctness: 'PASS',
      qualification: 'NOT_RUN',
      scope:
        'Exact shared-command/MCP prefab writes and real native execution; not a model-driven journey',
      receipts,
      sourceIds,
      instanceIds,
      invalid,
      conflict,
      render,
      checkpoint,
    };
  } catch (error) {
    options.signal?.throwIfAborted();
    throw error;
  } finally {
    options.signal?.removeEventListener('abort', cancel);
    try {
      await closeReplay();
    } finally {
      try {
        await closeGame();
      } finally {
        try {
          await closeMcp();
        } finally {
          try {
            disposeRegistry();
          } finally {
            manager.closeProject();
          }
        }
      }
    }
  }
}
