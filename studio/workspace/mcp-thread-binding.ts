import { randomUUID } from 'node:crypto';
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
import { ProjectError } from '../contracts/project.ts';
import { withWorkspaceWriteLock } from './workspace-write-lock.ts';

function bindingPath(root: string, id: string): string {
  if (
    !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u.test(id)
  )
    throw new ProjectError(
      'MCP_THREAD_BINDING_INVALID',
      'Invalid host thread binding.',
    );
  const path = `.aigame/local/mcp-thread-bindings/${id}.json`;
  assertModelTransactionPaths(root, [path]);
  return join(root, path);
}
export function createMcpThreadBinding(root: string): string {
  const id = randomUUID();
  const path = bindingPath(root, id);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify({ version: 1, id, threadId: null }), {
    flag: 'wx',
  });
  return id;
}
function readBinding(
  root: string,
  id: string,
): { version: 1; id: string; threadId: string | null } {
  const path = bindingPath(root, id);
  if (statSync(path).size > 2048)
    throw new ProjectError(
      'MCP_THREAD_BINDING_INVALID',
      'Oversized thread binding.',
    );
  const value = JSON.parse(readFileSync(path, 'utf8'));
  if (
    value?.version !== 1 ||
    value.id !== id ||
    !(
      value.threadId === null ||
      (typeof value.threadId === 'string' &&
        value.threadId.length > 0 &&
        value.threadId.length <= 256)
    )
  )
    throw new ProjectError(
      'MCP_THREAD_BINDING_INVALID',
      'Invalid thread binding record.',
    );
  return value;
}
export function bindMcpThread(
  root: string,
  id: string,
  threadId: string,
): void {
  if (!threadId || threadId.length > 256)
    throw new ProjectError('MCP_THREAD_BINDING_INVALID', 'Invalid thread ID.');
  withWorkspaceWriteLock(root, () => {
    const value = readBinding(root, id);
    if (value.threadId !== null && value.threadId !== threadId)
      throw new ProjectError(
        'MCP_THREAD_BINDING_CONFLICT',
        'A host binding cannot be reassigned to another thread.',
      );
    if (value.threadId === threadId) return;
    const path = bindingPath(root, id);
    const temporary = `${path}.${randomUUID()}.tmp`;
    try {
      writeFileSync(temporary, JSON.stringify({ ...value, threadId }), {
        flag: 'wx',
      });
      renameSync(temporary, path);
    } finally {
      if (existsSync(temporary)) unlinkSync(temporary);
    }
  });
}
export function readMcpBoundThread(root: string, id: string): string {
  const value = readBinding(root, id);
  if (value.threadId === null)
    throw new ProjectError(
      'MCP_THREAD_BINDING_PENDING',
      'Host has not confirmed the thread yet.',
    );
  return value.threadId;
}
