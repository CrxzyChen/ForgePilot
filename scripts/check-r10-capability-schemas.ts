import assert from 'node:assert/strict';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { capabilitiesFor } from '../studio/capabilities/capability-registry.ts';
import { readCapabilitySourceCatalog } from '../studio/capabilities/capability-source-catalog.ts';
import { STUDIO_COMMANDS } from '../studio/workspace/studio-command-registry.ts';
import { validateCapabilityDescriptor } from '../studio/capabilities/capability-schema-validator.ts';

const schemaFiles = [
  'capability-descriptor',
  'core-capability',
  'capability-2d',
  'capability-3d',
  'capability-ui',
  'capability-contract',
  'capability-contract-v2',
  'component-runtime-support',
].map((name) => `schemas/${name}.schema.json`);
const base = resolve('artifacts/r10-capability-schemas-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const relocated = join(output, 'relocated');
mkdirSync(join(relocated, 'schemas'), { recursive: true });
for (const path of schemaFiles) cpSync(path, join(relocated, path));
const ajv = new Ajv2020({ strict: false, allErrors: true });
for (const path of schemaFiles)
  ajv.addSchema(JSON.parse(readFileSync(join(relocated, path), 'utf8')));
const catalog = readCapabilitySourceCatalog(resolve('.'), STUDIO_COMMANDS);
const capabilities = capabilitiesFor(
  ['core', '2d', '3d', 'ui'],
  catalog.references,
);
const checks: Array<{ id: string; negatives: string[] }> = [];
for (const capability of capabilities) {
  assert.ok(catalog.references.schemas.has(capability.schemaId));
  assert.equal(capability.admission!.references, 'RESOLVED');
  assert.equal(capability.admission!.declaration, 'INCOMPLETE');
  assert.equal(capability.admission!.qualification, 'NOT_EVALUATED');
  assert.ok(capability.admission!.missing.includes('contract'));
  const validate = ajv.getSchema(capability.schemaId)!;
  assert.ok(validate, capability.schemaId);
  assert.ok(validate(capability), JSON.stringify(validate.errors));
  validateCapabilityDescriptor(capability);
  const negatives: string[] = [];
  const reject = (name: string, mutate: (value: typeof capability) => void) => {
    const value = structuredClone(capability);
    mutate(value);
    assert.equal(validate(value), false, `${capability.id}: ${name}`);
    assert.throws(() => validateCapabilityDescriptor(value), {
      code: 'CAPABILITY_DESCRIPTOR_INVALID',
    });
    negatives.push(name);
  };
  reject('wrong capability ID', (v) => {
    Object.assign(v, { id: 'unknown' });
  });
  reject('wrong schema ID', (v) => {
    v.schemaId = 'unknown';
  });
  reject('cross-capability component', (v) => {
    v.components[0].capability = capability.id === 'core' ? '2d' : 'core';
  });
  reject('unknown root property', (v) => {
    Object.assign(v, { extra: true });
  });
  reject('invalid field type', (v) => {
    Object.assign(v.components[0].fields[0], { type: 'unknown' });
  });
  reject('invalid typed default', (v) => {
    v.components[0].fields[0].default = null;
  });
  reject('invalid coordinate default', (v) => {
    v.components[0].fields[0] = {
      name: 'position',
      type: 'vec3',
      default: { x: 0, y: 0 },
    };
  });
  reject('unknown component property', (v) => {
    Object.assign(v.components[0], { extra: true });
  });
  reject('nonsemantic component type', (v) => {
    v.components[0].type = 'plain';
  });
  reject('nonstable picking identity', (v) => {
    Object.assign(v.picking, { stableId: false });
  });
  // Incomplete descriptors may expose missing build metadata honestly.
  assert.ok(validate({ ...capability, buildMetadata: {} }));
  reject('complete declaration with empty build metadata', (v) => {
    v.buildMetadata = {};
    v.contract = {
      version: 'capability-contract/1',
      backend: 'game-runtime',
      implementation: 'complete',
      sdk: ['fixture.read'],
      limits: { items: 1 },
      costs: [
        {
          operation: 'fixture.read',
          model: 'O(1)',
          counters: ['fixture.reads'],
        },
      ],
      diagnostics: ['FIXTURE_LIMIT'],
      acceptance: [
        { id: 'fixture:read', scenario: 'Read one item', test: v.tests[0]! },
      ],
    };
  });
  reject('empty migration version', (v) => {
    v.migrationVersion = '';
  });
  reject('empty commands', (v) => {
    v.semanticCommands = [];
  });
  reject('empty tests', (v) => {
    v.tests = [];
  });
  reject('duplicate commands', (v) => {
    v.semanticCommands.push(v.semanticCommands[0]);
  });
  for (const field of [
    'schemaId',
    'components',
    'tests',
    'buildMetadata',
    'migrationVersion',
    'semanticCommands',
  ])
    reject(`missing ${field}`, (v) => {
      Reflect.deleteProperty(v, field);
    });
  checks.push({ id: capability.id, negatives });
}
const files = [
  ...schemaFiles,
  'docs/testing/R10-CAPABILITY-SCHEMAS-v1.json',
  'scripts/check-r10-capability-schemas.ts',
  'studio/capabilities/capability-registry.ts',
  'studio/capabilities/capability-schema-validator.ts',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      qualification: 'NOT_RUN',
      checks,
      scope:
        'Source declarations and relocated schema closure; not installed Studio qualification',
      hashes: Object.fromEntries(
        files.map((p) => [
          p,
          createHash('sha256').update(readFileSync(p)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ) + '\n',
);
console.log(`PASS four capability schemas and relocated references: ${output}`);
