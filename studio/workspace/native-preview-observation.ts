import { statSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { ProjectError } from '../contracts/project.ts';

const VERSION = 'native-game-host-observation/1';
export type NativePreviewObservation = Readonly<{
  version: typeof VERSION;
  frames: number;
  directory: string;
}>;
const invalid = () => new ProjectError(
  'NATIVE_PREVIEW_OBSERVATION_CONFIGURATION',
  '原生预览观察配置无效；需要明确版本、有界帧数及现有绝对目录。',
);

/** Explicit development observation, never enabled by ordinary UI state. */
export function readNativePreviewObservation(
  text: string | undefined = process.env.AIGAME_NATIVE_PREVIEW_OBSERVATION,
): NativePreviewObservation | undefined {
  if (text === undefined) return undefined;
  if (Buffer.byteLength(text, 'utf8') > 4096) throw invalid();
  try {
    const value: unknown = JSON.parse(text);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid();
    const row = value as Record<string, unknown>;
    if (Object.keys(row).length !== 3 ||
        Object.keys(row).some(key => !['version', 'frames', 'directory'].includes(key)) ||
        row.version !== VERSION || typeof row.frames !== 'number' ||
        !Number.isInteger(row.frames) || row.frames < 1 || row.frames > 32768 ||
        typeof row.directory !== 'string' || !isAbsolute(row.directory) ||
        !statSync(row.directory).isDirectory()) throw invalid();
    return Object.freeze({ version: VERSION, frames: row.frames, directory: row.directory });
  } catch {
    throw invalid();
  }
}

export function nativePreviewObservationArgs(
  observation: NativePreviewObservation | undefined,
  owner: string,
): string[] {
  if (!observation) return [];
  if (!/^preview:[a-zA-Z0-9-]+$/u.test(owner)) throw invalid();
  return ['--native-host-observation', JSON.stringify({
    version: observation.version,
    frames: observation.frames,
    report: join(observation.directory, owner.replace(':', '-') + '.json'),
  })];
}
