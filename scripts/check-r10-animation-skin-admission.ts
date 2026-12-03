import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { compileNativeAnimationSkins } from '../studio/compiler/native-animation-skins.ts';
import type { NativeAnimationSource } from '../studio/contracts/compiled-project.ts';
import type { NativeOpenCommand } from '../studio/contracts/compiled-project.ts';
import type { RuntimeAssetReference } from '../studio/contracts/runtime-session-protocol.ts';

const base = resolve('artifacts/r10-animation-skin-admission-v1');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const hash = (text: string | Buffer) =>
  createHash('sha256').update(text).digest('hex');
const paths = [
  'studio/compiler/native-animation-skins.ts',
  'studio/resource-validation/animation-source.ts',
  'scripts/check-r10-animation-skin-admission.ts',
  'docs/testing/R10-ANIMATION-SKIN-ADMISSION-v1.json',
];
const hashes = () =>
  Object.fromEntries(paths.map((p) => [p, hash(readFileSync(p))]));
const before = hashes(),
  rows: unknown[] = [];
const result: Record<string, unknown> = {
  status: 'FAIL',
  qualification: 'NOT_RUN',
  hashes: before,
  rows,
};
try {
  for (const materials of [1, 4, 8]) {
    const path = resolve(
      `artifacts/r10-animation-playback-input-v1/materials-${materials}/animations/source.animation.json`,
    );
    const text = readFileSync(path, 'utf8'),
      source = JSON.parse(text);
    const resources: RuntimeAssetReference[] = [
      ...new Set<string>(
        source.skins.map((s: { meshResourceId: string }) => s.meshResourceId),
      ),
    ].map((id) => ({
      id: id as `${string}:${string}`,
      kind: 'mesh',
      projectPath: 'models/fixture.glb',
      sourceHash: 'a'.repeat(64),
    }));
    const clocks: NativeAnimationSource = {
      version: 'native-animation-clocks/1',
      catalog: [
        {
          id: source.animationId,
          ticks_per_second: source.ticksPerSecond,
          clips: source.clips.map(
            (c: { id: string; durationTicks: number }) => ({
              id: c.id,
              duration_ticks: c.durationTicks,
            }),
          ),
        },
      ],
      bindings: [0, 1].map((i) => ({
        id: `animation-instance:${i}`,
        key: { object: `actor:${i}`, component: 'instance:clock' },
        animation: source.animationId,
      })),
    };
    const components: NativeOpenCommand['components'] = [],
      bindings: Array<Record<string, string>> = [];
    for (const actor of [0, 1])
      for (const [part, skin] of source.skins.entries()) {
        const object = `mesh:a${actor}-p${part}`;
        components.push([
          { object, component: 'instance:mesh' },
          {
            component_type: 'render:mesh3d',
            value: { mesh: skin.meshResourceId },
          },
        ]);
        bindings.push({
          object,
          component: 'instance:skin',
          instance: `animation-instance:${actor}`,
          sourcePath: 'animations/source.animation.json',
          sourceHash: hash(text),
          skinId: skin.id,
        });
      }
    const document = { version: 'native-animation-skins/1', bindings };
    let reads = 0;
    const compiled = compileNativeAnimationSkins(
      document,
      clocks,
      components,
      resources,
      (_p, limit) => {
        reads++;
        assert.equal(limit, 4194304);
        return text;
      },
    );
    assert.equal(reads, 1);
    assert.equal(compiled.work.sourceParses, 1);
    assert.equal(compiled.components.length, 2 * materials);
    for (let actor = 0; actor < 2; actor++)
      for (let part = 0; part < materials; part++)
        assert.equal(
          compiled.components[actor * materials + part]![1].value.clockObject,
          `actor:${actor}`,
        );
    const deny = (edit: (v: typeof document) => void) => {
      const v = structuredClone(document);
      edit(v);
      assert.throws(
        () =>
          compileNativeAnimationSkins(
            v,
            clocks,
            components,
            resources,
            () => text,
          ),
        { code: 'NATIVE_ANIMATION_SKIN_INVALID' },
      );
    };
    deny((v) => {
      v.bindings[0]!.sourceHash = 'b'.repeat(64);
    });
    deny((v) => {
      v.bindings[0]!.skinId = 'skin:missing';
    });
    deny((v) => {
      v.bindings[0]!.instance = 'animation-instance:missing';
    });
    deny((v) => {
      v.bindings[0]!.sourcePath = 'animations/../bad.animation.json';
    });
    deny((v) => {
      v.bindings.push(v.bindings[0]!);
    });
    deny((v) => {
      v.bindings[0]!.component = 'instance:mesh';
    });
    const mismatch = structuredClone(clocks);
    mismatch.catalog[0]!.clips[0]!.duration_ticks += 1;
    assert.throws(
      () =>
        compileNativeAnimationSkins(
          document,
          mismatch,
          components,
          resources,
          () => text,
        ),
      { code: 'NATIVE_ANIMATION_SKIN_INVALID' },
    );
    assert.throws(
      () =>
        compileNativeAnimationSkins(
          document,
          clocks,
          components,
          [],
          () => text,
        ),
      { code: 'NATIVE_ANIMATION_SKIN_INVALID' },
    );
    assert.equal(components.length, 2 * materials);
    rows.push({
      materials,
      actors: 2,
      source: path,
      sourceHash: hash(text),
      ...compiled.work,
      negativeCases: 8,
    });
  }
  assert.deepEqual(hashes(), before);
  result.status = 'PASS';
} catch (error) {
  result.error = String(error);
  process.exitCode = 1;
} finally {
  writeFileSync(join(out, 'result.json'), JSON.stringify(result, null, 2));
  console.log(
    JSON.stringify({ status: result.status, output: out, error: result.error }),
  );
}
