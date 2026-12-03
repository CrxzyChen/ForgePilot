import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { handleRuntimeBrokerRequest } from '../studio/electron/runtime-broker-http.ts';
import { handleAssetBrokerRequest } from '../studio/electron/asset-broker-http.ts';
import { callNativeRuntimeBridge } from '../studio/server/native-runtime-bridge-client.ts';
import type { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';

const base = resolve('artifacts/r10-live-runtime-bridge-failures-v1');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const files = [
  'scripts/check-r10-live-runtime-bridge-failures.ts',
  'docs/testing/R10-LIVE-RUNTIME-BRIDGE-FAILURES-v1.json',
  'studio/electron/asset-broker-http.ts',
  'studio/electron/runtime-broker-http.ts',
  'studio/server/native-runtime-bridge-client.ts',
];
const hashes = () =>
  Object.fromEntries(
    files.map((p) => [
      p,
      createHash('sha256').update(readFileSync(p)).digest('hex'),
    ]),
  );
const sources = hashes();
const root = resolve('fixtures/r10/native-project');
let requests = 0,
  dispatches = 0;
let mode = 'owner';
let value: unknown = { sessionId: 'session:test' };
let entered = () => {};
let release: () => void = () => {};
const owner = {
  lifetimeSignal: new AbortController().signal,
  executeNativeLive: async () => {
    dispatches++;
    return value;
  },
} as unknown as StudioCommandRegistry;
const server = createServer((req, res) => {
  requests++;
  if (mode === 'asset') {
    void handleAssetBrokerRequest(
      {
        token: 'test-token',
        activeRoot: () => root,
        dispatch: async () => ({ asset: 'existing-route' }),
      },
      req,
      res,
    );
    return;
  }
  if (mode === 'owner') {
    void handleRuntimeBrokerRequest(
      { token: 'test-token', activeRoot: () => root, owner: () => owner },
      req,
      res,
    );
    return;
  }
  void (async () => {
    for await (const _ of req) {
      /* Drain the bounded test request. */
    }
    if (mode === 'large') {
      res.end('x'.repeat(4 * 1024 * 1024 + 1));
      return;
    }
    if (mode === 'truncated') {
      res.writeHead(200, {
        'content-type': 'application/json',
        'content-length': '200',
      });
      res.write('{"ok":true,');
      res.flushHeaders();
      // The caller explicitly releases the broken transport after receiving headers.
      release = () => res.destroy();
      entered();
      return;
    }
    if (mode === 'cancel') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.write('{"ok":true,');
      dispatches++;
      release = () => res.end('"value":{"committed":true}}');
      entered();
      return;
    }
    res.end(mode);
  })().catch((error) => res.destroy(error));
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const address = server.address();
assert(address && typeof address !== 'string');
const connection = {
  url: `http://127.0.0.1:${address.port}/v1/runtime-tools`,
  token: 'test-token',
};
const call = (args: Record<string, unknown> = {}, signal?: AbortSignal) =>
  callNativeRuntimeBridge(root, 'runtime.read_state', args, connection, signal);
const cases: string[] = [];
let failure: string | undefined;
try {
  await assert.rejects(call({ text: '界'.repeat(100000) }), {
    code: 'RUNTIME_BRIDGE_REQUEST_LIMIT',
  });
  assert.equal(requests, 0);
  assert.equal(dispatches, 0);
  cases.push('utf8-request-limit-before-network');
  const response = await fetch(connection.url, {
    method: 'POST',
    headers: { authorization: 'Bearer test-token' },
    body: JSON.stringify({
      projectRoot: root,
      name: 'runtime.read_state',
      arguments: { text: 'x'.repeat(262144) },
    }),
  });
  assert.equal(response.status, 400);
  assert.equal(
    ((await response.json()) as { error: { code: string } }).error.code,
    'ASSET_BROKER_REQUEST_TOO_LARGE',
  );
  assert.equal(dispatches, 0);
  cases.push('raw-oversize-request-never-dispatched');
  assert.deepEqual(await call(), value);
  assert.equal(dispatches, 1);
  value = { text: 'x'.repeat(4 * 1024 * 1024) };
  await assert.rejects(call(), { code: 'RUNTIME_BRIDGE_RESPONSE_LIMIT' });
  assert.equal(dispatches, 2);
  cases.push('owner-response-bounded-after-single-dispatch');
  const requestOverhead = Buffer.byteLength(
    JSON.stringify({
      projectRoot: root,
      name: 'runtime.read_state',
      arguments: { text: '' },
    }),
  );
  value = {
    text: 'x'.repeat(
      4 * 1024 * 1024 -
        Buffer.byteLength(JSON.stringify({ ok: true, value: { text: '' } })),
    ),
  };
  const exact = await call({ text: 'x'.repeat(262144 - requestOverhead) });
  assert.deepEqual(exact, value);
  cases.push('exact-request-and-response-byte-limits-accepted');
  mode = 'asset';
  const assetResponse = await fetch(
    connection.url.replace('/v1/runtime-tools', '/v1/asset-tools'),
    {
      method: 'POST',
      headers: { authorization: 'Bearer test-token' },
      body: JSON.stringify({
        projectRoot: root,
        name: 'asset.job_list',
        arguments: {},
      }),
    },
  );
  assert.equal(assetResponse.status, 200);
  assert.deepEqual(await assetResponse.json(), {
    ok: true,
    value: { asset: 'existing-route' },
  });
  const wrongRoute = await fetch(connection.url, {
    method: 'POST',
    headers: { authorization: 'Bearer test-token' },
    body: '{}',
  });
  assert.equal(wrongRoute.status, 404);
  await wrongRoute.arrayBuffer();
  cases.push('default-asset-route-remains-isolated-and-compatible');
  mode = 'large';
  const beforeLarge = requests;
  await assert.rejects(call(), { code: 'RUNTIME_BRIDGE_RESPONSE_LIMIT' });
  assert.equal(requests, beforeLarge + 1);
  cases.push('client-response-limit-no-retry');
  for (const bad of [
    'not json',
    'null',
    '[]',
    '{}',
    '{"ok":true}',
    '{"ok":"true","value":1}',
    '{"ok":false,"error":{"code":17,"message":"bad"}}',
  ]) {
    mode = bad;
    const before: number = requests;
    await assert.rejects(call(), { code: 'RUNTIME_BRIDGE_RESPONSE' });
    assert.equal(requests, before + 1);
  }
  cases.push('malformed-json-and-envelopes-rejected');
  mode = 'truncated';
  let ready = new Promise<void>((r) => {
    entered = r;
  });
  const beforeTruncated = requests;
  const broken = call();
  const rejected = assert.rejects(broken, {
    code: 'RUNTIME_BRIDGE_UNAVAILABLE',
  });
  await ready;
  release();
  await rejected;
  assert.equal(requests, beforeTruncated + 1);
  cases.push('truncated-response-unknown-outcome-no-retry');
  mode = 'cancel';
  ready = new Promise<void>((r) => {
    entered = r;
  });
  const controller = new AbortController(),
    beforeCancel = requests,
    beforeDispatch = dispatches;
  const pending = call({}, controller.signal);
  const canceled = assert.rejects(pending, {
    code: 'RUNTIME_BRIDGE_UNAVAILABLE',
  });
  await ready;
  controller.abort();
  await canceled;
  release();
  assert.equal(requests, beforeCancel + 1);
  assert.equal(dispatches, beforeDispatch + 1);
  cases.push('cancel-after-dispatch-does-not-claim-rollback-or-retry');
  mode = 'owner';
  const beforeAbort = requests;
  await assert.rejects(call({}, AbortSignal.abort()), {
    code: 'RUNTIME_BRIDGE_UNAVAILABLE',
  });
  assert.equal(requests, beforeAbort);
  cases.push('already-aborted-request-no-network');
} catch (error) {
  failure = error instanceof Error ? error.stack : String(error);
} finally {
  server.closeAllConnections();
  await new Promise<void>((r) => server.close(() => r()));
}
assert.deepEqual(hashes(), sources);
writeFileSync(
  join(out, 'result.json'),
  JSON.stringify(
    {
      result: failure ? 'FAIL' : 'PASS',
      cases,
      failure,
      sources,
      requests,
      dispatches,
      performance: 'NOT_RUN',
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ out, cases, failure }));
if (failure) process.exitCode = 1;
