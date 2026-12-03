import assert from 'node:assert/strict';
import {
  cpSync,
  copyFileSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { StudioGameBuildService } from '../../studio/workspace/studio-game-build-service.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { nativeAnimationDeliveryClosure } from '../../studio/compiler/native-animation-delivery.ts';

const out = resolve(process.argv[2]!);
const referenceRoot = resolve(
  'artifacts/r10-native-animation-projection-v1/run-bvpv1z9z',
);
const reference = JSON.parse(
  readFileSync(join(referenceRoot, 'inputs/fixture.json'), 'utf8'),
);
const cases = [];
mkdirSync(out, { recursive: true });
for (const materials of [1, 4, 8]) {
  const root = join(out, `project-${materials}`);
  cpSync(join(referenceRoot, `inputs/materials-${materials}`), root, {
    recursive: true,
  });
  const put = (path: string, value: unknown) => {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), JSON.stringify(value));
  };
  put('settings/project.json', { tickRate: 60 });
  put('input/actions.json', { schemaVersion: '1.0.0', actions: [] });
  put('build/windows.development.json', { version: '0.1.0' });
  put('assets/asset-manifest.json', { schemaVersion: '1.0.0', assets: [] });
  const definition = prepareNativeProjectDefinition(root);
  const closure = nativeAnimationDeliveryClosure(root, [definition]);
  assert.equal(closure.files.length, 1);
  assert.equal(closure.bindings.length, materials * 2);
  const source = join(root, closure.files[0]!.path),
    bytes = readFileSync(source);
  try {
    writeFileSync(source, Buffer.concat([bytes, Buffer.from('\n')]));
    assert.throws(() => nativeAnimationDeliveryClosure(root, [definition]), {
      code: 'BUILD_ANIMATION_STALE',
    });
  } finally {
    writeFileSync(source, bytes);
  }
  const conflicting = structuredClone(definition);
  conflicting.command.animation!.skins![0]!.value.sourceHash = '0'.repeat(64);
  assert.throws(
    () => nativeAnimationDeliveryClosure(root, [definition, conflicting]),
    { code: 'BUILD_ANIMATION_STALE' },
  );

  // A second scene adds a source path not reachable through the entry scene.
  const manifest = JSON.parse(
    readFileSync(join(root, 'scripts/runtime.json'), 'utf8'),
  );
  const skins = JSON.parse(
    readFileSync(join(root, 'animations/skins.json'), 'utf8'),
  );
  for (const skin of skins.bindings)
    skin.sourcePath = 'animations/second.animation.json';
  writeFileSync(join(root, 'animations/second.animation.json'), bytes);
  put('animations/second-skins.json', skins);
  put('scripts/second.json', {
    ...manifest,
    animation: { ...manifest.animation, skins: 'animations/second-skins.json' },
  });
  put('scripts/scenes.json', {
    version: 'native-scene-catalog/1',
    scenes: { 'scene:second': { manifest: 'scripts/second.json' } },
  });
  const prepared = prepareNativePlayerPackage(
    root,
    {
      id: 'fixture:animation-projection',
      name: 'Animation delivery',
      version: '0.1.0',
    },
    'scenes/native.game.json',
    '0.4.0-preview.1',
  );
  assert.equal(prepared.animationClosure.files.length, 2);
  assert.equal(prepared.animationClosure.bindings.length, materials * 4);
  const service = new StudioGameBuildService({
    projectRoot: root,
    runtimeExecutablePath: resolve('target/debug/ai-game-player.exe'),
    engineVersion: '0.4.0-preview.1',
  });
  const built = await service.build('development');
  const isolated = join(out, `isolated-${materials}`);
  mkdirSync(isolated);
  cpSync(join(built.outputDirectory, 'game'), join(isolated, 'game'), {
    recursive: true,
  });
  copyFileSync(
    join(built.outputDirectory, built.executable),
    join(isolated, 'Player.exe'),
  );
  const compatibility = JSON.parse(
    readFileSync(
      join(built.outputDirectory, 'ANIMATION-EXPORT-COMPATIBILITY.json'),
      'utf8',
    ),
  );
  assert.equal(compatibility.files.length, 2);
  for (const file of compatibility.files) {
    assert.equal(
      createHash('sha256')
        .update(readFileSync(join(isolated, 'game', file.path)))
        .digest('hex'),
      file.sha256,
    );
    assert(built.reachability.assets.includes(file.path));
  }
  const expected = reference.cases
    .find((c: any) => c.materials === materials)
    .frames.find((f: any) => f.tick === 20).snapshot;
  writeFileSync(join(isolated, 'expected.json'), JSON.stringify(expected));
  cases.push({
    root,
    isolated,
    materials,
    source: closure.files[0]!.path,
    referenceImage: join(referenceRoot, `m${materials}-t20-studio.png`),
    build: built,
  });
}
writeFileSync(join(out, 'cases.json'), JSON.stringify({ cases }));
console.log(
  'PASS compiled animation closure, revision guards, catalog reachability and development export',
);
