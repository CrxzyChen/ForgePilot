import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmdirSync,
  rmSync,
  type Stats,
} from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { ProjectError } from '../contracts/project.ts';
import { hasAsciiControl } from '../contracts/ascii-control.ts';
import type { ProjectAsset } from '../contracts/commands/asset-jobs.ts';

const reservedPackageEntries = new Set([
  'game', 'diagnostics', 'readme.txt', 'build-manifest.json',
  'native-resource-catalog.json', 'animation-export-compatibility.json',
  'model-export-compatibility.json', 'save-compatibility.json', 'static-mesh-lod.json', 'shadow-focus.json',
  'asset-provenance.json', 'noto-sans-sc-ofl.txt',
  'third-party-notices.txt', 'signing-limitation.txt',
]);

/** The bundled receipt uses package-relative paths and precedes ZIP hashing. */
export function packagedBuildManifest<T extends {packageName: string}>(report: T) {
  return {...report, outputDirectory: '.', zipPath: report.packageName + '.zip', zipSha256: null};
}

export function packagedAssetManifest(
  manifest: { assets?: ProjectAsset[]; [key: string]: unknown },
  reachablePaths: readonly string[],
) {
  const delivered = new Set(reachablePaths);
  return {
    ...manifest,
    assets: (manifest.assets ?? []).filter(asset => asset.status === 'ready' && delivered.has(asset.path)),
  };
}

export function isGameBuildPackageLocation(canonical: string, bundle: string): boolean {
  return bundle === canonical || (
    dirname(dirname(bundle)) === dirname(canonical) &&
    /^build-[a-zA-Z0-9]{6}$/u.test(basename(dirname(bundle))) &&
    basename(bundle) === basename(canonical)
  );
}

/** A project display name is never a filesystem path. Keep ordinary Unicode
 * names while making one portable, non-reserved executable filename. */
export function gameBuildExecutableName(
  displayName: string, profile: 'development' | 'release', platform: string,
): string {
  if (typeof displayName !== 'string' || !displayName || displayName.length > 80)
    throw new ProjectError('PROJECT_NAME_INVALID', '项目名称必须为 1–80 个字符。');
  let stem = Array.from(displayName, character => {
    const code = character.codePointAt(0)!;
    return /[\\/:<>"|?*]/u.test(character) || hasAsciiControl(character, true)
      || (code >= 0xd800 && code <= 0xdfff) ? '-' : character;
  }).join('').trim().replace(/[. ]+$/u, '');
  if (!stem || /^\.+$/u.test(stem)) stem = 'AI-Game';
  if (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(stem)) stem = `Game-${stem}`;
  let name = `${stem}${profile === 'development' ? ' Development' : ''}${platform === 'win32' ? '.exe' : ''}`;
  if (reservedPackageEntries.has(name.toLowerCase())) name += '-Player';
  return name;
}

/** Reuse the output owner's physical-path guard for the actual copy target,
 * not merely the enclosing bundle. */
export function gameBuildExecutablePath(projectRoot: string, bundle: string, name: string): string {
  const root = resolve(projectRoot), target = resolve(bundle, name);
  if (!name || basename(name) !== name || /[\\/:]/u.test(name)
    || dirname(target) !== resolve(bundle))
    throw new ProjectError('BUILD_OUTPUT_UNSAFE', '可执行文件必须位于当前包目录内。');
  checkedOutput(root, realpathSync(root), target, 'file');
  return target;
}

export const GAME_BUILD_CLEANUP_OPTIONS = {
  recursive: true,
  force: true,
  maxRetries: 5,
  retryDelay: 100,
} as const;

/** Only derived package folders under this project's out directory may be cleared. */
export function prepareGameBuildOutput(
  projectRoot: string,
  bundle: string,
  remove = rmSync,
) {
  const root = resolve(projectRoot);
  const target = resolve(bundle);
  checkedOutput(root, realpathSync(root), target, 'directory');
  try {
    remove(target, GAME_BUILD_CLEANUP_OPTIONS);
    mkdirSync(join(target, 'game'), { recursive: true });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (!['ENOTEMPTY', 'EBUSY', 'EPERM', 'EACCES'].includes(code ?? ''))
      throw error;
    throw new ProjectError(
      'BUILD_OUTPUT_BUSY',
      '旧构建输出暂时无法清理。请关闭正在使用该包的 Player 或文件预览后重试；未生成新的验证包。',
      {
        outputPath: relative(root, target).replaceAll('\\', '/'),
        causeCode: code,
        retries: GAME_BUILD_CLEANUP_OPTIONS.maxRetries,
      },
    );
  }
}

type DirectoryIdentity = { dev: number; ino: number; realPath: string };
type CleanupFailure = { path: string; code: string; message: string };

function outputStat(path: string): Stats | undefined {
  try {
    return lstatSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

/** One output guard for selection and retirement; lstat also rejects dangling links. */
function checkedOutput(
  root: string,
  realRoot: string,
  target: string,
  kind: 'directory' | 'file',
): Stats | undefined {
  const inside = relative(resolve(root, 'out'), target);
  const parts = inside.split(/[\\/]/);
  if (
    !inside ||
    isAbsolute(inside) ||
    parts.length < 2 ||
    parts.some((part) => !part || part === '..' || part === '.') ||
    realpathSync(root) !== realRoot
  )
    throw new ProjectError(
      'BUILD_OUTPUT_UNSAFE',
      '构建输出必须为项目 out/ 内的具体包路径，且项目来源不能变化。',
    );
  let current = root;
  const segments = ['out', ...parts];
  for (let index = 0; index < segments.length; index++) {
    current = join(current, segments[index]);
    const info = outputStat(current);
    if (!info) return undefined;
    if (info.isSymbolicLink())
      throw new ProjectError(
        'BUILD_OUTPUT_UNSAFE',
        '构建输出路径不能穿过链接。',
      );
    const realInside = relative(realRoot, realpathSync(current));
    const final = index === segments.length - 1;
    if (
      isAbsolute(realInside) ||
      realInside.split(/[\\/]/).includes('..') ||
      (!(final && kind === 'file') && !info.isDirectory()) ||
      (final && kind === 'file' && !info.isFile())
    )
      throw new ProjectError(
        'BUILD_OUTPUT_UNSAFE',
        '构建输出目标类型或范围无效。',
      );
    if (final) return info;
  }
}

function identity(path: string, info: Stats): DirectoryIdentity {
  return { dev: info.dev, ino: info.ino, realPath: realpathSync(path) };
}

function assertIdentity(
  path: string,
  info: Stats,
  expected?: DirectoryIdentity,
) {
  if (
    !expected ||
    info.dev !== expected.dev ||
    info.ino !== expected.ino ||
    realpathSync(path) !== expected.realPath
  )
    throw new ProjectError(
      'BUILD_OUTPUT_IDENTITY_CONFLICT',
      '构建输出目录已被替换，未删除替代目录。',
    );
}

function cleanupFailure(
  root: string,
  path: string,
  error: unknown,
): CleanupFailure {
  return {
    path: relative(root, path).replaceAll('\\', '/'),
    code:
      error instanceof ProjectError
        ? error.code
        : ((error as NodeJS.ErrnoException)?.code ?? 'BUILD_OUTPUT_CLEANUP'),
    message: (error instanceof Error ? error.message : String(error)).slice(
      0,
      1024,
    ),
  };
}

function retirement(
  root: string,
  realRoot: string,
  bundle: string,
  bundleIdentity: DirectoryIdentity | undefined,
  remove: typeof rmSync,
  generation?: { path: string; identity: DirectoryIdentity },
  archiveIdentity?: DirectoryIdentity,
) {
  let bundleRetired = false,
    archiveRetired = false,
    complete = false;
  const validateGeneration = () => {
    if (!generation) return;
    const info = checkedOutput(root, realRoot, generation.path, 'directory');
    if (info) assertIdentity(generation.path, info, generation.identity);
  };
  return (archiveStarted: boolean): void => {
    if (complete) return;
    const failures: CleanupFailure[] = [];
    const attempt = (path: string, action: () => void) => {
      try {
        action();
      } catch (error) {
        failures.push(cleanupFailure(root, path, error));
      }
    };
    if (!bundleRetired)
      attempt(bundle, () => {
        validateGeneration();
        const info = checkedOutput(root, realRoot, bundle, 'directory');
        if (info) {
          assertIdentity(bundle, info, bundleIdentity);
          remove(bundle, GAME_BUILD_CLEANUP_OPTIONS);
          if (outputStat(bundle))
            throw new ProjectError(
              'BUILD_OUTPUT_NOT_RETIRED',
              '构建目录清理后仍存在。',
            );
        }
        bundleRetired = true;
      });
    const archive = bundle + '.zip';
    if (archiveStarted && !archiveRetired)
      attempt(archive, () => {
        validateGeneration();
        const info = checkedOutput(root, realRoot, archive, 'file');
        if (info) {
          if (archiveIdentity) assertIdentity(archive, info, archiveIdentity);
          // A replacement directory must never turn file removal into recursive deletion.
          remove(archive, { ...GAME_BUILD_CLEANUP_OPTIONS, recursive: false });
          if (outputStat(archive))
            throw new ProjectError(
              'BUILD_OUTPUT_NOT_RETIRED',
              '构建归档清理后仍存在。',
            );
        }
        archiveRetired = true;
      });
    if (generation)
      attempt(generation.path, () => {
        const info = checkedOutput(
          root,
          realRoot,
          generation.path,
          'directory',
        );
        if (info) {
          assertIdentity(generation.path, info, generation.identity);
          // Never recursively clear siblings that do not belong to this attempt.
          rmdirSync(generation.path);
        }
      });
    if (failures.length)
      throw new ProjectError(
        'BUILD_OUTPUT_CLEANUP_FAILED',
        '本次构建输出未能全部安全回收。',
        { failures },
      );
    complete = true;
  };
}

/** Only retire a former publication if its package, ZIP and optional generation
 * still have their captured identities and its verified contents are unchanged. */
export function retireSupersededGameBuildOutput(
  projectRoot: string, canonical: string, bundle: string,
  matchesPublication: () => boolean,
) {
  const root = resolve(projectRoot), realRoot = realpathSync(root);
  if (!isGameBuildPackageLocation(canonical, bundle)) return;
  const dir = checkedOutput(root, realRoot, bundle, 'directory');
  const zip = checkedOutput(root, realRoot, bundle + '.zip', 'file');
  if (!dir || !zip) return;
  const generation = dirname(bundle);
  const retire = retirement(root, realRoot, bundle, identity(bundle, dir), rmSync,
    bundle === canonical ? undefined : {path: generation, identity: identity(generation, lstatSync(generation))},
    identity(bundle + '.zip', zip));
  if (matchesPublication()) retire(true);
}

/** A busy previous build must not prevent producing an independent new package. */
export function selectGameBuildOutput(
  projectRoot: string,
  bundle: string,
  remove = rmSync,
) {
  try {
    prepareGameBuildOutput(projectRoot, bundle, remove);
    const root = resolve(projectRoot),
      realRoot = realpathSync(root),
      target = resolve(bundle);
    const info = checkedOutput(root, realRoot, target, 'directory');
    if (!info)
      throw new ProjectError(
        'BUILD_OUTPUT_IDENTITY_CONFLICT',
        '新构建目录已不存在。',
      );
    return {
      bundle,
      relocated: false,
      retire: retirement(
        root,
        realRoot,
        target,
        identity(target, info),
        remove,
      ),
    };
  } catch (error) {
    if (!(error instanceof ProjectError) || error.code !== 'BUILD_OUTPUT_BUSY')
      throw error;
    return selectGeneration(projectRoot, bundle, remove);
  }
}

/** Claim a free desktop package name. Existing directories and ZIPs may still
 * be referenced by the last successful report or by another builder. */
export function reserveGameBuildOutput(projectRoot: string, bundle: string) {
  const root = resolve(projectRoot), realRoot = realpathSync(root);
  const target = resolve(bundle);
  const previous = checkedOutput(root, realRoot, target, 'directory');
  if (previous || checkedOutput(root, realRoot, target + '.zip', 'file'))
    return selectGeneration(root, target, rmSync);

  mkdirSync(dirname(target), { recursive: true });
  try {
    mkdirSync(target); // An exclusive reservation, including across Studio processes.
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST')
      return selectGeneration(root, target, rmSync);
    throw error;
  }
  const retire = retirement(root, realRoot, target, identity(target, lstatSync(target)), rmSync);
  try {
    mkdirSync(join(target, 'game'));
    return { bundle: target, relocated: false, retire };
  } catch (error) {
    retire(false);
    throw error;
  }
}

function selectGeneration(projectRoot: string, bundle: string, remove: typeof rmSync) {
  const target = resolve(bundle), parent = dirname(target);
  const root = resolve(projectRoot), realRoot = realpathSync(root);
  checkedOutput(root, realRoot, target, 'directory');
  const generation = mkdtempSync(join(parent, 'build-'));
  const fresh = join(generation, relative(parent, target));
  const ownedGeneration = {
    path: generation,
    identity: identity(generation, lstatSync(generation)),
  };
  try {
    prepareGameBuildOutput(root, fresh, remove);
    const info = checkedOutput(root, realRoot, fresh, 'directory');
    if (!info)
      throw new ProjectError(
        'BUILD_OUTPUT_IDENTITY_CONFLICT',
        '新构建目录已不存在。',
      );
    return {
      bundle: fresh,
      relocated: true,
      retire: retirement(
        root,
        realRoot,
        fresh,
        identity(fresh, info),
        remove,
        ownedGeneration,
      ),
    };
  } catch (originalError) {
    // This private generation was just created here. Never fall back to
    // retiring the requested old bundle when selection has not returned.
    const failures: CleanupFailure[] = [];
    let partialIdentity: DirectoryIdentity | undefined;
    try {
      const gen = checkedOutput(root, realRoot, generation, 'directory');
      if (gen) assertIdentity(generation, gen, ownedGeneration.identity);
      const info = checkedOutput(root, realRoot, fresh, 'directory');
      if (info) partialIdentity = identity(fresh, info);
    } catch (error) {
      failures.push(cleanupFailure(root, fresh, error));
    }
    try {
      retirement(
        root,
        realRoot,
        fresh,
        partialIdentity,
        remove,
        ownedGeneration,
      )(false);
    } catch (error) {
      if (
        error instanceof ProjectError &&
        error.code === 'BUILD_OUTPUT_CLEANUP_FAILED'
      )
        failures.push(
          ...(error.details as { failures: CleanupFailure[] }).failures,
        );
      else failures.push(cleanupFailure(root, generation, error));
    }
    if (failures.length)
      throw Object.assign(
        new ProjectError(
          'BUILD_OUTPUT_CLEANUP_FAILED',
          '输出选择失败且新目录未能全部回收。',
          {
            originalError: {
              code:
                originalError instanceof ProjectError
                  ? originalError.code
                  : ((originalError as NodeJS.ErrnoException)?.code ??
                    'UNKNOWN'),
              message:
                originalError instanceof Error
                  ? originalError.message
                  : String(originalError),
              ...(originalError instanceof ProjectError
                ? { details: originalError.details }
                : {}),
            },
            failures,
          },
        ),
        { cause: originalError },
      );
    throw originalError;
  }
}
