// CPU-only: actual private Node worker/IPC, with compiler and registry controlled.
import assert from 'node:assert/strict';
import child from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes, syncBuiltinESMExports } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  computeInstalledUiFontPath,
  computeNativePath,
} from '../studio/runtime-host/compute-native-path.ts';
import { build } from 'vite';
import { parseChangeSetPreview } from '../studio/workspace/changesets/preview-task.ts';
import {
  startChangeSetPreviewWorker,
  startChangeSetApprovalWorker,
} from '../studio/workspace/changesets/preview-executor.ts';

const out = resolve(process.argv[2] ?? '');
assert(
  process.argv[2] && !existsSync(out),
  'Provide a fresh evidence directory.',
);
mkdirSync(out, { recursive: true });
const root = resolve('.'),
  cases = [];
const hash = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
const sourcePaths = [
  'studio/runtime-host/compute-native-path.ts',
  'studio/workspace/changesets/preview-executor.ts',
  'studio/workspace/changesets/preview-worker.ts',
  'studio/workspace/changesets/preview-task.ts',
  'studio/workspace/changesets/preview-protocol.ts',
  'scripts/check-changeset-font-host.mjs',
];
const sources = Object.fromEntries(sourcePaths.map((p) => [p, hash(p)]));
async function test(id, run) {
  try {
    await run();
    cases.push({ id, status: 'PASS' });
  } catch (error) {
    cases.push({
      id,
      status: 'FAIL',
      error: String(error),
      stack: error?.stack,
    });
  }
}
const installedFont = resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');
await test('source-font-resolver-is-installed-root-not-working-directory', () => {
  assert(existsSync(installedFont));
  const cwd = process.cwd();
  try {
    process.chdir(out);
    assert.equal(computeInstalledUiFontPath(), installedFont);
    assert.equal(
      computeNativePath('studio-compute-guard'),
      resolve(
        root,
        'target/debug',
        process.platform === 'win32'
          ? 'studio-compute-guard.exe'
          : 'studio-compute-guard',
      ),
    );
  } finally {
    process.chdir(cwd);
  }
});
await test('isolated-build-binds-framework-tools-and-font-without-cwd-or-project-overrides', async () => {
  const isolated = join(out, 'deep/isolated/electron/compute-service');
  await build({
    configFile: false,
    publicDir: false,
    logLevel: 'silent',
    define: { __AIGAME_ISOLATED_FRAMEWORK_ROOT__: JSON.stringify(root) },
    build: {
      outDir: isolated,
      emptyOutDir: false,
      target: 'node22',
      lib: {
        entry: resolve(root, 'studio/runtime-host/compute-native-path.ts'),
        formats: ['es'],
        fileName: () => 'paths.mjs',
      },
      rolldownOptions: { external: (id) => id.startsWith('node:') },
    },
  });
  const cwd = process.cwd(),
    oldRoot = process.env.AIGAME_STUDIO_ROOT;
  try {
    process.chdir(out);
    process.env.AIGAME_STUDIO_ROOT = join(out, 'untrusted-project');
    const paths = await import(pathToFileURL(join(isolated, 'paths.mjs')).href);
    assert.equal(paths.computeInstalledUiFontPath(), installedFont);
    for (const name of ['studio-compute-guard', 'game-runtime']) {
      const executable = process.platform === 'win32' ? name + '.exe' : name;
      const packaged = join(root, 'bin', executable);
      assert.equal(
        paths.computeNativePath(name),
        existsSync(packaged)
          ? packaged
          : join(root, 'target/debug', executable),
      );
    }
  } finally {
    process.chdir(cwd);
    if (oldRoot === undefined) delete process.env.AIGAME_STUDIO_ROOT;
    else process.env.AIGAME_STUDIO_ROOT = oldRoot;
  }
});
await test('real-package-layout-relative-path-is-shared-by-main-and-worker', async () => {
  const code = stripTypeScriptTypes(
    readFileSync(resolve('studio/runtime-host/compute-native-path.ts'), 'utf8'),
  );
  const appRoot = join(out, 'installed-app');
  for (const owner of ['main', 'compute-worker', 'changeset-preview-worker']) {
    const modulePath = join(appRoot, 'dist/electron', owner, 'native-path.mjs');
    mkdirSync(dirname(modulePath), { recursive: true });
    writeFileSync(modulePath, code, { flag: 'wx' });
    const paths = await import(pathToFileURL(modulePath).href);
    assert.equal(
      paths.computeInstalledUiFontPath(),
      join(appRoot, 'third-party/ai-game-sans-sc/AIGameSansSC.ttf'),
    );
    const executable =
      process.platform === 'win32'
        ? 'studio-compute-guard.exe'
        : 'studio-compute-guard';
    assert.equal(
      paths.computeNativePath('studio-compute-guard'),
      join(appRoot, 'target/debug', executable),
    );
  }
  const executable =
    process.platform === 'win32'
      ? 'studio-compute-guard.exe'
      : 'studio-compute-guard';
  mkdirSync(join(appRoot, 'bin'));
  writeFileSync(join(appRoot, 'bin', executable), 'layout fixture');
  const paths = await import(
    pathToFileURL(join(appRoot, 'dist/electron/main/native-path.mjs')).href
  );
  assert.equal(
    paths.computeNativePath('studio-compute-guard'),
    join(appRoot, 'bin', executable),
  );
  // Actual packaging places the font beside dist, not in a project or worker.
  const packaging = readFileSync('scripts/package-studio-windows.mjs', 'utf8');
  assert(
    packaging.includes(
      "join(appRoot, 'third-party/ai-game-sans-sc/AIGameSansSC.ttf')",
    ),
  );
});
const input = {
  kind: 'changeset-preview',
  requestId: 'trusted-font-preview',
  projectRoot: out,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
  proposal: {
    summary: 'CPU font transport',
    operations: [
      {
        command: 'project.file.write',
        input: { path: 'note.txt', content: 'note', baseHash: null },
      },
    ],
  },
};
await test('public-task-rejects-font-and-private-workspace-options', () => {
  const runtime = resolve('target/debug/game-runtime.exe');
  assert.deepEqual(parseChangeSetPreview(input, runtime), input);
  for (const extra of [
    { uiFontPath: installedFont },
    { fontPath: installedFont },
    { previewDirectory: out },
    { options: { uiFontPath: installedFont } },
  ])
    assert.throws(
      () => parseChangeSetPreview({ ...input, ...extra }, runtime),
      { code: 'CHANGESET_PREVIEW_INPUT' },
    );
  assert.throws(
    () =>
      parseChangeSetPreview(
        { ...input, inspectorExecutable: join(out, 'arbitrary.exe') },
        runtime,
      ),
    { code: 'CHANGESET_PREVIEW_INPUT' },
  );
});

const preload = join(out, 'controlled-worker-preload.mjs');
writeFileSync(
  preload,
  `import child from 'node:child_process';
import { registerHooks, syncBuiltinESMExports } from 'node:module';
const forbidden = () => { throw new Error('Native/subprocess execution is forbidden in CPU font transport checks.'); };
for (const key of ['spawn','spawnSync','exec','execSync','execFile','execFileSync','fork']) child[key] = forbidden;
syncBuiltinESMExports();
registerHooks({ load(url, context, next) {
  if (url === ${JSON.stringify(pathToFileURL(resolve('studio/workspace/studio-command-registry.ts')).href)})
    return { format:'module', shortCircuit:true, source:
      'export class StudioCommandRegistry { constructor(options) { this.options=options; } dispose() {} }' };
  if (url === ${JSON.stringify(pathToFileURL(resolve('studio/workspace/changesets/index.ts')).href)})
    return { format:'module', shortCircuit:true, source:
      'export class StudioChangeSetService { constructor(options) { this.options=options; } prepareProposal() { return { status:"awaitingApproval", registryOptions:this.options.registry.options, scratch:this.options.previewDirectory }; } prepareOrdinaryApproval(changeId,proposalHash) { return { changeId,proposalHash,registryOptions:this.options.registry.options,scratch:this.options.previewDirectory }; } }' };
  return next(url,context);
}});
`,
  { flag: 'wx' },
);
// The production adapter intentionally does not inherit NODE_OPTIONS. Only this
// CPU test inserts a controlled preload into the otherwise real worker launch.
const originalSpawn = child.spawn;
child.spawn = function (executable, args, options) {
  assert.equal(executable, process.execPath);
  assert.equal(
    args.at(-1),
    resolve('studio/workspace/changesets/preview-worker.ts'),
  );
  return originalSpawn(
    executable,
    ['--import', pathToFileURL(preload).href, ...args],
    options,
  );
};
syncBuiltinESMExports();
try {
  for (const kind of ['preview', 'approval'])
    await test(`actual-${kind}-worker-receives-trusted-font-and-retires-scratch`, async () => {
      for (const trusted of [undefined, join(out, 'host-selected-font.ttf')]) {
        const selected = trusted ?? installedFont;
        const injected = {
          ...input,
          uiFontPath: join(out, 'project-must-not-select-font.ttf'),
        };
        const task =
          kind === 'preview'
            ? startChangeSetPreviewWorker(injected, { uiFontPath: trusted })
            : startChangeSetApprovalWorker(
                {
                  ...injected,
                  kind: 'changeset-approval',
                  changeId: 'change:font',
                  expectedProposalHash: 'a'.repeat(64),
                },
                { uiFontPath: trusted },
              );
        let reply;
        try {
          reply = await task.result;
        } finally {
          await task.closed;
        }
        const details = kind === 'preview' ? reply.proposal : reply.prepared;
        assert.equal(details.registryOptions.uiFontPath, selected);
        assert.equal(
          details.registryOptions.playerExecutablePath,
          input.inspectorExecutable,
        );
        assert.equal(details.registryOptions.projectRoot, out);
        assert(!existsSync(details.scratch));
      }
    });
} finally {
  child.spawn = originalSpawn;
  syncBuiltinESMExports();
}
const changedSources = sourcePaths.filter((p) => hash(p) !== sources[p]);
const result = {
  status:
    cases.every((c) => c.status === 'PASS') && !changedSources.length
      ? 'PASS'
      : 'FAIL',
  passed: cases.filter((c) => c.status === 'PASS').length,
  failed: cases.filter((c) => c.status === 'FAIL').length,
  cases,
  sources,
  changedSources,
  nativeGpuCargo: 'NOT_RUN',
  scope:
    'CPU only. Resolver uses actual source and same code in real installed relative layout. Four actual Node worker/IPC cycles execute production adapter/worker functions with controlled registry/compiler; native subprocesses are forbidden. This is not real font decoding, native compilation, Electron packaging or game acceptance.',
};
writeFileSync(
  join(out, 'result.json'),
  JSON.stringify(result, null, 2) + '\n',
  { flag: 'wx' },
);
console.log(
  JSON.stringify({
    status: result.status,
    passed: result.passed,
    failed: result.failed,
    out,
  }),
);
if (result.status !== 'PASS') process.exitCode = 1;
