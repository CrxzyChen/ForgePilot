import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeUiHost } from '../studio/runtime-host/native-ui-host.ts';
import { readNativeUiSource } from '../studio/compiler/native-ui-source.ts';
const base = resolve('artifacts/r10-ui-source-loading-v1');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const root = join(out, 'project');
mkdirSync(root);
const executable = resolve('target/debug/ui-runtime.exe');
const paths = [
  'scripts/check-r10-ui-source.ts',
  'docs/testing/R10-UI-SOURCE-LOADING-v1.json',
  'docs/testing/R10-UI-SOURCE-ASYNC-v1.json',
  'studio/compiler/native-ui-source.ts',
  'studio/runtime-host/native-ui-host.ts',
  'studio/runtime-host/adapters/native-ui-client.ts',
  'studio/runtime-host/adapters/native-runtime-client.ts',
  'studio/compiler/native-prepared-request.ts',
  'studio/runtime-host/adapters/native-reply-scan.ts',
  'studio/runtime-host/native-json-number.ts',
  'studio/contracts/native-ui-protocol.ts',
  'studio/contracts/project.ts',
  'studio/compiler/project-path.ts',
  executable,
];
const hash = (bytes: Buffer) =>
  createHash('sha256').update(bytes).digest('hex');
const hashes = () =>
  Object.fromEntries(paths.map((p) => [p, hash(readFileSync(p))]));
const before = hashes();
const cases: string[] = [];
const receipts: unknown[] = [];
let error: string | undefined;
const document = {
  version: 'native-ui-document/1',
  nodes: [
    {
      id: 'menu:start',
      parent: null,
      kind: 'button',
      anchors_min: [0, 0],
      anchors_max: [1, 1],
      offsets: [0, 0, 0, 0],
      visible: true,
      enabled: true,
      clip_children: false,
      text: '开始游戏',
    },
  ],
};
const source = join(root, 'menu.json');
try {
  writeFileSync(source, JSON.stringify(document));
  const opened = await NativeUiHost.openSource(
    { executable, projectRoot: root },
    'menu.json',
    [1280, 720],
  );
  try {
    assert.equal(opened.source.sha256, hash(readFileSync(source)));
    assert.equal((await opened.host.snapshot()).nodes.length, 1);
    await opened.host.input({ type: 'pointer_down', point: [10, 10] });
    assert.equal(
      (await opened.host.input({ type: 'pointer_up', point: [10, 10] })).routed
        .activated,
      'menu:start',
    );
    document.nodes[0]!.text = '修改后';
    writeFileSync(source, JSON.stringify(document));
    assert.equal(
      ((await opened.host.snapshot()).nodes[0] as { text: string }).text,
      '开始游戏',
    );
    const next = await NativeUiHost.openSource(
      { executable, projectRoot: root },
      'menu.json',
      [1280, 720],
    );
    try {
      assert.notEqual(next.source.sha256, opened.source.sha256);
      assert.equal(
        ((await next.host.snapshot()).nodes[0] as { text: string }).text,
        '修改后',
      );
      receipts.push(opened.source, next.source);
    } finally {
      await next.host.dispose();
      assert.equal(next.host.residency.childProcesses, 0);
    }
  } finally {
    await opened.host.dispose();
    assert.equal(opened.host.residency.childProcesses, 0);
  }
  cases.push('real-process-source-activation-and-revision-isolation');
  for (const path of [
    '../menu.json',
    '/menu.json',
    'C:/menu.json',
    'menu:stream.json',
    './menu.json',
    'a//b.json',
  ])
    await assert.rejects(() => readNativeUiSource(root, path), {
      code: 'NATIVE_UI_SOURCE_PATH',
    });
  const outside = join(out, 'outside');
  mkdirSync(outside);
  writeFileSync(join(outside, 'menu.json'), JSON.stringify(document));
  symlinkSync(
    outside,
    join(root, 'escape'),
    process.platform === 'win32' ? 'junction' : 'dir',
  );
  await assert.rejects(() => readNativeUiSource(root, 'escape/menu.json'), {
    code: 'NATIVE_UI_SOURCE_ESCAPE',
  });
  cases.push('portable-path-and-real-junction-boundary');
  for (const bytes of [Buffer.from('{'), Buffer.from([0xff, 0xfe])]) {
    writeFileSync(source, bytes);
    await assert.rejects(() => readNativeUiSource(root, 'menu.json'), {
      code: 'NATIVE_UI_SOURCE_JSON',
    });
  }
  writeFileSync(source, Buffer.alloc(4 * 1024 * 1024 + 1, 32));
  await assert.rejects(() => readNativeUiSource(root, 'menu.json'), {
    code: 'NATIVE_UI_SOURCE_LIMIT',
  });
  cases.push('invalid-json-utf8-and-byte-limit');
  const json = Buffer.from(JSON.stringify(document));
  const exact = Buffer.alloc(4 * 1024 * 1024, 32);
  json.copy(exact);
  writeFileSync(source, exact);
  let yielded = false;
  const reading = readNativeUiSource(root, 'menu.json');
  const scheduled = new Promise<void>((done) =>
    setImmediate(() => {
      yielded = true;
      done();
    }),
  );
  const loaded = await reading;
  assert.equal(yielded, true);
  await scheduled;
  assert.equal(loaded.receipt.bytes, exact.length);
  assert.equal(loaded.receipt.sha256, hash(exact));
  assert.deepEqual(loaded.document, document);
  cases.push('exact-byte-limit-and-event-loop-yield');
  const duringRead = new AbortController();
  const transport = Object.assign(new EventEmitter(), {
    stdout: new EventEmitter(),
    stderr: new EventEmitter(),
    stdin: Object.assign(new EventEmitter(), {
      write: () => {
        throw Error('unexpected write');
      },
    }),
    kill: () => {
      throw Error('unexpected kill');
    },
  });
  const pending = NativeUiHost.openSource(
    { executable, projectRoot: root, signal: duringRead.signal, transport },
    'menu.json',
    [1280, 720],
  );
  duringRead.abort();
  await assert.rejects(pending, { code: 'NATIVE_UI_HOST_ABORTED' });
  assert.equal(transport.eventNames().length, 0);
  assert.equal(transport.stdout.eventNames().length, 0);
  assert.equal(transport.stdin.eventNames().length, 0);
  cases.push('cancel-after-read-start-without-transport');
  const canceled = new AbortController();
  canceled.abort();
  await assert.rejects(
    NativeUiHost.openSource(
      { executable, projectRoot: root, signal: canceled.signal },
      'missing.json',
      [1, 1],
    ),
    { code: 'NATIVE_UI_HOST_ABORTED' },
  );
  cases.push('pre-aborted-before-file-read');
  writeFileSync(source, JSON.stringify({ ...document, version: 'invalid' }));
  await assert.rejects(
    NativeUiHost.openSource(
      { executable, projectRoot: root },
      'menu.json',
      [1, 1],
    ),
    /NATIVE_UI/,
  );
  cases.push('native-document-rejection');
  assert.deepEqual(hashes(), before);
} catch (e) {
  error = e instanceof Error ? e.stack : String(e);
}
writeFileSync(
  join(out, 'result.json'),
  JSON.stringify(
    {
      status: error ? 'FAIL' : 'PASS',
      cases,
      receipts,
      error,
      before,
      after: hashes(),
      qualification: 'NOT_RUN',
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ out, status: error ? 'FAIL' : 'PASS', error }));
if (error) process.exitCode = 1;
