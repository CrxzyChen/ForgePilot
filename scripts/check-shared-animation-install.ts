import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { sharedAnimationFixture } from './shared-animation-fixture.ts';
import { validateSharedAnimation } from '../studio/asset-library/animation.ts';
import { assertAnimationInstallSelection, prepareInstalledAnimation, removedAnimationReferences } from '../studio/asset-library/animation-install.ts';
import { guardRemovedAssetReferences } from '../studio/asset-library/references.ts';
import { readSharedAssetLock, planSharedAssetInstall } from '../studio/asset-library/project-install.ts';
import { planEnvironmentInstall } from '../studio/asset-library/environment-install.ts';
import { defaultEnvironment } from '../studio/environment/preset.ts';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { parseModelRecipe } from '../studio/model/model-recipe.ts';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { hash, json } from '../studio/asset-library/files.ts';
import type { SharedAssetInstallation, SharedAssetRelease } from '../studio/contracts/shared-assets.ts';

const out = resolve(process.argv[2] ?? 'artifacts/shared-animation-install-' + Date.now());
assert(!existsSync(out), 'Use a new evidence directory; failures must remain.');
mkdirSync(out, { recursive: true });
const cases: Array<{ id: string; status: 'PASS' }> = [];
function check(id: string, run: () => void) { run(); cases.push({ id, status: 'PASS' }); console.log('PASS', id); }
function put(root: string, path: string, bytes: Buffer | unknown) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), Buffer.isBuffer(bytes) ? bytes : json(bytes));
}
const noNative = join(out, 'NATIVE_MUST_NOT_RUN.exe');
const fixture = sharedAnimationFixture();
const admitted = validateSharedAnimation(fixture.content, fixture.files);
const originalBytes = new Map([...fixture.files].map(([p, b]) => [p, Buffer.from(b)]));
const slot = hash('library:neutral/asset:motion').slice(0, 24);
const ids = new Map<string, string>();
const mapId = (id: string) => {
  let mapped = ids.get(id);
  if (!mapped) { mapped = 'copy:' + hash(id).slice(0, 24); ids.set(id, mapped); }
  return mapped;
};
// A pure authored publisher-stage fixture. This does not certify native model
// publication: the root's actual ChangeSet scenario owns that separate check.
const model = parseModelRecipe(fixture.files.get(fixture.modelPath)!.toString('utf8'));
model.modelId = mapId(model.modelId);
const modelPath = 'models/library/' + slot + '/neutral.model.json';
const modelBytes = json(model), glb = exportModelGlb(modelBytes.toString('utf8'));
const originPath = 'assets/provenance/library-' + slot + '.json';
const mesh = { ...fixture.content.assets[0], id: mapId(fixture.content.animation!.meshResourceId),
  path: 'assets/library/' + slot + '/mesh.glb', bytes: glb.bytes.length, sha256: hash(glb.bytes),
  provenancePath: originPath,
  source: { type: 'model-recipe', path: modelPath, modelId: model.modelId, sourceHash: hash(modelBytes) } };
const prepared = new Map([[modelPath, modelBytes], [mesh.path, glb.bytes], [originPath, json({ version: 'shared-asset-origin/1' })]]);
let next: ReturnType<typeof prepareInstalledAnimation>;

try {
  check('exact-project-and-animation-selection', () => {
    for (const version of ['game-project/7', 'game-project/8', 'game-project/9', 'game-project/10'])
      assert.doesNotThrow(() => assertAnimationInstallSelection({ version, animation: { version: 'native-scene-animation/2', source: 'animations/catalog.json', skins: 'animations/skins.json' } }));
    for (const version of ['game-project/6', 'game-project/11'])
      assert.throws(() => assertAnimationInstallSelection({ version, animation: { version: 'native-scene-animation/2' } }));
    for (const version of ['native-scene-animation/1', 'native-scene-animation/3'])
      assert.throws(() => assertAnimationInstallSelection({ version: 'game-project/10', animation: { version, source: 'animations/catalog.json', skins: 'animations/skins.json' } }));
    assert.throws(() => assertAnimationInstallSelection({ version: 'game-project/10', animation: { version: 'native-scene-animation/2', source: 'animations/catalog.json' } }));
  });
  check('typed-remap-preserves-all-local-identities-and-fractional-clips', () => {
    next = prepareInstalledAnimation(fixture.content, admitted, [mesh], prepared, slot, mapId);
    const expected = structuredClone(fixture.source);
    expected.animationId = mapId(expected.animationId);
    expected.skins[0].meshResourceId = mesh.id;
    assert.deepEqual(next.source, expected);
    assert.equal(next.source.clips[1].durationTicks, 60.25);
    assert.equal(next.animation.sourceHash, hash(next.bytes));
    assert.notEqual(next.animation.sourceHash, fixture.content.animation!.sourceHash);
    assert(next.path.startsWith('animations/library/' + slot + '/'));
    for (const [p, b] of originalBytes) assert(fixture.files.get(p)!.equals(b));
    assert.equal(prepared.size, 3, 'Preparation does not mutate publisher state.');
  });
  check('remapped-source-is-relinked-and-extra-dependencies-rejected', () => {
    const bad = { ...mesh, source: { ...mesh.source, sourceHash: '0'.repeat(64) } };
    assert.throws(() => prepareInstalledAnimation(fixture.content, admitted, [bad], prepared, slot, mapId));
    const extra = new Map(prepared); extra.set('assets/unowned.json', json({}));
    assert.throws(() => prepareInstalledAnimation(fixture.content, admitted, [mesh], extra, slot, mapId));
  });
  check('removed-local-ids-and-old-hash-pins-are-explicit', () => {
    assert.deepEqual(removedAnimationReferences(next.bytes, next), []);
    const edited = structuredClone(next.source), removed = edited.clips.pop()!;
    const missing = removedAnimationReferences(next.bytes, { source: edited, bytes: json(edited) });
    for (const id of [removed.id, ...removed.tracks.flatMap(t => [t.id, ...t.keys.map(k => k.id)]), hash(next.bytes)])
      assert(missing.includes(id), id);
    assert(!missing.includes(edited.skins[0].id));
  });
  const owned: SharedAssetInstallation = {
    libraryId: 'library:neutral', assetId: 'asset:motion', revision: 1, releaseHash: 'a'.repeat(64), name: 'Neutral', kind: 'animation',
    resourceId: next!.source.animationId, identities: Object.fromEntries(ids), animation: next!.animation,
    assets: { [mesh.id]: hash(json(mesh)) }, runtime: { [mesh.id]: 'b'.repeat(64) },
    files: [...prepared, [next!.path, next!.bytes] as const].map(([path, bytes]) => ({ path, bytes: bytes.length, sha256: hash(bytes) })),
  };
  check('lock4-owns-only-the-selected-slot-and-source', () => {
    const root = join(out, 'lock'); mkdirSync(root);
    put(root, 'assets/library-lock.json', { version: 'shared-asset-lock/4', installations: [owned] });
    assert.deepEqual(readSharedAssetLock(root).installations[0], owned);
    for (const version of ['shared-asset-lock/1', 'shared-asset-lock/2', 'shared-asset-lock/3']) {
      put(root, 'assets/library-lock.json', { version, installations: [owned] });
      assert.throws(() => readSharedAssetLock(root));
    }
    const bad = structuredClone(owned); bad.animation!.sourcePath = 'animations/user.animation.json';
    bad.files.find(f => f.path === next.path)!.path = bad.animation!.sourcePath;
    put(root, 'assets/library-lock.json', { version: 'shared-asset-lock/4', installations: [bad] });
    assert.throws(() => readSharedAssetLock(root));
  });
  check('environment-install-keeps-lock4-without-scene-mutation', () => {
    const manager = new ProjectManager({ templateRoot: resolve('templates'), storageDirectory: join(out, 'manager'), engineVersion: '0.4.0-preview.1' });
    const project = manager.createProject({ parentDirectory: out, directoryName: 'project', name: 'Neutral', preset: 'empty-2d', initializeGit: false });
    manager.closeProject();
    put(project.root, 'assets/library-lock.json', { version: 'shared-asset-lock/4', installations: [owned] });
    const environment = defaultEnvironment(), bytes = json(environment), path = 'assets/env.environment.json';
    const release: SharedAssetRelease = { version: 'shared-asset-release/3', libraryId: 'library:env', assetId: 'asset:env', revision: 1,
      previousHash: null, createdAt: '2026-11-06T00:00:00Z', name: 'Env', tags: [], note: '', content: {
        kind: 'environment', resourceId: environment.presetId, assets: [], sourceGuards: [], sourceProject: null, provenance: [], payloadBytes: bytes.length,
        files: [{ path, bytes: bytes.length, sha256: hash(bytes) }],
      } };
    const plan = planEnvironmentInstall(project.root, release, hash(json(release)), new Map([[path, bytes]]), readSharedAssetLock(project.root));
    const lock = plan.after.find(f => f.path === 'assets/library-lock.json')!;
    assert.equal(JSON.parse(Buffer.from(lock.content!, lock.encoding).toString()).version, 'shared-asset-lock/4');
    assert(plan.after.every(f => !f.path.startsWith('scenes/') && !f.path.startsWith('scripts/') && !f.path.startsWith('animations/')));
  });
  check('large-animation-references-and-json-escaped-identities-protect-upgrade', () => {
    const root = join(out, 'refs-large'); mkdirSync(root);
    const path = 'animations/user.animation.json';
    const bytes = Buffer.from('{"padding":"' + ' '.repeat(3_570_000) + '","id":"clip:\\u0073econd"}');
    put(root, path, bytes);
    assert.throws(() => guardRemovedAssetReferences(root, ['clip:second'], new Set(), p => readFileSync(join(root, p))), /仍被项目引用/);
    put(root, path, json({ sourceHash: hash(next.bytes) }));
    assert.throws(() => guardRemovedAssetReferences(root, [hash(next.bytes)], new Set(), p => readFileSync(join(root, p))), /仍被项目引用/);
  });
  check('large-checked-bytes-enter-the-exact-transaction-guard', () => {
    const root = join(out, 'refs-guard'); mkdirSync(root);
    const path = 'animations/other.animation.json', value = json({ padding: ' '.repeat(3_570_000) }); put(root, path, value);
    const guarded = new Map<string, Buffer>();
    guardRemovedAssetReferences(root, ['clip:removed'], new Set(), p => { const b = readFileSync(join(root, p)); guarded.set(p, b); return b; });
    assert(guarded.get(path)!.equals(value));
    assert.throws(() => guardRemovedAssetReferences(root, ['clip:removed'], new Set(), () => json({ changed: true })), /检查期间发生变化/);
  });
  check('oversized-and-malformed-animation-reference-scans-fail-closed', () => {
    const root = join(out, 'refs-invalid'); mkdirSync(root);
    put(root, 'animations/large.animation.json', Buffer.alloc(4 * 1024 * 1024 + 1, 32));
    assert.throws(() => guardRemovedAssetReferences(root, ['clip:removed'], new Set(), () => null), /超过素材预算/);
    put(root, 'animations/large.animation.json', Buffer.from('{bad'));
    assert.throws(() => guardRemovedAssetReferences(root, ['clip:removed'], new Set(), () => null), /文件损坏/);
  });
  check('installer-version-and-stale-lock-reject-before-native-publication', () => {
    const root = join(out, 'reject-project'); mkdirSync(root);
    const release: SharedAssetRelease = { version: 'shared-asset-release/5', libraryId: 'library:neutral', assetId: 'asset:motion', revision: 1,
      previousHash: null, createdAt: '2026-11-06T00:00:00Z', name: 'Neutral', tags: [], note: '', content: fixture.content };
    const bytes = json(release), sourceRef = hash(bytes), base = '.aigame/local/shared-asset-inputs/' + sourceRef;
    put(root, base + '/release.json', bytes);
    for (const [path, value] of fixture.files) { assert(path); put(root, base + '/blobs/' + hash(value), value); }
    put(root, 'scripts/runtime.json', { version: 'game-project/10', animation: { version: 'native-scene-animation/1', source: 'animations/catalog.json' } });
    assert.throws(() => planSharedAssetInstall(root, root, { sourceRef, expectedInstalledHash: null }, noNative), /显式选择/);
    assert.throws(() => planSharedAssetInstall(root, root, { sourceRef, expectedInstalledHash: 'b'.repeat(64) }, noNative), /安装版本已变化/);
    assert(!existsSync(join(root, '.aigame/local/shared-asset-preparation')));
  });
  writeFileSync(join(out, 'result.json'), json({ status: 'PASS_PURE_TS_INSTALL_SCOPE', passed: cases.length, failed: 0, ignored: 0, cases,
    nativePublication: 'NOT_RUN', runtime: 'NOT_RUN', scope: 'Pure helper, source/link remap, ownership and reference safety. No mocked native success, scene instances or GPU qualification.' }));
} catch (error) {
  writeFileSync(join(out, 'failure.json'), json({ status: 'FAIL', cases, error: String(error), stack: error instanceof Error ? error.stack : null })); throw error;
}
