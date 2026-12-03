import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

/** Cold evidence inventory; includes new Rust modules and host helpers automatically. */
export function nativeRuntimeEvidenceSources(): string[] {
  const { buildSync } = createRequire(import.meta.url)(
    'esbuild',
  ) as typeof import('esbuild');
  // Worker entry points are referenced by URL and are not visible to a parent's
  // static import walk. Include them explicitly; schemas and parser JS outside
  // runtime/ are executable dependencies too. This runs before measurements.
  const dependencies = buildSync({
    entryPoints: [
      'studio/runtime-host/native-session-host.ts',
      'studio/workspace/runtime-session-worker.ts',
      'studio/runtime-host/native-project-session.ts',
    ],
    bundle: true,
    platform: 'node',
    format: 'esm',
    packages: 'external',
    write: false,
    outdir: 'unused-evidence-output',
    metafile: true,
    logLevel: 'silent',
  });
  const files = [
    ...Object.keys(dependencies.metafile!.inputs),
    'Cargo.toml',
    'Cargo.lock',
    'rust-toolchain.toml',
    '.cargo/config.toml',
    'package.json',
    'package-lock.json',
    'studio/contracts/project.ts',
    'studio/compiler/project-path.ts',
    'scripts/r10/native-runtime-sources.ts',
    // Include local patched/native dependencies and their build inputs, not only
    // Rust modules in the host. Cargo.lock does not fingerprint path dependencies.
    ...[
      'crates/engine-runtime',
      'crates/engine-core',
      'crates/engine-world',
      'crates/engine-script-quickjs',
      'crates/servers/physics',
      'crates/servers/animation',
      'crates/ui',
      'crates/player',
      'crates/servers/navigation',
      'crates/compute-guard',
      'third-party/rapier2d',
      'third-party/rapier3d',
      'third-party/parry3d',
      'third-party/recastnavigation-rs',
      'third-party/cpal',
    ].flatMap((directory) =>
      readdirSync(directory, { recursive: true })
        .filter(
          (file): file is string =>
            typeof file === 'string' &&
            !file
              .split(/[\\/]/u)
              .some((part) => ['target', '.git'].includes(part)) &&
            statSync(join(directory, file)).isFile(),
        )
        .map((file) => join(directory, file)),
    ),
    ...[
      'studio/runtime-host',
      'studio/presentation',
      'studio/contracts',
      'studio/capabilities',
      'fixtures/engine',
    ].flatMap((directory) =>
      readdirSync(directory, { recursive: true })
        .filter(
          (file): file is string =>
            typeof file === 'string' && /\.(rs|js|ts|json)$/u.test(file),
        )
        .map((file) => join(directory, file)),
    ),
  ];
  return [...new Set(files.map((file) => file.replaceAll('\\', '/')))].sort(
    (left, right) => (left < right ? -1 : left > right ? 1 : 0),
  );
}
