import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
const configPath = resolve(process.argv[2] ?? '');
assert(process.argv[2], 'Pass a JSON configuration path.');
const config = JSON.parse(readFileSync(configPath, 'utf8'));
for (const path of [config.out, config.root]) {
  const scope = relative(resolve('artifacts'), resolve(path));
  assert(scope && !scope.startsWith('..') && !isAbsolute(scope));
}
mkdirSync(config.out, { recursive: true });
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(createRequire(import.meta.url)('electron'),
  [resolve('scripts/check-project-budget-character-studio-probe.mjs'), configPath],
  { windowsHide: true, env });
let stdout = '', stderr = '';
child.stdout.on('data', bytes => { stdout += bytes; }); child.stderr.on('data', bytes => { stderr += bytes; });
const timer = setTimeout(() => child.kill(), 180000);
const exitCode = await new Promise((done, fail) => { child.once('error', fail); child.once('close', done); }).finally(() => clearTimeout(timer));
writeFileSync(join(config.out, 'stdout.log'), stdout); writeFileSync(join(config.out, 'stderr.log'), stderr);
const report = JSON.parse(readFileSync(join(config.out, 'result.json'), 'utf8'));
console.log(JSON.stringify({ out: config.out, exitCode, status: report.status, error: report.error, metrics: report.metrics }));
assert.equal(exitCode, 0); assert.equal(report.status, 'PASS_ORDINARY_STUDIO_WINDOW');
