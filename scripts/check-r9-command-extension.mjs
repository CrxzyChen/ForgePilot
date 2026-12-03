import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve, relative } from 'node:path';
import electron from 'electron';
import { copySchedulingFixture } from './r9/scheduling-fixture.mjs';
import { MODEL_LIMITS } from '../studio/model/model-recipe.ts';

const root = resolve('.');
const output = mkdtempSync(resolve('artifacts/r9-command-extension-'));
const copy = join(output, 'workspace');
mkdirSync(copy);
const hash = (value) => createHash('sha256').update(value).digest('hex');
function inventory(directory, skip = new Set()) {
  const result = {};
  function visit(path) {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      if (skip.has(entry.name)) continue;
      const next = join(path, entry.name);
      assert(!entry.isSymbolicLink(), `Unexpected source link: ${next}`);
      if (entry.isDirectory()) visit(next);
      else
        result[relative(directory, next).replaceAll('\\', '/')] = hash(
          readFileSync(next),
        );
    }
  }
  visit(directory);
  return result;
}
const original = inventory('studio');
for (const directory of [
  'studio',
  'scripts',
  'lib',
  'schemas',
  'templates',
  'assets',
  'generated',
])
  cpSync(directory, join(copy, directory), { recursive: true });
for (const file of ['package.json', 'tsconfig.json', 'next-env.d.ts'])
  cpSync(file, join(copy, file));
symlinkSync(join(root, 'node_modules'), join(copy, 'node_modules'), 'junction');
const changed = [];
function edit(path, replacements, ownership) {
  const target = join(copy, path);
  const before = readFileSync(target, 'utf8');
  let after = before;
  for (const [find, replacement] of replacements) {
    assert.equal(
      after.split(find).length,
      2,
      `Unique anchor: ${path}: ${find}`,
    );
    after = after.replace(find, replacement);
  }
  writeFileSync(target, after);
  const evidence = join(output, `diff-${changed.length}.json`);
  writeFileSync(evidence, JSON.stringify({ path, before, after }, null, 2));
  changed.push({
    path,
    ownership,
    beforeSha256: hash(before),
    afterSha256: hash(after),
    diff: relative(output, evidence),
  });
}
edit(
  'studio/commands/domains/model-jobs.ts',
  [
    [
      'import { ModelBuildJobs }',
      "import { MODEL_LIMITS } from '../../model/model-recipe.ts';\nimport { ModelBuildJobs }",
    ],
    [
      "  'model.build.start': {",
      `  'model.build.limits': {
    parse(input) { stringFields(input, []); return {}; },
    execute() { return { sourceBytes: MODEL_LIMITS.sourceBytes, parts: MODEL_LIMITS.parts, materials: MODEL_LIMITS.materials }; },
  },
  'model.build.start': {`,
    ],
  ],
  'modelJobs domain implementation',
);
edit(
  'studio/contracts/commands/model-jobs.ts',
  [
    [
      'export interface ModelJobCommandInputs {',
      "export interface ModelJobCommandInputs {\n  'model.build.limits': Record<string, never>;",
    ],
    [
      'export interface ModelJobCommandResults {',
      "export interface ModelJobCommandResults {\n  'model.build.limits': { sourceBytes: number; parts: number; materials: number };",
    ],
  ],
  'modelJobs public DTO contract (same domain)',
);
edit(
  'studio/contracts/commands/model-job-schemas.ts',
  [
    [
      'export const MODEL_JOB_TOOLS = [',
      `export const MODEL_JOB_TOOLS = [
  { name: 'model.build.limits', description: 'Read current model build source, part and material limits.', annotations: { readOnlyHint: true, destructiveHint: false }, inputSchema: { type: 'object', properties: {}, additionalProperties: false } },`,
    ],
  ],
  'modelJobs single tool registration point',
);
const verifier = 'studio/electron/document-session-verification.ts';
// Test harness replacement is recorded separately; it never implements or dispatches the command.
const testSource = readFileSync(
  'scripts/r9/command-extension-verification.ts',
  'utf8',
).replace("'../../studio/model/model-recipe.ts'", "'../model/model-recipe.ts'");
writeFileSync(join(copy, verifier), testSource);
const after = inventory(join(copy, 'studio'));
const actualDiff = Object.keys(after)
  .filter((path) => original[path] !== after[path])
  .map((path) => `studio/${path}`)
  .sort((a, b) => a.localeCompare(b));
assert.deepEqual(
  actualDiff,
  [...changed.map((item) => item.path), verifier].sort((a, b) =>
    a.localeCompare(b),
  ),
);
const config = JSON.parse(readFileSync(join(copy, 'tsconfig.json'), 'utf8'));
config.include = ['studio/**/*.ts', 'studio/**/*.tsx'];
config.compilerOptions.incremental = false;
writeFileSync(
  join(copy, 'tsconfig.drill.json'),
  JSON.stringify(config, null, 2),
);
function run(label, executable, args, options = {}) {
  const result = spawnSync(executable, args, {
    cwd: copy,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 180_000,
    maxBuffer: 24 * 1024 * 1024,
    ...options,
  });
  writeFileSync(
    join(output, `${label}.log`),
    (result.stdout ?? '') + (result.stderr ?? '') + String(result.error ?? ''),
  );
  assert.equal(
    result.status,
    0,
    `${label}: ${result.stdout}\n${result.stderr}\n${result.error ?? ''}`,
  );
  console.log(`PASS ${label}`);
  return result;
}
run('typecheck', process.execPath, [
  join(root, 'node_modules/typescript/bin/tsc'),
  '-p',
  'tsconfig.drill.json',
]);
const { projects } = copySchedulingFixture(output);
const authoredBefore = inventory(
  projects.runtime,
  new Set(['.aigame', '.git']),
);
const expected = {
  sourceBytes: MODEL_LIMITS.sourceBytes,
  parts: MODEL_LIMITS.parts,
  materials: MODEL_LIMITS.materials,
};
const requests = [
  { jsonrpc: '2.0', id: 1, method: 'tools/list' },
  {
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/call',
    params: { name: 'model.build.limits', arguments: {} },
  },
  {
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: 'model.build.limits', arguments: { injected: true } },
  },
];
const rpc = run(
  'mcp',
  process.execPath,
  ['studio/server/engine-mcp-server.ts', '--project', projects.runtime],
  {
    input: requests.map(JSON.stringify).join('\n') + '\n',
    env: {
      ...process.env,
      AIGAME_STUDIO_THREAD_BINDING: '',
      AIGAME_STUDIO_ASSET_BROKER_URL: '',
      AIGAME_STUDIO_ASSET_BROKER_TOKEN: '',
      AIGAME_STUDIO_KERNEL_CLI: join(root, 'target/debug/kernelctl.exe'),
    },
  },
);
const replies = rpc.stdout.trim().split('\n').map(JSON.parse);
const tools = replies.find((item) => item.id === 1).result.tools;
assert.equal(
  tools.filter((tool) => tool.name === 'model.build.limits').length,
  1,
);
for (const name of [
  'model.build.limits',
  'model.build.status',
  'model.build.result',
])
  assert.deepEqual(tools.find((tool) => tool.name === name).annotations, {
    readOnlyHint: true,
    destructiveHint: false,
  });
for (const name of [
  'model.build.start',
  'model.build.cancel',
  'model.build.resume',
])
  assert.deepEqual(tools.find((tool) => tool.name === name).annotations, {
    readOnlyHint: false,
    destructiveHint: false,
  });
assert.equal(replies.find((item) => item.id === 2).result.isError, false);
assert.deepEqual(
  replies.find((item) => item.id === 2).result.structuredContent,
  expected,
);
assert.equal(replies.find((item) => item.id === 3).result.isError, true);
assert.equal(
  replies.find((item) => item.id === 3).result.structuredContent.code,
  'MODEL_JOB_ARGUMENT',
);
const appRoot = join(copy, 'artifacts/app');
mkdirSync(join(appRoot, 'target/debug'), { recursive: true });
cpSync('templates', join(appRoot, 'templates'), { recursive: true });
cpSync('package.json', join(appRoot, 'package.json'));
for (const name of [
  'kernelctl',
  'ai-game-player',
  'game-runtime',
  'studio-compute-guard',
])
  cpSync(
    join(root, `target/debug/${name}.exe`),
    join(appRoot, `target/debug/${name}.exe`),
  );
mkdirSync(join(appRoot, 'bin'));
cpSync(
  join(root, 'target/debug/kernelctl.exe'),
  join(appRoot, 'bin/kernelctl.exe'),
);
run('build', process.execPath, ['scripts/build-electron.mjs'], {
  env: {
    ...process.env,
    AIGAME_STUDIO_BUILD_OUTPUT: join(appRoot, 'dist/electron'),
  },
});
const gate = join(output, 'config.json');
writeFileSync(gate, JSON.stringify({ mode: 'documents', output }));
run('electron', electron, [join(appRoot, 'dist/electron/main/main.js')], {
  timeout: 90_000,
  env: {
    ...process.env,
    AIGAME_STUDIO_ROOT: appRoot,
    AIGAME_STUDIO_USER_DATA: join(output, 'user-data'),
    AIGAME_STUDIO_R9_GATE_PROJECT: projects.runtime,
    AIGAME_STUDIO_R9_GATE_CONFIG: gate,
    AIGAME_COMPUTE_SERVICE_DIRECTORY: join(output, 'service'),
  },
});
const ui = JSON.parse(readFileSync(join(output, 'ui-result.json'), 'utf8'));
assert(ui.passed);
assert.deepEqual(ui.success.value.data, expected);
assert.deepEqual(
  inventory(projects.runtime, new Set(['.aigame', '.git'])),
  authoredBefore,
);
assert.deepEqual(
  inventory('studio'),
  original,
  'Drill must leave production Studio untouched',
);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      acceptance: 'P58-01',
      command: 'model.build.limits',
      isolatedWorkspace: copy,
      budget: {
        domainModules: 1,
        registrationPoints: 1,
        productionFiles: 3,
        uiBridgeEdits: 0,
        mcpBridgeEdits: 0,
      },
      changed,
      actualDiff,
      harness: {
        path: verifier,
        sha256: hash(testSource),
        purpose: 'Actual Studio development-gate verifier only',
      },
      typecheck: true,
      mcpDiscoveryAndCall: true,
      actualElectronDiscoveryAndCall: true,
      invalidArgumentsRejected: true,
      authoredFilesUnchanged: true,
      originalStudioUnchanged: true,
      sources: {
        ...Object.fromEntries(
          Object.entries(original).map(([path, sha]) => [
            `studio/${path}`,
            sha,
          ]),
        ),
        'scripts/check-r9-command-extension.mjs': hash(
          readFileSync('scripts/check-r9-command-extension.mjs'),
        ),
        'scripts/r9/command-extension-verification.ts': hash(
          readFileSync('scripts/r9/command-extension-verification.ts'),
        ),
      },
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ passed: true, output }));
