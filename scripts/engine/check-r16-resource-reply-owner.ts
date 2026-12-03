import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { NativeUiResourceReplyOwner } from '../../studio/electron/native-ui-resource-reply.ts';
import { NATIVE_UI_FONT_V2 } from '../../studio/contracts/native-ui-resources-v2.ts';
import type { NativeUiPresentationResourceV2 } from '../../studio/contracts/native-ui-presentation-resource-v2.ts';
import { runEngineGate } from './evidence.ts';

const path = 'third-party/ai-game-sans-sc/AIGameSansSC.ttf';
const id = '00000000-0000-4000-8000-000000000001', next = '00000000-0000-4000-8000-000000000002';
const make = (): NativeUiPresentationResourceV2 => ({ kind: 'font', mime: 'font/ttf', token: 'owned-session', metadata: NATIVE_UI_FONT_V2, bytes: new Uint8Array(readFileSync(path)) });
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node', packages: 'external', format: 'esm', write: false, metafile: true, logLevel: 'silent' });
await runEngineGate('R16', 'r16-game-ui-audio/1', 'resource-reply-owner', 'REPLY_OWNERSHIP_NOT_RSS_QUALIFICATION', [
  { id: 'receipt-retires-main-only-after-independent-receiver-copy', async run() {
    const owner = new NativeUiResourceReplyOwner(), resource = make();
    const reply = await owner.read('1/frame', id, async () => resource);
    const receiver = structuredClone(reply);
    assert.equal(owner.acknowledge('1/frame', id), true);
    assert.equal(resource.bytes.byteLength, 0);
    assert.deepEqual(receiver.bytes, new Uint8Array(readFileSync(path)));
    assert.equal(owner.acknowledge('1/frame', id), false);
    receiver.bytes.buffer.transfer(0);
    return { releasedMainBytes: NATIVE_UI_FONT_V2.bytes, receiverExact: true, duplicateRejected: true };
  } },
  { id: 'wrong-frame-wrong-receipt-and-early-ack-cannot-release-newer-reply', async run() {
    const owner = new NativeUiResourceReplyOwner(), resource = make();
    const pending = owner.read('1/frame', next, async () => resource);
    assert.equal(owner.acknowledge('1/frame', next), false);
    await pending;
    assert.equal(owner.acknowledge('2/frame', next), false);
    assert.equal(owner.acknowledge('1/frame', id), false);
    assert.equal(resource.bytes.byteLength, NATIVE_UI_FONT_V2.bytes);
    assert.equal(owner.acknowledge('1/frame', next), true);
  } },
  { id: 'one-pending-lane-invalid-receipt-rejected-before-read', async run() {
    const owner = new NativeUiResourceReplyOwner(); let calls = 0;
    const read = async () => { calls++; return make(); };
    await assert.rejects(owner.read('1/frame', 'bad', read), { code: 'NATIVE_UI_RESOURCE_RECEIPT_INVALID' });
    assert.equal(calls, 0);
    await owner.read('1/frame', id, read);
    await assert.rejects(owner.read('1/frame', next, read), { code: 'NATIVE_UI_RESOURCE_BUSY' });
    assert.equal(calls, 1); owner.retire('1/');
  } },
  { id: 'retired-inflight-read-releases-late-bytes-without-clearing-new-lane', async run() {
    const owner = new NativeUiResourceReplyOwner(), old = make(), newer = make();
    let finish!: (value: NativeUiPresentationResourceV2) => void;
    const pending = owner.read('1/old', id, () => new Promise(resolve => { finish = resolve; }));
    const rejected = assert.rejects(pending, { code: 'NATIVE_UI_SESSION_STALE' });
    owner.retire('1/'); await owner.read('1/new', next, async () => newer);
    finish(old); await rejected;
    assert.equal(old.bytes.byteLength, 0); assert.equal(newer.bytes.byteLength, NATIVE_UI_FONT_V2.bytes);
    assert.equal(owner.acknowledge('1/new', next), true);
  } },
  { id: 'read-error-clears-lane-and-terminal-retirement-is-owner-scoped', async run() {
    const owner = new NativeUiResourceReplyOwner();
    await assert.rejects(owner.read('1/frame', id, async () => { throw Error('read failure'); }), /read failure/);
    const resource = make(); await owner.read('1/frame', next, async () => resource);
    owner.retire('2/'); assert.equal(resource.bytes.byteLength, NATIVE_UI_FONT_V2.bytes);
    owner.retire('1/'); assert.equal(resource.bytes.byteLength, 0);
    assert.equal(owner.acknowledge('1/frame', next), false);
  } },
], [...Object.keys(deps.metafile.inputs), 'docs/testing/R16-RESOURCE-REPLY-RETIREMENT.json', path]);
