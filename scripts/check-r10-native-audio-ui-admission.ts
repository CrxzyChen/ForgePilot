import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { prepareNativeProject } from '../studio/compiler/native-project-loader.ts';

const base = resolve('artifacts/r10-native-audio-ui-admission-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'settings'),
  engineVersion: 'test',
});
const files = [
  'scripts/check-r10-native-audio-ui-admission.ts',
  'docs/testing/R10-NATIVE-AUDIO-UI-ADMISSION-v1.json',
  'studio/compiler/native-runtime-selection.ts',
  'studio/compiler/native-project-contract.ts',
  'studio/compiler/native-project-loader.ts',
  'studio/capabilities/capability-registry.ts',
  'studio/capabilities/game-sdk-description.ts',
];
const digest = (path: string) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
const hashes = Object.fromEntries(files.map((path) => [path, digest(path)]));
const cases = [];
for (const preset of ['empty-2d', 'empty-3d', 'empty'] as const) {
  const { root } = manager.createProject({
    parentDirectory: output,
    directoryName: preset,
    name: 'Native capability baseline',
    preset,
    initializeGit: false,
  });
  prepareNativeProject(root);
  const path = join(root, 'scripts/runtime.json');
  const bytes = readFileSync(path);
  for (const component of ['audio:source', 'ui:text']) {
    const manifest = JSON.parse(bytes.toString());
    manifest.builtin_components.push(component);
    writeFileSync(path, JSON.stringify(manifest));
    let code: string | null = null;
    try {
      prepareNativeProject(root);
    } catch (error) {
      code = (error as { code?: string }).code ?? 'UNCLASSIFIED';
    } finally {
      writeFileSync(path, bytes);
    }
    assert.deepEqual(readFileSync(path), bytes);
    cases.push({
      preset,
      component,
      manifestVersion: manifest.version,
      status:
        code === 'NATIVE_BUILTIN_UNSUPPORTED'
          ? 'NOT_IMPLEMENTED'
          : code
            ? 'ERROR'
            : 'ADMITTED_NOT_QUALIFIED',
      code,
    });
  }
  hashes[path] = digest(path);
  manager.closeProject();
}
for (const [path, hash] of Object.entries(hashes))
  assert.equal(digest(path), hash);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    { status: 'BASELINE_RECORDED', qualification: 'NOT_RUN', cases, hashes },
    null,
    2,
  ),
);
assert.equal(cases.length, 6);
assert(
  cases.every((row) => row.status === 'NOT_IMPLEMENTED'),
  JSON.stringify(cases),
);
console.log('RECORDED six missing native component admissions', output);
