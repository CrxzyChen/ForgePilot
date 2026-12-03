// Selected original P90-01-C3 body is byte-identical to its source actor.
// Recheck only after the controller initial-parameter compiler repair.
// Contract/baseline/performance cases are not rerun or promoted here.
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { build } from 'esbuild';
import contract from '../../docs/design/R18-COMBINED-CONTRACT-v1.json' with { type: 'json' };
import method from '../../docs/testing/R18-CURRENT-COMBINED-ADMISSION-v1.json' with { type: 'json' };
import { assertGameSdkProject } from '../../studio/compiler/game-sdk-contract.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { inspectGameRuntimeSelection } from '../../studio/capabilities/runtime-support.ts';
import { describeRuntimeSdk } from '../../studio/capabilities/game-sdk-description.ts';
import { DevelopmentPolicyService } from '../../studio/settings/development-policy-service.ts';
import { ProjectManager } from '../../studio/project/project-manager.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

type NativeBuild = { status: string; sourceHashes: Record<string, string>; executables: Array<{ path: string; sha256: string }> };
type Seed = { root: string; sourceHashes: Record<string, string>; counts: { gameplayObjects: number; animatedActors: number; materialParts: number } };
type Manifest = Record<string, unknown> & { version: string; systems: Array<Record<string, unknown>> };
const contractPath = 'docs/design/R18-COMBINED-CONTRACT-v1.json';
const base = resolve('artifacts/engine-functional/r18-current-combined-admission'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), artifacts: string[] = [];
const put = (name: string, value: unknown) => { const path = join(out, name); writeFileSync(path, JSON.stringify(value, null, 2) + '\n'); artifacts.push(path); return path; };
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' });
const sourceFiles: string[] = [];
const seeds = contract.seeds.map(seed => {
  assert.equal(hashFile(seed.observations.path), seed.observations.sha256);
  const raw = readJson<Seed>(seed.observations.path);
  const root = join(out, seed.preset, 'combined'); mkdirSync(root, { recursive: true });
  for (const [path, hash] of Object.entries(raw.sourceHashes)) {
    assert.equal(hashFile(path), hash);
    const target = resolve(root, relative(raw.root, path)); assert(target.startsWith(root + sep));
    mkdirSync(dirname(target), { recursive: true }); copyFileSync(path, target); sourceFiles.push(path, target);
  }
  return { ...seed, root, raw };
});
const native = readJson<NativeBuild>(contract.nativeBuild.path);
assert.equal(hashFile(contract.nativeBuild.path), contract.nativeBuild.sha256); assert.equal(native.status, 'PASS');
assert.equal(hashFile(method.compilerRebinding.beforeSnapshot), method.compilerRebinding.before);
let compilerRebindings = 0;
for (const [path, hash] of Object.entries(native.sourceHashes)) {
  if (resolve(path) === resolve(method.compilerRebinding.path)) {
    assert.equal(hash, method.compilerRebinding.before);
    assert.equal(hashFile(path), method.compilerRebinding.current);
    compilerRebindings++;
  } else assert.equal(hashFile(path), hash);
}
assert.equal(compilerRebindings, 1);
put('compiler-rebinding.json', method.compilerRebinding);
for (const executable of native.executables) assert.equal(hashFile(executable.path), executable.sha256);
const backend = { imageInspectorExecutable: resolve('target/debug/ai-game-player.exe'), uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf') };
const originalSourceHashes = Object.fromEntries(sourceFiles.map(path => [path, hashFile(path)]));
const allRestored = () => Object.entries(originalSourceHashes).every(([path, hash]) => hashFile(path) === hash);
const codeOf = (error: unknown) => error && typeof error === 'object' && 'code' in error ? String(error.code) : null;
put('preactor.json', { contract: { path: contractPath, sha256: hashFile(contractPath) }, fullScaleProjects: seeds.map(seed => ({ preset: seed.preset, root: seed.root, counts: seed.raw.counts })), actorsStarted: 0, originalSourceHashes });

await runEngineGate('R18', contract.round, 'P90-01-current-admission', 'CURRENT_COMPILER_ORIGINAL_ADMISSION_ASSERTIONS_ONLY', [
  { id: 'P90-01-C3', run() {
    const rows: Array<Record<string, unknown>> = [];
    mkdirSync(join(out, 'templates'), { recursive: true });
    const manager = new ProjectManager({ templateRoot: resolve('templates'), storageDirectory: join(out, 'manager'), engineVersion: '0.4.0-preview.1' });
    try {
      for (const seed of seeds) {
        const row: Record<string, unknown> = { preset: seed.preset, combinedRoot: seed.root, negatives: [] }; rows.push(row);
        const definition = prepareNativeProjectDefinition(seed.root, undefined, backend);
        assert.equal(definition.command.animation!.bindings.length, 32);
        assert.deepEqual([seed.raw.counts.gameplayObjects, seed.raw.counts.animatedActors, seed.raw.counts.materialParts], [1024, 32, 128]);
        row.positiveComponents = definition.command.components.length;
        const selected = describeRuntimeSdk(seed.root); assert.equal(selected.sdkVersion, 'game-sdk/2'); assert.equal(selected.backend, 'game-runtime'); assert.equal(selected.qualification, 'NOT_EVALUATED');
        row.selectedSdk = selected;
        const path = join(seed.root, 'scripts/runtime.json'), before = readFileSync(path, 'utf8'), original = JSON.parse(before) as Manifest;
        const mutations: Array<[string, (candidate: Manifest) => void]> = [
          ['unknown-manifest', candidate => { candidate.version = 'game-project/99'; }],
          ['unknown-renderer', candidate => { candidate.rendering = { version: 'unregistered-renderer/1' }; }],
          ['unknown-animation', candidate => { candidate.animation = { version: 'native-scene-animation/99', source: 'animations/clocks.json' }; }],
          ['unknown-audio', candidate => { candidate.audio = { version: 'native-scene-audio/99', source: 'audio/voices.json' }; }],
          ['unknown-physics', candidate => { candidate.physics = { ...(candidate.physics as Record<string, unknown>), version: 'native-scene-physics/99' }; }],
          ['invalid-writable-shape', candidate => { candidate.systems[0]!.writable = 'all'; }],
        ];
        for (const [id, mutate] of mutations) {
          const candidate = structuredClone(original); mutate(candidate); writeFileSync(path, JSON.stringify(candidate));
          let rejected: unknown;
          try { prepareNativeProjectDefinition(seed.root, undefined, backend); } catch (error) { rejected = error; }
          finally { writeFileSync(path, before); }
          const code = codeOf(rejected); assert(rejected instanceof Error && code && /^(?:NATIVE_|PROJECT_)/u.test(code), id);
          (row.negatives as unknown[]).push({ id, code, message: rejected.message, sourceRestored: hashFile(path) === originalSourceHashes[path] });
        }
        if (seed.preset === '2d') {
          writeFileSync(path, JSON.stringify({ ...original, navigation: { version: 'native-scene-navigation/1', source: 'assets/navigation/neutral.nav.json' } }));
          try { assert.throws(() => prepareNativeProjectDefinition(seed.root, undefined, backend), error => Boolean(codeOf(error))); assert(inspectGameRuntimeSelection(seed.root).problem); }
          finally { writeFileSync(path, before); }
          row.twoDimensionalNavigationRejected = true;
        }
        const service = new DevelopmentPolicyService(join(out, 'host-policy'));
        const policyBefore = service.read(seed.root); assert.equal(policyBefore.mode, 'manual');
        assert.throws(() => service.update(seed.root, 'unknown-mode' as 'manual', 0)); assert.deepEqual(service.read(seed.root), policyBefore);
        (row.negatives as unknown[]).push({ id: 'unknown-policy-mode', rejected: true, policyUnchanged: true });
        const template = seed.preset === '2d' ? 'empty-2d' : seed.preset === '3d' ? 'empty-3d' : 'empty';
        const project = manager.createProject({ parentDirectory: join(out, 'templates'), directoryName: seed.preset, name: 'Neutral combined contract ' + seed.preset, preset: template, initializeGit: false }); manager.closeProject();
        assertGameSdkProject(project.root); assert.equal(hashFile(join(project.root, 'scripts/game-sdk.d.ts')), contract.installedSdk.sha256);
        const templateDefinition = prepareNativeProjectDefinition(project.root, undefined, backend);
        row.templateRoot = project.root; row.templateComponents = templateDefinition.command.components.length;
        const skills = readdirSync(join(project.root, '.agents'), { recursive: true, withFileTypes: true }).filter(entry => entry.isFile());
        assert(skills.some(entry => entry.name === 'SKILL.md'));
        const references: string[] = [];
        for (const entry of skills.filter(entry => entry.name.endsWith('.md'))) {
          const source = readFileSync(join(entry.parentPath, entry.name), 'utf8');
          for (const match of source.matchAll(/`((?:\.agents\/|schemas\/)[^`\n]+\.(?:md|json))`/g)) { assert(existsSync(join(project.root, match[1]!)), match[1]); references.push(match[1]!); }
        }
        row.installedKnowledge = skills.map(entry => relative(project.root, join(entry.parentPath, entry.name))); row.installedReferences = references;
        for (const entry of readdirSync(project.root, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile())) artifacts.push(join(entry.parentPath, entry.name));
        assert(allRestored()); row.sourceRestored = true;
        assert.equal(prepareNativeProjectDefinition(seed.root, undefined, backend).command.components.length, definition.command.components.length);
      }
      assert.throws(() => manager.createProject({ parentDirectory: out, directoryName: 'unsupported-sdk', name: 'Unsupported', preset: 'empty', initializeGit: false, runtimeSdk: 'historical-sdk' as 'game-sdk' }), error => codeOf(error) === 'PROJECT_SDK_UNSUPPORTED');
      assert(!existsSync(join(out, 'unsupported-sdk')));
      return { fullScalePositiveAdmissions: 3, templateInitializations: 3, perPresetNegativeSelections: 7, totalNegatives: 23, unsupportedSdkLeftNoProject: true, allSourceBytesPreserved: allRestored(), qualification: 'NOT_RUN' };
    } finally { manager.closeProject(); put('admission-observations.json', rows); }
  } },
], [contractPath, method.compilerRebinding.beforeSnapshot, method.preservedSetupFailure, 'docs/design/ENGINE-FUNCTIONAL-PLAN.json', 'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json', contract.nativeBuild.path, ...Object.keys(deps.metafile!.inputs), ...Object.keys(native.sourceHashes), ...native.executables.map(entry => entry.path), ...sourceFiles, ...contract.seeds.map(seed => seed.observations.path)], () => artifacts);
