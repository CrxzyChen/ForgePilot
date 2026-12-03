import { createHash, randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { withWorkspaceWriteLock } from '../workspace/workspace-write-lock.ts';
import type { CopilotThreadConfiguration } from './copilot-thread-configuration.ts';

export type CopilotThreadPreference = {
  version: 1;
  threadId: string;
  model: string;
  effort: string | null;
  base: { model: string; effort: string | null };
};
const bounded = (value: unknown, limit: number): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= limit;
function validate(
  value: unknown,
  threadId: string,
): asserts value is CopilotThreadPreference {
  const entry = value as Partial<CopilotThreadPreference> | null;
  if (
    !entry ||
    entry.version !== 1 ||
    entry.threadId !== threadId ||
    !bounded(entry.model, 256) ||
    !(entry.effort === null || bounded(entry.effort, 64)) ||
    !entry.base ||
    !bounded(entry.base.model, 256) ||
    !(entry.base.effort === null || bounded(entry.base.effort, 64))
  )
    throw new Error('会话模型偏好记录无效。');
}
function preferencePath(root: string, threadId: string) {
  if (!bounded(threadId, 256)) throw new Error('会话标识无效。');
  const relative = `.aigame/local/copilot-preferences/${createHash('sha256').update(threadId).digest('hex')}.json`;
  assertModelTransactionPaths(root, [relative]);
  return join(root, relative);
}
export function readCopilotThreadPreference(
  root: string,
  threadId: string,
): CopilotThreadPreference | null {
  const path = preferencePath(root, threadId);
  if (!existsSync(path)) return null;
  if (statSync(path).size > 4096)
    throw new Error('会话模型偏好记录超出大小限制。');
  const value: unknown = JSON.parse(readFileSync(path, 'utf8'));
  validate(value, threadId);
  return value;
}
export function writeCopilotThreadPreference(
  root: string,
  configuration: CopilotThreadConfiguration,
  model: string,
  effort: string | null,
) {
  const value: CopilotThreadPreference = {
    version: 1,
    threadId: configuration.threadId,
    model,
    effort,
    base: { model: configuration.model, effort: configuration.reasoningEffort },
  };
  validate(value, configuration.threadId);
  withWorkspaceWriteLock(root, () => {
    const path = preferencePath(root, configuration.threadId);
    mkdirSync(dirname(path), { recursive: true });
    const temporary = `${path}.${randomUUID()}.tmp`;
    try {
      writeFileSync(temporary, JSON.stringify(value), { flag: 'wx' });
      renameSync(temporary, path);
    } finally {
      if (existsSync(temporary)) unlinkSync(temporary);
    }
  });
}
export function preferenceMatchesServer(
  preference: CopilotThreadPreference,
  configuration: CopilotThreadConfiguration,
) {
  return (
    preference.threadId === configuration.threadId &&
    preference.base.model === configuration.model &&
    preference.base.effort === configuration.reasoningEffort
  );
}
