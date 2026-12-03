import assert from 'node:assert/strict';
import childProcess, { spawnSync, type ChildProcess } from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { mkdirSync, mkdtempSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { WorkspaceGitStatus, parseGitStatus } from '../../studio/workspace/workspace-git-status.ts';
import { runEngineGate } from './evidence.ts';

const baseline = process.argv.includes('--baseline');
const base = 'artifacts/engine-functional/r16-workspace-git-scope'; mkdirSync(base, { recursive: true });
const out = mkdtempSync(resolve(base, 'run-'));
const root = join(out, 'repository'), nested = join(root, '中文 project'), sibling = join(root, 'unrelated');
mkdirSync(nested, { recursive: true }); mkdirSync(sibling);
type Query = { executable: string; args: string[]; cwd: string; startedAt: number; completedAt?: number;
  error?: string | null; stdout: string; stderr: string; stdoutBytes: number };
const commands: unknown[] = [], queries: Query[] = [];
const git = (cwd: string, args: string[]) => {
  const r = spawnSync('git', ['-c', 'core.hooksPath=' + join(root, '.git/no-hooks'), ...args], { cwd, encoding: 'utf8', windowsHide: true });
  commands.push({ cwd, args, exit: r.status, stdout: r.stdout, stderr: r.stderr });
  assert.equal(r.status, 0, r.stderr); return r.stdout;
};
git(root, ['init', '-q', '-b', 'main']);
git(root, ['config', 'core.autocrlf', 'false']);
writeFileSync(join(nested, 'tracked.txt'), 'original\n');
writeFileSync(join(nested, 'old name.txt'), 'rename\n');
writeFileSync(join(root, 'outside-tracked.txt'), 'outside\n');
git(root, ['add', '.']);
git(root, ['-c', 'user.name=Neutral fixture', '-c', 'user.email=fixture@localhost', 'commit', '-qm', 'Neutral baseline']);
writeFileSync(join(nested, 'tracked.txt'), 'changed\n');
writeFileSync(join(nested, '中文 → [new].txt'), 'new\n');
renameSync(join(nested, 'old name.txt'), join(nested, 'new name.txt'));
git(root, ['add', '--', '中文 project/old name.txt', '中文 project/new name.txt']);
writeFileSync(join(root, 'outside-tracked.txt'), 'changed outside\n');
for (let i = 0; i < 1200; i++) writeFileSync(join(sibling, 'outside-' + i + '.txt'), 'unrelated\n');
const originalExec = childProcess.execFile;
childProcess.execFile = ((...parameters: unknown[]) => {
  assert.equal(parameters.length, 4);
  const [file, args, options, callback] = parameters as [string, string[], { cwd: string },
    (error: NodeJS.ErrnoException | null, stdout: string, stderr: string) => void];
  const row: Query = { executable: file, args, cwd: options.cwd, startedAt: performance.now(), stdout: '', stderr: '', stdoutBytes: 0 };
  queries.push(row);
  parameters[parameters.length - 1] = (...reply: Parameters<typeof callback>) => {
    row.completedAt = performance.now(); row.error = reply[0]?.code ?? null;
    row.stdout = String(reply[1] ?? ''); row.stderr = String(reply[2] ?? ''); row.stdoutBytes = Buffer.byteLength(row.stdout);
    callback(...reply);
  };
  return Reflect.apply(originalExec, childProcess, parameters) as ChildProcess;
}) as typeof childProcess.execFile;
syncBuiltinESMExports();
const observe = async (dir: string) => {
  const owner = new WorkspaceGitStatus(dir), before = queries.length;
  try { await owner.refresh(); return { values: [...owner.values()], queries: queries.slice(before) }; }
  finally { owner.dispose(); }
};
const expected = [['new name.txt', 'renamed'], ['tracked.txt', 'modified'], ['中文 → [new].txt', 'untracked']];
const order = (rows: readonly (readonly string[])[]) => [...rows].sort((a, b) => a[0]!.localeCompare(b[0]!));
const details: Record<string, unknown> = {};
try {
  await runEngineGate('R16', 'r16-game-ui-audio/1', 'workspace-git-scope' + (baseline ? '-baseline' : ''),
    baseline ? 'BASELINE' : 'ACTUAL_GIT_SUBTREE_SCOPE_AND_REFRESH_LIFECYCLE_NOT_PERFORMANCE_QUALIFICATION', [{
      id: 'repository-root-statuses-and-original-NUL-rename-parser',
      async run() {
        const result = await observe(root); details.root = result;
        assert.equal(result.values.length, 1204);
        assert.equal(new Map(result.values).get('中文 project/tracked.txt'), 'modified');
        assert.deepEqual([...parseGitStatus('R  new name\0old name\0?? 中文 -> file\0 D deleted\0')],
          [['new name', 'renamed'], ['中文 -> file', 'untracked'], ['deleted', 'deleted']]);
        return { count: result.values.length };
      },
    }, {
      id: 'nested-project-relative-identities-and-no-unrelated-status-payload',
      async run() {
        const result = await observe(nested); details.nested = result;
        assert.deepEqual(order(result.values), order(expected));
        const status = result.queries.filter(q => q.args.includes('status'));
        assert.equal(status.length, 1); assert(!status[0]!.stdout.includes('unrelated/'));
        assert(status[0]!.stdoutBytes < 512); assert.deepEqual(status[0]!.args.slice(-2), ['--', '.']);
        return { values: result.values, statusBytes: status[0]!.stdoutBytes };
      },
    }, {
      id: 'Git-display-settings-do-not-change-NUL-identities',
      async run() {
        git(root, ['config', 'status.relativePaths', 'false']); git(root, ['config', 'color.status', 'always']);
        git(root, ['config', 'core.quotePath', 'true']);
        const result = await observe(nested); details.settings = result;
        assert.deepEqual(order(result.values), order(expected));
        return { values: result.values };
      },
    }, {
      id: 'refresh-rediscovers-new-nested-repository',
      async run() {
        const fresh = join(root, 'changing-owner'); mkdirSync(fresh); writeFileSync(join(fresh, 'own.txt'), 'new\n');
        const owner = new WorkspaceGitStatus(fresh);
        try {
          await owner.refresh(); const before = [...owner.values()];
          git(fresh, ['init', '-q', '-b', 'main']); await owner.refresh(); const after = [...owner.values()];
          details.ownership = { before, after };
          assert.deepEqual(before, [['own.txt', 'untracked']]); assert.deepEqual(after, before);
          return { before, after };
        } finally { owner.dispose(); }
      },
    }, {
      id: 'unavailable-Git-repository-empty-fallback',
      async run() {
        const bad = join(out, 'unavailable'); mkdirSync(bad); writeFileSync(join(bad, '.git'), 'gitdir: missing-location\n');
        const result = await observe(bad); details.unavailable = result; assert.deepEqual(result.values, []);
        return result;
      },
    }, {
      id: 'shared-pending-promise-and-inflight-disposal-rejection',
      async run() {
        const owner = new WorkspaceGitStatus(nested);
        const first = owner.refresh(), second = owner.refresh(); assert.equal(first, second);
        owner.dispose(); await assert.rejects(first, (e: unknown) => e instanceof Error && 'code' in e && e.code === 'WORKSPACE_CLOSED');
        await assert.rejects(owner.refresh(), (e: unknown) => e instanceof Error && 'code' in e && e.code === 'WORKSPACE_CLOSED');
        return { samePromise: true, cancellation: 'WORKSPACE_CLOSED' };
      },
    }], [process.argv[1]!, 'studio/workspace/workspace-git-status.ts', 'studio/contracts/project.ts',
      'docs/testing/R16-WORKSPACE-GIT-SCOPE.json', 'scripts/engine/evidence.ts', 'package-lock.json'], () => {
      const path = join(out, 'observations.json'); writeFileSync(path, JSON.stringify({ commands, queries, details }, null, 2));
      return [path];
    });
} finally { childProcess.execFile = originalExec; syncBuiltinESMExports(); }
