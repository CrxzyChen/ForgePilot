import assert from 'node:assert/strict';
import { build } from 'vite';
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
import { spawnSync } from 'node:child_process';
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
for (const [p, h] of Object.entries({
  ...producer.hashes,
  ...producer.bundleHashes,
}))
  assert.equal(hash(p), h, p);
const base = resolve('artifacts/r10-installed-write-parity-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const isolated = mkdtempSync(join(tmpdir(), 'r10-installed-write-'));
writeFileSync(
  join(isolated, 'package.json'),
  JSON.stringify({ type: 'module' }),
);
for (const folder of ['dist', 'electron', 'node_modules', 'bin'])
  cpSync(join(producer.isolated, folder), join(isolated, folder), {
    recursive: true,
  });
cpSync('templates', join(isolated, 'templates'), { recursive: true });
for (const name of ['ai-game-player.exe', 'game-runtime.exe'])
  cpSync(join('target/debug', name), join(isolated, 'bin', name));
cpSync(
  'target/debug/studio-compute-guard.exe',
  join(isolated, 'bin/studio-compute-guard.exe'),
);
// Bundle the same scenario used by source verification without rewriting its assertions.
const scenarioImport = JSON.stringify(
  resolve('studio/capabilities/authoring-parity-scenario.ts').replaceAll(
    '\\',
    '/',
  ),
);
const clientImport = JSON.stringify(
  resolve('scripts/r10/native-mcp-client.ts').replaceAll('\\', '/'),
);
const entry = `
import { runAuthoringParityScenario } from ${scenarioImport};
import { nativeMcpClient } from ${clientImport};
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
const mode = process.argv.includes('--3d') ? '3d' : 'hierarchy';
const revision = mode === '3d' ? 'v4' : 'v3';
const base = resolve('artifacts/r10-native-write-parity-' + revision);
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const result = await runAuthoringParityScenario({
  mode, output, templateRoot: resolve('templates'),
  kernelCliPath: resolve('bin/kernelctl.exe'),
  runtimeExecutable: resolve('bin/game-runtime.exe'),
  createMcp: (projectRoot) => nativeMcpClient(projectRoot, undefined, process.execPath, {
    command: process.execPath,
    args: [resolve('dist/electron/host/mcp.mjs'), '--project', projectRoot],
    env: {ELECTRON_RUN_AS_NODE: '1', PATH: process.env.PATH, Path: process.env.Path, NODE_PATH: '',
      AIGAME_STUDIO_KERNEL_CLI: resolve('bin/kernelctl.exe'),
      AIGAME_STUDIO_WORLD_RUNTIME: resolve('bin/game-runtime.exe'),
      AIGAME_STUDIO_GAME_RUNTIME: resolve('bin/ai-game-player.exe')}
  }),
});
writeFileSync(join(output, 'result.json'), JSON.stringify({
  ...result, hashes: {}, hashesVerified: 'OUTER_RUNNER_ONLY', inputCoverage: 'OUTER_INVENTORY',
}, null, 2));
console.log('PASS native write parity and transaction guards', output);
`;
const entryPath = join(output, 'installed-write-entry.ts');
writeFileSync(entryPath, entry);
const sourceFiles = [
  ...new Set([
    ...Object.keys(producer.hashes),
    ...inventory('studio'),
    ...inventory('schemas'),
    ...inventory('templates'),
    'scripts/check-r10-native-write-parity.ts',
    'scripts/check-r10-installed-write-parity.mjs',
    'scripts/r10/native-mcp-client.ts',
    'docs/testing/R10-INSTALLED-WRITE-PARITY-v1.json',
    'target/debug/studio-compute-guard.exe',
    'target/debug/ai-game-player.exe',
    'target/debug/game-runtime.exe',
    entryPath,
  ]),
];
const sourceHashes = Object.fromEntries(
  sourceFiles.map((p) => [resolve(p), hash(p)]),
);
const external = (id) =>
  id === 'electron' || id === 'typescript' || id.startsWith('node:');
for (const [folder, name, source] of [
  ['host', 'write-parity', entryPath],
  [
    'changeset-preview-worker',
    'worker',
    resolve('studio/workspace/changesets/preview-worker.ts'),
  ],
  [
    'workspace-lock-worker',
    'worker',
    resolve('studio/workspace/workspace-write-lock-worker.ts'),
  ],
  [
    'compute-service',
    'host',
    resolve('studio/workspace/compute-service-host.ts'),
  ],
])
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
        entry: source,
        formats: ['es'],
        fileName: () => `${name}.${folder === 'host' ? 'mjs' : 'js'}`,
      },
      rolldownOptions: { external },
    },
  });
const deployedHashes = Object.fromEntries(
  inventory(isolated).map((p) => [p, hash(p)]),
);
const env = {
  ...process.env,
  ELECTRON_RUN_AS_NODE: '1',
  PATH: join(process.env.SystemRoot, 'System32'),
  Path: join(process.env.SystemRoot, 'System32'),
  NODE_PATH: '',
  AIGAME_COMPUTE_SERVICE_DIRECTORY: join(isolated, 'compute-state'),
};
const runs = [];
let status = 'FAIL',
  error;
try {
  for (const [mode, revision] of [
    ['hierarchy', 'v3'],
    ['3d', 'v4'],
  ]) {
    const child = spawnSync(
      join(isolated, 'electron/electron.exe'),
      ['dist/electron/host/write-parity.mjs', `--${mode}`],
      {
        cwd: isolated,
        env,
        windowsHide: true,
        encoding: 'utf8',
        timeout: 120000,
        maxBuffer: 8 * 1024 * 1024,
      },
    );
    writeFileSync(
      join(output, `${mode}.log`),
      (child.stdout ?? '') + '\n' + (child.stderr ?? ''),
    );
    assert.equal(child.status, 0, child.stderr || String(child.error));
    const parent = join(
      isolated,
      `artifacts/r10-native-write-parity-${revision}`,
    );
    const dirs = readdirSync(parent);
    assert.equal(dirs.length, 1);
    const result = JSON.parse(
      readFileSync(join(parent, dirs[0], 'result.json')),
    );
    assert.equal(result.correctness, 'PASS');
    assert.equal(result.hashesVerified, 'OUTER_RUNNER_ONLY');
    assert.equal(result.wrongHash.code, 'CHANGESET_PROPOSAL_CHANGED');
    assert.equal(result.retry.code, 'CHANGESET_APPROVAL_REQUIRED');
    assert.equal(result.stale.code, 'CHANGESET_BASE_CHANGED');
    if (mode === 'hierarchy')
      assert.equal(result.cycleRejection.code, 'SCENE_HIERARCHY_CYCLE');
    writeFileSync(
      join(output, `${mode}-result.json`),
      JSON.stringify(result, null, 2),
    );
    runs.push({ mode, result });
  }
  for (const [p, h] of Object.entries({ ...sourceHashes, ...deployedHashes }))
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
      qualification: 'NOT_RUN',
      scope:
        'Relocated production authoring and real MCP parity; not a capability.test.run recipe or model-driven journey.',
      producer: producerPath,
      producerSha256: hash(producerPath),
      isolated,
      runs,
      sourceHashes,
      deployedHashes,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ status, output, error }));
if (error) process.exitCode = 1;
