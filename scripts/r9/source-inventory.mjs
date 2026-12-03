import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, lstatSync } from 'node:fs';
import { resolve, relative } from 'node:path';

export const sourceRoots = [
  'studio',
  'crates',
  'scripts',
  'lib',
  'docs',
  'schemas',
  'templates',
  'examples',
  'app',
  'components',
  'hooks',
  '.agents',
];
export const digest = (bytes) =>
  createHash('sha256').update(bytes).digest('hex');
export function sourceInventory(root = process.cwd()) {
  const scan = spawnSync(
    'rg',
    [
      '--files',
      '--hidden',
      ...sourceRoots.filter((p) => existsSync(resolve(root, p))),
    ],
    { cwd: root, encoding: 'utf8', windowsHide: true },
  );
  assert.equal(scan.status, 0, scan.stderr);
  const paths = [
    ...scan.stdout.trim().split(/\r?\n/u),
    ...readdirSync(root, { withFileTypes: true })
      .filter((e) => e.isFile() && !e.name.endsWith('.tsbuildinfo'))
      .map((e) => e.name),
  ];
  return Object.fromEntries(
    [...new Set(paths.map((p) => p.replaceAll('\\', '/')))]
      .sort()
      .map((path) => {
        const absolute = resolve(root, path);
        assert(
          !relative(root, absolute).startsWith('..') &&
            !lstatSync(absolute).isSymbolicLink(),
          path,
        );
        return [path, digest(readFileSync(absolute))];
      }),
  );
}
export function r9Changes() {
  const baseline = JSON.parse(
    readFileSync('artifacts/r9-rollback-tkvz2s26/result.json', 'utf8'),
  );
  const before = sourceInventory(baseline.restoreVerification);
  const after = sourceInventory();
  return {
    before,
    after,
    added: Object.keys(after).filter((p) => !(p in before)),
    modified: Object.keys(after).filter(
      (p) => p in before && before[p] !== after[p],
    ),
    deleted: Object.keys(before).filter((p) => !(p in after)),
  };
}
