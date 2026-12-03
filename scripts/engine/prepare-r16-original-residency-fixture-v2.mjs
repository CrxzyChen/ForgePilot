// Recreate the original selected fixture through current project/SDK admission.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createSelectedRenderAnimationFixture } from './selected-render-animation-fixture.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';

const config = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const digest = path => createHash('sha256').update(readFileSync(path)).digest('hex');
for (const [path, expected] of Object.entries(config.inputs)) assert.equal(digest(path), expected, path);
const put = (name, value) => {
  const path = join(config.output, name);
  assert(!existsSync(path), path);
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  return path;
};
const fixture = createSelectedRenderAnimationFixture(config.output);
assert.equal(fixture.manifest.version, 'game-project/9');
assert.equal(fixture.renderSelection, 'native-scene-render/1');
assert.equal(fixture.animationSelection, 'native-scene-animation/2');
assert.equal(fixture.targetAnimation3, 'NOT_IMPLEMENTED_UNAVAILABLE');
const sdk = join(fixture.root, 'scripts/game-sdk.d.ts');
assert(existsSync(sdk), 'CURRENT_PROJECT_SDK_DECLARATION_MISSING');
const session = await NativeProjectSession.open(fixture.root, config.executable, { render: true });
const pid = session.pid;
assert(Number.isSafeInteger(pid) && pid > 0);
put('native-session-started.json', { pid, executable: config.executable, root: fixture.root });
let snapshot;
try {
  for (let tick = 0; tick < 150; tick++) assert.equal((await session.advance([[]])).failure, null);
  snapshot = session.renderSnapshot(1, 150);
  assert.equal(snapshot.tick, 150);
  assert.equal(snapshot.payload.drawables.length, 640);
  const animated = snapshot.payload.drawables.filter(d => d.animation?.schemaVersion === '1.9.0');
  assert.equal(animated.length, 128);
  assert(animated.every(d => d.animation.state.clipId === 'clip:walk'));
} finally {
  await session.close();
  put('native-session-closed.json', { pid, pidAfterClose: session.pid ?? null });
}
const diagnosticPidAfterClose = session.pid ?? null;
assert.throws(() => process.kill(pid, 0), error => error.code === 'ESRCH');
for (const [path, expected] of Object.entries(config.inputs)) assert.equal(digest(path), expected, path);
const snapshotFile = put('sdk150.json', snapshot);
const manifestFile = put('device-fixture.json', { root: fixture.root, snapshot: snapshotFile });
const result = {
  identity: 'r16-fresh-original-selected-fixture/2', status: 'PASS_FRESH_CURRENT_PROJECT_BASIC_ANIMATION_FIXTURE_ONLY',
  nativePid: pid, diagnosticPidAfterClose, nativePidAbsentAfterClose: true, ticks: 150, drawables: 640, selectedAnimatedDrawables: 128,
  clipAfterOriginalTick120Control: 'clip:walk', root: fixture.root, snapshot: snapshotFile, manifest: manifestFile,
  currentInstalledSdkDeclaration: { path: sdk, sha256: digest(sdk) },
  currentSdkTemplate: JSON.parse(readFileSync(config.sdkTemplate, 'utf8')),
  selections: { project: fixture.manifest.version, rendering: fixture.renderSelection,
    animation: fixture.animationSelection, controller3: fixture.targetAnimation3 },
  inputHashes: config.inputs, generatedFiles: Object.fromEntries(fixture.files.map(path => [path, digest(path)])),
  historicalProjectCopied: false, currentBasicSdkAdmissionObserved: true,
  ordinaryTwoHostPlayerPixels: 'NOT_RUN', full600FrameQualification: 'NOT_RUN', formalAdmission: false,
};
put('producer-result.json', result);
console.log(JSON.stringify({ status: result.status, nativePid: pid, ticks: 150, drawables: 640, selectedAnimated: 128,
  manifest: manifestFile, historicalProjectCopied: false, nativePidAbsentAfterClose: true }));
