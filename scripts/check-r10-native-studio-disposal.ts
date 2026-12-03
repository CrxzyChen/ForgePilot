import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { setImmediate as turn } from 'node:timers/promises';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { NativeStudioRuntime } from '../studio/workspace/runtime-control-service.ts';
import { NativeStudioInputAudit } from '../studio/runtime-host/native-studio-input-audit.ts';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';

assert.equal(
  typeof global.gc,
  'function',
  'Run with --expose-gc; this is an ownership diagnostic only.',
);
const base = resolve('artifacts/r10-native-studio-disposal-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
console.log('Native Studio disposal evidence', output);
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'studio'),
  engineVersion: 'test',
});
const project = manager.createProject({
  parentDirectory: output,
  directoryName: 'project',
  name: 'Disposal ownership',
  preset: 'empty-2d',
  initializeGit: false,
});
cpSync(resolve('fixtures/r10/native-project'), project.root, {
  recursive: true,
});
const wrappers: StudioCommandRegistry[] = [];
const controllers: WeakRef<NativeStudioRuntime>[] = [];
const audits: WeakRef<NativeStudioInputAudit>[] = [];
const stops: Promise<void>[] = [];
const trials: Array<{
  accepted: number;
  retainedEvents: number;
  truncatedEvents: number;
  explicitStop: boolean;
}> = [];
let index = 0;
// oxlint-disable-next-line typescript/unbound-method -- Explicit this via apply; restored in finally.
const originalQueue = NativeStudioRuntime.prototype.queueInput;
// oxlint-disable-next-line typescript/unbound-method -- Explicit this via apply; restored in finally.
const originalAccept = NativeStudioInputAudit.prototype.accept;
// oxlint-disable-next-line typescript/unbound-method -- Explicit this via apply; restored in finally.
const originalStop = NativeStudioRuntime.prototype.stop;
NativeStudioRuntime.prototype.queueInput = function (...args) {
  controllers[index] ??= new WeakRef(this);
  return originalQueue.apply(this, args);
};
NativeStudioInputAudit.prototype.accept = function (...args) {
  audits[index] ??= new WeakRef(this);
  return originalAccept.apply(this, args);
};
NativeStudioRuntime.prototype.stop = function (...args) {
  const pending = originalStop.apply(this, args);
  stops.push(pending);
  return pending;
};
try {
  for (index = 0; index < 3; index++) {
    const registry = new StudioCommandRegistry({
      projectRoot: project.root,
      kernelCliPath: resolve('target/debug/kernelctl.exe'),
      worldRuntimePath: resolve('target/debug/game-runtime.exe'),
    });
    wrappers.push(registry);
    await registry.executeAsync('runtime.start', {
      ticks: 1,
      continuous: false,
    });
    for (let wave = 0; wave < 6; wave++) {
      for (let input = 0; input < 256; input++)
        registry.queueRuntimeInput({ action: 'input:move', value: 1 });
      await registry.executeAsync('runtime.step_tick');
    }
    const before = (await registry.executeAsync('runtime.read_trace')).data as {
      inputAudit: ReturnType<NativeStudioInputAudit['report']>;
    };
    assert.equal(before.inputAudit.accepted, 1536);
    assert.equal(before.inputAudit.applied, 1536);
    assert.equal(before.inputAudit.events.length, 4096);
    assert.equal(before.inputAudit.truncatedEvents, 512);
    const explicitStop = index < 2;
    if (explicitStop) {
      await registry.executeAsync('runtime.stop');
      const after = (await registry.executeAsync('runtime.read_trace'))
        .data as typeof before;
      assert.deepEqual(after.inputAudit, before.inputAudit);
    }
    trials.push({
      accepted: before.inputAudit.accepted,
      retainedEvents: before.inputAudit.events.length,
      truncatedEvents: before.inputAudit.truncatedEvents,
      explicitStop,
    });
    registry.dispose();
    assert.throws(
      () => registry.queueRuntimeInput({ action: 'input:move', value: 1 }),
      { code: 'WORKSPACE_CLOSED' },
    );
    await Promise.all(stops);
  }
  await NativeSessionHost.shutdownIdleWorkers();
  // These files belong only to this fresh fixture. A closed registry must reject
  // before consulting source lineage, even when the project has been removed.
  rmSync(join(project.root, 'scripts/runtime.json'));
  rmSync(join(project.root, 'project.aigame.json'));
  for (const registry of wrappers)
    assert.throws(
      () => registry.queueRuntimeInput({ action: 'input:move', value: 1 }),
      { code: 'WORKSPACE_CLOSED' },
    );
  let collected = false;
  for (let attempt = 0; attempt < 12; attempt++) {
    // A WeakRef dereference is kept alive for its current JS job. Advance a job
    // before GC and after it; never infer collection from a single same-job GC.
    await turn();
    global.gc!();
    await turn();
    collected =
      controllers.every((ref) => !ref.deref()) &&
      audits.every((ref) => !ref.deref());
    if (collected) break;
  }
  const retained = {
    controllers: controllers.map((ref) => !!ref.deref()),
    audits: audits.map((ref) => !!ref.deref()),
  };
  const files = [
    'studio/workspace/studio-command-registry.ts',
    'studio/workspace/runtime-control-service.ts',
    'studio/runtime-host/native-studio-input-audit.ts',
    'studio/runtime-host/native-session-host.ts',
    'scripts/check-r10-native-studio-disposal.ts',
    'docs/testing/R10-NATIVE-STUDIO-DISPOSAL-v1.json',
    'target/debug/game-runtime.exe',
  ];
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        status: collected ? 'PASS' : 'FAIL',
        qualification: 'NOT_RUN',
        scope: 'Reachability with forced GC, not memory qualification',
        retainedWrappers: wrappers.length,
        trials,
        retained,
        hashes: Object.fromEntries(
          files.map((p) => [
            p,
            createHash('sha256').update(readFileSync(p)).digest('hex'),
          ]),
        ),
      },
      null,
      2,
    ),
  );
  assert(collected, JSON.stringify(retained));
  assert.equal(wrappers.length, 3);
  console.log(
    'PASS disposed workspaces release native controllers and input audits',
    output,
  );
} finally {
  NativeStudioRuntime.prototype.queueInput = originalQueue;
  NativeStudioInputAudit.prototype.accept = originalAccept;
  NativeStudioRuntime.prototype.stop = originalStop;
  for (const registry of wrappers) registry.dispose();
  await Promise.all(stops);
  await NativeSessionHost.shutdownIdleWorkers();
}
