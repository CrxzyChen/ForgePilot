import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const mode = process.argv[2];
assert(['pilot', 'full'].includes(mode));
assert(process.argv[3], 'Prepared application manifest required');
if (mode === 'full') assert(process.argv[4], 'Verified pilot required');
const base = resolve('artifacts/engine-functional/r17-preview-cleanup-repair');
mkdirSync(base, { recursive: true });
const stem = mode + '-' + new Date().toISOString().replaceAll(/[:.]/g, '-');
const command = [resolve('scripts/engine/replay-r17-preview-cleanup.mjs'), mode,
  resolve(process.argv[3]), ...(mode === 'full' ? [resolve(process.argv[4])] : [])];
const write = (name, value) => {
  const path = join(base, stem + '-' + name + '.json');
  writeFileSync(path + '.tmp', JSON.stringify(value, null, 2) + '\n');
  renameSync(path + '.tmp', path);
};
const child = spawn(process.execPath, command, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
const before = { pid: child.pid, wrapperPid: process.pid,
  startedUtc: new Date().toISOString(), command: [process.execPath, ...command] };
write('driver', before);
console.log(JSON.stringify({ driver: join(base, stem + '-driver.json'), ...before }));
for (const [kind, stream] of [['stdout', child.stdout], ['stderr', child.stderr]])
  stream.on('data', bytes => {
    appendFileSync(join(base, stem + '-' + kind + '.txt'), bytes);
    (kind === 'stdout' ? process.stdout : process.stderr).write(bytes);
  });
child.once('error', error => { write('spawn-error', { error: String(error) }); process.exitCode = 1; });
child.once('close', (exitCode, signal) => {
  const result = { ...before, finishedUtc: new Date().toISOString(), exitCode, signal };
  write('exit', result);
  console.log(JSON.stringify({ exit: join(base, stem + '-exit.json'), ...result }));
  process.exitCode = exitCode === 0 ? 0 : 1;
});
