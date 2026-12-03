/** Real Electron candidate import: isolated project, no provider calls or user writes. */
import assert from 'node:assert/strict';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import type { StudioAssetJob } from '../studio/contracts/commands/asset-jobs.ts';

const hash = (bytes: Buffer | string) =>
  createHash('sha256').update(bytes).digest('hex');
const read = <T>(path: string): T =>
  JSON.parse(readFileSync(path, 'utf8')) as T;
const write = (path: string, value: unknown) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
};
const walk = (path: string): string[] =>
  readdirSync(path, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? walk(join(path, entry.name))
      : [join(path, entry.name)],
  );
const argument = (name: string) =>
  process.argv
    .find((value) => value.startsWith(`--${name}=`))
    ?.slice(name.length + 3);
const workspace = resolve('.');
const mainEntry = resolve(
  argument('main') ??
    'artifacts/studio-single-import-20261109/electron/main/main.js',
);
const base = resolve('artifacts/studio-single-import-20261109');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'ui-'));
const root = join(out, 'project');
const source = resolve('work/projects/starfield-farm');
mkdirSync(root);
const sourceBindings: Record<string, string> = {};
for (const name of [
  'project.aigame.json',
  'assets',
  'audio',
  'capabilities',
  'input',
  'prefabs',
  'replays',
  'scenes',
  'scripts',
  'settings',
  'tests',
  '.ai',
  '.agents',
]) {
  const path = join(source, name);
  if (!existsSync(path)) continue;
  const sourceFiles = readdirSafe(path);
  for (const file of sourceFiles)
    sourceBindings[file] = hash(readFileSync(file));
  cpSync(path, join(root, name), { recursive: true });
}
function readdirSafe(path: string): string[] {
  try {
    return walk(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOTDIR') return [path];
    throw error;
  }
}
const manifest = read<Record<string, unknown>>(
  join(root, 'project.aigame.json'),
);
manifest.id = `local:single-import-${randomUUID().slice(0, 8)}`;
manifest.name = '单次确认导入 · 隔离验证';
write(join(root, 'project.aigame.json'), manifest);

const sourceJobPath = resolve(
  'artifacts/starfield-farm-tripo-batch01-20261109/rock/generation-result.json',
);
const sourceJob = read<StudioAssetJob>(sourceJobPath);
sourceBindings[sourceJobPath] = hash(readFileSync(sourceJobPath));
const jobs: StudioAssetJob[] = [];
const items: Array<{
  key: string;
  jobId: string;
  candidateId: string;
  sha256: string;
  outputName: string;
  path: string;
}> = [];
function add(
  key: string,
  sourcePath: string,
  kind: StudioAssetJob['kind'],
  mime: string,
  outputName: string,
) {
  const job = structuredClone(sourceJob);
  job.id = `asset-job:${randomUUID()}`;
  job.idempotencyKey = `idem:${randomUUID()}`;
  job.toolCallId = `tool-call:${randomUUID()}`;
  job.providerId = kind === 'threeD' ? 'tripo' : 'local-placeholder';
  job.credentialRef = null;
  job.providerOperationId = null;
  job.approval = null;
  job.providerSubmissionPending = false;
  job.status = 'awaitingReview';
  job.selectedCandidateId =
    job.importedAssetId =
    job.importChangeSetId =
    job.reviewDecisionId =
      null;
  job.createdAt = job.updatedAt = new Date(
    Date.UTC(2026, 10, 9, 12, 0, 30 - jobs.length),
  ).toISOString();
  job.kind = job.requestedKind = kind;
  job.outputName = outputName;
  job.prompt = 'Isolated native import fixture, not a new generation request.';
  job.parameters = {};
  job.estimatedCostCny = job.actualCostCny = 0;
  job.costEstimateConfigured = false;
  const candidate = job.candidates[0];
  const bytes = readFileSync(sourcePath);
  sourceBindings[sourcePath] = hash(bytes);
  candidate.id = `candidate:${randomUUID()}`;
  candidate.artifactId = `artifact:${randomUUID()}`;
  candidate.path = `.aigame/local/asset-candidates/single-import/${key}/${outputName}`;
  candidate.sha256 = hash(bytes);
  candidate.bytes = bytes.length;
  candidate.mime = mime;
  candidate.reviewState = 'awaitingReview';
  candidate.decision = candidate.recommendation = null;
  delete candidate.previewImage;
  if (kind === 'image')
    candidate.media = {
      kind: 'image',
      width: bytes.readUInt32BE(16),
      height: bytes.readUInt32BE(20),
      format: 'png',
      hasAlpha: true,
    };
  if (kind === 'soundEffect')
    candidate.media = {
      kind: 'audio',
      durationMs: 1,
      codec: 'wav',
      sampleRateHz: 44100,
      channels: 1,
    }; // Reinspected from actual bytes by the broker.
  const destination = join(root, candidate.path);
  mkdirSync(dirname(destination), { recursive: true });
  writeFileSync(destination, bytes);
  jobs.push(job);
  items.push({
    key,
    jobId: job.id,
    candidateId: candidate.id,
    sha256: candidate.sha256,
    outputName,
    path: candidate.path,
  });
}
add(
  'model',
  join(source, sourceJob.candidates[0].path),
  'threeD',
  'model/gltf-binary',
  'native-single-import-rock.glb',
);
add(
  'image',
  join(source, String(sourceJob.parameters.imagePath)),
  'image',
  'image/png',
  'native-single-import-reference.png',
);
add(
  'audio',
  resolve('fixtures/authoring/tank-arena/assets/imported/hit-v1.wav'),
  'soundEffect',
  'audio/wav',
  'native-single-import-hit.wav',
);
add(
  'cancel',
  join(source, String(sourceJob.parameters.imagePath)),
  'image',
  'image/png',
  'native-single-import-cancel.png',
);
const jobsPath = join(root, '.aigame/local/asset-jobs/jobs.json');
write(jobsPath, { schemaVersion: '2.0.0', jobs });
const config = {
  out,
  root,
  appRoot: workspace,
  mainEntry,
  items,
  sourceBindings,
  jobsPath,
  scope: 'REAL_STUDIO_NATIVE_SINGLE_CONFIRM_ISOLATED_PROJECT',
};
const configPath = join(out, 'config.json');
write(configPath, config);
console.log(JSON.stringify({ config: configPath }));
if (process.argv.includes('--prepare-only')) process.exit(0);
assert(existsSync(mainEntry), 'Pass --main=<current isolated main.js>');
const build = dirname(dirname(mainEntry));
const buildHashes = Object.fromEntries(
  [
    mainEntry,
    join(build, 'preload/preload.cjs'),
    ...walk(join(build, 'renderer')),
  ].map((path) => [path, hash(readFileSync(path))]),
);
const probe = resolve('scripts/check-asset-single-import-probe.mjs');
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
for (const key of Object.keys(env))
  if (key.startsWith('AIGAME_STUDIO_') && key.includes('GATE')) delete env[key];
const electron = createRequire(import.meta.url)('electron') as string;
const child = spawn(electron, [probe, configPath], {
  env,
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe'],
});
let stdout = '',
  stderr = '';
child.stdout.on('data', (value) => {
  stdout += value;
  process.stdout.write(value);
});
child.stderr.on('data', (value) => {
  stderr += value;
});
const timeout = setTimeout(() => child.kill(), 180000);
const exitCode = await new Promise<number | null>((done, fail) => {
  child.once('close', done);
  child.once('error', fail);
}).finally(() => clearTimeout(timeout));
const changedSources = Object.entries(sourceBindings)
  .filter(
    ([path, digest]) =>
      !existsSync(path) || hash(readFileSync(path)) !== digest,
  )
  .map(([path]) => path);
const changedBuild = Object.entries(buildHashes)
  .filter(
    ([path, digest]) =>
      !existsSync(path) || hash(readFileSync(path)) !== digest,
  )
  .map(([path]) => path);
write(join(out, 'process.json'), {
  exitCode,
  stdout,
  stderr,
  changedSources,
  changedBuild,
  buildHashes,
  probeSha256: hash(readFileSync(probe)),
  electron,
});
assert.deepEqual(changedSources, []);
assert.deepEqual(changedBuild, []);
assert.equal(exitCode, 0, join(out, 'ui-result.json'));
assert.equal(
  read<{ status: string }>(join(out, 'ui-result.json')).status,
  'PASS',
);
