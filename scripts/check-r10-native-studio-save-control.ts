import assert from 'node:assert/strict';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import type { NativeInput, NativePersistentAdvance } from '../studio/contracts/session-data.ts';
import type { RuntimeSessionSummary } from '../studio/workspace/workspace-types.ts';
import type { NativeStudioInputAudit } from '../studio/runtime-host/native-studio-input-audit.ts';

const base = resolve('artifacts/r10-native-studio-save-control-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'studio'),
  engineVersion: 'test',
});
const project = manager.createProject({
  parentDirectory: output,
  directoryName: 'project',
  name: 'Studio save control',
  preset: 'empty-2d',
  initializeGit: false,
});
cpSync(resolve('fixtures/r10/native-render-2d'), project.root, {
  recursive: true,
});
const manifestPath = join(project.root, 'scripts/runtime.json'),
  manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
manifest.persistence = 'native-persistence-mailbox/1';
manifest.input_actions['input:load'] = 'number';
writeFileSync(manifestPath, JSON.stringify(manifest));
writeFileSync(
  join(project.root, 'input/actions.json'),
  JSON.stringify({
    schemaVersion: '1.0.0',
    actions: [
      { id: 'input:move', bindings: ['ArrowRight'] },
      { id: 'input:load', bindings: ['KeyL'] },
    ],
  }),
);
writeFileSync(
  join(project.root, 'scripts/movement.ts'),
  `export const movement={onFixedUpdate(ctx){
 if(ctx.tick===0)ctx.setState({save:ctx.requestSave('campaign')});
 else if(ctx.tick===1){if(ctx.takePersistenceResult(ctx.getState().save)?.outcome.status!=='saved')throw Error('missing saved result');ctx.setState({ready:true});}
 if(ctx.tick>=1&&ctx.readInput('input:load')===1)ctx.requestLoad('campaign');
 ctx.writeField('fixture:actor','instance:transform','/position/x',ctx.readInput('input:move')??0);
}};`,
);
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  worldRuntimePath: resolve('target/debug/game-runtime.exe'),
});
const paths = [
  'studio/workspace/runtime-control-service.ts',
  'studio/runtime-host/native-studio-input-audit.ts',
  'studio/runtime-host/native-project-session.ts',
  'studio/runtime-host/native-session-host.ts',
  'studio/workspace/runtime-session-worker.ts',
  'studio/runtime-host/native-persistence-checkpoint.ts',
  'studio/workspace/studio-command-registry.ts',
  'scripts/check-r10-native-studio-save-control.ts',
  'docs/testing/R10-NATIVE-STUDIO-SAVE-CONTROL-v1.json',
  'target/debug/game-runtime.exe',
];
const hash = (p: string) =>
  createHash('sha256').update(readFileSync(p)).digest('hex');
const hashes = Object.fromEntries(paths.map((p) => [p, hash(p)]));
type Trace = {
  inputAudit: ReturnType<NativeStudioInputAudit['report']>;
  summary: RuntimeSessionSummary;
  pendingInputs: number;
  persistence: NativePersistentAdvance;
  restoreInputs: {
    cancelled: Array<{ tick: number; frame: NativeInput[] }>;
    synchronized: NativeInput[];
  };
  observation: {
    components: Array<{ component: { value: { position: { x: number } } } }>;
  };
};
const trace = async () =>
  (
    await registry.executeAsync('runtime.read_trace', {
      components: [
        { object: 'fixture:actor', component: 'instance:transform' },
      ],
    })
  ).data as Trace;
const args = (s: RuntimeSessionSummary, count: number) => ({
  sessionId: s.sessionId,
  generation: s.generation,
  expectedTick: s.tick,
  ticks: count,
});
try {
  await registry.executeAsync('runtime.start', { ticks: 2, continuous: false });
  const before = await trace();
  assert.equal(before.summary.tick, 2);
  assert.equal(before.summary.status, 'paused');
  assert.deepEqual(
    before.persistence.persistence.map((r) => r.status),
    ['saved'],
  );
  const slot = join(project.root, '.aigame/local/player-saves/campaign.json'),
    slotHash = hash(slot);
  registry.queueRuntimeInput({
    action: 'input:move',
    value: 3,
    source: 'keyboard',
  });
  registry.queueRuntimeInput({
    action: 'input:load',
    value: 1,
    source: 'automation',
  });
  registry.queueRuntimeInput({
    action: 'input:move',
    value: 99,
    source: 'automation',
    tick: 5,
  });
  const pending = registry.executeAsync(
    'runtime.advance_ticks',
    args(before.summary, 3),
  );
  const during = registry.queueRuntimeInput({
    action: 'input:move',
    value: 4,
    source: 'keyboard',
  });
  assert.equal(during.tick, 5);
  await pending;
  const loaded = await trace();
  assert.equal(loaded.summary.status, 'paused');
  assert.equal(loaded.summary.tick, 1);
  assert.notEqual(loaded.summary.sessionId, before.summary.sessionId);
  assert.equal(loaded.summary.generation, before.summary.generation! + 1);
  assert.equal(loaded.persistence.status, 'replaced');
  assert.equal(loaded.persistence.cancelledFrames.length, 2);
  assert.deepEqual(
    loaded.restoreInputs.cancelled.flatMap((v) => v.frame).map((i) => i.value),
    [99, 4],
  );
  assert.equal(loaded.pendingInputs, 2);
  assert.equal(loaded.inputAudit.cancelled, 2);
  assert.equal(loaded.inputAudit.unconfirmed, 0);
  assert.equal(loaded.inputAudit.queued, 2);
  assert.equal(
    loaded.inputAudit.events.filter(
      (e) => e.stage === 'accepted' && e.source === 'restore-sync',
    ).length,
    2,
  );
  assert.equal(
    loaded.inputAudit.accepted,
    loaded.inputAudit.applied +
      loaded.inputAudit.cancelled +
      loaded.inputAudit.queued,
  );
  assert.equal(hash(slot), slotHash);
  await assert.rejects(
    registry.executeAsync('runtime.advance_ticks', args(before.summary, 1)),
    { code: 'RUNTIME_CHECKPOINT_CONFLICT' },
  );
  await registry.executeAsync('runtime.step_tick');
  const moved = await trace();
  assert.equal(moved.observation.components[0]!.component.value.position.x, 4);
  assert.equal(moved.pendingInputs, 0);
  assert.equal(moved.summary.tick, 2);
  registry.queueRuntimeInput({
    action: 'input:load',
    value: 1,
    source: 'automation',
  });
  const again = registry.executeAsync(
    'runtime.advance_ticks',
    args(moved.summary, 2),
  );
  registry.queueRuntimeInput({
    action: 'input:move',
    value: 0,
    source: 'keyboard',
  });
  await again;
  const released = await trace();
  assert.equal(released.summary.tick, 1);
  assert.equal(
    released.restoreInputs.synchronized.find((i) => i.action === 'input:move')!
      .value,
    0,
  );
  await registry.executeAsync('runtime.step_tick');
  const stopped = await trace();
  assert.equal(
    stopped.observation.components[0]!.component.value.position.x,
    0,
  );
  assert.equal(stopped.summary.status, 'paused');
  assert.equal(hash(slot), slotHash);
  registry.queueRuntimeInput({
    action: 'input:load',
    value: 1,
    source: 'automation',
  });
  const resuming = registry.executeAsync('runtime.resume', {
    ticks: 2,
    continuous: true,
  });
  registry.execute('runtime.pause');
  await resuming;
  const pausedDuringLoad = await trace();
  assert.equal(pausedDuringLoad.summary.status, 'paused');
  assert.equal(pausedDuringLoad.summary.tick, 1);
  assert(paths.every((p) => hash(p) === hashes[p]));
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        status: 'PASS',
        qualification: 'NOT_RUN',
        scope:
          'Default Studio registry with real Worker/native process and disk; input source labels are synthetic, not OS input',
        hashes,
        before,
        loaded,
        moved,
        released,
        stopped,
        pausedDuringLoad,
        slotHash,
      },
      null,
      2,
    ),
  );
  console.log('PASS', output);
} catch (error) {
  writeFileSync(
    join(output, 'failure.json'),
    JSON.stringify({ status: 'FAIL', error: String(error) }, null, 2),
  );
  throw error;
} finally {
  await registry.executeAsync('runtime.stop');
  registry.dispose();
  await NativeSessionHost.shutdownIdleWorkers();
}
