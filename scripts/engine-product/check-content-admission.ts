import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { build } from 'esbuild';
import { createAudio2PublicFixture } from '../engine/audio2-public-fixture.ts';
import { modelPng } from '../fixtures/model-png.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { StudioGameBuildService } from '../../studio/workspace/studio-game-build-service.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { ProjectManager } from '../../studio/project/project-manager.ts';
import { hashFile, runEngineGate } from '../engine/evidence.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';

const buildPath = process.argv[2]; assert(buildPath, 'Pass the current Release Player receipt');
const read = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
const release = read(buildPath); assert.equal(release.status, 'PASS'); assert.deepEqual(release.changedInputs, []);
for (const [p, h] of Object.entries({ ...release.hashes, ...release.binaries })) assert.equal(hashFile(p), h, p);
const binary = resolve('target/release/ai-game-player.exe'); assert.equal(release.binaries[binary], hashFile(binary));
const rust = verifiedRustRegression();
mkdirSync('artifacts/engine-product/N07', { recursive: true });
const out = mkdtempSync(resolve('artifacts/engine-product/N07/content-admission-'));
const fixture = createAudio2PublicFixture(join(out, 'source'));
const root = fixture.root;
const put = (path: string, value: unknown) => writeFileSync(join(root, path), typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value, null, 2));
const backend = { imageInspectorExecutable: binary, uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf') };
const main = read(join(root, 'scripts/runtime.json'));
const target = { ...main, scene: 'scenes/target.game.json', ui: { ...main.ui, source: 'ui/target-catalog.json' }, resource_catalog: 'assets/target-resources.json' };
put(target.scene, { ...fixture.scene, id: 'fixture:target', name: 'Target' });
put('scripts/target.json', target);
put('scripts/scenes.json', { version: 'native-scene-catalog/1', scenes: { 'fixture:target': { manifest: 'scripts/target.json' } } });
const targetImage = 'assets/target-only.png';
put(targetImage, modelPng(16, 255, 16, [255, 0, 255]));
const targetDocument = structuredClone(fixture.document);
targetDocument.nodes.find(n => n.id === 'image')!.image = { resource: 'image:target-only', fit: 'contain' };
put('ui/target.ui.json', targetDocument);
const targetCatalog = structuredClone(fixture.catalog); targetCatalog.documents[0].source = 'ui/target.ui.json';
put('ui/target-catalog.json', targetCatalog);
put(target.resource_catalog, { version: 'native-resource-catalog/3', resources: [...fixture.resources,
  { id: 'image:target-only', kind: 'image', projectPath: targetImage, sourceHash: hashFile(join(root, targetImage)) }] });
const manager = new ProjectManager({ templateRoot: resolve('templates'), storageDirectory: join(out, 'manager'), engineVersion: '0.4.0-preview.1' });
const minimal = manager.createProject({ parentDirectory: out, directoryName: 'missing-import', name: 'Missing Import', preset: 'empty-2d', initializeGit: false });
const minimalManifest = read(join(minimal.root, 'scripts/runtime.json'));
minimalManifest.modules = [{ id: 'fixture:module', source: 'scripts/missing-import.ts' }];
minimalManifest.systems = [{ id: 'fixture:system', module: 'fixture:module', export: 'update', writable: [], object_namespace: null }];
writeFileSync(join(minimal.root, 'scripts/runtime.json'), JSON.stringify(minimalManifest));
writeFileSync(join(minimal.root, 'scripts/missing-import.ts'), "import {missing} from './unavailable'; import {defineSystem} from '@aigame/sdk'; export const update=defineSystem({onFixedUpdate(ctx){ctx.setState({missing});}});");
const files = (directory: string) => readdirSync(directory, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => join(e.parentPath, e.name));
const sourceFiles = [...files(root), ...files(minimal.root)].filter(p => !p.replaceAll('\\', '/').includes('/.aigame/local/'));
const graph = await build({ entryPoints: [import.meta.filename], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true });
const commandFiles: string[] = [];
function command(label: string, executable: string, packagePath: string, cwd: string, error?: string) {
  const env = { NODE_ENV: 'production' as const, SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR, TEMP: process.env.TEMP, TMP: process.env.TMP,
    PATH: join(process.env.SystemRoot!, 'System32'), LOCALAPPDATA: join(out, 'local-app-data'), APPDATA: join(out, 'app-data') };
  const args = ['--package', packagePath, '--verify'];
  const run = spawnSync(executable, args, { cwd, env, windowsHide: true, encoding: 'utf8', timeout: 30000, maxBuffer: 4 * 1024 * 1024 });
  const receipt = join(out, label + '.json'); commandFiles.push(receipt);
  writeFileSync(receipt, JSON.stringify({ command: [executable, ...args], cwd, env, exit: run.status, error: run.error?.message, stdout: run.stdout, stderr: run.stderr }, null, 2));
  assert(!run.error, run.error?.message);
  if (error) { assert.notEqual(run.status, 0); assert((run.stdout + run.stderr).includes(error), run.stdout + run.stderr); return { receipt, expectedError: error }; }
  assert.equal(run.status, 0, run.stdout + run.stderr); const result = JSON.parse(run.stdout); assert.equal(result.ok, true); return { receipt, result };
}
await runEngineGate('N07', 'engine-content-admission/1', 'content-admission', 'CURRENT_SDK_ADMISSION_AND_ISOLATED_BUILD_NOT_WINDOW_OR_PERFORMANCE', [
  { id: 'compiler-rejects-unknown-selection-missing-source-and-resource-integrity', run() {
    const manifestPath = join(root, 'scripts/runtime.json'), catalogPath = join(root, 'assets/native-resources.json');
    const original = readFileSync(manifestPath), originalCatalog = readFileSync(catalogPath);
    const variants: Array<[string, string, () => void]> = [
      ['unknown-field', 'NATIVE_PROJECT_FIELD_UNKNOWN', () => put('scripts/runtime.json', { ...main, unknown_capability: 'fixture:unsupported' })],
      ['unknown-content-version', 'NATIVE_PROJECT_VERSION', () => put('scripts/runtime.json', { ...main, version: 'game-project/999' })],
      ['old-sdk-label', 'NATIVE_PROJECT_VERSION', () => put('scripts/runtime.json', { ...main, version: 'native-project/10' })],
      ['unknown-persistence-capability', 'NATIVE_PERSISTENCE_MODEL', () => put('scripts/runtime.json', { ...main, persistence: 'native-persistence-mailbox/999' })],
      ['missing-module-source', 'ENOENT', () => put('scripts/runtime.json', { ...main, modules: [{ ...main.modules[0], source: 'scripts/absent.ts' }] })],
      ['missing-ui-source', 'ENOENT', () => put('scripts/runtime.json', { ...main, ui: { ...main.ui, source: 'ui/absent.json' } })],
      ['resource-integrity', 'NATIVE_RESOURCE_HASH_MISMATCH', () => {
        const catalog = JSON.parse(originalCatalog.toString()); catalog.resources[0].sourceHash = '0'.repeat(64); put('assets/native-resources.json', catalog);
      }],
    ];
    const rejected: unknown[] = [];
    try {
      for (const [id, expected, mutate] of variants) {
        writeFileSync(manifestPath, original); writeFileSync(catalogPath, originalCatalog); mutate();
        assert.throws(() => prepareNativeProjectDefinition(root, undefined, backend), (error: unknown) => {
          const e = error as Error & { code?: string; details?: unknown }; assert.equal(e.code, expected, id);
          rejected.push({ id, code: e.code, message: e.message, details: e.details }); return true;
        });
      }
    } finally { writeFileSync(manifestPath, original); writeFileSync(catalogPath, originalCatalog); }
    return { rejected, positiveModules: prepareNativeProjectDefinition(root, undefined, backend).command.modules.length };
  } },
  { id: 'guest-module-admission-rejects-unavailable-import-before-running-world', async run() {
    assert.throws(() => prepareNativeProjectDefinition(minimal.root), { code: 'NATIVE_MODULE_IMPORT_UNAVAILABLE' });
    let rejected = '';
    await assert.rejects(async () => {
      const session = await NativeProjectSession.open(minimal.root, resolve('target/debug/game-runtime.exe'));
      try { assert.fail('Unavailable import was admitted'); } finally { await session.close(); }
    }, (error: unknown) => { rejected = String(error); return (error as {code?: string}).code === 'NATIVE_MODULE_IMPORT_UNAVAILABLE'; });
    return { compilerAdmission: 'REJECTED', ordinarySessionAdmission: 'REJECTED', error: rejected,
      correction: 'Cold compiler now rejects the emitted static dependency before guest creation; raw guest lazy-resolution controls remain separately verified.' };
  } },
  { id: 'actual-development-build-relocates-with-target-scene-resource-closure', async run() {
    const service = new StudioGameBuildService({ projectRoot: root, runtimeExecutablePath: binary, uiFontPath: backend.uiFontPath, engineVersion: '0.4.0-preview.1' });
    const built = await service.build('development'); assert.equal(built.ok, true);
    const isolated = join(out, 'isolated'); mkdirSync(isolated);
    cpSync(join(built.outputDirectory, 'game'), join(isolated, 'game'), { recursive: true });
    const copiedPlayer = join(isolated, 'Player.exe'); copyFileSync(join(built.outputDirectory, built.executable), copiedPlayer);
    assert.equal(hashFile(copiedPlayer), hashFile(binary));
    const packagePath = join(isolated, 'game/player-package.json'), capsule = read(packagePath);
    assert.equal(capsule.sdkVersion, 'game-sdk/2'); assert.equal(capsule.runtime.native.version, 'native-player/16');
    assert(capsule.runtime.native.scene_catalog['fixture:target']);
    const catalog = read(join(built.outputDirectory, 'NATIVE-RESOURCE-CATALOG.json'));
    assert(catalog.resources.some((r: { projectPath: string }) => r.projectPath === targetImage));
    for (const r of catalog.resources) assert.equal(hashFile(join(isolated, 'game', r.projectPath)), r.derivedHash ?? r.sourceHash);
    assert(!files(isolated).some(p => /\.(ts|tsx|map)$/.test(p) || p.includes('node_modules') || p.includes('AGENTS.md')));
    const offline = root + '-unavailable';
    for (const path of [root, offline]) assert(resolve(path).startsWith(resolve(out) + sep) && resolve(path) !== resolve(out));
    assert(!existsSync(offline)); renameSync(root, offline);
    const image = join(isolated, 'game', targetImage), bytes = readFileSync(image);
    try {
      assert(!existsSync(root)); const verified = command('relocated-verify', copiedPlayer, packagePath, isolated);
      assert(verified.result.validatedImageCount >= 2); assert(verified.result.validatedAudioCount >= 4);
      const changed = Buffer.from(bytes); changed[changed.length - 1] = changed[changed.length - 1]! ^ 1; writeFileSync(image, changed);
      const corrupt = command('inactive-target-image-corrupt', copiedPlayer, packagePath, isolated, 'NATIVE_UI_IMAGE_CHANGED');
      writeFileSync(image, bytes);
      const missing = image + '.unavailable'; renameSync(image, missing);
      let absent: unknown;
      try { absent = command('inactive-target-image-missing', copiedPlayer, packagePath, isolated, 'NATIVE_UI_IMAGE_MISSING'); }
      finally { renameSync(missing, image); }
      const restored = command('relocated-restored', copiedPlayer, packagePath, isolated); assert.deepEqual(restored.result, verified.result);
      const reportPath = join(out, 'isolated-build.json'); commandFiles.push(reportPath);
      writeFileSync(reportPath, JSON.stringify({ built, isolated, copiedPlayerSha256: hashFile(copiedPlayer), resources: catalog.resources, verified, corrupt, absent, restored }, null, 2));
      return { reportPath, selectedScenes: 2, resources: catalog.resources.length, verified: verified.result, sourceUnavailable: true,
        dependencyScope: 'System-only PATH and unavailable original project; no physical network isolation or visible-window claim.' };
    } finally { writeFileSync(image, bytes); renameSync(offline, root); }
  } },
], [import.meta.filename, 'docs/development/contracts/N07-SDK-CONTENT-ADMISSION.md', buildPath, rust.report,
  ...Object.keys(release.hashes), ...Object.keys(release.binaries), ...Object.keys(graph.metafile!.inputs), ...sourceFiles],
() => [...new Set([...commandFiles, ...files(out).filter(p => !sourceFiles.includes(p))])]);
