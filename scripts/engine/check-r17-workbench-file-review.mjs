import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../../studio/workspace/changesets/index.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const baseline = process.argv.includes('--baseline'),
  parent = resolve('artifacts/engine-functional/r17-workbench-file-review');
mkdirSync(parent, { recursive: true });
const out = mkdtempSync(join(parent, 'run-')),
  root = join(out, 'project'),
  appRoot = join(out, 'app'),
  buildRoot = join(appRoot, 'dist/electron');
mkdirSync(appRoot);
const fixturePath =
    'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json',
  seed = readJson(fixturePath).presets.find((p) => p.preset === '2d');
for (const [p, h] of Object.entries(seed.sourceHashes))
  assert.equal(hashFile(join(seed.root, p)), h);
cpSync(seed.root, root, { recursive: true });
for (const name of ['target', 'templates', 'schemas', 'third-party', 'assets'])
  symlinkSync(resolve(name), join(appRoot, name), 'junction');
writeFileSync(
  join(appRoot, 'package.json'),
  JSON.stringify({ type: 'module', private: true }),
);
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, 'fixture-service');
const before = 'OLD-FIRST\n' + '原始🙂 middle\n'.repeat(40000) + 'OLD-LAST\n',
  after = 'NEW-FIRST\n' + '修改🙂 middle\n'.repeat(40000) + 'NEW-LAST\n';
writeFileSync(join(root, 'review.txt'), before);
const sha = (s) => createHash('sha256').update(s).digest('hex');
const registry = new StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
});
const service = new StudioChangeSetService({
  projectRoot: root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  registry,
});
let proposal, emptyProposal, binaryProposal, smallProposal;
try {
  proposal = await service.propose({
    summary: 'Workbench complete file review',
    operations: [
      {
        command: 'project.file.write',
        input: { path: 'review.txt', baseHash: sha(before), content: after },
      },
    ],
  });
  assert.equal(proposal.files[0].beforeText, null);
  assert.equal(proposal.files[0].afterText, null);
  smallProposal = await service.propose({
    summary: 'Small text review',
    operations: [
      {
        command: 'project.file.create',
        input: {
          path: 'small-review.txt',
          content: 'SMALL-FIRST\nsmall change\n',
        },
      },
    ],
  });
  emptyProposal = await service.propose({
    summary: 'Existing empty file review',
    operations: [
      {
        command: 'project.file.create',
        input: { path: 'empty-review.txt', content: '' },
      },
    ],
  });
  binaryProposal = await service.propose({
    summary: 'Unavailable binary text review',
    operations: [
      {
        command: 'project.file.create',
        input: { path: 'binary-review.txt', content: 'binary\u0000content' },
      },
    ],
  });
} finally {
  registry.dispose();
}
const fingerprint = workspaceFingerprint(root);
const config = join(out, 'config.json');
writeFileSync(
  config,
  JSON.stringify(
    {
      out,
      root,
      appRoot,
      changeId: proposal.id,
      proposalHash: proposal.proposalHash,
      emptyChangeId: emptyProposal.id,
      smallChangeId: smallProposal.id,
      binaryChangeId: binaryProposal.id,
      expected: {
        beforeHash: sha(before),
        afterHash: sha(after),
        beforeLength: before.length,
        afterLength: after.length,
      },
    },
    null,
    2,
  ),
);
// The ordinary build is copied with one read-only renderer observation hook.
let builder = readFileSync('scripts/build-electron.mjs', 'utf8');
for (const name of [
  'mikktspace-bundle-plugin.mjs',
  'copy-installed-authoring-fixtures.mjs',
])
  builder = builder.replace(
    `'./${name}'`,
    JSON.stringify(pathToFileURL(resolve('scripts', name)).href),
  );
const marker = 'plugins: [react()],';
assert.equal(builder.split(marker).length, 2);
builder = builder.replace(
  marker,
  `plugins: [react(), { name:'owned-review-model-observer', transform(code,id) { if(id.replaceAll('\\\\','/').endsWith('/SourceEditor.tsx')) return {code:code+'\\n;globalThis.__r17ReviewModels = () => monaco.editor.getModels().map(m => ({uri:m.uri.toString(),value:m.getValue()}));',map:null}; } }],`,
);
const buildScript = join(out, 'build.mjs');
writeFileSync(buildScript, builder);
const electron = createRequire(import.meta.url)('electron'),
  probe = 'scripts/engine/r17-workbench-review-probe.mjs';
const all = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? all(join(dir, e.name)) : [join(dir, e.name)],
  );
const artifacts = [config, buildScript];
async function run(exe, args, env, name, timeout) {
  const child = spawn(exe, args, {
    windowsHide: true,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '',
    stderr = '';
  child.stdout.on('data', (b) => (stdout += b));
  child.stderr.on('data', (b) => (stderr += b));
  const timer = setTimeout(() => child.kill(), timeout);
  const exit = await new Promise((res, rej) => {
    child.once('close', res);
    child.once('error', rej);
  }).finally(() => clearTimeout(timer));
  const path = join(out, name + '.json');
  writeFileSync(
    path,
    JSON.stringify({ exe, args, exit, stdout, stderr }, null, 2),
  );
  artifacts.push(path);
  return { exit, stderr };
}
await runEngineGate(
  'R17',
  'r17-studio-ai-delivery/1',
  'P88-01-workbench-file-review',
  baseline
    ? 'BASELINE'
    : 'ACTUAL_WORKBENCH_INITIAL_AND_RESTORED_COMPLETE_TEXT_REVIEW',
  [
    {
      id: 'real-electron-complete-file-initial-and-restore',
      async run() {
        const built = await run(
          process.execPath,
          [buildScript],
          { ...process.env, AIGAME_STUDIO_BUILD_OUTPUT: buildRoot },
          'build',
          300000,
        );
        assert.equal(built.exit, 0, built.stderr);
        artifacts.push(...all(buildRoot));
        const env = { ...process.env };
        delete env.ELECTRON_RUN_AS_NODE;
        for (const key of Object.keys(env))
          if (key.startsWith('AIGAME_STUDIO_') && key.includes('GATE'))
            delete env[key];
        const ran = await run(
          electron,
          [resolve(probe), config],
          env,
          'process',
          120000,
        );
        for (const name of [
          'ui-result.json',
          'initial.png',
          'restored.png',
          'initial.png.geometry.json',
          'restored.png.geometry.json',
          'side-by-side.png',
          'side-by-side.png.geometry.json',
          'scrolled.png',
          'error.png',
          'loading.png',
          'ipc-observation.json',
          'dom.txt',
        ])
          if (existsSync(join(out, name))) artifacts.push(join(out, name));
        assert.equal(workspaceFingerprint(root), fingerprint);
        const ui = readJson(join(out, 'ui-result.json'));
        assert.equal(ran.exit, 0, JSON.stringify(ui));
        assert.equal(ui.status, 'PASS');
        assert.equal(ui.cases.length, 10);
        assert(ui.cases.every((c) => c.status === 'PASS'));
        return { ...ui, sourceUnchanged: true };
      },
    },
  ],
  [
    process.argv[1],
    probe,
    config,
    buildScript,
    fixturePath,
    electron,
    process.execPath,
    'package-lock.json',
    'scripts/build-electron.mjs',
    'scripts/mikktspace-bundle-plugin.mjs',
    'scripts/copy-installed-authoring-fixtures.mjs',
    'docs/design/R17-WORKBENCH-FILE-REVIEW-CONTRACT-v2.json',
    'docs/design/R17-WORKBENCH-INLINE-CLIPPING-CONTRACT-v1.json',
    ...all('studio'),
    ...all(root).filter((p) => !p.replaceAll('\\', '/').includes('/.aigame/')),
  ],
  () => artifacts,
);
