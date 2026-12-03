import { resolve } from 'node:path';
import { ProjectError } from '../contracts/project.ts';

export type CopilotConversationBinding = {
  projectRoot: string;
  threadId: string;
};

/** Validate at the host dispatch boundary, before asynchronous work can select another owner. */
export function assertCopilotConversationBinding(
  binding: unknown,
  activeProjectRoot: string | null,
  state: { projectRoot: string | null; threadId: string | null },
): asserts binding is CopilotConversationBinding {
  const value = binding as Partial<CopilotConversationBinding> | null;
  const key = (path: string) =>
    process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path);
  if (
    !value ||
    typeof value.projectRoot !== 'string' ||
    typeof value.threadId !== 'string' ||
    !value.threadId ||
    !activeProjectRoot ||
    !state.projectRoot ||
    key(value.projectRoot) !== key(activeProjectRoot) ||
    key(value.projectRoot) !== key(state.projectRoot) ||
    value.threadId !== state.threadId
  ) {
    throw new ProjectError(
      'CODEX_CONVERSATION_STALE',
      '项目或对话已变化；旧请求未执行，请重新确认上下文。',
    );
  }
}
