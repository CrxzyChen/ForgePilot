import { createAssetCommandContext, dispatchBrokerCommand } from '../studio/commands/host-contexts.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioAssetJobBroker } from '../studio/workspace/asset-jobs/index.ts';
import { assetCommands, bridgedAssetCommands } from '../studio/commands/domains/asset-jobs.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';

const output = mkdtempSync(resolve('artifacts/r9-asset-domain-'));
mkdirSync(join(output, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const { root } = manager.createProject({
  parentDirectory: join(output, 'projects'),
  directoryName: 'game',
  name: 'Asset domain',
  preset: 'empty-3d',
  initializeGit: false,
});
const registry = new StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
});
const png =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aHn0AAAAASUVORK5CYII=';
let requests = 0;
const jobs = new StudioAssetJobBroker({
  projectRoot: root,
  registry,
  getCredentialRef: () => 'credential:synthetic',
  getProviderConnection: () => ({
    credentialRef: 'credential:synthetic',
    apiHost: 'http://127.0.0.1:43929/v1',
  }),
  resolveCredential: () => 'SYNTHETIC_NOT_A_SECRET',
  fetchImpl: async () => {
    requests++;
    return Response.json({ data: [{ b64_json: png }] });
  },
});
const assets = () => registry.snapshot().assets;
const context = createAssetCommandContext(jobs, assets);
const authorized = createAssetCommandContext(jobs, assets, 'codex');
const human = createAssetCommandContext(jobs, assets, 'human');
const brokerServices = {
  jobs: () => jobs,
  assets,
  changes: () => {
    throw Error('Unexpected changes service');
  },
};
const run = (command, input, host = context) =>
  assetCommands.execute(command, input, host);
const generation = {
  kind: 'image',
  providerId: 'openai',
  modelId: 'gpt-image-2',
  prompt: 'Local contract fixture',
  outputName: 'domain.png',
  variants: 1,
};
try {
  const frozen = JSON.parse(
    readFileSync('docs/refactoring/ROUND-09-MODULE-BASELINE.json', 'utf8'),
  ).commands.assetJobs;
  const ordered = (values) => [...values].sort((a, b) => a.localeCompare(b));
  assert.deepEqual(ordered(assetCommands.commands), ordered(frozen));
  assert.equal(bridgedAssetCommands.size, 12);
  for (const name of [
    'asset.list',
    'asset.inspect',
    'asset.approve',
    'asset.select',
  ])
    assert.equal(bridgedAssetCommands.has(name), false);
  for (const command of assetCommands.commands)
    await assert.rejects(
      async () => run(command, { credentialRef: 'injected' }),
      (error) => error.code === 'ASSET_BROKER_ARGUMENT_INVALID',
    );
  for (const key of [
    'credentialRef',
    'completionRunId',
    'planStepId',
    'toolCallId',
  ])
    await assert.rejects(
      async () =>
        run('asset.generate', { ...generation, [key]: 'injected' }, authorized),
      (error) => error.code === 'ASSET_BROKER_ARGUMENT_INVALID',
    );
  await assert.rejects(
    async () => run('asset.generate', generation),
    (error) => error.code === 'ASSET_TOOL_AUTHORITY_REQUIRED',
  );
  for (const command of ['asset.retry', 'asset.resume'])
    await assert.rejects(
      async () => run(command, { id: 'unowned' }),
      (error) => error.code === 'ASSET_TOOL_AUTHORITY_REQUIRED',
    );
  await assert.rejects(
    async () =>
      run('asset.regenerate', {
        id: 'unowned',
        candidateId: 'unowned',
        instruction: 'retry',
      }),
    (error) => error.code === 'ASSET_TOOL_AUTHORITY_REQUIRED',
  );
  assert.equal(jobs.list().length, 0);
  assert.equal(requests, 0);
  assert.equal(
    (
      await run('asset.estimate', {
        kind: 'image',
        providerId: 'openai',
        modelId: 'gpt-image-2',
      })
    ).modelId,
    'gpt-image-2',
  );
  assert((await run('asset.provider_health', {})).providers.length);
  const generated = await run('asset.generate', generation, authorized);
  assert.equal(generated.status, 'awaitingReview');
  assert.equal(requests, 1);
  const candidateId = generated.candidates[0].id;
  const inspection = await run('asset.inspect_candidate', {
    id: generated.id,
    candidateId,
  });
  assert.equal(inspection.image.data, png);
  assert.equal(inspection.subjectiveListening, false);
  await run('asset.recommend', {
    id: generated.id,
    candidateId,
    reasons: ['Fixture inspected'],
  });
  assert.equal(jobs.list()[0].candidates[0].reviewState, 'awaitingReview');
  const regenerated = await run(
    'asset.regenerate',
    { id: generated.id, candidateId, instruction: 'Fixture alternate' },
    authorized,
  );
  assert.equal(regenerated.status, 'awaitingReview');
  assert.equal(requests, 2);
  const waiting = jobs.submit({ ...generation, outputName: 'cancel.png' });
  assert.equal(
    (await run('asset.cancel', { id: waiting.id })).status,
    'cancelled',
  );
  const candidateRoot = join(root, '.aigame', 'local', 'asset-candidates');
  mkdirSync(candidateRoot, { recursive: true });
  const sourcePath = join(candidateRoot, 'tool.png');
  writeFileSync(sourcePath, Buffer.from(png, 'base64'));
  const registration = {
    ...generation,
    sourcePath,
    expectedSha256: createHash('sha256')
      .update(Buffer.from(png, 'base64'))
      .digest('hex'),
    toolCallId: 'tool-call:r9/domain',
    idempotencyKey: 'idem:r9_domain',
  };
  delete registration.variants;
  const registered = await run('asset.register_tool_output', registration);
  assert.equal(registered.status, 'awaitingReview');
  assert.equal(
    (await run('asset.register_tool_output', registration)).id,
    registered.id,
  );
  assert.equal(
    requests,
    2,
    'Registering external output must not call a provider',
  );
  const direct = await run('asset.job_list', {});
  assert.deepEqual(
    callImportMcp(root, 'asset.job_list', {}),
    JSON.parse(JSON.stringify(direct)),
  );
  const invalid = callImportMcp(
    root,
    'asset.generate',
    { ...generation, credentialRef: 'injected' },
    { expectError: true },
  );
  assert.equal(invalid.code, 'ASSET_BROKER_ARGUMENT_INVALID');
  const uiJob = jobs.submit({ ...generation, outputName: 'native.png' });
  const uiDone = await run('asset.resume', { id: uiJob.id }, human);
  assert.equal(uiDone.approval.approvedBy, 'human');
  assert.equal(uiDone.status, 'awaitingReview');
  const toolDone = await dispatchBrokerCommand(
    'asset.generate',
    { ...generation, outputName: 'tool.png' },
    brokerServices,
  );
  assert.equal(toolDone.approval.approvedBy, 'codex');
  assert.equal(toolDone.status, 'awaitingReview');
  assert(
    uiDone.candidates.every(
      (candidate) => candidate.reviewState === 'awaitingReview',
    ),
  );
  assert(
    toolDone.candidates.every(
      (candidate) => candidate.reviewState === 'awaitingReview',
    ),
  );
  let forbiddenServiceCalls = 0;
  const deniedServices = {
    jobs: () => {
      forbiddenServiceCalls++;
      return jobs;
    },
    changes: () => {
      forbiddenServiceCalls++;
      throw Error('Unexpected');
    },
    assets,
  };
  for (const name of [
    'history.undo',
    'change.approve',
    'change.reject',
    'asset.select',
    'asset.approve',
    'asset.list',
    'asset.inspect',
  ])
    await assert.rejects(
      () => dispatchBrokerCommand(name, {}, deniedServices),
      (error) => error.code === 'ASSET_BROKER_TOOL_NOT_FOUND',
    );
  assert.equal(forbiddenServiceCalls, 0);
  await assert.rejects(
    () =>
      dispatchBrokerCommand(
        'asset.generate',
        { ...generation, approvedBy: 'human' },
        brokerServices,
      ),
    (error) => error.code === 'ASSET_BROKER_ARGUMENT_INVALID',
  );
  assert.equal(requests, 4);
  const files = [
    'studio/commands/host-contexts.ts',
    'studio/commands/domains/asset-jobs.ts',
    'studio/server/engine-mcp-server.ts',
    'studio/electron/main.ts',
  ];
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        passed: true,
        commands: 14,
        bridgeCommands: 12,
        sources: Object.fromEntries(
          files.map((file) => [
            file,
            createHash('sha256').update(readFileSync(file)).digest('hex'),
          ]),
        ),
        node: process.version,
        platform: process.platform,
        providerRequests: requests,
        network: 'injected HTTP only',
        authorityCheckedBeforeMutation: true,
        nativeAndToolApprovalIdentityPreserved: true,
        brokerHostOnlyOperationsRejectedBeforeServiceAccess: true,
        privateOwnershipRejected: true,
        candidateRemainsUnreviewed: true,
        externalOutputIdempotentWithoutProvider: true,
        sourceMcpReadParity: true,
        sourceMcpValidationParity: true,
      },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify(
      { passed: true, output, providerRequests: requests },
      null,
      2,
    ),
  );
} finally {
  registry.dispose();
  manager.closeProject();
}
