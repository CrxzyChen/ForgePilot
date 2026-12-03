import { execFile } from 'node:child_process';
import type { WorkspaceFile } from './workspace-types.ts';
import { ProjectError } from '../contracts/project.ts';

type GitState = NonNullable<WorkspaceFile['gitStatus']>;
export function parseGitStatus(
  source: string,
  nul = true,
): Map<string, GitState> {
  const result = new Map<string, GitState>();
  const records = source.split(nul ? '\0' : /\r?\n/u);
  for (let i = 0; i < records.length; i++) {
    const line = records[i];
    if (line.length < 4 || line.startsWith('##')) continue;
    const code = line.slice(0, 2);
    const path = nul
      ? line.slice(3)
      : (line.slice(3).split(' -> ').at(-1) ?? '').replace(/^"|"$/gu, '');
    if (nul && /[RC]/u.test(code)) i++; // -z emits destination then source.
    const state: GitState = ['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU'].includes(
      code,
    )
      ? 'conflicted'
      : code === '??'
        ? 'untracked'
        : code.includes('R')
          ? 'renamed'
          : code.includes('D')
            ? 'deleted'
            : code.includes('A')
              ? 'added'
              : 'modified';
    result.set(path, state);
  }
  return result;
}

/** Porcelain -z uses repository paths; expose only this project's local paths. */
export function projectGitStatus(source: string, prefixOutput: string): Map<string, GitState> {
  const prefix = prefixOutput.replace(/\r?\n$/u, '');
  const values = new Map<string, GitState>();
  for (const [path, state] of parseGitStatus(source)) {
    if (!path.startsWith(prefix)) continue;
    const local = path.slice(prefix.length);
    if (local) values.set(local, state);
  }
  return values;
}

/** One refresh per workspace, with serialized read processes. Retained data is
 * derived, never write authority. A workspace can be a repository subdirectory. */
export class WorkspaceGitStatus {
  readonly #root: string;
  readonly #abort = new AbortController();
  #values = new Map<string, GitState>();
  #pending: Promise<void> | undefined;
  constructor(root: string) {
    this.#root = root;
  }
  values(): ReadonlyMap<string, GitState> {
    return this.#values;
  }
  dispose(): void {
    this.#abort.abort();
  }
  refresh(): Promise<void> {
    if (this.#abort.signal.aborted)
      return Promise.reject(
        new ProjectError('WORKSPACE_CLOSED', 'Workspace is closed.'),
      );
    if (this.#pending) return this.#pending;
    this.#pending = this.#refresh().finally(() => {
      this.#pending = undefined;
    });
    return this.#pending;
  }
  async #refresh(): Promise<void> {
    // Porcelain paths are repository-relative even when cwd/status.relativePaths
    // requests a subdirectory. Recheck ownership: a nested repo can be created
    // between refreshes, so retaining a previously discovered prefix is unsafe.
    const prefixOutput = await this.#read(['rev-parse', '--show-prefix']);
    if (prefixOutput === undefined) {
      this.#values = new Map();
      return;
    }
    const status = await this.#read([
      '--literal-pathspecs', 'status', '--porcelain=v1', '-z',
      '--untracked-files=all', '--', '.',
    ]);
    this.#values = status === undefined ? new Map() : projectGitStatus(status, prefixOutput);
  }
  #read(args: string[]): Promise<string | undefined> {
    if (this.#abort.signal.aborted)
      return Promise.reject(new ProjectError('WORKSPACE_CLOSED', 'Workspace is closed.'));
    return new Promise<string | undefined>((resolve, reject) => {
      execFile(
        'git',
        args,
        {
          cwd: this.#root,
          encoding: 'utf8',
          windowsHide: true,
          timeout: 5000,
          maxBuffer: 4 * 1024 * 1024,
          signal: this.#abort.signal,
        },
        (error, stdout) => {
          if (this.#abort.signal.aborted) {
            reject(
              new ProjectError(
                'WORKSPACE_CLOSED',
                'Workspace closed during Git status query.',
              ),
            );
            return;
          }
          // Match the existing non-repository / unavailable-Git snapshot behavior.
          resolve(error ? undefined : stdout);
        },
      );
    });
  }
}
