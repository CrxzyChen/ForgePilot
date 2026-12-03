import { createHash, randomUUID } from 'node:crypto';
import {
  createReadStream,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, join, resolve } from 'node:path';
import type {
  ExternalArtConfig,
  ExternalArtJob,
  ExternalArtLocalModel,
  ExternalArtProbe,
  ExternalArtProcessRequest,
} from '../contracts/external-art.ts';
import type { StudioAssetJob } from '../contracts/commands/asset-jobs.ts';
import { ProjectError } from '../contracts/project.ts';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import {
  EMPTY_EXTERNAL_ART_CONFIG,
  validateExternalArtConfig,
  validateExternalArtJob,
  validateMpfbCharacterSpec,
} from './validation.ts';
import { runBoundedArtProcess } from './process.ts';

type Context = {
  root: string;
  signal: AbortSignal;
  isCurrent(): boolean;
  register(
    input: ExternalArtLocalModel,
    options: { signal: AbortSignal },
  ): Promise<StudioAssetJob>;
};
type Options = {
  storageRoot: string;
  scriptPath: string;
  context(): Context;
  run?: typeof runBoundedArtProcess;
};
const sha256 = (bytes: string | Buffer) =>
  createHash('sha256').update(bytes).digest('hex');
function save(path: string, value: unknown) {
  const temp = `${path}.${randomUUID()}.tmp`;
  writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, { flag: 'wx' });
  renameSync(temp, path);
}
function boundedFile(path: string, maximum: number) {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.size < 1 || stat.size > maximum)
    throw new ProjectError(
      'EXTERNAL_ART_OUTPUT_BUDGET',
      `输出不是普通文件或超过预算：${basename(path)}`,
    );
  const bytes = readFileSync(path);
  if (bytes.length !== stat.size || bytes.length > maximum)
    throw new ProjectError(
      'EXTERNAL_ART_OUTPUT_CHANGED',
      '输出在读取时发生变化。',
    );
  return bytes;
}
async function hashSource(path: string, maximum: number) {
  const before = lstatSync(path);
  if (!before.isFile() || before.size < 1 || before.size > maximum)
    throw new ProjectError(
      'EXTERNAL_ART_SOURCE_BUDGET',
      '可编辑源工程超出 512 MiB 预算。',
    );
  const digest = createHash('sha256');
  let bytes = 0;
  for await (const chunk of createReadStream(path)) {
    bytes += chunk.length;
    if (bytes > maximum)
      throw new ProjectError(
        'EXTERNAL_ART_SOURCE_BUDGET',
        '可编辑源工程超过预算。',
      );
    digest.update(chunk);
  }
  const after = statSync(path);
  if (
    before.size !== bytes ||
    after.size !== bytes ||
    before.mtimeMs !== after.mtimeMs
  )
    throw new ProjectError(
      'EXTERNAL_ART_OUTPUT_CHANGED',
      '源工程在读取时发生变化。',
    );
  return { sha256: digest.digest('hex'), bytes };
}
function report(path: string) {
  const value = JSON.parse(
    boundedFile(path, 1024 * 1024).toString('utf8'),
  ) as Record<string, unknown>;
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    typeof value.blenderVersion !== 'string' ||
    !value.blenderVersion.length ||
    value.blenderVersion.length > 128 ||
    typeof value.mpfbVersion !== 'string' ||
    !value.mpfbVersion.length ||
    value.mpfbVersion.length > 128
  )
    throw new ProjectError(
      'EXTERNAL_ART_REPORT_INVALID',
      'Blender 未返回有效的工具版本记录。',
    );
  return value;
}

/** Machine-local optional authoring host. Exported GLBs enter the existing asset review owner. */
export class ExternalArtService {
  readonly #options: Options;
  readonly #root: string;
  readonly #jobs: ExternalArtJob[];
  #active: {
    id: string;
    controller: AbortController;
    done: Promise<void>;
  } | null = null;
  #probing: AbortController | null = null;
  #disposed = false;
  #storeFailure: ProjectError | null = null;

  constructor(options: Options) {
    this.#options = options;
    this.#root = join(options.storageRoot, 'external-art');
    mkdirSync(this.#root, { recursive: true });
    const path = join(this.#root, 'jobs.json');
    let jobs: ExternalArtJob[] = [];
    try {
      jobs = existsSync(path)
        ? JSON.parse(boundedFile(path, 2 * 1024 * 1024).toString('utf8'))
        : [];
      if (
        !Array.isArray(jobs) ||
        jobs.length > 100 ||
        new Set(jobs.map((job) => job?.id)).size !== jobs.length
      )
        throw Error('Invalid job store');
      jobs = jobs.map(validateExternalArtJob);
    } catch {
      this.#storeFailure = new ProjectError(
        'EXTERNAL_ART_STORE_INVALID',
        '本机外部美术任务记录无法读取；原文件保留，其他 Studio 功能不受影响。',
      );
      jobs = [];
    }
    this.#jobs = jobs;
    let changed = false;
    for (const job of this.#jobs) {
      if (job.status !== 'running' && job.status !== 'validating') continue;
      job.status = 'failed';
      job.error = {
        code: 'EXTERNAL_ART_INTERRUPTED',
        message:
          '上次 Studio 退出时任务尚未结束；保留源文件，未自动重试或导入。',
      };
      job.message = job.error.message;
      job.finishedAt = new Date().toISOString();
      changed = true;
    }
    if (changed) {
      try {
        this.#saveJobs();
      } catch {
        this.#storeFailure = new ProjectError(
          'EXTERNAL_ART_STORE_WRITE_FAILED',
          '无法保存中断任务状态；原文件保留。',
        );
      }
    }
  }

  getConfig(): ExternalArtConfig {
    const path = join(this.#root, 'config.json');
    return existsSync(path)
      ? validateExternalArtConfig(
          JSON.parse(boundedFile(path, 32 * 1024).toString('utf8')),
        )
      : structuredClone(EMPTY_EXTERNAL_ART_CONFIG);
  }
  saveConfig(input: unknown): ExternalArtConfig {
    if (this.#active || this.#probing)
      throw new ProjectError(
        'EXTERNAL_ART_BUSY',
        '请等待或取消当前外部美术任务后再修改工具路径。',
      );
    const config = validateExternalArtConfig(input);
    save(join(this.#root, 'config.json'), config);
    return config;
  }
  #assertConfigured(config: ExternalArtConfig) {
    if (this.#disposed)
      throw new ProjectError('EXTERNAL_ART_CLOSED', '外部美术工具已关闭。');
    if (
      !config.blenderExecutable ||
      !config.mpfbAddonPath ||
      !config.mpfbAssetsPath
    )
      throw new ProjectError(
        'EXTERNAL_ART_NOT_CONFIGURED',
        '请配置 Blender、MPFB 插件和资源目录；已有模型仍可正常使用。',
      );
    if (
      !/^blender(?:\.exe)?$/iu.test(basename(config.blenderExecutable)) ||
      !statSync(config.blenderExecutable).isFile() ||
      !statSync(config.mpfbAddonPath).isDirectory() ||
      !statSync(config.mpfbAssetsPath).isDirectory()
    )
      throw new ProjectError(
        'EXTERNAL_ART_PATH_INVALID',
        '配置的 Blender 可执行文件或 MPFB 目录无效。',
      );
    if (!existsSync(this.#options.scriptPath))
      throw new ProjectError(
        'EXTERNAL_ART_SCRIPT_MISSING',
        'Studio 人物制作脚本缺失。',
      );
  }
  async #execute(
    config: ExternalArtConfig,
    request: ExternalArtProcessRequest,
    signal: AbortSignal,
  ) {
    const requestPath = join(request.outputDirectory, 'request.json');
    const adapterPath = join(request.outputDirectory, 'adapter.py');
    writeFileSync(
      adapterPath,
      boundedFile(this.#options.scriptPath, 1024 * 1024),
      { flag: 'wx' },
    );
    save(requestPath, request);
    const result = await (this.#options.run ?? runBoundedArtProcess)({
      executable: config.blenderExecutable,
      args: [
        '--background',
        '--factory-startup',
        '--disable-autoexec',
        '--python-exit-code',
        '1',
        '--python',
        adapterPath,
        '--',
        requestPath,
      ],
      cwd: request.outputDirectory,
      signal,
      timeoutMs: request.operation === 'probe' ? 60_000 : 15 * 60_000,
    });
    writeFileSync(
      join(request.outputDirectory, 'process.log'),
      result.stdout + '\n' + result.stderr,
    );
    if (signal.aborted)
      throw new ProjectError('EXTERNAL_ART_CANCELLED', '外部美术任务已取消。');
    return report(join(request.outputDirectory, 'report.json'));
  }
  async probe(): Promise<ExternalArtProbe> {
    if (this.#active || this.#probing)
      throw new ProjectError('EXTERNAL_ART_BUSY', '已有外部美术任务运行中。');
    const config = this.getConfig();
    if (
      !config.blenderExecutable ||
      !config.mpfbAddonPath ||
      !config.mpfbAssetsPath
    )
      return {
        state: 'not-configured',
        message: '未配置可选的 Blender + MPFB 人物工具；现有资源不受影响。',
        blenderVersion: null,
        mpfbVersion: null,
        assetsReady: false,
      };
    const controller = new AbortController();
    this.#probing = controller;
    try {
      this.#assertConfigured(config);
      const outputDirectory = join(this.#root, `probe-${randomUUID()}`);
      mkdirSync(outputDirectory);
      const result = await this.#execute(
        config,
        {
          version: 'external-character/1',
          operation: 'probe',
          mpfbAddonPath: config.mpfbAddonPath,
          mpfbAssetsPath: config.mpfbAssetsPath,
          outputDirectory,
        },
        controller.signal,
      );
      if (result.operation !== 'probe')
        throw new ProjectError(
          'EXTERNAL_ART_REPORT_INVALID',
          '探测报告类型不正确。',
        );
      const ready = result.assetsReady === true;
      return {
        state: ready ? 'ready' : 'unavailable',
        message:
          typeof result.message === 'string'
            ? result.message.slice(0, 1000)
            : ready
              ? 'Blender、MPFB 和人物资源可用。'
              : 'MPFB 人物资源不完整。',
        blenderVersion: result.blenderVersion as string,
        mpfbVersion: result.mpfbVersion as string,
        assetsReady: ready,
      };
    } catch (error) {
      return {
        state: 'unavailable',
        message: error instanceof Error ? error.message : String(error),
        blenderVersion: null,
        mpfbVersion: null,
        assetsReady: false,
      };
    } finally {
      this.#probing = null;
    }
  }
  #context(projectRoot: string) {
    const context = this.#options.context();
    if (
      typeof projectRoot !== 'string' ||
      resolve(projectRoot) !== resolve(context.root) ||
      context.signal.aborted ||
      !context.isCurrent()
    )
      throw new ProjectError('WORKSPACE_CHANGED', '人物制作所属项目已切换。');
    return context;
  }
  listJobs(projectRoot: string): ExternalArtJob[] {
    if (this.#storeFailure) throw this.#storeFailure;
    this.#context(projectRoot);
    return structuredClone(
      this.#jobs
        .filter((job) => resolve(job.projectRoot) === resolve(projectRoot))
        .toReversed(),
    );
  }
  start(input: { projectRoot: string; spec: unknown }): ExternalArtJob {
    if (this.#storeFailure) throw this.#storeFailure;
    const context = this.#context(input.projectRoot);
    const spec = validateMpfbCharacterSpec(input.spec);
    const config = this.getConfig();
    this.#assertConfigured(config);
    if (this.#active || this.#probing)
      throw new ProjectError(
        'EXTERNAL_ART_BUSY',
        '已有外部美术任务运行中，请先完成或取消。',
      );
    if (this.#jobs.length >= 100)
      throw new ProjectError(
        'EXTERNAL_ART_HISTORY_LIMIT',
        '本机已保留 100 项制作任务，请先归档任务记录。',
      );
    const uuid = randomUUID(),
      id = `external-art:${uuid}`;
    const sourceDirectory = join(this.#root, 'authoring', uuid);
    mkdirSync(sourceDirectory, { recursive: true });
    const job: ExternalArtJob = {
      version: 'external-art-job/1',
      id,
      projectRoot: context.root,
      status: 'running',
      stage: 'modeling',
      message: 'Blender 正在后台制作人物；完成后进入现有模型审阅。',
      startedAt: new Date().toISOString(),
      finishedAt: null,
      assetJobId: null,
      candidateId: null,
      sourceDirectory,
      spec,
      error: null,
    };
    this.#jobs.push(job);
    try {
      this.#saveJobs();
    } catch (error) {
      this.#jobs.pop();
      throw error;
    }
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, context.signal]);
    const done = this.#generate(job, config, context, signal).finally(() => {
      this.#active = null;
    });
    this.#active = { id, controller, done };
    return structuredClone(job);
  }
  cancel(input: { projectRoot: string; id: string }): ExternalArtJob {
    if (this.#storeFailure) throw this.#storeFailure;
    this.#context(input.projectRoot);
    const job = this.#jobs.find(
      (job) =>
        job.id === input.id &&
        resolve(job.projectRoot) === resolve(input.projectRoot),
    );
    if (!job)
      throw new ProjectError('EXTERNAL_ART_JOB_MISSING', '制作任务不存在。');
    if (
      this.#active?.id === job.id &&
      (job.status === 'running' || job.status === 'validating')
    ) {
      this.#active.controller.abort();
      job.message = '正在停止 Blender 并取消登记；已有源文件保留。';
      this.#saveJobs();
    }
    return structuredClone(job);
  }
  async #generate(
    job: ExternalArtJob,
    config: ExternalArtConfig,
    context: Context,
    signal: AbortSignal,
  ) {
    const active = () => {
      if (signal.aborted || !context.isCurrent())
        throw new ProjectError(
          'EXTERNAL_ART_CANCELLED',
          '任务取消或项目已切换，未继续登记。',
        );
    };
    try {
      const result = await this.#execute(
        config,
        {
          version: 'external-character/1',
          operation: 'generate',
          mpfbAddonPath: config.mpfbAddonPath,
          mpfbAssetsPath: config.mpfbAssetsPath,
          outputDirectory: job.sourceDirectory,
          spec: job.spec,
        },
        signal,
      );
      active();
      const outputs = result.outputs as Record<string, unknown> | undefined;
      if (
        result.operation !== 'generate' ||
        outputs?.model !== 'character.glb' ||
        outputs?.source !== 'source.blend' ||
        outputs?.recipe !== 'recipe.json'
      )
        throw new ProjectError(
          'EXTERNAL_ART_REPORT_INVALID',
          '人物输出清单与受控格式不一致。',
        );
      const bytes = boundedFile(
        join(job.sourceDirectory, 'character.glb'),
        32 * 1024 * 1024,
      );
      const recipe = boundedFile(
        join(job.sourceDirectory, 'recipe.json'),
        1024 * 1024,
      );
      JSON.parse(recipe.toString('utf8'));
      const source = await hashSource(
        join(job.sourceDirectory, 'source.blend'),
        512 * 1024 * 1024,
      );
      active();
      const adapterSha256 = sha256(
        boundedFile(join(job.sourceDirectory, 'adapter.py'), 1024 * 1024),
      );
      const digest = sha256(bytes),
        recipeSha256 = sha256(recipe);
      save(join(job.sourceDirectory, 'manifest.json'), {
        version: 'external-art-source/1',
        taskId: job.id,
        spec: job.spec,
        adapterSha256,
        toolVersions: {
          blender: result.blenderVersion,
          mpfb: result.mpfbVersion,
        },
        outputs: {
          model: { file: 'character.glb', sha256: digest, bytes: bytes.length },
          recipe: { file: 'recipe.json', sha256: recipeSha256 },
          source: { file: 'source.blend', ...source },
        },
        limitations: result.limitations ?? [],
        assetLicenses: result.assetLicenses ?? ['license-unverified'],
        license:
          result.license ??
          'See recipe and asset provenance; not inferred from add-on license.',
      });
      job.status = 'validating';
      job.stage = 'admission';
      job.message = '导出完成，正在校验模型、材质、骨骼动画及现有资源预算。';
      this.#saveJobs();
      const relativePath = `.aigame/local/asset-candidates/external-art/${job.id.slice('external-art:'.length)}/${job.spec.name}.glb`;
      assertModelTransactionPaths(context.root, [relativePath]);
      const targetDirectory = join(
        context.root,
        '.aigame/local/asset-candidates/external-art',
        job.id.slice('external-art:'.length),
      );
      mkdirSync(targetDirectory, { recursive: true });
      assertModelTransactionPaths(context.root, [relativePath]);
      // The project gets only the bounded export. Editable Blender sources remain machine-local.
      writeFileSync(join(context.root, relativePath), bytes, { flag: 'wx' });
      active();
      const registered = await context.register(
        {
          sourcePath: relativePath,
          sha256: digest,
          outputName: `${job.spec.name}.glb`,
          taskId: job.id,
          recipeSha256,
          sourceSha256: source.sha256,
          adapterSha256,
          assetLicenses:
            Array.isArray(result.assetLicenses) &&
            result.assetLicenses.length > 0 &&
            result.assetLicenses.every((value) => typeof value === 'string')
              ? (result.assetLicenses as string[])
              : ['license-unverified'],
          toolVersions: {
            blender: result.blenderVersion as string,
            mpfb: result.mpfbVersion as string,
          },
        },
        { signal },
      );
      // A durable registration is authoritative even if a close arrives immediately afterwards.
      job.assetJobId = registered.id;
      job.candidateId = registered.candidates[0]?.id ?? null;
      job.status = 'awaitingReview';
      job.stage = 'review';
      job.message = '人物候选已登记，等待审阅；尚未采用或导入。';
    } catch (error) {
      const code =
        error instanceof ProjectError ? error.code : 'EXTERNAL_ART_FAILED';
      job.status =
        signal.aborted || code === 'EXTERNAL_ART_CANCELLED'
          ? 'cancelled'
          : 'failed';
      job.error = {
        code,
        message: error instanceof Error ? error.message : String(error),
      };
      job.message = job.error.message;
      job.stage = job.status;
    } finally {
      job.finishedAt = new Date().toISOString();
      try {
        this.#saveJobs();
      } catch (error) {
        // Do not convert an already committed candidate into a fabricated registration failure.
        job.error = {
          code: 'EXTERNAL_ART_STORE_WRITE_FAILED',
          message: `任务回执保存失败：${error instanceof Error ? error.message : String(error)}`,
        };
        job.message +=
          ' 本机回执保存失败，请保留源目录并检查现有候选；不要盲目重复生成。';
        process.emitWarning(job.error.message, { code: job.error.code });
      }
    }
  }
  #saveJobs() {
    save(join(this.#root, 'jobs.json'), this.#jobs);
  }
  dispose() {
    this.#disposed = true;
    this.#probing?.abort();
    this.#active?.controller.abort();
  }
  async waitForIdle() {
    await this.#active?.done;
  }
}
