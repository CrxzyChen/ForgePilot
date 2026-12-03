import assert from 'node:assert/strict';
import { build } from 'vite';
import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { nativeMcpClient } from './r10/native-mcp-client.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';
import { mikktspaceBundlePlugin } from './mikktspace-bundle-plugin.mjs';

const output = mkdtempSync(
  resolve('artifacts/r10-bundled-component-discovery-'),
);
const digest = (path) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
const inventory = (root) =>
  readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile())
    .map((d) => join(d.parentPath, d.name))
    .sort();
const inputs = [
  ...new Set([
    ...nativeRuntimeEvidenceSources(),
    'scripts/check-r10-bundled-component-discovery.mjs',
    'scripts/r10/native-mcp-client.ts',
    'scripts/mikktspace-bundle-plugin.mjs',
    'scripts/build-electron.mjs',
    'docs/testing/R10-BUNDLED-COMPONENT-DISCOVERY-v1.json',
    'docs/testing/R10-NATIVE-PARTIAL-CAPABILITY-CONTRACTS-v3.json',
    'studio/server/engine-mcp-server.ts',
    'studio/workspace/studio-command-registry.ts',
    'schemas/native-animation-clock-component.json',
    'schemas/native-ui-state-component.json',
    'schemas/capability-contract-v2.schema.json',
    'schemas/capability-contract.schema.json',
    'schemas/capability-descriptor.schema.json',
    'node_modules/typescript/package.json',
    'node_modules/typescript/lib/typescript.js',
    process.execPath,
  ]),
];
const fingerprint = () =>
  Object.fromEntries(inputs.map((path) => [path, digest(path)]));
const hashes = fingerprint();
writeFileSync(join(output, 'inputs.json'), JSON.stringify(hashes, null, 2));
await build({
  configFile: false,
  publicDir: false,
  logLevel: 'warn',
  plugins: [mikktspaceBundlePlugin()],
  build: {
    outDir: join(output, 'bundle'),
    target: 'node22',
    lib: {
      entry: {
        mcp: resolve('studio/server/engine-mcp-server.ts'),
        registry: resolve('studio/capabilities/capability-registry.ts'),
      },
      formats: ['es'],
      fileName: (_format, name) => `${name}.mjs`,
    },
    rolldownOptions: {
      external: (id) =>
        id === 'electron' || id === 'typescript' || id.startsWith('node:'),
    },
  },
});
const isolated = mkdtempSync(join(tmpdir(), 'r10-component-discovery-'));
cpSync(join(output, 'bundle'), join(isolated, 'bundle'), { recursive: true });
cpSync('node_modules/typescript', join(isolated, 'node_modules/typescript'), {
  recursive: true,
});
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'settings'),
  engineVersion: 'test',
});
const sourceProject = manager.createProject({
  parentDirectory: output,
  directoryName: 'project',
  name: 'Bundled discovery',
  preset: 'empty-2d',
  initializeGit: false,
});
const project = join(isolated, 'project');
cpSync(sourceProject.root, project, { recursive: true });
const manifestFile = join(project, 'project.aigame.json');
const projectManifest = JSON.parse(readFileSync(manifestFile));
projectManifest.capabilities = ['2d', '3d', 'ui'];
writeFileSync(manifestFile, JSON.stringify(projectManifest));
const selectionPath = join(project, 'scripts/runtime.json');
const base = JSON.parse(readFileSync(selectionPath));
writeFileSync(
  join(isolated, 'human.mjs'),
  `import { capabilitiesForProject } from './bundle/registry.mjs';console.log(JSON.stringify(capabilitiesForProject('./project',['2d','3d','ui']).flatMap(c=>c.components)));`,
);
const bundleInputs = [
  ...inventory(join(isolated, 'bundle')),
  ...inventory(join(isolated, 'node_modules/typescript')),
  join(isolated, 'human.mjs'),
];
const bundleHashes = Object.fromEntries(
  bundleInputs.map((path) => [path, digest(path)]),
);
const rows = [];
const cases = [
  { name: 'unselected', selection: base, state: 'not-selected' },
  {
    name: 'selected',
    selection: {
      ...base,
      version: 'game-project/5',
      prefabs: [],
      ui: { version: 'native-ui-catalog/4', source: 'missing-ui.json' },
      animation: {
        version: 'native-scene-animation/1',
        source: 'missing-animation.json',
      },
    },
    state: 'available',
  },
  {
    name: 'invalid',
    selection: {
      ...base,
      ui: { version: 'native-ui-catalog/4', source: '../escape.json' },
    },
    state: 'invalid-configuration',
  },
  { name: 'legacy', selection: undefined, state: 'unsupported' },
];
try {
  for (const test of cases) {
    if (test.name === 'legacy') {
      renameSync(selectionPath, selectionPath + '.fixture-native-backup');
      writeFileSync(
        manifestFile,
        JSON.stringify({
          ...projectManifest,
          templates: projectManifest.templates.filter(
            (template) =>
              ![
                'core:game-sdk',
                'core:runtime-2d',
                'core:runtime-3d',
                'core:runtime-mixed',
              ].includes(template.id),
          ),
        }),
      );
    } else writeFileSync(selectionPath, JSON.stringify(test.selection));
    const human = spawnSync(process.execPath, ['human.mjs'], {
      cwd: isolated,
      windowsHide: true,
      encoding: 'utf8',
      timeout: 30000,
    });
    assert.equal(human.status, 0, human.stderr);
    const client = nativeMcpClient(project, undefined, process.execPath, {
      command: process.execPath,
      args: [join(isolated, 'bundle/mcp.mjs'), '--project', project],
      env: {
        AIGAME_STUDIO_KERNEL_CLI: join(isolated, 'absent-kernel.exe'),
        AIGAME_STUDIO_WORLD_RUNTIME: join(isolated, 'absent-script-host.exe'),
        AIGAME_STUDIO_GAME_RUNTIME: join(isolated, 'absent-player.exe'),
      },
    });
    try {
      const actual = await client.call('component.types', {});
      const discovered = await client.call('capabilities.list', {});
      for (const capability of discovered.capabilities) {
        if (['selected', 'unselected'].includes(test.name)) {
          assert.equal(capability.contract.version, 'capability-contract/2');
          assert.equal(capability.contract.implementation, 'partial');
          for (const cost of capability.contract.costs) {
            const field = {
              'ctx.readField': 'read_field',
              'ctx.writeField': 'write_field',
              'ctx.readBatch': 'read_batch',
              'ctx.writeBatch': 'write_batch',
            }[cost.operation];
            const spatial = cost.operation === 'ctx.querySpatialSnapshot';
            assert.equal(
              cost.counterStatus,
              field || spatial ? 'AVAILABLE' : 'NOT_IMPLEMENTED',
            );
            assert.deepEqual(
              cost.counters,
              spatial
                ? [
                    'runtime.read_trace.sdkSpatial.sample.counters.query_spatial_snapshot',
                  ]
                : field
                  ? [`runtime.read_trace.sdkAccess.sample.counters.${field}`]
                  : [],
            );
          }
          assert.equal(capability.admission.declaration, 'INCOMPLETE');
          assert.equal(capability.admission.qualification, 'NOT_EVALUATED');
        } else assert.equal(capability.contract, undefined);
      }
      assert.deepEqual(actual, JSON.parse(human.stdout));
      for (const [type, schema] of [
        ['ui:state', 'schemas/native-ui-state-component.json'],
        ['animation:clock', 'schemas/native-animation-clock-component.json'],
      ]) {
        const component = actual.find((c) => c.type === type);
        assert(component);
        assert.deepEqual(
          component.fields,
          JSON.parse(readFileSync(schema)).fields,
        );
        assert.equal(component.runtimeSupport.state, test.state);
        assert.equal(component.runtimeSupport.qualification, 'NOT_EVALUATED');
      }
      rows.push({
        name: test.name,
        components: actual,
        capabilities: discovered.capabilities,
      });
    } finally {
      await client.close();
    }
  }
  assert.deepEqual(fingerprint(), hashes);
  for (const [path, hash] of Object.entries(bundleHashes))
    assert.equal(digest(path), hash, path);
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        status: 'PASS',
        qualification: 'NOT_RUN',
        isolated,
        rows,
        hashes,
        hashesVerified: true,
        bundleHashes,
        scope:
          'Explicit input inventory; isolated tool bundle discovery, not installed Studio/Player qualification',
      },
      null,
      2,
    ),
  );
  console.log(`PASS isolated bundled component discovery ${output}`);
} catch (error) {
  writeFileSync(
    join(output, 'failure.json'),
    JSON.stringify(
      { status: 'FAIL', error: String(error), stack: error.stack },
      null,
      2,
    ),
  );
  throw error;
} finally {
  manager.closeProject();
}
