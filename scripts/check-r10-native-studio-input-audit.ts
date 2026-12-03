import { NativeSessionHost as SessionImplementation } from '../studio/runtime-host/native-session-host.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeStudioInputAudit, type NativeStudioInputSummary } from '../studio/runtime-host/native-studio-input-audit.ts';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';

const base = resolve('artifacts/r10-native-studio-input-audit-v2');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const files = [
  ...nativeRuntimeEvidenceSources(),
  'studio/workspace/studio-command-registry.ts',
  'studio/server/engine-mcp-server.ts',
  'studio/workspace/workspace-types.ts',
  'scripts/check-r10-native-studio-input-audit.ts',
  'docs/testing/R10-NATIVE-STUDIO-INPUT-AUDIT-v2.json',
  'docs/testing/R10-NATIVE-STUDIO-INPUT-AUDIT-v1.json',
  'target/debug/game-runtime.exe',
];
const fingerprint = () =>
  Object.fromEntries(
    files.map((p) => [
      p,
      createHash('sha256').update(readFileSync(p)).digest('hex'),
    ]),
  );
const hashes = fingerprint();
function conserved(s: NativeStudioInputSummary) {
  assert.equal(
    s.accepted,
    s.applied + s.cancelled + s.unconfirmed + s.queued + s.inFlight,
  );
}
const audit = new NativeStudioInputAudit();
for (let tick = 0; tick < 4200; tick++) {
  const id = audit.accept(tick, 'input:move', tick, 'automation');
  conserved(audit.summary());
  audit.submit([id], tick);
  conserved(audit.summary());
  audit.apply([id], tick);
  conserved(audit.summary());
}
audit.reject('NATIVE_INPUT_QUEUE_LIMIT');
const bounded = audit.report();
assert.equal(bounded.events.length, 4096);
assert.equal(bounded.truncatedEvents, 4200 * 3 + 1 - 4096);
bounded.events[0]!.stage = 'mutated';
assert.notEqual(audit.report().events[0]!.stage, 'mutated');
const pending = audit.accept(4200, 'input:move', 1, 'automation');
audit.submit([pending], 4200);
audit.stop();
assert.equal(audit.summary().unconfirmed, 1);
audit.returnUncommitted([pending], 4200);
assert.equal(audit.summary().cancelled, 1);
conserved(audit.summary());

const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'studio'),
  engineVersion: 'test',
});
const project = manager.createProject({
  parentDirectory: output,
  directoryName: 'project',
  name: 'Native input audit',
  preset: 'empty-2d',
  initializeGit: false,
});
cpSync(resolve('fixtures/r10/native-project'), project.root, {
  recursive: true,
});
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  worldRuntimePath: resolve('target/debug/game-runtime.exe'),
});
const summary = () => {
  const current = registry.snapshot().runtime.nativeInput!;
  assert(current);
  conserved(current);
  return current;
};
const input = (value: number, tick?: number) =>
  registry.execute('runtime.input', {
    action: 'input:move',
    value,
    ...(tick === undefined ? {} : { tick }),
  }).data as { tick: number; auditId: string; inputSequence: number };
const traces: unknown[] = [];
// oxlint-disable-next-line typescript/unbound-method -- Restored in finally and invoked with explicit this via apply.
const originalAdvance = SessionImplementation.prototype.advanceSummary;
try {
  await registry.executeAsync('runtime.start', { ticks: 1, continuous: false });
  const first = input(1),
    second = input(2);
  assert.equal(first.auditId, second.auditId);
  assert.equal(second.inputSequence, first.inputSequence + 1);
  assert.equal(summary().queued, 2);
  await registry.executeAsync('runtime.step_tick');
  assert.equal(summary().applied, 2);
  assert.equal(summary().submitted, 2);
  const trace = (await registry.executeAsync('runtime.read_trace')).data as {
    inputAudit: ReturnType<NativeStudioInputAudit['report']>;
  };
  assert.deepEqual(
    trace.inputAudit.events
      .filter((e) => e.stage === 'applied')
      .map((e) => e.sequence),
    [first.inputSequence, second.inputSequence],
  );
  traces.push(trace);
  for (let i = 0; i < 256; i++) input(i);
  assert.throws(() => input(257), { code: 'NATIVE_INPUT_QUEUE_LIMIT' });
  assert.equal(summary().rejected, 1);
  assert.equal(summary().accepted, 258);
  await registry.executeAsync('runtime.stop');
  assert.equal(summary().cancelled, 256);
  assert.equal(summary().unconfirmed, 0);
  const stopped = (await registry.executeAsync('runtime.read_trace')).data;
  assert(stopped);
  traces.push(stopped);
  await registry.executeAsync('runtime.start', { ticks: 1, continuous: false });
  assert.notEqual(summary().id, first.auditId);
  assert.equal(summary().accepted, 0);

  // Delay only delivery of a real committed native reply. The host has actually
  // executed it, but the Studio controller cannot classify it until delivery.
  let delivered!: () => void, release!: () => void;
  const observed = new Promise<void>((yes) => {
    delivered = yes;
  });
  const gate = new Promise<void>((yes) => {
    release = yes;
  });
  SessionImplementation.prototype.advanceSummary = async function (...args) {
    const result = await originalAdvance.apply(this, args);
    delivered();
    await gate;
    return result;
  };
  const currentTick = registry.snapshot().runtime.tick;
  input(3);
  input(4, currentTick + 1);
  const advancing = registry.executeAsync('runtime.step_tick');
  // Attach rejection handling before stop supersedes this command.
  const advanceResult = advancing.then(
    () => 'unexpected-success',
    (error) => error.code as string,
  );
  await observed;
  const stopping = registry.executeAsync('runtime.stop');
  assert.equal(summary().unconfirmed, 1);
  assert.equal(summary().cancelled, 1);
  release();
  await stopping;
  assert.equal(await advanceResult, 'RUNTIME_SESSION_STALE');
  assert.equal(summary().applied, 1);
  assert.equal(summary().cancelled, 1);
  assert.equal(summary().unconfirmed, 0);
  traces.push((await registry.executeAsync('runtime.read_trace')).data);
  SessionImplementation.prototype.advanceSummary = originalAdvance;

  // A lost reply must not be relabelled as applied or definitely uncommitted.
  await registry.executeAsync('runtime.start', { ticks: 1, continuous: false });
  SessionImplementation.prototype.advanceSummary = async function (...args) {
    await originalAdvance.apply(this, args);
    throw new Error('Controlled lost reply');
  };
  input(5);
  await assert.rejects(
    registry.executeAsync('runtime.step_tick'),
    /Controlled lost reply/,
  );
  assert.equal(summary().unconfirmed, 1);
  assert.equal(summary().applied, 0);
  await registry.executeAsync('runtime.stop');
  assert.equal(summary().unconfirmed, 1);
  traces.push((await registry.executeAsync('runtime.read_trace')).data);
  SessionImplementation.prototype.advanceSummary = originalAdvance;
  writeFileSync(
    join(project.root, 'scripts/movement.ts'),
    `export const movement={onFixedUpdate(ctx){
    ctx.writeField('fixture:actor','instance:position','/x',ctx.tick);
    if(ctx.tick===2)throw Error('Controlled failed Tick');
  }};`,
  );
  for (const persistent of [false, true])
    for (let repetition = 0; repetition < 3; repetition++) {
      const manifestPath = join(project.root, 'scripts/runtime.json');
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
      if (persistent) manifest.persistence = 'native-persistence-mailbox/1';
      else delete manifest.persistence;
      writeFileSync(manifestPath, JSON.stringify(manifest));
      writeFileSync(
        join(project.root, 'input/actions.json'),
        JSON.stringify({
          actions: [{ id: 'input:move', bindings: ['ArrowRight'] }],
        }),
      );
      await registry.executeAsync('runtime.start', {
        ticks: 1,
        continuous: false,
      });
      input(1, 1);
      input(2, 2);
      input(3, 3);
      const before = registry.snapshot().runtime;
      await registry.executeAsync('runtime.advance_ticks', {
        sessionId: before.sessionId,
        generation: before.generation,
        expectedTick: before.tick,
        ticks: 3,
      });
      assert.equal(registry.snapshot().runtime.status, 'failed');
      assert.equal(summary().applied, 1);
      assert.equal(summary().queued, 2);
      assert.equal(summary().unconfirmed, 0);
      await registry.executeAsync('runtime.stop');
      assert.equal(summary().cancelled, 2);
      traces.push({
        persistent,
        repetition,
        result: (await registry.executeAsync('runtime.read_trace')).data,
      });
    }
} finally {
  SessionImplementation.prototype.advanceSummary = originalAdvance;
  await registry.executeAsync('runtime.stop');
  registry.dispose();
  await NativeSessionHost.shutdownIdleWorkers();
}
assert.deepEqual(fingerprint(), hashes);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      qualification: 'NOT_RUN',
      scope: 'Studio accounting, not OS or latency qualification',
      bounded: {
        ...audit.summary(),
        retainedEvents: audit.report().events.length,
      },
      traces,
      hashes,
      hashesVerified: true,
    },
    null,
    2,
  ),
);
console.log('PASS native Studio input audit', output);
