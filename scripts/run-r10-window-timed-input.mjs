import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

assert.equal(process.platform, 'win32');
assert.equal(process.argv.length, 4, 'Expected launch.json and cancel/close');
const launchPath = resolve(process.argv[2]);
const mode = process.argv[3];
assert(['cancel', 'close'].includes(mode));
const launch = JSON.parse(readFileSync(launchPath, 'utf8'));
assert(launch.args.includes('--native-window-input-hold'));
assert(launch.args.includes('--native-window-input-probe'));
const hash = (path) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
const paths = [
  launchPath,
  launch.binary,
  'scripts/run-r10-window-timed-input.mjs',
  'scripts/r10/window-input-injector.ps1',
  'scripts/r10/window-input-injector.cs',
  'scripts/check-r10-window-timed-input.mjs',
  'docs/testing/R10-NATIVE-WINDOW-TIMED-INPUT-v2.json',
];
const hashes = Object.fromEntries(
  paths.map((path) => [resolve(path), hash(path)]),
);
writeFileSync(
  join(launch.output, 'timed-case-hashes.json'),
  JSON.stringify(hashes, null, 2),
);
writeFileSync(
  join(launch.output, 'timed-case.json'),
  JSON.stringify(
    { mode, visibility: 'NOT_MEASURED', qualification: 'NOT_RUN' },
    null,
    2,
  ),
);
const child = spawn(
  'powershell.exe',
  [
    '-NoProfile',
    '-NonInteractive',
    '-File',
    resolve('scripts/r10/window-input-injector.ps1'),
    '-LaunchPath',
    launchPath,
    '-Mode',
    mode,
  ],
  { windowsHide: true, stdio: 'inherit' },
);
const exit = await new Promise((ok, fail) => {
  child.once('error', fail);
  child.once('close', (code, signal) => ok({ code, signal }));
});
writeFileSync(join(launch.output, 'injector-exit.json'), JSON.stringify(exit));
assert.equal(
  exit.code,
  0,
  `Injector failed; evidence retained in ${launch.output}`,
);
for (const [path, expected] of Object.entries(hashes))
  assert.equal(hash(path), expected, path);
console.log(launch.output);
