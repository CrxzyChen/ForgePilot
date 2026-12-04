import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import {
  assignOwnership,
  collectSourceFiles,
  readJson,
  type InventoryPolicy,
} from './architecture-inventory.ts';
import {
  validateDeclarations,
  validateDependency,
  validateDomainGraph,
  type Domain,
} from './architecture-boundaries.ts';
import {
  sourceBoundaryPolicy,
  sourceImports,
  sourceModuleFiles,
  validateSourceBoundary,
} from './architecture-source-imports.ts';

export const rustDomainPaths: Record<string, string> = {
  core: 'engine-core',
  world: 'engine-world',
  guest: 'engine-script-quickjs',
  runtime: 'engine-runtime',
  player: 'player',
  'player-entry': 'player/mobile-entry',
  'web-entry': 'player/web-entry',
  application: 'engine-application',
  physics: 'servers/physics',
  navigation: 'servers/navigation',
  animation: 'servers/animation',
  resources: 'servers/resources',
  rendering: 'servers/rendering',
  text: 'servers/text',
  audio: 'servers/audio',
  media: 'servers/media',
  storage: 'servers/storage',
  networking: 'servers/networking',
  'ui-host': 'ui-host',
  ui: 'ui',
  interaction: 'engine-interaction',
  'native-presentation': 'engine-presentation',
  'platform-wait': 'platform/drivers/wait',
  'platform-api': 'platform/api',
  'platform-drivers': 'platform/drivers',
};
export const tsDomainPaths: Record<string, string> = {
  contracts: 'studio/contracts/',
  sdk: 'sdk/game-sdk/',
  compiler: 'studio/compiler/',
  host: 'studio/runtime-host/',
  presentation: 'studio/presentation/',
  math: 'studio/engine-math/',
  validation: 'studio/resource-validation/',
};
type CargoDependency = {
  name: string;
  kind: 'dev' | 'build' | null;
  path?: string;
  target?: string | null;
  req?: string;
  features?: string[];
  uses_default_features?: boolean;
  optional?: boolean;
};
type CargoPackage = {
  name: string;
  manifest_path: string;
  dependencies: CargoDependency[];
};
export function cargoPackages(): CargoPackage[] {
  const run = spawnSync(
    'cargo',
    ['metadata', '--locked', '--no-deps', '--format-version', '1'],
    {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 30_000,
      maxBuffer: 16 * 1024 * 1024,
    },
  );
  assert(!run.error, run.error?.message);
  assert.equal(run.status, 0, run.stderr);
  return JSON.parse(run.stdout).packages;
}
export function validateCargo(packages = cargoPackages()) {
  const domains = readJson('docs/design/R10-ARCHITECTURE-BOUNDARIES.json')
    .domains as Domain[];
  const byDirectory = new Map(
    Object.entries(rustDomainPaths).map(([domain, path]) => [
      resolve('crates', path).toLowerCase(),
      domain,
    ]),
  );
  byDirectory.set(
    resolve('studio/runtime-host/native-clock').toLowerCase(),
    'host',
  );
  const edges: Array<{ from: string; to: string; kind: string }> = [];
  const external = {
    'platform-wait': ['windows-sys'],
    'platform-api': ['serde'],
    'platform-drivers': ['accesskit', 'accesskit_winit', 'wgpu', 'winit', 'serde_json', 'pollster', 'rodio', 'windows-sys', 'sha2', 'cc', 'jni', 'rustix'],
    'player-entry': ['winit'],
    'web-entry': ['serde_json'],
    core: ['serde', 'serde_json'],
    resources: ['serde', 'sha2', 'serde_json'],
    storage: ['serde', 'serde_json', 'sha2'],
    networking: ['serde', 'serde_json', 'sha2'],
    media: ['image'],
    audio: ['rodio', 'symphonia', 'serde', 'serde_json', 'sha2', 'base64'],
    text: ['ab_glyph', 'sha2', 'unicode-segmentation', 'harfrust', 'unicode-bidi', 'serde', 'serde_json'],
    ui: ['serde', 'serde_json'],
    'ui-host': ['serde', 'serde_json'],
    rendering: ['bytemuck', 'glam', 'serde', 'serde_json', 'sha2', 'wgpu', 'gltf', 'image', 'pollster', 'resvg', 'winit'],
    world: ['serde', 'serde_json', 'sha2'],
    guest: ['rquickjs', 'serde', 'serde_json'],
    runtime: ['serde', 'serde_json', 'sha2', 'base64', 'getrandom', 'flate2'],
    host: ['serde_json'],
    interaction: ['serde', 'serde_json', 'sha2'],
    application: ['serde', 'serde_json', 'sha2'],
    'native-presentation': ['serde', 'serde_json', 'sha2', 'image', 'bytemuck'],
  } as Record<string, string[]>;
  for (const pkg of packages) {
    if (
      dirname(pkg.manifest_path).toLowerCase() ===
      resolve('studio/electron/native-launcher').toLowerCase()
    ) {
      assert.equal(
        pkg.dependencies.length,
        0,
        'Studio bootstrap must remain std-only; forbidden dependency',
      );
      continue;
    }
    const from = byDirectory.get(dirname(pkg.manifest_path).toLowerCase());
    if (!from) continue;
    for (const dependency of pkg.dependencies) {
      const kind = dependency.kind ?? 'normal';
      if (dependency.path) {
        if (
          from === 'navigation' &&
          dependency.name === 'recastnavigation-rs' &&
          resolve(dependency.path).toLowerCase() ===
            resolve('third-party/recastnavigation-rs').toLowerCase()
        ) {
          edges.push({ from, to: 'audited-recast-backend', kind });
          continue;
        }
        const to = byDirectory.get(resolve(dependency.path).toLowerCase());
        assert(
          to,
          `Unknown engine Cargo dependency: ${from} -> ${dependency.path}`,
        );
        if (
          kind === 'dev' &&
          ['player', 'navigation'].includes(from) &&
          to === 'physics'
        ) {
          edges.push({
            from,
            to,
            kind: 'explicit-cross-backend-test-fixture-only',
          });
          continue;
        }
        // Original UI integration tests use the real Text algorithms. Production UI is Core-only.
        if (from === 'ui' && to === 'text' && kind === 'dev') {
          edges.push({ from, to, kind: 'explicit-text-integration-test-only' });
          continue;
        }
        // Original PCM tests use real files, never a production concrete device edge.
        if (['audio','storage'].includes(from) && to === 'platform-drivers' && kind === 'dev') {
          edges.push({from,to,kind:'explicit-server-native-files-test-only'}); continue;
        }
        // Recast is an audited backend dependency, not a framework domain.
        validateDependency(from, to, domains);
        edges.push({ from, to, kind });
      } else if (from === 'platform-wait' && dependency.name === 'ndk') {
        // Android trace sections in the native deadline wait driver.
        assert(kind === 'normal' && dependency.target === 'cfg(target_os = "android")' &&
          dependency.req === '=0.9.0' && dependency.uses_default_features === false &&
          dependency.optional === false && dependency.features?.length === 1 &&
          dependency.features[0] === 'api-level-23', 'Unreviewed platform-wait Android NDK configuration');
      } else if (external[from]) {
        assert(
          external[from]!.includes(dependency.name),
          `Forbidden Cargo external: ${from} -> ${dependency.name}`,
        );
      }
    }
  }
  return edges;
}
export function validateFrameworkSourceDependencies() {
  const boundary = readJson('docs/design/R10-ARCHITECTURE-BOUNDARIES.json');
  validateDomainGraph(boundary.domains);
  validateDeclarations(
    boundary.sharedSymbols,
    boundary.internalPorts,
    boundary.domains,
  );
  let imports = 0,
    files = 0,
    productionFiles = 0,
    colocatedTestFiles = 0;
  for (const [domain, root] of Object.entries(tsDomainPaths)) {
    const allowed = [
      root,
      ...(
        boundary.domains.find((item: Domain) => item.id === domain) as Domain
      ).mayDependOn
        .map((id) => tsDomainPaths[id]!)
        .filter(Boolean),
    ];
    if (['contracts', 'compiler', 'validation'].includes(domain))
      allowed.push('schemas/');
    for (const path of sourceModuleFiles(root)) {
      files++;
      const policy = sourceBoundaryPolicy(domain, path);
      if (policy.kind === 'production') productionFiles++;
      else colocatedTestFiles++;
      imports += validateSourceBoundary(
        path,
        [...allowed, ...policy.additionalPrefixes],
        undefined,
        policy.allowsExternal,
      );
    }
  }
  return {
    lowerLayerFiles: files,
    productionFiles,
    colocatedTestFiles,
    lowerLayerImports: imports,
  };
}
export function validateFrameworkSources() {
  const dependencies = validateFrameworkSourceDependencies();
  // Control composes existing editor/project infrastructure and these lower domains.
  // Record all relative edges and require addressable sources; it cannot be a Tick dependency.
  let controlFiles = 0,
    controlImports = 0;
  for (const root of [
    'studio/commands/',
    'studio/workspace/',
    'studio/server/',
  ])
    for (const path of sourceModuleFiles(root)) {
      controlFiles++;
      for (const specifier of sourceImports(path))
        if (specifier.startsWith('.')) {
          const target = relative(
            process.cwd(),
            resolve(dirname(path), specifier),
          ).replaceAll('\\', '/');
          assert(
            existsSync(target),
            `Missing control dependency: ${path} -> ${target}`,
          );
          assert(
            !target.startsWith('studio/runtime/'),
            `Retired control dependency: ${target}`,
          );
          controlImports++;
        }
    }
  const policy = readJson(
    'docs/design/R10-ARCHITECTURE-OWNERSHIP.json',
  ) as InventoryPolicy;
  const owned = assignOwnership(collectSourceFiles(policy), policy);
  assert(!existsSync('crates/script-host'), 'Retired crate exists');
  assert.equal(
    sourceModuleFiles('studio/runtime').length,
    0,
    'Retired forwarding sources exist',
  );
  return {
    ...dependencies,
    controlFiles,
    controlImports,
    ownedFiles: owned.length,
    cargo: validateCargo(),
  };
}
export function rejectLegacyForwarder(path: string, source: string) {
  assert(
    !path.startsWith('studio/runtime/') &&
      !path.startsWith('crates/script-host/'),
    `Retired source forwarding entry: ${path}`,
  );
  assert(
    !/ai_game_script_host\b|ai-game-script-host\b/u.test(source),
    `Retired crate alias: ${path}`,
  );
}
