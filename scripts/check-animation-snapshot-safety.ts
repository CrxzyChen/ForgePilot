import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { neutralAnimationGlb } from './r10/neutral-animation-glb.ts';
import { prepareAnimationImportSnapshot, verifyAnimationImportSnapshot } from '../studio/animation/animation-import-snapshot.ts';
import { rebuildAnimationImport } from '../studio/animation/animation-import-query.ts';
import { ANIMATION_RESOURCE_SAFETY, type AnimationSnapshotVersion } from '../studio/contracts/animation-resource-safety.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';

const root = mkdtempSync(resolve('artifacts/animation-snapshot-safety-'));
const hash = (value: Uint8Array | string) => createHash('sha256').update(value).digest('hex');
const cases: { name: string; passed: boolean }[] = [];
function check(name: string, run: () => void) { run(); cases.push({ name, passed: true }); }
const neutral = neutralAnimationGlb(4);
let referenceSource: unknown;
for (const version of ['1.0.0', '1.1.0', '2.0.0'] as AnimationSnapshotVersion[]) {
  check(`strict-roundtrip-${version}`, () => {
    const prepared = prepareAnimationImportSnapshot({
      bytes: neutral, importId: 'import:safety-neutral', animationId: 'animation:safety-neutral',
      meshResourceId: 'mesh:safety-neutral', ticksPerSecond: 60, missingNormals: 'reject',
      snapshotVersion: version, ...(version === '1.0.0' ? {} : { materialMode: 'standard-pbr' as const }),
    });
    assert(prepared.bundle && prepared.plan.result);
    const bundle = prepared.bundle;
    verifyAnimationImportSnapshot(bundle, bundle.descriptorHash);
    if (referenceSource) assert.deepEqual(prepared.plan.result.source, referenceSource);
    else referenceSource = prepared.plan.result.source;
    const project = join(root, version);
    for (const file of bundle.files) {
      mkdirSync(dirname(join(project, file.path)), { recursive: true });
      writeFileSync(join(project, file.path), file.content);
    }
    assert.deepEqual(rebuildAnimationImport(project, {
      descriptorPath: bundle.descriptorPath, expectedDescriptorHash: bundle.descriptorHash,
    }).imported.source, prepared.plan.result.source);
    // Forged version has a matching descriptor hash; version validation must reject it itself.
    const descriptor = { ...bundle.descriptor, schemaVersion: '99.0.0' };
    const invalid = Buffer.from(JSON.stringify(descriptor));
    writeFileSync(join(project, bundle.descriptorPath), invalid);
    assert.throws(() => rebuildAnimationImport(project, {
      descriptorPath: bundle.descriptorPath, expectedDescriptorHash: hash(invalid),
    }), /Invalid snapshot metadata/);
    writeFileSync(join(project, bundle.descriptorPath), bundle.files.find(f => f.path === bundle.descriptorPath)!.content);
    const sourceFile = bundle.files.find(f => f.path === bundle.descriptor.animation.path)!;
    const corrupt = Buffer.from(sourceFile.content); corrupt[1] ^= 1;
    writeFileSync(join(project, sourceFile.path), corrupt);
    assert.throws(() => rebuildAnimationImport(project, {
      descriptorPath: bundle.descriptorPath, expectedDescriptorHash: bundle.descriptorHash,
    }), /Snapshot file changed/);
    writeFileSync(join(project, sourceFile.path), sourceFile.content);
  });
}
check('unknown-material-contract-rejected-before-import', () => {
  assert.throws(() => prepareAnimationImportSnapshot({ bytes: neutral, importId: 'import:bad',
    animationId: 'animation:bad', meshResourceId: 'mesh:bad', ticksPerSecond: 60,
    snapshotVersion: '1.0.0', materialMode: 'standard-pbr' }), /Unsupported snapshot version/);
});
check('semantic-source-safety-not-project-overridable', () => {
  assert.throws(() => parseAnimationSource(' '.repeat(ANIMATION_RESOURCE_SAFETY.sourceBytes + 1)), /64 MiB/);
});
if (process.argv.includes('--character')) {
  check('complete-character-large-source-and-identities-roundtrip', () => {
    const delivery = JSON.parse(readFileSync(resolve('artifacts/studio-external-art-20261110/delivery.json'), 'utf8'));
    const bytes = readFileSync(delivery.candidatePath);
    assert.equal(hash(bytes), delivery.candidateSha256);
    const prepared = prepareAnimationImportSnapshot({ bytes, importId: 'import:mpfb-safety',
      animationId: 'animation:mpfb-safety', meshResourceId: 'mesh:mpfb-safety', ticksPerSecond: 60,
      snapshotVersion: '2.0.0', materialMode: 'standard-pbr', missingNormals: 'reject',
      inspectorExecutable: resolve('target/debug/ai-game-player.exe') });
    assert(prepared.bundle && prepared.plan.result);
    const bundle = prepared.bundle;
    assert(bundle.descriptor.animation.bytes > 4 * 1024 * 1024);
    assert(bundle.descriptor.mapping.bytes > 4 * 1024 * 1024);
    assert.equal(prepared.plan.result.source.skins.length, 9);
    assert.equal(prepared.plan.result.source.clips.length, 4);
    verifyAnimationImportSnapshot(bundle, bundle.descriptorHash);
    const project = join(root, 'character');
    for (const file of bundle.files) {
      mkdirSync(dirname(join(project, file.path)), { recursive: true });
      writeFileSync(join(project, file.path), file.content);
    }
    const rebuilt = rebuildAnimationImport(project, {
      descriptorPath: bundle.descriptorPath, expectedDescriptorHash: bundle.descriptorHash,
    }, resolve('target/debug/ai-game-player.exe'));
    assert.deepEqual(rebuilt.imported.source, prepared.plan.result.source);
    // Old contracts cannot be relabeled to make the larger data silently legal.
    const old = Buffer.from(JSON.stringify({ ...bundle.descriptor, schemaVersion: '1.1.0' }));
    writeFileSync(join(project, bundle.descriptorPath), old);
    assert.throws(() => rebuildAnimationImport(project, {
      descriptorPath: bundle.descriptorPath, expectedDescriptorHash: hash(old),
    }), /Invalid or duplicate file record/);
    writeFileSync(join(project, bundle.descriptorPath), bundle.files.find(f => f.path === bundle.descriptorPath)!.content);
    writeFileSync(join(root, 'character-metrics.json'), JSON.stringify({
      sourceHash: hash(bytes), sourceBytes: bundle.descriptor.animation.bytes,
      identityBytes: bundle.descriptor.mapping.bytes,
      skins: prepared.plan.result.source.skins.length, clips: prepared.plan.result.source.clips.length,
      snapshotBytes: bundle.files.reduce((sum, f) => sum + f.bytes, 0),
    }, null, 2));
  });
}
writeFileSync(join(root, 'result.json'), JSON.stringify({ passed: true, cases }, null, 2));
console.log(JSON.stringify({ root, passed: cases.length, cases }));
