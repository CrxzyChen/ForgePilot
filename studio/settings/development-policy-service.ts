import type { StudioChangeSet } from '../contracts/commands/changesets.ts';
import { createHash, randomUUID } from 'node:crypto';
import {
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { isProjectContentChange } from '../workspace/goal-change-authorization.ts';

export type DevelopmentPolicyMode = 'read-only' | 'manual' | 'project-auto';
export type DevelopmentPolicy = {
  schemaVersion: '1.0.0';
  projectRoot: string;
  policyId: string | null;
  revision: number;
  mode: DevelopmentPolicyMode;
};
type PolicyEvent = {
  revision: number;
  mode: DevelopmentPolicyMode;
  at: string;
  source: 'studio-user';
};
type StoredPolicy = DevelopmentPolicy & { events: PolicyEvent[] };
const modes: readonly string[] = ['read-only', 'manual', 'project-auto'];

function canonicalRoot(path: string): string {
  if (!isAbsolute(path)) throw new Error('开发权限必须绑定绝对项目路径。');
  const root = realpathSync(path);
  return process.platform === 'win32' ? root.toLowerCase() : root;
}
function within(parent: string, child: string): boolean {
  const path = relative(parent, child);
  return !path || (!path.startsWith('..') && !isAbsolute(path));
}

/** Host-owned user data; never load authority from project instructions or MCP input. */
export class DevelopmentPolicyService {
  readonly #directory: string;
  constructor(userDataDirectory: string) {
    this.#directory = resolve(userDataDirectory, 'development-policies');
    mkdirSync(this.#directory, { recursive: true });
  }

  #location(projectRoot: string): { root: string; file: string } {
    const root = canonicalRoot(projectRoot);
    const storage = canonicalRoot(this.#directory);
    if (within(root, storage))
      throw new Error('开发权限存储不能位于项目可写目录内。');
    const file = join(
      storage,
      `${createHash('sha256').update(root).digest('hex')}.json`,
    );
    if (existsSync(file)) {
      const stat = lstatSync(file);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1)
        throw new Error('开发权限记录必须是独立的普通文件。');
    }
    return { root, file };
  }

  #load(projectRoot: string): StoredPolicy {
    const { root, file } = this.#location(projectRoot);
    if (!existsSync(file))
      return {
        schemaVersion: '1.0.0',
        projectRoot: root,
        policyId: null,
        revision: 0,
        mode: 'manual',
        events: [],
      };
    const data = JSON.parse(readFileSync(file, 'utf8')) as StoredPolicy;
    if (
      data.schemaVersion !== '1.0.0' ||
      data.projectRoot !== root ||
      typeof data.policyId !== 'string' ||
      !/^development-policy:[0-9a-f-]{36}$/.test(data.policyId) ||
      !Number.isSafeInteger(data.revision) ||
      data.revision < 1 ||
      !modes.includes(data.mode) ||
      !Array.isArray(data.events) ||
      data.events.length !== data.revision ||
      !data.events.every(
        (event, index) =>
          event.revision === index + 1 &&
          modes.includes(event.mode) &&
          event.source === 'studio-user' &&
          typeof event.at === 'string' &&
          Number.isFinite(Date.parse(event.at)),
      ) ||
      data.events.at(-1)?.mode !== data.mode
    )
      throw new Error('开发权限记录无效；未恢复自动授权。');
    return data;
  }

  read(projectRoot: string): DevelopmentPolicy {
    const { events: _events, ...policy } = this.#load(projectRoot);
    return policy;
  }

  authorizeChange(projectRoot: string, change: StudioChangeSet): string | null {
    const policy = this.read(projectRoot);
    return policy.mode === 'project-auto' &&
      policy.policyId &&
      isProjectContentChange(change)
      ? `${policy.policyId}:revision:${policy.revision}`
      : null;
  }

  update(
    projectRoot: string,
    mode: DevelopmentPolicyMode,
    expectedRevision: number,
  ): DevelopmentPolicy {
    if (
      !modes.includes(mode) ||
      !Number.isSafeInteger(expectedRevision) ||
      expectedRevision < 0
    )
      throw new Error('开发权限参数无效。');
    const { file } = this.#location(projectRoot);
    const lock = `${file}.lock`;
    const descriptor = openSync(lock, 'wx');
    let temporary: string | null = null;
    try {
      const previous = this.#load(projectRoot);
      if (previous.revision !== expectedRevision)
        throw new Error('开发权限已被更新，请刷新后重试。');
      const revision = previous.revision + 1;
      const next: StoredPolicy = {
        ...previous,
        policyId: previous.policyId ?? `development-policy:${randomUUID()}`,
        revision,
        mode,
        events: [
          ...previous.events,
          {
            revision,
            mode,
            at: new Date().toISOString(),
            source: 'studio-user',
          },
        ],
      };
      temporary = `${file}.${randomUUID()}.tmp`;
      writeFileSync(temporary, JSON.stringify(next, null, 2), { flag: 'wx' });
      renameSync(temporary, file);
      temporary = null;
      return this.read(projectRoot);
    } finally {
      if (temporary && existsSync(temporary)) unlinkSync(temporary);
      closeSync(descriptor);
      unlinkSync(lock);
    }
  }
}
