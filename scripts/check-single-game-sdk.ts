import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import ts from 'typescript';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { ProjectError } from '../studio/contracts/project.ts';
import { prepareNativeProjectDefinition } from '../studio/compiler/native-project-loader.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { assertGameSdkProject, GAME_SDK } from '../studio/compiler/game-sdk-contract.ts';
import { readInstalledSdkContract } from '../studio/capabilities/installed-sdk-contract.ts';
import { describeRuntimeSdk } from '../studio/capabilities/game-sdk-description.ts';
import { prepareNativePlayerPackage } from '../studio/workspace/player-build-service.ts';
import { runtimeGameProjection } from '../studio/electron/renderer/runtime-game-projection.ts';
import { testInstalledSdkContract } from '../studio/capabilities/installed-sdk-contract-test.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';

const base = resolve('artifacts/single-game-sdk-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const executable = resolve('target/debug/game-runtime.exe');
const player = resolve('target/debug/ai-game-player.exe');
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'studio'),
  engineVersion: '0.4.0-preview.1',
});
const cases: Array<{ id: string; details: unknown }> = [];
const hash = (p: string) =>
  createHash('sha256').update(readFileSync(p)).digest('hex');
const inputHashes: Record<string, string> = {};
const track = (p: string) => {
  inputHashes[resolve(p)] = hash(p);
};
const walk = (p: string): string[] =>
  readdirSync(p, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(p, e.name)) : [join(p, e.name)],
  );
const source = `import { defineSystem } from '@aigame/sdk';
export const progress = defineSystem({onFixedUpdate(ctx) {
  const previous = ctx.getState() as {updates?: number} | null;
  ctx.setState({updates:(Number(previous?.updates)||0)+1});
  return undefined;
}});`;
let active: NativeProjectSession | undefined;
try {
  assert(existsSync(executable), 'Build the current game-runtime first.');
  assert(existsSync(player), 'Build the current Player first.');
  for (const p of [
    ...walk('templates'),
    ...walk('sdk'),
    ...walk('studio'),
    ...walk('schemas'),
  ].filter((p) => /\.(ts|tsx|js|json|md)$/.test(p)))
    track(p);
  for (const p of ['scripts/check-single-game-sdk.ts', executable, player])
    track(p);
  const installed = readInstalledSdkContract();
  assert(installed.content.includes('interface GameContext'));
  assert(!installed.content.includes('NativeContext'));
  assert(!existsSync('templates/empty/files/scripts/game-sdk.d.ts'));
  cases.push({
    id: 'single-installed-contract',
    details: { path: installed.path, sha256: installed.sha256 },
  });
  for (const [preset, version] of [
    ['empty-2d', 'game-project/6'],
    ['empty-3d', 'game-project/7'],
    ['empty', 'game-project/8'],
  ] as const) {
    const project = manager.createProject({
      parentDirectory: output,
      name: preset,
      preset,
      initializeGit: false,
    });
    assertGameSdkProject(project.root);
    assert(project.manifest.templates.some((t) => t.id === 'core:game-sdk'));
    assert(!existsSync(join(project.root, 'scripts/native-runtime.json')));
    assert.equal(
      readFileSync(join(project.root, 'scripts/game-sdk.d.ts'), 'utf8'),
      installed.content,
    );
    const manifestPath = join(project.root, GAME_SDK.manifest);
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    assert.equal(manifest.version, version);
    writeFileSync(join(project.root, 'scripts/progress.ts'), source);
    manifest.modules = [{ id: 'test:module', source: 'scripts/progress.ts' }];
    manifest.systems = [
      {
        id: 'test:progress',
        module: 'test:module',
        export: 'progress',
        writable: [],
        object_namespace: null,
      },
    ];
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
    const program = ts.createProgram(
      [
        join(project.root, 'scripts/progress.ts'),
        join(project.root, 'scripts/game-sdk.d.ts'),
      ],
      {
        strict: true,
        noEmit: true,
        skipLibCheck: true,
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        types: [],
      },
    );
    const diagnostics = ts.getPreEmitDiagnostics(program);
    assert.equal(
      diagnostics.length,
      0,
      ts.formatDiagnosticsWithColorAndContext(diagnostics, {
        getCanonicalFileName: (x) => x,
        getCurrentDirectory: () => process.cwd(),
        getNewLine: () => '\n',
      }),
    );
    const definition = prepareNativeProjectDefinition(project.root);
    assert.equal(definition.command.modules.length, 1);
    const description = describeRuntimeSdk(project.root);
    assert.equal(description.backend, 'game-runtime');
    assert.equal(description.sdkVersion, 'game-sdk/2');
    assert.equal(description.qualification, 'NOT_EVALUATED');
    assert.equal(description.evidence.status, 'NOT_BOUND');
    const checkpoints: unknown[] = [];
    for (let repeat = 0; repeat < 2; repeat++) {
      active = await NativeProjectSession.open(project.root, executable, {
        observe: true,
      });
      const result = await active.advance([[], [], []]);
      assert.equal(result.failure, null);
      assert.equal(result.next_tick, 3);
      assert.equal(result.work.system_calls, 3);
      const checkpoint = await active.checkpoint();
      assert(
        JSON.stringify(checkpoint).includes('"updates":3'),
        'SDK system state did not progress.',
      );
      checkpoints.push(checkpoint);
      await active.close();
      active = undefined;
    }
    assert.deepEqual(checkpoints[0], checkpoints[1]);
    if (preset === 'empty-2d') {
      const registry = new StudioCommandRegistry(
        {
          projectRoot: project.root,
          kernelCliPath: resolve('target/debug/kernelctl.exe'),
          worldRuntimePath: executable,
          playerExecutablePath: player,
        },
        'memory',
      );
      try {
        assert.deepEqual(
          registry.execute('runtime.sdk.describe').data,
          description,
        );
        const started = await registry.executeAsync('runtime.start', {
          ticks: 2,
          continuous: false,
        });
        assert.equal(started.runtime!.backend, 'game-runtime');
        assert.equal(started.runtime!.tick, 2);
        const receipt = registry.queueRuntimeInput({
          action: 'input:move-left',
          value: 1,
          source: 'automation',
        });
        assert.equal(receipt.inputSequence, 1);
        const stepped = await registry.executeAsync('runtime.step_tick');
        assert.equal(stepped.runtime!.tick, 3);
        await registry.executeAsync('runtime.stop');
        cases.push({
          id: 'studio-semantic-sdk-start-input-step-stop',
          details: {
            backend: 'game-runtime',
            tick: 3,
            inputSequence: receipt.inputSequence,
          },
        });
      } finally {
        registry.dispose();
      }
    }
    for (const file of walk(join(project.root, '.agents/skills')).filter((p) =>
      p.endsWith('SKILL.md'),
    )) {
      const text = readFileSync(file, 'utf8');
      for (const match of text.matchAll(
        /\]\((references\/[^)#]+)(?:#[^)]*)?\)/g,
      ))
        assert(
          existsSync(resolve(dirname(file), match[1]!)),
          `Missing skill resource ${file}: ${match[1]}`,
        );
    }
    const prepared = prepareNativePlayerPackage(
      project.root,
      { id: project.manifest.id, name: preset, version: '1' },
      project.manifest.entry.scene,
      '0.4.0-preview.1',
    );
    const packagePath = join(project.root, 'player-package.json');
    writeFileSync(packagePath, JSON.stringify(prepared.payload));
    const verified = spawnSync(player, ['--package', packagePath, '--verify'], {
      encoding: 'utf8',
      timeout: 30000,
      windowsHide: true,
    });
    assert.equal(verified.status, 0, verified.stderr);
    const report = JSON.parse(verified.stdout);
    assert.equal(report.ok, true);
    assert.equal(report.ticksExecuted, 3);
    assert.equal(report.renderer, 'wgpu-game-runtime');
    cases.push({
      id: `create-compile-execute-reopen-player-${preset}`,
      details: {
        version,
        systemCalls: 3,
        restarts: 2,
        player: report,
        skills: 'all referenced resources present',
      },
    });
    const original = readFileSync(manifestPath, 'utf8');
    manager.closeProject();
    for (const old of ['native-project/8', '2.0.0-alpha.1']) {
      writeFileSync(
        manifestPath,
        JSON.stringify({ ...manifest, version: old }),
      );
      assert.throws(
        () => manager.openProject(project.root),
        (e: unknown) =>
          e instanceof ProjectError && e.code === 'PROJECT_SDK_UNSUPPORTED',
      );
      assert(!existsSync(join(project.root, '.aigame/local/project.lock')));
      assert.throws(() => prepareNativeProjectDefinition(project.root));
      const bad = describeRuntimeSdk(project.root);
      assert.equal(bad.state, 'invalid-configuration');
      assert.equal(bad.operations.length, 0);
    }
    writeFileSync(manifestPath, original);
    const oldPackage = join(project.root, 'old-player-package.json');
    writeFileSync(
      oldPackage,
      JSON.stringify({
        ...prepared.payload,
        schemaVersion: '2.0.0',
        sdkVersion: undefined,
      }),
    );
    const rejected = spawnSync(player, ['--package', oldPackage, '--verify'], {
      encoding: 'utf8',
      timeout: 30000,
      windowsHide: true,
    });
    assert.notEqual(rejected.status, 0);
    cases.push({
      id: `historical-project-and-package-rejected-${preset}`,
      details: {
        oldVersions: 2,
        lockCreated: false,
        playerExit: rejected.status,
      },
    });
  }
  for (const selector of ['legacy-v1', 'native-v2'])
    assert.throws(
      () =>
        manager.createProject({
          parentDirectory: output,
          name: 'Rejected',
          runtimeSdk: selector as never,
        }),
      /Only Game SDK/,
    );
  cases.push({
    id: 'historical-creation-selectors-rejected',
    details: { selectors: 2 },
  });
  assert.equal(
    runtimeGameProjection(
      { backend: 'game-runtime', renderSnapshot: undefined },
      { payload: {} } as never,
    ),
    undefined,
  );
  cases.push({
    id: 'game-frame-has-no-editor-fallback',
    details: { missingFrame: 'undefined' },
  });
  const scratch = join(output, 'installed-contract');
  mkdirSync(scratch);
  const sdk = testInstalledSdkContract(scratch);
  writeFileSync(
    join(output, 'installed-contract.json'),
    JSON.stringify(sdk, null, 2),
  );
  assert.equal(sdk.status, 'completed', JSON.stringify(sdk.diagnostics));
  assert(sdk.cases.length > 30);
  cases.push({
    id: 'installed-discovery-types-and-invalid-cases',
    details: { cases: sdk.cases.length, typeChecks: sdk.typeChecks },
  });
  for (const [file, digest] of Object.entries(inputHashes))
    assert.equal(
      hash(file),
      digest,
      `Input changed during verification: ${file}`,
    );
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        version: 'single-game-sdk-result/1',
        status: 'PASS',
        qualification: 'NOT_EVALUATED',
        cases,
        inputHashes,
      },
      null,
      2,
    ),
  );
  console.log(`PASS ${cases.length} checks: ${output}`);
} catch (error) {
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        version: 'single-game-sdk-result/1',
        status: 'FAIL',
        cases,
        error: error instanceof Error ? error.stack : String(error),
        inputHashes,
      },
      null,
      2,
    ),
  );
  throw error;
} finally {
  await active?.close();
  manager.closeProject();
}
