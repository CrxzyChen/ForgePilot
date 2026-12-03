import assert from 'node:assert/strict';
import { build } from 'vite';
import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { nativeMcpClient } from './r10/native-mcp-client.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';
import { mikktspaceBundlePlugin } from './mikktspace-bundle-plugin.mjs';

const id = 'native:component-access/1';
const sdkId = 'native:sdk-contract/1';
const admissionId = 'native:admission-contract/1';
const base = resolve('artifacts/r10-installed-capability-test-v8');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const isolated = mkdtempSync(join(tmpdir(), 'r10-installed-capability-'));
const hash = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
const inventory = (root) =>
  readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile())
    .map((d) => join(d.parentPath, d.name))
    .sort();
const entry = join(output, 'human-entry.ts');
writeFileSync(
  entry,
  `export {StudioCommandRegistry} from ${JSON.stringify(resolve('studio/workspace/studio-command-registry.ts').replaceAll('\\', '/'))};
export {NativeSessionHost} from ${JSON.stringify(resolve('studio/runtime-host/native-session-host.ts').replaceAll('\\', '/'))};`,
);
const inputs = [
  ...new Set([
    ...nativeRuntimeEvidenceSources(),
    ...inventory('studio/capabilities'),
    'studio/workspace/studio-command-registry.ts',
    'studio/server/engine-mcp-server.ts',
    'scripts/check-r10-installed-capability-test.mjs',
    'scripts/r10/native-mcp-client.ts',
    'scripts/mikktspace-bundle-plugin.mjs',
    'docs/testing/R10-INSTALLED-CAPABILITY-TEST-v8.json',
    'scripts/build-electron.mjs',
    'sdk/game-sdk/game-sdk.d.ts',
    'target/debug/game-runtime.exe',
    'target/debug/kernelctl.exe',
    entry,
  ]),
];
const hashes = Object.fromEntries(inputs.map((p) => [p, hash(p)]));
const external = (id) =>
  id === 'electron' || id === 'typescript' || id.startsWith('node:');
await build({
  configFile: false,
  publicDir: false,
  logLevel: 'warn',
  plugins: [mikktspaceBundlePlugin()],
  build: {
    outDir: join(output, 'host'),
    target: 'node22',
    lib: {
      entry: {
        mcp: resolve('studio/server/engine-mcp-server.ts'),
        registry: entry,
      },
      formats: ['es'],
      fileName: (_f, n) => `${n}.mjs`,
    },
    rolldownOptions: { external },
  },
});
await build({
  configFile: false,
  publicDir: false,
  logLevel: 'warn',
  build: {
    outDir: join(output, 'native-session-worker'),
    target: 'node22',
    lib: {
      entry: resolve('studio/workspace/runtime-session-worker.ts'),
      formats: ['es'],
      fileName: () => 'worker.js',
    },
    rolldownOptions: { external },
  },
});
await build({
  configFile: false,
  publicDir: false,
  logLevel: 'warn',
  plugins: [mikktspaceBundlePlugin()],
  build: {
    outDir: join(output, 'capability-test-worker'),
    target: 'node22',
    lib: {
      entry: resolve('studio/capabilities/installed-sdk-test-worker.ts'),
      formats: ['es'],
      fileName: () => 'worker.js',
    },
    rolldownOptions: { external },
  },
});
cpSync(
  join(output, 'capability-test-worker'),
  join(isolated, 'dist/electron/capability-test-worker'),
  { recursive: true },
);
const sdkPath = join(isolated, 'sdk/game-sdk/game-sdk.d.ts');
mkdirSync(join(isolated, 'sdk/game-sdk'), {
  recursive: true,
});
cpSync('sdk/game-sdk/game-sdk.d.ts', sdkPath);
cpSync(join(output, 'host'), join(isolated, 'dist/electron/host'), {
  recursive: true,
});
cpSync(
  join(output, 'native-session-worker'),
  join(isolated, 'dist/electron/native-session-worker'),
  { recursive: true },
);
cpSync('node_modules/typescript', join(isolated, 'node_modules/typescript'), {
  recursive: true,
});
cpSync('node_modules/electron/dist', join(isolated, 'electron'), {
  recursive: true,
});
mkdirSync(join(isolated, 'bin'));
for (const file of ['game-runtime.exe', 'kernelctl.exe'])
  cpSync(join('target/debug', file), join(isolated, 'bin', file));
writeFileSync(
  join(isolated, 'package.json'),
  JSON.stringify({ type: 'module' }),
);
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'settings'),
  engineVersion: 'test',
});
const project = manager.createProject({
  parentDirectory: isolated,
  directoryName: 'project',
  name: 'Installed recipe project',
  preset: 'empty-2d',
  initializeGit: false,
});
const manifestFile = join(project.root, 'project.aigame.json');
const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
manifest.capabilities = ['2d', '3d', 'ui'];
writeFileSync(manifestFile, JSON.stringify(manifest));
writeFileSync(
  join(project.root, 'scripts/game-sdk.d.ts'),
  '// Deliberately stale project declaration, never an installed contract.',
);
const electron = join(isolated, 'electron/electron.exe');
const runtimeEnv = {
  ELECTRON_RUN_AS_NODE: '1',
  PATH: join(process.env.SystemRoot, 'System32'),
  Path: join(process.env.SystemRoot, 'System32'),
  NODE_PATH: '',
};
writeFileSync(
  join(isolated, 'human.mjs'),
  `
import assert from 'node:assert/strict';
import { StudioCommandRegistry, NativeSessionHost } from './dist/electron/host/registry.mjs';
import {resolve} from 'node:path';
const registry=new StudioCommandRegistry({projectRoot:resolve('project'),kernelCliPath:resolve('bin/kernelctl.exe'),worldRuntimePath:resolve('bin/game-runtime.exe')});
try {
const list=registry.execute('capability.test.list').data;
await registry.executeNativeLive('runtime.run',{ticks:2,continuous:false});
const before=await registry.executeNativeLive('runtime.read_state');
const result=(await registry.executeAsync('capability.test.run',{id:${JSON.stringify(id)}})).data;
assert.deepEqual(await registry.executeNativeLive('runtime.read_state'),before);
assert.equal(result.passed,true);
const sdk=(await registry.executeAsync('capability.test.run',{id:${JSON.stringify(sdkId)}})).data;
assert.equal(sdk.passed,true,JSON.stringify(sdk.diagnostics));
const admission=(await registry.executeAsync('capability.test.run',{id:${JSON.stringify(admissionId)}})).data;
assert.equal(admission.passed,true,JSON.stringify(admission.diagnostics));
const description=registry.execute('runtime.sdk.describe').data;
assert.deepEqual(await registry.executeNativeLive('runtime.read_state'),before);
await assert.rejects(()=>registry.executeAsync('capability.test.run',{id:'missing:test'}),{code:'CAPABILITY_TEST_UNKNOWN'});
await assert.rejects(()=>registry.executeAsync('capability.test.run',{id:${JSON.stringify(id)},executable:'untrusted.exe'}),{code:'CAPABILITY_TEST_ARGUMENT'});
const abort=new AbortController();abort.abort();
await assert.rejects(()=>registry.executeAsync('capability.test.run',{id:${JSON.stringify(id)}},{signal:abort.signal}));
console.log(JSON.stringify({list,result,sdk,admission,description,previewUnchanged:true,unknownRejected:true,extraArgumentRejected:true,cancelled:true}));
} finally {await registry.executeNativeLive('runtime.stop');registry.dispose();await NativeSessionHost.shutdownIdleWorkers();}
`,
);
const bundleInputs = [
  ...inventory(join(isolated, 'dist/electron/host')),
  ...inventory(join(isolated, 'dist/electron/native-session-worker')),
  ...inventory(join(isolated, 'dist/electron/capability-test-worker')),
  ...inventory(join(isolated, 'templates')),
  ...inventory(join(isolated, 'node_modules/typescript')),
  ...inventory(join(isolated, 'electron')),
  ...inventory(join(isolated, 'bin')),
  join(isolated, 'human.mjs'),
  join(isolated, 'package.json'),
  ...inventory(project.root),
];
const bundleHashes = Object.fromEntries(bundleInputs.map((p) => [p, hash(p)]));
let status = 'FAIL',
  error,
  human,
  ai,
  capabilities,
  failed,
  sdkEvidence,
  admissionEvidence;
const client = nativeMcpClient(project.root, undefined, electron, {
  command: electron,
  args: [
    join(isolated, 'dist/electron/host/mcp.mjs'),
    '--project',
    project.root,
  ],
  env: {
    ...runtimeEnv,
    AIGAME_STUDIO_KERNEL_CLI: join(isolated, 'bin/kernelctl.exe'),
    AIGAME_STUDIO_WORLD_RUNTIME: join(isolated, 'bin/game-runtime.exe'),
    AIGAME_STUDIO_GAME_RUNTIME: join(isolated, 'bin/unused-player.exe'),
  },
});
try {
  const child = spawnSync(electron, ['human.mjs'], {
    cwd: isolated,
    windowsHide: true,
    env: { ...process.env, ...runtimeEnv },
    encoding: 'utf8',
    timeout: 60000,
    maxBuffer: 4 * 1024 * 1024,
  });
  writeFileSync(
    join(output, 'human.log'),
    (child.stdout ?? '') + '\n' + (child.stderr ?? ''),
  );
  assert.equal(child.status, 0, child.stderr);
  human = JSON.parse(
    child.stdout
      .trim()
      .split(/\r?\n/)
      .findLast((s) => s.startsWith('{')),
  );
  const list = await client.call('capability.test.list', {});
  assert.deepEqual(list, human.list);
  ai = await client.call('capability.test.run', { id });
  assert.equal(ai.passed, true);
  const exitedPids = [...human.result.runs, ...ai.runs].map((r) => r.pid);
  for (const pid of exitedPids)
    assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  const saved = await client.call('test.result', { id: ai.testRunId });
  assert.deepEqual(saved.result.runs, ai.runs);
  assert.equal(ai.fixtureSha256, human.result.fixtureSha256);
  assert.equal(ai.executableSha256, human.result.executableSha256);
  for (const result of [human.result, ai]) {
    assert.equal(result.runs.length, 2);
    assert.equal(new Set(result.runs.map((r) => r.pid)).size, 2);
    for (const run of result.runs) {
      assert.equal(run.checkpointSha256, human.result.runs[0].checkpointSha256);
      assert.equal(run.receipt.next_tick, 2);
      assert.notEqual(run.initial.session, run.restored.session);
      assert.deepEqual(
        run.receipt.sdk_access_work,
        run.resumed.sdk_access_work,
      );
    }
  }
  const sdk = await client.call('capability.test.run', { id: sdkId });
  assert.equal(sdk.passed, true, JSON.stringify(sdk.diagnostics));
  assert.equal(sdk.cases.length, 79);
  assert.equal(sdk.typeChecks.negativeExamples, 20);
  assert.equal(sdk.typeChecks.positiveDiagnostics, 0);
  assert.deepEqual(sdk.cases, human.sdk.cases);
  assert.equal(sdk.declarationSha256, hash(sdkPath));
  const api = await client.call('script.api', {});
  assert.equal(api.sha256, sdk.declarationSha256);
  assert.equal(api.projectMatches, false);
  assert.equal(api.content, readFileSync(sdkPath, 'utf8'));
  const description = await client.call('runtime.sdk.describe', {});
  assert.deepEqual(description, human.description);
  const sdkReport = await client.call('test.result', { id: sdk.testRunId });
  assert.deepEqual(sdkReport.result.cases, sdk.cases);
  const admission = await client.call('capability.test.run', {
    id: admissionId,
  });
  assert.equal(admission.passed, true, JSON.stringify(admission.diagnostics));
  assert.equal(admission.cases.length, 80);
  assert.equal(new Set(admission.cases.map((c) => c.id)).size, 80);
  assert.deepEqual(admission.cases, human.admission.cases);
  const admissionReport = await client.call('test.result', {
    id: admission.testRunId,
  });
  assert.deepEqual(admissionReport.result.cases, admission.cases);
  admissionEvidence = { admission, persisted: true };
  const declarationBytes = readFileSync(sdkPath);
  const corruptions = [];
  try {
    writeFileSync(
      sdkPath,
      'declare module "@aigame/sdk" { export interface GameContext { fake(): void; } }',
    );
    const corrupt = await client.call(
      'capability.test.run',
      { id: sdkId },
      true,
    );
    assert.equal(corrupt.status, 'failed');
    assert.equal(corrupt.passed, false);
    assert(
      corrupt.diagnostics.some((d) => d.code === 'SDK_CONTRACT_TEST_FAILED'),
    );
    corruptions.push({ kind: 'corrupt', receipt: corrupt });
    renameSync(sdkPath, sdkPath + '.removed');
    const missing = await client.call(
      'capability.test.run',
      { id: sdkId },
      true,
    );
    assert.equal(missing.status, 'failed');
    assert(
      missing.diagnostics.some((d) => d.code === 'SCRIPT_API_CONTRACT_MISSING'),
    );
    const missingApi = await client.call('script.api', {}, true);
    assert.equal(missingApi.code, 'SCRIPT_API_CONTRACT_MISSING');
    corruptions.push({ kind: 'missing', receipt: missing, api: missingApi });
    renameSync(sdkPath + '.removed', sdkPath);
  } finally {
    writeFileSync(sdkPath, declarationBytes);
  }
  sdkEvidence = { sdk, api, description, corruptions };
  const rejected = await client.call(
    'capability.test.run',
    { id: 'check:p17:authoring' },
    true,
  );
  assert.equal(rejected.code, 'CAPABILITY_TEST_UNKNOWN');
  capabilities = await client.call('capabilities.list', {});
  const core = capabilities.capabilities.find((c) => c.id === 'core');
  assert(core.tests.includes(id));
  assert(!core.admission.missing.includes('test:' + id));
  assert.equal(core.admission.declaration, 'INCOMPLETE');
  assert(core.admission.missing.some((m) => m.startsWith('test:check:')));
  const missingRecipes = new Set(
    capabilities.capabilities.flatMap((c) =>
      c.admission.missing.filter((m) => m.startsWith('test:')),
    ),
  );
  assert.equal(missingRecipes.size, 2);
  assert(
    capabilities.capabilities.every(
      (c) =>
        c.tests.includes(admissionId) &&
        !c.admission.missing.includes('test:' + admissionId),
    ),
  );
  assert(core.tests.includes(sdkId));
  assert(!core.tests.includes('check:r10:sdk-description'));
  assert(!core.admission.missing.includes('test:' + sdkId));
  assert(
    capabilities.capabilities.every(
      (c) => c.admission.declaration === 'INCOMPLETE',
    ),
  );
  // A missing native runtime is an invocation failure, never a passing recipe.
  const { runInstalledCapabilityTest } = await import(
    pathToFileURL(
      resolve('studio/capabilities/installed-capability-test-runner.ts'),
    )
  );
  await assert.rejects(() =>
    runInstalledCapabilityTest(
      id,
      join(isolated, 'bin/absent.exe'),
      new AbortController().signal,
    ),
  );
  const brokenRoot = join(isolated, 'broken-runtime');
  mkdirSync(brokenRoot);
  cpSync(
    join(isolated, 'bin/kernelctl.exe'),
    join(brokenRoot, 'game-runtime.exe'),
  );
  bundleHashes[join(brokenRoot, 'game-runtime.exe')] = hash(
    join(brokenRoot, 'game-runtime.exe'),
  );
  const brokenClient = nativeMcpClient(project.root, undefined, electron, {
    command: electron,
    args: [
      join(isolated, 'dist/electron/host/mcp.mjs'),
      '--project',
      project.root,
    ],
    env: {
      ...runtimeEnv,
      AIGAME_STUDIO_KERNEL_CLI: join(isolated, 'bin/kernelctl.exe'),
      AIGAME_STUDIO_WORLD_RUNTIME: join(brokenRoot, 'script-host.exe'),
      AIGAME_STUDIO_GAME_RUNTIME: join(isolated, 'bin/unused-player.exe'),
    },
  });
  let broken;
  try {
    broken = await brokenClient.call('capability.test.run', { id }, true);
    assert.equal(broken.passed, false);
    assert.equal(broken.status, 'failed');
    assert(broken.diagnostics.length > 0);
    const savedFailure = await brokenClient.call('test.result', {
      id: broken.testRunId,
    });
    assert.equal(savedFailure.result.status, 'failed');
  } finally {
    await brokenClient.close();
  }
  failed = {
    missingExecutableRejected: true,
    unknownRecipe: rejected,
    brokenRuntime: broken,
    exitedPids,
  };
  for (const [p, h] of Object.entries({ ...hashes, ...bundleHashes }))
    assert.equal(hash(p), h, p);
  status = 'PASS';
} catch (e) {
  error = e.stack ?? String(e);
} finally {
  await client.close();
}
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status,
      error,
      qualification: 'NOT_RUN',
      isolated,
      launchRuntime:
        'Copied Electron with System32-only PATH and empty NODE_PATH',
      human,
      ai,
      capabilities,
      failed,
      sdkEvidence,
      admissionEvidence,
      hashes,
      bundleHashes,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ status, output, error }));
if (error) process.exitCode = 1;
