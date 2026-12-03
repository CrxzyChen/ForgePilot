import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createAudio2PublicFixture } from './audio2-public-fixture.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { compileNativePlayerPackage } from '../../studio/compiler/native-player-package.ts';
import { validatePlayerPresentation } from '../../studio/presentation/player-preflight.ts';
import {
  inspectGameRuntimeSelection,
  componentRuntimeSupport,
} from '../../studio/capabilities/runtime-support.ts';
import { describeRuntimeSdk } from '../../studio/capabilities/game-sdk-description.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { hashFile, runEngineGate } from './evidence.ts';

const rust = verifiedRustRegression();
const base = resolve('artifacts/engine-functional/r16-public-audio2-delivery');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const binary = join(out, 'ai-game-player.exe');
copyFileSync('target/debug/ai-game-player.exe', binary);
assert.equal(
  hashFile(binary),
  rust.binaries['target/debug/ai-game-player.exe'],
);
const backend = {
  imageInspectorExecutable: binary,
  uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'),
};
const artifacts: string[] = [binary];
function put(path: string, value: unknown) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(
    path,
    typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n',
  );
  artifacts.push(path);
  return path;
}
function command(name: string, args: string[], failure?: string) {
  const result = spawnSync(args[0]!, args.slice(1), {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60000,
    maxBuffer: 16 * 1024 * 1024,
  });
  put(join(out, name + '.command.json'), {
    command: args,
    status: result.status,
    error: result.error?.message,
    stdout: result.stdout,
    stderr: result.stderr,
  });
  assert(!result.error, result.error?.message);
  if (failure) {
    assert.notEqual(result.status, 0);
    assert(
      (result.stdout + result.stderr).includes(failure),
      result.stdout + result.stderr,
    );
  } else assert.equal(result.status, 0, result.stdout + result.stderr);
  return result;
}
const families = ['audio', 'ui', 'mixed'] as const;
type Family = (typeof families)[number];
type Fixture = ReturnType<typeof createAudio2PublicFixture>;
type Package = ReturnType<typeof compileNativePlayerPackage>;
const fixtures = new Map<Family, Fixture>(),
  packages = new Map<Family, Package>();
const project = {
  id: 'fixture:public-audio2',
  name: 'Public audio2',
  version: '1',
};
const compile = (f: Fixture) =>
  compileNativePlayerPackage(
    f.root,
    project,
    f.manifest.scene,
    '0.4.0-preview.1',
    validatePlayerPresentation,
    backend,
  );
const inputs = [
  ...nativeRuntimeEvidenceSources(),
  process.argv[1]!,
  'scripts/engine/audio2-public-fixture.ts',
  'scripts/engine/ui-audio-target-fixture.ts',
  'scripts/engine/ui-audio-fixture.ts',
  ...readdirSync('studio/compiler')
    .filter((p) => p.endsWith('.ts'))
    .map((p) => 'studio/compiler/' + p),
  'studio/capabilities/runtime-support.ts',
  'studio/capabilities/game-sdk-description.ts',
  'schemas/game-sdk-description.schema.json',
  'studio/presentation/player-preflight.ts',
  'sdk/game-sdk/game-sdk.d.ts',
  'docs/design/R16-PUBLIC-AUDIO2-DELIVERY-CONTRACT.json',
  rust.report,
];
const templateReference =
  '.agents/skills/author-gameplay-feature/references/audio2.md';
inputs.push(
  'templates/sdk/AGENTS.fragment.md',
  'templates/sdk/files/.agents/skills/author-gameplay-feature/SKILL.md',
  'templates/sdk/files/.agents/skills/author-gameplay-feature/references/audio.md',
  'templates/sdk/files/' + templateReference,
);
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'public-audio2-delivery',
  'PUBLIC_COMPILER_SDK_PLAYER_ADMISSION_NOT_HOST_WINDOW_OR_PERFORMANCE_QUALIFICATION',
  [
    ...families.map((family) => ({
      id: `ordinary-project10-${family}-sdk-player15`,
      run() {
        const f = createAudio2PublicFixture(join(out, family), family);
        fixtures.set(family, f);
        assert.equal(
          readFileSync(join(f.root, templateReference), 'utf8'),
          readFileSync('templates/sdk/files/' + templateReference, 'utf8'),
        );
        assert(
          readFileSync(
            join(f.root, '.agents/skills/author-gameplay-feature/SKILL.md'),
            'utf8',
          ).includes('references/audio2.md'),
        );
        assert(
          readFileSync(join(f.root, 'AGENTS.md'), 'utf8').includes(
            'references/audio2.md',
          ),
        );
        assert.equal(inspectGameRuntimeSelection(f.root).problem, undefined);
        assert.equal(
          componentRuntimeSupport(f.root)('audio:bus').state,
          family === 'ui' ? 'not-selected' : 'available',
        );
        const audioOps = describeRuntimeSdk(f.root).operations.filter((op) =>
          op.requiredCapability?.startsWith('native-scene-audio/'),
        );
        assert.equal(audioOps.length, 2);
        for (const op of audioOps) {
          assert.equal(
            op.state,
            family === 'ui' ? 'requires-capability-selection' : 'available',
          );
          assert.equal(
            op.requiredCapability,
            family === 'ui' ? 'native-scene-audio/1' : 'native-scene-audio/2',
          );
        }
        command(family + '-sdk-types', [
          process.execPath,
          'node_modules/typescript/bin/tsc',
          '--noEmit',
          '--skipLibCheck',
          '--target',
          'es2022',
          '--module',
          'commonjs',
          join(f.root, 'scripts/game-sdk.d.ts'),
          join(f.root, 'scripts/ui-audio.ts'),
        ]);
        const definition = prepareNativeProjectDefinition(
          f.root,
          undefined,
          backend,
        );
        assert.equal(
          definition.command.audio?.version,
          family === 'ui' ? undefined : 'native-audio-controls/2',
        );
        assert.equal(
          definition.ui?.version,
          family === 'audio' ? undefined : 'native-ui-catalog/5',
        );
        const compiled = compile(f);
        packages.set(family, compiled);
        assert.equal(
          compiled.payload.runtime.native.version,
          'native-player/15',
        );
        const path = put(join(f.root, 'audio2.player.json'), compiled.payload);
        const report = JSON.parse(
          command(family + '-verify', [binary, '--package', path, '--verify'])
            .stdout,
        );
        assert.equal(report.validatedAudioCount, family === 'ui' ? 0 : 4);
        assert.equal(report.validatedImageCount, family === 'audio' ? 0 : 1);
        const request = put(join(f.root, 'request.json'), { ticks: 3 });
        const observation = join(out, family + '-observed.json');
        command(family + '-sdk-observe', [
          binary,
          '--package',
          path,
          '--observe-runtime',
          observation,
          '--request',
          request,
        ]);
        artifacts.push(observation);
        const observed = JSON.parse(readFileSync(observation, 'utf8'));
        assert.equal(observed.tick, 3);
        const components = observed.checkpoint.components as Array<
          [unknown, { component_type: string; value: Record<string, unknown> }]
        >;
        const voices = components.filter(
          ([, c]) => c.component_type === 'audio:voice',
        );
        assert.equal(voices.length, family === 'ui' ? 0 : 32);
        for (const [, c] of voices) {
          assert.equal(c.value.playing, true);
          assert.equal(c.value.playSequence, 1);
        }
        artifacts.push(...f.files);
        put(join(out, family + '-definition.json'), definition);
        return { package: path, observation, report };
      },
    })),
    {
      id: 'ordinary-source-negative-selection-and-binding-matrix',
      run() {
        const f = fixtures.get('mixed')!;
        assert(f);
        const path = join(f.root, 'scripts/runtime.json'),
          original = readFileSync(path, 'utf8');
        const attempts: Array<{ id: string; code: string }> = [];
        const selections = [
          {
            id: 'old-project',
            edit: (v: typeof f.manifest) => {
              v.version = 'game-project/9';
            },
          },
          {
            id: 'audio1',
            edit: (v: typeof f.manifest) => {
              v.audio.version = 'native-scene-audio/1';
            },
          },
          {
            id: 'old-ui',
            edit: (v: typeof f.manifest) => {
              v.ui.version = 'native-ui-catalog/4';
            },
          },
          {
            id: 'no-selection',
            edit: (v: typeof f.manifest) => {
              delete v.ui;
              delete v.audio;
            },
          },
          {
            id: 'no-audio-with-components',
            edit: (v: typeof f.manifest) => {
              delete v.audio;
            },
          },
          {
            id: 'missing-rendering',
            edit: (v: typeof f.manifest) => {
              delete v.rendering;
            },
          },
        ];
        for (const attempt of selections) {
          const value = JSON.parse(original);
          attempt.edit(value);
          writeFileSync(path, JSON.stringify(value));
          try {
            assert.throws(
              () => prepareNativeProjectDefinition(f.root, undefined, backend),
              (e: unknown) => {
                assert(e instanceof Error && 'code' in e);
                attempts.push({ id: attempt.id, code: String(e.code) });
                return true;
              },
            );
          } finally {
            writeFileSync(path, original);
          }
        }
        return { attempts };
      },
    },
    {
      id: 'independent-player-negative-source-resource-component-matrix',
      run() {
        const f = fixtures.get('mixed')!,
          base = packages.get('mixed')!.payload;
        const mutations: Array<{
          id: string;
          code: string;
          edit: (p: typeof base) => void;
        }> = [
          {
            id: 'older-envelope',
            code: 'NATIVE_AUDIO_V2_UNAVAILABLE',
            edit: (p) => {
              p.runtime.native.version = 'native-player/13';
            },
          },
          {
            id: 'missing-render',
            code: 'NATIVE_RENDER_SELECTION_INVALID',
            edit: (p) => {
              delete p.runtime.native.rendering;
            },
          },
          {
            id: 'bad-audio-component',
            code: 'SDK_AUDIO_STATE_INVALID',
            edit: (p) => {
              p.runtime.native.program.components.find(
                ([, c]) => c.component_type === 'audio:voice',
              )![1].enabled = false;
            },
          },
          {
            id: 'audio-hash',
            code: 'NATIVE_AUDIO2_RESOURCE_CLOSURE',
            edit: (p) => {
              Object.assign(
                p.runtime.native.resources!.find((r) => r.kind === 'audio')!,
                { sourceHash: '0'.repeat(64) },
              );
            },
          },
          {
            id: 'audio-source-extra',
            code: 'NATIVE_AUDIO_V2_UNAVAILABLE',
            edit: (p) => {
              Object.assign(p.runtime.native.program.audio!, {
                unexpected: true,
              });
            },
          },
          {
            id: 'wave-metadata',
            code: 'NATIVE_AUDIO2_RESOURCE_METADATA',
            edit: (p) => {
              p.runtime.native.program.audio!.clips[0]!.sample_rate = 96000;
            },
          },
        ];
        for (const mutation of mutations) {
          const value = structuredClone(base);
          mutation.edit(value);
          const path = put(join(f.root, mutation.id + '.player.json'), value);
          command(
            mutation.id,
            [binary, '--package', path, '--verify'],
            mutation.code,
          );
        }
        return { cases: mutations.map(({ id, code }) => ({ id, code })) };
      },
    },
    {
      id: 'ordinary-mixed-family-player16-catalog-inactive-audio-admission',
      run() {
        const f = fixtures.get('mixed')!,
          scenes: Record<string, { manifest: string }> = {};
        for (const family of families) {
          const target = fixtures.get(family)!,
            manifest = structuredClone(target.manifest);
          manifest.scene = `scenes/${family}.game.json`;
          manifest.resource_catalog = `assets/${family}-resources.json`;
          manifest.modules[0].source = `scripts/${family}.ts`;
          put(join(f.root, manifest.scene), target.scene);
          put(join(f.root, manifest.resource_catalog), {
            version: 'native-resource-catalog/3',
            resources: target.resources,
          });
          put(
            join(f.root, manifest.modules[0].source),
            readFileSync(join(target.root, 'scripts/ui-audio.ts'), 'utf8'),
          );
          const path = `scripts/${family}.json`;
          put(join(f.root, path), manifest);
          scenes[`scene:${family}`] = { manifest: path };
        }
        put(join(f.root, 'scripts/scenes.json'), {
          version: 'native-scene-catalog/1',
          scenes,
        });
        const compiled = compile(f);
        assert.equal(
          compiled.payload.runtime.native.version,
          'native-player/16',
        );
        const path = put(join(f.root, 'scenes.player.json'), compiled.payload);
        command('scene-catalog-verify', [
          binary,
          '--package',
          path,
          '--verify',
        ]);
        const bad = structuredClone(compiled.payload);
        const child = bad.runtime.native.scene_catalog!['scene:audio']!.native;
        child.program.components.find(
          ([, c]) => c.component_type === 'audio:voice',
        )![1].enabled = false;
        const invalid = put(join(f.root, 'inactive-invalid.player.json'), bad);
        command(
          'inactive-invalid',
          [binary, '--package', invalid, '--verify'],
          'SDK_AUDIO_STATE_INVALID',
        );
        return { package: path, invalid, families };
      },
    },
  ],
  inputs,
  () => [...new Set(artifacts)],
);
