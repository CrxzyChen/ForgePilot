import assert from 'node:assert/strict';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { ModelAuthoringService } from '../studio/model/model-authoring-service.ts';
import { modelSourceHash } from '../studio/model/model-build.ts';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';

const scratch = mkdtempSync(join(tmpdir(), 'p38-model-discovery-'));
mkdirSync(join(scratch, 'projects'));
const { root } = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(scratch, 'settings'),
  engineVersion: '0.4.0-preview.1',
}).createProject({
  parentDirectory: join(scratch, 'projects'),
  directoryName: 'discovery',
  name: 'Discovery fixture',
  preset: 'empty-3d',
  initializeGit: false,
});
const options = { bundled: process.argv.includes('--bundled') };
const providerPath = join(root, '.ai/providers.json');
const providerBytes = readFileSync(providerPath);
const service = new ModelAuthoringService(root);
type Schema = Record<string, unknown>;
type Contract = {
  command: string;
  version: string;
  availability: string;
  effect: string;
  transport: {
    preview: string;
    propose: string;
    apply: string;
    approval: string;
  };
  inputSchema: Schema;
};
const discovery = callImportMcp<{ authoringContracts: Contract[] }>(
  root,
  'model.describe',
  {},
  options,
);
assert.deepEqual(discovery, service.read('model.describe', {}));
assert.deepEqual(
  discovery.authoringContracts.map((item) => item.command),
  [
    'material.create',
    'material.edit',
    'model.create',
    'model.edit',
    'model.duplicate',
  ],
);
const rpc = spawnSync(
  process.execPath,
  [
    resolve(
      options.bundled
        ? 'dist/electron/engine-mcp/server.js'
        : 'studio/server/engine-mcp-server.ts',
    ),
    '--project',
    root,
  ],
  {
    windowsHide: true,
    encoding: 'utf8',
    timeout: 30000,
    maxBuffer: 4 * 1024 * 1024,
    input:
      JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) + '\n',
  },
);
assert.equal(rpc.status, 0, rpc.stderr);
const listed = JSON.parse(rpc.stdout.trim()).result.tools as Array<{
  name: string;
  inputSchema: Schema;
}>;
const previewSchema = listed.find(
  (item) => item.name === 'model.preview',
)!.inputSchema;
const branches = previewSchema.oneOf as Array<{
  properties: { command: { const: string }; input: Schema };
}>;

// Every local reference must resolve in the published standalone document;
// embedded schemas must not accidentally change the reference base URI.
function assertReferences(schema: Schema) {
  function visit(value: unknown, nested: boolean) {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      value.forEach((item) => visit(item, true));
      return;
    }
    const record = value as Schema;
    if (nested) assert(!Object.hasOwn(record, '$id'));
    if (typeof record.$ref === 'string') {
      assert(record.$ref.startsWith('#/'));
      let target: unknown = schema;
      for (const key of record.$ref.slice(2).split('/')) {
        target = (target as Schema)?.[
          key.replaceAll('~1', '/').replaceAll('~0', '~')
        ];
      }
      assert(target, `Unresolved schema reference: ${record.$ref}`);
    }
    Object.values(record).forEach((item) => visit(item, true));
  }
  visit(schema, false);
}
assertReferences(previewSchema);
const validatePreview = new Ajv2020({ strict: false }).compile(previewSchema);
for (const command of ['material.create', 'material.edit']) {
  const input = {
    path: 'assets/materials/discovery.material.json',
    expectedSourceHash: command === 'material.create' ? null : 'a'.repeat(64),
    expectedManifestHash: 'b'.repeat(64),
    material: {
      schemaVersion: '1.0.0',
      materialId: 'material:discovery',
      name: 'Discovery',
      baseColor: [1, 1, 1, 1],
      baseColorTexture: { resourceId: 'image:base' },
      pbr: { metallic: 0.1, roughness: 0.5 },
      metallicRoughnessTexture: { resourceId: 'image:surface' },
      occlusionTexture: { resourceId: 'image:ao', strength: 0 },
    },
  };
  assert(
    validatePreview({ command, input }),
    JSON.stringify(validatePreview.errors),
  );
  for (const invalid of [
    { ...input.material, materialId: 'Not a semantic ID' },
    { ...input.material, baseColorTexture: { resourceId: '../secret' } },
    { ...input.material, metallicRoughnessTexture: { resourceId: 42 } },
    { ...input.material, occlusionTexture: { resourceId: '' } },
  ])
    assert.equal(
      validatePreview({ command, input: { ...input, material: invalid } }),
      false,
    );
}
for (const contract of discovery.authoringContracts) {
  assert.equal(contract.version, '1.0.0');
  assert.equal(contract.availability, 'implemented');
  assert.equal(contract.effect, 'project-authoring-write');
  assert.deepEqual(contract.transport, {
    preview: 'model.preview',
    propose: 'change.propose',
    apply: 'change.apply',
    approval: 'configured-policy',
  });
  assert(
    !listed.some((item) => item.name === contract.command),
    'Do not advertise direct MCP writes',
  );
  const { $schema, $defs, ...input } = contract.inputSchema;
  assert.equal($schema, 'https://json-schema.org/draft/2020-12/schema');
  assert.deepEqual($defs, previewSchema.$defs);
  assert.deepEqual(
    branches.find((item) => item.properties.command.const === contract.command)
      ?.properties.input,
    input,
  );
  assertReferences(contract.inputSchema);
}

const path = 'models/discovery.model.json';
const recipe = {
  schemaVersion: '1.0.0',
  generatorVersion: 'forgepilot-static-1',
  modelId: 'model:discovery',
  name: 'Discovery',
  units: 'meters',
  coordinateSystem: 'right-handed-y-up',
  parameters: [],
  materials: [{ id: 'material:base', name: 'Base', baseColor: [1, 1, 1, 1] }],
  parts: [
    {
      id: 'part:body',
      name: 'Body',
      parentId: null,
      materialId: 'material:base',
      geometry: { kind: 'box', size: [1, 2, 3] },
      transform: {
        translation: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    },
  ],
};
const create = { path, expectedSourceHash: null, recipe };
const check = (command: string, input: Record<string, unknown>) => {
  assert.deepEqual(
    callImportMcp(root, 'model.preview', { command, input }, options),
    service.read('model.preview', { command, input }),
  );
  for (const field of Object.keys(input)) {
    const missing = { ...input };
    delete missing[field];
    const error = callImportMcp<{ code: string }>(
      root,
      'model.preview',
      { command, input: missing },
      { ...options, expectError: true },
    );
    assert.equal(error.code, 'MODEL_COMMAND_ARGUMENT');
  }
  assert.equal(
    callImportMcp<{ code: string }>(
      root,
      'model.preview',
      {
        command,
        input: { ...input, rendererHandle: 1 },
      },
      { ...options, expectError: true },
    ).code,
    'MODEL_COMMAND_ARGUMENT',
  );
};
check('model.create', create);
mkdirSync(join(root, 'models'), { recursive: true });
const source = JSON.stringify(recipe);
writeFileSync(join(root, path), source); // Fixture seeding, not Copilot authorship.
const expectedSourceHash = modelSourceHash(source);
check('model.edit', {
  path,
  expectedSourceHash,
  operations: [
    { kind: 'part.update', partId: 'part:body', patch: { name: 'Renamed' } },
  ],
});
check('model.duplicate', {
  sourcePath: path,
  path: 'models/copy.model.json',
  expectedSourceHash,
  modelId: 'model:copy',
  name: 'Copy',
});
assert.equal(
  callImportMcp<{ code: string }>(
    root,
    'model.preview',
    {
      command: 'model.sculpt',
      input: { path, expectedSourceHash },
    },
    { ...options, expectError: true },
  ).code,
  'MODEL_COMMAND_UNKNOWN',
);
assert.equal(readFileSync(join(root, path), 'utf8'), source);
assert.deepEqual(
  readFileSync(providerPath),
  providerBytes,
  'Read-only MCP startup/discovery must not migrate project provider files',
);
console.log(
  JSON.stringify({
    gate: 'P38 public authoring discovery conformance',
    result: 'passed',
    bundled: options.bundled,
    commandCount: discovery.authoringContracts.length,
    materialSchemaCompilation: true,
    invalidMaterialIdsRejected: 8,
    previewExecution: ['model.create', 'model.edit', 'model.duplicate'],
    localReferences: true,
    providerCalls: 0,
    root,
  }),
);
