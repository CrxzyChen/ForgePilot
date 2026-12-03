import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
const version = 'engine-host-schedule/1';
const base = resolve('artifacts/engine-product/N01');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'protocol-'));
const checks: string[] = [];
async function connect() {
  const child = spawn(
    resolve('target/debug/game-runtime.exe'),
    ['--host-schedule'],
    { windowsHide: true },
  );
  const messages: Record<string, unknown>[] = [];
  let buffer = '',
    stderr = '',
    id = 0;
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => {
    buffer += chunk;
    for (;;) {
      const end = buffer.indexOf('\n');
      if (end < 0) break;
      messages.push(JSON.parse(buffer.slice(0, end)));
      buffer = buffer.slice(end + 1);
    }
  });
  child.stderr.on('data', (chunk: Buffer) => {
    stderr += chunk.toString();
  });
  const closed = new Promise<number | null>((done, reject) => {
    child.on('error', reject);
    child.on('close', done);
  });
  async function next() {
    for (let n = 0; n < 400; n++) {
      if (messages.length) return messages.shift()!;
      await new Promise((done) => setTimeout(done, 5));
    }
    throw Error('Missing protocol reply: ' + stderr);
  }
  const ready = await next();
  assert.deepEqual(ready, { version, status: 'ready' });
  return {
    child,
    next,
    raw: (line: string) => child.stdin.write(line + '\n'),
    async command(action: Record<string, unknown>) {
      child.stdin.write(JSON.stringify({ version, id: ++id, action }) + '\n');
      const ack = await next();
      assert.equal(ack.status, 'ack');
      assert.equal(ack.id, id);
      return ack;
    },
    async close() {
      child.stdin.end();
      const kill = setTimeout(() => child.kill(), 2000);
      try {
        return await closed;
      } finally {
        clearTimeout(kill);
      }
    },
  };
}
const port = await connect();
try {
  assert.equal((await port.command({ op: 'resume' })).error, null);
  const first = await port.next();
  assert.equal(first.status, 'tick');
  assert.equal((await port.command({ op: 'pause' })).error, null);
  assert.equal(
    (
      await port.command({
        op: 'complete',
        epoch: 999,
        permit: first.permit,
        executed: true,
      })
    ).error,
    'HOST_SCHEDULE_PERMIT_STALE',
  );
  assert.equal(
    (
      await port.command({
        op: 'complete',
        epoch: first.epoch,
        permit: first.permit,
        executed: true,
      })
    ).error,
    null,
  );
  assert.equal(
    (
      await port.command({
        op: 'complete',
        epoch: first.epoch,
        permit: first.permit,
        executed: true,
      })
    ).error,
    'HOST_SCHEDULE_NO_TICK',
  );
  checks.push('wrong-epoch-and-duplicate-completion-rejected');
  for (const ticks of [0, 9])
    assert.equal(
      (await port.command({ op: 'manual', ticks })).error,
      'HOST_SCHEDULE_MANUAL_LIMIT',
    );
  await port.command({ op: 'fail' });
  for (const action of [{ op: 'resume' }, { op: 'manual', ticks: 1 }])
    assert.equal((await port.command(action)).error, 'HOST_SCHEDULE_FAILED');
  checks.push('bounded-manual-and-terminal-failure');
  assert.equal((await port.command({ op: 'reset' })).error, null);
  assert.equal((await port.command({ op: 'resume' })).error, null);
  const second = await port.next();
  assert.equal(second.status, 'tick');
  assert.equal(second.epoch, (first.epoch as number) + 1);
  assert.equal(
    (
      await port.command({
        op: 'complete',
        epoch: first.epoch,
        permit: first.permit,
        executed: true,
      })
    ).error,
    'HOST_SCHEDULE_PERMIT_STALE',
  );
  checks.push('explicit-replacement-invalidates-old-permit');
} finally {
  await port.close();
}
for (const [name, line, expected] of [
  [
    'wrong-version',
    JSON.stringify({ version: 'wrong', id: 1, action: { op: 'resume' } }),
    'HOST_SCHEDULE_REQUEST_IDENTITY',
  ],
  [
    'unsafe-identity',
    JSON.stringify({
      version,
      id: Number.MAX_SAFE_INTEGER + 1,
      action: { op: 'resume' },
    }),
    'HOST_SCHEDULE_REQUEST_IDENTITY',
  ],
  [
    'unknown-field',
    JSON.stringify({ version, id: 1, action: { op: 'pause', unknown: true } }),
    'HOST_SCHEDULE_REQUEST_INVALID',
  ],
  ['oversized-frame', ' '.repeat(513), 'HOST_SCHEDULE_REQUEST_INVALID'],
]) {
  const bad = await connect();
  try {
    bad.raw(line!);
    assert.deepEqual(await bad.next(), {
      version,
      status: 'failed',
      code: expected,
    });
    assert.notEqual(await bad.close(), 0);
    checks.push(name!);
  } finally {
    await bad.close();
  }
}
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify({ status: 'PASS', checks, failures: [], skips: [] }, null, 2) +
    '\n',
);
console.log({ status: 'PASS', output, checks });
