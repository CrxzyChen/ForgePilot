import { createHash } from 'node:crypto';
import {
  type BigIntStats,
  closeSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
  statfsSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

import { ProjectError } from '../contracts/project.ts';
import type { RunProjectOptions } from '../contracts/runtime-observation-types.ts';

export type RuntimeInputLog = {
  schemaVersion: '1.0.0';
  inputLogId: string;
  projectRevision: string;
  sessionId: string;
  generation: number;
  tick: number;
  stateHash: string;
  request: Pick<
    RunProjectOptions,
    | 'scene'
    | 'seed'
    | 'ticks'
    | 'inputs'
    | 'commands'
    | 'controls'
    | 'saveReceiptInputs'
  >;
};

const excluded = new Set([
  '.git',
  '.aigame',
  '.codex',
  '.agents',
  '.ai',
  'node_modules',
  'out',
  'dist',
  'target',
]);
const digest = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');

// Conservative revision guard: include non-local project files, not only
// reachable modules. Root/docs Markdown is authoring documentation; resources
// and JSON evidence remain guarded. Runtime evidence belongs in .aigame/local.
// Never read credentials or agent-local state.
function projectRevision(root: string, readDigest: (path: string) => string): string {
  const files: Array<[string, string]> = [];
  const walk = (directory: string, prefix: string) => {
    for (const entry of readdirSync(directory, { withFileTypes: true }).sort(
      (a, b) => a.name.localeCompare(b.name),
    )) {
      if (
        excluded.has(entry.name) ||
        entry.name === '.env' ||
        entry.name.startsWith('.env.')
      )
        continue;
      if (entry.isSymbolicLink())
        throw new ProjectError(
          'RUNTIME_INPUT_LOG_LINK_UNSUPPORTED',
          '输入记录不接受符号链接项目文件。',
        );
      const path = prefix + entry.name;
      if (
        entry.isFile() &&
        /\.md$/iu.test(entry.name) &&
        (prefix === '' || prefix.startsWith('docs/'))
      )
        continue;
      if (entry.isDirectory()) walk(join(directory, entry.name), `${path}/`);
      else if (entry.isFile())
        files.push([path, readDigest(join(directory, entry.name))]);
    }
  };
  walk(root, '');
  return digest(files);
}

const fileDigest = (path: string | number) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');

export function runtimeProjectRevision(root: string): string {
  return projectRevision(root, fileDigest);
}

function fileVersion(path: string | number): BigIntStats | undefined {
  try {
    return typeof path === 'number' ? fstatSync(path, { bigint: true }) : lstatSync(path, { bigint: true });
  } catch {
    return undefined;
  }
}

function sameFileVersion(a: BigIntStats, b: BigIntStats | undefined): boolean {
  return b !== undefined && a.isFile() && b.isFile() && a.dev === b.dev && a.ino === b.ino &&
    a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs &&
    a.birthtimeNs === b.birthtimeNs;
}

// Only reuse a settled, high-resolution change time distinct from creation.
// Recently created/modified files can still receive another write in the same
// filesystem clock tick. A birth-time fallback cannot identify overwrites.
function canReuseFileVersion(stat: BigIntStats, settledBeforeNs: bigint): boolean {
  return stat.isFile() && stat.dev > BigInt(0) && stat.ino > BigInt(0) &&
    stat.ctimeNs > BigInt(0) && stat.ctimeNs < settledBeforeNs &&
    stat.ctimeNs % BigInt(1_000_000) !== BigInt(0) &&
    stat.ctimeNs !== stat.birthtimeNs;
}

// Network/virtual mounts can return cached attributes even across independent
// opens. Windows' native final path resolves mapped network drives to UNC.
const localLinuxFileSystems = new Set([
  0xef53, // ext2/3/4
  0x58465342, // XFS
  0x9123683e, // Btrfs
  0x01021994, // tmpfs
  0x2fc12fc1, // ZFS
]);
function supportsFileVersion(path: string): boolean {
  try {
    if (process.platform === 'win32') return /^[a-z]:[\\/]/iu.test(realpathSync.native(path));
    if (process.platform === 'linux') return localLinuxFileSystems.has(statfsSync(path).type >>> 0);
  } catch { /* Missing filesystem information requires reading the contents. */ }
  return false;
}

/** A per-attempt digest index for intermediate checks. Publication still reads all bytes. */
export function captureRuntimeProjectRevision(root: string) {
  if (process.platform !== 'win32' && process.platform !== 'linux') {
    return { revision: runtimeProjectRevision(root), recheck: () => runtimeProjectRevision(root) };
  }
  const captured = new Map<string, { stat: BigIntStats; digest: string }>();
  const settledBeforeNs = BigInt(Date.now() - 2_000) * BigInt(1_000_000);
  const revision = projectRevision(root, (path) => {
    const fd = openSync(path, 'r');
    try {
      const before = fileVersion(fd);
      const sha = fileDigest(fd);
      if (before && canReuseFileVersion(before, settledBeforeNs) && supportsFileVersion(path) &&
          sameFileVersion(before, fileVersion(fd)) && sameFileVersion(before, fileVersion(path))) {
        captured.set(path, { stat: before, digest: sha });
      }
      return sha;
    } finally {
      closeSync(fd);
    }
  });

  const recheckDigest = (path: string) => {
    const prior = captured.get(path);
    if (!prior) return fileDigest(path);
    const fd = openSync(path, 'r');
    try {
      if (sameFileVersion(prior.stat, fileVersion(fd)) &&
          sameFileVersion(prior.stat, fileVersion(path))) return prior.digest;
    } finally {
      closeSync(fd);
    }
    // A rename between open and lstat must read the current name.
    return fileDigest(path);
  };
  const recheck = () => {
    try {
      return projectRevision(root, recheckDigest);
    } finally {
      captured.clear();
    }
  };
  return { revision, recheck };
}

export function saveRuntimeInputLog(
  root: string,
  data: Omit<RuntimeInputLog, 'schemaVersion' | 'inputLogId'>,
): RuntimeInputLog {
  const body = { schemaVersion: '1.0.0' as const, ...data };
  const inputLogId = `input-log:${digest(body)}`;
  const log = { ...body, inputLogId };
  const source = `${JSON.stringify(log, null, 2)}\n`;
  if (Buffer.byteLength(source, 'utf8') > 8 * 1024 * 1024)
    throw new ProjectError(
      'RUNTIME_INPUT_LOG_BUDGET_EXCEEDED',
      '输入记录超过 8 MiB，请拆分独立录制。',
    );
  const directory = join(root, '.aigame', 'local', 'runtime-input-logs');
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, `${inputLogId.slice(10)}.json`), source);
  return log;
}

export function readRuntimeInputLog(
  root: string,
  inputLogId: string,
): RuntimeInputLog {
  if (!/^input-log:[a-f0-9]{64}$/u.test(inputLogId))
    throw new ProjectError(
      'RUNTIME_INPUT_LOG_ID_INVALID',
      '请使用 runtime.export_input_log 返回的内容寻址 ID。',
    );
  let parsed: RuntimeInputLog;
  try {
    const path = join(
      root,
      '.aigame',
      'local',
      'runtime-input-logs',
      `${inputLogId.slice(10)}.json`,
    );
    if (statSync(path).size > 8 * 1024 * 1024)
      throw new Error('Input log size exceeds 8 MiB');
    parsed = JSON.parse(
      readFileSync(
        join(
          root,
          '.aigame',
          'local',
          'runtime-input-logs',
          `${inputLogId.slice(10)}.json`,
        ),
        'utf8',
      ),
    ) as RuntimeInputLog;
  } catch {
    throw new ProjectError(
      'RUNTIME_INPUT_LOG_MISSING',
      '输入记录不存在或损坏；检查点名称不能恢复输入历史。',
    );
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    throw new ProjectError(
      'RUNTIME_INPUT_LOG_TAMPERED',
      '输入记录必须是有效对象。',
    );
  const { inputLogId: storedId, ...body } = parsed;
  if (
    storedId !== inputLogId ||
    `input-log:${digest(body)}` !== inputLogId ||
    parsed.schemaVersion !== '1.0.0'
  )
    throw new ProjectError(
      'RUNTIME_INPUT_LOG_TAMPERED',
      '输入记录内容校验失败。',
    );
  if (parsed.projectRevision !== runtimeProjectRevision(root))
    throw new ProjectError(
      'RUNTIME_INPUT_LOG_REVISION_CONFLICT',
      '项目已改变；请在当前版本重新录制，不能把旧路线冒充当前游戏证据。',
    );
  return parsed;
}
