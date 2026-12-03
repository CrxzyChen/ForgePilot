import assert from 'node:assert/strict';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  unlinkSync,
  symlinkSync,
} from 'node:fs';
import { resolve, join } from 'node:path';
import { capabilitiesFor, capabilitiesForProject } from '../studio/capabilities/capability-registry.ts';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';

const base = resolve('artifacts/r10-runtime-capability-discovery-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'studio'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: output,
  directoryName: 'project',
  name: 'Capability discovery',
  preset: 'empty-2d',
  initializeGit: false,
});
const path = join(project.root, 'scripts/runtime.json');
const original = readFileSync(path, 'utf8');
const enabled = ['core', '2d', '3d', 'ui'];
const projectPath = join(project.root, 'project.aigame.json');
const manifest = JSON.parse(readFileSync(projectPath, 'utf8'));
manifest.capabilities = enabled;
writeFileSync(projectPath, JSON.stringify(manifest, null, 2));
const customPath = join(project.root, 'capabilities/components.json');
const custom = JSON.parse(readFileSync(customPath, 'utf8'));
custom.components.push({
  type: 'demo:marker',
  label: 'Marker',
  fields: [{ name: 'value', type: 'number', default: 0 }],
});
writeFileSync(customPath, JSON.stringify(custom, null, 2));
const validate = new Ajv2020({ strict: false, allErrors: true }).compile(
  JSON.parse(
    readFileSync('schemas/component-runtime-support.schema.json', 'utf8'),
  ),
);
const escaped = join(output, 'escape-project');
const outside = join(output, 'outside-scripts');
mkdirSync(escaped);
mkdirSync(outside);
writeFileSync(join(outside, 'runtime.json'), original);
symlinkSync(outside, join(escaped, 'scripts'), 'junction');
const escapedRows = capabilitiesForProject(escaped, enabled).flatMap(
  (c) => c.components,
);
assert(
  escapedRows.every((c) => c.runtimeSupport!.state === 'invalid-configuration'),
);
assert(
  escapedRows[0]!.runtimeSupport!.limitations[0]!.includes(
    'escapes the project root',
  ),
);
const read = () =>
  capabilitiesForProject(project.root, enabled).flatMap((c) => c.components);
const rows = read();
const support = (type: string) =>
  read().find((c) => c.type === type)!.runtimeSupport!;
for (const row of rows)
  assert(validate(row.runtimeSupport), JSON.stringify(validate.errors));
assert.equal(support('core:transform2d').state, 'available');
assert.equal(support('render:shape2d').scope, 'data-and-2d-presentation');
const unavailable = rows.filter(
  (c) => c.runtimeSupport!.state === 'unsupported',
);
assert(unavailable.length > 0);
assert.equal(support('demo:marker').state, 'unverified');
assert(rows.every((c) => c.runtimeSupport!.backend === 'game-runtime'));
rows[0]!.runtimeSupport!.limitations.push('caller mutation');
assert(!read()[0]!.runtimeSupport!.limitations.includes('caller mutation'));
assert(
  capabilitiesFor(enabled)
    .flatMap((c) => c.components)
    .every((c) => c.runtimeSupport === undefined),
);
const selected = JSON.parse(original);
selected.builtin_components = selected.builtin_components.filter(
  (t: string) => t !== 'render:shape2d',
);
writeFileSync(path, JSON.stringify(selected));
assert.equal(support('render:shape2d').state, 'not-selected');
for (const bad of [
  ' '.repeat(1024 * 1024 + 1),
  '{',
  JSON.stringify({ ...selected, version: 'game-project/999' }),
  JSON.stringify({ ...selected, builtin_components: ['unknown:builtin'] }),
]) {
  writeFileSync(path, bad);
  assert(
    read().every(
      (c) =>
        c.runtimeSupport!.state === 'invalid-configuration' &&
        c.runtimeSupport!.backend === 'game-runtime',
    ),
  );
}
unlinkSync(path);
assert(
  read().every(
    (c) =>
      c.runtimeSupport!.state === 'invalid-configuration' &&
      c.runtimeSupport!.backend === 'game-runtime',
  ),
);
writeFileSync(path, original);
assert.equal(support('render:shape2d').state, 'available');
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  worldRuntimePath: resolve('target/debug/game-runtime.exe'),
});
try {
  const human = registry.execute('component.types').data;
  assert.deepEqual(human, read());
  const child = spawnSync(
    process.execPath,
    [resolve('studio/server/engine-mcp-server.ts'), '--project', project.root],
    {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 30000,
      env: {
        ...process.env,
        AIGAME_STUDIO_KERNEL_CLI: resolve('target/debug/kernelctl.exe'),
        AIGAME_STUDIO_WORLD_RUNTIME: resolve('target/debug/game-runtime.exe'),
      },
      input:
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: 'capabilities.list', arguments: {} },
        }) + '\n',
    },
  );
  assert.equal(child.status, 0, child.stderr);
  const reply = child.stdout
    .trim()
    .split(/\r?\n/u)
    .map((line) => JSON.parse(line))
    .find((r) => r.id === 1);
  assert(reply?.result && !reply.result.isError, child.stdout);
  assert.deepEqual(
    reply.result.structuredContent.capabilities,
    registry.snapshot().capabilities,
  );
  for (const capability of reply.result.structuredContent.capabilities) {
    assert.equal(capability.admission.referenceScope, 'bundled-runtime');
    assert.equal(capability.admission.references, 'UNRESOLVED');
    assert.equal(capability.admission.qualification, 'NOT_EVALUATED');
    assert(!capability.admission.missing.includes('schemaId:unresolved'));
    assert(
      !capability.admission.missing.some((m: string) =>
        m.startsWith('command:'),
      ),
    );
    for (const test of capability.tests)
      assert(capability.admission.missing.includes(`test:${test}`));
  }
  const ai = reply.result.structuredContent.capabilities.flatMap(
    (c: { components: unknown[] }) => c.components,
  );
  assert.deepEqual(ai, human);
  assert.equal(readFileSync(path, 'utf8'), original);
  writeFileSync(join(output, 'mcp.json'), JSON.stringify(reply, null, 2));
} finally {
  registry.dispose();
  manager.closeProject();
}
const files = [
  'studio/capabilities/capability-registry.ts',
  'studio/capabilities/runtime-support.ts',
  'studio/capabilities/capability-runtime-catalog.ts',
  'studio/capabilities/capability-schema-validator.ts',
  'studio/capabilities/capability-admission.ts',
  'studio/workspace/studio-command-registry.ts',
  'studio/server/engine-mcp-server.ts',
  'studio/compiler/native-project-contract.ts',
  'studio/compiler/native-runtime-selection.ts',
  'scripts/check-r10-runtime-capability-discovery.ts',
  'schemas/component-runtime-support.schema.json',
  'docs/testing/R10-RUNTIME-CAPABILITY-DISCOVERY-v1.json',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      correctness: 'PASS',
      qualification: 'NOT_RUN',
      scope:
        'Backend-aware discovery; not complete P59-04 registration or write parity',
      components: read().map((c) => ({
        type: c.type,
        support: c.runtimeSupport,
      })),
      checks: [
        'schema',
        'native installed/selected subset',
        'custom data unverified',
        'missing and malformed manifest no fallback',
        'oversized manifest and real directory junction escape rejected',
        'refresh and descriptor isolation',
        'actual MCP/shared-command equality',
        'legacy not requalified',
      ],
      hashes: Object.fromEntries(
        files.map((f) => [
          f,
          createHash('sha256').update(readFileSync(f)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ),
);
console.log('PASS backend-aware capability discovery', output);
