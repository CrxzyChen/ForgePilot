/** Runs a supplied isolated-project configuration against the actual built Studio. */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, relative, isAbsolute, join } from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
const argument = process.argv
  .find((value) => value.startsWith('--config='))
  ?.slice(9);
assert(
  argument,
  'Pass --config=<JSON containing out,root,appRoot,mainEntry,toolConfig,spec,optional existingJobId>',
);
const configPath = resolve(argument),
  config = JSON.parse(readFileSync(configPath, 'utf8'));
const workspace = resolve('.'),
  artifacts = join(workspace, 'artifacts');
for (const path of [
  config.out,
  config.root,
  ...(config.userDataDirectory ? [config.userDataDirectory] : []),
]) {
  const rel = relative(artifacts, resolve(path));
  assert(
    rel && !rel.startsWith('..') && !isAbsolute(rel),
    'Only isolated artifact paths are allowed',
  );
}
assert.equal(resolve(config.appRoot), workspace);
assert(existsSync(config.mainEntry));
assert(existsSync(join(config.root, 'project.aigame.json')));
mkdirSync(config.out, { recursive: true });
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
for (const key of Object.keys(env))
  if (key.startsWith('AIGAME_STUDIO_') && key.includes('GATE')) delete env[key];
const child = spawn(
  createRequire(import.meta.url)('electron'),
  [resolve('scripts/check-external-art-integration-probe.mjs'), configPath],
  { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
);
let stdout = '',
  stderr = '';
child.stdout.on('data', (data) => {
  stdout += data;
  process.stdout.write(data);
});
child.stderr.on('data', (data) => {
  stderr += data;
  writeFileSync(join(config.out, 'stderr.log'), stderr);
});
const timer = setTimeout(() => child.kill(), 20 * 60 * 1000);
const exitCode = await new Promise<number | null>((done, fail) => {
  child.once('close', done);
  child.once('error', fail);
}).finally(() => clearTimeout(timer));
writeFileSync(
  join(config.out, 'process.json'),
  JSON.stringify({ exitCode, stdout, stderr }, null, 2),
);
const report = JSON.parse(
  readFileSync(join(config.out, 'integration-result.json'), 'utf8'),
);
console.log(
  JSON.stringify({
    out: config.out,
    status: report.status,
    cases: report.cases.map(
      ({ id, status }: { id: string; status: string }) => ({ id, status }),
    ),
    errors: report.errors,
  }),
);
assert.equal(exitCode, 0);
assert.equal(report.status, 'PASS');
