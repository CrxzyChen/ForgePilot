/// <reference types="node" />
/** Full-size character acceptance. Isolated artifacts only; never modifies the source project. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { AnimationImportService } from '../studio/animation/animation-import-service.ts';
import { planAnimationGlb } from '../studio/animation/animation-glb-plan.ts';
import { readGlbContainer } from '../studio/model/model-glb-container.ts';
import { prepareBudgetCharacterFixture } from './engine/project-budget-character-fixture.ts';

const mode = process.argv[2];
const deliveryPath = resolve(process.argv[3] ?? 'artifacts/studio-external-art-20261110/delivery.json');
const output = resolve(process.argv[4] ?? 'artifacts/project-budget-character-20261110/baseline');
assert(mode === '--baseline' || mode === '--prepare', 'Usage: node scripts/check-project-budget-character.ts <--baseline|--prepare> <delivery.json> <fresh-output>');
const scope = relative(resolve('artifacts'), output);
assert(scope && !scope.startsWith('..') && !isAbsolute(scope));
assert(!existsSync(output), 'Keep previous evidence; select a fresh output directory.');
mkdirSync(output, { recursive: true });
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(output, 'compute-service');
const hash = (bytes: string | Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const record = (name: string, value: unknown) => writeFileSync(join(output, `${name}.json`), JSON.stringify(value, null, 2));
const delivery = JSON.parse(readFileSync(deliveryPath, 'utf8'));
const inputBytes = readFileSync(delivery.candidatePath);
assert.equal(hash(inputBytes), delivery.candidateSha256);
const player = resolve(process.env.AIGAME_CHARACTER_PLAYER ?? 'target/debug/ai-game-player.exe');
const sourceCode = ['studio/animation/animation-import-service.ts', 'studio/animation/animation-import-snapshot.ts',
  'studio/animation/animation-resource-plan.ts', 'studio/compiler/native-animation-skins.ts',
  'studio/compiler/native-animation-delivery.ts', 'scripts/check-project-budget-character.ts'];
const sourceHashes = Object.fromEntries(sourceCode.map(path => [path, hash(readFileSync(path))]));
const { document } = readGlbContainer(inputBytes);
const glb = document as any;
const primitives = glb.meshes.flatMap((mesh: any) => mesh.primitives);
const sourceInventory = {
  path: delivery.candidatePath, sha256: hash(inputBytes), bytes: inputBytes.length,
  meshes: glb.meshes.length, primitives: primitives.length, materials: glb.materials.length,
  images: glb.images.length, skins: glb.skins.length,
  joints: glb.skins.map((skin: any) => skin.joints.length),
  vertices: primitives.reduce((sum: number, part: any) => sum + glb.accessors[part.attributes.POSITION].count, 0),
  triangles: primitives.reduce((sum: number, part: any) => sum + glb.accessors[part.indices].count / 3, 0),
  clips: glb.animations.map((clip: any) => ({ name: clip.name, channels: clip.channels.length, samplers: clip.samplers.length })),
  imageBytes: glb.images.map((image: any) => ({ name: image.name, mimeType: image.mimeType, bytes: glb.bufferViews[image.bufferView].byteLength })),
};
record('source-inventory', sourceInventory);
const project = new ProjectManager({ templateRoot: resolve('templates'), storageDirectory: join(output, 'studio'),
  engineVersion: '0.4.0-preview.1' }).createProject({ parentDirectory: output, directoryName: 'project',
  name: 'Complete character budget acceptance', preset: 'empty-3d', initializeGit: false });
const root = project.root;
// Existing ChangeSet source capture intentionally excludes .aigame local candidates.
// Stage unchanged selected input in the ordinary guarded source inventory, as animation import does.
const stagedPath = 'incoming/character.glb';
mkdirSync(dirname(join(root, stagedPath)), { recursive: true });
writeFileSync(join(root, stagedPath), inputBytes);
const args = {
  sourcePath: stagedPath, expectedSourceHash: hash(inputBytes), importId: 'import:complete-character-budget',
  animationId: 'animation:complete-character-budget', resourceId: 'mesh:complete-character-budget',
  modelId: 'model:complete-character-budget', name: 'Full MPFB character', ticksPerSecond: 60,
  missingNormals: 'reject', materialMode: 'standard-pbr',
};
const started = performance.now();
let failure: Record<string, unknown> | undefined;
try { if (mode === '--baseline') new AnimationImportService(root, player).inspect(args); }
catch (error) { failure = { code: (error as any).diagnostic?.code ?? (error as any).code, path: (error as any).diagnostic?.path ?? (error as any).path,
  message: error instanceof Error ? error.message : String(error) }; }
const plan = planAnimationGlb({ bytes: inputBytes, importId: args.importId, animationId: args.animationId,
  meshResourceId: args.resourceId, ticksPerSecond: args.ticksPerSecond, missingNormals: 'reject',
  materialMode: 'standard-pbr', inspectorExecutable: player });
assert(plan.result && plan.identity.mapping, JSON.stringify(plan.identity));
const normalized = plan.result.source;
if (mode === '--prepare') {
  try {
    const fixture = await prepareBudgetCharacterFixture({ root, output, player, importArgs: args,
      source: normalized, originalClipNames: glb.animations.map((clip: any) => clip.name) });
    record('prepared', { status: 'PREPARED_NOT_RUNTIME_QUALIFIED', root: fixture.root,
      sourceInventory, sourceHashes, playerHash: hash(readFileSync(player)), elapsedMs: performance.now() - started });
    console.log(JSON.stringify({ output, root: fixture.root, status: 'PREPARED_NOT_RUNTIME_QUALIFIED' }));
  } catch (error) {
    record('failure', { status: 'FAIL', code: (error as any).diagnostic?.code ?? (error as any).code,
      message: error instanceof Error ? error.message : String(error), stack: error instanceof Error ? error.stack : null });
    throw error;
  }
} else {
const baseline = { version: 'project-budget-character-baseline/1', status: 'EXPECTED_FAILURE_CAPTURED',
  scope: 'Full character authoring import; current rejection is preserved, not relaxed or counted as successful native runtime delivery.',
  sourceInventory, root, sourceHashes, playerHash: hash(readFileSync(player)), failure,
  elapsedMs: performance.now() - started,
  normalized: { skeletons: normalized.skeletons.length,
    bones: normalized.skeletons.reduce((sum, skeleton) => sum + skeleton.bones.length, 0),
    skins: normalized.skins.length, vertices: normalized.skins.reduce((sum, skin) => sum + skin.vertices.length, 0),
    clips: normalized.clips.length, compactSourceBytes: Buffer.byteLength(JSON.stringify(normalized)),
    prettySourceBytes: Buffer.byteLength(JSON.stringify(normalized, null, 2)),
    compactIdentityBytes: Buffer.byteLength(JSON.stringify(plan.identity.mapping)),
    prettyIdentityBytes: Buffer.byteLength(JSON.stringify(plan.identity.mapping, null, 2)) },
  sourceUnchanged: hash(readFileSync(delivery.candidatePath)) === sourceInventory.sha256,
};
record('baseline', baseline);
assert.equal(failure?.code, 'ANIMATION_SNAPSHOT_BUDGET', 'Freeze the observed rejection rather than accepting an unrelated error.');
assert(baseline.sourceUnchanged);
console.log(JSON.stringify({ output, failure, normalized: baseline.normalized }));
}
