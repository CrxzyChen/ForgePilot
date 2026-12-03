import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createAuthoringParityMcp } from '../../studio/capabilities/authoring-parity-mcp-client.ts';
import type { ComponentDescriptor } from '../../studio/capabilities/capability-registry.ts';
import type {
  ChangeSetSummary,
  StudioChangeSet,
} from '../../studio/contracts/commands/changesets.ts';
import { ProjectManager } from '../../studio/project/project-manager.ts';
import { StudioChangeSetService } from '../../studio/workspace/changesets/index.ts';
import type { SceneDocument } from '../../studio/contracts/scene-documents.ts';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';

const base = resolve('artifacts/engine-functional/r13-authoring-parity');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const hash = (bytes: Buffer | string) =>
  createHash('sha256').update(bytes).digest('hex');
const inventory = [
  ...new Set([
    ...nativeRuntimeEvidenceSources(),
    ...['studio', 'schemas', 'templates'].flatMap((directory) =>
      readdirSync(directory, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) =>
          join(entry.parentPath, entry.name).replaceAll('\\', '/'),
        ),
    ),
    'scripts/engine/check-r13-authoring-parity.ts',
    'docs/testing/R10-NATIVE-SCENE-RESOURCE-PARITY-v1.json',
    'target/debug/game-runtime.exe',
    'target/debug/kernelctl.exe',
  ]),
].sort();
const fingerprint = () =>
  Object.fromEntries(inventory.map((path) => [path, hash(readFileSync(path))]));
const hashes = fingerprint();
writeFileSync(
  join(output, 'source-hashes.json'),
  JSON.stringify(hashes, null, 2),
);

async function run() {
  const manager = new ProjectManager({
    templateRoot: resolve('templates'),
    storageDirectory: join(output, 'settings'),
    engineVersion: 'test',
  });
  const clients: ReturnType<typeof createAuthoringParityMcp>[] = [];
  const closed = new Set<ReturnType<typeof createAuthoringParityMcp>>();
  const project = manager.createProject({
    parentDirectory: output,
    directoryName: 'project',
    name: 'Native scene resource parity',
    preset: 'empty-2d',
    initializeGit: false,
  });
  const root = project.root;
  const registry = new StudioCommandRegistry({
    projectRoot: root,
    kernelCliPath: resolve('target/debug/kernelctl.exe'),
  });
  const changes = new StudioChangeSetService({
    projectRoot: root,
    kernelCliPath: resolve('target/debug/kernelctl.exe'),
    registry,
  });
  const read = (path: string) => readFileSync(join(root, path), 'utf8');
  const json = (path: string) => JSON.parse(read(path));
  const openClient = () => {
    const next = createAuthoringParityMcp({
      projectRoot: root,
      entry: resolve('studio/server/engine-mcp-server.ts'),
      kernelCliPath: resolve('target/debug/kernelctl.exe'),
      worldRuntimePath: resolve('target/debug/game-runtime.exe'),
      playerPath: resolve('target/debug/ai-game-player.exe'),
    });
    assert(typeof next.pid === 'number' && next.pid > 0);
    assert(!clients.some((client) => client.pid === next.pid));
    clients.push(next);
    return next;
  };
  const close = async (client: ReturnType<typeof createAuthoringParityMcp>) => {
    if (closed.has(client)) return;
    closed.add(client);
    await client.close();
  };
  let client: ReturnType<typeof createAuthoringParityMcp> | undefined;
  const phases: Array<Record<string, unknown>> = [];
  const negatives: Array<Record<string, unknown>> = [];
  let primaryFailure: unknown;
  try {
    assert.equal(json('scripts/runtime.json').version, 'game-project/6');
    assert(existsSync(join(root, 'scripts/runtime.json')));
    const entry = project.manifest.entry.scene;
    const secondary = 'scenes/chapters/second.game.json';
    const duplicate = 'scenes/second-copy.game.json';
    const resource = 'assets/imported/pixel.png';
    const missing = 'assets/imported/missing.png';
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGP4DwQACfsD/fteaysAAAAASUVORK5CYII=',
      'base64',
    );
    mkdirSync(join(root, 'assets/imported'), { recursive: true });
    writeFileSync(join(root, resource), png);
    writeFileSync(
      join(root, 'assets/asset-manifest.json'),
      JSON.stringify(
        {
          schemaVersion: '1.0.0',
          assets: [
            {
              id: 'asset:pixel',
              path: resource,
              status: 'source-changed',
              provenance: {
                kind: 'fixture',
                revision: 'native-scene-resource-parity/1',
              },
            },
          ],
        },
        null,
        2,
      ) + '\n',
    );
    client = openClient();
    const tools = (await client.listTools()).tools.map((tool) => tool.name);
    for (const command of [
      'scene.create',
      'scene.set_startup',
      'scene.rename',
      'scene.duplicate',
      'scene.trash',
      'resource.set_import_settings',
      'resource.reimport',
      'resource.missing',
      'resource.dependencies',
      'resource.repair_reference',
    ])
      assert(tools.includes(command), command);

    type Operation = { command: string; input: Record<string, unknown> };
    const parity = async (name: string, operations: Operation[]) => {
      assert(client);
      const initial = workspaceFingerprint(root);
      const humanResults = operations.map(
        (operation) =>
          registry.execute(operation.command, operation.input).data,
      );
      if (name === 'resource-settings-import') {
        assert.equal(
          (humanResults[0] as { status: string }).status,
          'source-changed',
        );
        assert.equal((humanResults[1] as { status: string }).status, 'ready');
      }
      const human = workspaceFingerprint(root);
      for (const _operation of operations) registry.execute('history.undo');
      assert.equal(workspaceFingerprint(root), initial, `${name}: undo`);
      const summary = await client.call<ChangeSetSummary>('change.propose', {
        summary: name,
        operations,
      });
      const reviewed = await client.call<StudioChangeSet>('change.read', {
        id: summary.id,
      });
      assert.equal(
        workspaceFingerprint(root),
        initial,
        `${name}: readonly preview`,
      );
      assert.equal(reviewed.operations.length, operations.length);
      assert(reviewed.files.length > 0);
      assert.throws(() => changes.apply(summary.id), {
        code: 'CHANGESET_APPROVAL_REQUIRED',
      });
      assert.equal(
        workspaceFingerprint(root),
        initial,
        `${name}: unapproved reject`,
      );
      const stale = await client.call<{ code: string }>(
        'change.apply',
        { id: summary.id, proposalHash: '0'.repeat(64) },
        true,
      );
      assert.equal(stale.code, 'CHANGESET_PROPOSAL_CHANGED');
      assert.equal(workspaceFingerprint(root), initial);
      if (phases.length === 0) {
        await close(client);
        client = openClient();
        assert.deepEqual(
          await client.call('change.read', { id: summary.id }),
          reviewed,
        );
      }
      const approved = changes.approve(summary.id);
      assert.deepEqual(approved.files, reviewed.files);
      const applied = await client.call<ChangeSetSummary>('change.apply', {
        id: summary.id,
        proposalHash: reviewed.proposalHash,
      });
      assert.equal(applied.status, 'applied');
      assert.deepEqual(
        applied.files,
        reviewed.files.map(({ path, beforeHash, afterHash }) => ({
          path,
          beforeHash,
          afterHash,
        })),
      );
      assert.equal(
        workspaceFingerprint(root),
        human,
        `${name}: exact human/MCP parity`,
      );
      for (const file of reviewed.files) {
        assert.equal(
          existsSync(join(root, file.path)),
          file.afterText !== null,
        );
        if (file.afterText !== null) {
          assert.equal(read(file.path), file.afterText);
          assert.equal(hash(read(file.path)), file.afterHash);
        }
      }
      writeFileSync(
        join(output, `phase-${phases.length}.json`),
        JSON.stringify({ reviewed, approved, applied, humanResults }, null, 2),
      );
      phases.push({
        name,
        operations: operations.length,
        initial,
        human,
        applied: workspaceFingerprint(root),
        proposalHash: reviewed.proposalHash,
        approvalHash: approved.approval?.contentHash,
        files: reviewed.files,
      });
    };
    const reject = async (name: string, operation: Operation) => {
      assert(client);
      const before = workspaceFingerprint(root);
      let code: string | undefined;
      assert.throws(
        () => registry.execute(operation.command, operation.input),
        (error) => {
          code = (error as { code?: string }).code;
          return typeof code === 'string';
        },
      );
      assert.equal(workspaceFingerprint(root), before);
      const rejected = await client.call<{ code: string }>(
        'change.propose',
        { summary: name, operations: [operation] },
        true,
      );
      assert.equal(rejected.code, code);
      assert.equal(workspaceFingerprint(root), before);
      negatives.push({
        name,
        code,
        operation,
        before,
        after: workspaceFingerprint(root),
      });
    };

    await parity('startup', [
      {
        command: 'scene.create',
        input: { path: secondary, name: 'Second', space: '2d' },
      },
      { command: 'scene.set_startup', input: { scene: secondary } },
    ]);
    const startup = Object.fromEntries([
      ['project.aigame.json', json('project.aigame.json').entry.scene],
      ['scripts/runtime.json', json('scripts/runtime.json').scene],
      ['settings/project.json', json('settings/project.json').startupScene],
      ...['windows.development.json', 'windows.release.json'].map((name) => [
        `build/${name}`,
        json(`build/${name}`).entry,
      ]),
    ]);
    for (const value of Object.values(startup)) assert.equal(value, secondary);
    await reject('startup-trash', {
      command: 'scene.trash',
      input: { scene: secondary },
    });
    await parity('scene-crud', [
      { command: 'scene.set_startup', input: { scene: entry } },
      {
        command: 'scene.rename',
        input: { scene: secondary, name: 'Second Renamed' },
      },
      {
        command: 'scene.duplicate',
        input: { scene: secondary, path: duplicate, name: 'Second Copy' },
      },
      { command: 'scene.trash', input: { scene: secondary } },
    ]);
    assert(!existsSync(join(root, secondary)));
    assert.equal(json(duplicate).name, 'Second Copy');
    assert.notEqual(
      json(duplicate).id,
      JSON.parse(
        String(
          (phases[0]!.files as StudioChangeSet['files']).find(
            (file) => file.path === secondary,
          )!.afterText,
        ),
      ).id,
    );

    const objectId = `${project.manifest.id.split(':')[1]}:object/stats`;
    const schema = {
      schemaVersion: '2.0.0-alpha.1',
      components: [
        {
          type: 'fixture:health',
          label: 'Health',
          inspectorEditor: 'fixture:compact-stats',
          fields: [
            { name: 'maximum', type: 'number', default: 100 },
            { name: 'current', type: 'number', default: 100 },
          ],
        },
      ],
    };
    await parity('custom-component', [
      {
        command: 'project.file.write',
        input: {
          path: 'capabilities/components.json',
          baseHash: registry.readText('capabilities/components.json').hash,
          content: JSON.stringify(schema, null, 2) + '\n',
        },
      },
      {
        command: 'scene.object.create',
        input: { scene: entry, id: objectId, name: 'Stats' },
      },
      {
        command: 'scene.component.add',
        input: {
          scene: entry,
          objectId,
          type: 'fixture:health',
          data: { current: 75 },
        },
      },
      {
        command: 'scene.component.add',
        input: {
          scene: entry,
          objectId,
          type: 'core:metadata',
          data: { tags: resource },
        },
      },
    ]);
    const components = registry.execute('component.types')
      .data as ComponentDescriptor[];
    assert.deepEqual(await client.call('component.types', {}), components);
    const descriptor = components.find(
      (component) => component.type === 'fixture:health',
    );
    assert.equal(descriptor?.inspectorEditor, 'fixture:compact-stats');
    const scene = json(entry) as SceneDocument;
    const object = scene.objects.find((object) => object.id === objectId)!;
    const health = object.components.find(
      (component) => component.type === 'fixture:health',
    )!;
    const metadata = object.components.find(
      (component) => component.type === 'core:metadata',
    )!;
    assert.deepEqual(health.data, { maximum: 100, current: 75 });
    await reject('unknown-component-field', {
      command: 'scene.component.update',
      input: {
        scene: entry,
        objectId,
        componentId: health.id,
        data: { imaginary: true },
      },
    });
    await parity('resource-settings-import', [
      {
        command: 'resource.set_import_settings',
        input: {
          path: resource,
          settings: { colorSpace: 'srgb', filtering: 'nearest' },
        },
      },
      { command: 'resource.reimport', input: { path: resource } },
    ]);
    const asset = json('assets/asset-manifest.json').assets[0];
    assert.equal(asset.id, 'asset:pixel');
    assert.equal(asset.sha256, hash(png));
    assert.equal(asset.bytes, png.length);
    assert.equal(asset.status, 'ready');
    assert.deepEqual(asset.importSettings, {
      colorSpace: 'srgb',
      filtering: 'nearest',
    });
    assert.deepEqual(asset.provenance, {
      kind: 'fixture',
      revision: 'native-scene-resource-parity/1',
    });
    await parity('missing-resource-reference', [
      {
        command: 'scene.component.update',
        input: {
          scene: entry,
          objectId,
          componentId: metadata.id,
          data: { tags: missing },
        },
      },
    ]);
    const absent = registry.execute('resource.missing').data as Array<{
      path: string;
    }>;
    assert(absent.some((resource) => resource.path === missing));
    assert.deepEqual(await client.call('resource.missing', {}), absent);
    await reject('missing-replacement', {
      command: 'resource.repair_reference',
      input: {
        missingPath: missing,
        replacementPath: 'assets/imported/absent.png',
      },
    });
    await reject('unregistered-reimport', {
      command: 'resource.reimport',
      input: { path: 'assets/imported/absent.png' },
    });
    await parity('resource-reference-repair', [
      {
        command: 'resource.repair_reference',
        input: { missingPath: missing, replacementPath: resource },
      },
    ]);
    assert(
      !(
        registry.execute('resource.missing').data as Array<{ path: string }>
      ).some((resource) => resource.path === missing),
    );
    const dependencies = registry.execute('resource.dependencies', {
      path: resource,
    }).data as { referencedBy: string[] };
    assert(dependencies.referencedBy.includes(entry));
    assert.deepEqual(
      await client.call('resource.dependencies', { path: resource }),
      dependencies,
    );
    const conflictProposal = await client.call<StudioChangeSet>(
      'change.propose',
      {
        summary: 'Scene proposal cannot overwrite a newer human edit',
        operations: [
          {
            command: 'scene.rename',
            input: { scene: entry, name: 'Proposed name' },
          },
        ],
      },
    );
    changes.approve(conflictProposal.id);
    registry.execute('scene.rename', {
      scene: entry,
      name: 'Newer human name',
    });
    const conflictBaseline = workspaceFingerprint(root);
    const conflict = await client.call<{ code: string }>(
      'change.apply',
      {
        id: conflictProposal.id,
        proposalHash: conflictProposal.proposalHash,
      },
      true,
    );
    assert.equal(conflict.code, 'CHANGESET_BASE_CHANGED');
    assert.equal(workspaceFingerprint(root), conflictBaseline);
    registry.execute('history.undo');
    assert.equal(changes.read(conflictProposal.id).status, 'approved');
    const final = workspaceFingerprint(root);
    await close(client);
    client = openClient();
    const inspected = await client.call<{
      path: string;
      source: string;
      hash: string;
    }>('scene.inspect', { path: entry });
    assert.equal(inspected.path, entry);
    assert.equal(inspected.source, read(entry));
    assert.equal(inspected.hash, hash(read(entry)));
    assert.deepEqual(await client.call('component.types', {}), components);
    assert.deepEqual(
      await client.call('resource.dependencies', { path: resource }),
      dependencies,
    );
    assert.equal(workspaceFingerprint(root), final);
    assert.equal(phases.length, 6);
    assert.equal(
      phases.reduce((count, phase) => count + Number(phase.operations), 0),
      14,
    );
    assert.equal(negatives.length, 4);
    assert.equal(clients.length, 3);
    const rejectedProposal = await client.call<StudioChangeSet>(
      'change.propose',
      {
        summary: 'Rejected scene review remains addressable',
        operations: [
          {
            command: 'scene.rename',
            input: { scene: entry, name: 'Rejected' },
          },
        ],
      },
    );
    changes.reject(rejectedProposal.id);
    const rejectedApply = await client.call<{ code: string }>(
      'change.apply',
      { id: rejectedProposal.id, proposalHash: rejectedProposal.proposalHash },
      true,
    );
    assert.equal(rejectedApply.code, 'CHANGESET_APPROVAL_REQUIRED');
    assert.equal(workspaceFingerprint(root), final);
    const audit = read('.aigame/audit.jsonl')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    for (const phase of phases) {
      for (const action of [
        'changeset.propose',
        'changeset.approve',
        'changeset.apply',
      ])
        assert(
          audit.some(
            (record) =>
              record.action === action &&
              record.proposalHash === phase.proposalHash &&
              record.status === 'ok',
          ),
        );
    }
    assert(
      audit.some(
        (record) =>
          record.changeId === rejectedProposal.id &&
          record.action === 'changeset.reject' &&
          record.status === 'rejected',
      ),
    );
    return {
      status: 'PASS',
      fixtureRevision: 'r13-current-sdk-authoring-parity/1',
      qualification: 'NOT_RUN',
      output,
      projectRoot: root,
      entry,
      startup,
      phases,
      negatives,
      rejectedReview: {
        id: rejectedProposal.id,
        rejectedApply,
        conflict,
        audit,
      },
      auditScope:
        'durable proposal, human approval/rejection and transaction records; structured stale/invalid receipts retained by this gate; universal per-error audit is not qualified here',
      processes: clients.map((client) => client.pid),
      descriptor,
      asset,
      dependencies,
      resourceHash: hash(png),
      finalFingerprint: final,
      remainingTestRefs: ['check:p17:authoring', 'check:p19:capabilities'],
    };
  } catch (error) {
    primaryFailure = error;
    throw error;
  } finally {
    // Close all owned transports even if one fails; a close failure rejects the run.
    const results = await Promise.allSettled(clients.map(close));
    registry.dispose();
    manager.closeProject();
    const failed = results.find((result) => result.status === 'rejected');
    await (failed?.status === 'rejected'
      ? Promise.reject(
          primaryFailure
            ? new AggregateError(
                [primaryFailure, failed.reason],
                'Scenario and cleanup failed',
              )
            : failed.reason,
        )
      : Promise.resolve());
  }
}

try {
  const result = await run();
  assert.deepEqual(fingerprint(), hashes, 'Authoring inputs changed');
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify({ ...result, hashes, hashesVerified: true }, null, 2),
  );
  console.log('PASS R13 current SDK scene/resource parity', output);
} catch (error) {
  writeFileSync(
    join(output, 'failure.json'),
    JSON.stringify(
      {
        status: 'FAIL',
        error:
          error instanceof Error
            ? { message: error.message, stack: error.stack }
            : String(error),
      },
      null,
      2,
    ),
  );
  throw error;
}
