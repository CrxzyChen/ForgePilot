import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import {
  existsSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { DEFAULT_MPFB_CHARACTER_SPEC } from '../contracts/external-art.ts';
import { ExternalArtService } from './service.ts';
import { runBoundedArtProcess } from './process.ts';
import { validateMpfbCharacterSpec } from './validation.ts';
import { StudioAssetJobBroker } from '../workspace/asset-jobs/index.ts';
import { externalModelOutputJob } from '../workspace/asset-jobs/external-model-output.ts';
import { StudioCommandRegistry } from '../workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../workspace/changesets/index.ts';
import { animationPlayerGlb } from '../../scripts/fixtures/animation-player-glb.ts';
import { readGlbContainer } from '../model/model-glb-container.ts';

const hash = (bytes: Buffer | string) =>
  createHash('sha256').update(bytes).digest('hex');
function animationWithNormals() {
  const { document, binary } = readGlbContainer(animationPlayerGlb());
  assert(binary);
  const normals = Buffer.alloc(36);
  for (let index = 0; index < 3; index++)
    normals.writeFloatLE(1, index * 12 + 8);
  const views = document.bufferViews as object[],
    accessors = document.accessors as object[];
  const primitive = (
    document.meshes as {
      primitives: { attributes: Record<string, number> }[];
    }[]
  )[0].primitives[0];
  primitive.attributes.NORMAL = accessors.length;
  accessors.push({
    bufferView: views.length,
    componentType: 5126,
    type: 'VEC3',
    count: 3,
  });
  views.push({
    buffer: 0,
    byteOffset: binary.length,
    byteLength: normals.length,
  });
  const complete = Buffer.concat([binary, normals]);
  (document.buffers as { byteLength: number }[])[0].byteLength =
    complete.length;
  const json = Buffer.from(JSON.stringify(document));
  const padded = Buffer.alloc(Math.ceil(json.length / 4) * 4, 0x20);
  json.copy(padded);
  const output = Buffer.alloc(28 + padded.length + complete.length);
  output.writeUInt32LE(0x46546c67, 0);
  output.writeUInt32LE(2, 4);
  output.writeUInt32LE(output.length, 8);
  output.writeUInt32LE(padded.length, 12);
  output.writeUInt32LE(0x4e4f534a, 16);
  padded.copy(output, 20);
  output.writeUInt32LE(complete.length, 20 + padded.length);
  output.writeUInt32LE(0x004e4942, 24 + padded.length);
  complete.copy(output, 28 + padded.length);
  return output;
}
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'external-art-test-'));
  const project = join(root, 'project'),
    tools = join(root, 'tools');
  mkdirSync(project);
  mkdirSync(tools);
  writeFileSync(join(tools, 'blender.exe'), 'test runner only');
  writeFileSync(join(tools, 'character.py'), '# controlled fixture');
  const owner = new AbortController();
  return {
    root,
    project,
    tools,
    owner,
    config: {
      version: 'external-art-config/1' as const,
      blenderExecutable: join(tools, 'blender.exe'),
      mpfbAddonPath: tools,
      mpfbAssetsPath: tools,
    },
  };
}

void test('optional tool remains usable unconfigured and accepts only bounded semantic controls', async () => {
  const f = fixture();
  const service = new ExternalArtService({
    storageRoot: f.root,
    scriptPath: join(f.tools, 'character.py'),
    context: () => {
      throw Error('No project');
    },
  });
  assert.equal((await service.probe()).state, 'not-configured');
  assert.deepEqual(validateMpfbCharacterSpec(DEFAULT_MPFB_CHARACTER_SPEC), DEFAULT_MPFB_CHARACTER_SPEC);
  assert.ok(!('locomotion' in DEFAULT_MPFB_CHARACTER_SPEC));
  const gait = { ...DEFAULT_MPFB_CHARACTER_SPEC, locomotion: 'walk-run/1' };
  assert.deepEqual(validateMpfbCharacterSpec(gait), gait);
  for (const locomotion of ['crawl', null, undefined, true])
    assert.throws(() => validateMpfbCharacterSpec({ ...gait, locomotion }), {
      code: 'EXTERNAL_ART_SPEC_INVALID',
    });
  assert.throws(
    () =>
      service.saveConfig({
        ...f.config,
        blenderExecutable: '--python evil.py',
      }),
    { code: 'EXTERNAL_ART_PATH_INVALID' },
  );
  assert.throws(
    () =>
      validateMpfbCharacterSpec({ ...DEFAULT_MPFB_CHARACTER_SPEC, age: 40 }),
    { code: 'EXTERNAL_ART_SPEC_INVALID' },
  );
  assert.throws(
    () =>
      validateMpfbCharacterSpec({
        ...DEFAULT_MPFB_CHARACTER_SPEC,
        command: 'execute',
      }),
    { code: 'EXTERNAL_ART_INPUT_INVALID' },
  );
  assert.equal(existsSync(join(f.project, '.aigame')), false);
  mkdirSync(join(f.root, 'corrupt/external-art'), { recursive: true });
  writeFileSync(join(f.root, 'corrupt/external-art/jobs.json'), '{broken');
  const corrupt = new ExternalArtService({
    storageRoot: join(f.root, 'corrupt'),
    scriptPath: join(f.tools, 'character.py'),
    context: () => {
      throw Error('No project');
    },
  });
  assert.equal(
    (await corrupt.probe()).state,
    'not-configured',
    'A broken optional tool history must not break Studio startup or existing asset use',
  );
  assert.throws(() => corrupt.listJobs(f.project), {
    code: 'EXTERNAL_ART_STORE_INVALID',
  });
  assert.equal(
    readFileSync(join(f.root, 'corrupt/external-art/jobs.json'), 'utf8'),
    '{broken',
  );
});

void test('damaged persisted task projections reject before recovery and preserve their original bytes', () => {
  const f = fixture();
  const valid = {
    version: 'external-art-job/1',
    id: `external-art:${randomUUID()}`,
    projectRoot: f.project,
    status: 'running',
    stage: 'modeling',
    message: 'Working',
    startedAt: new Date().toISOString(),
    finishedAt: null,
    assetJobId: null,
    candidateId: null,
    sourceDirectory: f.root,
    spec: DEFAULT_MPFB_CHARACTER_SPEC,
    error: null,
  };
  const damages = [
    { spec: undefined },
    { status: 'unknown' },
    { message: {} },
    { spec: { ...DEFAULT_MPFB_CHARACTER_SPEC, age: 40 } },
    { error: { code: 'FAILED', message: [] } },
    { assetJobId: {} },
  ];
  for (const [index, damage] of damages.entries()) {
    const storageRoot = join(f.root, `damaged-${index}`);
    mkdirSync(join(storageRoot, 'external-art'), { recursive: true });
    const path = join(storageRoot, 'external-art/jobs.json');
    const original = JSON.stringify([
      valid,
      { ...valid, id: `external-art:${randomUUID()}`, ...damage },
    ]);
    writeFileSync(path, original);
    const service = new ExternalArtService({
      storageRoot,
      scriptPath: join(f.tools, 'character.py'),
      context: () => {
        throw Error('Must not project damaged tasks');
      },
    });
    assert.throws(() => service.listJobs(f.project), {
      code: 'EXTERNAL_ART_STORE_INVALID',
    });
    assert.equal(
      readFileSync(path, 'utf8'),
      original,
      'Invalid stores must not be overwritten by interrupted-task recovery',
    );
    assert.equal(
      service.getConfig().blenderExecutable,
      '',
      'Other optional-tool settings remain available',
    );
  }
});

void test('generation preserves editable sources, hashes exports and registers only a review candidate', async () => {
  const f = fixture();
  let calls = 0;
  const service = new ExternalArtService({
    storageRoot: f.root,
    scriptPath: join(f.tools, 'character.py'),
    context: () => ({
      root: f.project,
      signal: f.owner.signal,
      isCurrent: () => !f.owner.signal.aborted,
      register: async (input) => {
        calls++;
        assert.equal(
          hash(readFileSync(join(f.project, input.sourcePath))),
          input.sha256,
        );
        const job = externalModelOutputJob(input);
        job.candidates = [{ id: 'candidate:fixture' } as never];
        return job;
      },
    }),
    run: async (input) => {
      assert.equal(input.args[0], '--background');
      assert(input.args.includes('--disable-autoexec'));
      assert.equal(input.timeoutMs, 900_000);
      const request = JSON.parse(readFileSync(input.args.at(-1)!, 'utf8'));
      writeFileSync(
        join(request.outputDirectory, 'character.glb'),
        'bounded fixture only',
      );
      writeFileSync(
        join(request.outputDirectory, 'source.blend'),
        'editable fixture only',
      );
      writeFileSync(
        join(request.outputDirectory, 'recipe.json'),
        JSON.stringify({ spec: request.spec }),
      );
      writeFileSync(
        join(request.outputDirectory, 'report.json'),
        JSON.stringify({
          operation: 'generate',
          blenderVersion: 'fixture',
          mpfbVersion: 'fixture',
          outputs: {
            model: 'character.glb',
            source: 'source.blend',
            recipe: 'recipe.json',
          },
        }),
      );
      return { stdout: 'fixture', stderr: '' };
    },
  });
  service.saveConfig(f.config);
  const started = service.start({
    projectRoot: f.project,
    spec: DEFAULT_MPFB_CHARACTER_SPEC,
  });
  assert.equal(started.status, 'running');
  assert.throws(
    () =>
      service.start({
        projectRoot: f.project,
        spec: DEFAULT_MPFB_CHARACTER_SPEC,
      }),
    { code: 'EXTERNAL_ART_BUSY' },
  );
  await service.waitForIdle();
  const [job] = service.listJobs(f.project);
  assert.equal(job.status, 'awaitingReview');
  assert.equal(calls, 1);
  const manifest = JSON.parse(
    readFileSync(join(job.sourceDirectory, 'manifest.json'), 'utf8'),
  );
  assert.equal(manifest.outputs.source.sha256, hash('editable fixture only'));
  assert.equal(
    existsSync(join(f.project, 'assets')),
    false,
    'Generation must not import or mutate authoring assets',
  );
  const reopened = new ExternalArtService({
    storageRoot: f.root,
    scriptPath: join(f.tools, 'character.py'),
    context: () => ({
      root: f.project,
      signal: f.owner.signal,
      isCurrent: () => true,
      register: async () => {
        throw Error();
      },
    }),
  });
  assert.equal(reopened.listJobs(f.project)[0].id, job.id);
  assert.throws(() => reopened.listJobs(join(f.root, 'other')), {
    code: 'WORKSPACE_CHANGED',
  });
});

void test('owner cancellation prevents late output registration and retained jobs report interruption', async () => {
  const f = fixture();
  let release!: () => void;
  const service = new ExternalArtService({
    storageRoot: f.root,
    scriptPath: join(f.tools, 'character.py'),
    context: () => ({
      root: f.project,
      signal: f.owner.signal,
      isCurrent: () => true,
      register: async () => {
        throw Error('Must not register');
      },
    }),
    run: async () => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return { stdout: '', stderr: '' };
    },
  });
  service.saveConfig(f.config);
  service.start({ projectRoot: f.project, spec: DEFAULT_MPFB_CHARACTER_SPEC });
  f.owner.abort();
  release();
  await service.waitForIdle();
  const stored = JSON.parse(
    readFileSync(join(f.root, 'external-art/jobs.json'), 'utf8'),
  );
  assert.equal(stored[0].status, 'cancelled');
  assert.equal(stored[0].assetJobId, null);
  stored[0].status = 'running';
  writeFileSync(join(f.root, 'external-art/jobs.json'), JSON.stringify(stored));
  new ExternalArtService({
    storageRoot: f.root,
    scriptPath: join(f.tools, 'character.py'),
    context: () => {
      throw Error();
    },
  });
  assert.equal(
    JSON.parse(readFileSync(join(f.root, 'external-art/jobs.json'), 'utf8'))[0]
      .error.code,
    'EXTERNAL_ART_INTERRUPTED',
  );
});

void test('real owned child enforces timeout and cancellation without waiting for successful completion', async () => {
  const f = fixture();
  await assert.rejects(
    runBoundedArtProcess({
      executable: process.execPath,
      args: ['-e', 'setInterval(()=>{},1000)'],
      cwd: f.root,
      signal: new AbortController().signal,
      timeoutMs: 80,
    }),
    { code: 'EXTERNAL_ART_TIMEOUT' },
  );
  const controller = new AbortController();
  const running = runBoundedArtProcess({
    executable: process.execPath,
    args: ['-e', 'setInterval(()=>{},1000)'],
    cwd: f.root,
    signal: controller.signal,
    timeoutMs: 5000,
  });
  controller.abort();
  await assert.rejects(running, { code: 'EXTERNAL_ART_CANCELLED' });
});

void test('ordinary model admission creates an idempotent independent local candidate; tamper rejects', async () => {
  const f = fixture();
  const sourcePath = '.aigame/local/asset-candidates/character.glb';
  mkdirSync(join(f.project, '.aigame/local/asset-candidates'), {
    recursive: true,
  });
  const bytes = animationWithNormals();
  writeFileSync(join(f.project, sourcePath), bytes);
  const broker = new StudioAssetJobBroker({
    projectRoot: f.project,
    registry: { lifetimeSignal: f.owner.signal } as StudioCommandRegistry,
    audioInspectorPath: resolve('target/debug/ai-game-player.exe'),
    fetchImpl: async () => {
      throw Error('Must not call a provider');
    },
  });
  const input = {
    sourcePath,
    sha256: hash(bytes),
    outputName: 'character.glb',
    taskId: `external-art:${randomUUID()}`,
    recipeSha256: hash('recipe'),
    sourceSha256: hash('source'),
    adapterSha256: hash('adapter'),
    assetLicenses: ['CC0-1.0'],
    toolVersions: { blender: 'fixture', mpfb: 'fixture' },
  };
  assert.throws(
    () =>
      externalModelOutputJob({ ...input, toolVersions: {} } as typeof input),
    { code: 'EXTERNAL_ART_OUTPUT_INVALID' },
    'Both external tool versions must be explicit, never inferred from the adapter',
  );
  const [registered, concurrent] = await Promise.all([
    broker.registerExternalModelOutput(input, { signal: f.owner.signal }),
    broker.registerExternalModelOutput(input, { signal: f.owner.signal }),
  ]);
  assert.equal(
    concurrent.id,
    registered.id,
    'Concurrent completion cannot duplicate the same task',
  );
  assert.equal(registered.executionSource, 'external-art-tool');
  assert.equal(registered.status, 'awaitingReview');
  assert.equal(registered.selectedCandidateId, null);
  assert.equal(registered.importChangeSetId, null);
  assert.equal(
    (
      await broker.registerExternalModelOutput(input, {
        signal: f.owner.signal,
      })
    ).id,
    registered.id,
  );
  writeFileSync(join(f.project, sourcePath), Buffer.from('tampered'));
  await assert.rejects(
    broker.registerExternalModelOutput(input, { signal: f.owner.signal }),
    { code: 'ASSET_CANDIDATE_HASH_MISMATCH' },
  );
  assert.equal(broker.list().length, 1);
});

void test('external model uses the existing reviewed import and exact rollback, with local authoring provenance', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'external-art-import-'));
  cpSync(resolve('fixtures/authoring/tank-arena'), root, {
    recursive: true,
    filter: (path) =>
      !['.git', '.aigame', 'dist', 'out'].includes(
        path.split(/[\\/]/u).at(-1)!,
      ),
  });
  const kernelCliPath = resolve('target/debug/kernelctl.exe');
  const registry = new StudioCommandRegistry({
    projectRoot: root,
    kernelCliPath,
  });
  t.after(() => registry.dispose());
  const changes = new StudioChangeSetService({
    projectRoot: root,
    kernelCliPath,
    registry,
    defaultReviewProtocol: 'changeset-review/2',
  });
  const broker = new StudioAssetJobBroker({
    projectRoot: root,
    registry,
    changes,
  });
  const sourcePath = '.aigame/local/asset-candidates/external-character.glb';
  const bytes = animationWithNormals();
  writeFileSync(join(root, sourcePath), bytes);
  const job = await broker.registerExternalModelOutput(
    {
      sourcePath,
      sha256: hash(bytes),
      outputName: 'external-character.glb',
      taskId: `external-art:${randomUUID()}`,
      recipeSha256: hash('recipe'),
      sourceSha256: hash('editable-source'),
      adapterSha256: hash('trusted-adapter'),
      assetLicenses: ['CC0-1.0'],
      toolVersions: { blender: 'fixture', mpfb: 'fixture' },
    },
    { signal: registry.lifetimeSignal! },
  );
  const manifest = join(root, 'assets/asset-manifest.json'),
    before = readFileSync(manifest);
  const review = await broker.prepareImportReview({
    requestId: 'external-art:review-test',
    jobId: job.id,
    candidateId: job.candidates[0].id,
    expectedSha256: job.candidates[0].sha256,
  });
  assert.deepEqual(
    readFileSync(manifest),
    before,
    'Preparation must not select or import',
  );
  assert.equal(broker.list()[0].selectedCandidateId, null);
  const imported = await broker.confirmImportReview({
    reviewId: review.reviewId,
    jobId: job.id,
    candidateId: job.candidates[0].id,
    expectedSha256: job.candidates[0].sha256,
    scopeHash: review.scopeHash,
  });
  assert.equal(imported.status, 'imported');
  const provenance = JSON.parse(
    readFileSync(
      join(root, 'assets/provenance/external-character.json'),
      'utf8',
    ),
  );
  assert.equal(provenance.source, 'external-authoring-tool');
  assert.equal(provenance.license, 'CC0-1.0');
  assert.equal(
    provenance.transformations[0].sourceSha256,
    hash('editable-source'),
  );
  assert.equal(
    provenance.transformations[0].adapterSha256,
    hash('trusted-adapter'),
  );
  assert.equal(existsSync(join(root, 'assets/imported/source.blend')), false);
  changes.rollback(imported.importChangeSetId!);
  assert.deepEqual(readFileSync(manifest), before);
  assert.equal(
    existsSync(join(root, 'assets/imported/external-character.glb')),
    false,
  );
});
