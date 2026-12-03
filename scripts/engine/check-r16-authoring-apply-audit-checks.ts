import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { runEngineGate } from './evidence.ts';

const base = resolve('artifacts/engine-functional/r16-authoring-apply-audit-checks');
mkdirSync(base, {recursive: true});
const out = mkdtempSync(join(base, 'run-'));
const commands = [
  ['types', ['node_modules/typescript/bin/tsc', '--noEmit']],
  ['targeted-lint', ['node_modules/oxlint/bin/oxlint', 'studio/workspace/changesets/index.ts', 'scripts/engine/check-r16-authoring-apply-audit.ts', process.argv[1]!]],
  ['original-command-domain', ['scripts/check-r9-changeset-domain.mjs']],
  ['original-transaction-recovery', ['scripts/check-r9-changeset-recovery.mjs']],
  ['original-goal-and-project-grants', ['scripts/check-goal-change-authorization.ts']],
  ['original-audio2-authoring-three-cases', ['scripts/engine/check-r16-public-audio2-authoring.ts']],
] as const;
const entries = commands.slice(2).map(([, args]) => args[0]);
const deps = await build({entryPoints: [...entries, 'studio/server/engine-mcp-server.ts', process.argv[1]!], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent'});
const artifacts: string[] = [];
await runEngineGate('R16', 'r16-game-ui-audio/1', 'authoring-apply-audit-checks', 'SHARED_CHANGESET_VALIDATION_AUDIT_REGRESSION_NOT_FULL_ACCEPTANCE', commands.map(([id, args]) => ({id, async run() {
  const started = Date.now(), child = spawn(process.execPath, [...args], {windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']});
  let stdout = '', stderr = '';
  child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => {stdout += chunk;});
  child.stderr.on('data', (chunk: string) => {stderr += chunk;});
  const timeout = setTimeout(() => child.kill(), 180000);
  let code: number | null = null, error: string | undefined;
  try {code = await new Promise<number | null>((yes, no) => {child.once('error', no); child.once('close', yes);});}
  catch (value) {error = String(value);}
  finally {clearTimeout(timeout);}
  const path = join(out, id + '.json');
  writeFileSync(path, JSON.stringify({command: [process.execPath, ...args], started, ended: Date.now(), code, error, stdout, stderr}, null, 2));
  artifacts.push(path);
  console.log(JSON.stringify({id, code, path}));
  assert.equal(error, undefined); assert.equal(code, 0, stdout + stderr);
  return {path};
}})), [process.argv[1]!, ...Object.keys(deps.metafile!.inputs), 'tsconfig.json', 'package-lock.json', 'node_modules/typescript/package.json', 'node_modules/oxlint/package.json', 'target/debug/kernelctl.exe', 'target/debug/game-runtime.exe', 'docs/testing/R16-AUTHORING-APPLY-AUDIT.json'], () => artifacts);
