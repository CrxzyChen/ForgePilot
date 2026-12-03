import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { createHash } from 'node:crypto';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';

const repo = resolve('.');
const output = mkdtempSync(resolve('artifacts/r10-native-studio-control-'));
const evidenceFiles = [
  'scripts/check-r10-native-studio-control.ts',
  'studio/workspace/runtime-control-service.ts',
  'studio/runtime-host/native-studio-input-audit.ts',
  'studio/runtime-host/native-studio-input-policy.ts',
  'studio/runtime-host/native-project-session.ts',
  'studio/compiler/native-project-loader.ts',
  'studio/runtime-host/native-session-host.ts',
  'studio/workspace/runtime-session-worker.ts',
  'target/debug/game-runtime.exe',
];
const hashes = Object.fromEntries(
  evidenceFiles.map((file) => [
    file,
    createHash('sha256').update(readFileSync(file)).digest('hex'),
  ]),
);
const manager = new ProjectManager({
  templateRoot: join(repo, 'templates'),
  storageDirectory: join(output, 'studio'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: output,
  name: 'Native Studio control',
  directoryName: 'project',
  preset: 'empty-2d',
  initializeGit: false,
});
cpSync(join(repo, 'fixtures/r10/native-project'), project.root, {
  recursive: true,
});
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath: join(repo, 'target/debug/kernelctl.exe'),
  worldRuntimePath: join(repo, 'target/debug/game-runtime.exe'),
});
const actor = { object: 'fixture:actor', component: 'instance:position' };
type Trace = {
  hostPid: number;
  summary: {
    tick: number;
    status: string;
    sessionId: string;
    generation: number;
    seed: number;
  };
  observation: { components: Array<{ component: { value: { x: number } } }> };
};
const trace = async () =>
  (await registry.executeAsync('runtime.read_trace', { components: [actor] }))
    .data as Trace;
const exited = (pid: number) => assert.throws(() => process.kill(pid, 0));

async function checkMcp(root: string) {
  const child = spawn(
    process.execPath,
    [join(repo, 'studio/server/engine-mcp-server.ts'), '--project', root],
    {
      cwd: repo,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: {
        ...process.env,
        AIGAME_STUDIO_KERNEL_CLI: join(repo, 'target/debug/kernelctl.exe'),
      },
    },
  );
  const closed = new Promise<void>((yes, no) => {
    child.once('close', () => yes());
    child.once('error', no);
  });
  let next = 0;
  const pending = new Map<number, (value: Record<string, unknown>) => void>();
  const lines = createInterface({ input: child.stdout });
  let errors = '';
  child.stderr.on('data', (value: Buffer) => {
    errors = (errors + value.toString()).slice(-65536);
  });
  lines.on('line', (line) => {
    const message = JSON.parse(line) as {
      id: number;
      result: Record<string, unknown>;
    };
    pending.get(message.id)?.(message.result);
  });
  const request = (method: string, params: unknown) =>
    new Promise<Record<string, unknown>>((yes, no) => {
      const id = ++next;
      const timeout = setTimeout(() => {
        pending.delete(id);
        child.kill();
        no(new Error(`MCP timeout: ${errors}`));
      }, 15000);
      pending.set(id, (value) => {
        clearTimeout(timeout);
        pending.delete(id);
        yes(value);
      });
      child.stdin.write(
        `${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`,
      );
    });
  const call = async (name: string, args = {}) => {
    const response = await request('tools/call', { name, arguments: args });
    assert.equal(response.isError, false, JSON.stringify(response));
    return response.structuredContent as Record<string, unknown>;
  };
  try {
    await request('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'r10-native-control', version: '1' },
    });
    const started = await call('runtime.run', { ticks: 1 });
    assert.equal(started.backend, 'game-runtime');
    assert.deepEqual(started.nativeInputPolicy, {
      version: 'native-studio-input-queue/2',
      capacity: 256,
      perTick: 256,
      futureTicks: 64,
      accounting: 'queued-and-in-flight',
      overflow: 'reject-new-input',
    });
    await call('runtime.pause');
    const first = Number((await call('runtime.read_trace')).hostPid);
    assert.ok(first > 0);
    const accepted = await call('runtime.input', {
      action: 'input:move',
      value: 2,
    });
    assert.equal(typeof accepted.auditId, 'string');
    assert.equal(accepted.inputSequence, 1);
    const stopped = await call('runtime.stop');
    assert.equal(stopped.status, 'stopped');
    assert.equal((stopped.nativeInput as { cancelled: number }).cancelled, 1);
    const stoppedTrace = await call('runtime.read_trace');
    assert.equal(
      (stoppedTrace.inputAudit as { id: string }).id,
      accepted.auditId,
    );
    exited(first);
    await call('runtime.run', { ticks: 1 });
    const last = Number((await call('runtime.read_trace')).hostPid);
    assert.ok(last > 0);
    child.stdin.end();
    await closed;
    exited(last);
  } finally {
    child.kill();
    await closed;
    lines.close();
  }
}
try {
  const abort = new AbortController();
  const opening = NativeProjectSession.open(
    project.root,
    join(repo, 'target/debug/game-runtime.exe'),
    { signal: abort.signal },
  );
  abort.abort();
  await assert.rejects(opening);
  const start = await registry.executeAsync('runtime.start', {
    scene: 'scenes/main.game.json',
    ticks: 1,
    continuous: false,
    seed: 42,
  });
  assert.equal(start.runtime!.backend, 'game-runtime');
  assert.equal(start.runtime!.status, 'paused');
  assert.equal((await trace()).summary.seed, 42);
  assert.equal((await trace()).observation.components[0]!.component.value.x, 0);
  const firstPid = (await trace()).hostPid;
  assert.ok(firstPid > 0);
  process.kill(firstPid, 0);
  registry.queueRuntimeInput({ action: 'input:move', value: 2 });
  const stepped = await registry.executeAsync('runtime.step_tick');
  assert.equal(stepped.runtime!.tick, 2);
  assert.equal((await trace()).observation.components[0]!.component.value.x, 2);
  assert.throws(
    () => registry.queueRuntimeInput({ action: 'input:unknown', value: 1 }),
    { code: 'NATIVE_INPUT_DECLARATION' },
  );
  assert.throws(
    () =>
      registry.queueRuntimeInput({ action: 'input:move', value: 1, tick: 0 }),
    { code: 'NATIVE_INPUT_TICK' },
  );
  const current = stepped.runtime!;
  await registry.executeAsync('runtime.advance_ticks', {
    sessionId: current.sessionId,
    generation: current.generation,
    expectedTick: 2,
    ticks: 2,
  });
  assert.equal((await trace()).observation.components[0]!.component.value.x, 6);
  await assert.rejects(
    registry.executeAsync('runtime.advance_ticks', {
      sessionId: current.sessionId,
      generation: current.generation,
      expectedTick: 2,
      ticks: 1,
    }),
    { code: 'RUNTIME_CHECKPOINT_CONFLICT' },
  );
  assert.equal((await trace()).summary.tick, 4);
  await assert.rejects(registry.executeAsync('runtime.capture_frame'), {
    code: 'NATIVE_STUDIO_COMMAND_UNSUPPORTED',
  });
  await assert.rejects(registry.executeAsync('test.run'), {
    code: 'NATIVE_STUDIO_COMMAND_UNSUPPORTED',
  });
  await registry.executeAsync('runtime.restart', {
    ticks: 1,
    continuous: false,
  });
  const restarted = await trace();
  assert.equal(restarted.summary.tick, 1);
  assert.equal(restarted.summary.seed, 42);
  for (let i = 0; i < 256; i++)
    registry.queueRuntimeInput({ action: 'input:move', value: 0 });
  assert.throws(
    () => registry.queueRuntimeInput({ action: 'input:move', value: 0 }),
    { code: 'NATIVE_INPUT_QUEUE_LIMIT' },
  );
  await assert.rejects(
    registry.executeAsync('runtime.start', {
      inputs: [{ action: 'input:move', value: 1 }],
    }),
    { code: 'NATIVE_STUDIO_ARGUMENT_UNSUPPORTED' },
  );
  assert.notEqual(restarted.summary.sessionId, current.sessionId);
  exited(firstPid);

  let reached: (() => void) | undefined;
  const ready = new Promise<void>((resolvePromise) => {
    reached = resolvePromise;
  });
  const off = registry.onRuntimeUpdate((runtime) => {
    if (runtime.tick >= 4) reached?.();
  });
  await registry.executeAsync('runtime.resume');
  const timeout = setTimeout(() => reached?.(), 2000);
  await ready;
  clearTimeout(timeout);
  off();
  await registry.executeAsync('runtime.pause');
  assert.ok(
    (await trace()).summary.tick >= 4,
    'continuous timer did not advance',
  );
  const old = registry.executeAsync('runtime.start', { continuous: false });
  const rejected = assert.rejects(old, { code: 'RUNTIME_SESSION_STALE' });
  await registry.executeAsync('runtime.start', { continuous: false });
  await rejected;
  exited(restarted.hostPid);
  const concurrentPid = (await trace()).hostPid;
  await registry.executeAsync('runtime.stop');
  exited(concurrentPid);
  assert.equal(registry.snapshot().runtime.status, 'stopped');

  const manifestPath = join(project.root, 'scripts/runtime.json');
  const manifest = readFileSync(manifestPath, 'utf8');
  writeFileSync(
    manifestPath,
    manifest.replace('game-project/2', 'game-project/0'),
  );
  await assert.rejects(
    registry.executeAsync('runtime.start', { continuous: false }),
    { code: 'NATIVE_PROJECT_VERSION' },
  );
  assert.equal(registry.snapshot().runtime.status, 'failed');
  writeFileSync(manifestPath, manifest);
  writeFileSync(
    join(project.root, 'scripts/movement.ts'),
    'export const movement={onFixedUpdate(){while(true){}}};',
  );
  const pending = registry.executeAsync('runtime.start', { continuous: false });
  const pendingRejected = assert.rejects(pending);
  const deadline = Date.now() + 2000;
  let running: Trace | null = null;
  while (Date.now() < deadline) {
    running = (await registry.executeAsync('runtime.read_trace'))
      .data as Trace | null;
    if (running?.hostPid) break;
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 5));
  }
  assert.ok(running?.hostPid, 'native process did not open');
  const slowPid = running.hostPid;
  await registry.executeAsync('runtime.stop');
  await pendingRejected;
  exited(slowPid);
  assert.equal(registry.snapshot().runtime.status, 'stopped');
  cpSync(
    join(repo, 'fixtures/r10/game-project/scripts/movement.ts'),
    join(project.root, 'scripts/movement.ts'),
  );
  await checkMcp(project.root);
  writeFileSync(
    join(project.root, 'scripts/movement.ts'),
    'export const movement={onFixedUpdate(){throw Error("intentional diagnostic");}};',
  );
  const failed = await registry.executeAsync('runtime.start', {
    continuous: false,
  });
  assert.equal(failed.runtime!.status, 'failed');
  assert.equal(
    failed.runtime!.diagnostics?.[0]?.file,
    'scripts/movement.ts',
  );
  assert.equal(
    failed.runtime!.diagnostics?.[0]?.systemId,
    'fixture:movement',
  );
  const changed = evidenceFiles.filter(
    (file) =>
      createHash('sha256').update(readFileSync(file)).digest('hex') !==
      hashes[file],
  );
  assert.deepEqual(
    changed,
    [],
    'control evidence sources changed during execution',
  );
  const report = {
    status: 'PASS',
    project: project.root,
    pids: [firstPid, restarted.hostPid, concurrentPid, slowPid],
    checks:
      'Studio start/input/pause/step/advance/resume/restart/stop, timer, concurrency, no fallback, active native cancellation',
    hashes,
    hashesVerified: true,
  };
  writeFileSync(join(output, 'result.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ ...report, output }));
} finally {
  await registry.executeAsync('runtime.stop');
  registry.dispose();
}
