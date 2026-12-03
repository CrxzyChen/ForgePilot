import type { LibrarySourceMetadata } from '../contracts/library-operations.ts';
import type { EnvironmentPreset } from '../contracts/environment-preset.ts';
import { randomUUID } from 'node:crypto';
import { parseEnvironmentPreset } from '../environment/preset.ts';
import type {
  SharedAssetRelease,
  SharedAssetContent,
} from '../contracts/shared-assets.ts';

import { SharedAssetStore } from './store.ts';
import { fail, hash, json, safeRead } from './files.ts';

export function draftEnvironment(
  store: SharedAssetStore,
  input: { metadata: LibrarySourceMetadata; preset: EnvironmentPreset },
) {
  if (!input?.metadata || !input.preset) fail('缺少环境预设或素材信息。');
  const preset = parseEnvironmentPreset(input.preset);
  if (input.metadata.assetId) {
    const head = store.revisions(input.metadata.assetId)[0];
    if (!head || head.kind !== 'environment')
      fail('环境预设不能替换其他素材类型。');
    preset.presetId = store.read(
      head.assetId,
      head.revision,
      head.releaseHash,
    ).release.content.resourceId;
  } else preset.presetId = 'environment:' + randomUUID();
  preset.name = input.metadata.name;
  parseEnvironmentPreset(preset);
  const bytes = json(preset),
    path = 'assets/environments/' + hash(preset.presetId) + '.environment.json';
  const content: SharedAssetContent = {
    kind: 'environment',
    resourceId: preset.presetId,
    assets: [],
    files: [{ path, bytes: bytes.length, sha256: hash(bytes) }],
    sourceProject: null,
    sourceGuards: [],
    payloadBytes: bytes.length,
    provenance: [
      {
        type: 'environment-parameters',
        contract: preset.version,
        owner: 'library',
        runtime: 'native-day-night/1; native-weather/1; native-night-light/1',
      },
    ],
  };
  return store.draft(
    { content, files: new Map([[path, bytes]]) },
    input.metadata,
  );
}
export function readEnvironmentRelease(
  root: string,
  release: SharedAssetRelease,
) {
  if (
    release.content.kind !== 'environment' ||
    release.content.files.length !== 1
  )
    fail('不是环境预设。');
  const file = release.content.files[0],
    bytes = safeRead(root, 'blobs/sha256/' + file.sha256, 16384);
  if (hash(bytes) !== file.sha256 || bytes.length !== file.bytes)
    fail('环境预设内容损坏。');
  const preset = parseEnvironmentPreset(JSON.parse(bytes.toString('utf8')));
  if (preset.presetId !== release.content.resourceId)
    fail('环境预设身份不符。');
  return preset;
}
