import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  readdirSync,
  mkdirSync,
  writeFileSync,
  statSync,
  readFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';

const out = resolve(process.argv[2]!);
mkdirSync(out, { recursive: true });
const metadata = JSON.parse(
  execFileSync(
    'cargo',
    [
      'metadata',
      '--offline',
      '--locked',
      '--filter-platform',
      'x86_64-pc-windows-msvc',
      '--format-version',
      '1',
    ],
    { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 },
  ),
);
const packages = new Map<string, any>(
  metadata.packages.map((p: any) => [p.id, p]),
);
const nodes = new Map<string, any>(
  metadata.resolve.nodes.map((n: any) => [n.id, n]),
);
const host: any = metadata.packages.find(
  (p: any) => p.name === 'ai-game-runtime',
);
const guard: any = metadata.packages.find(
  (p: any) => p.name === 'studio-compute-guard',
);
assert(host && guard);
const pending = [host, guard],
  seen = new Set<string>(),
  required = new Set<string>();
while (pending.length) {
  const pkg = pending.pop()!;
  if (seen.has(pkg.id)) continue;
  seen.add(pkg.id);
  if (pkg.source === null) {
    const source = dirname(pkg.manifest_path);
    for (const path of readdirSync(source, { recursive: true })) {
      if (
        typeof path !== 'string' ||
        path.split(/[\\/]/u).some((p) => ['target', '.git'].includes(p))
      )
        continue;
      if (statSync(join(source, path)).isFile())
        required.add(resolve(source, path));
    }
  }
  for (const dependency of nodes.get(pkg.id).deps) {
    if (dependency.dep_kinds.every((d: any) => d.kind === 'dev')) continue;
    const next = packages.get(dependency.pkg);
    assert(next);
    pending.push(next);
  }
}
const actual = nativeRuntimeEvidenceSources().map((p) => resolve(p));
assert.equal(actual.length, new Set(actual).size);
assert.deepEqual(
  actual,
  nativeRuntimeEvidenceSources().map((p) => resolve(p)),
);
const missing = [...required].filter((p) => !actual.includes(p));
const hashes = Object.fromEntries(
  [
    ...actual,
    resolve('scripts/check-r10-native-evidence-sources.ts'),
    resolve('docs/testing/R10-NATIVE-EVIDENCE-SOURCES-v2.json'),
  ].map((p) => [p, createHash('sha256').update(readFileSync(p)).digest('hex')]),
);
const report = {
  status: missing.length ? 'FAIL' : 'PASS',
  roots: [host.name, guard.name],
  packages: [...seen].sort(),
  requiredSources: required.size,
  missing,
  hashes,
};
writeFileSync(join(out, 'result.json'), JSON.stringify(report, null, 2));
assert.equal(
  missing.length,
  0,
  'Native evidence omits transitive Rust dependencies; see result.json',
);
console.log(
  JSON.stringify({
    status: report.status,
    requiredSources: required.size,
    inventoriedFiles: actual.length,
  }),
);
