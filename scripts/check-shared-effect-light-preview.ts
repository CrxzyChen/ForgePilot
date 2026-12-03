import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { sharedEffectFixture } from './shared-effect-fixture.ts';
import { prepareSharedEffectPreview } from '../studio/asset-library/effect-preview.ts';
import { assembleEffectApplication } from '../studio/effects/effect-application.ts';
import { compileNativePlayerPackage } from '../studio/compiler/native-player-package.ts';
import { validatePlayerPresentation } from '../studio/presentation/player-preflight.ts';
import { hash, json } from '../studio/asset-library/files.ts';
import type { SharedAssetRelease } from '../studio/contracts/shared-assets.ts';
import type { SceneDocument } from '../studio/contracts/scene-documents.ts';

const out = resolve(
  process.argv[2] ?? `artifacts/effect-light-preview-${Date.now()}`,
);
assert(!existsSync(out));
mkdirSync(out, { recursive: true });
const baseline = process.argv[3] ? resolve(process.argv[3]) : null;
const recipe = readFileSync('sdk/game-sdk/recipes/composite-effect.ts');
const cases: { id: string; status: 'PASS' }[] = [];
function check(id: string, action: () => void) {
  action();
  cases.push({ id, status: 'PASS' });
  console.log('PASS', id);
}
function refresh(f: ReturnType<typeof sharedEffectFixture>) {
  f.files.set(f.sourcePath, json(f.source));
  f.refresh();
}
function release(
  f: ReturnType<typeof sharedEffectFixture>,
): SharedAssetRelease {
  return {
    version: 'shared-asset-release/6',
    libraryId: 'library:neutral',
    assetId: 'asset:effect',
    revision: 1,
    previousHash: null,
    name: 'Neutral',
    tags: [],
    note: '',
    createdAt: '2026-11-06T00:00:00Z',
    content: f.content,
  };
}
function prepare(f: ReturnType<typeof sharedEffectFixture>) {
  refresh(f);
  const prepared = prepareSharedEffectPreview(release(f), f.files, recipe);
  const scene: SceneDocument = JSON.parse(
    prepared.generated.get(prepared.path)!.toString(),
  );
  return { prepared, scene };
}
try {
  check(
    'bounded-neutral-receivers-face-original-lights-and-fit-fixed-camera',
    () => {
      const f = sharedEffectFixture();
      f.source.preview.sampleTicks = [0]; // The stage must be present before any visible emission.
      const original = f.source.lights[0];
      f.source.lights = [3, 12, 0.01, 100].map((radius, index) => ({
        ...structuredClone(original),
        id: `light:cue-${index}`,
        offset: { x: index * 5 - 7, y: index - 2, z: index * 2 },
        light: { ...original.light, radius },
      }));
      refresh(f);
      const bytes = new Map([...f.files].map(([p, b]) => [p, hash(b)]));
      const source = structuredClone(f.source);
      const { prepared, scene } = prepare(f);
      const receivers = scene.objects.filter((o) =>
        o.id.startsWith('effect-preview:light-receiver-'),
      );
      assert.equal(receivers.length, 4);
      assert.equal(prepared.binding.lights.length, 4);
      assert.deepEqual(prepared.source, source);
      for (const [p, h] of bytes) assert.equal(hash(f.files.get(p)!), h);
      const tangent = Math.tan((25 * Math.PI) / 180),
        camera = prepared.framing;
      receivers.forEach((row, index) => {
        const transform = row.components.find(
          (c) => c.type === 'core:transform3d',
        )!.data as {
          position: { x: number; y: number; z: number };
          rotation: { x: number; y: number; z: number };
          scale: { x: number; y: number; z: number };
        };
        const material = row.components.find(
          (c) => c.type === 'render:material',
        )!.data;
        const mesh = row.components.find(
          (c) => c.type === 'render:mesh3d',
        )!.data;
        assert.deepEqual(mesh, { primitive: 'cube', mesh: '', material: '' });
        assert.deepEqual(transform.rotation, { x: 0, y: 0, z: 0 });
        assert.equal(material.mode, 'pbr');
        assert.equal(material.metallic, 0);
        assert.equal(material.roughness, 0.9);
        assert.equal(material.color, '#808080');
        assert.equal(material.texture, '');
        assert.equal(material.normalTexture, '');
        assert.equal(material.metallicRoughnessTexture, '');
        const light = source.lights[index];
        const front = transform.position.z + transform.scale.z / 2;
        const distance = light.offset.z - front;
        assert(distance > 0 && distance < light.light.radius);
        assert.equal(transform.position.x, light.offset.x);
        assert.equal(transform.position.y, light.offset.y);
        assert(camera.position.z > front); // Cube +Z face sees both camera and light.
        for (const x of [-0.5, 0.5])
          for (const y of [-0.5, 0.5])
            for (const z of [-0.5, 0.5]) {
              const px = transform.position.x + x * transform.scale.x;
              const py = transform.position.y + y * transform.scale.y;
              const pz = transform.position.z + z * transform.scale.z;
              const depth = camera.position.z - pz;
              assert(depth > camera.near && depth < camera.far);
              assert(
                Math.abs(px - camera.position.x) <=
                  (depth * tangent * 960) / 540,
              );
              assert(Math.abs(py - camera.position.y) <= depth * tangent);
            }
        assert(!prepared.binding.lights.some((slot) => slot.object === row.id));
      });
      const application = assembleEffectApplication(
        source,
        prepared.sourceHash,
        {
          instanceId: 'effect:ordinary',
          busId: 'bus:master',
          slots: Object.fromEntries(
            [...source.layers, ...source.audio, ...source.lights].map((c) => [
              c.id,
              1,
            ]),
          ),
        },
      );
      assert.equal(
        application.objects.length,
        source.layers.length + source.audio.length + source.lights.length,
      );
      assert(
        !application.objects.some((o) => o.id.startsWith('effect-preview:')),
      );
      assert(
        !application.writable.some((w) =>
          w.object.startsWith('effect-preview:'),
        ),
      );
      assert.equal(
        [...f.files.keys()].filter((p) => p.includes('receiver')).length,
        0,
      );
      const root = join(out, 'ordinary-package');
      for (const [p, b] of [...f.files, ...prepared.generated]) {
        const path = join(root, p);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, b, { flag: 'wx' });
      }
      const compiled = compileNativePlayerPackage(
        root,
        { id: 'effect-preview:project', name: 'Neutral', version: '1' },
        prepared.path,
        '0.4.0-preview.1',
        validatePlayerPresentation,
        { imageInspectorExecutable: join(out, 'NATIVE_MUST_NOT_RUN.exe') },
      );
      assert.equal(compiled.payload.runtime.native.version, 'native-player/15');
      assert.deepEqual(compiled.resources.map((r) => r.kind).sort(), [
        'audio',
        'mesh',
      ]);
      writeFileSync(
        join(root, 'effect-preview.player.json'),
        json(compiled.payload),
      );
    },
  );
  check(
    'light-receiver-framing-keeps-far-boundary-and-original-capacity',
    () => {
      const far = sharedEffectFixture();
      far.source.lights[0].offset.x = 100000;
      refresh(far);
      assert.throws(
        () => prepareSharedEffectPreview(release(far), far.files, recipe),
        /相机/,
      );
      const over = sharedEffectFixture();
      over.source.lights = Array.from({ length: 5 }, (_, i) => ({
        ...structuredClone(over.source.lights[0]),
        id: `light:over-${i}`,
      }));
      refresh(over);
      assert.throws(() =>
        prepareSharedEffectPreview(release(over), over.files, recipe),
      );
      const tiny = sharedEffectFixture();
      tiny.source.lights[0].light.radius = 2 ** -126;
      const { prepared, scene } = prepare(tiny);
      assert.equal(prepared.source.lights[0].light.radius, 2 ** -126);
      const row = scene.objects.find(
        (o) => o.id === 'effect-preview:light-receiver-0',
      )!;
      const t = row.components.find((c) => c.type === 'core:transform3d')!
        .data as { scale: Record<string, number> };
      assert(
        Object.values(t.scale).every((v) => Number.isFinite(v) && v >= 0.01),
      );
      // Geometry remains invertible; no claim that a subpixel influence becomes visible.
    },
  );
  if (baseline)
    check(
      'no-light-generated-files-and-framing-match-pre-change-baseline',
      () => {
        const before = JSON.parse(
          readFileSync(join(baseline, 'no-light-before.json'), 'utf8'),
        );
        const originalRecipe = readFileSync(
          join(baseline, 'before/sdk/game-sdk/recipes/composite-effect.ts'),
        );
        assert.equal(hash(originalRecipe), before.recipeHash);
        assert.equal(before.results.length, 3);
        for (const prior of before.results) {
          const f = sharedEffectFixture();
          f.source.lights = [];
          f.source.preview.sampleTicks = prior.samples;
          refresh(f);
          const prepared = prepareSharedEffectPreview(
            release(f),
            f.files,
            originalRecipe,
          );
          assert.deepEqual(prepared.framing, prior.framing);
          assert.deepEqual(prepared.binding, prior.binding);
          assert.equal(prepared.sourceHash, prior.sourceHash);
          assert.deepEqual(
            Object.fromEntries(
              [...prepared.generated].map(([p, b]) => [p, hash(b)]),
            ),
            prior.generated,
          );
        }
      },
    );
  writeFileSync(
    join(out, 'result.json'),
    json({
      status: 'PASS_PURE_LIGHT_PREVIEW_PREPARATION',
      passed: cases.length,
      failed: 0,
      ignored: 0,
      cases,
      scope:
        'Pure ordinary package/compiler admission and geometry/source ownership. GPU pixels, ordinary host lifecycle and listening NOT_RUN.',
    }),
  );
} catch (error) {
  writeFileSync(
    join(out, 'failure.json'),
    json({
      status: 'FAIL',
      cases,
      error: String(error),
      stack: error instanceof Error ? error.stack : null,
    }),
  );
  throw error;
}
