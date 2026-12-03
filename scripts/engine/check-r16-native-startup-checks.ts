import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { runEngineGate } from './evidence.ts';

const processReceipt = process.argv[2];
const resourceReceipt = process.argv[3];
assert(
  processReceipt && resourceReceipt,
  'Current UI process and resource receipts required',
);
const base = resolve('artifacts/engine-functional/r16-native-startup-checks');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const commands: Array<{ id: string; args: string[]; cases?: number }> = [
  { id: 'types', args: ['node_modules/typescript/bin/tsc', '--noEmit'] },
  {
    id: 'targeted-lint',
    args: [
      'node_modules/oxlint/bin/oxlint',
      'studio/runtime-host/adapters/native-runtime-client.ts',
      'scripts/engine/check-r16-native-startup-retirement.ts',
      'scripts/engine/prepare-r16-ui-resource-process.ts',
      'scripts/engine/check-r16-ui-resources-v2.ts',
      process.argv[1]!,
    ],
  },
  {
    id: 'failed-direct-spawn-and-injected-lifecycle',
    args: ['scripts/engine/check-r16-native-startup-retirement.ts'],
    cases: 4,
  },
  {
    id: 'original-native-client-order-failure-and-capacity',
    args: ['scripts/check-r10-native-client.ts'],
  },
  {
    id: 'original-deferred-worker-lifecycle',
    args: ['scripts/engine/check-r16-deferred-native-start.ts'],
    cases: 4,
  },
  {
    id: 'original-ui-host-and-nested-client-publication',
    args: ['scripts/engine/check-r16-ui-host-v2.ts', processReceipt],
    cases: 5,
  },
  {
    id: 'original-resource-host-current-client',
    args: [
      'scripts/engine/check-r16-ui-resource-host-v2.ts',
      processReceipt,
      resourceReceipt,
    ],
    cases: 3,
  },
];
const deps = await build({
  entryPoints: [
    ...commands.slice(2).map((c) => c.args[0]!),
    'scripts/engine/check-r16-ui-publication.ts',
    'scripts/check-r10-ui-client.ts',
    process.argv[1]!,
  ],
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  write: false,
  outdir: join(out, 'unused'),
  metafile: true,
  logLevel: 'silent',
});
const artifacts: string[] = [];
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'native-startup-checks',
  'SHARED_NATIVE_CLIENT_RETIREMENT_REGRESSION_NOT_FULL_ACCEPTANCE',
  commands.map(({ id, args, cases }) => ({
    id,
    async run() {
      const child = spawn(process.execPath, args, {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let stdout = '',
        stderr = '';
      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => {
        stdout += chunk;
      });
      child.stderr.on('data', (chunk: string) => {
        stderr += chunk;
      });
      const timer = setTimeout(() => child.kill(), 180000);
      let code: number | null = null,
        error: string | undefined;
      try {
        code = await new Promise<number | null>((yes, no) => {
          child.once('error', no);
          child.once('close', yes);
        });
      } catch (value) {
        error = String(value);
      } finally {
        clearTimeout(timer);
      }
      const path = join(out, id + '.json');
      writeFileSync(
        path,
        JSON.stringify(
          { command: [process.execPath, ...args], code, error, stdout, stderr },
          null,
          2,
        ) + '\n',
      );
      artifacts.push(path);
      console.log(JSON.stringify({ id, code, path }));
      assert.equal(error, undefined);
      assert.equal(code, 0, stdout + stderr);
      if (cases !== undefined) {
        const directory = stdout.match(/(D:[^\r\n]*run-[^\r\n]*)/u)?.[1];
        assert(directory);
        const receipt = join(directory, 'result.json');
        const result = JSON.parse(readFileSync(receipt, 'utf8')) as {
          status: string;
          cases: Array<{ status: string }>;
          failures: unknown[];
          skips: unknown[];
          changedInputs: unknown[];
        };
        assert.equal(result.status, 'PASS');
        assert.equal(result.cases.length, cases);
        assert(result.cases.every((c) => c.status === 'PASS'));
        assert.deepEqual(
          [result.failures, result.skips, result.changedInputs],
          [[], [], []],
        );
        artifacts.push(receipt);
        return { path, receipt, cases };
      }
      return { path };
    },
  })),
  [
    process.argv[1]!,
    ...Object.keys(deps.metafile!.inputs),
    processReceipt,
    resourceReceipt,
    'tsconfig.json',
    'package-lock.json',
    'node_modules/typescript/package.json',
    'node_modules/oxlint/package.json',
    'target/debug/ui-runtime.exe',
    'docs/testing/R16-NATIVE-STARTUP-RETIREMENT.json',
  ],
  () => artifacts,
);
