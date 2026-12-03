import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { capabilitiesForProject, type CapabilityDescriptor } from '../studio/capabilities/capability-registry.ts';
import { describeRuntimeSdk } from '../studio/capabilities/game-sdk-description.ts';
import { admitCapability } from '../studio/capabilities/capability-admission.ts';
import { validateCapabilityDescriptor } from '../studio/capabilities/capability-schema-validator.ts';
import { nativeMcpClient } from './r10/native-mcp-client.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';

const out = mkdtempSync(
  resolve('artifacts/r10-native-partial-capability-contracts-'),
);
const paths = [
  ...new Set([
    ...nativeRuntimeEvidenceSources(),
    'scripts/check-r10-native-partial-capability-contracts.ts',
    'scripts/r10/native-mcp-client.ts',
    'docs/testing/R10-NATIVE-PARTIAL-CAPABILITY-CONTRACTS-v3.json',
    'schemas/capability-contract.schema.json',
    'schemas/capability-contract-v2.schema.json',
    'schemas/capability-descriptor.schema.json',
    'studio/server/engine-mcp-server.ts',
    'studio/workspace/studio-command-registry.ts',
  ]),
];
const hashes = () =>
  Object.fromEntries(
    paths.map((p) => [
      p,
      createHash('sha256').update(readFileSync(p)).digest('hex'),
    ]),
  );
const before = hashes();
writeFileSync(join(out, 'inputs.json'), JSON.stringify(before, null, 2));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(out, 'settings'),
  engineVersion: 'test',
});
const project = manager.createProject({
  parentDirectory: out,
  directoryName: 'project',
  name: 'Partial contracts',
  preset: 'empty-2d',
  initializeGit: false,
});
const projectPath = join(project.root, 'project.aigame.json');
const projectManifest = JSON.parse(readFileSync(projectPath, 'utf8'));
projectManifest.capabilities = ['2d', '3d', 'ui'];
writeFileSync(projectPath, JSON.stringify(projectManifest));
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
});
const mcp = nativeMcpClient(project.root);
try {
  const sdk = describeRuntimeSdk(project.root);
  const human = registry.snapshot().capabilities as CapabilityDescriptor[];
  assert(Array.isArray(human));
  for (const capability of human) validateCapabilityDescriptor(capability);
  const ai = await mcp.call<{ capabilities: CapabilityDescriptor[] }>(
    'capabilities.list',
    {},
  );
  assert.deepEqual(ai.capabilities, human);
  assert.equal(human.length, 4);
  const cases: string[] = [];
  for (const capability of human) {
    const contract = capability.contract!;
    assert.equal(contract.version, 'capability-contract/2');
    assert.equal(contract.implementation, 'partial');
    assert.equal(contract.backend, 'game-runtime');
    const expectedDeclaration = 'READY';
    // Installed registry still reports unresolved test recipes independently.
    assert.equal(capability.admission!.declaration, 'INCOMPLETE');
    assert.equal(capability.admission!.qualification, 'NOT_EVALUATED');
    assert(!capability.admission!.missing.includes('contract'));
    assert(!capability.admission!.missing.includes('contract.costs'));
    assert.equal(contract.limits.maxBatchRequests, sdk.limits.maxBatchRequests);
    for (const cost of contract.costs) {
      assert.equal(
        cost.model,
        sdk.operations.find((op) => op.name === cost.operation)!.cost,
      );
      const field = (
        {
          'ctx.readField': 'read_field',
          'ctx.writeField': 'write_field',
          'ctx.readBatch': 'read_batch',
          'ctx.writeBatch': 'write_batch',
        } as Record<string, string>
      )[cost.operation];
      const spatial = cost.operation === 'ctx.querySpatialSnapshot';
      assert.equal(
        cost.counterStatus,
        field || spatial ? 'AVAILABLE' : 'NOT_IMPLEMENTED',
      );
      assert.deepEqual(
        cost.counters,
        spatial
          ? [
              'runtime.read_trace.sdkSpatial.sample.counters.query_spatial_snapshot',
            ]
          : field
            ? [`runtime.read_trace.sdkAccess.sample.counters.${field}`]
            : [],
      );
      assert.equal(
        capability.admission!.missing.includes(
          `counter:${cost.operation}:NOT_IMPLEMENTED`,
        ),
        !field && !spatial,
      );
    }
    const references = {
      schemas: new Set([capability.schemaId]),
      commands: new Set(capability.semanticCommands),
      tests: new Set(capability.tests),
      sdk: new Map([['game-runtime' as const, new Set(contract.sdk)]]),
    };
    assert.equal(
      admitCapability(capability, references).declaration,
      expectedDeclaration,
    );
    const missing = structuredClone(capability);
    missing.contract!.costs.forEach((cost) => {
      cost.counterStatus = 'NOT_IMPLEMENTED';
      cost.counters = [];
    });
    assert.equal(
      admitCapability(missing, references).declaration,
      'INCOMPLETE',
    );
    missing.contract!.implementation = 'complete';
    assert.throws(() => admitCapability(missing, references), {
      code: 'CAPABILITY_REGISTRATION_INCOMPLETE',
    });
    const contradictory = structuredClone(capability);
    contradictory.contract!.costs[0]!.counterStatus = 'NOT_IMPLEMENTED';
    contradictory.contract!.costs[0]!.counters = ['invented'];
    assert.throws(() => validateCapabilityDescriptor(contradictory));
    const unavailable = structuredClone(capability);
    unavailable.contract!.costs[0]!.counterStatus = 'AVAILABLE';
    unavailable.contract!.costs[0]!.counters = [];
    assert.throws(() => validateCapabilityDescriptor(unavailable));
    const synthetic = structuredClone(capability);
    synthetic.contract!.costs.forEach((cost) => {
      cost.counterStatus = 'AVAILABLE';
      cost.counters = ['fixture.only.counter'];
    });
    assert.equal(admitCapability(synthetic, references).declaration, 'READY');
    assert.equal(
      admitCapability(synthetic, references).qualification,
      'NOT_EVALUATED',
    );
    // Synthetic metadata is not attached to production or recorded as measured evidence.
    cases.push(capability.id);
  }
  human[0]!.contract!.costs[0]!.model = 'forged';
  human[0]!.contract!.limits.maxBatchRequests = 0;
  assert.deepEqual(registry.snapshot().capabilities, ai.capabilities);
  const selectionPath = join(project.root, 'scripts/runtime.json');
  const original = readFileSync(selectionPath);
  try {
    writeFileSync(selectionPath, '{}');
    assert(
      capabilitiesForProject(project.root, ['2d', '3d', 'ui']).every(
        (c) => c.contract === undefined,
      ),
    );
  } finally {
    writeFileSync(selectionPath, original);
  }
  manager.closeProject();
  assert.deepEqual(hashes(), before);
  writeFileSync(
    join(out, 'result.json'),
    JSON.stringify(
      {
        status: 'PASS',
        qualification: 'NOT_RUN',
        cases,
        capabilities: ai.capabilities,
        hashes: before,
        hashesVerified: true,
      },
      null,
      2,
    ),
  );
  console.log(`PASS native partial contracts ${out}`);
} finally {
  await mcp.close();
  registry.dispose();
  manager.closeProject();
}
