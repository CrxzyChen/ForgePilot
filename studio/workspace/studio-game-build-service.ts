import { prepareCameraSurface } from './build-camera-surface.ts';
import type { SourceHandoff } from '../contracts/source-handoff.ts';
import { verifySourceHandoff } from './source-handoff.ts';
import { embeddedModelImages } from '../contracts/android-build.ts';
import { inspectEmbeddedModel } from './binary-review-inspection.ts';
import {desktopTarget, type DesktopTarget} from '../contracts/desktop-target.ts';
import {rejectRestrictedBuild} from './restricted-platform-preflight.ts';
import {writePortablePackageZip} from './portable-package-archive.ts';
import { workspaceSyncCostPhase as costPhase } from './workspace-command-cost.ts';
import { createNativePlayerPackagePreparer } from './player-build-service.ts';
import { prepareNativeTextures } from './native-texture-preparation.ts';
import { prepareBuildMeshLod, stageMeshLodDelivery } from './build-static-mesh-lod.ts';
import { prepareSceneEntry } from './build-scene-entry.ts';
import { prepareShadowFocus } from './build-shadow-focus.ts';
import { createHash, randomBytes } from 'node:crypto';
import { animationDeliveryClosure } from '../animation/animation-delivery-closure.ts';
import { spawnSync } from 'node:child_process';
import {
  closeSync,
  fstatSync,
  readSync,
  chmodSync,
  constants,
  copyFileSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, posix, relative, resolve } from 'node:path';

import { readProjectManifest } from '../project/project-schema.ts';
import { ProjectError } from '../contracts/project.ts';
import { assertJsonReturnBudget } from '../contracts/json-return-budget.ts';
import { gameBuildExecutableName, gameBuildExecutablePath, packagedAssetManifest, packagedBuildManifest, reserveGameBuildOutput, retireSupersededGameBuildOutput } from './game-build-output.ts';
import { assertWorkspaceSourcesReadable } from './transactions/read-guard.ts';
import { withWorkspaceWriteLock } from './workspace-write-lock.ts';
import { captureRuntimeProjectRevision, runtimeProjectRevision } from '../runtime-host/runtime-input-log.ts';
import { readPackageVerification, verifyGamePackage } from './game-package-verification.ts';

export type GameBuildProfile = 'development' | 'release';

export type GameBuildReport = {
  ok: true;
  kind: 'ai-game-kernel/game-build';
  inventoryVersion?: 'build-file-inventory/2';
  /** Execution identity; content equivalence is represented by reproducibleCoreHash. */
  buildId: string;
  profile: GameBuildProfile;
  projectId: string;
  projectRevision?: string;
  gameVersion: string;
  engineVersion: string;
  target: DesktopTarget;
  packageName: string;
  outputDirectory: string;
  executable: string;
  zipPath: string;
  zipSha256: string | null;
  fileCount: number;
  reproducibleCoreHash: string;
  files: Record<string, string>;
  excludedClasses: string[];
  diagnosticsIncluded: boolean;
  signing: 'unsigned-portable-mvp';
  reachability: {
    scenes: string[];
    prefabs: string[];
    scripts: string[];
    assets: string[];
    orphanedAssets: string[];
  };
  diagnostics: Array<{
    code: string;
    severity: 'warning' | 'info';
    path: string;
    message: string;
  }>;
};

type PlayerPackagePreparation = {
  nativeResources?: import('../contracts/runtime-session-protocol.ts').RuntimeAssetReference[];
  animationClosure: ReturnType<typeof animationDeliveryClosure>;
  fontClosure?: {version:"text-font-closure/1";files:Array<{path:string;sha256:string;bytes:number}>};
  payload: Record<string, unknown>;
  modelExports: Record<string, unknown>[];
  reachability: GameBuildReport['reachability'];
};

const BUILD_REPORT_BUDGET_BYTES = 256 * 1024;
function assertBuildReportReturnBudget(
  report: GameBuildReport,
  operation: 'build.windows' | 'build.native' | 'build.read_report',
  profile: GameBuildProfile,
): void {
  const expanded = report.inventoryVersion === 'build-file-inventory/2';
  function check(value: unknown, maxReturnedBytes: number) {
    const details = {
      operation, profile, maxReturnedBytes,
      ...(operation !== 'build.read_report'
        ? { buildId: report.buildId, outputDirectory: report.outputDirectory }
        : {}),
    };
    assertJsonReturnBudget(value, maxReturnedBytes, {
      exceeded: () => new ProjectError(
        'BUILD_REPORT_BUDGET_EXCEEDED',
        `完整构建报告超过 ${maxReturnedBytes / 1024} KiB，未返回成功报告；请缩小构建范围或开发包诊断文件清单。`,
        details,
      ),
      invalid: () => new ProjectError(
        'BUILD_REPORT_INVALID', '构建报告必须是无循环的普通 JSON 数据。', details,
      ),
    });
  }
  check(report, expanded ? 1024 * 1024 : BUILD_REPORT_BUDGET_BYTES);
  if (expanded) {
    // Only the file digest inventory can consume the extra space.
    check({ ...report, files: {} }, BUILD_REPORT_BUDGET_BYTES);
    if (!report.files || Array.isArray(report.files) || typeof report.files !== 'object' ||
        Object.keys(report.files).length + 1 !== report.fileCount ||
        !Object.values(report.files).every(hash => typeof hash === 'string' && /^[0-9a-f]{64}$/u.test(hash))) {
      throw new ProjectError('BUILD_REPORT_INVALID', '构建文件清单与文件数或 SHA-256 不一致。');
    }
  }
}

export type StudioGameBuildServiceOptions = {
  projectRoot: string;
  kernelCliPath?: string;
  runtimeExecutablePath: string;
  /** Host-selected engine font for UI2 compilation. */
  uiFontPath?: string;
  engineVersion: string;
};

const EXCLUDED_CLASSES = [
  'Studio/Electron',
  'Codex/App Server',
  'AGENTS.md and project Skills',
  '.ai provider configuration and credentials',
  '.codex configuration',
  '.aigame cache/audit/recovery data',
  'tests and replays (Release)',
  'source-only and draft assets',
  'TypeScript source and source maps (except Development diagnostics)',
];

// Diagnostic files share the package's private-data boundary. cpSync's default
// recursive copy otherwise includes local credentials and recreates links.
function admitDiagnosticCopy(path: string): boolean {
  const name = basename(path).toLowerCase();
  if (['.git', '.ai', '.codex', '.agents', '.aigame', 'node_modules', 'agents.md'].includes(name) ||
      name === '.env' || name.startsWith('.env.')) return false;
  const info = lstatSync(path);
  if (info.isSymbolicLink() || (!info.isDirectory() && !info.isFile()))
    throw new ProjectError('BUILD_DIAGNOSTIC_LINK_UNSUPPORTED', '开发包诊断只接受普通文件和目录。');
  return true;
}

function sha256(path: string): string {
  const fd = openSync(path, 'r');
  try {
    const digest = createHash('sha256');
    if (fstatSync(fd).size <= 1024 * 1024) return digest.update(readFileSync(fd)).digest('hex');
    const chunk = Buffer.allocUnsafe(1024 * 1024);
    for (let size; (size = readSync(fd, chunk)) > 0;) digest.update(chunk.subarray(0, size));
    return digest.digest('hex');
  } finally {
    closeSync(fd);
  }
}

function filesBelow(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true })
    .flatMap((entry) => {
      const path = join(directory, entry.name);
      return entry.isDirectory() ? filesBelow(path) : [path];
    })
    .sort((left, right) => left.localeCompare(right));
}

function portableName(name: string): string {
  const value = name.replace(/[^a-zA-Z0-9_-]+/gu, '-').replace(/^-+|-+$/gu, '');
  return value || 'AI-Game';
}

function matchesPublishedPackage(report: GameBuildReport): boolean {
  const {outputDirectory: bundle, zipPath, files} = report;
  if (!files || typeof files !== 'object' || !report.zipSha256) return false;
  const entries = readdirSync(bundle, {recursive: true, withFileTypes: true});
  const expected = new Set([...Object.keys(files), 'BUILD-MANIFEST.json']);
  // Development copies these two source directories even when they are empty.
  const directories = new Set<string>(report.profile === 'development'
    ? ['diagnostics', 'diagnostics/tests', 'diagnostics/replays'] : []);
  for (const path of expected)
    for (let parent = posix.dirname(path); parent !== '.' && !directories.has(parent); parent = posix.dirname(parent))
      directories.add(parent);
  for (const entry of entries) {
    const path = join(entry.parentPath, entry.name);
    const name = relative(bundle, path).replaceAll('\\', '/');
    if (entry.isDirectory()) {
      if (!directories.has(name)) return false;
      continue;
    }
    if (!entry.isFile() || !expected.delete(name)) return false;
    if (name === 'BUILD-MANIFEST.json') {
      if (readFileSync(path, 'utf8') !== JSON.stringify(packagedBuildManifest(report), null, 2) + '\n') return false;
    } else if (sha256(path) !== files[name]) return false;
  }
  return expected.size === 0 && sha256(zipPath) === report.zipSha256;
}

function describeBuildFailure(error: unknown) {
  return {
    code: error instanceof ProjectError ? error.code
      : error instanceof Error ? (error as NodeJS.ErrnoException).code ?? error.name : 'UNKNOWN',
    message: error instanceof Error ? error.message : String(error),
    ...(error instanceof ProjectError && error.details !== undefined ? { details: error.details } : {}),
  };
}

export class StudioGameBuildService {
  readonly #root: string;
  readonly #runtimeExecutablePath: string;
  readonly #engineVersion: string;
  readonly #preparePlayer: ReturnType<typeof createNativePlayerPackagePreparer>;

  constructor(options: StudioGameBuildServiceOptions) {
    this.#root = resolve(options.projectRoot);
    this.#runtimeExecutablePath = resolve(options.runtimeExecutablePath);
    this.#engineVersion = options.engineVersion;
    this.#preparePlayer = createNativePlayerPackagePreparer({
      imageInspectorExecutable: this.#runtimeExecutablePath,
      uiFontPath: options.uiFontPath,
    });
  }

  async execute(
    command: 'build.windows' | 'build.native' | 'build.read_report' | 'release.package',
    input: { profile?: GameBuildProfile; target?: unknown; source?: SourceHandoff } = {},
  ): Promise<GameBuildReport> {
    if(command==='build.windows'&&process.platform!=='win32')throw new ProjectError('BUILD_TARGET_MISMATCH','build.windows requires a Windows host; use build.native.');
    if (Object.hasOwn(input, 'target')) rejectRestrictedBuild(this.#runtimeExecutablePath, input.target);
    const profile: GameBuildProfile =
      command === 'release.package'
        ? 'release'
        : (input.profile ?? 'development');
    if (!['development', 'release'].includes(profile)) {
      throw new ProjectError(
        'BUILD_PROFILE_INVALID',
        '构建 profile 必须是 development 或 release。',
      );
    }
    if (command === 'build.read_report') return this.readReport(profile);
    if (input.source !== undefined) return this.build(profile, input.source);
    return this.build(profile);
  }

  #building = false;
  async build(profile: GameBuildProfile, source?: SourceHandoff, textureDelivery?: typeof embeddedModelImages): Promise<GameBuildReport> {
    if (this.#building)
      throw new ProjectError('BUILD_BUSY', '当前项目已有正在运行的构建。');
    this.#building = true;
    try {
      return await this.#build(profile, source, textureDelivery);
    } finally {
      this.#building = false;
    }
  }

  async #build(profile: GameBuildProfile, source?: SourceHandoff, textureDelivery?: typeof embeddedModelImages): Promise<GameBuildReport> {
    const target=desktopTarget(process.platform,process.arch),os=target.split('-')[0]!;
    assertWorkspaceSourcesReadable(this.#root);
    const snapshot = costPhase('build-source-revision', () => captureRuntimeProjectRevision(this.#root));
    const projectRevision = snapshot.revision;
    verifySourceHandoff(this.#root, source);
    if (!existsSync(this.#runtimeExecutablePath)) {
      throw new ProjectError(
        'BUILD_TOOLCHAIN_MISSING',
        'Studio 安装缺少通用 ai-game-player Runtime。',
      );
    }
    if(process.platform!=='win32'){
      const probe=spawnSync(this.#runtimeExecutablePath,['--native-target-profile'],{encoding:'utf8',timeout:5000,maxBuffer:64*1024,windowsHide:true});
      const abi=os==='linux'?'gnu':'darwin';
      let actual;try{actual=JSON.parse(probe.stdout);}catch{}
      if(probe.status!==0||actual?.version!=='native-target/1'||actual.os!==os||actual.arch!==target.slice(os.length+1)||actual.abi!==abi)throw new ProjectError('BUILD_TARGET_MISMATCH','Trusted Player must match this native OS and architecture.');
    }
    const manifest = costPhase('build-manifest-read', () => readProjectManifest(
      join(this.#root, 'project.aigame.json'),
    ));
    const buildConfigPath = join(
      this.#root,
      'build',
      `${os}.${profile}.json`,
    );
    const fallbackConfigPath = join(
      this.#root,
      'build',
      process.platform==='win32'?'windows.release.json':'desktop.release.json',
    );
    const configPath = existsSync(buildConfigPath)
      ? buildConfigPath
      : fallbackConfigPath;
    let config: { version?: string };
    try {
      config = costPhase('build-config-read', () => JSON.parse(readFileSync(configPath, 'utf8')) as {
        version?: string;
      });
    } catch (cause) {
      const invalidJson = cause instanceof SyntaxError;
      throw new ProjectError(
        invalidJson ? 'BUILD_CONFIG_INVALID' : 'BUILD_CONFIG_READ_FAILED',
        invalidJson ? '构建配置不是有效 JSON。' : '无法读取构建配置。',
        {
          operation: process.platform==='win32'?'build.windows':'build.native',
          profile,
          path: relative(this.#root, configPath).replaceAll('\\', '/'),
          cause: {
            code: cause instanceof Error
              ? (cause as NodeJS.ErrnoException).code ?? cause.name
              : 'UNKNOWN',
            message: cause instanceof Error ? cause.message : String(cause),
          },
        },
      );
    }
    const gameVersion = config.version ?? '0.1.0';
    const prepared = await this.#playerPackage(
      manifest.id,
      manifest.name,
      gameVersion,
      manifest.entry.scene,
    );
    if (costPhase('build-source-revision', snapshot.recheck) !== projectRevision)
      throw new ProjectError(
        'BUILD_REVISION_CONFLICT',
        '编译期间项目已改变，请重新构建。',
      );
    const playerPackage = prepared.payload;
    const checkCameraSurface = prepareCameraSurface(this.#root, playerPackage);
    const sceneEntry = prepareSceneEntry(this.#root, playerPackage);
    const checkShadowFocus = prepareShadowFocus(this.#root, playerPackage);
    const lod = await prepareBuildMeshLod(this.#root, prepared.nativeResources ?? [], playerPackage,
      new Set(prepared.animationClosure.files.map(file => file.path)));

    const packageName = `${portableName(manifest.name)}-${gameVersion}-${profile}-${process.platform==='win32'?'win-x64':target}`;
    if (/[\\/]/u.test(packageName))
      throw new ProjectError('BUILD_OUTPUT_UNSAFE', '构建包名必须是单个文件名。');
    const profileRoot = this.#outputRoot(profile);
    const requestedBundle = join(profileRoot, packageName);
    this.#assertOutput(requestedBundle);
    const selectedOutput = costPhase('build-output-select', () => reserveGameBuildOutput(this.#root, requestedBundle));
    const bundle = selectedOutput.bundle;

    let archiveStarted = false;
    let pendingReport: string | undefined;
    let published = false;
    try {
      const executableName = gameBuildExecutableName(manifest.name, profile, process.platform);
      const packagedAssets = costPhase('build-payload-copy', () => {
        const executablePath = gameBuildExecutablePath(this.#root, bundle, executableName);
        copyFileSync(this.#runtimeExecutablePath, executablePath, constants.COPYFILE_EXCL);
        if(process.platform!=='win32')chmodSync(gameBuildExecutablePath(this.#root,bundle,executableName),0o755);
        const animationManifestGuard = prepared.animationClosure.files.find(
          (file) => file.path === 'assets/asset-manifest.json',
        );
        if (
          animationManifestGuard &&
          sha256(this.#projectPath(animationManifestGuard.path)) !==
            animationManifestGuard.sha256
        )
          throw new ProjectError(
            'BUILD_ANIMATION_STALE',
            '动画资产清单在构建期间发生变化。',
          );
        const registered = this.#writeAssetManifests(bundle, prepared.reachability.assets);
        if (lod.records.length) writeFileSync(join(bundle, 'STATIC-MESH-LOD.json'),
          JSON.stringify({version:'static-mesh-lod-build/1',resources:lod.records},null,2)+'\n');
        stageMeshLodDelivery(join(bundle,'game'),lod.outputs);
        for (const resource of prepared.nativeResources ?? []) {
          const expected = resource.derivedHash ?? resource.sourceHash;
          const destination = join(bundle, 'game', resource.projectPath);
          if (sha256(this.#projectPath(resource.projectPath)) !== expected)
            throw new ProjectError('BUILD_NATIVE_RESOURCE_STALE', resource.id);
          this.#copyProjectFile(resource.projectPath, destination);
          if (sha256(destination) !== expected)
            throw new ProjectError('BUILD_NATIVE_RESOURCE_STALE', resource.id);
          if (resource.kind === 'mesh') sceneEntry.stagedMesh(resource.projectPath, destination);
        }
        writeFileSync(
          join(bundle, 'game', 'player-package.json'),
          `${JSON.stringify(playerPackage, null, 2)}\n`,
          'utf8',
        );
        if (prepared.nativeResources?.length)
          writeFileSync(
            join(bundle, 'NATIVE-RESOURCE-CATALOG.json'),
            JSON.stringify(
              {
                version: prepared.nativeResources.some(resource=>resource.kind==='reflection-probes') ? 'native-resource-catalog/5'
                  : prepared.nativeResources.some(resource=>resource.kind==='light-probes') ? 'native-resource-catalog/4'
                  : prepared.nativeResources.some((resource) => resource.kind === 'image')
                  ? 'native-resource-catalog/3'
                  : prepared.nativeResources.some((resource) => resource.kind === 'audio')
                    ? 'native-resource-catalog/2' : 'native-resource-catalog/1',
                resources: prepared.nativeResources,
              },
              null,
              2,
            ),
          );
        for (const file of prepared.fontClosure?.files ?? []) {
          if(sha256(this.#projectPath(file.path))!==file.sha256)throw new ProjectError('TEXT_FONT_CHANGED',file.path);
          this.#copyProjectFile(file.path,join(bundle,'game',file.path));
          if(sha256(join(bundle,'game',file.path))!==file.sha256)throw new ProjectError('TEXT_FONT_CHANGED',file.path);
        }
        for (const file of prepared.animationClosure.files) {
          // The runtime manifest is filtered separately; never replace it with the full authoring manifest.
          if (file.path === 'assets/asset-manifest.json') continue;
          if (sha256(this.#projectPath(file.path)) !== file.sha256)
            throw new ProjectError(
              'BUILD_ANIMATION_STALE',
              `动画依赖已变化：${file.path}`,
            );
          this.#copyProjectFile(file.path, join(bundle, 'game', file.path));
          if (sha256(join(bundle, 'game', file.path)) !== file.sha256)
            throw new ProjectError(
              'BUILD_ANIMATION_STALE',
              `动画依赖复制期间发生变化：${file.path}`,
            );
        }
        if (prepared.animationClosure.bindings.length)
          writeFileSync(
            join(bundle, 'ANIMATION-EXPORT-COMPATIBILITY.json'),
            `${JSON.stringify(
              {
                ...prepared.animationClosure,
                sourceManifestGuard: prepared.animationClosure.files.find(
                  (file) => file.path === 'assets/asset-manifest.json',
                ),
                files: prepared.animationClosure.files.map((file) =>
                  file.path === 'assets/asset-manifest.json'
                    ? {
                        ...file,
                        sha256: sha256(join(bundle, 'game', file.path)),
                        bytes: statSync(join(bundle, 'game', file.path)).size,
                      }
                    : file,
                ),
              },
              null,
              2,
            )}\n`,
            'utf8',
          );
        if (profile === 'development') {
          for (const directory of ['tests', 'replays']) {
            if (existsSync(join(this.#root, directory))) {
              cpSync(
                join(this.#root, directory),
                join(bundle, 'diagnostics', directory),
                { recursive: true, filter: admitDiagnosticCopy },
              );
            }
          }
        }

        const fontLicense = spawnSync(
          this.#runtimeExecutablePath,
          ['--font-license'],
          {
            encoding: 'utf8',
            windowsHide: true,
            timeout: 5000,
            maxBuffer: 64 * 1024,
          },
        );
        if (
          fontLicense.status !== 0 ||
          !fontLicense.stdout.includes('SIL OPEN FONT LICENSE')
        )
          throw new ProjectError(
            'GAME_PACKAGE_FONT_LICENSE_MISSING',
            'Player 未提供内置字体许可，请更新运行时后重新打包。',
          );
        writeFileSync(
          join(bundle, 'NOTO-SANS-SC-OFL.txt'),
          fontLicense.stdout,
          'utf8',
        );
        writeFileSync(
          join(bundle, 'THIRD-PARTY-NOTICES.txt'),
          'AI Game Kernel runtime: MIT OR Apache-2.0.\nwgpu, winit, serde and transitive Rust dependencies retain their upstream licenses.\nNoto Sans SC is embedded in the Player under SIL OFL 1.1; see NOTO-SANS-SC-OFL.txt.\nProject assets and Scene documents: project-owned or appropriately licensed content.\n',
          'utf8',
        );
        writeFileSync(
          join(bundle, 'SIGNING-LIMITATION.txt'),
          process.platform==='win32'?'This MVP Windows package is unsigned. Public distribution requires an organization code-signing certificate and installer reputation workflow.\n':'This native portable package is unsigned. Signing, notarization, installation and distribution qualification are separate.\n',
          'utf8',
        );
        writeFileSync(
          join(bundle, 'README.txt'),
          `${manifest.name}\n\nRun ${executableName}. Controls follow the game's authored input bindings and in-game help. Escape is a game action, not a forced exit. Close the window to exit; Q also exits when the project has not bound it. This portable player contains the generic wgpu renderer and sandboxed project script runtime. It does not require AI Game Studio, Codex, Node.js, Rust, source files, tests, credentials, or an engine checkout. Delete this folder to uninstall.\n`,
          'utf8',
        );
        if (prepared.modelExports.length) {
          writeFileSync(
            join(bundle, 'MODEL-EXPORT-COMPATIBILITY.json'),
            `${JSON.stringify({ schemaVersion: '1.0.0', models: prepared.modelExports }, null, 2)}\n`,
            'utf8',
          );
        }
        return registered;
      });

      let largeTextureCatalog = false;
      if (textureDelivery === embeddedModelImages) {
        // Decode the staged, hash-checked assets with the Player before shipping
        // their original bytes. Runtime uses the same decoder and mip filter.
        const inspected = new Set<string>();
        const signal = new AbortController().signal;
        for (const resource of prepared.nativeResources ?? []) {
          const hash = resource.derivedHash ?? resource.sourceHash;
          if (resource.kind !== 'mesh' || !resource.projectPath.toLowerCase().endsWith('.glb') || inspected.has(hash)) continue;
          const bytes = readFileSync(join(bundle, 'game', resource.projectPath));
          if (createHash('sha256').update(bytes).digest('hex') !== hash)
            throw new ProjectError('BUILD_NATIVE_RESOURCE_STALE', resource.id);
          try {
            await inspectEmbeddedModel(bytes, this.#runtimeExecutablePath, signal);
          } catch (cause) {
            throw new ProjectError('BUILD_MODEL_TEXTURE_INSPECTION_FAILED', resource.projectPath, {cause:String(cause)});
          }
          inspected.add(hash);
        }
      } else {
        const textures = await prepareNativeTextures(this.#runtimeExecutablePath, join(bundle, 'game', 'player-package.json'));
        largeTextureCatalog = textures.version === 'native-texture-delivery/3';
      }
      const compiled = playerPackage.runtime as {native?:{save_evolution?:unknown}} | undefined;
      if (compiled?.native?.save_evolution!==undefined) {
        const probe=spawnSync(this.#runtimeExecutablePath,['--save-evolution-identity',join(bundle,'game','player-package.json')],{encoding:'utf8',timeout:30000,maxBuffer:1024*1024,windowsHide:true});
        if (probe.error||probe.status!==0) throw new ProjectError('BUILD_SAVE_COMPATIBILITY', 'Cannot admit save compatibility identities: '+(probe.error?.message??probe.stderr));
        let identity:Record<string,unknown>;
        try {identity=JSON.parse(probe.stdout);} catch {throw new ProjectError('BUILD_SAVE_COMPATIBILITY','Invalid compatibility identity report.');}
        if (identity.version!=='native-save-compatibility-report/1'||identity.projectId!==manifest.id||!Array.isArray(identity.identities)||!identity.identities.length)
          throw new ProjectError('BUILD_SAVE_COMPATIBILITY','Compatibility report differs from built project.');
        writeFileSync(join(bundle,'SAVE-COMPATIBILITY.json'),`${JSON.stringify(identity,null,2)}\n`,'utf8');
      }
      const payloadHashes = costPhase('build-payload-hashes', () => Object.fromEntries(
        filesBelow(bundle).map((path) => [
          relative(bundle, path).replaceAll('\\', '/'),
          sha256(path),
        ]),
      ));
      for (const asset of packagedAssets) {
        const path = `game/${asset.path}`;
        const actual = payloadHashes[path];
        if (!actual || (asset.sha256 !== undefined && asset.sha256 !== actual) ||
            (asset.bytes !== undefined && asset.bytes !== statSync(join(bundle, path)).size))
          throw new ProjectError('BUILD_ASSET_PROVENANCE_MISMATCH',
            `素材登记与交付文件不一致：${asset.path}；请核对登记的 SHA-256 和字节数。`,
            { assetId: asset.id, path: asset.path, declaredSha256: asset.sha256, deliveredSha256: actual });
      }
      const reproducibleCoreHash = createHash('sha256')
        .update(JSON.stringify(payloadHashes))
        .digest('hex');
      const report: GameBuildReport = {
        ok: true,
        kind: 'ai-game-kernel/game-build',
        ...(largeTextureCatalog ? { inventoryVersion: 'build-file-inventory/2' as const } : {}),
        buildId: `build:${randomBytes(12).toString('hex')}`,
        profile,
        projectId: manifest.id,
        projectRevision,
        gameVersion,
        engineVersion: this.#engineVersion,
        target,
        packageName,
        outputDirectory: bundle,
        executable: executableName,
        zipPath: `${bundle}.zip`,
        zipSha256: null,
        fileCount: Object.keys(payloadHashes).length + 1,
        reproducibleCoreHash,
        files: payloadHashes,
        excludedClasses: EXCLUDED_CLASSES,
        diagnosticsIncluded: profile === 'development',
        signing: 'unsigned-portable-mvp',
        reachability: prepared.reachability,
        diagnostics: [
          ...(selectedOutput.relocated
            ? [
                {
                  code: 'BUILD_OUTPUT_RELOCATED',
                  severity: 'warning' as const,
                  path: relative(this.#root, requestedBundle).replaceAll(
                    '\\',
                    '/',
                  ),
                  message:
                    '原包路径已占用，新包已使用独立目录。请使用本次报告的 outputDirectory 和 zipPath。',
                },
              ]
            : []),
          ...prepared.reachability.orphanedAssets.map((path) => ({
            code: 'BUILD_ASSET_ORPHANED',
            severity: 'warning' as const,
            path,
            message: `资源未从入口 Scene 到达，已从包中排除：${path}`,
          })),
        ],
      };
      // Reserve the exact final SHA256 string width before publishing an archive
      // or successful receipt. The placeholder is only an admission candidate.
      costPhase('build-report-admission', () => assertBuildReportReturnBudget(
        { ...report, zipSha256: '0'.repeat(64) },
        process.platform==='win32'?'build.windows':'build.native',
        profile,
      ));
      costPhase('build-manifest-write', () => writeFileSync(
        join(bundle, 'BUILD-MANIFEST.json'),
        `${JSON.stringify(packagedBuildManifest(report), null, 2)}\n`,
        'utf8',
      ));
      costPhase('build-archive', () => {
        this.#zip(bundle, report.zipPath, executableName, largeTextureCatalog, () => { archiveStarted = true; });
      });
      report.zipSha256 = costPhase('build-archive-hash', () => sha256(report.zipPath));
      const reportRoot = join(this.#root, '.aigame', 'local', 'builds');
      let previous: GameBuildReport | undefined;
      costPhase('build-report-write', () => {
        mkdirSync(reportRoot, { recursive: true });
        const temporary = join(reportRoot, `.${profile}-${randomBytes(12).toString('hex')}.pending`);
        const descriptor = openSync(temporary, 'wx');
        pendingReport = temporary;
        try {
          writeFileSync(descriptor, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
        } catch (reason) {
          try { closeSync(descriptor); }
          catch (error) {
            throw Object.assign(new ProjectError(
              'BUILD_REPORT_WRITE_FAILED',
              describeBuildFailure(reason).message,
              { failure: describeBuildFailure(reason), cleanup: [describeBuildFailure(error)] },
            ), { cause: reason });
          }
          throw reason;
        }
        closeSync(descriptor);
        withWorkspaceWriteLock(this.#root, () => {
          assertWorkspaceSourcesReadable(this.#root);
          lod.checkPolicy();
          checkShadowFocus();
          sceneEntry.recheck();
          checkCameraSurface();
          if (costPhase('build-source-revision', () => runtimeProjectRevision(this.#root)) !== projectRevision)
            throw new ProjectError('BUILD_REVISION_CONFLICT', '构建期间项目已改变，请重新构建。');
          const receipt = join(reportRoot, `${profile}.json`);
          if (lstatSync(receipt, {throwIfNoEntry: false})?.isFile()) {
            try { previous = this.readReport(profile); }
            catch { /* Unknown historic receipts confer no cleanup rights. */ }
          }
          renameSync(temporary, receipt);
          published = true;
          pendingReport = undefined;
        });
      });
      if (previous?.kind === report.kind && previous.ok && previous.profile === profile &&
          previous.target === target && previous.projectId === manifest.id && previous.packageName === packageName &&
          previous.outputDirectory !== bundle && previous.zipPath === previous.outputDirectory + '.zip') {
        const superseded = previous;
        try {
          retireSupersededGameBuildOutput(this.#root, requestedBundle, superseded.outputDirectory,
            () => matchesPublishedPackage(superseded));
        } catch { /* A locked or replaced former publication stays outside the new receipt. */ }
      }
      return report;
    } catch (reason) {
      // Texture preparation settles only after child close. Retire this attempt
      // before build() releases its busy flag; never clear the requested old path.
      const cleanup: unknown[] = [];
      try { if (!published) selectedOutput.retire(archiveStarted); }
      catch (error) { cleanup.push(describeBuildFailure(error)); }
      if (pendingReport) {
        try { rmSync(pendingReport, { force: true }); }
        catch (error) { cleanup.push({ path: pendingReport, ...describeBuildFailure(error) }); }
      }
      if (cleanup.length) {
        const failure = describeBuildFailure(reason);
        throw Object.assign(new ProjectError(
          reason instanceof ProjectError ? reason.code : 'BUILD_FAILED',
          failure.message,
          { failure, cleanup },
        ), { cause: reason });
      }
      throw reason;
    }
  }

  readReport(profile: GameBuildProfile): GameBuildReport {
    return costPhase('build-report-read', () => {
      const path = join(
        this.#root,
        '.aigame',
        'local',
        'builds',
        `${profile}.json`,
      );
      if (!existsSync(path))
        throw new ProjectError(
          'BUILD_REPORT_NOT_FOUND',
          `尚未运行 ${profile} 构建。`,
        );
      const report = JSON.parse(readFileSync(path, 'utf8')) as GameBuildReport;
      assertBuildReportReturnBudget(report, 'build.read_report', profile);
      return report;
    });
  }

  verifyPackage(profile: GameBuildProfile, expectedZipSha256: string) {
    return verifyGamePackage({
      projectRoot: this.#root,
      runtimeExecutablePath: this.#runtimeExecutablePath,
      profile,
      expectedZipSha256,
    });
  }

  readVerification(id: string) {
    return readPackageVerification(this.#root, id);
  }

  async #playerPackage(
    projectId: string,
    projectName: string,
    gameVersion: string,
    entryScene: string,
  ): Promise<PlayerPackagePreparation> {
    const prepared = costPhase('build-native-prepare', () => this.#preparePlayer(
      this.#root,
      { id: projectId, name: projectName, version: gameVersion },
      entryScene,
      this.#engineVersion,
    ));
    return {
      payload: prepared.payload,
      reachability: prepared.reachability,
      nativeResources: prepared.resources,
      modelExports: [],
      animationClosure: prepared.animationClosure,
      ...(prepared.fontClosure ? {fontClosure: prepared.fontClosure} : {}),
    };
  }

  #writeAssetManifests(bundle: string, reachablePaths: readonly string[]) {
    const manifestPath = join(this.#root, 'assets', 'asset-manifest.json');
    const manifest = packagedAssetManifest(JSON.parse(readFileSync(manifestPath, 'utf8')), reachablePaths);
    mkdirSync(join(bundle, 'game', 'assets'), { recursive: true });
    writeFileSync(
      join(bundle, 'game', 'assets', 'asset-manifest.json'),
      `${JSON.stringify(manifest, null, 2)}\n`,
      'utf8',
    );
    writeFileSync(
      join(bundle, 'ASSET-PROVENANCE.json'),
      `${JSON.stringify({ schemaVersion: '1.0.0', assets: manifest.assets }, null, 2)}\n`,
      'utf8',
    );
    return manifest.assets;
  }

  #projectPath(path: string): string {
    const target = resolve(this.#root, path);
    const inside = relative(this.#root, target);
    if (!inside || inside.startsWith('..') || inside.includes(':')) {
      throw new ProjectError(
        'BUILD_PROJECT_PATH_INVALID',
        `项目文件路径无效：${path}`,
      );
    }
    return target;
  }

  #copyProjectFile(path: string, destination: string): void {
    const source = this.#projectPath(path);
    if (!statSync(source).isFile())
      throw new ProjectError('BUILD_INPUT_MISSING', `构建输入不存在：${path}`);
    mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(source, destination);
  }

  #outputRoot(profile: GameBuildProfile): string {
    return join(
      this.#root,
      'out',
      `${desktopTarget(process.platform,process.arch).split('-')[0]}-${profile}`,
    );
  }

  #assertOutput(path: string): void {
    const outputRoot = join(this.#root, 'out');
    const inside = relative(outputRoot, resolve(path));
    if (!inside || inside.startsWith('..') || inside.includes(':')) {
      throw new ProjectError(
        'BUILD_OUTPUT_UNSAFE',
        '构建输出必须位于项目 out/ 目录内。',
      );
    }
  }

  #zip(bundle: string, zipPath: string, executable: string, largeCatalog: boolean, started: () => void): void {
    this.#assertOutput(zipPath);
    if (lstatSync(zipPath, {throwIfNoEntry: false}))
      throw new ProjectError('BUILD_OUTPUT_BUSY', '本次构建的归档路径已被占用。');
    started();
    if(process.platform!=='win32'){writePortablePackageZip(bundle,zipPath,executable);return;}
    const windowsRoot = process.env.SystemRoot ?? 'C:\\Windows';
    const powershell = join(
      windowsRoot,
      'System32',
      'WindowsPowerShell',
      'v1.0',
      'powershell.exe',
    );
    const result = spawnSync(
      powershell,
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        largeCatalog
          ? "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::CreateFromDirectory($env:AIGAME_BUILD_SOURCE, $env:AIGAME_BUILD_ZIP, [IO.Compression.CompressionLevel]::Fastest, $true)"
          : 'Compress-Archive -LiteralPath $env:AIGAME_BUILD_SOURCE -DestinationPath $env:AIGAME_BUILD_ZIP -CompressionLevel Optimal',
      ],
      {
        cwd: dirname(bundle),
        env: {
          ...process.env,
          AIGAME_BUILD_SOURCE: bundle,
          AIGAME_BUILD_ZIP: zipPath,
        },
        encoding: 'utf8',
        windowsHide: true,
        timeout: largeCatalog ? 300_000 : 120_000,
      },
    );
    if (result.status !== 0) {
      throw new ProjectError(
        'BUILD_ZIP_FAILED',
        'Windows ZIP 打包失败。',
        result.stderr,
      );
    }
  }
}
