import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import {createControllerAttachmentProjectFixture} from './controller-attachment-project-fixture.ts';
import {controllerSha} from './controller-project-resource-fixture.ts';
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

mkdirSync('artifacts/engine-functional/r15-authoring-parity', {
  recursive: true,
});
const output = mkdtempSync(
  resolve('artifacts/engine-functional/r15-authoring-parity/run-'),
);
const fixture = createControllerAttachmentProjectFixture(output),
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
    'R15',
    'r15-render-animation/1',
    'authoring-parity',
    'PARTIAL_IMPLEMENTATION_NOT_ACCEPTED',
    [
      {
        id: 'actual-human-and-mcp-approved-render-parameter-and-controller-pins-parity',
        async run() {
          const initial = workspaceFingerprint(fixture.root);
          const originalRevision = prepareNativeProjectDefinition(fixture.root)
            .command.project_revision;
          const document=structuredClone(fixture.document);
          document.attachments.bindings[31].localMatrix[12]=.125;
          const content=JSON.stringify(document,null,2)+'\n';
          const manifest={...fixture.manifest,animation:{...fixture.manifest.animation,controllerHash:controllerSha(content)}};
          const operations=[
            {command:'scene.component.update',input:{scene:fixture.manifest.scene,objectId:'actor:31',componentId:'instance:deformation',data:{morphB:.25}}},
            {command:'scene.component.update',input:{scene:fixture.manifest.scene,objectId:'static:mesh-0',componentId:fixture.scene.objects.find(o=>o.id==='static:mesh-0')!.components.find(c=>c.type==='render:material')!.id,data:{roughness:.6}}},
            {command:'project.file.write',input:{path:'animations/controllers.json',baseHash:registry.readText('animations/controllers.json').hash,content}},
            {command:'project.file.write',input:{path:'scripts/runtime.json',baseHash:registry.readText('scripts/runtime.json').hash,content:JSON.stringify(manifest,null,2)+'\n'}},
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
            { summary: 'R15 material, morph parameter and coherent controller resource pins', operations },
          );
          const reviewed = await client.call<StudioChangeSet>('change.read', {
            id: summary.id,
          });
          assert.equal(workspaceFingerprint(fixture.root), initial);
          assert.equal(reviewed.operations.length, 4);
          assert.equal(reviewed.files.length, 3);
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
          assert.equal(definition.command.physics!.world.bodies.length, 32);
          assert.equal(definition.controllerAttachments!.bindings[31]!.localMatrix[12],.125);
          assert.equal(definition.command.components.find(([k])=>k.object==='actor:31'&&k.component==='instance:deformation')![1].value.morphB,.25);
          const audit=readFileSync(join(fixture.root,'.aigame/audit.jsonl'),'utf8').trim().split('\n').map(line=>JSON.parse(line));
          for(const action of ['changeset.propose','changeset.approve','changeset.apply'])assert(audit.some(row=>row.action===action&&row.changeId===summary.id&&row.proposalHash===reviewed.proposalHash&&row.status==='ok'),'Missing audit '+action);
          raw('audit',audit);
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
            operations: 4,
            files: 3,
            exactSemanticBytes: true,
            sourceRevisionChanged: true,
            unapprovedRejected: true,
            staleHashRejected: true,
            bodies: 32,
            followers:32,
            proposal: summary.id,
            scope:
              'Real MCP proposal/review plus application-policy approval and authoring transaction; no autonomous model gameplay journey claim',
          };
        },
      },
      {
        id: 'actual-invalid-and-stale-controller-authoring-reject-without-mutation',
        async run() {
          const rows = [];
          for (const operation of [
            {
              command: 'scene.component.update',
              input: {
                scene: fixture.manifest.scene,
                objectId: 'actor:31',
                componentId: 'instance:deformation',
                data: { unknownDeformationField: true },
              },
            },
            {
              command: 'project.file.write',
              input: {
                path: 'animations/controllers.json',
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
              { summary: 'Reject invalid R15 write', operations: [operation] },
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
      'scripts/engine/check-r15-authoring-parity.ts',
      'scripts/engine/controller-attachment-project-fixture.ts',
      'docs/design/R15-INTEGRATION-CONTRACT.json',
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
