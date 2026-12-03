import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ProjectError } from '../contracts/project.ts';
import type { NativePlayerImageCostSelection } from './native-player-image-cost.ts';
/** Cold compiler resource admission uses the installed Rust decoder. Project data
 * cannot select an executable. No image bytes enter authoritative world state. */
export function inspectNativeSpriteImage(
  bytes: Buffer,
  path: string,
  /** Already selected by the trusted host, independent of bundle placement. */
  installedInspector?: string,
  observe?: () => NativePlayerImageCostSelection,
): readonly [number, number] {
  const name =
    process.platform === 'win32' ? 'ai-game-player.exe' : 'ai-game-player';
  const directory = dirname(fileURLToPath(import.meta.url));
  const packaged = resolve(directory, '../../../bin', name);
  const executable = installedInspector ?? (import.meta.url.endsWith('.ts')
    ? resolve(directory, '../../target/debug', name)
    : existsSync(packaged)
      ? packaged
      : resolve(directory, '../../../target/debug', name));
  const fail = (): never => {
    throw new ProjectError(
      'NATIVE_RENDER_SPRITE_IMAGE_INVALID',
      'Image decode failed or exceeds selected sprite budget.',
    );
  };
  if (bytes.length < 8 || bytes.length > 64 * 1024 * 1024) return fail();
  if(typeof executable!=='string'||!isAbsolute(executable)||executable.length>4096)return fail();
  const observation = observe?.();
  const result = spawnSync(executable, ['--inspect-model-image-stdin', ...(observation?.args ?? [])], {
    input: bytes,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 20000,
    maxBuffer: observation?.maxBuffer ?? 16384,
    env: {
      SystemRoot: process.env.SystemRoot,
      WINDIR: process.env.WINDIR,
      NODE_ENV: 'production',
    },
  });
  const selected = observation?.consume(result.stdout ?? '', result.status, !!result.error);
  if (result.error || result.status !== 0) return fail();
  let data: Record<string, unknown>;
  try {
    data = (observation ? selected : JSON.parse(result.stdout)) as Record<string, unknown>;
  } catch {
    return fail();
  }
  if (
    !data ||
    data.kind !== 'model-image' ||
    typeof data.width !== 'number' ||
    typeof data.height !== 'number' ||
    ![data.width, data.height].every(
      (n) => Number.isInteger(n) && n >= 1 && n <= 4096,
    ) ||
    data.decodedBytes !== data.width * data.height * 4 ||
    data.mimeType !== (/\.png$/iu.test(path) ? 'image/png' : 'image/jpeg')
  )
    return fail();
  return [data.width, data.height];
}
