import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { readFileSync, readdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
const resultPath = resolve(process.argv[2]);
const baseline = JSON.parse(readFileSync(resultPath, 'utf8'));
assert.equal(baseline.status, 'PASS');
const verifyInputs = () => {
  for (const [path, expected] of Object.entries(
    baseline.bundleHashes ?? baseline.deployedHashes,
  ))
    assert.equal(
      createHash('sha256').update(readFileSync(path)).digest('hex'),
      expected,
      path,
    );
};
verifyInputs();
const root = baseline.isolated,
  project = join(root, 'project');
const recipe = process.argv[3] ?? 'native:component-access/1';
assert(
  [
    'native:component-access/1',
    'native:sdk-contract/1',
    'native:admission-contract/1',
    'native:hierarchy-authoring/1',
    'native:3d-authoring/1',
    'native:prefab-authoring/1',
    'native:ui-authoring/1',
    'native:animation-authoring/1',
    'native:capability-lifecycle/1',
  ].includes(recipe),
);
const authoring = Boolean(baseline.result?.publicRecipes);
const hostRelative = authoring
  ? 'dist/electron/engine-mcp/server.js'
  : baseline.sdkEvidence
    ? 'dist/electron/host/mcp.mjs'
    : 'host/mcp.mjs';
const resultsDir = join(project, '.aigame/local/test-results');
const before = readdirSync(resultsDir).sort();
const child = spawn(
  join(root, 'electron/electron.exe'),
  [join(root, hostRelative), '--project', project],
  {
    cwd: project,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      PATH: join(process.env.SystemRoot, 'System32'),
      Path: join(process.env.SystemRoot, 'System32'),
      NODE_PATH: '',
      AIGAME_STUDIO_KERNEL_CLI: join(root, 'bin/kernelctl.exe'),
      AIGAME_STUDIO_WORLD_RUNTIME: join(
        root,
        authoring ? 'bin/game-runtime.exe' : 'bin/script-host.exe',
      ),
      AIGAME_STUDIO_GAME_RUNTIME: join(
        root,
        authoring ? 'bin/ai-game-player.exe' : 'bin/unused.exe',
      ),
      AIGAME_STUDIO_ASSET_BROKER_URL: '',
      AIGAME_STUDIO_ASSET_BROKER_TOKEN: '',
    },
  },
);
const events = [];
let stderr = '';
child.stderr.on('data', (b) => (stderr += b));
const pending = new Map();
const lines = createInterface({ input: child.stdout });
lines.on('line', (line) => {
  const m = JSON.parse(line);
  events.push(m);
  pending.get(m.id)?.(m);
});
const send = (m) =>
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
const request = (id, method, params) =>
  new Promise((resolve) => {
    pending.set(id, resolve);
    send({ id, method, params });
  });
const exit = new Promise((resolve) =>
  child.once('exit', (code) => resolve(code)),
);
const timeout = setTimeout(() => {
  child.kill();
  throw Error('cancellation regression timeout');
}, 90000);
let report;
try {
  // Both writes precede the first native-worker completion; the notification targets a live opening request.
  send({
    id: 1,
    method: 'tools/call',
    params: {
      name: 'capability.test.run',
      arguments: { id: recipe },
    },
  });
  send({
    method: 'notifications/cancelled',
    params: { requestId: 1, reason: 'conformance cancellation' },
  });
  await request(2, 'ping', {});
  let retry;
  for (let i = 0; i < 20; i++) {
    retry = await request(3 + i, 'tools/call', {
      name: 'capability.test.run',
      arguments: { id: recipe },
    });
    if (retry.result.structuredContent?.code !== 'NATIVE_TEST_BUSY') break;
    await new Promise((r) => setTimeout(r, 25));
  }
  assert.equal(
    retry.result.structuredContent?.passed,
    true,
    JSON.stringify(retry),
  );
  assert(
    !events.some((m) => m.id === 1),
    'Cancelled request must not return a passing receipt',
  );
  const after = readdirSync(resultsDir).sort();
  const retryReceipt = retry.result.structuredContent;
  const retryFile = `${retryReceipt.testRunId.replace(':', '_')}.json`;
  // Reports are content-addressed. A deterministic admission recipe reuses its
  // existing report; process-identity recipes normally create a new report.
  const expectedNewReports = before.includes(retryFile) ? [] : [retryFile];
  const newReports = after.filter((p) => !before.includes(p));
  assert.deepEqual(
    newReports,
    expectedNewReports,
    'No report beyond the successful retry',
  );
  assert(after.includes(retryFile));
  const persisted = JSON.parse(
    readFileSync(join(resultsDir, retryFile), 'utf8'),
  );
  const {
    passed,
    testRunId,
    detailTool: _detailTool,
    ...recipeResult
  } = retryReceipt;
  assert.equal(passed, true);
  assert.equal(persisted.testRunId, testRunId);
  assert.deepEqual(persisted.result, recipeResult);
  assert.equal(
    after.length,
    before.length + expectedNewReports.length,
    'Existing history must be retained',
  );
  report = {
    status: 'PASS',
    recipe,
    scope:
      'MCP cancellation during recipe opening, registry cleanup and retry; not mid-Tick interruption',
    cancelledRequest: 1,
    retry: retry.result.structuredContent,
    newReports,
    reusedReport: before.includes(retryFile),
    persistedResultVerified: true,
    events,
  };
} finally {
  child.stdin.end();
  assert.equal(await exit, 0, stderr);
  clearTimeout(timeout);
  lines.close();
}
verifyInputs();
report.inputs = {
  producer: resultPath,
  producerSha256: createHash('sha256')
    .update(readFileSync(resultPath))
    .digest('hex'),
  runnerSha256: createHash('sha256')
    .update(readFileSync(new URL(import.meta.url)))
    .digest('hex'),
};
const output = join(
  mkdtempSync(join(resolve(resultPath, '..'), 'cancellation-')),
  'result.json',
);
writeFileSync(output, JSON.stringify(report, null, 2));
console.log(JSON.stringify({ status: report.status, output }));
