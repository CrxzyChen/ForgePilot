import type { ThreadResumeResponse } from '../../generated/codex-app-server/v2/ThreadResumeResponse.ts';
import { captureCopilotTurnSelection, type SelectableCopilotModel } from './copilot-model-selection.ts';

export type CopilotThreadConfiguration = {
  threadId: string;
  model: string;
  modelProvider: 'openai';
  reasoningEffort: string | null;
  source: 'thread/start' | 'thread/resume';
};

/** Server-confirmed thread configuration is separate from a requested turn configuration. */
export function reconcileCopilotThreadConfiguration(
  response: Pick<
    ThreadResumeResponse,
    'model' | 'modelProvider' | 'reasoningEffort'
  > & { thread: Pick<ThreadResumeResponse['thread'], 'id'> },
  models: readonly SelectableCopilotModel[],
  source: CopilotThreadConfiguration['source'],
  expectedThreadId?: string,
) {
  const threadId = response.thread?.id;
  if (
    typeof threadId !== 'string' ||
    !threadId ||
    (expectedThreadId && threadId !== expectedThreadId)
  )
    throw new Error('Codex 返回的会话身份与请求不一致。');
  if (response.modelProvider !== 'openai')
    throw new Error(
      '当前连接未确认为 OpenAI，Round 06 不支持其他 Copilot 供应商；未修改供应商配置。',
    );
  if (
    typeof response.model !== 'string' ||
    !response.model ||
    !(
      response.reasoningEffort === null ||
      typeof response.reasoningEffort === 'string'
    )
  )
    throw new Error('Codex 未返回完整的会话模型配置，无法确认恢复参数。');
  const threadConfiguration: CopilotThreadConfiguration = {
    threadId,
    model: response.model,
    modelProvider: 'openai',
    reasoningEffort: response.reasoningEffort,
    source,
  };
  let reasoningEffort = response.reasoningEffort ?? '';
  let modelSelectionNotice: string | null = null;
  const candidates = models.filter((item) => item.model === response.model);
  // Null is a server-confirmed lack of explicit effort, not a fabricated effective value.
  // A required next-turn effort can use the directory default, but must be labelled.
  if (
    response.reasoningEffort === null &&
    candidates.length === 1 &&
    candidates[0]!.supportedReasoningEfforts.length
  ) {
    reasoningEffort = candidates[0]!.defaultReasoningEffort;
    modelSelectionNotice = `服务端会话未指定推理强度，下一轮使用目录默认值 ${reasoningEffort}。`;
  }
  try {
    captureCopilotTurnSelection(models, response.model, reasoningEffort);
  } catch (error) {
    modelSelectionNotice = `已保留服务端模型配置，但当前目录无法验证；请重新选择后提交。${error instanceof Error ? error.message : String(error)}`;
  }
  return {
    threadConfiguration,
    model: response.model,
    reasoningEffort,
    modelSelectionNotice,
  };
}
