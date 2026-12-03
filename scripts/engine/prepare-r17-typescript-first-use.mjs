import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const base = resolve('artifacts/engine-functional/r17-typescript-first-use');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'prepared-'));
const sha = value => createHash('sha256').update(value).digest('hex');
const changes = [];
function prepare(path, transform) {
  const before = readFileSync(path, 'utf8'), after = transform(before);
  assert.notEqual(after, before, path);
  const beforeSnapshot = join(out, `before-${changes.length}.ts`);
  const candidate = join(out, `candidate-${changes.length}.ts`);
  writeFileSync(beforeSnapshot, before); writeFileSync(candidate, after);
  changes.push({ path, beforeSha256: sha(before), beforeSnapshot, candidateSha256: sha(after), candidate });
}
function replace(source, old, next) {
  assert.equal(source.split(old).length, 2, old);
  return source.replace(old, next);
}
const importName = source => replace(source, 'installedTypeScript as installedTs', 'getInstalledTypeScript');
prepare('studio/compiler/installed-typescript.ts', () => `import { createRequire } from 'node:module';\n\nconst requireInstalled = createRequire(import.meta.url);\n\n// Node owns the installed CommonJS module and its process lifetime. Loading is\n// deferred until a compiler/parser is actually used; failures propagate normally.\nexport function getInstalledTypeScript(): typeof import('typescript') {\n  return requireInstalled('typescript') as typeof import('typescript');\n}\n`);
prepare('studio/compiler/native-module-compiler.ts', source => replace(importName(source), '  compile(source: string, content: string): string {', '  compile(source: string, content: string): string {\n    const installedTs = getInstalledTypeScript();'));
prepare('studio/workspace/game-script-dependencies.ts', source => replace(importName(source), '  const dependencies = new Set<string>();', '  const installedTs = getInstalledTypeScript();\n  const dependencies = new Set<string>();'));
prepare('studio/workspace/studio-language-service.ts', source => {
  source = replace(importName(source), "      if (path.endsWith('.d.ts')) return [];", "      if (path.endsWith('.d.ts')) return [];\n      const installedTs = getInstalledTypeScript();");
  return replace(source, '        const parsed = installedTs.parseConfigFileTextToJson(path, source);', '        const installedTs = getInstalledTypeScript();\n        const parsed = installedTs.parseConfigFileTextToJson(path, source);');
});
prepare('studio/capabilities/installed-sdk-contract-test.ts', source => replace(importName(source), '    const ast = installedTs.createSourceFile(', '    const installedTs = getInstalledTypeScript();\n    const ast = installedTs.createSourceFile('));
const failures = ['artifacts/engine-functional/R17/P88-01-bundled-source-parity/run-VWWBEW/result.json', 'artifacts/engine-functional/R17/P88-01-source-parity/run-IgG9lZ/result.json'];
const diagnostics = ['artifacts/engine-functional/r17-proposal-worker-cpu/run-PI5uX4/report.json', 'artifacts/engine-functional/R17/P88-01-control-stage-diagnostic/run-es8Iog/result.json'];
const result = { identity: 'r17-typescript-first-use-preparation/1', status: 'PREPARED_BEFORE_PRODUCT_MUTATION', changes, baseline: Object.fromEntries([...failures, ...diagnostics].map(p => [p, sha(readFileSync(p))])), actorSha256: sha(readFileSync(process.argv[1])), productModified: false, qualification: 'NOT_RUN' };
const path = join(out, 'preparation.json'); writeFileSync(path, JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ preparation: path, changes: changes.length }));
