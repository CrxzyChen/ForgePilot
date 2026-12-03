import type { ProjectEffects } from '../contracts/effect-application.ts';
import { readSharedAssetLock } from '../asset-library/project-install.ts';
import { hash, safeRead, fail } from '../asset-library/files.ts';
import { parseEffectSource } from '../resource-validation/effect-source.ts';
import { SHARED_EFFECT_SOURCE_LIMIT } from '../asset-library/effect.ts';
import { nativeAudioSelection } from '../compiler/native-audio.ts';
import { validNativeAudioBindingsV2 } from '../resource-validation/native-audio-v2.ts';
import type { NativeAudioBindingsV2 } from '../contracts/native-audio-v2.ts';

/** Small authoring selection only; application revalidates all bytes in its worker. */
export function projectEffects(root: string): ProjectEffects {
  const presets = readSharedAssetLock(root)
    .installations.filter((i) => i.kind === 'effect')
    .map((i) => {
      if (!i.effect) fail('效果安装缺少源描述。');
      const bytes = safeRead(
        root,
        i.effect.sourcePath,
        SHARED_EFFECT_SOURCE_LIMIT,
      );
      if (hash(bytes) !== i.effect.sourceHash)
        fail('效果源已有本地修改，请明确处理后再应用。');
      return {
        libraryId: i.libraryId,
        assetId: i.assetId,
        sourceHash: i.effect.sourceHash,
        source: parseEffectSource(bytes.toString('utf8')),
      };
    });
  if (!presets.length)
    return {
      presets,
      scene: null,
      systems: [] as string[],
      buses: [] as string[],
    };
  const runtime = JSON.parse(
    safeRead(root, 'scripts/runtime.json', 1024 * 1024).toString('utf8'),
  );
  if (
    typeof runtime.scene !== 'string' ||
    !runtime.scene.startsWith('scenes/') ||
    !Array.isArray(runtime.systems)
  )
    fail('运行场景或系统列表无效。');
  const bytes = safeRead(root, runtime.scene, 64 * 1024 * 1024),
    value = JSON.parse(bytes.toString('utf8'));
  const scene = ['3d', 'mixed'].includes(value.space)
    ? {
        path: runtime.scene as string,
        name: String(value.name),
        sourceHash: hash(bytes),
      }
    : null;
  const selection = nativeAudioSelection(runtime.audio, runtime.version);
  let buses: string[] = [];
  if (selection?.version === 'native-scene-audio/2') {
    const audio = JSON.parse(
      safeRead(root, selection.source).toString('utf8'),
    ) as NativeAudioBindingsV2;
    if (!validNativeAudioBindingsV2(audio)) fail('项目音频绑定无效。');
    buses = audio.buses.map((b) => b.id);
  }
  const systems = runtime.systems.map((s: { id?: unknown }) => {
    if (typeof s.id !== 'string') fail('项目系统身份无效。');
    return s.id;
  }) as string[];
  return { presets, scene, systems, buses };
}
