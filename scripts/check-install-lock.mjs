import { temporaryFixture } from './test-support/run-storage.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';

// Exercise npm's own consistency checker without an existing node_modules tree.
const fixture = temporaryFixture('install-lock');
for (const name of ['package.json', 'package-lock.json'])
  copyFileSync(resolve(name), join(fixture, name));
assert(
  process.env.npm_execpath,
  'Run this gate through npm run check:install:lock',
);
const result = spawnSync(
  process.execPath,
  [
    process.env.npm_execpath,
    'ci',
    '--dry-run',
    '--offline',
    '--ignore-scripts',
    '--no-audit',
    '--no-fund',
  ],
  {
    cwd: fixture,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60_000,
    maxBuffer: 1024 * 1024,
  },
);
assert.equal(result.status, 0, result.stderr || result.error?.message);
// A required dependency is a deterministic negative; optional-peer resolution
// can depend on cached registry metadata, so do not use that as the assertion.
const broken = temporaryFixture('install-lock-negative');
copyFileSync(resolve('package.json'), join(broken, 'package.json'));
const lock = JSON.parse(readFileSync(resolve('package-lock.json'), 'utf8'));
delete lock.packages['node_modules/react'];
writeFileSync(join(broken, 'package-lock.json'), JSON.stringify(lock));
const rejected = spawnSync(
  process.execPath,
  [
    process.env.npm_execpath,
    'ci',
    '--dry-run',
    '--offline',
    '--ignore-scripts',
    '--no-audit',
    '--no-fund',
  ],
  {
    cwd: broken,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60_000,
    maxBuffer: 1024 * 1024,
  },
);
assert.equal(
  rejected.status,
  1,
  'Missing required dependency must reject npm ci',
);
// npm may reject at offline metadata lookup before reporting lock mismatch.
assert.match(rejected.stderr, /EUSAGE|ENOTCACHED/u);
console.log(
  JSON.stringify({
    ok: true,
    fixture,
    nodeModulesInitiallyAbsent: true,
    scope: 'npm-ci-lock-consistency',
    actualInstallation: false,
    missingRequiredDependencyRejected: true,
  }),
);
