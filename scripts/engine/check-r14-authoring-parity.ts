import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createMotionFixture, motionBodyId } from './motion-fixture.ts';
import { runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { createAuthoringParityMcp } from '../../studio/capabilities/authoring-parity-mcp-client.ts';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../../studio/workspace/changesets/index.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import type {
  StudioChangeSet,
  ChangeSetSummary,
} from '../../studio/contracts/commands/changesets.ts';
import { ProjectError } from '../../studio/contracts/project.ts';

mkdirSync('artifacts/engine-functional/r14-authoring-parity', {
  recursive: true,
});
const output = mkdtempSync(
  resolve('artifacts/engine-functional/r14-authoring-parity/run-'),
);
const fixture = createMotionFixture(output, 'authoring'),
  files = [...fixture.files];
const kernel = resolve('target/debug/kernelctl.exe'),
  runtime = resolve('target/debug/game-runtime.exe'),
  player = resolve('target/debug/ai-game-player.exe');
function raw(name: string, value: unknown) {
  const path = join(output, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  files.push(path);
  return path;
}
const manifestPath = join(fixture.root, 'scripts/runtime.json'),
  manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
manifest.physics.version = 'native-scene-physics/2';
manifest.physics.layers.forEach((layer: { restitution: number }) => {
  layer.restitution = 0;
});
writeFileSync(manifestPath, JSON.stringify(manifest));
const registry = new StudioCommandRegistry({
  projectRoot: fixture.root,
  kernelCliPath: kernel,
  worldRuntimePath: runtime,
});
const changes = new StudioChangeSetService({
  projectRoot: fixture.root,
  kernelCliPath: kernel,
  registry,
});
const client = createAuthoringParityMcp({
  projectRoot: fixture.root,
  entry: resolve('studio/server/engine-mcp-server.ts'),
  kernelCliPath: kernel,
  worldRuntimePath: runtime,
  playerPath: player,
});
try {
  await runEngineGate(
    'R14',
    'r14-physics-navigation/1',
    'authoring-parity',
    'PARTIAL_IMPLEMENTATION_NOT_ACCEPTED',
    [
      {
        id: 'actual-human-and-mcp-approved-physical-component-navigation-source-parity',
        async run() {
          const initial = workspaceFingerprint(fixture.root);
          const originalRevision = prepareNativeProjectDefinition(fixture.root)
            .command.project_revision;
          const navigation = JSON.parse(
            readFileSync(join(fixture.root, 'navigation/main.json'), 'utf8'),
          );
          navigation.config.slope_degrees = 44;
          const operations = [
            {
              command: 'scene.component.update',
              input: {
                scene: fixture.scenes[1]!,
                objectId: motionBodyId(113),
                componentId: 'instance:r',
                data: { mass: 2 },
              },
            },
            {
              command: 'project.file.write',
              input: {
                path: 'navigation/main.json',
                baseHash: registry.readText('navigation/main.json').hash,
                content: JSON.stringify(navigation, null, 2) + '\n',
              },
            },
          ];
          const human = operations.map((op) =>
            registry.execute(op.command, op.input),
          );
          const humanFingerprint = workspaceFingerprint(fixture.root);
          assert.notEqual(humanFingerprint, initial);
          for (const _op of operations) registry.execute('history.undo');
          assert.equal(workspaceFingerprint(fixture.root), initial);
          const summary = await client.call<ChangeSetSummary>(
            'change.propose',
            { summary: 'R14 physical mass and navigation source', operations },
          );
          const reviewed = await client.call<StudioChangeSet>('change.read', {
            id: summary.id,
          });
          assert.equal(workspaceFingerprint(fixture.root), initial);
          assert.equal(reviewed.operations.length, 2);
          assert.equal(reviewed.files.length, 2);
          assert.throws(() => changes.apply(summary.id), {
            code: 'CHANGESET_APPROVAL_REQUIRED',
          });
          assert.equal(workspaceFingerprint(fixture.root), initial);
          const stale = await client.call<{ code: string }>(
            'change.apply',
            { id: summary.id, proposalHash: '0'.repeat(64) },
            true,
          );
          assert.equal(stale.code, 'CHANGESET_PROPOSAL_CHANGED');
          const approved = changes.approve(summary.id);
          assert.deepEqual(approved.files, reviewed.files);
          const applied = await client.call<ChangeSetSummary>('change.apply', {
            id: summary.id,
            proposalHash: reviewed.proposalHash,
          });
          assert.equal(applied.status, 'applied');
          assert.equal(workspaceFingerprint(fixture.root), humanFingerprint);
          const definition = prepareNativeProjectDefinition(fixture.root);
          assert.notEqual(
            definition.command.project_revision,
            originalRevision,
          );
          assert.equal(definition.command.physics!.world.bodies.length, 256);
          assert.equal(definition.command.navigation!.agents.length, 64);
          assert.equal(definition.command.navigation!.config.slope_degrees, 44);
          raw('human-ai-parity', {
            operations,
            human,
            reviewed,
            approved,
            applied,
            initial,
            humanFingerprint,
            appliedFingerprint: workspaceFingerprint(fixture.root),
            originalRevision,
            currentRevision: definition.command.project_revision,
          });
          return {
            operations: 2,
            files: 2,
            exactSemanticBytes: true,
            sourceRevisionChanged: true,
            unapprovedRejected: true,
            staleHashRejected: true,
            bodies: 256,
            agents: 64,
            proposal: summary.id,
            scope:
              'Real MCP proposal/review plus application-policy approval and authoring transaction; no autonomous model gameplay journey claim',
          };
        },
      },
      {
        id: 'actual-invalid-and-stale-motion-authoring-reject-without-mutation',
        async run() {
          const rows = [];
          for (const operation of [
            {
              command: 'scene.component.update',
              input: {
                scene: fixture.scenes[1]!,
                objectId: motionBodyId(113),
                componentId: 'instance:r',
                data: { unknownPhysicalField: true },
              },
            },
            {
              command: 'project.file.write',
              input: {
                path: 'navigation/main.json',
                baseHash: '0'.repeat(64),
                content: '{}',
              },
            },
            {
              command: 'project.file.write',
              input: { path: '../outside.json', content: '{}' },
            },
          ]) {
            const before = workspaceFingerprint(fixture.root);
            let code: string | undefined;
            assert.throws(
              () => registry.execute(operation.command, operation.input),
              (error) => {
                assert(error instanceof ProjectError);
                code = error.code;
                return true;
              },
            );
            assert(code);
            const remote = await client.call<{ code: string }>(
              'change.propose',
              { summary: 'Reject invalid R14 write', operations: [operation] },
              true,
            );
            assert.equal(remote.code, code);
            assert.equal(workspaceFingerprint(fixture.root), before);
            rows.push({ operation, code, unchanged: true });
          }
          raw('negative-authoring', rows);
          return {
            rows,
            sourceFilesUnchanged: true,
            actualApprovalValidationTransactions: true,
          };
        },
      },
    ],
    [
      'scripts/engine/check-r14-authoring-parity.ts',
      'scripts/engine/motion-fixture.ts',
      'docs/design/R14-PHYSICS-NAVIGATION-CONTRACT.json',
      'docs/design/R14-PHYSICS-CONTENT-V2.json',
      kernel,
      runtime,
      player,
      ...nativeRuntimeEvidenceSources(),
      ...[
        'studio/workspace',
        'studio/server',
        'studio/capabilities',
        'schemas',
        'templates',
      ].flatMap((directory) =>
        readdirSync(directory, { recursive: true, withFileTypes: true })
          .filter((e) => e.isFile())
          .map((e) => join(e.parentPath, e.name)),
      ),
    ],
    () => files,
  );
} finally {
  await client.close();
  await registry.executeAsync('runtime.stop');
  registry.dispose();
}
