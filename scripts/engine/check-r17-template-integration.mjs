import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { build } from 'esbuild';
import { ProjectManager } from '../../studio/project/project-manager.ts';
import { planModelKnowledgeUpgrade } from '../../studio/project/model-knowledge-plan.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { WORKSPACE_FINGERPRINT_EXCLUDED } from '../../studio/workspace/workspace-fingerprint.ts';
import { readJson, hashFile, runEngineGate } from './evidence.ts';

const profilePath = 'docs/testing/R17-TEMPLATE-INTEGRATION-v1.json', profile = readJson(profilePath), fixture = readJson(profile.fixture);
const files = dir => !existsSync(dir) ? [] : readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]);
const base = resolve('artifacts/engine-functional/r17-template-integration'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), artifacts = [];
const put = (name, value) => { const path = join(out, name); writeFileSync(path, JSON.stringify(value, null, 2) + '\n'); artifacts.push(path); return path; };
const source = root => Object.fromEntries(files(root).filter(p => !relative(root, p).split(/[\\/]/).slice(0, -1).some(n => WORKSPACE_FINGERPRINT_EXCLUDED.has(n))).map(p => [relative(root, p).replaceAll('\\', '/'), hashFile(p)]));
const manager = new ProjectManager({ templateRoot: resolve('templates'), storageDirectory: join(out, 'manager'), engineVersion: '0.4.0-preview.1' });
const deps = await build({ entryPoints: [process.argv[1]], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, outdir: join(out, 'unused'), logLevel: 'silent' });
const backend = { imageInspectorExecutable: resolve('target/debug/ai-game-player.exe'), uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf') };
const cases = profile.profiles.map(p => ({ id: `P89-01-C3/${p.preset}/templates-references-reopen-and-admission`, run() {
  const raw = { preset: p.preset, qualification: 'NOT_RUN', formalAdmission: false };
  try {
    const name = 'Neutral template ' + p.preset;
    const project = manager.createProject({ parentDirectory: out, directoryName: 'fresh-' + p.preset, name, preset: p.templatePreset, initializeGit: false });
    const root = project.root; manager.closeProject();
    const replacements = {
      PROJECT_NAME: name,
      PROJECT_ID: project.manifest.id,
      PROJECT_NAMESPACE: 'neutral-template-' + p.preset,
      PROJECT_SPACE: p.preset,
    };
    const expand = text => Object.entries(replacements).reduce((value, [key, item]) => value.replaceAll('{{' + key + '}}', item), text);
    const expected = new Map(), fragments = [], descriptors = [];
    for (const layer of p.layers) {
      const layerRoot = join('templates', layer), d = readJson(join(layerRoot, 'template.json')); descriptors.push({ id: d.id, version: d.version });
      if (d.agentsFragment) fragments.push(expand(readFileSync(join(layerRoot, d.agentsFragment), 'utf8').trim()));
      for (const file of files(join(layerRoot, 'files'))) expected.set(relative(join(layerRoot, 'files'), file), file);
    }
    expected.set('scripts/game-sdk.d.ts', 'sdk/game-sdk/game-sdk.d.ts');
    const comparisons = [];
    for (const [path, origin] of expected) {
      const original = readFileSync(origin), rendered = /(?:\.gitignore|\.(?:json|md|toml|ts|txt))$/i.test(path) ? Buffer.from(expand(original.toString('utf8'))) : original;
      assert.deepEqual(readFileSync(join(root, path)), rendered, path); comparisons.push({ path: path.replaceAll('\\', '/'), source: origin, installedSha256: hashFile(join(root, path)) });
    }
    assert.equal(readFileSync(join(root, 'AGENTS.md'), 'utf8'), fragments.join('\n\n') + '\n');
    assert.deepEqual(project.manifest.templates, descriptors); assert.equal(readJson(join(root, 'scripts/runtime.json')).version, p.manifest);
    const admitted = prepareNativeProjectDefinition(root, undefined, backend); assert.equal(readJson(join(root, 'scenes/main.game.json')).objects.length, 0); assert.deepEqual(admitted.command.components, []);
    const skill = '.agents/skills/author-gameplay-feature/SKILL.md';
    for (const path of ['AGENTS.md', skill]) writeFileSync(join(root, path), readFileSync(join(root, path), 'utf8') + '\nLocal owner rule: keep this exact project instruction.\n');
    const before = source(root);
    for (let i = 0; i < 2; i++) { manager.openProject(root); manager.closeProject(); assert.deepEqual(source(root), before); assert(!existsSync(join(root, '.aigame/local/project.lock'))); }
    if (p.preset !== '2d') {
      const plan = planModelKnowledgeUpgrade(root, resolve('templates')); assert.equal(plan.files.length, 13); assert(plan.files.every(f => f.path !== skill)); assert.deepEqual(source(root), before);
      raw.modelKnowledgePlan = plan;
    }
    const seed = fixture.presets.find(s => s.preset === p.preset), existing = join(out, 'existing-' + p.preset); mkdirSync(existing);
    for (const [path, hash] of Object.entries(seed.sourceHashes)) { assert.equal(hashFile(join(seed.root, path)), hash); mkdirSync(dirname(join(existing, path)), { recursive: true }); copyFileSync(join(seed.root, path), join(existing, path)); }
    const existingBefore = source(existing); manager.openProject(existing); manager.closeProject(); manager.openProject(root); manager.closeProject();
    assert.deepEqual(source(existing), existingBefore); assert.deepEqual(source(root), before); assert.equal(readJson(join(existing, 'scripts/runtime.json')).version, 'game-project/10');
    assert.throws(() => manager.createProject({ parentDirectory: out, directoryName: 'historical-' + p.preset, name, preset: p.templatePreset, runtimeSdk: 'script-host', initializeGit: false }), { code: 'PROJECT_SDK_UNSUPPORTED' });
    assert(!existsSync(join(out, 'historical-' + p.preset)));
    const manifestPath = join(root, 'scripts/runtime.json'), originalManifest = readFileSync(manifestPath);
    writeFileSync(manifestPath, JSON.stringify({ version: 'historical-project/1' })); const invalid = source(root);
    try { assert.throws(() => manager.openProject(root), { code: 'PROJECT_SDK_UNSUPPORTED' }); assert.deepEqual(source(root), invalid); assert(!existsSync(join(root, '.aigame/local/project.lock'))); }
    finally { writeFileSync(manifestPath, originalManifest); }
    const registryPath = join(root, 'capabilities/components.json'), hidden = registryPath + '-owned-unavailable';
    assert(resolve(hidden).startsWith(root + '\\')); renameSync(registryPath, hidden); const missing = source(root); let missingError;
    try { assert.throws(() => prepareNativeProjectDefinition(root, undefined, backend), e => { missingError = { code: e.code, message: e.message }; return !!e.code; }); assert.deepEqual(source(root), missing); }
    finally { renameSync(hidden, registryPath); }
    assert.deepEqual(source(root), before); assert.deepEqual(prepareNativeProjectDefinition(root, undefined, backend).command.components, []);
    Object.assign(raw, { root, existing, comparisons, selectedManifest: p.manifest, fragments: fragments.length, compilerComponents: admitted.command.components.length, localSourcesBefore: before, localSourcesAfter: source(root), existingBefore, existingAfter: source(existing), reopenCount: 4, rejected: ['historical-sdk', 'invalid-manifest', 'missing-registry'], missingError });
    return { filesCompared: comparisons.length, referencesCompared: comparisons.filter(r => r.path.includes('/references/')).length, selectedManifest: p.manifest, reopens: 4, rejections: 3, localRulesPreserved: true, qualification: 'NOT_RUN' };
  } catch (error) { raw.error = error.stack; throw error; }
  finally { manager.closeProject(); put(p.preset + '-observations.json', raw); }
} }));
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P89-01-template-integration', 'CURRENT_TEMPLATE_ADMISSION_BASELINE_NOT_RUNTIME_OR_FULL_P89', cases,
  [...new Set([process.argv[1], profilePath, profile.fixture, 'target/debug/ai-game-player.exe', 'third-party/ai-game-sans-sc/AIGameSansSC.ttf', ...files(resolve('templates')), ...files(resolve('sdk/game-sdk')), ...Object.keys(deps.metafile.inputs), ...fixture.presets.flatMap(s => Object.keys(s.sourceHashes).map(p => join(s.root, p)))])], () => artifacts);
