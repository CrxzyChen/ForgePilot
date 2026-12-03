import { isAbsolute } from 'node:path';
import { MPFB_CHARACTER_NAME_PATTERN } from '../contracts/external-art.ts';
import type {
  ExternalArtConfig,
  ExternalArtJob,
  MpfbCharacterSpec,
} from '../contracts/external-art.ts';
import { ProjectError } from '../contracts/project.ts';

export const EMPTY_EXTERNAL_ART_CONFIG: ExternalArtConfig = {
  version: 'external-art-config/1',
  blenderExecutable: '',
  mpfbAddonPath: '',
  mpfbAssetsPath: '',
};
function object(value: unknown, keys: string[]) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !keys.includes(key))
  )
    throw new ProjectError(
      'EXTERNAL_ART_INPUT_INVALID',
      '外部美术工具参数无效。',
    );
  return value as Record<string, unknown>;
}
export function validateExternalArtConfig(value: unknown): ExternalArtConfig {
  const input = object(value, [
    'version',
    'blenderExecutable',
    'mpfbAddonPath',
    'mpfbAssetsPath',
  ]);
  if (input.version !== 'external-art-config/1')
    throw new ProjectError(
      'EXTERNAL_ART_VERSION_INVALID',
      '外部美术配置版本不受支持。',
    );
  for (const key of ['blenderExecutable', 'mpfbAddonPath', 'mpfbAssetsPath']) {
    const path = input[key];
    if (
      typeof path !== 'string' ||
      !path.isWellFormed() ||
      path.length > 4096 ||
      Array.from(path).some((character) => character.codePointAt(0)! < 32) ||
      (path !== '' && !isAbsolute(path))
    )
      throw new ProjectError(
        'EXTERNAL_ART_PATH_INVALID',
        '工具路径必须为空或有效的绝对路径。',
      );
  }
  return structuredClone(input) as ExternalArtConfig;
}
export function validateMpfbCharacterSpec(value: unknown): MpfbCharacterSpec {
  const input = object(value, [
    'version',
    'name',
    'gender',
    'age',
    'height',
    'weight',
    'muscle',
    'locomotion',
  ]);
  if (
    input.version !== 'mpfb-character/1' ||
    typeof input.name !== 'string' ||
    !MPFB_CHARACTER_NAME_PATTERN.test(input.name)
  )
    throw new ProjectError(
      'EXTERNAL_ART_SPEC_INVALID',
      '人物需要受支持的版本与安全的小写资源名。',
    );
  if ('locomotion' in input && input.locomotion !== 'walk-run/1')
    throw new ProjectError(
      'EXTERNAL_ART_SPEC_INVALID',
      '请选择受支持的人物移动动作。',
    );
  for (const key of ['gender', 'age', 'height', 'weight', 'muscle'])
    if (
      typeof input[key] !== 'number' ||
      !Number.isFinite(input[key]) ||
      input[key] < 0 ||
      input[key] > 1
    )
      throw new ProjectError(
        'EXTERNAL_ART_SPEC_INVALID',
        '人物形态参数必须在 0–1 范围内。',
      );
  return structuredClone(input) as MpfbCharacterSpec;
}

/** Persistent task projections must be safe to render before recovery mutates any record. */
export function validateExternalArtJob(value: unknown): ExternalArtJob {
  const input = object(value, [
    'version',
    'id',
    'projectRoot',
    'status',
    'stage',
    'message',
    'startedAt',
    'finishedAt',
    'assetJobId',
    'candidateId',
    'sourceDirectory',
    'spec',
    'error',
  ]);
  const text = (value: unknown, maximum: number) =>
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maximum &&
    value.isWellFormed();
  const date = (value: unknown) =>
    text(value, 32) && Number.isFinite(Date.parse(value as string));
  const nullableId = (value: unknown, prefix: string) =>
    value === null ||
    (text(value, 160) && (value as string).startsWith(prefix));
  if (
    input.version !== 'external-art-job/1' ||
    !text(input.id, 64) ||
    !/^external-art:[a-f0-9-]{36}$/u.test(input.id as string) ||
    !text(input.projectRoot, 4096) ||
    !isAbsolute(input.projectRoot as string) ||
    !text(input.sourceDirectory, 4096) ||
    !isAbsolute(input.sourceDirectory as string) ||
    ![
      'running',
      'validating',
      'awaitingReview',
      'failed',
      'cancelled',
    ].includes(input.status as string) ||
    !text(input.stage, 64) ||
    !text(input.message, 16_384) ||
    !date(input.startedAt) ||
    !(input.finishedAt === null || date(input.finishedAt)) ||
    !nullableId(input.assetJobId, 'asset-job:') ||
    !nullableId(input.candidateId, 'candidate:')
  )
    throw new ProjectError(
      'EXTERNAL_ART_STORE_INVALID',
      '本机外部美术任务字段无效。',
    );
  validateMpfbCharacterSpec(input.spec);
  if (input.error !== null) {
    const error = object(input.error, ['code', 'message']);
    if (!text(error.code, 128) || !text(error.message, 16_384))
      throw new ProjectError(
        'EXTERNAL_ART_STORE_INVALID',
        '本机外部美术任务错误记录无效。',
      );
  }
  return structuredClone(input) as ExternalArtJob;
}
