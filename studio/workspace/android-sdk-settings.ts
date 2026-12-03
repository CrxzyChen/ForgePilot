import {createHash} from 'node:crypto';
import {readFileSync, statSync} from 'node:fs';
import {join} from 'node:path';
import {assertModelTransactionPaths} from '../compiler/resource-path.ts';
import {resolveAndroidSdkVersions, type AndroidApp, type AndroidSdkVersions} from '../contracts/android-build.ts';
import {formatAuthoringJson} from './authoring-json.ts';
import type {StudioCommandRegistry} from './studio-command-registry.ts';

export const androidAppConfigPath = 'build/android.development.json';

export function androidConfigHash(projectRoot: string): string | null {
  assertModelTransactionPaths(projectRoot, [androidAppConfigPath]);
  const path = join(projectRoot, androidAppConfigPath);
  const info = statSync(path, {throwIfNoEntry: false});
  if (!info) return null;
  if (!info.isFile() || info.size > 8192) throw Error('Android 应用配置须为 8 KiB 以内的文件。');
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

/** Persist the explicit editor action through the same guarded, undoable text transaction as a source edit. */
export function saveAndroidSdkVersions(
  registry: Pick<StudioCommandRegistry, 'readText' | 'execute'>, app: AndroidApp,
  versions: AndroidSdkVersions, expectedHash: string | null,
) {
  if (!versions || ![versions.minSdk,versions.targetSdk,versions.compileSdk].every(Number.isInteger))
    throw Error('请完整选择最低、目标和编译 Android SDK。');
  const selected = resolveAndroidSdkVersions(versions);
  const previous = expectedHash === null ? null : registry.readText(androidAppConfigPath);
  if (previous && previous.hash !== expectedHash) throw Error('Android 应用配置已更新，请重新检查后再保存。');
  const document = previous ? JSON.parse(previous.source) : {version: 'android-app/1', ...app};
  const content = formatAuthoringJson({...document, ...selected}, previous?.source);
  if (Buffer.byteLength(content) > 8192) throw Error('Android 应用配置超过 8 KiB。');
  if (previous?.source === content) return;
  const edit = {path: androidAppConfigPath, content};
  if (previous) registry.execute('project.file.write', {...edit, baseHash: previous.hash});
  else registry.execute('project.file.create', edit);
}
