import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PassThrough } from 'node:stream';
import { EventEmitter } from 'node:events';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { NativeGameHostClient } from './native-game-host-client.ts';
import {
  NATIVE_GAME_HOST,
  decodeNativeGameReply,
} from '../../contracts/native-game-host.ts';

const owner = 'preview:test';
const state = {
  version: 'player-host-dispatch/1',
  tick: 1,
  paused: true,
  overloaded: false,
  failed: false,
  inFlight: false,
  queuedDeliveries: 0,
  pendingInputs: 0,
  cancelled: false,
  ended: false,
};
const reply = (
  sequence: number,
  status: string,
  value: unknown = state,
  error: string | null = null,
) =>
  Buffer.from(
    JSON.stringify({
      protocol: NATIVE_GAME_HOST,
      owner,
      sequence,
      status,
      state: value,
      error,
    }) + '\n',
  );
function setup() {
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
  });
  return {
    child,
    client: new NativeGameHostClient(
      child as unknown as ChildProcessWithoutNullStreams,
      owner,
    ),
  };
}
void test('quality receipt accepts only the native tier and cannot replace terminal release proof', () => {
  for (const renderQuality of ['low','medium','high']) {
    const message = decodeNativeGameReply(reply(0, 'READY', { ...state, renderQuality }), owner);
    assert.equal((message.state as {renderQuality: string}).renderQuality, renderQuality);
  }
  for (const renderQuality of [null, 'auto', 1]) {
    assert.throws(() => decodeNativeGameReply(reply(0, 'READY', { ...state, renderQuality }), owner), {code:'NATIVE_GAME_HOST_PROTOCOL'});
  }
  assert.throws(() => decodeNativeGameReply(reply(1, 'CLOSED', { tick:1, renderQuality:'high' }), owner), {code:'NATIVE_GAME_HOST_PROTOCOL'});
});
void test('native protocol failure cannot be healed by a later clean terminal', async () => {
  const { child, client } = setup();
  try {
    child.stdout.write(reply(0, 'READY'));
    await client.ready;
    const request = client.request('read-state');
    await Promise.resolve();
    const rejected = assert.rejects(request, { code: 'NATIVE_GAME_HOST_IDENTITY' });
    child.stdout.write(reply(0, 'FAILED', null, 'NATIVE_GAME_HOST_IDENTITY'));
    child.stdout.write(reply(0, 'CLOSED', {
      tick: 9, workerReleased: true, audioReleased: true,
      rendererReleased: true, windowReleased: true,
    }));
    await rejected;
    assert.equal(client.closed, false);
    assert.equal(client.terminal, null);
  } finally { client.detach(); }
});
void test('native end without terminal release proof remains unproven', async () => {
  const { child, client } = setup();
  try {
    child.stdout.write(reply(0, 'READY'));
    await client.ready;
    const request = client.request('read-state');
    await Promise.resolve();
    const rejected = assert.rejects(request, { code: 'NATIVE_GAME_HOST_EXIT_UNPROVEN' });
    child.stdout.emit('end');
    await rejected;
    assert.equal(client.closed, false);
    assert.equal(client.terminal, null);
  } finally { client.detach(); }
});
void test('native host client orders split frames and requires terminal teardown', async () => {
  const { child, client } = setup();
  try {
    const ready = reply(0, 'READY');
    child.stdout.write(ready.subarray(0, 13));
    child.stdout.write(ready.subarray(13));
    assert.equal((await client.ready).tick, 1);
    const pending = client.request('pause');
    await Promise.resolve();
    assert.equal(
      JSON.parse(child.stdin.read().toString()).operation.op,
      'pause',
    );
    child.stdout.write(reply(1, 'STATE'));
    assert.equal((await pending).sequence, 1);
    const closing = client.request('close');
    await Promise.resolve();
    const terminal = {
      tick: 1,
      workerReleased: true,
      audioReleased: true,
      rendererReleased: true,
      windowReleased: true,
    };
    child.stdout.write(reply(2, 'CLOSED', terminal));
    await closing;
    assert(client.closed);
    assert.deepEqual(client.terminal, terminal);
  } finally {
    client.detach();
  }
});
void test('native host client rejects stale response without accepting new state', async () => {
  const { child, client } = setup();
  try {
    child.stdout.write(reply(0, 'READY'));
    await client.ready;
    const request = client.request('read-state');
    await Promise.resolve();
    const rejected = assert.rejects(
      request,
      /Native game session control failed/,
    );
    child.stdout.write(reply(2, 'STATE', { ...state, tick: 999 }));
    await rejected;
    assert.equal(client.lastState?.tick, 1);
  } finally {
    client.detach();
  }
});
void test('a changed tier cannot install state into an existing session', async () => {
  const {child,client}=setup();
  try {
    child.stdout.write(reply(0,'READY',{...state,renderQuality:'low'}));
    await client.ready;
    const request=client.request('read-state');
    await Promise.resolve();
    const rejected=assert.rejects(request,{code:'NATIVE_GAME_HOST_QUALITY_CHANGED'});
    child.stdout.write(reply(1,'STATE',{...state,tick:2,renderQuality:'high'}));
    await rejected;
    assert.equal(client.lastState?.tick,1);
    assert.equal(client.lastState?.renderQuality,'low');
  } finally { client.detach(); }
});
void test('native host framing rejects wrong owner, false teardown and malformed data', () => {
  assert.throws(() =>
    decodeNativeGameReply(reply(0, 'READY'), 'preview:other'),
  );
  assert.throws(() =>
    decodeNativeGameReply(
      reply(1, 'CLOSED', { tick: 1, workerReleased: false }),
      owner,
    ),
  );
  assert.throws(() => decodeNativeGameReply(Buffer.alloc(8193), owner));
  assert.throws(() => decodeNativeGameReply(Buffer.from([255]), owner));
  assert.throws(() =>
    decodeNativeGameReply(
      reply(1, 'STATE', { ...state, queuedDeliveries: 9 }),
      owner,
    ),
  );
});

void test('native window close preserves teardown while an on-demand status request waits', async () => {
  const { child, client } = setup();
  try {
    child.stdout.write(reply(0, 'READY'));
    await client.ready;
    const request = client.request('read-state');
    await Promise.resolve();
    const rejected = assert.rejects(
      request,
      /Native game session control failed/,
    );
    const terminal = {
      tick: 9,
      workerReleased: true,
      audioReleased: true,
      rendererReleased: true,
      windowReleased: true,
    };
    child.stdout.write(reply(0, 'CLOSED', terminal));
    await rejected;
    assert(client.closed);
    assert.deepEqual(client.terminal, terminal);
    assert.equal(client.terminalError, null);
    await client.waitForIdle();
  } finally {
    client.detach();
  }
});
