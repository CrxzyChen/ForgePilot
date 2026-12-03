import { randomUUID } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import type { SharedAssetRelease } from '../contracts/shared-assets.ts';
import { buildModelGeometry } from '../model/model-geometry.ts';
import { openSceneNativeSession } from '../workspace/scene-render-native-session.ts';
import { validateSharedAnimation } from './animation.ts';
import { digest, fail, hash, json, LIBRARY_LIMITS, safeRead } from './files.ts';

const PHASES = [0, 0.25, 0.5, 0.75] as const;
const IMAGE_LIMIT = 4 * 1024 * 1024;
const SCENE = 'scenes/shared-animation.game.json';

/** Derived source only. The same ordinary compiler and native /5 renderer own admission and skinning. */
export function prepareSharedAnimationPreview(
  release: SharedAssetRelease,
  files: ReadonlyMap<string, Buffer>,
  clipId?: string,
) {
  if (release.version !== 'shared-asset-release/5')
    fail('动画预览需要发布版本 /5。');
  const { source, skin, model, previewClip } = validateSharedAnimation(
    release.content,
    files,
  );
  const clip =
    clipId === undefined
      ? previewClip
      : source.clips.find((c) => c.id === clipId);
  if (!clip) fail('预览动作不在已发布的动画源中。');
  const materials = new Map(
    release.content.assets
      .filter((a) => a.kind === 'material')
      .map((a) => {
        const bytes = files.get(a.path);
        if (!bytes) fail('动画预览缺少材质源。');
        return [a.id, bytes.toString('utf8')] as const;
      }),
  );
  const geometry = buildModelGeometry(JSON.stringify(model), {
    materialSources: materials,
  });
  const bounds = geometry.bounds;
  if (!bounds) fail('动画预览没有有效模型边界。');
  const center = bounds.min.map((n, axis) => (n + bounds.max[axis]) / 2);
  const radius = Math.max(
    0.1,
    Math.hypot(...bounds.max.map((n, axis) => n - center[axis])),
  );
  const distance = radius * 3.2,
    far = distance + radius * 5;
  if (!Number.isFinite(far) || far > 1000) fail('动画预览模型超过相机范围。');
  const obj = (
    id: string,
    order: number,
    components: Array<{ type: string; data: unknown }>,
  ) => ({
    id,
    name: id,
    order,
    parentId: null,
    enabled: true,
    visible: true,
    locked: false,
    components: components.map((c, i) => ({
      id: `${id}/component-${i}`,
      enabled: true,
      ...c,
    })),
  });
  const transform = (
    x: number,
    y: number,
    z: number,
    sx = 1,
    sy = 1,
    sz = 1,
  ) => ({
    type: 'core:transform3d',
    data: {
      position: { x, y, z },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: sx, y: sy, z: sz },
    },
  });
  const base = {
    schemaVersion: '2.0.0-alpha.1',
    id: 'library-preview:scene',
    name: '动画素材预览',
    space: '3d',
    objects: [
      obj('library-preview:model', 0, [
        transform(0, 0, 0),
        {
          type: 'render:mesh3d',
          data: { primitive: 'cube', mesh: skin.meshResourceId, material: '' },
        },
        {
          type: 'animation:clock',
          data: {
            schemaVersion: '1.0.0',
            instanceId: 'animation-instance:library-preview',
            animationId: source.animationId,
            clipId: clip.id,
            simulationTicksPerSecond: 60,
            anchorTick: 0,
            positionTick: 0,
            speedNumerator: 1,
            speedDenominator: 1,
            playing: false,
            loop: true,
          },
        },
      ]),
      obj('library-preview:camera', 1, [
        transform(center[0], center[1], center[2] + distance),
        {
          type: 'render:camera3d',
          data: {
            fieldOfView: 50,
            primary: true,
            near: Math.max(0.01, radius / 100),
            far,
            clearColor: '#111922',
            projection: 'perspective',
            orthographicHeight: radius * 3,
          },
        },
      ]),
      obj('library-preview:sun', 2, [
        {
          type: 'render:directional-light',
          data: {
            color: '#fff3df',
            intensity: 1.1,
            ambientIntensity: 0.28,
            direction: { x: -1, y: -2, z: -1 },
            shadowEnabled: true,
          },
        },
      ]),
      obj('library-preview:floor', 3, [
        transform(
          center[0],
          bounds.min[1] - radius * 0.025,
          center[2],
          radius * 3,
          radius * 0.025,
          radius * 3,
        ),
        {
          type: 'render:mesh3d',
          data: { primitive: 'cube', mesh: '', material: '' },
        },
      ]),
    ],
  };
  const packageData = release.content.animation!;
  const generated = new Map<string, Buffer>([
    [
      'capabilities/components.json',
      json({ schemaVersion: '2.0.0-alpha.1', components: [] }),
    ],
    [
      'scripts/runtime.json',
      json({
        version: 'game-project/9',
        scene: SCENE,
        registry: 'capabilities/components.json',
        builtin_components: [
          'core:transform3d',
          'render:mesh3d',
          'render:camera3d',
          'render:directional-light',
        ],
        modules: [],
        systems: [],
        seed: 0,
        input_actions: {},
        prefabs: [],
        rendering: { version: 'native-scene-render/1' },
        resource_catalog: 'resources/catalog.json',
        animation: {
          version: 'native-scene-animation/2',
          source: 'animations/library-preview.clocks.json',
          skins: 'animations/library-preview.skins.json',
        },
      }),
    ],
    [
      'resources/catalog.json',
      json({
        version: 'native-resource-catalog/3',
        resources: release.content.assets
          .filter((a) => a.kind === 'mesh' || a.kind === 'image')
          .map((a) => ({
            id: a.id,
            kind: a.kind,
            projectPath: a.path,
            sourceHash: a.sha256,
          })),
      }),
    ],
    [
      'animations/library-preview.clocks.json',
      json({
        version: 'native-animation-clocks/1',
        catalog: [
          {
            id: source.animationId,
            ticks_per_second: source.ticksPerSecond,
            clips: source.clips.map((c) => ({
              id: c.id,
              duration_ticks: c.durationTicks,
            })),
          },
        ],
        bindings: [
          {
            id: 'animation-instance:library-preview',
            key: {
              object: 'library-preview:model',
              component: 'library-preview:model/component-2',
            },
            animation: source.animationId,
          },
        ],
      }),
    ],
    [
      'animations/library-preview.skins.json',
      json({
        version: 'native-animation-skins/1',
        bindings: [
          {
            object: 'library-preview:model',
            component: 'library-preview:skin',
            instance: 'animation-instance:library-preview',
            sourcePath: packageData.sourcePath,
            sourceHash: packageData.sourceHash,
            skinId: skin.id,
          },
        ],
      }),
    ],
  ]);
  return {
    generated,
    path: SCENE,
    source,
    skin,
    clip,
    phases: PHASES.map((fraction, index) => {
      const scene = structuredClone(base),
        positionTick = clip.durationTicks * fraction;
      (
        scene.objects[0].components[2].data as { positionTick: number }
      ).positionTick = positionTick;
      return { index, positionTick, bytes: json(scene) };
    }),
  };
}

/** Executes only in the existing bounded preview worker, never on the Studio window thread. */
export async function previewSharedAnimation(
  root: string,
  release: SharedAssetRelease,
  executable: string,
  signal: AbortSignal | undefined,
  releaseHash: string | undefined,
  options: { clipId?: string } = {},
) {
  digest(releaseHash);
  const check = () => {
    if (signal?.aborted)
      fail('动画预览已取消。', 'ASSET_ANIMATION_PREVIEW_CANCELLED');
  };
  check();
  const files = new Map<string, Buffer>();
  let total = 0;
  if (release.content.files.length > LIBRARY_LIMITS.files)
    fail('动画预览文件数超过预算。');
  for (const file of release.content.files) {
    check();
    total += file.bytes;
    if (
      !Number.isSafeInteger(total) ||
      total > LIBRARY_LIMITS.bytes ||
      files.has(file.path)
    )
      fail('动画预览依赖预算或身份无效。');
    const bytes = safeRead(root, 'blobs/sha256/' + file.sha256, file.bytes);
    if (bytes.length !== file.bytes || hash(bytes) !== file.sha256)
      fail('动画预览依赖摘要不符：' + file.path);
    files.set(file.path, bytes);
  }
  const prepared = prepareSharedAnimationPreview(
    release,
    files,
    options.clipId,
  );
  check();
  const scratch = mkdtempSync(join(tmpdir(), 'aigame-library-animation-'));
  const owned = realpathSync(scratch),
    parent = realpathSync(tmpdir());
  const lifetime = signal ?? new AbortController().signal;
  const within = (path: string) => {
    const target = join(owned, path),
      r = relative(owned, target);
    if (
      isAbsolute(r) ||
      r === '..' ||
      r.startsWith('..' + sep) ||
      /[\\:]/u.test(path) ||
      path.split('/').some((p) => !p || p === '.' || p === '..')
    )
      fail('动画预览依赖路径无效。');
    return target;
  };
  const write = (path: string, bytes: Buffer) => {
    const target = within(path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, bytes, { flag: 'wx' });
  };
  const removeOwnedScratch = () => {
    if (
      realpathSync(scratch) !== owned ||
      dirname(owned) !== parent ||
      !owned.split(sep).at(-1)?.startsWith('aigame-library-animation-')
    )
      fail(
        '动画预览清理目录身份不符。',
        'ASSET_ANIMATION_PREVIEW_CLEANUP_OWNER',
      );
    rmSync(owned, { recursive: true, force: true });
  };
  try {
    for (const [path, bytes] of files) {
      check();
      write(path, bytes);
    }
    for (const [path, bytes] of prepared.generated) {
      check();
      write(path, bytes);
    }
    const samples: Array<{
      index: number;
      positionTick: number;
      width: 960;
      height: 540;
      sourceHash: string;
      stateHash: string;
      dataUrl: string;
    }> = [];
    let imageBytes = 0;
    for (const phase of prepared.phases) {
      check();
      // The source phase is owned scratch, never the user's project or immutable library.
      const target = within(prepared.path);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, phase.bytes);
      const outputDirectory = join(owned, 'frames-' + phase.index);
      mkdirSync(outputDirectory);
      const session = await openSceneNativeSession(
        {
          kind: 'scene-render-preview',
          requestId: randomUUID(),
          projectRoot: owned,
          inspectorExecutable: executable,
          outputDirectory,
          path: prepared.path,
          expectedSourceHash: hash(phase.bytes),
        },
        lifetime,
      );
      try {
        check();
        const image = session.initial;
        const size = Buffer.byteLength(
          image.dataUrl.slice('data:image/png;base64,'.length),
          'base64',
        );
        imageBytes += size;
        if (size > IMAGE_LIMIT || imageBytes > 4 * IMAGE_LIMIT)
          fail('动画预览图片超过预算。');
        samples.push({
          index: phase.index,
          positionTick: phase.positionTick,
          width: image.width,
          height: image.height,
          sourceHash: image.snapshotHash,
          stateHash: image.stateHash,
          dataUrl: image.dataUrl,
        });
      } finally {
        await session.close();
      }
    }
    check();
    return {
      kind: 'animation' as const,
      name: release.name,
      identity: {
        libraryId: release.libraryId,
        assetId: release.assetId,
        revision: release.revision,
        releaseHash,
        resourceId: prepared.source.animationId,
        sourceHash: release.content.animation!.sourceHash,
        skinId: prepared.skin.id,
        meshResourceId: prepared.skin.meshResourceId,
        clipId: prepared.clip.id,
      },
      ticksPerSecond: prepared.source.ticksPerSecond,
      clips: prepared.source.clips.map((c) => ({
        id: c.id,
        durationTicks: c.durationTicks,
      })),
      samples,
    };
  } finally {
    // Only the exact directory created above, after every native session has retired.
    removeOwnedScratch();
  }
}
