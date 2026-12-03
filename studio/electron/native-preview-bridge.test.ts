import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolve } from 'node:path';
import { dispatchNativePreview } from './native-preview-bridge.ts';

const root = resolve('artifacts/native-preview-bridge-test');
void test('preview bridge rejects foreign roots and commands before dispatch', async () => {
  let calls = 0;
  const owner = { async executeNativeLive() { calls++; return {}; } };
  await assert.rejects(dispatchNativePreview(owner, root, resolve('elsewhere'), 'player.preview.start', {}, () => true), { code: 'WORKSPACE_CHANGED' });
  await assert.rejects(dispatchNativePreview(owner, root, root, 'runtime.start', {}, () => true), { code: 'NATIVE_PREVIEW_ARGUMENT' });
  await assert.rejects(dispatchNativePreview(owner, root, root, 'player.preview.start', { payload: 'x'.repeat(9000) }, () => true), { code: 'NATIVE_PREVIEW_RETURN_LIMIT' });
  assert.equal(calls, 0);
});

void test('preview bridge keeps stop available and rejects stale completion', async () => {
  let release!: () => void, current = true;
  const preparation = new Promise<void>(r => { release = r; });
  const calls: string[] = [];
  const owner = { async executeNativeLive(command: string) {
    calls.push(command);
    if (command === 'player.preview.start') await preparation;
    return { status: command === 'player.preview.stop' ? 'stopped' : 'running' };
  } };
  const start = dispatchNativePreview(owner, root, root, 'player.preview.start', {}, () => current);
  const rejected = assert.rejects(start, { code: 'WORKSPACE_CHANGED' });
  try {
  await Promise.resolve();
  await assert.rejects(dispatchNativePreview(owner, root, root, 'player.preview.restart', {}, () => true), { code: 'NATIVE_PREVIEW_BRIDGE_BUSY' });
  assert.deepEqual(await dispatchNativePreview(owner, root, root, 'player.preview.stop', {}, () => true), { status: 'stopped' });
  } finally { current = false; release(); }
  await rejected;
  assert.deepEqual(calls, ['player.preview.start', 'player.preview.stop']);
});
