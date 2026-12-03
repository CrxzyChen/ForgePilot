import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  unlinkSync,
  readdirSync,
} from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';
import { prepareNativeProjectDefinition } from '../studio/compiler/native-project-loader.ts';
import type { SceneDocument } from '../studio/contracts/scene-documents.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';
import { usesNativeRuntime } from '../studio/compiler/native-runtime-selection.ts';

function scriptApi(root: string) {
  const child = spawnSync(
    process.execPath,
    [resolve('studio/server/engine-mcp-server.ts'), '--project', root],
    {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 30000,
      env: {
        ...process.env,
        AIGAME_STUDIO_KERNEL_CLI: resolve('target/debug/kernelctl.exe'),
        AIGAME_STUDIO_WORLD_RUNTIME: resolve('target/debug/game-runtime.exe'),
      },
      input:
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: 'script.api', arguments: {} },
        }) + '\n',
    },
  );
  assert.equal(child.status, 0, child.stderr);
  const response = child.stdout
    .trim()
    .split(/\r?\n/u)
    .map((line) => JSON.parse(line))
    .find((message) => message.id === 1);
  assert(response && !response.result.isError, child.stdout);
  return response.result.structuredContent as {
    backend: string;
    content: string;
    sha256: string;
    projectMatches: boolean;
  };
}

const args = process.argv.slice(2);
assert(
  args.length === 0 ||
    (args.length === 1 && ['--3d', '--mixed'].includes(args[0]!)),
);
const mixed = args[0] === '--mixed';
const three = args[0] === '--3d';
const dimension = mixed ? 'mixed' : three ? '3d' : '2d';
const preset = mixed ? 'empty' : three ? 'empty-3d' : 'empty-2d';
const evidence = resolve(
  mixed
    ? 'artifacts/r10-native-template-mixed-v1'
    : three
      ? 'artifacts/r10-native-template-3d-v1'
      : 'artifacts/r10-native-template-v1',
);
mkdirSync(evidence, { recursive: true });
const output = mkdtempSync(join(evidence, 'run-'));
const files = [
  ...new Set([
    ...nativeRuntimeEvidenceSources(),
    'studio/server/engine-mcp-server.ts',
    'scripts/check-r10-native-template.ts',
    'docs/testing/R10-NATIVE-DEFAULT-3D-v1.json',
    ...['game-runtime', 'kernelctl', 'ai-game-player'].map(
      (name) => `target/debug/${name}.exe`,
    ),
    ...['templates', 'studio/project', 'studio/workspace'].flatMap((dir) =>
      readdirSync(dir, { recursive: true })
        .filter(
          (file): file is string =>
            typeof file === 'string' && /\.(ts|json|md)$/u.test(file),
        )
        .map((file) => join(dir, file)),
    ),
  ]),
];
const fingerprint = () =>
  Object.fromEntries(
    files.map((file) => [
      file,
      createHash('sha256').update(readFileSync(file)).digest('hex'),
    ]),
  );
const hashes = fingerprint();
async function main() {
  const manager = new ProjectManager({
    templateRoot: resolve('templates'),
    storageDirectory: join(output, 'studio'),
    engineVersion: '0.4.0-preview.1',
  });
  const project = manager.createProject({
    parentDirectory: output,
    name: 'Default Native',
    directoryName: 'project',
    preset,
    initializeGit: false,
  });
  assert(
    project.manifest.templates.some((t) => t.id === `core:runtime-${dimension}`),
  );
  assert(project.manifest.templates.some((t) => t.id === 'core:game-sdk'));
  assert(!existsSync(join(project.root, 'scripts/native-runtime.json')));
  const nativePath = join(project.root, 'scripts/runtime.json');
  const sdk = join(project.root, 'scripts/game-sdk.d.ts');
  const declaration = JSON.parse(readFileSync(nativePath, 'utf8'));
  assert.equal(
    declaration.version,
    mixed ? 'game-project/8' : three ? 'game-project/7' : 'game-project/6',
  );
  assert.match(readFileSync(sdk, 'utf8'), /interface GameContext/);
  const api = scriptApi(project.root);
  assert.equal(api.backend, 'game-runtime');
  assert.equal(api.content, readFileSync(sdk, 'utf8'));
  assert.equal(api.projectMatches, true);
  assert.equal(
    api.sha256,
    createHash('sha256').update(api.content).digest('hex'),
  );
  writeFileSync(sdk, '// project tampering');
  assert.equal(scriptApi(project.root).projectMatches, false);
  writeFileSync(sdk, api.content);
  const doctor = manager.doctor();
  assert.equal(doctor.ok, true, JSON.stringify(doctor.diagnostics));
  const makeRegistry = () =>
    new StudioCommandRegistry({
      projectRoot: project.root,
      kernelCliPath: resolve('target/debug/kernelctl.exe'),
      worldRuntimePath: resolve('target/debug/game-runtime.exe'),
    });
  let registry = makeRegistry();
  try {
    await registry.executeAsync('runtime.start', { continuous: false });
    assert.equal(registry.snapshot().runtime.backend, 'game-runtime');
    assert.equal(
      registry.snapshot().runtime.renderSnapshot!.payload.drawables.length,
      0,
    );
    await registry.executeAsync('runtime.stop', {});
    registry.execute('scene.object.create', {
      id: 'default-native:actor',
      name: 'Actor',
    });
    if (mixed)
      registry.execute('scene.component.add', {
        objectId: 'default-native:actor',
        type: 'core:transform2d',
      });
    registry.execute('scene.component.add', {
      objectId: 'default-native:actor',
      type: three ? 'render:mesh3d' : 'render:shape2d',
    });
    registry.execute('scene.object.create', {
      id: 'default-native:camera',
      name: 'Camera',
    });
    if (mixed)
      registry.execute('scene.component.add', {
        objectId: 'default-native:camera',
        type: 'core:transform2d',
      });
    registry.execute('scene.component.add', {
      objectId: 'default-native:camera',
      type: three ? 'render:camera3d' : 'render:camera2d',
    });
    const customPath = join(project.root, 'capabilities/components.json');
    writeFileSync(
      customPath,
      JSON.stringify({
        schemaVersion: '2.0.0-alpha.1',
        components: [
          {
            type: 'default-native:stats',
            label: 'Stats',
            fields: [{ name: 'updates', type: 'number', default: 0 }],
          },
        ],
      }),
    );
    registry.execute('scene.component.add', {
      objectId: 'default-native:actor',
      type: 'default-native:stats',
    });
    const scenePath = join(project.root, 'scenes/main.game.json');
    const scene = JSON.parse(readFileSync(scenePath, 'utf8')) as SceneDocument;
    const actor = scene.objects.find((o) => o.id === 'default-native:actor')!;
    const transform = actor.components.find(
      (c) => c.type === `core:transform${three ? '3d' : '2d'}`,
    )!.id;
    const stats = actor.components.find(
      (c) => c.type === 'default-native:stats',
    )!.id;
    const source = `import {defineSystem} from '@aigame/sdk';
export const movement=defineSystem({onFixedUpdate(ctx){const n=ctx.readInput('input:move-right');if(typeof n==='number'&&n!==0){ctx.writeBatch([{object:'default-native:actor',component:'${transform}',pointer:'/position/x',value:(ctx.readField('default-native:actor','${transform}','/position/x') as number)+n},{object:'default-native:actor',component:'${stats}',pointer:'/updates',value:(ctx.readField('default-native:actor','${stats}','/updates') as number)+1}]);}}});`;
    const sourcePath = join(project.root, 'scripts/movement.ts');
    writeFileSync(sourcePath, source);
    const typed = spawnSync(
      process.execPath,
      [
        resolve('node_modules/typescript/bin/tsc'),
        '--noEmit',
        '--strict',
        '--skipLibCheck',
        '--target',
        'es2022',
        '--module',
        'commonjs',
        sdk,
        sourcePath,
      ],
      { encoding: 'utf8', windowsHide: true, timeout: 30000 },
    );
    assert.equal(typed.status, 0, typed.stdout + typed.stderr);
    declaration.modules = [
      { id: 'default-native:movement', source: 'scripts/movement.ts' },
    ];
    declaration.systems = [
      {
        id: 'default-native:movement',
        module: 'default-native:movement',
        export: 'movement',
        writable: [
          { object: actor.id, component: transform },
          { object: actor.id, component: stats },
        ],
        object_namespace: null,
      },
    ];
    writeFileSync(nativePath, JSON.stringify(declaration));
    const prepared = prepareNativeProjectDefinition(project.root);
    assert.equal(
      (prepared.command.registry as { components: unknown[] }).components
        .length,
      mixed ? 11 : three ? 8 : 6,
    );
    await registry.executeAsync('runtime.start', { continuous: false });
    registry.queueRuntimeInput({
      action: 'input:move-right',
      value: 1,
      source: 'automation',
    });
    await registry.executeAsync('runtime.step_tick', {});
    const frame = registry.snapshot().runtime.renderSnapshot!;
    assert.deepEqual(
      frame.payload.drawables.find((d) => d.objectId === actor.id)![
        three ? 'transform3d' : 'transform2d'
      ]!.position,
      three ? [1, 0, 0] : [1, 0],
    );
    const trace = (
      await registry.executeAsync('runtime.read_trace', {
        components: [{ object: actor.id, component: stats }],
      })
    ).data as {
      observation: {
        components: Array<{ component: { value: { updates: number } } }>;
      };
    };
    assert.equal(trace.observation.components[0]!.component.value.updates, 1);
    await registry.executeAsync('runtime.stop', {});
    // Startup edits must keep the source manifest and native manifest in one transaction.
    writeFileSync(
      join(project.root, 'scenes/second.game.json'),
      JSON.stringify({ ...scene, id: 'default-native:scene/second' }),
    );
    registry.execute('scene.set_startup', { scene: 'scenes/second.game.json' });
    assert.equal(
      JSON.parse(readFileSync(nativePath, 'utf8')).scene,
      'scenes/second.game.json',
    );
    registry.dispose();
    manager.closeProject();
    manager.openProject(project.root);
    registry = makeRegistry();
    await registry.executeAsync('runtime.start', { continuous: false });
    assert.equal(registry.snapshot().runtime.backend, 'game-runtime');
    await registry.executeAsync('runtime.stop', {});
    const build = await new StudioGameBuildService({
      projectRoot: project.root,
      runtimeExecutablePath: resolve('target/debug/ai-game-player.exe'),
      engineVersion: '0.4.0-preview.1',
    }).build('development');
    const request = join(output, 'input.json'),
      observed = join(output, 'player.json');
    writeFileSync(
      request,
      JSON.stringify({
        ticks: 2,
        inputs: [{ tick: 1, action: 'input:move-right', value: 1 }],
      }),
    );
    const player = spawnSync(
      join(build.outputDirectory, build.executable),
      [
        '--package',
        join(build.outputDirectory, 'game/player-package.json'),
        '--observe-runtime',
        observed,
        '--request',
        request,
      ],
      {
        cwd: build.outputDirectory,
        encoding: 'utf8',
        windowsHide: true,
        timeout: 30000,
        env: {
          ...process.env,
          NODE_ENV: 'test',
          PATH: join(process.env.SystemRoot!, 'System32'),
        },
      },
    );
    assert.equal(player.status, 0, player.stdout + player.stderr);
    const result = JSON.parse(readFileSync(observed, 'utf8'));
    assert.equal(result.backend, 'game-runtime');
    assert.deepEqual(
      result.renderSnapshot.payload.drawables.find(
        (d: { objectId: string }) => d.objectId === actor.id,
      )[three ? 'transform3d' : 'transform2d'].position,
      three ? [1, 0, 0] : [1, 0],
    );
    const good = readFileSync(nativePath, 'utf8');
    const conflict = JSON.parse(good);
    conflict.builtin_components.push(
      three || mixed ? 'render:sprite2d' : 'render:mesh3d',
    );
    writeFileSync(nativePath, JSON.stringify(conflict));
    assert.throws(() => prepareNativeProjectDefinition(project.root), {
      code: 'NATIVE_BUILTIN_UNSUPPORTED',
    });
    writeFileSync(nativePath, good);
    const custom = readFileSync(customPath, 'utf8');
    for (const type of ['render:shape2d', 'render:sprite2d', 'render:mesh3d']) {
      writeFileSync(
        customPath,
        JSON.stringify({
          schemaVersion: '2.0.0-alpha.1',
          components: [{ type, label: 'Override', fields: [] }],
        }),
      );
      assert.throws(() => prepareNativeProjectDefinition(project.root), {
        code: 'NATIVE_BUILTIN_CONFLICT',
      });
    }
    writeFileSync(customPath, custom);
    registry.dispose();
    writeFileSync(nativePath, JSON.stringify({ ...JSON.parse(good), version: 'native-project/8' }));
    assert.throws(() => usesNativeRuntime(project.root), { code: 'PROJECT_SDK_UNSUPPORTED' });
    unlinkSync(nativePath);
    assert.throws(() => usesNativeRuntime(project.root), {
      code: 'PROJECT_SDK_UNSUPPORTED',
    });
    assert.throws(() => scriptApi(project.root));
    assert.equal(manager.doctor().ok, false);
    writeFileSync(nativePath, good);
    manager.closeProject();
    assert.deepEqual(fingerprint(), hashes);
    writeFileSync(
      join(output, 'result.json'),
      JSON.stringify(
        {
          status: 'PASS',
          qualification: 'NOT_RUN',
          dimension,
          hashes,
          hashesVerified: true,
          output,
          api,
          doctor,
          frame,
          result,
          build,
          projectHashes: Object.fromEntries(
            [
              'project.aigame.json',
              'AGENTS.md',
              'scripts/runtime.json',
              'scripts/game-sdk.d.ts',
              'scripts/movement.ts',
              'scenes/main.game.json',
              'scenes/second.game.json',
              'capabilities/components.json',
            ].map((file) => [
              join(project.root, file),
              createHash('sha256')
                .update(readFileSync(join(project.root, file)))
                .digest('hex'),
            ]),
          ),
        },
        null,
        2,
      ),
    );
    console.log(
      `PASS default native ${dimension} template: Doctor, typed gameplay, ordinary scene/component commands, custom registry, input, reopen, startup transaction, Player build, explicit legacy and missing-manifest rejection`,
      output,
    );
  } finally {
    try {
      if (!registry.lifetimeSignal.aborted)
        await registry.executeAsync('runtime.stop', {});
    } finally {
      registry.dispose();
      manager.closeProject();
    }
  }
}
await main().catch((error) => {
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        status: 'FAIL',
        qualification: 'NOT_RUN',
        dimension,
        hashes,
        error: String(error),
      },
      null,
      2,
    ),
  );
  throw error;
});
