import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, join, resolve, sep } from 'node:path';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const baseline = 'artifacts/engine-functional/R17/P88-02-port-baseline/run-cLD2rD/result.json';
const report = readJson<any>(baseline);
const builds = report.cases.filter((c: any) => c.id.endsWith('/build')).map((c: any) => { assert.equal(c.status, 'PASS'); return { preset: c.id.split('/')[1], build: c.details.value }; }); assert.equal(builds.length, 3);
const base = resolve('artifacts/engine-functional/r17-independent-build'); mkdirSync(base, { recursive: true }); const out = mkdtempSync(join(base, 'run-'));
const rows: any[] = [];
const files: string[] = [];
const prepared = builds.map(({ preset, build }: any) => {
  const root = join(out, preset); mkdirSync(root); const independent = join(root, 'portable'); cpSync(build.outputDirectory, independent, { recursive: true }); const cwd = join(root, 'empty-working-directory'); mkdirSync(cwd);
  for (const [file, hash] of Object.entries(build.files)) assert.equal(hashFile(join(independent, file)), hash);
  const request = join(root, 'request.json'); writeFileSync(request, JSON.stringify({ ticks: 24, inputs: Array.from({ length: 24 }, (_, tick) => ({ tick, action: 'input:neutral', value: tick % 5 })) }, null, 2) + '\n');
  const executable = join(independent, basename(build.executable)); const sourceRoot = resolve(build.outputDirectory, '../..', '..');
  assert(sourceRoot.startsWith(resolve('artifacts/engine-functional/r17-diagnostic-replay-build-baseline') + sep));
  assert.equal(basename(sourceRoot), preset); files.push(request, ...Object.keys(build.files).map(file => join(independent, file)));
  return { preset, build, independent, cwd, executable, sourceRoot, request };
});
const invoke = (actor: typeof prepared[number], name: string, args: string[]) => {
  // The framework's required NODE_ENV augmentation does not describe this native
  // child. Keep its existing allowlist; do not inherit or inject Node/Studio env.
  const nativeEnvironment: Record<string, string | undefined> = { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR, PATH: join(process.env.SystemRoot!, 'System32'), TEMP: actor.cwd, TMP: actor.cwd };
  const child = spawnSync(actor.executable, args, { cwd: actor.cwd, windowsHide: true, timeout: 60000, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024, env: nativeEnvironment as NodeJS.ProcessEnv });
  const processPath = join(out, actor.preset, name + '-process.json'); writeFileSync(processPath, JSON.stringify({ exit: child.status, error: child.error?.message, stdout: child.stdout, stderr: child.stderr, executable: actor.executable, executableSha256: hashFile(actor.executable), cwd: actor.cwd, environment: 'SystemRoot/System32 and owned temp only; no Node/Studio/AI env' }, null, 2) + '\n'); files.push(processPath); assert.equal(child.status, 0, child.stdout + child.stderr); return child;
};

await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-independent-build', 'EXACT_BUILT_PLAYER_HEADLESS_OFFLINE_ONLY_NOT_WINDOW_DEVICE_OR_CURRENT_RUST_SOURCE_QUALIFICATION', [
  { id: 'P88-02-C1/three-independent-packages-with-source-unavailable', run() {
    for (const actor of prepared) {
      const hidden = actor.sourceRoot + '-temporarily-unavailable';
      assert(resolve(hidden).startsWith(resolve('artifacts/engine-functional/r17-diagnostic-replay-build-baseline') + sep));
      renameSync(actor.sourceRoot, hidden);
      try {
        const verify = invoke(actor, 'verify', ['--verify']); const verification = JSON.parse(verify.stdout); assert.equal(verification.ok, true);
        const output = join(out, actor.preset, 'observation.json'); invoke(actor, 'observe', ['--observe-runtime', output, '--request', actor.request]); files.push(output); const observation = readJson<any>(output); assert.equal(observation.tick, 24); assert.equal(observation.backend, 'game-runtime'); assert(observation.components.length > 0);
        rows.push({ preset: actor.preset, buildId: actor.build.buildId, projectRevision: actor.build.projectRevision, sourceUnavailableDuringActualLaunch: true, portable: actor.independent, verification, observation, scope: 'Exact packaged Player binary; no claim about changed Rust source, window/GPU, physical audio or replay support' });
      } finally { renameSync(hidden, actor.sourceRoot); }
    }
    return { builds: 3, portableVerifications: 3, headlessPlayerRuns: 3, ticks: 72, sourceUnavailableDuringLaunch: true, noNodeOrStudioFilesInPackage: true, qualifications: 'NOT_RUN' };
  } },
], [process.argv[1]!, baseline, ...files], () => { const path = join(out, 'observations.json'); writeFileSync(path, JSON.stringify(rows, null, 2) + '\n'); return [...files, path]; });
