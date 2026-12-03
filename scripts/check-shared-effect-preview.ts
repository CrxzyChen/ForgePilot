import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { sharedEffectFixture } from './shared-effect-fixture.ts';
import {
  prepareSharedEffectPreview,
  previewSharedEffect,
  sharedEffectPreviewFrame,
} from '../studio/asset-library/effect-preview.ts';
import { compileNativeModuleWithImports } from '../studio/compiler/native-module-compiler.ts';
import { validateNativeModuleImports } from '../studio/compiler/native-module-imports.ts';
import { validateNativeRenderSource } from '../studio/compiler/native-render-source.ts';
import { compileNativePlayerPackage } from '../studio/compiler/native-player-package.ts';
import { validatePlayerPresentation } from '../studio/presentation/player-preflight.ts';
import { parseModelRecipe } from '../studio/model/model-recipe.ts';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { hash, json } from '../studio/asset-library/files.ts';
import type { SharedAssetRelease } from '../studio/contracts/shared-assets.ts';
import type { GameContext, WriteRequest } from '@aigame/sdk';

const out = resolve(
  process.argv[2] ?? 'artifacts/effect-preview-check-' + Date.now(),
);
assert(!existsSync(out));
mkdirSync(out, { recursive: true });
const f = sharedEffectFixture(),
  recipe = readFileSync('sdk/game-sdk/recipes/composite-effect.ts');
const release: SharedAssetRelease = {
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
const cases: { id: string; status: 'PASS' }[] = [];
async function check(id: string, action: () => void | Promise<void>) {
  await action();
  cases.push({ id, status: 'PASS' });
  console.log('PASS', id);
}
function packageFixture(
  label: string,
  fixture: ReturnType<typeof sharedEffectFixture>,
) {
  const localRelease = { ...release, content: fixture.content };
  const prepared = prepareSharedEffectPreview(
    localRelease,
    fixture.files,
    recipe,
  );
  const root = join(out, label);
  for (const [p, b] of [...fixture.files, ...prepared.generated]) {
    const file = join(root, p);
    mkdirSync(resolve(file, '..'), { recursive: true });
    writeFileSync(file, b, { flag: 'wx' });
  }
  const compiled = compileNativePlayerPackage(
    root,
    { id: 'effect-preview:project', name: release.name, version: '1' },
    prepared.path,
    '0.4.0-preview.1',
    validatePlayerPresentation,
    // A real image-inspection attempt would fail; this check must remain pure TS.
    { imageInspectorExecutable: join(out, 'NATIVE_MUST_NOT_RUN.exe') },
  );
  writeFileSync(
    join(root, 'effect-preview.player.json'),
    json(compiled.payload),
  );
  return { root, prepared, compiled };
}
try {
  await check(
    'private-project-retains-exact-sources-cues-and-ordinary-selected-contracts',
    () => {
      const before = new Map([...f.files].map(([p, b]) => [p, hash(b)]));
      const prepared = prepareSharedEffectPreview(release, f.files, recipe),
        get = (p: string) =>
          JSON.parse(prepared.generated.get(p)!.toString('utf8'));
      assert.deepEqual(prepared.sampleTicks, f.source.preview.sampleTicks);
      assert.equal(prepared.sourceHash, f.content.effect!.sourceHash);
      assert.deepEqual(prepared.source, f.source);
      assert(
        prepared.generated
          .get('scripts/engine/composite-effect.ts')!
          .equals(recipe),
      );
      for (const [p, h] of before) assert.equal(hash(f.files.get(p)!), h);
      const runtime = get('scripts/runtime.json'),
        scene = get(prepared.path),
        audio = get('scripts/audio.json');
      assert.equal(runtime.version, 'game-project/10');
      assert.equal(runtime.audio.version, 'native-scene-audio/2');
      assert.equal(runtime.rendering.version, 'native-scene-render/1');
      assert.equal(runtime.systems.length, 1);
      assert.equal(audio.voices.length, f.source.audio.length);
      assert.equal(prepared.binding.bursts.length, f.source.layers.length);
      assert.equal(prepared.binding.lights.length, f.source.lights.length);
      validateNativeRenderSource(
        scene,
        get('resources/catalog.json').resources,
        runtime.rendering,
      );
      for (const o of scene.objects)
        for (const c of o.components)
          if (c.type === 'render:burst3d') {
            assert.equal(c.data.startTick, -1);
            assert.equal(c.data.detachOnTrigger, true);
          }
      const modules = runtime.modules.map((m: { source: string }) => ({
        source: m.source,
        ...compileNativeModuleWithImports(
          m.source,
          prepared.generated.get(m.source)!.toString('utf8'),
        ),
      }));
      validateNativeModuleImports(modules);
      assert.equal(modules.length, 2);
      assert.equal(prepared.recipeHash, hash(recipe));
      for (const [p, b] of prepared.generated) {
        const file = join(out, 'prepared', p);
        mkdirSync(resolve(file, '..'), { recursive: true });
        writeFileSync(file, b);
      }
    },
  );
  await check(
    'ordinary-package-compiles-with-exact-settings-and-executable-system-handler',
    () => {
      const { compiled, prepared } = packageFixture('ordinary-package', f);
      assert.equal(compiled.payload.sdkVersion, 'game-sdk/2');
      assert.equal(compiled.payload.runtime.tickRate, 60);
      assert.equal(compiled.payload.runtime.native.version, 'native-player/15');
      assert.deepEqual(compiled.payload.inputActions, []);
      const program = compiled.payload.runtime.native.program;
      const emissions = new Map(program.modules.map((m) => [m.source, m.code]));
      const loaded = new Map<string, Record<string, unknown>>();
      function load(path: string): Record<string, unknown> {
        if (loaded.has(path)) return loaded.get(path)!;
        const exports: Record<string, unknown> = {};
        loaded.set(path, exports);
        const code = emissions.get(path);
        assert.equal(typeof code, 'string');
        new Function('exports', 'require', code!)(
          exports,
          (specifier: string) => {
            assert.equal(path, 'scripts/effect-preview.ts');
            assert.equal(specifier, './engine/composite-effect.ts');
            return load('scripts/engine/composite-effect.ts');
          },
        );
        return exports;
      }
      const system = program.systems[0];
      const module = program.modules.find((m) => m.id === system.module)!;
      const exported = load(module.source)[system.export];
      assert.equal(typeof exported, 'object');
      const handler = (exported as { onFixedUpdate: (c: GameContext) => void })
        .onFixedUpdate;
      assert.equal(typeof handler, 'function');
      let raw = '';
      const writes: WriteRequest[] = [],
        audio: unknown[] = [];
      const context = {
        tick: 0,
        readField(object: string, component: string, pointer: string) {
          assert.deepEqual(
            [object, component, pointer],
            ['effect-preview:state', 'effect-preview:state/c0', '/value'],
          );
          return raw;
        },
        writeField(
          object: string,
          component: string,
          pointer: string,
          value: string,
        ) {
          assert.deepEqual(
            [object, component, pointer],
            ['effect-preview:state', 'effect-preview:state/c0', '/value'],
          );
          raw = value;
        },
        writeBatch(rows: WriteRequest[]) {
          writes.push(...structuredClone(rows));
        },
        controlAudio(command: unknown) {
          audio.push(structuredClone(command));
        },
      };
      handler(context as unknown as GameContext);
      assert.equal(JSON.parse(raw).sequence, 1);
      assert.equal(JSON.parse(raw).lastTick, 0);
      assert.equal(JSON.parse(raw).emitted, 2); // Immediate burst and light, delayed sound untouched.
      assert.equal(audio.length, 0);
      const starts = writes.filter(
        (w) =>
          w.component === prepared.binding.bursts[0].burst &&
          w.pointer === '/startTick',
      );
      assert.deepEqual(
        starts.map((w) => w.value),
        [1],
      );
      for (const tick of [1, 2]) {
        context.tick = tick;
        handler(context as unknown as GameContext);
      }
      assert.equal(JSON.parse(raw).sequence, 1);
      assert.equal(JSON.parse(raw).emitted, 3);
      assert.equal(audio.length, 1);
      assert.equal(writes.filter((w) => w.pointer === '/startTick').length, 1);
    },
  );
  await check(
    'ordinary-pbr-package-keeps-embedded-and-source-texture-without-sprite-inspection',
    () => {
      const fixture = sharedEffectFixture(),
        mesh = fixture.content.assets.find((a) => a.kind === 'mesh')!;
      const model = parseModelRecipe(
        fixture.files.get(fixture.modelPath)!.toString(),
      );
      const image = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1sAAAAASUVORK5CYII=',
        'base64',
      );
      const imageId = 'image:preview-pbr',
        imagePath = 'assets/preview-pbr.png';
      for (const part of model.parts) {
        if (part.geometry.kind === 'controlMesh')
          part.geometry.uv = part.geometry.mesh.faces.map((face) => ({
            faceId: face.id,
            corners: face.vertices.map((vertexId, index) => ({
              vertexId,
              uv: [
                [0, 0],
                [1, 0],
                [1, 1],
                [0, 1],
              ][index] as [number, number],
            })),
          }));
      }
      const original = exportModelGlb(JSON.stringify(model)).bytes;
      model.materials[0].baseColorTexture = { resourceId: imageId };
      const modelBytes = json(model);
      fixture.files.set(fixture.modelPath, modelBytes);
      mesh.source!.sourceHash = hash(modelBytes);
      // Construct a valid neutral GLB bufferView image using the existing pure analytic mesh.
      // This is authored test data, not a production exporter/image-admission bypass.
      assert.equal(original.readUInt32LE(0), 0x46546c67);
      const jsonLength = original.readUInt32LE(12),
        binOffset = 20 + jsonLength;
      const document = JSON.parse(original.subarray(20, binOffset).toString());
      assert.equal(original.readUInt32LE(binOffset + 4), 0x004e4942);
      const bin = original.subarray(binOffset + 8);
      const imageView = document.bufferViews.length;
      document.bufferViews.push({
        buffer: 0,
        byteOffset: bin.length,
        byteLength: image.length,
      });
      document.images = [{ bufferView: imageView, mimeType: 'image/png' }];
      document.textures = [{ source: 0 }];
      document.materials[0].pbrMetallicRoughness.baseColorTexture = {
        index: 0,
      };
      const imagePadding = Buffer.alloc((4 - (image.length % 4)) % 4);
      const payload = Buffer.concat([bin, image, imagePadding]);
      document.buffers[0].byteLength = payload.length;
      const encoded = Buffer.from(JSON.stringify(document));
      const text = Buffer.concat([
        encoded,
        Buffer.alloc((4 - (encoded.length % 4)) % 4, 32),
      ]);
      const header = Buffer.alloc(20),
        binHeader = Buffer.alloc(8);
      header.writeUInt32LE(0x46546c67, 0);
      header.writeUInt32LE(2, 4);
      header.writeUInt32LE(28 + text.length + payload.length, 8);
      header.writeUInt32LE(text.length, 12);
      header.writeUInt32LE(0x4e4f534a, 16);
      binHeader.writeUInt32LE(payload.length, 0);
      binHeader.writeUInt32LE(0x004e4942, 4);
      const glb = Buffer.concat([header, text, binHeader, payload]);
      mesh.bytes = glb.length;
      mesh.sha256 = hash(glb);
      fixture.files.set(mesh.path, glb);
      fixture.files.set(imagePath, image);
      fixture.content.assets.push({
        id: imageId,
        kind: 'image',
        status: 'ready',
        path: imagePath,
        mime: 'image/png',
        bytes: image.length,
        sha256: hash(image),
      });
      fixture.refresh();
      const { root, compiled, prepared } = packageFixture(
        'pbr-package',
        fixture,
      );
      assert.deepEqual(compiled.resources.map((r) => r.kind).sort(), [
        'audio',
        'mesh',
      ]);
      assert(!compiled.resources.some((r) => r.id === imageId));
      assert(readFileSync(join(root, imagePath)).equals(image));
      assert(readFileSync(join(root, mesh.path)).equals(glb));
      assert.equal(
        compiled.resources.find((r) => r.id === mesh.id)!.sourceHash,
        hash(glb),
      );
      assert.equal(prepared.sourceHash, fixture.content.effect!.sourceHash);
      const bad = new Map(fixture.files);
      bad.set(imagePath, Buffer.from('corrupt'));
      assert.throws(
        () =>
          prepareSharedEffectPreview(
            { ...release, content: fixture.content },
            bad,
            recipe,
          ),
        /摘要|长度/,
      );
    },
  );
  await check(
    'fixed-camera-uses-visible-sample-lifetime-and-preserves-subpixel-tail-rendering-source',
    () => {
      const source = structuredClone(f.source),
        layer = source.layers[0];
      source.audio = [];
      source.lights = [];
      source.durationTicks = 2700;
      Object.assign(layer.burst, {
        version: 'native-burst3d/6',
        surface: 'alpha',
        durationTicks: 2700,
        velocity: { x: 0.2, y: 0, z: 0 },
        spread: 0,
        gravity: { x: 0, y: 0, z: 0 },
        alphaCurve: { x: 0, y: 0.42, z: 0 },
        scaleCurve: { x: 0.08, y: 1.4, z: 3.8 },
      });
      const models = new Map([
        [
          layer.meshResourceId,
          {
            min: [-1, -1, 0] as [number, number, number],
            max: [1, 1, 0] as [number, number, number],
          },
        ],
      ]);
      source.preview.sampleTicks = [6, 120];
      const visible = sharedEffectPreviewFrame(source, models);
      source.preview.sampleTicks = [0, 6, 120, 2700];
      const before = JSON.stringify(source),
        tail = sharedEffectPreviewFrame(source, models);
      assert.deepEqual(tail.position, visible.position);
      assert.deepEqual(tail.bounds, visible.bounds);
      assert.equal(tail.framedSamples, 2);
      assert.equal(tail.subpixelTailSamples, 1);
      assert.equal(JSON.stringify(source), before); // Camera eligibility never deletes/edits the rendered tail.
      source.preview.sampleTicks = [0];
      assert.equal(sharedEffectPreviewFrame(source, models).framedParticles, 0);
      source.preview.sampleTicks = [2701];
      assert.equal(sharedEffectPreviewFrame(source, models).framedParticles, 0);
      // A low but still visible tail must retain its full geometry, no opacity-weighted cropping.
      source.preview.sampleTicks = [2600];
      assert.equal(sharedEffectPreviewFrame(source, models).framedSamples, 1);
      layer.delayTicks = 6;
      source.preview.sampleTicks = [6];
      assert.equal(sharedEffectPreviewFrame(source, models).framedParticles, 0);
      layer.delayTicks = 0;
      layer.burst.alphaCurve.y = 0;
      source.preview.sampleTicks = [120];
      assert.equal(sharedEffectPreviewFrame(source, models).framedParticles, 0);
      layer.burst.surface = 'mesh';
      assert.equal(sharedEffectPreviewFrame(source, models).framedSamples, 1);
    },
  );
  await check(
    'sample-bounds-include-scaled-rotated-motion-world-gravity-and-entire-spread',
    () => {
      const source = structuredClone(f.source),
        layer = source.layers[0];
      source.preview.sampleTicks = [6, 61];
      source.durationTicks = 120;
      layer.rotation = { x: 0, y: 0, z: 90 };
      layer.scale = { x: 2, y: 1, z: 1 };
      layer.offset = { x: 0, y: 0, z: 0 };
      Object.assign(layer.burst, {
        version: 'native-burst3d/4',
        durationTicks: 120,
        velocity: { x: 3, y: 0, z: 0 },
        spread: 0.5,
        gravity: { x: 0, y: -2, z: 0 },
        alphaCurve: { x: 1, y: 1, z: 0 },
        scaleCurve: { x: 1, y: 1, z: 1 },
      });
      const models = new Map([
        [
          layer.meshResourceId,
          {
            min: [-1, -1, -1] as [number, number, number],
            max: [1, 1, 1] as [number, number, number],
          },
        ],
      ]);
      const frame = sharedEffectPreviewFrame(source, models),
        radius = Math.sqrt(6);
      // At sample61, age60 = 1s: Rz90 * (2*3,0,0) + gravity/2 + origin bias.
      const center = [0, 5.035, 0],
        spread = [0.5, 1, 0.5];
      for (let axis = 0; axis < 3; axis++) {
        assert(
          frame.bounds.min[axis] <=
            center[axis] - radius - spread[axis] + 1e-10,
        );
        assert(
          frame.bounds.max[axis] >=
            center[axis] + radius + spread[axis] - 1e-10,
        );
      }
      // Every conservative corner fits this single unrotated perspective camera.
      const tangent = Math.tan((25 * Math.PI) / 180);
      for (const x of [frame.bounds.min[0], frame.bounds.max[0]])
        for (const y of [frame.bounds.min[1], frame.bounds.max[1]])
          for (const z of [frame.bounds.min[2], frame.bounds.max[2]]) {
            const depth = frame.position.z - z;
            assert(depth > frame.near && depth < frame.far);
            assert(
              Math.abs(x - frame.position.x) <= (depth * tangent * 960) / 540,
            );
            assert(Math.abs(y - frame.position.y) <= depth * tangent);
          }
      assert.equal(frame.framedSamples, 2);
      assert.equal(frame.framedParticles, 2 * layer.burst.count);
    },
  );
  await check(
    'source-version-byte-corruption-and-overview-range-fail-before-native',
    () => {
      assert.throws(() =>
        prepareSharedEffectPreview(
          { ...release, version: 'shared-asset-release/5' },
          f.files,
          recipe,
        ),
      );
      const broken = new Map(f.files);
      broken.set(f.sourcePath, Buffer.from('{}'));
      assert.throws(() => prepareSharedEffectPreview(release, broken, recipe));
      const large = sharedEffectFixture();
      large.source.layers[0].offset.x = 100000;
      large.files.set(large.sourcePath, json(large.source));
      large.refresh();
      assert.throws(
        () =>
          prepareSharedEffectPreview(
            { ...release, content: large.content },
            large.files,
            recipe,
          ),
        /相机/,
      );
      assert.throws(
        () =>
          prepareSharedEffectPreview(
            release,
            f.files,
            Buffer.alloc(256 * 1024 + 1),
          ),
        /recipe/,
      );
    },
  );
  await check(
    'cancelled-request-cannot-load-files-or-start-native',
    async () => {
      const abort = new AbortController();
      abort.abort();
      await assert.rejects(
        previewSharedEffect(
          join(out, 'absent'),
          release,
          join(out, 'NATIVE_MUST_NOT_RUN.exe'),
          abort.signal,
          'a'.repeat(64),
        ),
        /已取消/,
      );
      assert(!existsSync(join(out, 'absent')));
    },
  );
  await check('blob-hash-mismatch-rejects-before-native-compile', async () => {
    const root = join(out, 'corrupt-library');
    mkdirSync(join(root, 'blobs/sha256'), { recursive: true });
    for (const [p, b] of f.files) {
      const file = f.content.files.find((v) => v.path === p)!;
      writeFileSync(join(root, 'blobs/sha256', file.sha256), b);
    }
    const file = f.content.files[0],
      bytes = readFileSync(join(root, 'blobs/sha256', file.sha256));
    bytes[0] ^= 1;
    writeFileSync(join(root, 'blobs/sha256', file.sha256), bytes);
    await assert.rejects(
      previewSharedEffect(
        root,
        release,
        join(out, 'NATIVE_MUST_NOT_RUN.exe'),
        undefined,
        'a'.repeat(64),
      ),
      /摘要/,
    );
  });
  writeFileSync(
    join(out, 'result.json'),
    json({
      status: 'PASS_PURE_PREVIEW_PREPARATION',
      passed: cases.length,
      failed: 0,
      ignored: 0,
      cases,
      scope:
        'Pure ordinary package compilation, exact system export invocation with mocked SDK calls, PBR source/embedded texture preservation, and pre-native rejection. Actual authoritative Tick stepping, captured history, PNGs, deadlines and native retirement NOT_RUN here.',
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
