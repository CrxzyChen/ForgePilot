import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { prepareNativeUiLayoutSourceV2 } from '../compiler/native-ui-prepared-source-v2.ts';
import { NativeUiHostV2 } from './native-ui-host-v2.ts';
import type { NativeProcessTransport } from './adapters/native-runtime-client.ts';

await test('native host reset admits declared styles and rejects a substituted style', async () => {
  const text = JSON.stringify({
    version: 'native-ui-document/2',
    styles: { version: 'native-ui-styles/1', rules: {
      'ui:button': { normal: { background: [0.1, 0.1, 0.1, 1], text: [1, 1, 1, 1], border: [0.5, 0.5, 0.5, 1] }, border_width: 1, padding: [2, 4, 2, 4] },
    } },
    nodes: [{ id: 'button', kind: 'button', text_style: { size: 16, align: 'left' }, image: null, style: 'ui:button' }],
  });
  const source = prepareNativeUiLayoutSourceV2(text, createHash('sha256').update(text).digest('hex'));
  const transport = (substitute: boolean) => {
    const child = Object.assign(new EventEmitter(), {
      stdin: Object.assign(new EventEmitter(), { write(frame: string) {
        const request = JSON.parse(frame) as { command: { session: string } };
        const descriptor = source.nodes[0]!;
        const value = { session: request.command.session, revision: 0, focus: null, work: null,
          nodes: [{ ...descriptor, bounds: { x: 0, y: 0, width: 100, height: 40 }, clipped: { x: 0, y: 0, width: 100, height: 40 }, visible: true, enabled: true, text: 'Trade',
            style: { ...descriptor.style!, border_width: substitute ? 2 : 1 } }] };
        queueMicrotask(() => child.stdout.emit('data', Buffer.from(JSON.stringify({ ok: true, value }) + '\n')));
        return true;
      } }),
      stdout: new EventEmitter(), stderr: new EventEmitter(),
      kill() { queueMicrotask(() => child.emit('close', 0, null)); return true; },
    });
    return child as NativeProcessTransport;
  };
  let delivered = 0;
  const options = { executable: 'unused-trusted-test-transport', projectRoot: '.', observeWork: false,
    publish: () => { delivered++; } };
  const host = await NativeUiHostV2.open({ ...options, transport: transport(false) }, source, [1280, 720]);
  assert.equal(delivered, 1);
  await host.dispose();
  assert.equal(host.residency.retainedNodes, 0);
  await assert.rejects(NativeUiHostV2.open({ ...options, transport: transport(true) }, source, [1280, 720]));
  assert.equal(delivered, 1, 'A changed style under the same admitted source must not publish');
});
