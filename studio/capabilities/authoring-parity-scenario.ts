import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ProjectManager } from '../project/project-manager.ts';
import { StudioCommandRegistry } from '../workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../workspace/changesets/index.ts';
import type { StudioChangeSet } from '../contracts/commands/changesets.ts';
import { NativeProjectSession } from '../workspace/project-session-service.ts';
import { workspaceFingerprint } from '../workspace/workspace-fingerprint.ts';

/** Host-owned fixture ports. These are not project/tool arguments. */
export interface AuthoringParityMcp {
  call<T>(
    name: string,
    input: Record<string, unknown>,
    expectError?: boolean,
  ): Promise<T>;
  close(): Promise<void>;
}

/** Complete authoring scenario shared by source and installed verification.
 * Run in an isolated host: registry operations include synchronous work.
 * The caller owns the scratch directory, input hashes and process cancellation.
 */
export async function runAuthoringParityScenario(options: {
  mode: '2d' | 'hierarchy' | '3d';
  output: string;
  templateRoot: string;
  kernelCliPath: string;
  runtimeExecutable: string;
  createMcp: (projectRoot: string) => AuthoringParityMcp;
  signal?: AbortSignal;
}) {
  options.signal?.throwIfAborted();
  const hierarchy = options.mode === 'hierarchy';
  const threeD = options.mode === '3d';
  const revision = threeD ? 'v4' : hierarchy ? 'v3' : 'v1';
  const output = options.output;
  const sha = (bytes: string | Buffer) =>
    createHash('sha256').update(bytes).digest('hex');
  const manager = new ProjectManager({
    templateRoot: options.templateRoot,
    storageDirectory: join(output, 'settings'),
    engineVersion: '0.4.0-preview.1',
  });
  let ownedRegistry: StudioCommandRegistry | undefined;
  let ownedMcp: AuthoringParityMcp | undefined;
  let ownedGame: NativeProjectSession | undefined;
  let mcpClosing: Promise<void> | undefined;
  let nativeClosing: Promise<void> | undefined;
  const closeMcp = () =>
    (mcpClosing ??= Promise.resolve().then(() => ownedMcp?.close()));
  const closeGame = () =>
    (nativeClosing ??= Promise.resolve().then(() => ownedGame?.close()));
  let registryDisposed = false;
  const disposeRegistry = () => {
    if (!ownedRegistry || registryDisposed) return;
    registryDisposed = true;
    ownedRegistry.dispose();
  };
  const cancel = () => {
    disposeRegistry();
    // Observe rejection immediately; final cleanup still awaits and reports it.
    if (ownedMcp) void closeMcp().catch(() => {});
    if (ownedGame) void closeGame().catch(() => {});
  };
  options.signal?.addEventListener('abort', cancel, { once: true });
  try {
    options.signal?.throwIfAborted();
    const project = manager.createProject({
      parentDirectory: output,
      directoryName: 'project',
      name: 'Game write parity',
      preset: 'empty-2d',
      initializeGit: false,
    });
    if (hierarchy) {
      const manifestPath = join(project.root, 'scripts/runtime.json');
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
      manifest.version = 'game-project/5';
      manifest.prefabs = [];
      writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
    }
    if (threeD) {
      const projectPath = join(project.root, 'project.aigame.json');
      const configured = JSON.parse(readFileSync(projectPath, 'utf8'));
      configured.capabilities.push('3d');
      writeFileSync(projectPath, JSON.stringify(configured, null, 2));
      const manifestPath = join(project.root, 'scripts/runtime.json');
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
      Object.assign(manifest, {
        version: 'game-project/7',
        prefabs: [],
        builtin_components: [
          'core:transform3d',
          'render:camera3d',
          'render:mesh3d',
          'render:material',
        ],
      });
      writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
      const scenePath = join(project.root, project.manifest.entry.scene);
      const document = JSON.parse(readFileSync(scenePath, 'utf8'));
      document.space = '3d';
      writeFileSync(scenePath, JSON.stringify(document, null, 2));
    }
    const kernelCliPath = options.kernelCliPath;
    const registry = new StudioCommandRegistry({
      projectRoot: project.root,
      kernelCliPath,
    });
    ownedRegistry = registry;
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
    const changes = new StudioChangeSetService({
      projectRoot: project.root,
      kernelCliPath,
      registry,
    });
    const scene = project.manifest.entry.scene;
    const source = () => readFileSync(join(project.root, scene), 'utf8');
    const normalize = (text: string) => {
      const parsed = JSON.parse(text);
      for (const object of parsed.objects)
        for (const component of object.components)
          component.id = '<generated-component-id>';
      return parsed;
    };
    const actor = 'fixture:parity-actor';
    const operations: Array<{
      command: string;
      input: Record<string, unknown>;
    }> = [
      {
        command: 'scene.object.create',
        input: { scene, id: actor, name: 'Parity actor' },
      },
      {
        command: 'scene.component.add',
        input: {
          scene,
          objectId: actor,
          type: 'render:shape2d',
          data: { shape: 'rectangle', color: '#ffcc44' },
        },
      },
      {
        command: 'scene.object.create',
        input: { scene, id: 'fixture:parity-camera', name: 'Parity camera' },
      },
      {
        command: 'scene.component.add',
        input: {
          scene,
          objectId: 'fixture:parity-camera',
          type: 'render:camera2d',
          data: { zoom: 1, primary: true },
        },
      },
      {
        command: 'scene.transform.move',
        input: { scene, objectId: actor, delta: { x: 4, y: 2 } },
      },
      {
        command: 'scene.transform.rotate',
        input: { scene, objectId: actor, delta: 30 },
      },
      {
        command: 'scene.transform.scale',
        input: { scene, objectId: actor, delta: { x: 0.5, y: 0.5 } },
      },
    ];
    if (threeD) {
      operations.splice(
        0,
        operations.length,
        {
          command: 'scene.object.create',
          input: { scene, id: actor, name: 'Parity actor' },
        },
        {
          command: 'scene.component.add',
          input: {
            scene,
            objectId: actor,
            type: 'render:mesh3d',
            data: { primitive: 'cube', mesh: '', material: '' },
          },
        },
        {
          command: 'scene.component.add',
          input: {
            scene,
            objectId: actor,
            type: 'render:material',
            data: { color: '#ffcc44', roughness: 0.4, texture: '' },
          },
        },
        {
          command: 'scene.object.create',
          input: { scene, id: 'fixture:parity-camera', name: 'Parity camera' },
        },
        {
          command: 'scene.component.add',
          input: {
            scene,
            objectId: 'fixture:parity-camera',
            type: 'render:camera3d',
            data: {
              fieldOfView: 60,
              near: 0.1,
              far: 100,
              primary: true,
              clearColor: '#101820',
            },
          },
        },
        {
          command: 'scene.transform.move',
          input: { scene, objectId: actor, delta: { x: 4, y: 2, z: 3 } },
        },
        {
          command: 'scene.transform.rotate',
          input: { scene, objectId: actor, delta: { x: 0, y: 30, z: 0 } },
        },
        {
          command: 'scene.transform.scale',
          input: { scene, objectId: actor, delta: { x: 0.5, y: 0.5, z: 0.5 } },
        },
        {
          command: 'scene.transform.move',
          input: {
            scene,
            objectId: 'fixture:parity-camera',
            delta: { x: 0, y: 0, z: 10 },
          },
        },
      );
    }
    if (hierarchy) {
      operations.push(
        {
          command: 'scene.object.create',
          input: { scene, id: 'fixture:parent', name: 'Parent' },
        },
        {
          command: 'scene.transform.move',
          input: { scene, objectId: 'fixture:parent', delta: { x: 10, y: 20 } },
        },
        {
          command: 'scene.object.set_parent',
          input: { scene, objectId: actor, parentId: 'fixture:parent' },
        },
      );
      for (const state of ['hidden', 'disabled', 'trashed']) {
        const parent = `fixture:${state}`,
          child = `${parent}-child`;
        operations.push(
          {
            command: 'scene.object.create',
            input: { scene, id: parent, name: state },
          },
          {
            command: 'scene.object.create',
            input: {
              scene,
              id: child,
              name: `${state} child`,
              parentId: parent,
            },
          },
          {
            command: 'scene.component.add',
            input: {
              scene,
              objectId: child,
              type: 'render:shape2d',
              data: { shape: 'rectangle', color: '#ff0000' },
            },
          },
        );
        operations.push(
          state === 'hidden'
            ? {
                command: 'scene.object.set_visibility',
                input: { scene, objectId: parent, visible: false },
              }
            : state === 'disabled'
              ? {
                  command: 'scene.object.update',
                  input: { scene, objectId: parent, enabled: false },
                }
              : {
                  command: 'scene.object.trash',
                  input: { scene, objectId: parent },
                },
        );
      }
    }
    const before = source();
    const baselineFingerprint = workspaceFingerprint(project.root);
    for (const op of operations) registry.execute(op.command, op.input);
    const human = source();
    assert.notEqual(human, before);
    for (let i = 0; i < operations.length; i++)
      registry.execute('history.undo');
    assert.equal(source(), before);
    assert.equal(workspaceFingerprint(project.root), baselineFingerprint);
    const proposal = await mcp.call<StudioChangeSet>('change.propose', {
      summary: 'Game actor write parity',
      operations,
    });
    assert.equal(source(), before);
    const reviewed = await mcp.call<StudioChangeSet>('change.read', {
      id: proposal.id,
    });
    assert.deepEqual(
      normalize(reviewed.files.find((f) => f.path === scene)!.afterText!),
      normalize(human),
    );
    assert.throws(() => changes.apply(proposal.id), {
      code: 'CHANGESET_APPROVAL_REQUIRED',
    });
    assert.equal(source(), before);
    const wrong = await mcp.call<{ code: string }>(
      'change.apply',
      { id: proposal.id, proposalHash: '0'.repeat(64) },
      true,
    );
    assert.equal(wrong.code, 'CHANGESET_PROPOSAL_CHANGED');
    assert.equal(source(), before);
    assert.equal(workspaceFingerprint(project.root), baselineFingerprint);
    const approved = changes.approve(proposal.id); // Test host approval of this exact isolated proposal.
    assert(approved.approval);
    assert.deepEqual(
      approved.files,
      reviewed.files,
      'Reviewed file bytes must survive approval exactly',
    );
    const applied = await mcp.call<StudioChangeSet>('change.apply', {
      id: proposal.id,
      proposalHash: proposal.proposalHash,
    });
    assert.equal(applied.status, 'applied');
    assert.deepEqual(normalize(source()), normalize(human));
    const persisted = changes.read(proposal.id);
    assert.equal(
      persisted.approval!.contentHash,
      approved.approval.contentHash,
    );
    for (const file of approved.files)
      assert.equal(
        sha(readFileSync(join(project.root, file.path))),
        file.afterHash,
      );
    const appliedBytes = source();
    const appliedFingerprint = workspaceFingerprint(project.root);
    const retry = await mcp.call<{ code: string }>(
      'change.apply',
      { id: proposal.id, proposalHash: proposal.proposalHash },
      true,
    );
    assert.equal(retry.code, 'CHANGESET_APPROVAL_REQUIRED');
    assert.equal(source(), appliedBytes);
    assert.equal(workspaceFingerprint(project.root), appliedFingerprint);
    assert.equal(
      changes.read(proposal.id).transactionId,
      persisted.transactionId,
    );
    const native = await NativeProjectSession.open(
      project.root,
      options.runtimeExecutable,
      { render: true, signal: options.signal },
    );
    ownedGame = native;
    let render: unknown;
    try {
      options.signal?.throwIfAborted();
      const advanced = await native.advance([[], [], []]);
      options.signal?.throwIfAborted();
      assert.equal(advanced.failure, null);
      assert.equal(advanced.next_tick, 3);
      render = native.renderSnapshot(0, 1)!.payload;
      const drawn = native
        .renderSnapshot(0, 1)!
        .payload.drawables.find((d) => d.objectId === actor)!;
      assert(drawn);
      assert.equal(drawn.primitive, threeD ? 'mesh3d' : 'shape2d');
      if (threeD) {
        const c = Math.cos(Math.PI / 6) * 1.5;
        const expectedMatrix = [
          c,
          0,
          -0.75,
          0,
          0,
          1.5,
          0,
          0,
          0.75,
          0,
          c,
          0,
          4,
          2,
          3,
          1,
        ];
        assert(drawn.worldMatrix);
        drawn.worldMatrix.forEach((v, i) =>
          assert(Math.abs(v - expectedMatrix[i]!) < 1e-6),
        );
        assert.equal(drawn.roughness, 0.4);
        const tint = [1, 204 / 255, 68 / 255, 1];
        assert(drawn.tint);
        drawn.tint.forEach((v, i) => assert(Math.abs(v - tint[i]!) < 1e-6));
        const cameras = native.renderSnapshot(0, 1)!.payload.cameras;
        assert.equal(cameras.length, 1);
        const camera = cameras[0]!;
        assert.equal(camera.space, '3d');
        assert.deepEqual(camera.transform3d?.position, [0, 0, 10]);
        assert(Math.abs(camera.verticalFovRadians! - Math.PI / 3) < 1e-6);
        assert.equal(camera.near, 0.1);
        assert.equal(camera.far, 100);
      } else if (hierarchy) {
        const transform = drawn.transform2d!;
        assert.deepEqual(transform.position, [14, 22]);
        const cos = Math.cos(Math.PI / 6) * 1.5,
          sin = 0.75;
        const expected = [cos, sin, -sin, cos, 14, 22];
        assert(transform.matrix);
        transform.matrix.forEach((value, i) =>
          assert(Math.abs(value - expected[i]!) < 1e-6),
        );
        const payload = native.renderSnapshot(0, 1)!.payload;
        writeFileSync(
          join(output, 'hierarchy-render.json'),
          JSON.stringify(payload, null, 2),
        );
        const hidden = payload.drawables.find(
          (d) => d.objectId === 'fixture:hidden-child',
        );
        assert(hidden, 'Hidden child retains an explicit presentation record');
        assert.equal(hidden.visible, false);
        for (const state of ['disabled', 'trashed'])
          assert(
            !payload.drawables.some(
              (d) => d.objectId === `fixture:${state}-child`,
            ),
            `${state} child must not render`,
          );
        const authored = JSON.parse(source());
        for (const id of ['fixture:trashed', 'fixture:trashed-child'])
          assert(!authored.objects.some((o: { id: string }) => o.id === id));
      } else
        assert.deepEqual(drawn.transform2d, {
          position: [4, 2],
          rotation: 30,
          scale: [1.5, 1.5],
        });
    } finally {
      await closeGame();
    }
    let cycleRejection: unknown = null;
    if (hierarchy) {
      const invalidOperations = [
        {
          command: 'scene.object.update',
          input: { scene, objectId: actor, name: 'Must not persist' },
        },
        {
          command: 'scene.object.set_parent',
          input: { scene, objectId: 'fixture:parent', parentId: actor },
        },
      ];
      const beforeFailure = workspaceFingerprint(project.root);
      await assert.rejects(
        changes.propose({
          summary: 'Reject hierarchy cycle atomically',
          operations: invalidOperations,
        }),
        { code: 'SCENE_HIERARCHY_CYCLE' },
      );
      assert.equal(workspaceFingerprint(project.root), beforeFailure);
      assert.equal(source(), appliedBytes);
      const rejected = await mcp.call<{ code: string }>(
        'change.propose',
        {
          summary: 'Reject hierarchy cycle atomically',
          operations: invalidOperations,
        },
        true,
      );
      assert.equal(rejected.code, 'SCENE_HIERARCHY_CYCLE');
      cycleRejection = rejected;
      assert.equal(workspaceFingerprint(project.root), beforeFailure);
      assert.equal(source(), appliedBytes);
    }
    const stale = await mcp.call<StudioChangeSet>('change.propose', {
      summary: 'Stale movement',
      operations: [
        {
          command: 'scene.transform.move',
          input: {
            scene,
            objectId: actor,
            delta: threeD ? { x: 1, y: 0, z: 0 } : { x: 1, y: 0 },
          },
        },
      ],
    });
    changes.approve(stale.id);
    registry.execute('scene.transform.move', {
      scene,
      objectId: actor,
      delta: threeD ? { x: 2, y: 0, z: 0 } : { x: 2, y: 0 },
    });
    const newer = source();
    const newerFingerprint = workspaceFingerprint(project.root);
    const conflict = await mcp.call<{ code: string }>(
      'change.apply',
      { id: stale.id, proposalHash: stale.proposalHash },
      true,
    );
    assert.equal(conflict.code, 'CHANGESET_BASE_CHANGED');
    assert.equal(source(), newer);
    assert.equal(workspaceFingerprint(project.root), newerFingerprint);

    options.signal?.throwIfAborted();
    return {
      correctness: 'PASS',
      qualification: 'NOT_RUN',
      fixtureRevision: revision,
      scope: `Game ${threeD ? '3D' : '2D'} human/shared-command vs actual MCP transaction; not model-driven AI journey`,
      operations,
      proposal: reviewed,
      approved,
      applied: persisted,
      wrongHash: wrong,
      retry,
      stale: conflict,
      cycleRejection,
      render,
      sourceHashes: {
        before: sha(before),
        human: sha(human),
        applied: sha(appliedBytes),
        newer: sha(newer),
      },
    };
  } catch (error) {
    options.signal?.throwIfAborted();
    throw error;
  } finally {
    options.signal?.removeEventListener('abort', cancel);
    try {
      await closeMcp();
    } finally {
      try {
        await closeGame();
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
