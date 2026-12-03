import { createHash } from 'node:crypto';
import {
  closeSync,
  fstatSync,
  openSync,
  readSync,
  realpathSync,
  statSync,
} from 'node:fs';
import { join } from 'node:path';
import type { AssetModelRevisionInput } from '../../contracts/commands/asset-jobs.ts';
import { ProjectError } from '../../contracts/project.ts';
import { assertModelTransactionPaths } from '../../compiler/resource-path.ts';

const digest = /^[a-f0-9]{64}$/u;
const maximum = 32 * 1024 * 1024;
function fail(code: string, message: string): never {
  throw new ProjectError(code, message);
}

export function modelRevisionInput(value: unknown): AssetModelRevisionInput {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    fail('ASSET_MODEL_REVISION_ARGUMENT_INVALID', '模型修订登记参数无效。');
  const input = value as Record<string, unknown>;
  const keys = [
    'id',
    'candidateId',
    'expectedSha256',
    'sourcePath',
    'derivedSha256',
    'reason',
  ];
  if (
    Object.keys(input).some((key) => !keys.includes(key)) ||
    keys.some((key) => typeof input[key] !== 'string') ||
    !String(input.id).length ||
    String(input.id).length > 256 ||
    !String(input.candidateId).length ||
    String(input.candidateId).length > 256 ||
    !digest.test(String(input.expectedSha256)) ||
    !digest.test(String(input.derivedSha256)) ||
    !String(input.reason).trim() ||
    String(input.reason).length > 1000 ||
    !String(input.sourcePath).length ||
    String(input.sourcePath).length > 4096
  )
    fail(
      'ASSET_MODEL_REVISION_ARGUMENT_INVALID',
      '模型修订需要有效候选身份、两个 SHA-256 摘要、受控路径和 1–1000 字符的修订原因。',
    );
  return {
    ...(input as AssetModelRevisionInput),
    reason: String(input.reason).trim(),
  };
}

/** Source validation only: the original may be invalid geometry; the derived GLB still uses full worker admission. */
export function readModelRevisionSource(
  projectRoot: string,
  path: string,
  expectedSha256: string,
  expectedBytes?: number,
): Buffer {
  return readCandidateSource(projectRoot, path, expectedSha256, expectedBytes, true);
}

/** Exact bounded candidate read shared by revision admission and native import review. */
export function readCandidateSource(
  projectRoot: string,
  path: string,
  expectedSha256: string,
  expectedBytes?: number,
  modelRevision = false,
): Buffer {
  const root = realpathSync(projectRoot);
  if (
    typeof path !== 'string' || !path.isWellFormed() ||
    !path.startsWith('.aigame/local/asset-candidates/') ||
    (modelRevision && !path.endsWith('.glb')) ||
    !digest.test(expectedSha256)
  )
    fail(
      modelRevision ? 'ASSET_MODEL_REVISION_PATH_INVALID' : 'ASSET_CANDIDATE_PATH_INVALID',
      '只能读取当前项目受控候选目录内的资源。',
    );
  assertModelTransactionPaths(root, [path]);
  const target = join(root, path);
  const descriptor = openSync(target, 'r');
  try {
    const before = fstatSync(descriptor);
    if (
      !before.isFile() ||
      before.size < 1 ||
      before.size > maximum ||
      (expectedBytes !== undefined && before.size !== expectedBytes)
    )
      fail(
        modelRevision ? 'ASSET_MODEL_REVISION_SIZE_INVALID' : 'ASSET_CANDIDATE_SIZE_INVALID',
        '候选必须是非空普通文件，大小一致且不超过 32 MiB。',
      );
    const bytes = Buffer.alloc(before.size + 1);
    let length = 0;
    while (length < bytes.length) {
      const count = readSync(
        descriptor,
        bytes,
        length,
        bytes.length - length,
        null,
      );
      if (!count) break;
      length += count;
    }
    const after = fstatSync(descriptor);
    assertModelTransactionPaths(root, [path]);
    const current = statSync(target);
    if (
      length !== before.size ||
      after.size !== before.size ||
      after.mtimeMs !== before.mtimeMs ||
      after.ctimeMs !== before.ctimeMs ||
      current.dev !== after.dev ||
      current.ino !== after.ino ||
      current.size !== after.size ||
      current.mtimeMs !== after.mtimeMs ||
      createHash('sha256').update(bytes.subarray(0, length)).digest('hex') !==
        expectedSha256
    )
      fail('ASSET_CANDIDATE_HASH_MISMATCH', '候选内容在读取期间发生变化。');
    return bytes.subarray(0, length);
  } finally {
    closeSync(descriptor);
  }
}
