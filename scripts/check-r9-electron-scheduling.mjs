import assert from 'node:assert/strict';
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
import electron from 'electron';
import { copySchedulingFixture } from './r9/scheduling-fixture.mjs';
const lifecycle = process.argv.includes('--lifecycle');
const output = mkdtempSync(
  resolve(`artifacts/r9-electron-${lifecycle ? 'lifecycle' : 'scheduling'}-`),
);
const appRoot = join(output, 'app');
const { projects, model, animation, spec } = copySchedulingFixture(output);
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
mkdirSync(join(appRoot, 'bin'), { recursive: true });
mkdirSync(join(appRoot, 'target/debug'), { recursive: true });
cpSync('package.json', join(appRoot, 'package.json'));
cpSync('templates', join(appRoot, 'templates'), { recursive: true });
for (const name of [
  'kernelctl',
  'ai-game-player',
  'game-runtime',
  'studio-compute-guard',
]) {
  const file = name + '.exe';
  cpSync(join('target/debug', file), join(appRoot, 'target/debug', file));
  if (name === 'kernelctl')
    cpSync(join('target/debug', file), join(appRoot, 'bin', file));
}
const build = spawnSync(process.execPath, ['scripts/build-electron.mjs'], {
  encoding: 'utf8',
  windowsHide: true,
  timeout: 180000,
  env: {
    ...process.env,
    AIGAME_STUDIO_BUILD_OUTPUT: join(appRoot, 'dist/electron'),
  },
});
writeFileSync(join(output, 'build.log'), build.stdout + build.stderr);
assert.equal(build.status, 0, build.stdout + build.stderr);
console.log('PASS isolated actual Studio build');
const reports = [];
for (const chain of ['runtime', 'changeset', 'model', 'animation']) {
  if (chain === 'model') {
    mkdirSync(join(projects.model, 'models'), { recursive: true });
    writeFileSync(join(projects.model, 'models/r9.model.json'), model);
  }
  const input =
    chain === 'runtime'
      ? { ticks: 1, seed: 42, continuous: false, persistTrace: false }
      : chain === 'changeset'
        ? {
            summary: 'R9 Electron proposal',
            operations: [
              {
                command: 'project.file.write',
                input: {
                  path: 'review.txt',
                  content: 'candidate',
                  baseHash: hash('initial'),
                },
              },
            ],
          }
        : chain === 'model'
          ? { path: 'models/r9.model.json', expectedSourceHash: hash(model) }
          : {
              path: 'animations/r9.animation.json',
              expectedSourceHash: null,
              source: animation,
            };
  const config = join(output, chain + '-config.json');
  writeFileSync(
    config,
    JSON.stringify({
      mode: lifecycle ? 'lifecycle' : 'responsiveness',
      chain,
      output,
      input,
      contentionRoot: projects.changeset,
      measurement: spec.measurement,
    }),
  );
  const run = spawnSync(
    electron,
    [join(appRoot, 'dist/electron/main/main.js')],
    {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 90000,
      env: {
        ...process.env,
        AIGAME_STUDIO_ROOT: appRoot,
        AIGAME_STUDIO_USER_DATA: join(output, chain + '-user-data'),
        AIGAME_STUDIO_R9_GATE_PROJECT: projects[chain],
        AIGAME_STUDIO_R9_GATE_CONFIG: config,
        AIGAME_COMPUTE_SERVICE_DIRECTORY: join(output, chain + '-service'),
      },
    },
  );
  writeFileSync(join(output, chain + '.log'), run.stdout + run.stderr);
  assert.equal(
    run.status,
    0,
    chain + ': ' + run.stdout + run.stderr + String(run.error ?? ''),
  );
  const report = JSON.parse(readFileSync(join(output, chain + '-result.json')));
  assert(report.passed);
  reports.push(report);
  console.log(
    JSON.stringify({
      chain,
      queryP95Ms: report.query?.p95Ms,
      inputP95Ms: report.input?.p95Ms,
      cases: report.cases,
    }),
  );
}
const paths = [
  'scripts/check-r9-electron-scheduling.mjs',
  'studio/electron/scheduling-verification.ts',
  'studio/electron/scheduling-lifecycle-verification.ts',
  'studio/electron/main.ts',
  'studio/electron/preload.ts',
  'studio/workspace/studio-command-registry.ts',
  'scripts/build-electron.mjs',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      reports,
      sources: Object.fromEntries(paths.map((p) => [p, hash(readFileSync(p))])),
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ passed: true, output }));
