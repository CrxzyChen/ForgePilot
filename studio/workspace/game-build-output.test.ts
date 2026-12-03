import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { gameBuildExecutableName, gameBuildExecutablePath, packagedAssetManifest, prepareGameBuildOutput, reserveGameBuildOutput, retireSupersededGameBuildOutput } from './game-build-output.ts';

await test('package manifests retain only registered ready assets in the delivered path closure', () => {
  const sound = { id: 'sound', path: 'assets/sound.wav', status: 'ready', sha256: 'same-content', license: 'project-owned' };
  const unused = { ...sound, id: 'unused', path: 'assets/spare.wav' };
  const model = { id: 'model', path: 'models/mesh.glb', status: 'ready', kind: 'model' };
  const pending = { ...model, id: 'pending', path: 'models/pending.glb', status: 'pending' };
  const source = { schemaVersion: '1.0.0', assets: [sound, unused, model, pending] };
  assert.deepEqual(packagedAssetManifest(source, []), { ...source, assets: [] });
  assert.deepEqual(
    packagedAssetManifest(source, [model.path, pending.path, sound.path, 'animations/unregistered.json']),
    { ...source, assets: [sound, model] },
  );
});

await test('executable naming preserves ordinary Unicode display names across desktop profiles', () => {
  assert.equal(gameBuildExecutableName('海洋 Demo', 'release', 'win32'), '海洋 Demo.exe');
  assert.equal(gameBuildExecutableName('海洋 Demo', 'development', 'win32'), '海洋 Demo Development.exe');
  assert.equal(gameBuildExecutableName('海洋 Demo', 'release', 'linux'), '海洋 Demo');
  assert.equal(gameBuildExecutableName('海洋 Demo', 'development', 'darwin'), '海洋 Demo Development');
});

await test('display names become a single portable file segment and avoid package entry collisions', () => {
  for (const displayName of ['../Demo', 'folder/Demo', 'folder\\Demo', 'Demo:one', 'CON', 'lpt1.txt', '..', '  ', 'trailing. ', 'name\u0000', 'name\ud800']) {
    for (const platform of ['win32', 'linux', 'darwin']) {
      for (const profile of ['release', 'development'] as const) {
        const name = gameBuildExecutableName(displayName, profile, platform);
        assert.equal(name, basename(name));
        assert(!/[\\/:<>"|?*]/u.test(name));
        assert(!/[. ]$/u.test(name));
        assert(!/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(name));
        assert.equal(Buffer.from(name, 'utf8').toString('utf8'), name);
      }
    }
  }
  assert.equal(gameBuildExecutableName('game', 'release', 'linux'), 'game-Player');
  assert.equal(gameBuildExecutableName('README.txt', 'release', 'darwin'), 'README.txt-Player');
});

await test('concrete executable target uses the output owner physical path boundary', () => {
  const output = resolve('artifacts/reviews/2026-11-18-fixes/paths');
  mkdirSync(output, { recursive: true });
  const root = mkdtempSync(join(output, 'build-')), bundle = join(root, 'out/windows-release/generated');
  prepareGameBuildOutput(root, bundle);
  const name = gameBuildExecutableName('海洋 / Demo', 'release', 'win32');
  assert.equal(dirname(gameBuildExecutablePath(root, bundle, name)), bundle);
  for (const unsafe of ['../Demo.exe', 'nested/Demo.exe', 'nested\\Demo.exe', 'C:Demo.exe'])
    assert.throws(() => gameBuildExecutablePath(root, bundle, unsafe), { code: 'BUILD_OUTPUT_UNSAFE' });
  const sibling = join(root, 'sibling'); mkdirSync(sibling);
  symlinkSync(sibling, join(bundle, 'linked'), 'junction');
  assert.throws(() => gameBuildExecutablePath(root, join(bundle, 'linked'), 'Demo.exe'), { code: 'BUILD_OUTPUT_UNSAFE' });
});

await test('overlapping desktop builds reserve distinct output and retire only their own failure', () => {
  const root = mkdtempSync(resolve('artifacts/build-reserve-'));
  const bundle = join(root, 'out/windows-release/package');
  const first = reserveGameBuildOutput(root, bundle);
  assert.equal(first.bundle, bundle);
  const second = reserveGameBuildOutput(root, bundle);
  assert(second.relocated);
  assert.notEqual(second.bundle, first.bundle);
  writeFileSync(join(first.bundle, 'game', 'original'), 'original package');
  writeFileSync(first.bundle + '.zip', 'original ZIP');
  writeFileSync(second.bundle + '.zip', 'partial ZIP');
  second.retire(true);
  assert(!existsSync(dirname(second.bundle)));
  assert.equal(readFileSync(join(first.bundle, 'game', 'original'), 'utf8'), 'original package');
  assert.equal(readFileSync(first.bundle + '.zip', 'utf8'), 'original ZIP');
});

await test('an existing ZIP alone reserves the canonical name across another failure', () => {
  const root = mkdtempSync(resolve('artifacts/build-reserve-'));
  const bundle = join(root, 'out/windows-release/package');
  mkdirSync(dirname(bundle), {recursive: true});
  writeFileSync(bundle + '.zip', 'untracked ZIP');
  const build = reserveGameBuildOutput(root, bundle);
  assert(build.relocated);
  build.retire(false);
  assert(!existsSync(bundle));
  assert(!existsSync(dirname(build.bundle)));
  assert.equal(readFileSync(bundle + '.zip', 'utf8'), 'untracked ZIP');
});

await test('replacement of a superseded directory and ZIP during verification preserves both replacements', () => {
  const root = mkdtempSync(resolve('artifacts/build-reserve-'));
  const bundle = join(root, 'out/windows-release/package');
  reserveGameBuildOutput(root, bundle);
  writeFileSync(bundle + '.zip', 'previous ZIP');
  assert.throws(() => retireSupersededGameBuildOutput(root, bundle, bundle, () => {
    renameSync(bundle, bundle + '-moved');
    renameSync(bundle + '.zip', bundle + '-moved.zip');
    mkdirSync(bundle);
    writeFileSync(join(bundle, 'replacement'), 'replacement directory');
    writeFileSync(bundle + '.zip', 'replacement ZIP');
    return true;
  }), {code: 'BUILD_OUTPUT_CLEANUP_FAILED'});
  assert.equal(readFileSync(join(bundle, 'replacement'), 'utf8'), 'replacement directory');
  assert.equal(readFileSync(bundle + '.zip', 'utf8'), 'replacement ZIP');
});
