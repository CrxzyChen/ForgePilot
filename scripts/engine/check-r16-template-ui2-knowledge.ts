import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { build } from 'esbuild';
import { composeProject } from '../../studio/project/template-composer.ts';
import { ProjectManager } from '../../studio/project/project-manager.ts';
import { readInstalledSdkContract } from '../../studio/capabilities/installed-sdk-contract.ts';
import { describeRuntimeSdk } from '../../studio/capabilities/game-sdk-description.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { nativeBuiltinComponents } from '../../studio/compiler/native-project-contract.ts';
import { compileNativePlayerPackage } from '../../studio/compiler/native-player-package.ts';
import { validatePlayerPresentation } from '../../studio/presentation/player-preflight.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { createAudio2PublicFixture } from './audio2-public-fixture.ts';
import { hashFile, runEngineGate } from './evidence.ts';

const rust = verifiedRustRegression();
const base = resolve('artifacts/engine-functional/r16-template-ui2-knowledge');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const sourceTemplates = resolve('templates');
const relocated = join(out, 'relocated-templates');
cpSync(sourceTemplates, relocated, { recursive: true });
const gameplay = '.agents/skills/author-gameplay-feature';
const guide = gameplay + '/references/ui2.md';
const sdk = readInstalledSdkContract();
const binary = resolve('target/debug/ai-game-player.exe');
assert.equal(
  hashFile(binary),
  rust.binaries['target/debug/ai-game-player.exe'],
);
const backend = {
  imageInspectorExecutable: binary,
  uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'),
};
const artifacts: string[] = [];
function walk(root: string): string[] {
  return readdirSync(root, { withFileTypes: true }).flatMap((e) => {
    const path = join(root, e.name);
    return e.isDirectory() ? walk(path) : [path];
  });
}
function raw(name: string, data: unknown) {
  const path = join(out, name + '.json');
  writeFileSync(path, JSON.stringify(data, null, 2) + '\n');
  artifacts.push(path);
  return path;
}
function references(root: string, templateRoot: string) {
  const pending = [gameplay + '/SKILL.md'];
  const visited = new Set<string>();
  while (pending.length) {
    const path = pending.shift()!;
    if (visited.has(path)) continue;
    visited.add(path);
    const installed = join(root, path);
    const source = join(templateRoot, 'sdk/files', path);
    assert.equal(
      readFileSync(installed, 'utf8'),
      readFileSync(source, 'utf8'),
      path,
    );
    const content = readFileSync(installed, 'utf8');
    for (const match of content.matchAll(/\]\(([^)]+\.md)\)/gu)) {
      if (/^[a-z]+:/u.test(match[1]!)) continue;
      const target = resolve(dirname(installed), match[1]!);
      assert(!relative(root, target).startsWith('..'), target);
      pending.push(relative(root, target).replaceAll('\\', '/'));
    }
  }
  assert(
    visited.has(guide),
    'Project10 UI2 guide must be reachable from the installed skill',
  );
  assert(
    readFileSync(join(root, 'AGENTS.md'), 'utf8').includes('references/ui2.md'),
  );
  assert(
    readFileSync(join(root, gameplay, 'references/ui.md'), 'utf8').includes(
      '(ui2.md)',
    ),
  );
  return [...visited].sort();
}
function compositions(templateRoot: string, name: string) {
  const records = [];
  for (const preset of ['empty', 'empty-2d', 'empty-3d'] as const) {
    const root = join(out, name, preset);
    const manifest = composeProject({
      destination: root,
      templateRoot,
      preset,
      name: 'R16 UI knowledge',
      namespace: 'r16-ui-knowledge',
      engineVersion: '0.4.0-preview.1',
    });
    const runtime = JSON.parse(
      readFileSync(join(root, 'scripts/runtime.json'), 'utf8'),
    ) as { version: string };
    assert.equal(
      runtime.version,
      preset === 'empty'
        ? 'game-project/8'
        : preset === 'empty-2d'
          ? 'game-project/6'
          : 'game-project/7',
    );
    assert.equal(
      readFileSync(join(root, 'scripts/game-sdk.d.ts'), 'utf8'),
      sdk.content,
    );
    assert(manifest.templates.some((t) => t.id === 'core:game-sdk'));
    const description = describeRuntimeSdk(root);
    assert.equal(description.sdkVersion, 'game-sdk/2');
    assert.equal(description.backend, 'game-runtime');
    records.push({
      root,
      preset,
      manifestVersion: runtime.version,
      references: references(root, templateRoot),
      sdkSha256: hashFile(join(root, 'scripts/game-sdk.d.ts')),
    });
    artifacts.push(...walk(root));
  }
  raw(name + '-initialization', records);
  return { presets: records };
}
const deps = await build({
  entryPoints: [process.argv[1]!],
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  write: false,
  metafile: true,
  logLevel: 'silent',
});
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  process.argv[2] === '--baseline'
    ? 'template-ui2-knowledge-baseline'
    : 'template-ui2-knowledge',
  process.argv[2] === '--baseline'
    ? 'BASELINE'
    : 'CURRENT_SDK_TEMPLATE_KNOWLEDGE_NOT_WINDOW_OR_FULL_ACCEPTANCE',
  [
    {
      id: 'source-three-presets-install-sdk-and-ui2-reference-closure',
      run: () => compositions(sourceTemplates, 'source'),
    },
    {
      id: 'relocated-three-presets-install-identical-reference-closure',
      run: () => compositions(relocated, 'relocated'),
    },
    {
      id: 'selected-project10-reopen-preserves-local-rules-and-contract',
      run() {
        const fixture = createAudio2PublicFixture(
          join(out, 'local-rules'),
          'mixed',
        );
        const files = [
          'AGENTS.md',
          gameplay + '/SKILL.md',
          gameplay + '/references/audio2.md',
        ];
        for (const path of files) {
          const full = join(fixture.root, path);
          writeFileSync(
            full,
            readFileSync(full, 'utf8') +
              '\nLocal project rule: preserve authored semantic IDs.\n',
          );
        }
        const tracked = [
          ...files,
          'scripts/game-sdk.d.ts',
          'scripts/runtime.json',
        ];
        const before = Object.fromEntries(
          tracked.map((path) => [path, hashFile(join(fixture.root, path))]),
        );
        const manager = new ProjectManager({
          templateRoot: relocated,
          storageDirectory: join(out, 'open-manager'),
          engineVersion: '0.4.0-preview.1',
        });
        for (let i = 0; i < 3; i++) {
          try {
            manager.openProject(fixture.root);
            assert.equal(
              describeRuntimeSdk(fixture.root).sdkVersion,
              'game-sdk/2',
            );
            const definition = prepareNativeProjectDefinition(
              fixture.root,
              undefined,
              backend,
            );
            assert.equal(
              definition.command.audio?.version,
              'native-audio-controls/2',
            );
            assert.equal(definition.ui?.version, 'native-ui-catalog/5');
          } finally {
            manager.closeProject();
          }
          assert(!existsSync(join(fixture.root, '.aigame/local/project.lock')));
        }
        const after = Object.fromEntries(
          tracked.map((path) => [path, hashFile(join(fixture.root, path))]),
        );
        assert.deepEqual(after, before);
        assert.equal(readInstalledSdkContract().sha256, sdk.sha256);
        artifacts.push(...walk(fixture.root));
        return {
          root: fixture.root,
          before,
          after,
          reopens: 3,
          installedSdk: sdk.sha256,
          explicitManifest: 'game-project/10',
        };
      },
    },
    {
      id: 'guide-json-example-ordinary-compiler-and-independent-player-admission',
      run() {
        // The guide is a static two-node UI. Start from the ordinary empty-2d
        // template, not the 200-state-component benchmark's bound scene.
        const manager = new ProjectManager({
          templateRoot: sourceTemplates,
          storageDirectory: join(out, 'example-manager'),
          engineVersion: '0.4.0-preview.1',
        });
        const { root } = manager.createProject({
          parentDirectory: out,
          directoryName: 'guide-example',
          name: 'UI2 guide',
          preset: 'empty-2d',
          initializeGit: false,
        });
        manager.closeProject();
        const manifestPath = join(root, 'scripts/runtime.json');
        const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
        const camera = nativeBuiltinComponents(
          ['render:camera2d'],
          'game-project/10',
        ).find((c) => c.type === 'render:camera2d');
        assert(camera);
        const scenePath = join(root, manifest.scene);
        const scene = JSON.parse(readFileSync(scenePath, 'utf8'));
        scene.objects.push({
          id: 'guide:camera',
          name: 'Guide camera',
          enabled: true,
          parentId: null,
          order: 0,
          components: [
            {
              id: 'guide:camera-state',
              type: camera.type,
              enabled: true,
              data: Object.fromEntries(
                camera.fields.map((f) => [f.name, structuredClone(f.default)]),
              ),
            },
          ],
        });
        writeFileSync(scenePath, JSON.stringify(scene, null, 2) + '\n');
        manifest.version = 'game-project/10';
        manifest.rendering = { version: 'native-scene-render/1' };
        manifest.ui = {
          version: 'native-ui-catalog/5',
          source: 'ui/catalog.json',
        };
        manifest.input_actions['ui:activate'] = 'number';
        writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
        writeFileSync(
          join(root, 'input/actions.json'),
          JSON.stringify(
            {
              version: 'input-actions/1',
              actions: [{ id: 'ui:activate', bindings: ['Enter'] }],
            },
            null,
            2,
          ) + '\n',
        );
        const content = readFileSync(
          join(sourceTemplates, 'sdk/files', guide),
          'utf8',
        );
        const blocks = [
          ...content.matchAll(/```json\r?\n([\s\S]*?)\r?\n```/gu),
        ].map((m) => JSON.parse(m[1]!));
        const catalog = blocks.find((b) => b.version === 'native-ui-catalog/5');
        const document = blocks.find(
          (b) => b.version === 'native-ui-document/2',
        );
        assert(
          catalog && document,
          'The guide must contain executable source examples',
        );
        assert.equal(document.font.missingGlyph, 'reject');
        const catalogPath = join(root, manifest.ui.source);
        mkdirSync(dirname(catalogPath), { recursive: true });
        writeFileSync(catalogPath, JSON.stringify(catalog, null, 2) + '\n');
        const documentPath = join(root, catalog.documents[0].source);
        mkdirSync(dirname(documentPath), { recursive: true });
        writeFileSync(documentPath, JSON.stringify(document, null, 2) + '\n');
        const compiled = compileNativePlayerPackage(
          root,
          { id: 'fixture:guide-ui2', name: 'UI2 guide', version: '1' },
          manifest.scene,
          '0.4.0-preview.1',
          validatePlayerPresentation,
          backend,
        );
        assert.equal(
          compiled.payload.runtime.native.version,
          'native-player/15',
        );
        const payloadPath = join(root, 'guide.player.json');
        writeFileSync(payloadPath, JSON.stringify(compiled.payload) + '\n');
        const verified = spawnSync(
          binary,
          ['--package', payloadPath, '--verify'],
          { encoding: 'utf8', windowsHide: true, timeout: 60000 },
        );
        const command = raw('guide-player-verify', {
          command: [binary, '--package', payloadPath, '--verify'],
          exit: verified.status,
          error: verified.error?.message,
          stdout: verified.stdout,
          stderr: verified.stderr,
        });
        assert(!verified.error);
        assert.equal(verified.status, 0, verified.stdout + verified.stderr);
        const report = JSON.parse(verified.stdout);
        assert.equal(report.ok, true);
        assert.equal(report.ticksExecuted, 3);
        artifacts.push(...walk(root));
        return {
          root,
          catalogPath,
          documentPath,
          payloadPath,
          command,
          report,
          ordinaryCompiledPlayer: 'native-player/15',
        };
      },
    },
  ],
  [
    process.argv[1]!,
    ...Object.keys(deps.metafile!.inputs),
    ...walk(sourceTemplates),
    sdk.path,
    binary,
    backend.uiFontPath,
    rust.report,
    'docs/testing/R16-TEMPLATE-UI2-KNOWLEDGE.json',
    'package-lock.json',
  ],
  () => [...new Set(artifacts)],
);
