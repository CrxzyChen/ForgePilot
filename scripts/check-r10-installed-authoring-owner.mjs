import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { build } from 'vite';
import { mikktspaceBundlePlugin } from './mikktspace-bundle-plugin.mjs';

const producerPath = resolve(process.argv[2]);
const producer = JSON.parse(readFileSync(producerPath));
assert.equal(producer.status, 'PASS');
const hash = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
const base = resolve('artifacts/r10-installed-authoring-owner-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const hashes = { ...producer.hashes, ...producer.deployedHashes };
for (const [p, h] of Object.entries(hashes)) assert.equal(hash(p), h, p);
for (const p of [
  'scripts/fixtures/r10-authoring-owner-tree.mjs',
  'scripts/check-r10-installed-authoring-owner.mjs',
  'docs/testing/R10-INSTALLED-AUTHORING-OWNER-v1.json',
])
  hashes[resolve(p)] = hash(p);
const isolated = producer.isolated;
const folder = join(isolated, 'dist/electron/authoring-owner-fixture');
await build({
  configFile: false,
  publicDir: false,
  logLevel: 'warn',
  plugins: [mikktspaceBundlePlugin()],
  build: {
    outDir: folder,
    emptyOutDir: false,
    target: 'node22',
    lib: {
      entry: resolve('scripts/fixtures/r10-authoring-owner-tree.mjs'),
      formats: ['es'],
      fileName: () => 'fixture.js',
    },
    rolldownOptions: {
      external: (id) =>
        id === 'electron' || id === 'typescript' || id.startsWith('node:'),
    },
  },
});
for (const file of readdirSync(folder))
  hashes[join(folder, file)] = hash(join(folder, file));
const executable = join(isolated, 'electron/electron.exe');
const entry = join(folder, 'fixture.js');
const env = {
  ...process.env,
  ELECTRON_RUN_AS_NODE: '1',
  NODE_PATH: '',
  PATH: join(process.env.SystemRoot, 'System32'),
  Path: join(process.env.SystemRoot, 'System32'),
};
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    if (e.code === 'ESRCH') return false;
    throw e;
  }
};
const launch = (mode) => {
  const child = spawn(executable, [entry, mode], {
    cwd: isolated,
    env,
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  });
  const events = [];
  let stderr = '';
  child.on('message', (message) => events.push(message));
  child.stderr.on('data', (chunk) => {
    stderr = (stderr + chunk).slice(-65536);
  });
  const closed = new Promise((resolveClose, reject) => {
    child.once('close', (code) => resolveClose(code));
    child.once('error', reject);
  });
  return { child, events, closed, stderr: () => stderr };
};
// Read-only OS snapshot, filtered to this exact fixture's descendant graph.
const snapshot = (pid) => {
  assert(Number.isSafeInteger(pid) && pid > 0);
  const script = `$items=Get-CimInstance Win32_Process; $ids=[System.Collections.Generic.HashSet[uint32]]::new(); [void]$ids.Add(${pid}); do { $changed=$false; foreach($item in $items) { if($ids.Contains([uint32]$item.ParentProcessId) -and $ids.Add([uint32]$item.ProcessId)) { $changed=$true } } } while($changed); @($items | Where-Object { $ids.Contains([uint32]$_.ProcessId) } | Select-Object ProcessId,ParentProcessId,Name,CommandLine) | ConvertTo-Json -Depth 3 -Compress`;
  const query = spawnSync(
    join(
      process.env.SystemRoot,
      'System32/WindowsPowerShell/v1.0/powershell.exe',
    ),
    ['-NoProfile', '-NonInteractive', '-Command', script],
    {
      windowsHide: true,
      encoding: 'utf8',
      timeout: 10000,
      maxBuffer: 1024 * 1024,
    },
  );
  assert.equal(query.status, 0, query.stderr);
  return JSON.parse(query.stdout);
};
const owner = launch('recipe-owner');
let tree = [],
  retry,
  root,
  status = 'FAIL',
  error;
try {
  const deadline = performance.now() + 15000;
  while (
    !owner.events.some((e) => e.type === 'mcp-started') &&
    alive(owner.child.pid) &&
    performance.now() < deadline
  )
    await delay(10);
  assert(
    owner.events.some((e) => e.type === 'mcp-started'),
    owner.stderr(),
  );
  root = owner.events.find((e) => e.type === 'spawned').root;
  for (let attempt = 0; attempt < 4; attempt++) {
    tree = snapshot(owner.child.pid);
    const service = tree.find((p) =>
      p.CommandLine?.replaceAll('\\', '/').includes('/compute-service/host.js'),
    );
    if (
      service &&
      tree.some(
        (p) =>
          p.ParentProcessId === service.ProcessId &&
          p.Name === 'studio-compute-guard.exe',
      )
    )
      break;
    await delay(25);
  }
  const services = tree.filter((p) =>
    p.CommandLine?.replaceAll('\\', '/').includes('/compute-service/host.js'),
  );
  assert(
    services.length >= 1,
    'A real private compute service must be observed before owner termination',
  );
  assert(
    !owner.events.some((e) => e.type === 'completed'),
    'Owner must be killed during actual work',
  );
  assert(
    tree.every((p) => alive(p.ProcessId)),
    'Snapshot must describe live processes',
  );
  writeFileSync(
    join(output, 'live-process-tree.json'),
    JSON.stringify(tree, null, 2),
  );
  process.kill(owner.child.pid, 'SIGKILL');
  await owner.closed;
  const end = performance.now() + 5000;
  while (tree.some((p) => alive(p.ProcessId)) && performance.now() < end)
    await delay(10);
  assert.deepEqual(
    tree.filter((p) => alive(p.ProcessId)),
    [],
    'An observed descendant survived owner termination',
  );
  assert(
    existsSync(root),
    'Crash residue must exist before testing startup recovery',
  );
  retry = launch('recipe-retry');
  const timer = setTimeout(() => retry.child.kill(), 120000);
  try {
    assert.equal(await retry.closed, 0, retry.stderr());
  } finally {
    clearTimeout(timer);
  }
  const completed = retry.events.find((e) => e.type === 'completed');
  assert.equal(completed?.result.status, 'completed');
  assert.equal(completed.result.scenario.operations.length, 22);
  assert(
    !existsSync(root),
    'A real subsequent installed run must recover the abandoned directory',
  );
  for (const event of retry.events) {
    if (event.type === 'spawned') {
      assert(!existsSync(event.root));
      assert(!alive(event.pid));
    }
    if (event.type === 'ready') assert(!alive(event.guardPid));
    if (event.type === 'mcp-started') assert(!alive(event.pid));
  }
  for (const [p, h] of Object.entries(hashes)) assert.equal(hash(p), h, p);
  status = 'PASS';
} catch (e) {
  error = e.stack ?? String(e);
} finally {
  // Kill only identities observed in this fixture's graph on a failed verification.
  const owned = new Set([
    owner.child.pid,
    ...tree.map((p) => p.ProcessId),
    ...(retry ? [retry.child.pid] : []),
  ]);
  for (const event of [...owner.events, ...(retry?.events ?? [])]) {
    if (event.pid) owned.add(event.pid);
    if (event.guardPid) owned.add(event.guardPid);
  }
  for (const pid of owned) if (alive(pid)) process.kill(pid, 'SIGKILL');
}
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status,
      error,
      producer: producerPath,
      producerSha256: hash(producerPath),
      isolated,
      root,
      tree,
      ownerEvents: owner.events,
      retryEvents: retry?.events,
      hashes,
      qualification: 'NOT_RUN',
      scope:
        'Installed Electron owner death during private compute work, observed OS descendants exit, and subsequent actual recipe startup recovers scratch. Snapshot is not a history of every transient process.',
    },
    null,
    2,
  ),
);
console.log(
  JSON.stringify({ status, output, error, observedProcesses: tree.length }),
);
if (error) process.exitCode = 1;
