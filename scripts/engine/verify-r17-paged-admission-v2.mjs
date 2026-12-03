import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import ts from 'typescript';

const roots = [
  'studio/contracts/commands/changesets.ts',
  'studio/workspace/changesets/index.ts',
  'studio/workspace/changesets/proposal-admission.ts',
  'studio/server/engine-mcp-server.ts',
];
const lintRoots = [
  ...roots,
  'scripts/engine/check-r17-paged-proposal-admission-v2.mjs',
  'scripts/engine/check-r17-paged-admission-controls.mjs',
  process.argv[1],
];
const parent = resolve(
  'artifacts/engine-functional/r17-paged-admission-verification',
);
mkdirSync(parent, { recursive: true });
const out = mkdtempSync(join(parent, 'run-'));
const config = ts.readConfigFile('tsconfig.json', (p) => ts.sys.readFile(p));
const parsed = ts.parseJsonConfigFileContent(
  config.config,
  ts.sys,
  process.cwd(),
);
const program = ts.createProgram(roots, {
  ...parsed.options,
  incremental: false,
  composite: false,
  noEmit: true,
});
const diagnostics = ts.getPreEmitDiagnostics(program);
const types = join(out, 'types.txt'),
  lintPath = join(out, 'lint.txt');
writeFileSync(
  types,
  ts.formatDiagnostics(diagnostics, {
    getCanonicalFileName: (p) => p,
    getCurrentDirectory: () => process.cwd(),
    getNewLine: () => '\n',
  }),
);
const lint = spawnSync(
  process.execPath,
  [resolve('node_modules/oxlint/bin/oxlint'), ...lintRoots],
  { windowsHide: true, encoding: 'utf8' },
);
writeFileSync(
  lintPath,
  `${lint.stdout ?? ''}${lint.stderr ?? ''}${lint.error ?? ''}`,
);
const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
const inputs = [
  ...new Set([
    ...lintRoots,
    'docs/design/R17-PAGED-PROPOSAL-ADMISSION-CONTRACT-v2.json',
    'tsconfig.json',
    'package-lock.json',
    process.execPath,
    ...program.getSourceFiles().map((f) => f.fileName),
  ]),
];
const result = {
  identity: 'r17-paged-admission-method-check/2',
  status: diagnostics.length === 0 && lint.status === 0 ? 'PASS' : 'FAIL',
  roots,
  diagnostics: diagnostics.length,
  lintExitCode: lint.status,
  hashes: Object.fromEntries(inputs.map((p) => [p, sha(p)])),
  artifactHashes: Object.fromEntries([types, lintPath].map((p) => [p, sha(p)])),
  qualification: 'NOT_RUN',
  formalAdmission: false,
};
writeFileSync(join(out, 'result.json'), JSON.stringify(result, null, 2) + '\n');
console.log(
  JSON.stringify({
    result: join(out, 'result.json'),
    status: result.status,
    diagnostics: diagnostics.length,
    lintExitCode: lint.status,
  }),
);
if (result.status !== 'PASS') process.exitCode = 1;
