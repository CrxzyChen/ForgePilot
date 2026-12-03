import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import ts from 'typescript';

const frozen = JSON.parse(
  readFileSync('docs/refactoring/ROUND-09-MODULE-BASELINE.json', 'utf8'),
);
const specifications = [
  ['history', 'history.ts', 'HistoryCommandInputs', 'HistoryCommandResults'],
  ['assetJobs', 'asset-jobs.ts', 'AssetCommandInputs', 'AssetCommandResults'],
  [
    'changesets',
    'changesets.ts',
    'ChangeCommandInputs',
    'ChangeCommandResults',
  ],
  [
    'modelJobs',
    'model-jobs.ts',
    'ModelJobCommandInputs',
    'ModelJobCommandResults',
  ],
  [
    'animationQueries',
    'animation-inputs.generated.ts',
    'AnimationCommandInputs',
    'AnimationCommandResults',
    'animation-command-results.ts',
  ],
];
const sources = {};
const checks = [];
for (const [
  family,
  filename,
  inputName,
  resultName,
  resultFilename,
] of specifications) {
  for (const [name, declarationFile] of [
    [inputName, filename],
    [resultName, resultFilename ?? filename],
  ]) {
    const path = `studio/contracts/commands/${declarationFile}`;
    const source = readFileSync(path, 'utf8');
    const tree = ts.createSourceFile(
      path,
      source,
      ts.ScriptTarget.Latest,
      true,
    );
    const definition = tree.statements.find(
      (node) => ts.isInterfaceDeclaration(node) && node.name.text === name,
    );
    assert(definition, name);
    const members = definition.members
      .map((member) => member.name.text)
      .sort((a, b) => a.localeCompare(b));
    assert.deepEqual(
      members,
      [...frozen.commands[family]].sort((a, b) => a.localeCompare(b)),
      name,
    );
    sources[path] = createHash('sha256').update(source).digest('hex');
  }
  checks.push({
    family,
    commands: frozen.commands[family].length,
    inputAndResultComplete: true,
  });
}
const animationImplementation = readFileSync(
  'studio/commands/domains/animation-queries.ts',
  'utf8',
);
const boundResults = new Set(
  [
    ...animationImplementation.matchAll(
      /satisfies AnimationCommandResults\[\s*['"]([^'"]+)['"]\s*\]/gu,
    ),
  ].map((match) => match[1]),
);
assert.deepEqual(
  [...boundResults].sort((a, b) => a.localeCompare(b)),
  frozen.commands.animationQueries
    .filter((command) => !command.startsWith('animation.import.'))
    .sort((a, b) => a.localeCompare(b)),
);
for (const file of [
  'studio/animation/animation-import-service.ts',
  'studio/animation/animation-import-query.ts',
]) {
  const source = readFileSync(file, 'utf8');
  for (const match of source.matchAll(
    /AnimationCommandResults\[\s*['"]([^'"]+)['"]\s*\]/gu,
  ))
    boundResults.add(match[1]);
  sources[file] = createHash('sha256').update(source).digest('hex');
}
assert.deepEqual(
  [...boundResults].sort((a, b) => a.localeCompare(b)),
  [...frozen.commands.animationQueries].sort((a, b) => a.localeCompare(b)),
);
sources['studio/commands/domains/animation-queries.ts'] = createHash('sha256')
  .update(animationImplementation)
  .digest('hex');
// Shared result envelope must not retain a parallel Electron-owned declaration.
const desktop = readFileSync('studio/electron/contracts.ts', 'utf8');
assert(!desktop.includes('export type IpcResult'));
assert(!desktop.includes('export type CommandResult'));
assert(desktop.includes('../contracts/commands/result.ts'));
const resultPath = 'studio/contracts/commands/result.ts';
sources[resultPath] = createHash('sha256')
  .update(readFileSync(resultPath))
  .digest('hex');
const output = mkdtempSync(resolve('artifacts/r9-command-maps-'));
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      commandCount: checks.reduce((total, check) => total + check.commands, 0),
      animationProducerBindings: boundResults.size,
      checks,
      resultEnvelopeSingleOwner: true,
      sources,
    },
    null,
    2,
  ),
);
console.log(
  JSON.stringify({ output, checks, commandCount: 72, passed: true }, null, 2),
);
