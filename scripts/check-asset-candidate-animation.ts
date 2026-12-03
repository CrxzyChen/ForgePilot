/** Real candidate skeleton/clip review using isolated copies of existing assets. */
import assert from 'node:assert/strict';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { createConnection } from 'node:net';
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
  statSync(path).isDirectory()
    ? readdirSync(path, { withFileTypes: true }).flatMap((entry) =>
        walk(join(path, entry.name)),
      )
    : [path];
const argument = (name: string) =>
  process.argv
    .find((value) => value.startsWith(`--${name}=`))
    ?.slice(name.length + 3);
const workspace = resolve('.');
const mainEntry = resolve(
  argument('main') ??
    'artifacts/studio-candidate-animation-20261109/electron/main/main.js',
);
const base = resolve('artifacts/studio-candidate-animation-20261109');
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
  for (const file of walk(path))
    sourceBindings[file] = hash(readFileSync(file));
  cpSync(path, join(root, name), { recursive: true });
}
const manifest = read<Record<string, unknown>>(
  join(root, 'project.aigame.json'),
);
manifest.id = `local:candidate-animation-${randomUUID().slice(0, 8)}`;
manifest.name = '骨骼与动画候选 · 隔离验证';
write(join(root, 'project.aigame.json'), manifest);
const sourceJobsPath = join(source, '.aigame/local/asset-jobs/jobs.json');
// User review state may change concurrently. Only clone it once; never write it.
const sourceJobs = read<{ jobs: StudioAssetJob[] }>(sourceJobsPath).jobs;
const jobs: StudioAssetJob[] = [];
const items: Array<{
  key: string;
  jobId: string;
  candidateId: string;
  sha256: string;
  outputName: string;
  path: string;
  sourceJobId: string;
}> = [];
function add(key: string, sourceName: string, outputName: string) {
  const sourceJob = sourceJobs.find((job) => job.outputName === sourceName);
  assert(sourceJob, sourceName);
  const job = structuredClone(sourceJob);
  const original = sourceJob.candidates[0];
  assert(original?.mime === 'model/gltf-binary');
  const sourcePath = join(source, original.path);
  const bytes = readFileSync(sourcePath);
  assert.equal(hash(bytes), original.sha256);
  sourceBindings[sourcePath] = hash(bytes);
  job.id = `asset-job:${randomUUID()}`;
  job.idempotencyKey = `idem:${randomUUID()}`;
  job.toolCallId = `tool-call:${randomUUID()}`;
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
  job.outputName = outputName;
  job.prompt =
    'Read-only copy of existing animation candidate; no new generation.';
  job.parameters = {};
  job.estimatedCostCny = job.actualCostCny = 0;
  job.costEstimateConfigured = false;
  const candidate = structuredClone(original);
  candidate.id = `candidate:${randomUUID()}`;
  candidate.artifactId = `artifact:${randomUUID()}`;
  candidate.path = `.aigame/local/asset-candidates/animation-review/${key}/${outputName}`;
  candidate.reviewState = 'awaitingReview';
  candidate.decision = candidate.recommendation = null;
  delete candidate.previewImage;
  job.candidates = [candidate];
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
    sourceJobId: sourceJob.id,
  });
}
add('rig', 'starfield-field-suit-rig-v1.glb', 'candidate-field-suit-rig.glb');
add(
  'animated',
  'starfield-indoor-body-shared-actions-v1.glb',
  'candidate-idle-walk.glb',
);
add('static', 'starfield-rock-tripo-v1.glb', 'candidate-static-rock.glb');
// A neutral node-animation derivative of the copied rock exercises non-identity
// ancestor transforms. This fixture is local test data, never a supplier asset.
add('node', 'starfield-rock-tripo-v1.glb', 'candidate-transformed-node.glb');
{
  const selected = items.at(-1)!;
  const job = jobs.at(-1)!;
  const file = join(root, selected.path);
  const sourceBytes = readFileSync(file);
  const jsonLength = sourceBytes.readUInt32LE(12);
  const document = JSON.parse(
    sourceBytes
      .subarray(20, 20 + jsonLength)
      .toString('utf8')
      .trim(),
  );
  const binStart = 20 + jsonLength;
  const binLength = sourceBytes.readUInt32LE(binStart);
  const binary = sourceBytes.subarray(binStart + 8, binStart + 8 + binLength);
  const parentIndex = document.nodes.length;
  const scene = document.scenes[document.scene ?? 0];
  document.nodes.push({
    name: 'Neutral transformed animation parent',
    translation: [100, 20, -40],
    scale: [3, 2, 1],
    children: scene.nodes,
  });
  scene.nodes = [parentIndex];
  const times = Buffer.from(new Float32Array([0, 1, 2]).buffer);
  const positions = Buffer.from(
    new Float32Array([100, 20, -40, 104, 20, -40, 100, 20, -40]).buffer,
  );
  const timeView = document.bufferViews.length;
  document.bufferViews.push(
    { buffer: 0, byteOffset: binary.length, byteLength: times.length },
    {
      buffer: 0,
      byteOffset: binary.length + times.length,
      byteLength: positions.length,
    },
  );
  const timeAccessor = document.accessors.length;
  document.accessors.push(
    {
      bufferView: timeView,
      componentType: 5126,
      count: 3,
      type: 'SCALAR',
      min: [0],
      max: [2],
    },
    { bufferView: timeView + 1, componentType: 5126, count: 3, type: 'VEC3' },
  );
  document.animations = [
    {
      name: 'offset-motion',
      samplers: [
        {
          input: timeAccessor,
          output: timeAccessor + 1,
          interpolation: 'LINEAR',
        },
      ],
      channels: [
        { sampler: 0, target: { node: parentIndex, path: 'translation' } },
      ],
    },
  ];
  const nextBinary = Buffer.concat([binary, times, positions]);
  document.buffers[0].byteLength = nextBinary.length;
  const jsonBytes = Buffer.from(JSON.stringify(document));
  const paddedJson = Buffer.alloc(Math.ceil(jsonBytes.length / 4) * 4, 32);
  jsonBytes.copy(paddedJson);
  const header = Buffer.alloc(20);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(20 + paddedJson.length + 8 + nextBinary.length, 8);
  header.writeUInt32LE(paddedJson.length, 12);
  header.writeUInt32LE(0x4e4f534a, 16);
  const binaryHeader = Buffer.alloc(8);
  binaryHeader.writeUInt32LE(nextBinary.length, 0);
  binaryHeader.writeUInt32LE(0x004e4942, 4);
  const bytes = Buffer.concat([header, paddedJson, binaryHeader, nextBinary]);
  writeFileSync(file, bytes);
  selected.sha256 = job.candidates[0]!.sha256 = hash(bytes);
  job.candidates[0]!.bytes = bytes.length;
  if (job.candidates[0]!.media.kind === 'model')
    job.candidates[0]!.media.animations = 1;
}
const jobsPath = join(root, '.aigame/local/asset-jobs/jobs.json');
write(jobsPath, { schemaVersion: '2.0.0', jobs });
const configPath = join(out, 'config.json');
write(configPath, {
  out,
  root,
  appRoot: workspace,
  mainEntry,
  items,
  sourceBindings,
  jobsPath,
  mode: argument('mode') ?? 'full',
  scope: 'REAL_STUDIO_CANDIDATE_SKELETON_ANIMATION_ISOLATED_PROJECT',
});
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
const probe = resolve('scripts/check-asset-candidate-animation-probe.mjs');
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
await new Promise((resolve) => setTimeout(resolve, 6000));
const serviceIdentity = hash(join(out, 'compute').toLowerCase());
const endpoint = `\\\\.\\pipe\\forgepilot-tasks-${serviceIdentity}`;
const service = await new Promise<{ available: boolean; error?: string }>(
  (resolve) => {
    const socket = createConnection(endpoint);
    const done = (result: { available: boolean; error?: string }) => {
      socket.destroy();
      resolve(result);
    };
    socket.once('connect', () => done({ available: true }));
    socket.once('error', (error: NodeJS.ErrnoException) =>
      done({ available: false, error: error.code }),
    );
    socket.setTimeout(1000, () => done({ available: false, error: 'TIMEOUT' }));
  },
);
const projectLockPresent = existsSync(join(root, '.aigame/local/project.lock'));
const scratch = readdirSync(join(out, 'compute'), { withFileTypes: true })
  .filter(
    (entry) => entry.isDirectory() && entry.name.startsWith('fp-compute-'),
  )
  .flatMap((entry) =>
    readdirSync(join(out, 'compute', entry.name)).filter(
      (name) => name !== '.owner.json',
    ),
  );
write(join(out, 'exit-lifecycle.json'), {
  projectLockPresent,
  service,
  scratchEntries: scratch,
  scope:
    'private isolated service, session and preview scratch after process exit',
});
assert.equal(projectLockPresent, false);
assert.equal(service.available, false);
assert.equal(service.error, 'ENOENT');
assert.deepEqual(scratch, []);
