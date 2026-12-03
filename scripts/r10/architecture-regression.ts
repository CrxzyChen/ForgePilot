import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Execute retained assertions; report consumers must also inspect case-specific coverage. */
export function existingRegression(script: string, args: string[] = []) {
  const child = spawnSync(process.execPath, [script, ...args], {
    encoding: 'utf8',
    timeout: 60_000,
  });
  assert.equal(child.status, 0, child.stdout + child.stderr);
  assert(!/\bSKIP\b/u.test(child.stdout), child.stdout);
  const jsonOutput = child.stdout.trim().startsWith('{')
    ? child.stdout.trim()
    : child.stdout
        .trim()
        .split(/\r?\n/u)
        .find((line) => line.startsWith('{'));
  const structured = jsonOutput ? JSON.parse(jsonOutput) : undefined;
  const match = child.stdout.match(/([A-Z]:[^\r\n]*run-[\w-]+)/u);
  const output = structured?.output ?? structured?.out ?? match?.[1];
  const report = output ? join(output, 'result.json') : undefined;
  const result = report ? JSON.parse(readFileSync(report, 'utf8')) : undefined;
  assert(
    child.stdout.includes('PASS') ||
      [result?.status, result?.correctness, result?.result].includes('PASS') ||
      result?.passed === true,
    child.stdout,
  );
  return {
    script,
    output: child.stdout.trim(),
    report,
    result,
  };
}
