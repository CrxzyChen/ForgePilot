import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { ProjectManager } from '../project/project-manager.ts';
import { StudioCommandRegistry } from '../workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../workspace/changesets/index.ts';
import type { StudioChangeSet } from '../contracts/commands/changesets.ts';
import { capabilitiesForProject, type ComponentDescriptor } from './capability-registry.ts';
import { componentRuntimeSupport } from './runtime-support.ts';
import { workspaceFingerprint } from '../workspace/workspace-fingerprint.ts';
import { NativeProjectSession } from '../workspace/project-session-service.ts';
import type { AuthoringParityMcp } from './authoring-parity-scenario.ts';
import clockSchema from '../../schemas/native-animation-clock-component.json' with { type: 'json' };

/** Complete animation-clock authoring and checkpoint-replay fixture with host-owned ports.
 * Does not test GPU layout, physical input or Studio shell styling.
 */
export async function runAnimationParityScenario(options: {
  output: string;
  templateRoot: string;
  fixtureRoot: string;
  kernelCliPath: string;
  runtimeExecutable: string;
  createMcp: (projectRoot: string) => AuthoringParityMcp;
  signal?: AbortSignal;
}) {
  options.signal?.throwIfAborted();
  const output = options.output;
  const out = output;
  const hash = (bytes: string | Buffer) =>
    createHash('sha256').update(bytes).digest('hex');
  const manager = new ProjectManager({
    templateRoot: options.templateRoot,
    storageDirectory: join(output, 'settings'),
    engineVersion: 'test',
  });
  let ownedRegistry: StudioCommandRegistry | undefined;
  let ownedMcp: AuthoringParityMcp | undefined;
  let ownedGame: NativeProjectSession | undefined;
  let mcpClosing: Promise<void> | undefined;
  const nativeClosings = new Map<NativeProjectSession, Promise<void>>();
  const closeMcp = () =>
    (mcpClosing ??= Promise.resolve().then(() => ownedMcp?.close()));
  const closeGame = () => {
    const session = ownedGame;
    if (!session) return Promise.resolve();
    let pending = nativeClosings.get(session);
    if (!pending) {
      pending = Promise.resolve().then(() => session.close());
      nativeClosings.set(session, pending);
    }
    return pending;
  };
  let registryDisposed = false;
  const disposeRegistry = () => {
    if (!ownedRegistry || registryDisposed) return;
    registryDisposed = true;
    ownedRegistry.dispose();
  };
  const cancel = () => {
    disposeRegistry();
    if (ownedMcp) void closeMcp().catch(() => {});
    if (ownedGame) void closeGame().catch(() => {});
  };
  options.signal?.addEventListener('abort', cancel, { once: true });
  try {
    options.signal?.throwIfAborted();
    const project = manager.createProject({
      parentDirectory: out,
      directoryName: 'project',
      name: 'Clock authoring',
      preset: 'empty-2d',
      initializeGit: false,
    });
    cpSync(options.fixtureRoot, project.root, { recursive: true });
    const registry = new StudioCommandRegistry({
      projectRoot: project.root,
      kernelCliPath: options.kernelCliPath,
    });
    ownedRegistry = registry;
    const changes = new StudioChangeSetService({
      projectRoot: project.root,
      registry,
      kernelCliPath: options.kernelCliPath,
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

    const read = (p: string) => readFileSync(join(project.root, p), 'utf8');
    const json = (v: unknown) => JSON.stringify(v, null, 2);
    const scene = 'scenes/main.game.json';
    const clock = () =>
      JSON.parse(read(scene))
        .objects.find((o: { id: string }) => o.id === 'actor:a')
        .components.find((c: { type: string }) => c.type === 'animation:clock');
    const receipts: StudioChangeSet[] = [];
    const transactionReceipts: Array<{
      reviewed: StudioChangeSet;
      approved: StudioChangeSet;
      applied: StudioChangeSet;
    }> = [];
    const apply = async (
      operations: Array<{ command: string; input: Record<string, unknown> }>,
    ) => {
      const before = workspaceFingerprint(project.root);
      const proposal = await mcp.call<StudioChangeSet>('change.propose', {
        summary: 'Author animation clock',
        operations,
      });
      assert.equal(workspaceFingerprint(project.root), before);
      assert.throws(() => changes.apply(proposal.id), {
        code: 'CHANGESET_APPROVAL_REQUIRED',
      });
      const reviewed = await mcp.call<StudioChangeSet>('change.read', {
        id: proposal.id,
      });
      const approved = changes.approve(proposal.id);
      assert.deepEqual(approved.files, reviewed.files);
      await mcp.call('change.apply', {
        id: proposal.id,
        proposalHash: proposal.proposalHash,
      });
      for (const f of approved.files)
        assert.equal(hash(read(f.path)), f.afterHash);
      const applied = changes.read(proposal.id);
      receipts.push(applied);
      transactionReceipts.push({ reviewed, approved, applied });
    };
    const descriptors = await mcp.call<ComponentDescriptor[]>(
      'component.types',
      {},
    );
    const descriptor = descriptors.find((c) => c.type === 'animation:clock');
    assert(descriptor);
    assert.equal(descriptor.runtimeSupport?.state, 'available');
    assert.deepEqual(descriptor.fields, clockSchema.fields);
    assert.deepEqual(
      descriptor,
      capabilitiesForProject(project.root, ['2d'])
        .flatMap((c) => c.components)
        .find((c) => c.type === 'animation:clock'),
    );
    registry.execute('scene.component.remove', {
      scene,
      objectId: 'actor:a',
      componentId: 'instance:clock',
    });
    const before = workspaceFingerprint(project.root);
    const add = { scene, objectId: 'actor:a', type: 'animation:clock' };
    registry.execute('scene.component.add', add);
    const human = clock();
    assert(human);
    registry.execute('history.undo');
    assert.equal(workspaceFingerprint(project.root), before);
    await apply([{ command: 'scene.component.add', input: add }]);
    const authored = clock();
    assert.deepEqual({ ...authored, id: null }, { ...human, id: null });
    const catalog = JSON.parse(read('animations/clocks.json'));
    catalog.bindings[0].key.component = authored.id;
    const manifest = JSON.parse(read('scripts/runtime.json'));
    manifest.systems[0].writable[0].component = authored.id;
    const script = read('scripts/animation.ts').replace(
      "'actor:a', 'instance:clock'",
      "'actor:a', " + JSON.stringify(authored.id),
    );
    const files = {
      'animations/clocks.json': json(catalog),
      'scripts/runtime.json': json(manifest),
      'scripts/animation.ts': script,
    };
    await apply(
      Object.entries(files).map(([path, content]) => ({
        command: 'project.file.write',
        input: { path, content, baseHash: hash(read(path)) },
      })),
    );
    const selectionPath = join(project.root, 'scripts/runtime.json');
    const bytes = readFileSync(selectionPath);
    for (const [selection, state] of [
      [{ ...manifest, animation: undefined }, 'not-selected'],
      [
        {
          ...manifest,
          animation: { ...manifest.animation, source: '../outside.json' },
        },
        'invalid-configuration',
      ],
    ] as const) {
      try {
        writeFileSync(selectionPath, json(selection));
        assert.equal(
          componentRuntimeSupport(project.root)('animation:clock', true).state,
          state,
        );
      } finally {
        writeFileSync(selectionPath, bytes);
      }
    }
    const legacy = mkdtempSync(join(out, 'legacy-'));
    writeFileSync(join(legacy, 'project.aigame.json'), json({ templates: [] }));
    assert.equal(
      componentRuntimeSupport(legacy)('animation:clock', true).state,
      'unsupported',
    );
    const restoredCheckpoints: unknown[] = [];
    const checkpoints: unknown[] = [],
      processes: number[] = [];
    for (let i = 0; i < 3; i++) {
      options.signal?.throwIfAborted();
      const session = await NativeProjectSession.open(
        project.root,
        options.runtimeExecutable,
        { signal: options.signal },
      );
      ownedGame = session;
      try {
        options.signal?.throwIfAborted();
        assert(session.pid && !processes.includes(session.pid));
        processes.push(session.pid);
        const initial = await session.checkpoint();
        assert.equal(
          (await session.advance(Array.from({ length: 8 }, () => []))).failure,
          null,
        );
        const final = await session.checkpoint();
        await session.restore(initial);
        assert.equal(
          (await session.advance(Array.from({ length: 8 }, () => []))).failure,
          null,
        );
        const restored = await session.checkpoint();
        options.signal?.throwIfAborted();
        assert.deepEqual(restored, final);
        restoredCheckpoints.push(restored);
        checkpoints.push(final);
      } finally {
        await closeGame();
      }
    }
    assert.deepEqual(checkpoints[0], checkpoints[1]);
    assert.deepEqual(checkpoints[0], checkpoints[2]);

    options.signal?.throwIfAborted();
    return {
      status: 'PASS',
      correctness: 'PASS',
      qualification: 'NOT_RUN',
      descriptor,
      human,
      authored,
      receipts,
      transactionReceipts,
      processes,
      checkpoints,
      restoredCheckpoints,
      scope:
        'Animation clock authoring, schema/backend selection and three independent native checkpoint replays; not mesh pose, GPU or performance qualification',
    };
  } catch (error) {
    options.signal?.throwIfAborted();
    throw error;
  } finally {
    options.signal?.removeEventListener('abort', cancel);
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
