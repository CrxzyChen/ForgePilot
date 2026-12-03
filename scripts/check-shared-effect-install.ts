import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { sharedEffectFixture } from './shared-effect-fixture.ts';
import { validateSharedEffect } from '../studio/asset-library/effect.ts';
import { assertEffectInstallSelection, prepareInstalledEffect, removedEffectReferences } from '../studio/asset-library/effect-install.ts';
import { guardRemovedAssetReferences } from '../studio/asset-library/references.ts';
import { readSharedAssetLock, planSharedAssetInstall } from '../studio/asset-library/project-install.ts';
import { planEnvironmentInstall } from '../studio/asset-library/environment-install.ts';
import { defaultEnvironment } from '../studio/environment/preset.ts';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { parseModelRecipe } from '../studio/model/model-recipe.ts';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { hash, json } from '../studio/asset-library/files.ts';
import type { SharedAssetInstallation, SharedAssetRelease } from '../studio/contracts/shared-assets.ts';

const out = resolve(process.argv[2] ?? 'artifacts/shared-effect-install-' + Date.now());
assert(!existsSync(out), 'Use a new evidence directory.');
mkdirSync(out, { recursive: true });
const cases: Array<{ id: string; status: 'PASS' }> = [];
function check(id: string, run: () => void) { run(); cases.push({ id, status: 'PASS' }); console.log('PASS', id); }
function put(root: string, path: string, bytes: Buffer | unknown) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), Buffer.isBuffer(bytes) ? bytes : json(bytes));
}
const noNative = join(out, 'NATIVE_MUST_NOT_RUN.exe');
try {
  const fixture = sharedEffectFixture(), admitted = validateSharedEffect(fixture.content, fixture.files);
  const originals = new Map([...fixture.files].map(([path, bytes]) => [path, Buffer.from(bytes)]));
  const slot = hash('library:neutral/asset:effect').slice(0, 24);
  const ids = new Map<string, string>();
  const mapId = (id: string) => { let mapped = ids.get(id); if (!mapped) { mapped = 'copy:' + hash(id).slice(0, 24); ids.set(id, mapped); } return mapped; };
  const model = parseModelRecipe(fixture.files.get(fixture.modelPath)!.toString('utf8'));
  model.modelId = mapId(model.modelId);
  const modelPath = 'models/library/' + slot + '/neutral.model.json', modelBytes = json(model), glb = exportModelGlb(modelBytes.toString('utf8'));
  const originPath = 'assets/provenance/library-' + slot + '.json';
  const mesh = { ...fixture.content.assets.find(a => a.kind === 'mesh')!, id: mapId(fixture.source.layers[0].meshResourceId),
    path: 'assets/library/' + slot + '/mesh.glb', bytes: glb.bytes.length, sha256: hash(glb.bytes), provenancePath: originPath,
    source: { type: 'model-recipe', path: modelPath, modelId: model.modelId, sourceHash: hash(modelBytes) } };
  const originalAudio = fixture.content.assets.find(a => a.kind === 'audio')!,
    audio = { ...originalAudio, id: mapId(originalAudio.id), path: 'assets/library/' + slot + '/audio/neutral.wav', provenancePath: originPath };
  const prepared = new Map([[modelPath, modelBytes], [mesh.path, glb.bytes], [audio.path, fixture.files.get(originalAudio.path)!], [originPath, json({ version: 'shared-asset-origin/1' })]]);
  let next: ReturnType<typeof prepareInstalledEffect>;
  check('explicit-project-render-and-audio-selection', () => {
    const selected = { version: 'game-project/10', rendering: { version: 'native-scene-render/1' }, audio: { version: 'native-scene-audio/2' } };
    assert.doesNotThrow(() => assertEffectInstallSelection(selected, true));
    assert.doesNotThrow(() => assertEffectInstallSelection({ ...selected, audio: undefined }, false));
    assert.throws(() => assertEffectInstallSelection({ ...selected, audio: undefined }, true));
    assert.throws(() => assertEffectInstallSelection({ ...selected, version: 'game-project/9' }, true));
    assert.throws(() => assertEffectInstallSelection({ ...selected, rendering: { version: 'native-scene-render/2' } }, true));
    assert.throws(() => assertEffectInstallSelection({ ...selected, rendering: { version: 'native-scene-render/1', cameraExposure: 'wrong' } }, true));
    assert.throws(() => assertEffectInstallSelection({ ...selected, rendering: { version: 'native-scene-render/1', unrecognized: true } }, true));
  });
  check('typed-remap-retains-cues-parameters-audio-and-source-independence', () => {
    next = prepareInstalledEffect(fixture.content, admitted, [mesh, audio], prepared, slot, mapId);
    const expected = structuredClone(fixture.source);
    expected.effectId = mapId(expected.effectId);
    for (const cue of expected.layers) cue.meshResourceId = mapId(cue.meshResourceId);
    for (const cue of expected.audio) cue.clipResourceId = mapId(cue.clipResourceId);
    assert.deepEqual(next.source, expected);
    assert.equal(next.effect.sourceHash, hash(next.bytes));
    assert.notEqual(hash(next.bytes), fixture.content.effect!.sourceHash);
    assert.equal(prepared.size, 4);
    for (const [path, bytes] of originals) assert(fixture.files.get(path)!.equals(bytes));
  });
  check('remapped-source-revalidates-full-closure', () => {
    assert.throws(() => prepareInstalledEffect(fixture.content, admitted, [mesh], prepared, slot, mapId));
    const extra = new Map(prepared); extra.set('assets/extra.json', json({}));
    assert.throws(() => prepareInstalledEffect(fixture.content, admitted, [mesh, audio], extra, slot, mapId));
    assert.throws(() => prepareInstalledEffect(fixture.content, admitted, [{ ...mesh, source: { ...mesh.source, sourceHash: '0'.repeat(64) } }, audio], prepared, slot, mapId));
  });
  check('changed-source-hash-and-removed-cues-protect-applied-instances', () => {
    assert.deepEqual(removedEffectReferences(next!.bytes, next!), []);
    const changed = structuredClone(next!.source), removed = changed.lights.pop()!;
    const refs = removedEffectReferences(next!.bytes, { bytes: json(changed), source: changed });
    assert(refs.includes(removed.id)); assert(refs.includes(hash(next!.bytes)));
    assert(!refs.includes(changed.layers[0].id));
  });
  const owned: SharedAssetInstallation = { libraryId: 'library:neutral', assetId: 'asset:effect', revision: 1,
    releaseHash: 'a'.repeat(64), name: 'Effect', kind: 'effect', resourceId: next!.source.effectId,
    identities: Object.fromEntries(ids), effect: next!.effect,
    assets: { [mesh.id]: hash(json(mesh)), [audio.id]: hash(json(audio)) }, runtime: { [mesh.id]: 'b'.repeat(64), [audio.id]: 'c'.repeat(64) },
    files: [...prepared, [next!.path, next!.bytes] as const].map(([path, bytes]) => ({ path, bytes: bytes.length, sha256: hash(bytes) })) };
  check('lock5-enforces-effect-ownership-and-rejects-old-envelopes', () => {
    const root = join(out, 'lock'); mkdirSync(root);
    put(root, 'assets/library-lock.json', { version: 'shared-asset-lock/5', installations: [owned] });
    assert.deepEqual(readSharedAssetLock(root).installations[0], owned);
    for (const version of [1, 2, 3, 4]) {
      put(root, 'assets/library-lock.json', { version: 'shared-asset-lock/' + version, installations: [owned] });
      assert.throws(() => readSharedAssetLock(root));
    }
    const bad = structuredClone(owned); bad.effect!.sourcePath = 'effects/unowned.effect.json';
    bad.files.find(f => f.path === next!.path)!.path = bad.effect!.sourcePath;
    put(root, 'assets/library-lock.json', { version: 'shared-asset-lock/5', installations: [bad] });
    assert.throws(() => readSharedAssetLock(root));
  });
  check('environment-install-preserves-lock5', () => {
    const manager = new ProjectManager({ templateRoot: resolve('templates'), storageDirectory: join(out, 'manager'), engineVersion: '0.4.0-preview.1' });
    const project = manager.createProject({ parentDirectory: out, directoryName: 'project', name: 'Neutral', preset: 'empty-2d', initializeGit: false }); manager.closeProject();
    const environment = defaultEnvironment(), bytes = json(environment), path = 'assets/env.environment.json';
    const release: SharedAssetRelease = { version: 'shared-asset-release/3', libraryId: 'library:env', assetId: 'asset:env', revision: 1,
      previousHash: null, createdAt: '2026-11-06T00:00:00Z', name: 'Env', tags: [], note: '', content: { kind: 'environment', resourceId: environment.presetId,
        assets: [], sourceGuards: [], sourceProject: null, provenance: [], payloadBytes: bytes.length, files: [{ path, bytes: bytes.length, sha256: hash(bytes) }] } };
    put(project.root, 'assets/library-lock.json', { version: 'shared-asset-lock/5', installations: [owned] });
    const plan = planEnvironmentInstall(project.root, release, hash(json(release)), new Map([[path, bytes]]), readSharedAssetLock(project.root));
    const lock = plan.after.find(f => f.path === 'assets/library-lock.json')!;
    assert.equal(JSON.parse(Buffer.from(lock.content!, lock.encoding).toString()).version, 'shared-asset-lock/5');
    assert(plan.after.every(f => !/^(scenes|scripts|effects)\//.test(f.path)));
  });
  check('effect-references-have-bounded-exact-transaction-guards', () => {
    const root = join(out, 'refs'); mkdirSync(root);
    const path = 'effects/other.effect.json'; put(root, path, json({ sourceHash: hash(next!.bytes) }));
    assert.throws(() => guardRemovedAssetReferences(root, [hash(next!.bytes)], new Set(), p => readFileSync(join(root, p))), /仍被项目引用/);
    put(root, path, json({ effectId: 'effect:other' }));
    const guarded = new Map<string, Buffer>();
    guardRemovedAssetReferences(root, ['effect:removed'], new Set(), p => { const b = readFileSync(join(root, p)); guarded.set(p, b); return b; });
    assert(guarded.get(path)!.equals(readFileSync(join(root, path))));
    assert.throws(() => guardRemovedAssetReferences(root, ['effect:removed'], new Set(), () => json({ changed: true })), /检查期间发生变化/);
    put(root, path, Buffer.alloc(256 * 1024 + 1, 32));
    assert.throws(() => guardRemovedAssetReferences(root, ['effect:removed'], new Set(), () => null), /超过素材预算/);
  });
  check('stale-lock-and-incompatible-runtime-reject-before-publication', () => {
    const root = join(out, 'reject-project'); mkdirSync(root);
    const release: SharedAssetRelease = { version: 'shared-asset-release/6', libraryId: 'library:neutral', assetId: 'asset:effect', revision: 1,
      previousHash: null, createdAt: '2026-11-06T00:00:00Z', name: 'Neutral', tags: [], note: '', content: fixture.content };
    const encoded = json(release), sourceRef = hash(encoded), base = '.aigame/local/shared-asset-inputs/' + sourceRef;
    put(root, base + '/release.json', encoded);
    for (const value of fixture.files.values()) put(root, base + '/blobs/' + hash(value), value);
    put(root, 'scripts/runtime.json', { version: 'game-project/10', rendering: { version: 'native-scene-render/1' } });
    assert.throws(() => planSharedAssetInstall(root, root, { sourceRef, expectedInstalledHash: null }, noNative), /显式选择/);
    assert.throws(() => planSharedAssetInstall(root, root, { sourceRef, expectedInstalledHash: 'b'.repeat(64) }, noNative), /安装版本已变化/);
    assert(!existsSync(join(root, '.aigame/local/shared-asset-preparation')));
  });
  writeFileSync(join(out, 'result.json'), json({ status: 'PASS_PURE_INSTALL_SCOPE', passed: cases.length, failed: 0, ignored: 0, cases,
    scope: 'Typed source remap, bounded ownership/references and failure before native publication. Actual native publish, ChangeSet apply and running effects NOT_RUN.' }));
} catch (error) {
  writeFileSync(join(out, 'failure.json'), json({ status: 'FAIL', cases, error: String(error), stack: error instanceof Error ? error.stack : null })); throw error;
}
