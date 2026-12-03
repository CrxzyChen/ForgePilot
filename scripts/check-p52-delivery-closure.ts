import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { animationDeliveryClosure } from '../studio/animation/animation-delivery-closure.ts';

const output = mkdtempSync(resolve('artifacts/p52-delivery-closure-'));
const inspector = resolve('target/debug/ai-game-player.exe');
const results = [];
for (const [index, fixturePath] of process.argv.slice(2).entries()) {
  const fixture = JSON.parse(readFileSync(fixturePath, 'utf8'));
  const root = fixture.root;
  const manifest = JSON.parse(readFileSync(join(root, 'project.aigame.json'), 'utf8'));
  const scene = JSON.parse(readFileSync(join(root, manifest.entry.scene), 'utf8'));
  if (fixture.snapshot) for (const drawable of fixture.snapshot.payload.drawables) {
    if (!drawable.animation) continue;
    const object = scene.objects.find((o: {id: string}) => o.id === drawable.objectId);
    const component = object?.components.find((c: {id: string}) => c.id === drawable.id);
    assert(component, 'Snapshot binding must address an existing authored component');
    for (const field of ['animation', 'morph', 'constraints', 'animationLod', 'boneLod', 'rootMotion'])
      if (drawable[field] !== undefined) component.data[field] = drawable[field];
  }
  const plan = animationDeliveryClosure(root, [scene], inspector);
  assert(plan.bindings.length > 0);
  assert(plan.files.some(f => f.path.endsWith('.animation.json')));
  assert.equal(plan.externalGlb.animationIncluded, false);
  const clean = join(output, `clean-${index}`);
  for (const file of plan.files) {
    const destination = join(clean, file.path);
    mkdirSync(dirname(destination), {recursive: true});
    copyFileSync(join(root, file.path), destination);
  }
  // No project metadata, .aigame, staging input or other original files are available here.
  const rebuilt = animationDeliveryClosure(clean, [scene], inspector);
  assert.deepEqual(rebuilt, plan);
  const assetManifestPath = join(clean, 'assets/asset-manifest.json');
  const assetManifest = JSON.parse(readFileSync(assetManifestPath, 'utf8'));
  const included = new Set(plan.files.map(f => f.path));
  assetManifest.assets = assetManifest.assets.filter((a: {path: string; source?: {path?: string}}) =>
    included.has(a.path) || (a.source?.path && included.has(a.source.path)));
  writeFileSync(assetManifestPath, JSON.stringify(assetManifest));
  const filtered = animationDeliveryClosure(clean, [scene], inspector);
  assert.deepEqual(filtered.bindings, plan.bindings);
  assert.deepEqual(filtered.files.filter(f => f.path !== 'assets/asset-manifest.json'), plan.files.filter(f => f.path !== 'assets/asset-manifest.json'));
  const dependency = plan.files.find(f => f.path.endsWith('.animation.json'))!;
  const original = readFileSync(join(clean, dependency.path));
  writeFileSync(join(clean, dependency.path), '{}');
  assert.throws(() => animationDeliveryClosure(clean, [scene], inspector));
  writeFileSync(join(clean, dependency.path), original);
  results.push({fixturePath, originalRoot: root, cleanRoot: clean, plan,
    inputKind: fixture.snapshot ? 'verified-runtime-snapshot-bindings' : 'authored-scene',
    cleanRebuildExact: true, filteredManifestRebuildExact: true, corruptSourceRejected: true});
}
writeFileSync(join(output, 'result.json'), JSON.stringify({passed: true, results,
  scope: 'Dependency-only clean-directory reconstruction; no player package created, no runtime rendering or launch claimed.'}, null, 2));
console.log(`PASS animation dependency-only clean reconstruction and corrupt source rejection: ${output}`);
