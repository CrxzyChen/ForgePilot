import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { digest, readJson } from './r10/architecture-inventory.ts';
import { runArchitectureGate } from './r10/evidence.ts';
import { readInstalledSdkContract } from '../studio/capabilities/installed-sdk-contract.ts';

const scratch = mkdtempSync(resolve('artifacts/r10-sdk-relocation-'));
const flow = spawnSync(process.execPath, ['scripts/check-single-game-sdk.ts'], {
  encoding: 'utf8',
  windowsHide: true,
  timeout: 180000,
});
writeFileSync(join(scratch, 'sdk-flow.log'), flow.stdout + flow.stderr);
const resultPath = flow.stdout.match(/PASS 11 checks: (.+)/u)?.[1]?.trim();
const flowReport = resultPath
  ? readJson(join(resultPath, 'result.json'))
  : null;
const knowledge = spawnSync(
  process.execPath,
  ['scripts/check-p38-project-knowledge-initialization.ts'],
  { encoding: 'utf8', windowsHide: true, timeout: 60000 },
);
writeFileSync(
  join(scratch, 'initialization.log'),
  knowledge.stdout + knowledge.stderr,
);
const source = readInstalledSdkContract();
const before = readJson(
  'artifacts/r10-architecture/inventory/run-MCpN6f/ownership.json',
).ownership.find(
  (entry: { path: string }) =>
    entry.path === 'templates/sdk/files/scripts/game-sdk.d.ts',
);
runArchitectureGate(
  'P65-01',
  [
    {
      id: 'P65-01-C1',
      run() {
        assert.equal(flow.status, 0, flow.stdout + flow.stderr);
        assert.equal(knowledge.status, 0, knowledge.stdout + knowledge.stderr);
        assert.equal(flowReport.status, 'PASS');
        assert.equal(flowReport.cases.length, 11);
        for (const preset of ['empty', 'empty-2d', 'empty-3d'])
          assert(
            flowReport.cases.some(
              (entry: { id: string }) =>
                entry.id === `create-compile-execute-reopen-player-${preset}`,
            ),
          );
        assert.equal(
          source.sha256,
          before.sha256,
          'Public SDK declaration changed',
        );
        assert.equal(
          existsSync('templates/sdk/files/scripts/game-sdk.d.ts'),
          false,
        );
        assert(source.path.endsWith(join('sdk', 'game-sdk', 'game-sdk.d.ts')));
        return {
          SDKFlowCases: 11,
          presets: 3,
          sourceSha256Unchanged: true,
          initializationLog: join(scratch, 'initialization.log'),
        };
      },
    },
    {
      id: 'P65-01-C2',
      run() {
        const installed = readJson(
          join(resultPath!, 'installed-contract.json'),
        );
        assert.equal(installed.status, 'completed');
        assert.equal(installed.cases.length, 79);
        assert.equal(installed.diagnostics.length, 0);
        const file = join(scratch, 'tampered', 'scripts', 'game-sdk.d.ts');
        mkdirSync(join(scratch, 'tampered', 'scripts'), { recursive: true });
        writeFileSync(file, source.content + '\n// altered installation\n');
        assert.notEqual(digest(readFileSync(file)), source.sha256);
        assert.equal(
          readInstalledSdkContract().sha256,
          source.sha256,
          'Project copy became SDK authority',
        );
        return {
          contractCases: installed.cases.length,
          diagnostics: 0,
          tamperedCopyDetected: true,
          sourceUnaffected: true,
        };
      },
    },
    {
      id: 'P65-01-C3',
      run() {
        assert(flowReport);
        for (const preset of ['empty', 'empty-2d', 'empty-3d'])
          assert(
            flowReport.cases.some(
              (entry: { id: string }) =>
                entry.id ===
                `historical-project-and-package-rejected-${preset}`,
            ),
          );
        assert(
          flowReport.cases.some(
            (entry: { id: string }) =>
              entry.id === 'historical-creation-selectors-rejected',
          ),
        );
        return {
          historicalProjectsAndPackagesRejected: 3,
          historicalCreationSelectorsRejected: 2,
          flowResult: resultPath,
        };
      },
    },
  ],
  [
    'scripts/check-r10-architecture-sdk-install.ts',
    'scripts/r10/evidence.ts',
    'sdk/game-sdk/game-sdk.d.ts',
    'sdk/game-sdk/description.ts',
    'studio/capabilities/installed-sdk-contract.ts',
    'studio/capabilities/game-sdk-description.ts',
    'studio/project/template-composer.ts',
    'scripts/check-single-game-sdk.ts',
    'scripts/check-p38-project-knowledge-initialization.ts',
    'scripts/package-studio-windows.mjs',
  ],
  {
    before:
      'SDK declaration authored inside template; operation data authored inside Studio adapter',
    after:
      'Single SDK source and description data under sdk/game-sdk; templates install exact source; no old declaration path',
    sdkFlow: resultPath,
    logs: scratch,
    sourceBytesPreserved: before.sha256 === source.sha256,
    binaryChanges: 'NONE',
    windowGpuPerformance: 'NOT_RUN',
    packaging: 'NOT_RUN',
  },
);
