import { spawn } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SharedAssetRelease } from '../contracts/shared-assets.ts';
import type { EffectSource, EffectVec3 } from '../contracts/effect-source.ts';
import type {
  SceneDocument,
  SceneObjectDocument,
} from '../contracts/scene-documents.ts';
import { validateSharedEffect } from './effect.ts';
import { assembleEffectApplication } from '../effects/effect-application.ts';
import { buildModelGeometry } from '../model/model-geometry.ts';
import { compileNativePlayerPackage } from '../compiler/native-player-package.ts';
import { validatePlayerPresentation } from '../presentation/player-preflight.ts';
import { measureParticleScale } from '../presentation/particle-scale.ts';
import { digest, fail, hash, json, LIBRARY_LIMITS, safeRead } from './files.ts';

const SCENE = 'scenes/shared-effect.game.json';
const IMAGE_LIMIT = 4 * 1024 * 1024;
const zero = () => ({ x: 0, y: 0, z: 0 });
type Bounds = { min: [number, number, number]; max: [number, number, number] };
/** Preview-owned receivers, never effect bindings or published resource files.
 * A cube's +Z face receives the unchanged light and faces the fixed +Z camera. */
function lightReceivers(source: EffectSource) {
  return source.lights.map((cue, index) => {
    const size = Math.max(0.02, Math.min(cue.light.radius, 4)),
      thickness = Math.max(0.01, size * 0.02),
      gap = Math.min(cue.light.radius / 4, 1);
    // The geometry floor prevents a newly singular preview transform for tiny
    // valid light radii. It does not enlarge the light's actual influence.
    const position = {
      x: cue.offset.x,
      y: cue.offset.y,
      z: cue.offset.z - gap - thickness / 2,
    };
    const scale = { x: size, y: size, z: thickness };
    return {
      id: `effect-preview:light-receiver-${index}`,
      position,
      scale,
      bounds: {
        min: [
          position.x - size / 2,
          position.y - size / 2,
          position.z - thickness / 2,
        ],
        max: [
          position.x + size / 2,
          position.y + size / 2,
          position.z + thickness / 2,
        ],
      } satisfies Bounds,
    };
  });
}
const curve = (v: EffectVec3, phase: number) =>
  phase < 0.5
    ? v.x + (v.y - v.x) * phase * 2
    : v.y + (v.z - v.y) * (phase - 0.5) * 2;

/** Camera-only bounds for the requested authoritative snapshots. This mirrors
 * burst/4–6 time/scale, never edits particles or evaluates the random stream.
 * Sub-1/4096 aggregate opacity may be ignored for framing only, including the
 * nonzero last-Tick /6 tail; native still renders that original snapshot. */
export function sharedEffectPreviewFrame(
  source: EffectSource,
  models: ReadonlyMap<string, Bounds>,
) {
  // Keep the authored trigger origin in the common frame as a spatial reference.
  const min = [0, 0, 0],
    max = [0, 0, 0];
  let framedSamples = 0,
    framedParticles = 0,
    subpixelTailSamples = 0;
  for (const layer of source.layers) {
    const b = layer.burst,
      bounds = models.get(layer.meshResourceId);
    if (!bounds) fail('效果预览模型没有有效边界。');
    const corners = [0, 1].flatMap((x) =>
      [0, 1].flatMap((y) =>
        [0, 1].map((z) => [
          x ? bounds.max[0] : bounds.min[0],
          y ? bounds.max[1] : bounds.min[1],
          z ? bounds.max[2] : bounds.min[2],
        ]),
      ),
    );
    const angles = [layer.rotation.x, layer.rotation.y, layer.rotation.z].map(
      (v) => (v * Math.PI) / 180,
    );
    const [sx, sy, sz] = angles.map(Math.sin),
      [cx, cy, cz] = angles.map(Math.cos);
    const rotate = ([x, y, z]: number[]) => [
      cz * cy * x + (cz * sy * sx - sz * cx) * y + (cz * sy * cx + sz * sx) * z,
      sz * cy * x + (sz * sy * sx + cz * cx) * y + (sz * sy * cx - cz * sx) * z,
      -sy * x + cy * sx * y + cy * cx * z,
    ];
    const matrix = [
      ...rotate([layer.scale.x, 0, 0]),
      0,
      ...rotate([0, layer.scale.y, 0]),
      0,
      ...rotate([0, 0, layer.scale.z]),
      0,
      layer.offset.x,
      layer.offset.y + 0.035,
      layer.offset.z,
      1,
    ];
    const measured = measureParticleScale({
      bounds,
      worldMatrix: matrix,
      burst: b,
      medium: layer.medium,
      metersPerUnit: 1,
    });
    for (const tick of source.preview.sampleTicks) {
      // The first callback is Tick0; the recipe publishes startTick=delay+1.
      const age = tick - layer.delayTicks - 1;
      if (age < 0 || age >= b.durationTicks) continue;
      const phase = age / b.durationTicks,
        seconds = age / 60;
      const peak = Math.min(9 / b.durationTicks, 0.1);
      const u = phase < peak ? phase / peak : (1 - phase) / (1 - peak);
      const alpha =
        b.version === 'native-burst3d/6'
          ? b.alphaCurve.y * u * u * (3 - 2 * u)
          : curve(b.alphaCurve, phase);
      // Density can increase smoke opacity; count bounds overlap conservatively.
      // Mesh materials may be opaque even at zero instance alpha.
      if (
        b.surface !== 'mesh' &&
        alpha * b.count * Math.max(1, layer.medium?.density ?? 1) <= 1 / 4096
      ) {
        subpixelTailSamples++;
        continue;
      }
      const split = Math.min(30 / b.durationTicks, 0.25);
      const scaleU =
        phase < split ? phase / split : (phase - split) / (1 - split);
      const a = phase < split ? b.scaleCurve.x : b.scaleCurve.y;
      const scale =
        b.version === 'native-burst3d/6'
          ? a +
            ((phase < split ? b.scaleCurve.y : b.scaleCurve.z) - a) *
              (1 - (1 - scaleU) ** 3)
          : curve(b.scaleCurve, phase);
      const angle = b.rotation + b.angularVelocity * seconds,
        cos = Math.cos(angle),
        sin = Math.sin(angle);
      // Radius encloses every model corner after local spin and nonuniform scale,
      // independent of camera-facing/mesh orientation. The existing authoring
      // helper supplies transform-aware velocity and detached world gravity.
      const radius =
        Math.max(
          ...corners.map(([x, y, z]) =>
            Math.hypot(
              (x * cos - y * sin) * layer.scale.x,
              (x * sin + y * cos) * layer.scale.y,
              z * layer.scale.z,
            ),
          ),
        ) * scale;
      const center = [
        layer.offset.x,
        layer.offset.y + 0.035,
        layer.offset.z,
      ].map(
        (p, axis) =>
          p +
          measured.velocityWorldUnitsPerSecond[axis] * seconds +
          (measured.gravityWorldUnitsPerSecondSquared[axis] *
            seconds *
            seconds) /
            2,
      );
      for (let axis = 0; axis < 3; axis++) {
        // Each independent jitter coordinate lies in [-spread,+spread]. Keep
        // the entire transformed range instead of duplicating native RNG.
        const spread =
          (Math.abs(matrix[axis]) +
            Math.abs(matrix[axis + 4]) +
            Math.abs(matrix[axis + 8])) *
          b.spread *
          seconds;
        min[axis] = Math.min(min[axis], center[axis] - radius - spread);
        max[axis] = Math.max(max[axis], center[axis] + radius + spread);
      }
      framedParticles += b.count;
      framedSamples++;
    }
  }
  if (!framedParticles) {
    min.fill(-1);
    max.fill(1);
  }
  for (const receiver of lightReceivers(source)) {
    for (let axis = 0; axis < 3; axis++) {
      min[axis] = Math.min(min[axis], receiver.bounds.min[axis]);
      max[axis] = Math.max(max[axis], receiver.bounds.max[axis]);
    }
  }
  const center = min.map((v, i) => (v + max[i]) / 2),
    half = min.map((v, i) => (max[i] - v) / 2);
  const tangent = Math.tan((25 * Math.PI) / 180);
  // Fit the nearest AABB face with 12% margin and retain one fixed camera for
  // the entire sample group. This also covers f32 simulation rounding.
  const distance =
    half[2] +
    Math.max(half[1] / tangent, half[0] / ((tangent * 960) / 540), 0.5) * 1.12;
  const far = distance + half[2] + Math.max(1, Math.max(...half) * 0.12);
  if (!Number.isFinite(far) || far > 1000)
    fail('效果预览范围超过现有相机上限。');
  return {
    position: { x: center[0], y: center[1], z: center[2] + distance },
    near: 0.01,
    far,
    orthographicHeight: Math.max(2, half[1] * 2.24),
    bounds: { min, max },
    framedSamples,
    framedParticles,
    subpixelTailSamples,
  };
}

/** Private authored preview, using the same application assembly and guest recipe.
 * No image, runtime stepping, filesystem mutation or invented burst history here. */
export function prepareSharedEffectPreview(
  release: SharedAssetRelease,
  files: ReadonlyMap<string, Buffer>,
  recipe: Buffer,
) {
  if (release.version !== 'shared-asset-release/6')
    fail('效果预览需要精确发布版本 /6。');
  if (!recipe.length || recipe.length > 256 * 1024)
    fail('效果 recipe 超过已安装源预算。');
  const { source } = validateSharedEffect(release.content, files);
  const sourceHash = release.content.effect!.sourceHash;
  const assembly = assembleEffectApplication(source, sourceHash, {
    instanceId: 'effect-preview:instance',
    slots: Object.fromEntries(
      [...source.layers, ...source.audio, ...source.lights].map((c) => [
        c.id,
        1,
      ]),
    ),
    busId: source.audio.length ? 'bus:master' : null,
  });
  const materials = new Map(
    release.content.assets
      .filter((a) => a.kind === 'material')
      .map((a) => [a.id, files.get(a.path)!.toString('utf8')]),
  );
  const modelBounds = new Map<string, Bounds>();
  for (const layer of source.layers) {
    if (!modelBounds.has(layer.meshResourceId)) {
      const asset = release.content.assets.find(
        (a) => a.id === layer.meshResourceId,
      )!;
      const modelPath = asset.source!.path as string;
      const bounds = buildModelGeometry(
        files.get(modelPath)!.toString('utf8'),
        { materialSources: materials },
      ).bounds;
      if (!bounds) fail('效果预览模型没有有效边界。');
      modelBounds.set(layer.meshResourceId, bounds);
    }
  }
  const framing = sharedEffectPreviewFrame(source, modelBounds);
  const object = (
    id: string,
    components: { type: string; data: Record<string, unknown> }[],
  ): SceneObjectDocument => ({
    id,
    name: id,
    enabled: true,
    visible: true,
    locked: false,
    parentId: null,
    order: 0,
    components: components.map((c, i) => ({
      id: id + '/c' + i,
      enabled: true,
      ...c,
    })),
  });
  const transform = (position = zero()) => ({
    type: 'core:transform3d',
    data: { position, rotation: zero(), scale: { x: 1, y: 1, z: 1 } },
  });
  const scene: SceneDocument = {
    schemaVersion: '2.0.0-alpha.1',
    id: 'effect-preview:scene',
    name: '复合效果预览',
    space: '3d',
    objects: [
      ...assembly.objects,
      object('effect-preview:camera', [
        transform(framing.position),
        {
          type: 'render:camera3d',
          data: {
            fieldOfView: 50,
            primary: true,
            near: framing.near,
            far: framing.far,
            clearColor: '#111922',
            projection: 'perspective',
            orthographicHeight: framing.orthographicHeight,
          },
        },
      ]),
      object('effect-preview:sun', [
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
      object('effect-preview:state', [
        { type: 'effect-preview:state', data: { value: '' } },
      ]),
    ],
  };
  for (const receiver of lightReceivers(source)) {
    scene.objects.push(
      object(receiver.id, [
        {
          type: 'core:transform3d',
          data: {
            position: receiver.position,
            rotation: zero(),
            scale: receiver.scale,
          },
        },
        {
          type: 'render:mesh3d',
          data: { primitive: 'cube', mesh: '', material: '' },
        },
        {
          type: 'render:material',
          data: {
            color: '#808080',
            roughness: 0.9,
            texture: '',
            mode: 'pbr',
            alpha: 'opaque',
            cutoff: 0.5,
            metallic: 0,
            doubleSided: false,
            normalTexture: '',
            metallicRoughnessTexture: '',
          },
        },
      ]),
    );
  }
  if (source.audio.length)
    scene.objects.push(
      object('effect-preview:audio', [
        {
          type: 'audio:bus',
          data: {
            schemaVersion: 'native-audio-bus/1',
            busId: 'bus:master',
            volume: 1,
            muted: false,
          },
        },
        {
          type: 'audio:listener',
          data: { schemaVersion: 'native-audio-listener/1', position: zero() },
        },
      ]),
    );
  const recipePath = 'scripts/engine/composite-effect.ts',
    modulePath = 'scripts/effect-preview.ts';
  const guestModule =
    "import type { GameContext, Json } from '@aigame/sdk';\n" +
    "import { prepareEffect, effectState, triggerEffect, advanceEffect, type EffectDefinition, type EffectBindings, type EffectState } from './engine/composite-effect.ts';\n" +
    'const source: EffectDefinition = ' +
    JSON.stringify(source) +
    ';\n' +
    'const binding: EffectBindings = ' +
    JSON.stringify(assembly.binding) +
    ';\n' +
    'const prepared = prepareEffect(' +
    JSON.stringify(sourceHash) +
    ', source, binding);\n' +
    "export const tick = { onFixedUpdate(c: GameContext) { const raw=c.readField('effect-preview:state','effect-preview:state/c0','/value');\n" +
    "const state: EffectState = raw === '' ? effectState(prepared) : JSON.parse(String(raw));\n" +
    'if (state.sequence === 0) triggerEffect(c,state,prepared,{position:{x:0,y:0,z:0},normal:{x:0,y:1,z:0}}); else advanceEffect(c,state,prepared);\n' +
    "c.writeField('effect-preview:state','effect-preview:state/c0','/value',JSON.stringify(state) as Json); } };\n";
  const generated = new Map<string, Buffer>([
    [SCENE, json(scene)],
    [recipePath, recipe],
    [modulePath, Buffer.from(guestModule)],
    ['settings/project.json', json({ tickRate: 60 })],
    ['input/actions.json', json({ actions: [] })],
    [
      'project.aigame.json',
      json({
        schemaVersion: '1.0.0',
        id: 'effect-preview:project',
        name: release.name,
        engine: { version: '0.4.0-preview.1', projectFormat: '1.0.0' },
        entry: { scene: SCENE },
        templates: [],
        targets: ['windows-x86_64'],
        defaultTarget: 'windows-x86_64',
        capabilities: ['3d'],
        paths: {
          assets: 'assets',
          scenes: 'scenes',
          tests: 'tests',
          replays: 'replays',
        },
      }),
    ],
    [
      'capabilities/components.json',
      json({
        schemaVersion: '2.0.0-alpha.1',
        components: [
          {
            type: 'effect-preview:state',
            label: 'Preview state',
            fields: [{ name: 'value', type: 'string', default: '' }],
          },
        ],
      }),
    ],
    [
      'resources/catalog.json',
      json({
        version: 'native-resource-catalog/5',
        resources: release.content.assets
          // Published GLB owns its PBR images. The original image/model source
          // closure is still validated and copied, not admitted as sprite rows.
          .filter((a) => a.kind === 'mesh' || a.kind === 'audio')
          .map((a) => ({
            id: a.id,
            kind: a.kind,
            sourceHash: a.sha256,
            projectPath: a.path,
          })),
      }),
    ],
    [
      'scripts/runtime.json',
      json({
        version: 'game-project/10',
        scene: SCENE,
        registry: 'capabilities/components.json',
        builtin_components: [
          ...new Set([
            ...assembly.builtinComponents.filter(
              (t) => !t.startsWith('audio:'),
            ),
            'core:transform3d',
            'render:camera3d',
            'render:directional-light',
            ...(source.lights.length
              ? ['render:mesh3d', 'render:material']
              : []),
          ]),
        ],
        rendering: { version: 'native-scene-render/1' },
        resource_catalog: 'resources/catalog.json',
        seed: 0,
        input_actions: {},
        prefabs: [],
        modules: [
          { id: 'engine:composite-effect', source: recipePath },
          { id: 'effect-preview:module', source: modulePath },
        ],
        systems: [
          {
            id: 'effect-preview:system',
            module: 'effect-preview:module',
            export: 'tick',
            writable: [
              ...assembly.writable,
              {
                object: 'effect-preview:state',
                component: 'effect-preview:state/c0',
              },
            ],
            object_namespace: null,
          },
        ],
        ...(source.audio.length
          ? {
              audio: {
                version: 'native-scene-audio/2',
                source: 'scripts/audio.json',
              },
            }
          : {}),
      }),
    ],
  ]);
  if (source.audio.length)
    generated.set(
      'scripts/audio.json',
      json({
        version: 'native-audio-bindings/2',
        buses: [
          {
            id: 'bus:master',
            key: {
              object: 'effect-preview:audio',
              component: 'effect-preview:audio/c0',
            },
          },
        ],
        listener: {
          object: 'effect-preview:audio',
          component: 'effect-preview:audio/c1',
        },
        voices: assembly.voices,
      }),
    );
  return {
    generated,
    path: SCENE,
    source,
    sourceHash,
    binding: assembly.binding,
    recipeHash: hash(recipe),
    sampleTicks: [...source.preview.sampleTicks],
    framing,
  };
}

/** Runs in the existing 60-second worker. Each sample replays from Tick zero;
 * native ordered projection owns its independent captured burst history. */
export async function previewSharedEffect(
  root: string,
  release: SharedAssetRelease,
  executable: string,
  signal: AbortSignal | undefined,
  releaseHash: string | undefined,
  options: { effectRecipePath?: string } = {},
) {
  digest(releaseHash);
  const deadline = performance.now() + 60000;
  const check = () => {
    if (signal?.aborted)
      fail('效果预览已取消。', 'ASSET_EFFECT_PREVIEW_CANCELLED');
    if (performance.now() >= deadline)
      fail('效果预览超过 60 秒。', 'ASSET_EFFECT_PREVIEW_TIMEOUT');
  };
  check();
  let total = 0;
  const files = new Map<string, Buffer>();
  if (release.content.files.length > LIBRARY_LIMITS.files)
    fail('效果预览文件数超过预算。');
  for (const file of release.content.files) {
    check();
    digest(file.sha256);
    total += file.bytes;
    if (
      !Number.isSafeInteger(total) ||
      total > LIBRARY_LIMITS.bytes ||
      files.has(file.path)
    )
      fail('效果预览闭包超过预算或重复。');
    const bytes = safeRead(root, 'blobs/sha256/' + file.sha256, file.bytes);
    if (bytes.length !== file.bytes || hash(bytes) !== file.sha256)
      fail('效果预览依赖摘要不符。');
    files.set(file.path, bytes);
  }
  const recipePath =
    options.effectRecipePath ??
    fileURLToPath(
      new URL(
        '../../sdk/game-sdk/recipes/composite-effect.ts',
        import.meta.url,
      ),
    );
  if (!statSync(recipePath).isFile() || statSync(recipePath).size > 256 * 1024)
    fail('效果 recipe 源无效。');
  const prepared = prepareSharedEffectPreview(
    release,
    files,
    readFileSync(recipePath),
  );
  check();
  const scratch = mkdtempSync(join(tmpdir(), 'aigame-library-effect-')),
    owned = realpathSync(scratch),
    parent = realpathSync(tmpdir());
  const write = (path: string, bytes: Buffer) => {
    const target = join(owned, path),
      r = relative(owned, target);
    if (
      isAbsolute(r) ||
      r === '..' ||
      r.startsWith('..' + sep) ||
      /[\\:]/u.test(path) ||
      path.split('/').some((p) => !p || p === '.' || p === '..')
    )
      fail('效果预览依赖路径无效。');
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, bytes, { flag: 'wx' });
    return target;
  };
  const run = async (args: string[]) => {
    check();
    await new Promise<void>((resolve, reject) => {
      const env = { ...process.env };
      for (const key of [
        'AI_GAME_RESTORE_PROFILE',
        'AI_GAME_PLAYER_RENDER_TIMELINE',
        'AI_GAME_PLAYER_WORKER_PROFILE',
        'AIGAME_NATIVE_INPUT_REPLAY',
        'AI_GAME_PLAYER_GPU_PROFILE',
      ])
        delete env[key];
      const child = spawn(executable, args, {
        cwd: owned,
        env,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let problem: Error | undefined,
        bytes = 0,
        stderr = '';
      const stop = (e: Error) => {
        problem ??= e;
        child.kill();
      };
      const abort = () => stop(new Error('ASSET_EFFECT_PREVIEW_CANCELLED'));
      const timer = setTimeout(
        () => stop(new Error('ASSET_EFFECT_PREVIEW_TIMEOUT')),
        Math.max(1, deadline - performance.now()),
      );
      signal?.addEventListener('abort', abort, { once: true });
      if (signal?.aborted) abort();
      const collect = (chunk: Buffer, error: boolean) => {
        bytes += chunk.length;
        if (bytes > 1024 * 1024)
          stop(new Error('ASSET_EFFECT_PREVIEW_OUTPUT_LIMIT'));
        else if (error) stderr += chunk.toString('utf8');
      };
      child.stdout.on('data', (chunk: Buffer) => collect(chunk, false));
      child.stderr.on('data', (chunk: Buffer) => collect(chunk, true));
      child.once('error', (e) => {
        problem ??= e;
      });
      child.once('close', (code) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
        if (problem || code !== 0)
          reject(
            problem ??
              new Error(
                'ASSET_EFFECT_PREVIEW_NATIVE_FAILED: ' + code + ' ' + stderr,
              ),
          );
        else resolve();
      });
    });
    check();
  };
  try {
    for (const [path, bytes] of [...files, ...prepared.generated]) {
      check();
      write(path, bytes);
    }
    const compiled = compileNativePlayerPackage(
      owned,
      { id: 'effect-preview:project', name: release.name, version: '1' },
      prepared.path,
      '0.4.0-preview.1',
      validatePlayerPresentation,
      { imageInspectorExecutable: executable },
    );
    check();
    const packagePath = write(
      'effect-preview.player.json',
      Buffer.from(JSON.stringify(compiled.payload) + '\n'),
    );
    const samples: {
      index: number;
      tick: number;
      width: 960;
      height: 540;
      snapshotHash: string;
      observationHash: string;
      burstEmissionCount: number;
      dataUrl: string;
    }[] = [];
    let imageBytes = 0;
    for (const [index, tick] of prepared.sampleTicks.entries()) {
      const request = write(
        'request-' + index + '.json',
        json({ ticks: tick, inputs: [] }),
      );
      const observationPath = join(owned, 'observation-' + index + '.json');
      await run([
        '--package',
        packagePath,
        '--asset-root',
        owned,
        '--observe-runtime',
        observationPath,
        '--request',
        request,
      ]);
      const observationBytes = safeRead(
          owned,
          'observation-' + index + '.json',
          64 * 1024 * 1024,
        ),
        observation = JSON.parse(observationBytes.toString('utf8'));
      const snapshot = observation.renderSnapshot;
      if (
        observation.status !== 'completed' ||
        observation.backend !== 'game-runtime' ||
        observation.tick !== tick ||
        snapshot?.tick !== tick ||
        !Array.isArray(snapshot.payload?.drawables)
      )
        fail('原生效果观察没有完成所请求的真实 Tick。');
      let burstEmissionCount = 0;
      for (const draw of snapshot.payload.drawables)
        if (draw.burst?.detachOnTrigger) {
          if (!Array.isArray(draw.burstEmissions))
            fail('原生效果观察缺少独立粒子发射历史。');
          burstEmissionCount += draw.burstEmissions.length;
        }
      const snapshotBytes = Buffer.from(JSON.stringify(snapshot) + '\n'),
        snapshotPath = write('snapshot-' + index + '.json', snapshotBytes);
      const output = join(owned, 'sample-' + index + '.png');
      await run([
        '--render-snapshot',
        snapshotPath,
        '--package',
        packagePath,
        '--asset-root',
        owned,
        '--output',
        output,
        '--width',
        '960',
        '--height',
        '540',
      ]);
      const png = safeRead(owned, 'sample-' + index + '.png', IMAGE_LIMIT);
      imageBytes += png.length;
      if (
        imageBytes > 4 * IMAGE_LIMIT ||
        png.length < 24 ||
        !png
          .subarray(0, 8)
          .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
        png.readUInt32BE(16) !== 960 ||
        png.readUInt32BE(20) !== 540
      )
        fail('效果预览 PNG 无效或超过预算。');
      samples.push({
        index,
        tick,
        width: 960,
        height: 540,
        snapshotHash: hash(snapshotBytes),
        observationHash: hash(observationBytes),
        burstEmissionCount,
        dataUrl: 'data:image/png;base64,' + png.toString('base64'),
      });
    }
    check();
    return {
      kind: 'effect' as const,
      name: release.name,
      identity: {
        libraryId: release.libraryId,
        assetId: release.assetId,
        revision: release.revision,
        releaseHash,
        resourceId: prepared.source.effectId,
        sourceHash: prepared.sourceHash,
        bindingHash: prepared.binding.bindingHash,
        recipeHash: prepared.recipeHash,
      },
      ticksPerSecond: 60 as const,
      durationTicks: prepared.source.durationTicks,
      audio: {
        playback: 'NOT_PLAYED' as const,
        cueCount: prepared.source.audio.length,
      },
      samples,
    };
  } finally {
    if (
      realpathSync(scratch) !== owned ||
      dirname(owned) !== parent ||
      !owned.split(sep).at(-1)?.startsWith('aigame-library-effect-')
    )
      fail('效果预览清理目录身份不符。');
    rmSync(owned, { recursive: true, force: true });
  }
}
