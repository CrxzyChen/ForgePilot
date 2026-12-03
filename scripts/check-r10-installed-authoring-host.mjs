import assert from 'node:assert/strict';
import { build } from 'vite';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { copyInstalledAuthoringFixtures } from './copy-installed-authoring-fixtures.mjs';
import { mikktspaceBundlePlugin } from './mikktspace-bundle-plugin.mjs';

const producerPath = resolve(process.argv[2]);
const producer = JSON.parse(readFileSync(producerPath));
assert.equal(producer.status, 'PASS');
const hash = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
const inventory = (root) =>
  readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile())
    .map((d) => join(d.parentPath, d.name))
    .sort();
const base = resolve('artifacts/r10-installed-authoring-public-v5');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const isolated = mkdtempSync(join(tmpdir(), 'r10-authoring-install-'));
const reused = {};
// Reuse only verified external Electron/compiler dependencies, never old product bundles.
for (const folder of ['electron', 'node_modules']) {
  for (const file of inventory(join(producer.isolated, folder))) {
    assert.equal(hash(file), producer.deployedHashes[file], file);
    reused[file] = hash(file);
  }
  cpSync(join(producer.isolated, folder), join(isolated, folder), {
    recursive: true,
  });
}
cpSync('templates', join(isolated, 'templates'), { recursive: true });
mkdirSync(join(isolated, 'bin'));
const binaries = [
  'game-runtime',
  'kernelctl',
  'game-runtime',
  'ai-game-player',
  'studio-compute-guard',
].map((n) => `target/debug/${n}.exe`);
for (const file of binaries)
  cpSync(file, join(isolated, 'bin', file.split('/').at(-1)));
writeFileSync(
  join(isolated, 'package.json'),
  JSON.stringify({ type: 'module' }),
);
const modulePath = (p) => JSON.stringify(resolve(p).replaceAll('\\', '/'));
const entry = join(output, 'entry.ts');
writeFileSync(
  entry,
  `
import { runInstalledAuthoringTest } from ${modulePath('studio/capabilities/installed-authoring-test-host.ts')};
import { verifyAuthoringHost } from ${modulePath('scripts/r10/authoring-host-checks.ts')};
import { verifyAuthoringPublicRecipes } from ${modulePath('scripts/r10/authoring-public-checks.ts')};
import { writeFileSync } from 'node:fs';
let cases=[];
try {
  cases=await verifyAuthoringHost(runInstalledAuthoringTest, progress => {cases=progress;writeFileSync('progress.json',JSON.stringify(progress,null,2));});
  const publicRecipes=await verifyAuthoringPublicRecipes(process.cwd());
  writeFileSync('result.json',JSON.stringify({status:'PASS',cases,unknownRecipeRejected:true,publicRecipes},null,2));
} catch(error) {
  writeFileSync('result.json',JSON.stringify({status:'FAIL',cases,error:error.stack??String(error)},null,2));
  process.exitCode=1;
}
`,
);
const entries = [
  ['authoring-harness', 'entry', entry],
  [
    'authoring-test',
    'worker',
    'studio/capabilities/installed-authoring-test-worker.ts',
  ],
  ['engine-mcp', 'server', 'studio/server/engine-mcp-server.ts'],
  [
    'native-session-worker',
    'worker',
    'studio/workspace/runtime-session-worker.ts',
  ],
  [
    'changeset-preview-worker',
    'worker',
    'studio/workspace/changesets/preview-worker.ts',
  ],
  [
    'workspace-lock-worker',
    'worker',
    'studio/workspace/workspace-write-lock-worker.ts',
  ],
  ['compute-service', 'host', 'studio/workspace/compute-service-host.ts'],
  [
    'capability-test-worker',
    'worker',
    'studio/capabilities/installed-sdk-test-worker.ts',
  ],
];
const sourceFiles = [
  ...new Set([
    ...inventory('studio'),
    ...inventory('schemas'),
    ...inventory('templates'),
    ...inventory('fixtures/r10/native-animation-project'),
    'scripts/copy-installed-authoring-fixtures.mjs',
    'docs/testing/R10-NATIVE-ANIMATION-AUTHORING-v1.json',
    'docs/testing/R10-NATIVE-CAPABILITY-LIFECYCLE-v1.json',
    'docs/testing/R10-CAPABILITY-SCENARIO-CLEANUP-v1.json',
    ...binaries,
    'package.json',
    'package-lock.json',
    'scripts/build-electron.mjs',
    'scripts/mikktspace-bundle-plugin.mjs',
    'scripts/check-r10-installed-authoring-host.mjs',
    'scripts/r10/authoring-host-checks.ts',
    'scripts/r10/authoring-public-checks.ts',
    'scripts/r10/authoring-result-checks.ts',
    entry,
    'docs/testing/R10-INSTALLED-AUTHORING-HOST-v1.json',
    'docs/testing/R10-INSTALLED-AUTHORING-PUBLIC-v5.json',
    'docs/testing/R10-NATIVE-UI-WRITE-PARITY-v1.json',
    'docs/testing/R10-NATIVE-UI-COMPONENT-AUTHORING-v1.json',
  ]),
];
const hashes = Object.fromEntries(
  sourceFiles.map((p) => [resolve(p), hash(p)]),
);
for (const [folder, name, source] of entries)
  await build({
    configFile: false,
    publicDir: false,
    logLevel: 'warn',
    plugins: [mikktspaceBundlePlugin()],
    build: {
      outDir: join(isolated, 'dist/electron', folder),
      emptyOutDir: false,
      target: 'node22',
      lib: {
        entry: resolve(source),
        formats: ['es'],
        fileName: () => `${name}.js`,
      },
      rolldownOptions: {
        external: (id) =>
          id === 'electron' || id === 'typescript' || id.startsWith('node:'),
      },
    },
  });
copyInstalledAuthoringFixtures(process.cwd(), join(isolated, 'dist/electron'));
const deployedHashes = Object.fromEntries(
  inventory(isolated).map((p) => [p, hash(p)]),
);
const child = spawnSync(
  join(isolated, 'electron/electron.exe'),
  ['dist/electron/authoring-harness/entry.js'],
  {
    cwd: isolated,
    windowsHide: true,
    encoding: 'utf8',
    timeout: 480000,
    maxBuffer: 8 * 1024 * 1024,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      NODE_PATH: '',
      PATH: join(process.env.SystemRoot, 'System32'),
      Path: join(process.env.SystemRoot, 'System32'),
    },
  },
);
writeFileSync(
  join(output, 'execution.log'),
  (child.stdout ?? '') + '\n' + (child.stderr ?? ''),
);
let status = 'FAIL',
  error,
  result;
try {
  if (existsSync(join(isolated, 'result.json')))
    result = JSON.parse(readFileSync(join(isolated, 'result.json')));
  assert.equal(
    child.status,
    0,
    result?.error || child.stderr || String(child.error),
  );
  assert.equal(result.status, 'PASS');
  assert.equal(result.cases.length, 26);
  assert.equal(result.unknownRecipeRejected, true);
  for (const [p, h] of Object.entries({
    ...hashes,
    ...deployedHashes,
    ...reused,
  }))
    assert.equal(hash(p), h, p);
  status = 'PASS';
} catch (e) {
  error = e.stack ?? String(e);
}
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status,
      error,
      result,
      isolated,
      hashes,
      deployedHashes,
      reused,
      producer: producerPath,
      producerSha256: hash(producerPath),
      qualification: 'NOT_RUN',
      scope:
        'Relocated Electron public authoring recipes: human/MCP execution, persisted success/failure, caller isolation and host lifecycle. Full capability and engine qualification pending.',
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ status, output, error }));
if (error) process.exitCode = 1;
