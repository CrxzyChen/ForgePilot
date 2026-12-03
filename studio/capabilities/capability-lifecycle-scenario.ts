import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ProjectManager } from '../project/project-manager.ts';
import { StudioCommandRegistry } from '../workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../workspace/changesets/index.ts';
import { workspaceFingerprint } from '../workspace/workspace-fingerprint.ts';
import type { StudioChangeSet, ChangeSetSummary } from '../contracts/commands/changesets.ts';
import type { CapabilityDescriptor, ComponentDescriptor } from './capability-registry.ts';
import type { AuthoringParityMcp } from './authoring-parity-scenario.ts';

type Client = AuthoringParityMcp & { readonly pid: number | undefined };

/** Host-owned native capability transactions and restart/recovery fixture. */
export async function runCapabilityLifecycleScenario(options: {
  output: string;
  templateRoot: string;
  kernelCliPath: string;
  createMcp: (projectRoot: string) => Client;
  signal?: AbortSignal;
}) {
  options.signal?.throwIfAborted();
  const hash = (bytes: string | Buffer) =>
    createHash('sha256').update(bytes).digest('hex');
  const manager = new ProjectManager({
    templateRoot: options.templateRoot,
    storageDirectory: join(options.output, 'settings'),
    engineVersion: 'test',
  });
  const registries = new Set<StudioCommandRegistry>();
  const disposed = new Set<StudioCommandRegistry>();
  const clients = new Map<Client, Promise<void> | undefined>();
  const dispose = (registry: StudioCommandRegistry) => {
    if (disposed.has(registry)) return;
    disposed.add(registry);
    registry.dispose();
  };
  const close = (client: Client) => {
    let pending = clients.get(client);
    if (!pending) {
      pending = Promise.resolve().then(() => client.close());
      clients.set(client, pending);
    }
    return pending;
  };
  const cancel = () => {
    for (const registry of registries) dispose(registry);
    for (const client of clients.keys()) void close(client).catch(() => {});
  };
  options.signal?.addEventListener('abort', cancel, { once: true });
  try {
    const project = manager.createProject({
      parentDirectory: options.output,
      directoryName: 'project',
      name: 'Capability lifecycle',
      preset: 'empty-2d',
      initializeGit: false,
    });
    const openRegistry = () => {
      options.signal?.throwIfAborted();
      const registry = new StudioCommandRegistry({
        projectRoot: project.root,
        kernelCliPath: options.kernelCliPath,
      });
      registries.add(registry);
      return registry;
    };
    const processes: number[] = [];
    const openClient = () => {
      options.signal?.throwIfAborted();
      const client = options.createMcp(project.root);
      clients.set(client, undefined);
      assert(
        typeof client.pid === 'number' &&
          Number.isSafeInteger(client.pid) &&
          client.pid > 0,
      );
      assert(!processes.includes(client.pid));
      processes.push(client.pid);
      return client;
    };
    const call = async <T>(
      client: Client,
      name: string,
      input: Record<string, unknown>,
      error = false,
    ): Promise<T> => {
      options.signal?.throwIfAborted();
      const result = await client.call<T>(name, input, error);
      options.signal?.throwIfAborted();
      return result;
    };
    const read = (path: string) =>
      readFileSync(join(project.root, path), 'utf8');
    let registry = openRegistry();
    let client = openClient();
    let changes = new StudioChangeSetService({
      projectRoot: project.root,
      kernelCliPath: options.kernelCliPath,
      registry,
    });
    const original = workspaceFingerprint(project.root);
    const originalManifest = read('project.aigame.json');
    const originalSelection = read('scripts/runtime.json');
    const originalCapabilities = registry
      .snapshot()
      .capabilities!.map((c) => c.id);
    const operations = [
      { command: 'capability.set', input: { id: '3d', enabled: true } },
      { command: 'capability.set', input: { id: 'ui', enabled: true } },
      {
        command: 'project.file.create',
        input: {
          path: 'capability-note.json',
          content: '{"fixture":"capability-lifecycle/1"}\n',
        },
      },
    ];
    for (const operation of operations)
      registry.execute(operation.command, operation.input);
    const human = {
      'project.aigame.json': read('project.aigame.json'),
      'capability-note.json': read('capability-note.json'),
    };
    assert.equal(read('scripts/runtime.json'), originalSelection);
    for (const _operation of operations) registry.execute('history.undo');
    assert.equal(workspaceFingerprint(project.root), original);
    const proposal = await call<StudioChangeSet>(client, 'change.propose', {
      summary: 'Enable native authoring capabilities',
      operations,
    });
    const reviewed = await call<StudioChangeSet>(client, 'change.read', {
      id: proposal.id,
    });
    assert.equal(workspaceFingerprint(project.root), original);
    for (const [path, bytes] of Object.entries(human))
      assert.equal(
        reviewed.files.find((f) => f.path === path)?.afterText,
        bytes,
      );
    assert.throws(() => changes.apply(proposal.id), {
      code: 'CHANGESET_APPROVAL_REQUIRED',
    });
    assert.equal(workspaceFingerprint(project.root), original);
    await close(client);
    client = openClient();
    assert.deepEqual(
      await call(client, 'change.read', { id: proposal.id }),
      reviewed,
    );
    dispose(registry);
    registry = openRegistry();
    changes = new StudioChangeSetService({
      projectRoot: project.root,
      kernelCliPath: options.kernelCliPath,
      registry,
    });
    const approved = changes.approve(proposal.id);
    assert.deepEqual(approved.files, reviewed.files);
    const applied = await call<StudioChangeSet>(client, 'change.apply', {
      id: proposal.id,
      proposalHash: proposal.proposalHash,
    });
    assert.equal(applied.status, 'applied');
    for (const f of reviewed.files)
      assert.equal(hash(read(f.path)), f.afterHash);
    const committed = workspaceFingerprint(project.root);
    const retry = await call<{ code: string }>(
      client,
      'change.apply',
      { id: proposal.id, proposalHash: proposal.proposalHash },
      true,
    );
    assert.equal(retry.code, 'CHANGESET_APPROVAL_REQUIRED');
    assert.equal(workspaceFingerprint(project.root), committed);
    const capabilities = await call<{ capabilities: CapabilityDescriptor[] }>(
      client,
      'capabilities.list',
      {},
    );
    assert.deepEqual(
      capabilities.capabilities,
      registry.snapshot().capabilities,
    );
    assert.deepEqual(
      capabilities.capabilities.map((c) => c.id),
      ['core', '2d', '3d', 'ui'],
    );
    const components = await call<ComponentDescriptor[]>(
      client,
      'component.types',
      {},
    );
    assert.deepEqual(components, registry.execute('component.types').data);
    assert.equal(
      components.find((c) => c.type === 'ui:state')?.runtimeSupport?.state,
      'not-selected',
    );
    assert.equal(read('scripts/runtime.json'), originalSelection);
    const skills: Array<{ capability: string; path: string; sha256: string }> =
      [];
    for (const capability of capabilities.capabilities) {
      assert.equal(capability.contract?.implementation, 'partial');
      assert.equal(capability.admission?.declaration, 'INCOMPLETE');
      const humanSkill = registry.readText(capability.skill);
      const aiSkill = await call<typeof humanSkill>(
        client,
        'project.read_file',
        { path: capability.skill },
      );
      assert.deepEqual(aiSkill, humanSkill);
      assert(
        /^---\r?\n/u.test(humanSkill.source) && humanSkill.source.length > 100,
      );
      skills.push({
        capability: capability.id,
        path: capability.skill,
        sha256: hash(humanSkill.source),
      });
    }
    registry.execute('project.file.create', {
      path: 'unrelated.txt',
      content: 'Keep unrelated work.\n',
    });
    const beforeInverse = workspaceFingerprint(project.root);
    const inverseSummary = await call<ChangeSetSummary>(
      client,
      'change.propose_rollback',
      {
        id: applied.id,
        expectedProposalHash: applied.proposalHash,
        summary: 'Revert only capability transaction',
      },
    );
    const inverse = await call<StudioChangeSet>(client, 'change.read', {
      id: inverseSummary.id,
    });
    assert.equal(inverse.proposalHash, inverseSummary.proposalHash);
    assert.equal(workspaceFingerprint(project.root), beforeInverse);
    assert.equal(inverse.status, 'awaitingApproval');
    assert(!inverse.files.some((f) => f.path === 'unrelated.txt'));
    for (const f of inverse.files) {
      const forward = reviewed.files.find(
        (candidate) => candidate.path === f.path,
      )!;
      assert(forward);
      assert.equal(f.afterText, forward.beforeText);
      assert.equal(f.beforeText, forward.afterText);
    }
    changes.approve(inverse.id);
    const rolledBack = await call<StudioChangeSet>(client, 'change.apply', {
      id: inverse.id,
      proposalHash: inverse.proposalHash,
    });
    assert.equal(rolledBack.status, 'applied');
    assert.equal(read('project.aigame.json'), originalManifest);
    assert(!existsSync(join(project.root, 'capability-note.json')));
    assert.equal(read('unrelated.txt'), 'Keep unrelated work.\n');
    await close(client);
    dispose(registry);
    registry = openRegistry();
    client = openClient();
    assert.deepEqual(
      (
        await call<{ capabilities: CapabilityDescriptor[] }>(
          client,
          'capabilities.list',
          {},
        )
      ).capabilities.map((c) => c.id),
      originalCapabilities,
    );
    assert.equal(read('scripts/runtime.json'), originalSelection);
    const beforeInvalid = workspaceFingerprint(project.root);
    const invalid = await call<{ code: string }>(
      client,
      'change.propose',
      {
        summary: 'Reject partial capability change',
        operations: [
          operations[0],
          {
            command: 'capability.set',
            input: { id: 'unknown-capability', enabled: true },
          },
        ],
      },
      true,
    );
    assert.equal(invalid.code, 'CAPABILITY_UNKNOWN');
    assert.equal(workspaceFingerprint(project.root), beforeInvalid);
    await close(client);
    dispose(registry);
    // Fault injection only: mimic interruption between two authoritative file replacements.
    const before = [
      { path: 'project.aigame.json', content: originalManifest },
      { path: 'unrelated.txt', content: read('unrelated.txt') },
    ];
    const after = [
      { path: 'project.aigame.json', content: human['project.aigame.json'] },
      { path: 'unrelated.txt', content: 'Interrupted write.\n' },
    ];
    const journal = join(
      project.root,
      '.aigame/local/pending-workspace-transaction.json',
    );
    writeFileSync(
      journal,
      JSON.stringify({
        schemaVersion: '1.0.0',
        phase: 'prepared',
        entry: {
          id: 'fixture:interrupted-capabilities',
          label: 'Interrupted capability write',
          createdAt: new Date(0).toISOString(),
          before,
          after,
        },
      }),
    );
    writeFileSync(join(project.root, 'project.aigame.json'), after[0]!.content);
    assert.notEqual(workspaceFingerprint(project.root), beforeInvalid);
    registry = openRegistry();
    assert.equal(workspaceFingerprint(project.root), beforeInvalid);
    assert(!existsSync(journal));
    dispose(registry);
    registry = openRegistry();
    assert.equal(workspaceFingerprint(project.root), beforeInvalid);
    assert.deepEqual(
      registry.snapshot().capabilities!.map((c) => c.id),
      originalCapabilities,
    );
    options.signal?.throwIfAborted();
    return {
      correctness: 'PASS',
      qualification: 'NOT_RUN',
      operations,
      reviewed,
      approved,
      applied,
      retry,
      capabilities: capabilities.capabilities,
      skills,
      inverse,
      rolledBack,
      invalid,
      processes,
      sourceHashes: {
        original,
        committed,
        restored: beforeInvalid,
        selection: hash(originalSelection),
      },
      recovery: {
        kind: 'injected-prepared-journal',
        files: 2,
        partialAfterImages: 1,
        restored: true,
        journalRemoved: true,
        idempotent: true,
      },
      scope:
        'Game capability metadata transactions, actual MCP process restart, inverse isolation and injected journal recovery; not full P17/P19 replacement or runtime qualification',
    };
  } catch (error) {
    options.signal?.throwIfAborted();
    throw error;
  } finally {
    options.signal?.removeEventListener('abort', cancel);
    const cleanup = await Promise.allSettled([...clients.keys()].map(close));
    try {
      for (const registry of registries) dispose(registry);
    } finally {
      manager.closeProject();
    }
    const failure = cleanup.find((result) => result.status === 'rejected');
    await (failure?.status === 'rejected'
      ? Promise.reject(failure.reason)
      : Promise.resolve());
  }
}
