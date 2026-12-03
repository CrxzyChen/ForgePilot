import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ProjectManager } from '../project/project-manager.ts';
import { StudioCommandRegistry } from '../workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../workspace/changesets/index.ts';
import type { StudioChangeSet } from '../contracts/commands/changesets.ts';
import { workspaceFingerprint } from '../workspace/workspace-fingerprint.ts';
import { NativeProjectSession } from '../workspace/project-session-service.ts';
import type { AuthoringParityMcp } from './authoring-parity-scenario.ts';
import uiStateSchema from '../../schemas/native-ui-state-component.json' with { type: 'json' };
import { componentRuntimeSupport } from './runtime-support.ts';
import { capabilitiesForProject, type ComponentDescriptor } from './capability-registry.ts';

/** Complete UI authoring and native-state fixture with host-owned ports.
 * Does not test GPU layout, physical input or Studio shell styling.
 */
export async function runUiParityScenario(options: {
  output: string;
  templateRoot: string;
  kernelCliPath: string;
  runtimeExecutable: string;
  createMcp: (projectRoot: string) => AuthoringParityMcp;
  signal?: AbortSignal;
}) {
  options.signal?.throwIfAborted();
  const output = options.output;
  const sha = (bytes: string | Buffer) =>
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
      parentDirectory: output,
      directoryName: 'project',
      name: 'UI write parity',
      preset: 'empty-2d',
      initializeGit: false,
    });
    const registry = new StudioCommandRegistry({
      projectRoot: project.root,
      kernelCliPath: options.kernelCliPath,
    });
    ownedRegistry = registry;
    const initialProjectManifest = readFileSync(
      join(project.root, 'project.aigame.json'),
      'utf8',
    );
    const uiProjectManifest = JSON.parse(initialProjectManifest);
    uiProjectManifest.capabilities.push('ui');
    registry.execute('project.file.write', {
      path: 'project.aigame.json',
      baseHash: sha(initialProjectManifest),
      content: JSON.stringify(uiProjectManifest, null, 2),
    });
    const changes = new StudioChangeSetService({
      projectRoot: project.root,
      kernelCliPath: options.kernelCliPath,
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
    const read = (p: string) => readFileSync(join(project.root, p), 'utf8');
    const scenePath = project.manifest.entry.scene;
    const manifestPath = 'scripts/runtime.json';
    const scene = JSON.parse(read(scenePath));
    const manifest = JSON.parse(read(manifestPath));
    manifest.version = 'game-project/5';
    manifest.prefabs = [];
    const key = { object: 'parity:ui', component: 'instance:ui' };
    scene.objects.push({
      id: key.object,
      name: 'Score',
      enabled: true,
      parentId: null,
      order: scene.objects.length,
      components: [
        {
          id: key.component,
          type: 'ui:state',
          enabled: true,
          data: {
            schemaVersion: 'native-ui-state/1',
            text: '初始',
            visible: true,
            enabled: true,
          },
        },
      ],
    });
    manifest.ui = { version: 'native-ui-catalog/4', source: 'ui-catalog.json' };
    manifest.modules = [{ id: 'parity:ui', source: 'scripts/ui-parity.ts' }];
    manifest.systems = [
      {
        id: 'parity:ui',
        module: 'parity:ui',
        export: 'update',
        object_namespace: null,
        writable: [key],
      },
    ];
    const node = (id: string, text: string, y: number) => ({
      id,
      parent: null,
      kind: 'label',
      anchors_min: [0, 0],
      anchors_max: [0, 0],
      offsets: [0, y, 160, y + 40],
      visible: true,
      enabled: true,
      clip_children: false,
      text,
    });
    const json = (value: unknown) => JSON.stringify(value, null, 2) + '\n';
    const files: Record<string, string> = {
      [scenePath]: json(scene),
      [manifestPath]: json(manifest),
      'ui-catalog.json': json({
        version: 'native-ui-catalog/4',
        entry: 'ui:main',
        documents: [
          {
            id: 'ui:main',
            source: 'menu.ui.json',
            bindings: [],
            stateBindings: [{ node: 'score', key, maxTextBytes: 32 }],
          },
        ],
      }),
      'menu.ui.json': json({
        version: 'native-ui-document/1',
        nodes: [node('title', '计分板', 0), node('score', '初始', 40)],
      }),
      'scripts/ui-parity.ts':
        "export const update={onFixedUpdate(ctx){ctx.writeField('parity:ui','instance:ui','/text','分数'+ctx.tick)}};\n",
    };
    const operations = Object.entries(files).map(([path, content]) =>
      path === scenePath || path === manifestPath
        ? {
            command: 'project.file.write',
            input: { path, content, baseHash: sha(read(path)) },
          }
        : { command: 'project.file.create', input: { path, content } },
    );
    const receipts: unknown[] = [];
    const initial = workspaceFingerprint(project.root);
    const types = await mcp.call<ComponentDescriptor[]>('component.types', {});
    const descriptor = types.find((item) => item.type === 'ui:state');
    assert(descriptor);
    assert.deepEqual(descriptor.fields, uiStateSchema.fields);
    assert.equal(descriptor.runtimeSupport?.state, 'not-selected');
    const humanDescriptor = capabilitiesForProject(project.root, ['ui'])
      .flatMap((c) => c.components)
      .find((c) => c.type === 'ui:state');
    assert.deepEqual(descriptor, humanDescriptor);
    const input = {
      scene: scenePath,
      objectId: 'parity:semantic-ui',
      type: 'ui:state',
    };
    const create = {
      scene: scenePath,
      id: input.objectId,
      name: 'Semantic UI',
    };
    registry.execute('scene.object.create', create);
    registry.execute('scene.component.add', input);
    const humanComponent = JSON.parse(
      read(scenePath),
    ).objects[0].components.find(
      (c: { type: string }) => c.type === 'ui:state',
    );
    assert(humanComponent);
    registry.execute('history.undo');
    registry.execute('history.undo');
    assert.equal(workspaceFingerprint(project.root), initial);
    const semanticProposal = await mcp.call<StudioChangeSet>('change.propose', {
      summary: 'Create native UI state component',
      operations: [
        { command: 'scene.object.create', input: create },
        { command: 'scene.component.add', input },
      ],
    });
    changes.approve(semanticProposal.id);
    await mcp.call<StudioChangeSet>('change.apply', {
      id: semanticProposal.id,
      proposalHash: semanticProposal.proposalHash,
    });
    const aiComponent = JSON.parse(read(scenePath)).objects[0].components.find(
      (c: { type: string }) => c.type === 'ui:state',
    );
    assert.deepEqual(
      { ...aiComponent, id: null },
      { ...humanComponent, id: null },
    );
    registry.execute('history.undo');
    assert.equal(workspaceFingerprint(project.root), initial);
    const semanticReceipt = {
      descriptor,
      semanticProposal: changes.read(semanticProposal.id),
      humanComponent,
      aiComponent,
    };
    receipts.push(semanticReceipt);
    for (const operation of operations)
      registry.execute(operation.command, operation.input);
    const human = Object.fromEntries(
      Object.keys(files).map((p) => [p, read(p)]),
    );
    for (const _operation of operations) registry.execute('history.undo');
    assert.equal(workspaceFingerprint(project.root), initial);
    const proposal = await mcp.call<StudioChangeSet>('change.propose', {
      summary: 'Author native UI and script state',
      operations,
    });
    const reviewed = await mcp.call<StudioChangeSet>('change.read', {
      id: proposal.id,
    });
    assert.equal(workspaceFingerprint(project.root), initial);
    for (const [path, content] of Object.entries(human))
      assert.equal(
        reviewed.files.find((f) => f.path === path)?.afterText,
        content,
        path,
      );
    assert.throws(() => changes.apply(proposal.id), {
      code: 'CHANGESET_APPROVAL_REQUIRED',
    });
    assert.equal(workspaceFingerprint(project.root), initial);
    const approved = changes.approve(proposal.id);
    assert.deepEqual(approved.files, reviewed.files);
    const applied = await mcp.call<StudioChangeSet>('change.apply', {
      id: proposal.id,
      proposalHash: proposal.proposalHash,
    });
    assert.equal(applied.status, 'applied');
    for (const file of approved.files) {
      assert.equal(sha(read(file.path)), file.afterHash);
      assert.equal(read(file.path), human[file.path]);
    }
    const after = workspaceFingerprint(project.root);
    assert.equal(
      componentRuntimeSupport(project.root)('ui:state', true).state,
      'available',
    );
    const authoredManifest = read(manifestPath);
    for (const [selection, expected] of [
      [{ ...manifest, ui: undefined }, 'not-selected'],
      [
        {
          ...manifest,
          ui: { version: 'native-ui-catalog/3', source: 'ui-catalog.json' },
        },
        'not-selected',
      ],
      [
        { ...manifest, version: 'game-project/3', prefabs: undefined },
        'invalid-configuration',
      ],
      [
        {
          ...manifest,
          ui: { version: 'native-ui-catalog/4', source: '../outside.json' },
        },
        'invalid-configuration',
      ],
    ] as const) {
      try {
        writeFileSync(join(project.root, manifestPath), json(selection));
        assert.equal(
          componentRuntimeSupport(project.root)('ui:state', true).state,
          expected,
        );
      } finally {
        writeFileSync(join(project.root, manifestPath), authoredManifest);
      }
    }
    const legacyRoot = mkdtempSync(join(output, 'legacy-'));
    writeFileSync(
      join(legacyRoot, 'project.aigame.json'),
      json({ templates: [] }),
    );
    assert.equal(
      componentRuntimeSupport(legacyRoot)('ui:state', true).state,
      'unsupported',
    );
    assert.equal(workspaceFingerprint(project.root), after);
    const transactionId = changes.read(proposal.id).transactionId;
    const retry = await mcp.call<{ code: string }>(
      'change.apply',
      { id: proposal.id, proposalHash: proposal.proposalHash },
      true,
    );
    assert.equal(retry.code, 'CHANGESET_APPROVAL_REQUIRED');
    assert.equal(workspaceFingerprint(project.root), after);
    assert.equal(changes.read(proposal.id).transactionId, transactionId);
    const writeReceipt = {
      reviewed,
      approved,
      applied: changes.read(proposal.id),
      retry,
    };
    receipts.push(writeReceipt);
    const invalid = await mcp.call<{ code: string }>(
      'change.propose',
      {
        summary: 'Reject partial UI edit',
        operations: [
          {
            command: 'project.file.write',
            input: {
              path: 'menu.ui.json',
              content: files['menu.ui.json']!.replace('计分板', '不应提交'),
              baseHash: sha(read('menu.ui.json')),
            },
          },
          {
            command: 'project.file.create',
            input: { path: 'menu.ui.json', content: '{}' },
          },
        ],
      },
      true,
    );
    assert.equal(invalid.code, 'WORKSPACE_FILE_EXISTS');
    assert.equal(workspaceFingerprint(project.root), after);
    const stale = await mcp.call<StudioChangeSet>('change.propose', {
      summary: 'Stale UI title',
      operations: [
        {
          command: 'project.file.write',
          input: {
            path: 'menu.ui.json',
            content: files['menu.ui.json']!.replace('计分板', '旧修改'),
            baseHash: sha(read('menu.ui.json')),
          },
        },
      ],
    });
    changes.approve(stale.id);
    registry.execute('project.file.write', {
      path: 'menu.ui.json',
      content: files['menu.ui.json']!.replace('计分板', '新修改'),
      baseHash: sha(read('menu.ui.json')),
    });
    const newer = workspaceFingerprint(project.root);
    const rejected = await mcp.call<{ code: string }>(
      'change.apply',
      { id: stale.id, proposalHash: stale.proposalHash },
      true,
    );
    assert.equal(rejected.code, 'CHANGESET_BASE_CHANGED');
    assert.equal(workspaceFingerprint(project.root), newer);
    registry.execute('history.undo');
    assert.equal(workspaceFingerprint(project.root), after);
    const checkpoints: unknown[] = [];
    const processes: number[] = [];
    const uiStates = [];
    for (let trial = 0; trial < 3; trial++) {
      options.signal?.throwIfAborted();
      const native = await NativeProjectSession.open(
        project.root,
        options.runtimeExecutable,
        { render: true, signal: options.signal },
      );
      ownedGame = native;
      try {
        options.signal?.throwIfAborted();
        assert(native.pid);
        assert(!processes.includes(native.pid));
        processes.push(native.pid);
        const receipt = await native.advance([[], [], []]);
        options.signal?.throwIfAborted();
        assert.equal(receipt.failure, null);
        assert.equal(receipt.next_tick, 3);
        assert.deepEqual(native.uiStateSnapshot('ui:main'), [
          {
            node: 'score',
            fields: { text: '分数2', visible: true, enabled: true },
          },
        ]);
        uiStates.push(native.uiStateSnapshot('ui:main'));
        checkpoints.push(await native.checkpoint());
      } finally {
        await closeGame();
      }
    }
    assert.deepEqual(checkpoints[1], checkpoints[0]);
    assert.deepEqual(checkpoints[2], checkpoints[0]);

    options.signal?.throwIfAborted();
    return {
      correctness: 'PASS',
      qualification: 'NOT_RUN',
      receipts,
      semanticReceipt,
      writeReceipt,
      operations,
      invalid,
      rejected,
      checkpoints,
      processes,
      uiStates,
      projectHashes: Object.fromEntries(
        Object.keys(files).map((p) => [p, sha(read(p))]),
      ),
      scope:
        'Complete UI source transactions and reopened native state; not GPU, physical input, performance or model-autonomous journey',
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
