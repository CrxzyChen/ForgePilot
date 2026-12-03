import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { ProjectError } from '../contracts/project.ts';
import { resolveWorkspacePath } from '../compiler/project-path.ts';
import { parseGitStatus, projectGitStatus } from './workspace-git-status.ts';
import type { WorkspaceFile } from './workspace-types.ts';

export const SOURCE_CONTROL_READ_COMMANDS = new Set([
  'source-control.status', 'source-control.history', 'source-control.branch.list',
  'source-control.remote.list', 'source-control.stash.list', 'source-control.diff',
]);
export const SOURCE_CONTROL_READ_LIMITS = Object.freeze({ queries: 6, streamBytes: 4 * 1024 * 1024, timeoutMs: 10000, diffTimeoutMs: 5000 });
type Result = { status: number | null; stdout: string; stderr: string };
type Readers = { text: (path: string) => string | null; files: (git: Map<string, NonNullable<WorkspaceFile['gitStatus']>>) => WorkspaceFile[] };

/** One workspace's observational Git reads. Never accepts executable/shell options
 * from callers, queues work, mutates Git, or grants authoring authority. */
export class WorkspaceSourceControlReads {
  #active = 0;
  readonly #root: string;
  readonly #owner: AbortSignal;
  readonly #readers: Readers;
  constructor(root: string, owner: AbortSignal, readers: Readers) {
    this.#root = root; this.#owner = owner; this.#readers = readers;
  }
  #cancelled() {
    return new ProjectError(this.#owner.aborted ? 'WORKSPACE_CLOSED' : 'SOURCE_CONTROL_CANCELLED', 'Git 读取已取消。');
  }
  #assert(signal: AbortSignal) { if (signal.aborted) throw this.#cancelled(); }
  #run(args: string[], signal: AbortSignal, timeoutMs: number): Promise<Result> {
    this.#assert(signal);
    return new Promise((resolve, reject) => {
      let child;
      try {
        child = spawn('git', ['-c', 'core.fsmonitor=false', '-c', 'log.showSignature=false', ...args], {
          cwd: this.#root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
          env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' },
        });
      } catch (error) { reject(new ProjectError('SOURCE_CONTROL_PROCESS_FAILED', String(error))); return; }
      let failure: Error | undefined;
      const output: Buffer[][] = [[], []], sizes = [0, 0];
      const stop = (error: Error) => { failure ??= error; output[0]!.length = output[1]!.length = 0; child.kill(); };
      const abort = () => stop(this.#cancelled());
      const timer = setTimeout(() => stop(new ProjectError('SOURCE_CONTROL_TIMEOUT', 'Git 读取超过时间上限。')), timeoutMs);
      for (const [index, stream] of [child.stdout, child.stderr].entries()) stream.on('data', (chunk: Buffer) => {
        if (failure) return;
        sizes[index]! += chunk.length;
        if (sizes[index]! > SOURCE_CONTROL_READ_LIMITS.streamBytes)
          stop(new ProjectError('SOURCE_CONTROL_OUTPUT_LIMIT', 'Git 读取输出超过上限。'));
        else output[index]!.push(chunk);
      });
      child.once('error', error => { failure ??= new ProjectError('SOURCE_CONTROL_PROCESS_FAILED', error.message); });
      child.once('close', status => {
        clearTimeout(timer); signal.removeEventListener('abort', abort);
        if (signal.aborted) failure ??= this.#cancelled();
        if (failure) reject(failure);
        else resolve({ status, stdout: Buffer.concat(output[0]!).toString('utf8'), stderr: Buffer.concat(output[1]!).toString('utf8') });
      });
      signal.addEventListener('abort', abort, { once: true });
      if (signal.aborted) abort();
    });
  }
  async read(command: string, args: Record<string, unknown>, requestSignal?: AbortSignal) {
    if (!SOURCE_CONTROL_READ_COMMANDS.has(command)) throw new ProjectError('WORKSPACE_COMMAND_UNKNOWN', '未知的 Git 读取命令。');
    const signal = requestSignal ? AbortSignal.any([this.#owner, requestSignal]) : this.#owner;
    this.#assert(signal);
    if (this.#active >= SOURCE_CONTROL_READ_LIMITS.queries) throw new ProjectError('SOURCE_CONTROL_BUSY', '已有 Git 读取正在进行，请稍后重试。');
    this.#active++;
    const timeout = command.endsWith('.diff') ? SOURCE_CONTROL_READ_LIMITS.diffTimeoutMs : SOURCE_CONTROL_READ_LIMITS.timeoutMs;
    const run = async (argv: string[], code: string) => {
      const r = await this.#run(argv, signal, timeout);
      if (r.status !== 0) throw new ProjectError(code, r.stderr.trim() || r.stdout.trim() || 'Git 命令失败。', { args: argv, status: r.status });
      return r.stdout;
    };
    try {
      let data: unknown, message: string;
      switch (command) {
        case 'source-control.status': {
          const branch = (await run(['branch', '--show-current'], 'SOURCE_CONTROL_STATUS_FAILED')).trim();
          const porcelain = await run(['status', '--porcelain=v1', '--branch', '--untracked-files=all'], 'SOURCE_CONTROL_STATUS_FAILED');
          const prefix = await run(['rev-parse', '--show-prefix'], 'SOURCE_CONTROL_STATUS_FAILED');
          const status = await run(['--literal-pathspecs', 'status', '--porcelain=v1', '-z', '--untracked-files=all', '--', '.'], 'SOURCE_CONTROL_STATUS_FAILED');
          data = { branch: branch || '(detached)', summary: porcelain, files: this.#readers.files(projectGitStatus(status, prefix)) };
          message = `已刷新 Git 状态：${branch || '(detached)'}`; break;
        }
        case 'source-control.history': {
          const count = Math.max(1, Math.min(100, Number(args.count ?? 30)));
          const output = await run(['log', `-${count}`, '--date=iso-strict', '--format=%H%x1f%an%x1f%ad%x1f%s'], 'SOURCE_CONTROL_HISTORY_FAILED');
          const rows = output.trim().split(/\r?\n/u).filter(Boolean).map(line => { const [commit, author, date, subject] = line.split('\u001f'); return { commit, author, date, subject }; });
          data = rows; message = `已读取最近 ${rows.length} 条提交。`; break;
        }
        case 'source-control.branch.list': {
          const current = (await run(['branch', '--show-current'], 'SOURCE_CONTROL_BRANCH_FAILED')).trim();
          const branches = (await run(['branch', '--format=%(refname:short)'], 'SOURCE_CONTROL_BRANCH_FAILED')).trim().split(/\r?\n/u).filter(Boolean);
          data = { current, branches }; message = '已读取本地分支。'; break;
        }
        case 'source-control.remote.list': {
          const output = await run(['remote', '-v'], 'SOURCE_CONTROL_REMOTE_FAILED');
          data = output.trim().split(/\r?\n/u).filter(Boolean).map(line => { const [name, url, direction] = line.split(/\s+/u); return { name, url, direction: direction?.replace(/[()]/gu, '') }; });
          message = '已读取 Git 远端；凭据由 Git 凭据管理器处理。'; break;
        }
        case 'source-control.stash.list': {
          const output = await run(['stash', 'list', '--format=%gd%x1f%H%x1f%s'], 'SOURCE_CONTROL_STASH_FAILED');
          data = output.trim().split(/\r?\n/u).filter(Boolean).map(line => { const [ref, commit, subject] = line.split('\u001f'); return { ref, commit, subject }; });
          message = '已读取 Stash。'; break;
        }
        default: {
          if (typeof args.path !== 'string' || !args.path.length) throw new ProjectError('WORKSPACE_ARGUMENT_INVALID', 'path 必须为非空字符串。');
          const path = args.path, absolute = resolveWorkspacePath(this.#root, path, true);
          const after = existsSync(absolute) ? this.#readers.text(path) : '';
          // A failed status is not an empty/clean repository. HEAD/path absence is
          // distinguished from actual show failures without parsing localized errors.
          const status = await run(['--literal-pathspecs', 'status', '--porcelain=v1', '--untracked-files=all', '--', path], 'SOURCE_CONTROL_STATUS_FAILED');
          const head = await this.#run(['rev-parse', '--verify', '-q', 'HEAD'], signal, timeout);
          if (head.status !== 0 && head.status !== 1) throw new ProjectError('SOURCE_CONTROL_DIFF_FAILED', head.stderr.trim() || '无法读取 HEAD。');
          let tracked = false, before = '';
          if (head.status === 0) {
            const revision = head.stdout.trim();
            const entry = await run(['--literal-pathspecs', 'ls-tree', '-z', revision, '--', path], 'SOURCE_CONTROL_DIFF_FAILED');
            tracked = entry.length > 0;
            if (tracked) before = await run(['show', `${revision}:./${path}`], 'SOURCE_CONTROL_DIFF_FAILED');
          }
          const statusCode = status.split(/\r?\n/u)[0]?.slice(0, 2) ?? '';
          data = { path, before, after, gitStatus: parseGitStatus(status, false).get(path) ?? (existsSync(absolute) ? 'clean' : 'deleted'), tracked,
            staged: statusCode.length === 2 && statusCode[0] !== ' ' && statusCode[0] !== '?',
            unstaged: statusCode === '??' || (statusCode.length === 2 && statusCode[1] !== ' ') };
          message = `已读取 ${path} 的工作区 Diff。`;
        }
      }
      this.#assert(signal);
      return { data, message };
    } finally { this.#active--; }
  }
}
