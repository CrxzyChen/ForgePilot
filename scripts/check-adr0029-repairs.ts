import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodeUtf8Fatal, utf8ByteLength } from '../studio/contracts/utf8.ts';
import { decodeNativeGameReply } from '../studio/contracts/native-game-host.ts';
import { validSceneObserverCamera } from '../studio/contracts/scene-render-preview.ts';
import { currentEvolutionInputs, schemaPredecessor, typedPredecessor, validateCurrentSdk } from './r10/current-contract-evolution.ts';
import { neutralGameplayProjection, previousCompilerDefinition, previousPlayerPackage } from './r10/current-output-evolution.ts';
import { runArchitectureGate } from './r10/evidence.ts';
import { digest } from './r10/architecture-inventory.ts';
import register from '../docs/design/ADR0029-CURRENT-EVOLUTION.json' with { type: 'json' };

runArchitectureGate('ADR0029-REPAIR', [
  { id: 'ADR0029-UTF8', run() {
    const encoder = new TextEncoder(), decoder = new TextDecoder('utf-8', { fatal: true });
    const texts = ['', '\ufeff文本🙂', 'a\ud800b\udc00c', '\ud83d\ude42', 'x'.repeat(70000)];
    for (let unit = 0; unit <= 0xffff; unit++) texts.push(String.fromCharCode(unit));
    for (const text of texts) {
      const bytes = encoder.encode(text);
      assert.equal(utf8ByteLength(text), bytes.length);
      assert.equal(decodeUtf8Fatal(bytes), decoder.decode(bytes));
    }
    for (let value = 0; value <= 0xffff; value++) {
      const bytes = new Uint8Array([value >> 8, value & 255]);
      let expected: string;
      try { expected = decoder.decode(bytes); }
      catch { assert.throws(() => decodeUtf8Fatal(bytes), TypeError); continue; }
      assert.equal(decodeUtf8Fatal(bytes), expected);
    }
    for (const bytes of [[0xe0,0x80,0x80],[0xed,0xa0,0x80],[0xf4,0x90,0x80,0x80],[0xf0,0x9f,0x99],[0xff]])
      assert.throws(() => decodeUtf8Fatal(new Uint8Array(bytes)), TypeError);
    const reply = { protocol: 'native-game-host/1', owner: 'owner:fixture', sequence: 0, status: 'FAILED', state: null, error: '诊断🙂' };
    assert.deepEqual(decodeNativeGameReply(encoder.encode('\ufeff'+JSON.stringify(reply)), reply.owner), reply);
    assert.throws(() => decodeNativeGameReply(new Uint8Array([0xff]), reply.owner), { code: 'NATIVE_GAME_HOST_PROTOCOL' });
    assert.throws(() => decodeNativeGameReply(new Uint8Array(8193), reply.owner), { code: 'NATIVE_GAME_HOST_PROTOCOL' });
    const camera = { id: 'camera:fixture', space: '3d', primary: true, worldMatrix: [1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1] };
    assert(validSceneObserverCamera(camera));
    assert(!validSceneObserverCamera({ ...camera, id: '🙂'.repeat(3000) }));
    return { allUtf16CodeUnits: 65536, allTwoByteInputs: 65536, bomAndFatalDecodePreserved: true, actualHostAndCameraAdmission: true };
  } },
  { id: 'ADR0029-EVOLUTION', run() {
    for (const row of register.schemas) {
      const bytes = readFileSync(row.path);
      assert(schemaPredecessor(row.path, bytes));
      const mutation = JSON.parse(bytes.toString()); mutation.additionalProperties = true;
      assert.throws(() => schemaPredecessor(row.path, Buffer.from(JSON.stringify(mutation))));
    }
    const protocol = readFileSync(register.typed.path, 'utf8');
    assert(typedPredecessor(register.typed.path, protocol));
    assert.throws(() => typedPredecessor(register.typed.path, protocol.replace("sequence: number", "sequence: string")));
    const sdk = validateCurrentSdk();
    assert.throws(() => validateCurrentSdk(readFileSync(register.sdk.path, 'utf8').replace('getState():', 'getStateDeleted():')));
    return { schemas: register.schemas.length, sdk, unexpectedSchemaTypeAndSdkChangesRejected: true };
  } },
  { id: 'ADR0029-OUTPUTS', run() {
    const fixture = JSON.parse(readFileSync('artifacts/r10-architecture/compiler-before/fixtures.json', 'utf8'))[0];
    const old = JSON.parse(readFileSync(fixture.baseline, 'utf8'));
    const budget = { version: 'resource-budget/1', projectScale: 'small', targetDevice: 'integrated', limits: { animationSourceResidentBytes: 67108864, animationModelResidentBytes: 67108864, animationDecodedResidentBytes: 134217728, gpuResidentBytes: 805306368 } };
    const sceneSource = { format: 'native-scene-source/1', sceneId: old.definition.scene.id, path: fixture.manifest.entry.scene, sourceSha256: digest(readFileSync(join(fixture.root, fixture.manifest.entry.scene))) };
    const current = { ...old.definition, resourceBudget: budget, sceneSource };
    assert.deepEqual(previousCompilerDefinition(current, fixture.root, sceneSource.path), old.definition);
    assert.throws(() => previousCompilerDefinition({ ...current, sceneSource: { ...sceneSource, sourceSha256: '0'.repeat(64) } }, fixture.root, sceneSource.path));
    assert.throws(() => previousCompilerDefinition({ ...current, resourceBudget: { ...budget, limits: { ...budget.limits, gpuResidentBytes: 1 } } }, fixture.root, sceneSource.path));
    const unexpected = previousCompilerDefinition({ ...current, unexpected: true }, fixture.root, sceneSource.path);
    assert.notDeepEqual(unexpected, old.definition, 'Unregistered fields survive normalization and fail the original full snapshot assertion');
    const streaming = { version: 'native-static-stream-observation/1', scope: 'static-visual-resources only; authoritative activity and physics residency have independent owners', residentCells: [], residentMembers: 0, entered: 0, left: 0, members: 0, metadataBytes: 0 };
    assert.deepEqual(neutralGameplayProjection({ activeSceneId: 'fixture:scene', streaming }), { activeSceneId: 'fixture:scene' });
    assert.throws(() => neutralGameplayProjection({ streaming: { ...streaming, members: 1 } }));
    assert.throws(() => previousPlayerPackage(old.package, fixture.root, sceneSource.sceneId, sceneSource.path));
    return { wrongSourceBudgetVersionAndNonemptyStreamingRejected: true, unregisteredFieldsNeverDropped: true };
  } },
], [
  'scripts/check-adr0029-repairs.ts', ...currentEvolutionInputs,
  'scripts/r10/current-output-evolution.ts', 'scripts/r10/evidence.ts',
  'studio/contracts/utf8.ts', 'studio/contracts/native-game-host.ts', 'studio/contracts/scene-render-preview.ts',
  register.sdk.path, register.typed.path, ...register.schemas.map(row => row.path),
], { scope: 'Exact contract evolution and behavior-preserving host independence; no performance qualification' });
