/** N14 execution of the original full-character assertions using the current 8-frame host contract. Original historical script remains unchanged. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import { prepareNativeProjectDefinition } from '../studio/compiler/native-project-loader.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import type { AnimationSceneBinding } from '../studio/contracts/animation-bindings.ts';

const fixturePath = resolve(process.argv[2] ?? '');
const output = resolve(process.argv[3] ?? '');
const binary = resolve(process.argv[4] ?? 'target/debug/game-runtime.exe');
assert(process.argv[2] && process.argv[3], 'Pass fixture.json and a fresh result directory.');
const fixture = JSON.parse(readFileSync(fixturePath, 'utf8'));
for (const path of [fixture.root, output]) {
  const scope = relative(resolve('artifacts'), path);
  assert(scope && !scope.startsWith('..') && !isAbsolute(scope));
}
assert(!existsSync(output)); mkdirSync(output, { recursive: true });
const root = fixture.root as string;
const hash = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');
const report: any = { version: 'project-budget-character-session/1', status: 'RUNNING',
  root, binary, hashes: { fixture: hash(readFileSync(fixturePath)), binary: hash(readFileSync(binary)) }, cases: [] };
async function advanceFrames(active: Awaited<ReturnType<typeof NativeSessionHost.open>>, count: number) {
  let result: Awaited<ReturnType<typeof active.advance>> | undefined;
  for (let done = 0; done < count; done += 8) {
    result = await active.advance(Array.from({ length: Math.min(8, count - done) }, () => []));
    if (result.failure) return result;
  }
  return result!;
}
let host: Awaited<ReturnType<typeof NativeSessionHost.open>> | undefined;
const registry = new StudioCommandRegistry({ projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe') });
const changes = new StudioChangeSetService({ projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe'),
  registry, defaultReviewProtocol: 'changeset-review/2' });
async function check(name: string, operation: () => Promise<unknown> | unknown) {
  const started = performance.now();
  const details = await operation(); report.cases.push({ name, status: 'PASS', elapsedMs: performance.now() - started, details });
}
function replaceForRejection(path: string, edit: (value: any) => void, code: string) {
  const absolute = join(root, path), before = readFileSync(absolute);
  const value = JSON.parse(before.toString()); edit(value);
  writeFileSync(absolute, JSON.stringify(value));
  try { assert.throws(() => prepareNativeProjectDefinition(root), { code }); }
  finally { writeFileSync(absolute, before); }
  assert.equal(hash(readFileSync(absolute)), hash(before));
}
try {
  await check('project-admission-rejects-stale-resource-and-unknown-budget-version', () => {
    replaceForRejection('animations/character-skins.json', value => { value.bindings[0].sourceHash = '0'.repeat(64); }, 'NATIVE_ANIMATION_SKIN_INVALID');
    replaceForRejection('settings/resource-budget.json', value => { value.version = 'project-resource-budget/999'; }, 'PROJECT_RESOURCE_BUDGET_INVALID');
    assert.equal(prepareNativeProjectDefinition(root).command.animation?.skins?.length, 9);
    return { rejections: 2, originalInputsRestored: true };
  });
  await check('cancelled-changeset-does-not-write-or-create-approval', async () => {
    const path = 'settings/resource-budget.json', before = readFileSync(join(root, path));
    const count = changes.list().length;
    await assert.rejects(changes.propose({ summary: 'Cancellation contract probe', operations: [{ command: 'project.file.write',
      input: { path, content: before.toString(), baseHash: hash(before) } }] }, { signal: AbortSignal.abort() }), /cancel|abort/i);
    assert.equal(changes.list().length, count); assert.equal(hash(readFileSync(join(root, path))), hash(before));
    return { projectBytesUnchanged: true, noApprovalRecord: true };
  });
  await check('cancelled-session-does-not-acquire-native-owner', async () => {
    const before = NativeSessionHost.poolResidency;
    await assert.rejects(NativeSessionHost.open(root, binary, { signal: AbortSignal.abort(), render: true }), { code: 'NATIVE_LIFECYCLE_CANCELLED' });
    assert.deepEqual(NativeSessionHost.poolResidency, before);
  });
  host = await NativeSessionHost.open(root, binary, { render: true, observe: true,
    componentObservation: 'presentation-audio2-components/1', persistence: { root: join(output, 'saves'), gameId: 'fixture:complete-character-budget' } });
  const active = host;
  const animation = (value: unknown): AnimationSceneBinding => {
    const binding = value as AnimationSceneBinding;
    assert(binding && 'state' in binding && typeof binding.skinId === 'string'); return binding;
  };
  const snapshot = () => {
    const frame = active.renderSnapshot(1, active.tick);
    assert(frame); const drawables = frame.payload.drawables.filter(row => row.animation);
    assert.equal(drawables.length, 9); assert(drawables.every(row => animation(row.animation).state.instanceId === fixture.instance));
    assert.equal(new Set(drawables.map(row => animation(row.animation).skinId)).size, 9);
    return frame;
  };
  await check('all-nine-material-parts-share-one-clock', () => {
    snapshot(); return { parts: 9, clockInstances: 1 };
  });
  await check('four-original-clips-and-input-edges', async () => {
    const observed: string[] = [];
    for (let index = 0; index < fixture.clipList.length; index++) {
      assert.equal((await advanceFrames(active, 20)).failure, null);
      const frame = snapshot(), clips = new Set(frame.payload.drawables.filter(row => row.animation).map(row => animation(row.animation).state.clipId));
      assert.deepEqual([...clips], [fixture.clipList[index]]); observed.push(...clips);
      assert.equal((await active.advance([[{ action: 'input:primary-action', phase: 'value', value: 1 }],
        [{ action: 'input:primary-action', phase: 'value', value: 0 }]])).failure, null);
    }
    return { clipIds: observed, tick: active.tick };
  });
  await check('native-save-load-restores-complete-world-and-clock', async () => {
    const saved = await active.savePersistent('complete-character'); assert.equal(saved.status, 'saved');
    const expected = await active.checkpoint(); const expectedFrame = snapshot().payload;
    assert.equal((await advanceFrames(active, 17)).failure, null);
    const loaded = await active.loadPersistent('complete-character'); assert.equal(loaded.status, 'loaded');
    assert.equal(loaded.tick, saved.tick); assert.equal(loaded.sha256, saved.sha256);
    assert.deepEqual(await active.checkpoint(), expected); assert.deepEqual(snapshot().payload, expectedFrame);
    return { tick: loaded.tick, sha256: loaded.sha256, worldAndClockEqual: true };
  });
  await check('host-retirement-releases-workers-native-process-and-output', async () => {
    const pid = active.pid;
    await active.close('retire-compiler');
    assert.deepEqual(active.residency, { worker: 0, native: 0, requests: 0 });
    assert.equal(active.renderSnapshot(1, 0), undefined);
    if (pid) assert.throws(() => process.kill(pid, 0));
    return { pid, residency: active.residency, snapshotReleased: true };
  });
  report.status = 'PASS_NATIVE_SESSION_CONTRACT';
} catch (error) { report.status = 'FAIL'; report.error = String(error instanceof Error ? error.stack : error); process.exitCode = 1; }
finally {
  await host?.close('retire-compiler'); await NativeSessionHost.shutdownIdleWorkers(); registry.dispose();
  report.poolResidency = NativeSessionHost.poolResidency;
  writeFileSync(join(output, 'result.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ output, status: report.status, cases: report.cases, error: report.error }));
}
