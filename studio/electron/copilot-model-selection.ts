export type SelectableCopilotModel = {
  model: string;
  defaultReasoningEffort: string;
  supportedReasoningEfforts: Array<{ reasoningEffort: string }>;
};

export type CopilotTurnSelection = Readonly<{
  model: string;
  effort: string | null;
  catalogRevision: number;
}>;

export function copilotGoalSelectionLock(state: {
  goal?: { status: string } | null;
  activeTurn?: { status: string } | null;
}): string | null {
  if (
    state.goal?.status === 'active' ||
    (state.goal && state.activeTurn?.status === 'inProgress')
  )
    return 'Goal 正在执行，暂不能切换模型或推理强度。请显式停止 Goal，等待当前轮次结束后再修改并继续；不会自动暂停或中断任务。';
  return null;
}

export function describeCopilotRunningSelection(
  turn:
    | { status: string; requestSelection?: CopilotTurnSelection | null }
    | null
    | undefined,
): string | null {
  if (turn?.status !== 'inProgress') return null;
  const selection = turn.requestSelection;
  if (!selection) return '本轮请求配置未记录；下方选择只用于下一轮。';
  return `本轮请求：${selection.model} · ${selection.effort ?? '未指定推理强度'}（服务端有效配置未回传确认）。下方选择只用于下一轮。`;
}

/** Missing legacy metadata is compatible; explicit limitations remain authoritative. */
export function assertCopilotInputModalities(
  model: { inputModalities?: unknown },
  required: readonly string[],
): void {
  const available =
    model.inputModalities === undefined
      ? ['text', 'image']
      : model.inputModalities;
  if (
    !Array.isArray(available) ||
    available.some((item) => typeof item !== 'string')
  )
    throw new Error('Codex 模型输入能力无效，请刷新模型目录。');
  for (const modality of new Set(required)) {
    if (!available.includes(modality))
      throw new Error(
        `当前 Codex 模型不支持 ${modality} 输入，请切换模型或移除不兼容附件。`,
      );
  }
}

export function shouldRefreshCopilotCatalog(
  catalog: { status: string; fetchedAt: number | null } | undefined,
  mode: 'manual' | 'if-stale',
  now = Date.now(),
) {
  if (mode === 'manual' || !catalog || catalog.fetchedAt === null) return true;
  const age = now - catalog.fetchedAt;
  return (
    !['fresh', 'empty'].includes(catalog.status) || age < 0 || age >= 60_000
  );
}

export function selectCopilotModel(
  models: readonly SelectableCopilotModel[],
  model: string,
  previousEffort: string,
) {
  const candidates = models.filter((candidate) => candidate.model === model);
  if (candidates.length !== 1)
    throw new Error(`Codex 模型不可用或目录存在歧义：${model}`);
  const candidate = candidates[0]!;
  const supported = candidate.supportedReasoningEfforts.map(
    (option) => option.reasoningEffort,
  );
  if (supported.length === 0)
    return { model, reasoningEffort: '', adjusted: previousEffort !== '' };
  if (!supported.includes(candidate.defaultReasoningEffort))
    throw new Error('Codex 模型目录的默认推理强度不在支持列表内，请刷新目录。');
  const reasoningEffort = supported.includes(previousEffort)
    ? previousEffort
    : candidate.defaultReasoningEffort;
  return {
    model,
    reasoningEffort,
    adjusted: reasoningEffort !== previousEffort,
  };
}

export function assertCopilotEffort(
  models: readonly SelectableCopilotModel[],
  model: string | null,
  effort: string,
) {
  const candidates = models.filter((candidate) => candidate.model === model);
  if (candidates.length !== 1)
    throw new Error('当前 Codex 模型不可用，请重新选择模型。');
  if (
    !candidates[0]!.supportedReasoningEfforts.some(
      (option) => option.reasoningEffort === effort,
    )
  )
    throw new Error(`当前模型不支持推理强度：${effort}`);
}

export function reconcileCopilotSelection(
  models: readonly (SelectableCopilotModel & { isDefault?: boolean })[],
  previousModel: string | null,
  previousEffort: string,
) {
  const model =
    previousModel ??
    models.find((item) => item.isDefault)?.model ??
    models[0]?.model ??
    null;
  if (!model || !models.some((item) => item.model === model))
    return {
      model,
      reasoningEffort: previousEffort,
      modelSelectionNotice: model
        ? `所选 Codex 模型已不可用：${model}。请重新选择，未自动更换模型。`
        : '当前没有可用的 Codex 模型。',
    };
  const selected = selectCopilotModel(models, model, previousEffort);
  return {
    model,
    reasoningEffort: selected.reasoningEffort,
    modelSelectionNotice: selected.adjusted
      ? selected.reasoningEffort
        ? `已按模型支持列表调整推理强度为 ${selected.reasoningEffort}。`
        : '该模型未提供可调推理强度，提交时不指定强度。'
      : null,
  };
}

/** Validate without silently repairing a request; freeze before any async preparation. */
export function captureCopilotTurnSelection(
  models: readonly SelectableCopilotModel[],
  model: string | null,
  effort: string,
  catalogRevision = 0,
) {
  if (!Number.isSafeInteger(catalogRevision) || catalogRevision < 0)
    throw new Error('Codex 模型目录版本无效。');
  if (!model) throw new Error('请先选择可用的 Codex 模型。');
  const selected = selectCopilotModel(models, model, effort);
  if (selected.adjusted) throw new Error('推理强度已失效，请重新选择后提交。');
  return Object.freeze({ model, effort: effort || null, catalogRevision });
}
