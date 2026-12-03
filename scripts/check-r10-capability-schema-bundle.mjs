import assert from 'node:assert/strict';
import { build } from 'vite';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

const base = resolve('artifacts/r10-capability-schema-bundle-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
await build({
  configFile: false,
  logLevel: 'warn',
  build: {
    outDir: join(output, 'bundle'),
    target: 'node22',
    lib: {
      entry: resolve('studio/capabilities/capability-registry.ts'),
      formats: ['es'],
      fileName: () => 'registry.js',
    },
    rolldownOptions: { external: (id) => id.startsWith('node:') },
  },
});
const isolated = mkdtempSync(join(tmpdir(), 'r10-capability-schemas-'));
cpSync(join(output, 'bundle/registry.js'), join(isolated, 'registry.mjs'));
writeFileSync(
  join(isolated, 'check.mjs'),
  `import assert from 'node:assert/strict';
import { capabilitiesFor } from './registry.mjs';
const values=capabilitiesFor(['core','2d','3d','ui']);
assert.deepEqual(values.map(v=>v.id),['core','2d','3d','ui']);
for(const v of values){assert.equal(v.admission.declaration,'INCOMPLETE');assert.equal(v.admission.qualification,'NOT_EVALUATED');}
values[0].components[0].type='corrupt';
assert.equal(capabilitiesFor(['core'])[0].components[0].type,'core:metadata');
console.log(JSON.stringify({status:'PASS',ids:values.map(v=>v.id)}));
`,
);
const result = spawnSync(process.execPath, ['check.mjs'], {
  cwd: isolated,
  encoding: 'utf8',
  windowsHide: true,
  timeout: 30000,
});
writeFileSync(join(output, 'stdout.txt'), result.stdout ?? '');
writeFileSync(join(output, 'stderr.txt'), result.stderr ?? '');
assert.equal(result.error, undefined);
assert.equal(result.status, 0, result.stderr);
const bundle = join(output, 'bundle/registry.js');
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      qualification: 'NOT_RUN',
      scope:
        'Standalone bundled discovery in a new process and directory with only two JS files; not installed Studio qualification',
      isolatedDirectory: isolated,
      bundleSha256: createHash('sha256')
        .update(readFileSync(bundle))
        .digest('hex'),
      discovery: JSON.parse(result.stdout),
    },
    null,
    2,
  ) + '\n',
);
console.log(`PASS schema closure bundled without source tree: ${output}`);
