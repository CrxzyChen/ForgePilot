import { fork, spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, readdirSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { discoverTaskService } from '../studio/tasks/index.ts';

// Diagnostic only: a supervisor connection intentionally keeps the service alive.
// This distinguishes shared execution from cold discovery / client lifetime races.
const output = mkdtempSync(resolve('artifacts/r10-write-parity-concurrency-'));
const cold = process.argv.includes('--cold');
const diagnostic = cold && !process.argv.includes('--uninstrumented');
const directory = join(output, 'service');
const services = [];
const config = {
  directory,
  endpoint: (id) =>
    process.platform === 'win32'
      ? `\\\\.\\pipe\\forgepilot-tasks-${id}`
      : join(tmpdir(), `forgepilot-tasks-${id.slice(0, 40)}.sock`),
  start: (connection) =>
    new Promise((accept, reject) => {
      const child = fork('studio/workspace/compute-service-host.ts', [], {
        windowsHide: true,
        stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
      });
      const record = { pid: child.pid, messages: [], stderr: '', exit: null };
      services.push(record);
      child.stderr.on('data', (bytes) => {
        record.stderr += bytes;
      });
      child.on('message', (message) => record.messages.push(message));
      child.once('exit', (code, signal) => {
        record.exit = { code, signal };
      });
      child.once('error', reject);
      child.once('spawn', () =>
        child.send({ ...connection, storageDirectory: directory }, (error) =>
          error ? reject(error) : accept(),
        ),
      );
    }),
};
let client;
const runs = [];
const observed = new Map();
const observer = diagnostic
  ? setInterval(() => {
      let files;
      try {
        files = readdirSync(directory);
      } catch {
        return;
      }
      for (const file of files.filter((file) => file.endsWith('.jsonl'))) {
        for (const line of readFileSync(join(directory, file), 'utf8')
          .trim()
          .split('\n')) {
          let event;
          try {
            event = JSON.parse(line);
          } catch {
            continue;
          }
          if (event.event === 'spawn' && !observed.has(event.service))
            observed.set(event.service, {
              ...event,
              starterGone: null,
              serviceGone: null,
            });
        }
      }
      for (const event of observed.values()) {
        for (const [key, pid] of [
          ['starterGone', event.starter],
          ['serviceGone', event.service],
        ]) {
          if (!event[key]) {
            try {
              process.kill(pid, 0);
            } catch (error) {
              if (error.code === 'ESRCH') event[key] = Date.now();
            }
          }
        }
      }
    }, 25)
  : undefined;
try {
  if (!cold) client = await discoverTaskService(config);
  await Promise.all(
    [[], ['--hierarchy'], ['--3d']].map(
      (args) =>
        new Promise((accept, reject) => {
          const child = spawn(
            process.execPath,
            ['scripts/check-r10-native-write-parity.ts', ...args],
            {
              windowsHide: true,
              env: {
                ...process.env,
                AIGAME_COMPUTE_SERVICE_DIRECTORY: directory,
                ...(diagnostic
                  ? {
                      NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --import=${pathToFileURL(resolve('scripts/fixtures/r10-compute-start-diagnostic.mjs')).href}`,
                    }
                  : {}),
              },
              stdio: ['ignore', 'pipe', 'pipe'],
            },
          );
          const record = {
            args,
            pid: child.pid,
            stdout: '',
            stderr: '',
            exit: null,
          };
          runs.push(record);
          child.stdout.on('data', (bytes) => {
            record.stdout += bytes;
          });
          child.stderr.on('data', (bytes) => {
            record.stderr += bytes;
          });
          child.once('error', reject);
          child.once('exit', (code, signal) => {
            record.exit = { code, signal, time: Date.now() };
            accept();
          });
        }),
    ),
  );
  await client?.ping();
} finally {
  client?.close();
  clearInterval(observer);
  const deadline = Date.now() + 15000;
  while (services.some((service) => !service.exit) && Date.now() < deadline)
    await new Promise((accept) => setTimeout(accept, 50));
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        scope:
          cold && !diagnostic
            ? 'Uninstrumented production cold discovery in isolated directory'
            : cold
              ? 'Cold production discovery with diagnostic stderr capture and process-presence sampling; no automatic retry'
              : 'Supervised shared-service execution; cold discovery and starter lifetime not reproduced',
        services,
        runs,
        observed: [...observed.values()],
      },
      null,
      2,
    ),
  );
  console.log(output);
}
if (
  runs.length !== 3 ||
  runs.some((run) => run.exit?.code !== 0) ||
  services.some((service) => service.exit?.code !== 0)
)
  process.exitCode = 1;
