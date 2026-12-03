import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  symlinkSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { readCapabilitySourceCatalog } from '../studio/capabilities/capability-source-catalog.ts';
import { admitCapability, type CapabilityContract } from '../studio/capabilities/capability-admission.ts';
import { capabilitiesFor } from '../studio/capabilities/capability-registry.ts';
import { STUDIO_COMMANDS } from '../studio/workspace/studio-command-registry.ts';

const catalog = readCapabilitySourceCatalog(resolve('.'), STUDIO_COMMANDS);
assert(
  catalog.references.schemas.has('aigame://schemas/capability-contract/1'),
);
assert(catalog.references.commands.has('scene.object.create'));
assert(catalog.references.tests.has('check:p19:capabilities'));
const descriptors = capabilitiesFor(
  ['core', '2d', '3d', 'ui'],
  catalog.references,
);
assert(
  descriptors.every(
    (c) =>
      c.admission!.references === 'RESOLVED' &&
      c.admission!.missing.includes('contract') &&
      !c.admission!.missing.includes('schemaId:unresolved'),
  ),
);
const contract: CapabilityContract = {
  version: 'capability-contract/1',
  backend: 'game-runtime',
  implementation: 'complete',
  sdk: ['fixture.read'],
  limits: { maxItems: 1 },
  costs: [
    { operation: 'fixture.read', model: 'O(1)', counters: ['fixture.reads'] },
  ],
  diagnostics: ['FIXTURE_ERROR'],
  acceptance: [
    {
      id: 'fixture:read',
      scenario: 'Fixture admission only',
      test: 'check:p19:capabilities',
    },
  ],
};
const candidate = {
  ...descriptors[0]!,
  schemaId: 'aigame://schemas/capability-contract/1',
  semanticCommands: ['scene.object.create'],
  tests: ['check:p19:capabilities'],
  contract,
};
assert.throws(() => admitCapability(candidate), {
  code: 'CAPABILITY_REGISTRATION_INCOMPLETE',
});
// Source schemas and package recipes alone cannot resolve SDK implementations.
assert.throws(() => admitCapability(candidate, catalog.references), {
  code: 'CAPABILITY_REGISTRATION_INCOMPLETE',
});
const fixtureReferences = {
  ...catalog.references,
  sdk: new Map([['game-runtime' as const, new Set(['fixture.read'])]]),
};
assert.equal(
  admitCapability(candidate, fixtureReferences).references,
  'RESOLVED',
);
for (const field of ['schemaId', 'semanticCommands', 'tests'] as const) {
  const changed = structuredClone(candidate);
  if (field === 'schemaId') changed.schemaId = 'schema:missing';
  else changed[field] = ['missing'];
  assert.throws(() => admitCapability(changed, fixtureReferences), {
    code: 'CAPABILITY_REGISTRATION_INCOMPLETE',
  });
  changed.contract.implementation = 'partial';
  assert.equal(
    admitCapability(changed, fixtureReferences).references,
    'UNRESOLVED',
  );
}
const base = resolve('artifacts/r10-capability-references-v2');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const root = join(output, 'engine');
mkdirSync(join(root, 'schemas'), { recursive: true });
writeFileSync(
  join(root, 'package.json'),
  JSON.stringify({ scripts: { fixture: 'node fixture.mjs' } }),
);
writeFileSync(
  join(root, 'schemas/a.schema.json'),
  JSON.stringify({ $id: 'fixture:schema' }),
);
writeFileSync(
  join(root, 'schemas/b.schema.json'),
  JSON.stringify({ $id: 'fixture:schema' }),
);
assert.throws(() => readCapabilitySourceCatalog(root, []), {
  code: 'CAPABILITY_SCHEMA_ID_DUPLICATE',
});
const escapeRoot = join(output, 'escape');
mkdirSync(escapeRoot);
symlinkSync(join(root, 'schemas'), join(escapeRoot, 'schemas'), 'junction');
assert.throws(() => readCapabilitySourceCatalog(escapeRoot, []), {
  code: 'CAPABILITY_CATALOG_ESCAPE',
});
const files = [
  'studio/capabilities/capability-source-catalog.ts',
  'studio/capabilities/capability-admission.ts',
  'studio/capabilities/capability-registry.ts',
  'studio/workspace/studio-command-registry.ts',
  'scripts/check-r10-capability-references.ts',
  'docs/testing/R10-CAPABILITY-REFERENCES-v2.json',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      correctness: 'PASS',
      qualification: 'NOT_RUN',
      scope: catalog.scope,
      schemas: catalog.references.schemas.size,
      commands: catalog.references.commands.size,
      tests: catalog.references.tests.size,
      unresolved: descriptors.map((c) => ({
        id: c.id,
        admission: c.admission,
      })),
      catalogHashes: catalog.hashes,
      sourceHashes: Object.fromEntries(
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
console.log('PASS source capability references', output);
