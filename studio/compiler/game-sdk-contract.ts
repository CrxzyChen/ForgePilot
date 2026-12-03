import { readFileSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import { ProjectError } from '../contracts/project.ts';

export const GAME_SDK = Object.freeze({
  name: 'Game SDK',
  version: 'game-sdk/2',
  backend: 'game-runtime',
  import: '@aigame/sdk',
  manifest: 'scripts/runtime.json',
  template: 'core:game-sdk',
});

/** Admission only. Does not compile, create a world, migrate, or write project files. */
export function assertGameSdkProject(root: string): void {
  try {
    const canonicalRoot = realpathSync(root);
    const target = realpathSync(join(root, GAME_SDK.manifest));
    const within = relative(canonicalRoot, target);
    if (
      isAbsolute(within) ||
      within === '..' ||
      within.startsWith('..') ||
      within.startsWith('..')
    )
      throw Error('Runtime manifest escapes the project root.');
    if (!statSync(target).isFile() || statSync(target).size > 1024 * 1024)
      throw Error('Runtime manifest exceeds 1 MiB.');
    const bytes = readFileSync(target);
    if (bytes.length > 1024 * 1024)
      throw Error('Runtime manifest exceeds 1 MiB.');
    const manifest = JSON.parse(bytes.toString('utf8')) as {
      version?: unknown;
    };
    if (
      !manifest ||
      Array.isArray(manifest) ||
      !/^game-project\/(?:[2-9]|10)$/.test(String(manifest.version))
    )
      throw Error('Expected a Game SDK manifest.');
  } catch (cause) {
    throw new ProjectError(
      'PROJECT_SDK_UNSUPPORTED',
      '此项目不符合 Game SDK 契约。历史 SDK 项目不受支持，请按当前模板重新创建。',
      {
        manifest: GAME_SDK.manifest,
        cause: cause instanceof Error ? cause.message : String(cause),
      },
    );
  }
}
