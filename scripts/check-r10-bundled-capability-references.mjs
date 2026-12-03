import assert from 'node:assert/strict';
import { build } from 'vite';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { STUDIO_COMMANDS } from '../studio/workspace/studio-command-registry.ts';

const base = resolve('artifacts/r10-bundled-capability-references-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
await build({
  configFile: false,
  publicDir: false,
  logLevel: 'warn',
  build: {
    outDir: join(output, 'bundle'),
    target: 'node22',
    lib: {
      entry: {
        catalog: resolve('studio/capabilities/capability-runtime-catalog.ts'),
        registry: resolve('studio/capabilities/capability-registry.ts'),
        admission: resolve('studio/capabilities/capability-admission.ts'),
      },
      formats: ['es'],
      fileName: (_format, name) => `${name}.mjs`,
    },
    rolldownOptions: { external: (id) => id.startsWith('node:') },
  },
});
const isolated = mkdtempSync(join(tmpdir(), 'r10-bundled-references-'));
cpSync(join(output, 'bundle'), join(isolated, 'bundle'), { recursive: true });
writeFileSync(join(isolated, 'commands.json'), JSON.stringify(STUDIO_COMMANDS));
writeFileSync(
  join(isolated, 'check.mjs'),
  `
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bundledCapabilityReferences } from './bundle/catalog.mjs';
import { capabilitiesFor } from './bundle/registry.mjs';
import { admitCapability } from './bundle/admission.mjs';
const commands = JSON.parse(readFileSync('commands.json','utf8'));
const resources = bundledCapabilityReferences(commands);
assert.equal(resources.scope,'bundled-runtime');
assert.equal(resources.schemas.size,4);
assert.equal(resources.tests.size,9);assert(resources.tests.has('native:sdk-contract/1'));
assert(resources.sdk.get('game-runtime').has('ctx.readField'));
assert(!resources.sdk.has('legacy-v1'));
const values=capabilitiesFor(['core','2d','3d','ui'],resources);
for(const c of values){
  assert.equal(c.admission.declaration,'INCOMPLETE');
  assert.equal(c.admission.referenceScope,'bundled-runtime');
  assert.equal(c.admission.references,'UNRESOLVED');
  assert.equal(c.admission.qualification,'NOT_EVALUATED');
  assert(resources.schemas.has(c.schemaId));
  for(const test of c.tests) assert(resources.tests.has(test)||c.admission.missing.includes('test:'+test));
  assert(!c.admission.missing.some(m=>m==='schemaId:unresolved'||m.startsWith('command:')));
}
const c={...values[0],tests:['fixture:uninstalled']};
const candidate={...c,contract:{version:'capability-contract/1',backend:'game-runtime',implementation:'complete',sdk:['fixture.read'],limits:{maxItems:1},costs:[{operation:'fixture.read',model:'O(1)',counters:['fixture.reads']}],diagnostics:['FIXTURE_ERROR'],acceptance:[{id:'fixture:read',scenario:'Synthetic admission only',test:c.tests[0]}]}};
assert.throws(()=>admitCapability(candidate,resources),e=>e.code==='CAPABILITY_REGISTRATION_INCOMPLETE'&&e.details.missing.includes('test:'+c.tests[0]));
const syntheticTests={...resources,tests:new Set(c.tests)};
assert.throws(()=>admitCapability(candidate,syntheticTests),e=>e.code==='CAPABILITY_REGISTRATION_INCOMPLETE'&&e.details.missing.includes('sdk:game-runtime:fixture.read'));
candidate.contract.sdk=['ctx.readField'];candidate.contract.costs[0].operation='ctx.readField';
assert.equal(admitCapability(candidate,syntheticTests).declaration,'READY');
assert.equal(admitCapability(candidate,syntheticTests).qualification,'NOT_EVALUATED');
candidate.contract.backend='legacy-v1';
assert.throws(()=>admitCapability(candidate,syntheticTests),e=>e.code==='CAPABILITY_REGISTRATION_INCOMPLETE'&&e.details.missing.includes('sdk:legacy-v1:catalog-unavailable'));
candidate.contract.backend='game-runtime';
const absentCommand=bundledCapabilityReferences(commands.filter(x=>x!=='scene.object.create'));
assert.throws(()=>admitCapability(candidate,absentCommand),e=>e.code==='CAPABILITY_REGISTRATION_INCOMPLETE'&&e.details.missing.includes('command:scene.object.create'));
resources.schemas.clear();resources.commands.clear();resources.tests.add('forged');
resources.sdk.get('game-runtime').clear();resources.sdk.set('legacy-v1',new Set(['invented']));
const again=bundledCapabilityReferences(commands);
assert.equal(again.schemas.size,4);assert(again.commands.has('scene.object.create'));assert.equal(again.tests.size,9);assert(!again.tests.has('forged'));
assert(again.sdk.get('game-runtime').has('ctx.readField'));assert(!again.sdk.has('legacy-v1'));
console.log(JSON.stringify({status:'PASS',scope:again.scope,schemas:[...again.schemas],commands:again.commands.size,installedTests:again.tests.size,admissions:values.map(c=>({id:c.id,admission:c.admission}))}));
`,
);
const child = spawnSync(process.execPath, ['check.mjs'], {
  cwd: isolated,
  encoding: 'utf8',
  windowsHide: true,
  timeout: 30000,
});
writeFileSync(join(output, 'stdout.txt'), child.stdout ?? '');
writeFileSync(join(output, 'stderr.txt'), child.stderr ?? '');
assert.equal(child.error, undefined);
assert.equal(child.status, 0, child.stderr);
const files = [
  'studio/capabilities/capability-runtime-catalog.ts',
  'studio/capabilities/game-sdk-description.ts',
  'studio/capabilities/capability-schema-validator.ts',
  'studio/capabilities/capability-admission.ts',
  'studio/capabilities/capability-registry.ts',
  'studio/workspace/studio-command-registry.ts',
  'studio/server/engine-mcp-server.ts',
  'schemas/capability-contract.schema.json',
  'schemas/capability-descriptor.schema.json',
  'schemas/core-capability.schema.json',
  'schemas/capability-2d.schema.json',
  'schemas/capability-3d.schema.json',
  'schemas/capability-ui.schema.json',
  'schemas/component-runtime-support.schema.json',
  'docs/testing/R10-BUNDLED-CAPABILITY-REFERENCES-v1.json',
  'scripts/check-r10-bundled-capability-references.mjs',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      qualification: 'NOT_RUN',
      scope:
        'Bundled descriptor validators and dispatcher command references; no installed test implementation, evidence authenticity or execution qualification',
      isolatedDirectory: isolated,
      discovery: JSON.parse(child.stdout),
      bundleHashes: Object.fromEntries(
        readdirSync(join(output, 'bundle'), {
          recursive: true,
          withFileTypes: true,
        })
          .filter((entry) => entry.isFile())
          .map((entry) => join(entry.parentPath, entry.name))
          .sort()
          .map((file) => [
            file,
            createHash('sha256').update(readFileSync(file)).digest('hex'),
          ]),
      ),
      hashes: Object.fromEntries(
        files.map((f) => [
          f,
          createHash('sha256').update(readFileSync(f)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ) + '\n',
);
console.log('PASS bundled capability references', output);
