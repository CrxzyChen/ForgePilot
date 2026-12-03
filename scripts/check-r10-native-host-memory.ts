import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';

type Memory = {
  processId: number;
  privateBytes?: number;
  workingSetBytes?: number;
  exited?: boolean;
};
const empty = { worker: 0, native: 0, requests: 0 };
const binary = resolve('target/release/game-runtime.exe');
const script = resolve('scripts/check-r10-native-host-memory.ts');
const median = (values: number[]) =>
  [...values].sort((a, b) => a - b)[Math.ceil(values.length / 2) - 1]!;

async function trial(project: string, output: string) {
  const sampler = spawn(
    'powershell.exe',
    ['-NoProfile', '-File', resolve('scripts/r10/read-process-memory.ps1')],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] },
  );
  let pending:
    | { resolve: (v: Memory[]) => void; reject: (e: Error) => void }
    | undefined;
  const lines = createInterface({ input: sampler.stdout });
  lines.on('line', (line) => {
    const p = pending;
    pending = undefined;
    try {
      p?.resolve(JSON.parse(line));
    } catch (e) {
      p?.reject(e as Error);
    }
  });
  sampler.on('error', (e) => {
    pending?.reject(e);
    pending = undefined;
  });
  sampler.on('exit', (code) => {
    pending?.reject(Error(`memory sampler exited ${code}`));
    pending = undefined;
  });
  sampler.stderr.on('data', (chunk) => process.stderr.write(chunk));
  const sample = (ids: number[]) =>
    new Promise<Memory[]>((resolve, reject) => {
      assert.equal(pending, undefined);
      pending = { resolve, reject };
      sampler.stdin.write(JSON.stringify(ids) + '\n');
    });
  const samples: Array<{
    phase: string;
    cycle: number;
    timestamp: number;
    processes: Memory[];
  }> = [];
  const collect = async (phase: string, cycle: number, ids = [process.pid]) => {
    const processes = await sample(ids);
    for (const row of processes)
      if (!row.exited) {
        assert(Number.isSafeInteger(row.privateBytes) && row.privateBytes! > 0);
        assert(
          row.privateBytes! <= 1024 * 1024 * 1024,
          'private memory peak exceeded',
        );
      }
    samples.push({ phase, cycle, timestamp: Date.now(), processes });
    return processes;
  };
  const window = async (phase: string) => {
    const values = [];
    const started = performance.now();
    while (performance.now() - started < 60_000) {
      values.push((await collect(phase, -1))[0]!.privateBytes!);
      await delay(500);
    }
    assert(values.length >= 100);
    return median(values);
  };
  const closedSessions: NativeSessionHost[] = [];
  const cycles = [];
  let before = 0;
  let after: number | null = null;
  let growth: number | null = null;
  try {
    // Exercise the complete measured chain before the steady baseline.
    const warmUntil = performance.now() + 10_000;
    let warmCycles = 0;
    while (performance.now() < warmUntil) {
      const warm = await NativeSessionHost.open(project, binary, {
        observe: true,
      });
      try {
        assert.equal(
          (await warm.advance(Array.from({ length: 8 }, () => []))).failure,
          null,
        );
        await warm.restore(await warm.checkpoint());
        assert.equal(
          (await warm.advance(Array.from({ length: 8 }, () => []))).failure,
          null,
        );
        await warm.checkpoint();
      } finally {
        await warm.close();
      }
      assert.deepEqual(warm.residency, empty);
      warmCycles++;
    }
    console.log('Full-chain warmup cycles', warmCycles);
    await delay(5000);
    before = await window('baseline');
    console.log('lifecycle baseline ready', process.pid, before);
    for (let cycle = 0; cycle < 100; cycle++) {
      const session = await NativeSessionHost.open(project, binary, {
        observe: true,
      });
      const pid = session.pid!;
      try {
        assert.equal(
          (await session.advance(Array.from({ length: 8 }, () => []))).failure,
          null,
        );
        const saved = await session.checkpoint();
        const old = (await session.observe([])).session;
        await session.restore(saved);
        assert.notEqual((await session.observe([])).session, old);
        assert.deepEqual(await session.checkpoint(), saved);
        assert.equal(
          (await session.advance(Array.from({ length: 8 }, () => []))).failure,
          null,
        );
        const final = (await session.checkpoint()) as {
          tick: number;
          components: Array<
            [unknown, { value: { value: number; updates: number } }]
          >;
        };
        assert.equal(final.tick, 16);
        for (const [, { value }] of final.components)
          assert.equal(value.updates, value.value < 256 ? 16 : 0);
        await collect('resident', cycle, [process.pid, pid]);
      } finally {
        await session.close();
      }
      closedSessions.push(session);
      await delay(5000);
      assert.deepEqual(session.residency, empty);
      assert.equal(session.identity, undefined);
      assert.equal(session.renderSnapshot(0, 0), undefined);
      const memory = await collect('settled', cycle, [process.pid, pid]);
      assert.equal(memory[1]!.exited, true, 'native child survived close');
      cycles.push({ cycle, pid, residency: session.residency });
      writeFileSync(
        output,
        JSON.stringify(
          { status: 'RUNNING', pid: process.pid, before, cycles, samples },
          null,
          2,
        ),
      );
      if ((cycle + 1) % 10 === 0)
        console.log('lifecycle cycles', cycle + 1, 'of100', process.pid);
    }
    after = await window('final');
    assert.equal(closedSessions.length, 100);
    growth = after - before;
    assert(after <= 768 * 1024 * 1024, 'steady private memory exceeded');
    assert(
      growth <= 16 * 1024 * 1024,
      'lifecycle private memory growth exceeded',
    );
    writeFileSync(
      output,
      JSON.stringify(
        {
          status: 'PASS',
          pid: process.pid,
          before,
          after,
          growth,
          cycles,
          samples,
        },
        null,
        2,
      ),
    );
  } catch (error) {
    writeFileSync(
      output,
      JSON.stringify(
        {
          status: 'FAIL',
          error: String(error),
          before,
          after,
          growth,
          cycles,
          samples,
        },
        null,
        2,
      ),
    );
    throw error;
  } finally {
    sampler.stdin.end();
    lines.close();
    sampler.kill();
  }
}

if (process.argv[2] === '--trial') {
  await trial(process.argv[3]!, process.argv[4]!);
} else {
  assert.equal(process.platform, 'win32');
  const base = resolve('artifacts/r10-native-lifecycle-v4');
  mkdirSync(base, { recursive: true });
  const output = mkdtempSync(join(base, 'run-'));
  const project = join(output, 'project');
  const generated = createNativeAccessFixture(project);
  console.log('Lifecycle evidence directory:', output);
  const files = [
    binary,
    script,
    'scripts/r10/read-process-memory.ps1',
    'scripts/r10/native-access-fixture.ts',
    'docs/testing/R10-NATIVE-LIFECYCLE-v4.json',
    'docs/testing/R10-REFERENCE-PROFILE-v1.json',
    'studio/runtime-host/native-session-host.ts',
    'studio/workspace/runtime-session-worker.ts',
    'studio/presentation/native-render-bridge.ts',
    'studio/runtime-host/native-project-session.ts',
    'studio/compiler/native-project-loader.ts',
    'studio/compiler/native-module-compiler.ts',
    'studio/presentation/native-world-projection.ts',
    'studio/presentation/native-object-projection.ts',
    'studio/compiler/native-project-contract.ts',
    'studio/compiler/native-prefab-loader.ts',
    'studio/runtime-host/adapters/native-runtime-client.ts',
    ...generated.map((p) => join(project, p)),
  ];
  const hashes = Object.fromEntries(
    files.map((path) => [
      path,
      createHash('sha256').update(readFileSync(path)).digest('hex'),
    ]),
  );
  writeFileSync(
    join(output, 'source-hashes.json'),
    JSON.stringify(hashes, null, 2),
  );
  const runs = [];
  for (let repetition = 0; repetition < 3; repetition++) {
    const path = join(output, `trial-${repetition}.json`);
    const child = spawn(process.execPath, [script, '--trial', project, path], {
      windowsHide: true,
      stdio: 'inherit',
    });
    const code = await new Promise<number | null>((resolve, reject) => {
      child.on('error', reject);
      child.on('exit', resolve);
    });
    assert.equal(code, 0, `trial ${repetition} failed; see ${path}`);
    runs.push(JSON.parse(readFileSync(path, 'utf8')));
  }
  for (const [path, expected] of Object.entries(hashes)) {
    assert.equal(
      createHash('sha256').update(readFileSync(path)).digest('hex'),
      expected,
      `Source changed during measurement: ${path}`,
    );
  }
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        correctness: 'PASS',
        lifecycleMemory: 'PASS',
        qualification: 'NOT_RUN',
        output,
        runs,
        hashes,
      },
      null,
      2,
    ),
  );
  console.log('PASS native lifecycle memory', output);
}
