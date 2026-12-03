import { isDeepStrictEqual } from 'node:util';
import type { Model } from '../../generated/codex-app-server/v2/Model.ts';
import type { ModelListParams } from '../../generated/codex-app-server/v2/ModelListParams.ts';
import type { ModelListResponse } from '../../generated/codex-app-server/v2/ModelListResponse.ts';

const token = (value: unknown, maximum: number) =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length <= maximum &&
  value.trim() === value &&
  !Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127;
  });
const text = (value: unknown, maximum: number) =>
  typeof value === 'string' && value.length <= maximum;

/** Validate picker-consumed fields; preserve bounded, newer metadata verbatim. */
function validatePickerFields(value: Model): void {
  const efforts = value?.supportedReasoningEfforts;
  if (
    !value ||
    !token(value.id, 256) ||
    !token(value.model, 256) ||
    !token(value.displayName, 512) ||
    !text(value.description, 16384) ||
    typeof value.hidden !== 'boolean' ||
    typeof value.isDefault !== 'boolean' ||
    !token(value.defaultReasoningEffort, 64) ||
    !Array.isArray(efforts) ||
    efforts.length > 32 ||
    efforts.some(
      (effort) =>
        !effort ||
        !token(effort.reasoningEffort, 64) ||
        !text(effort.description, 4096),
    ) ||
    new Set(efforts.map((effort) => effort.reasoningEffort)).size !==
      efforts.length
  )
    throw new Error('CODEX_MODEL_CATALOG_INVALID_MODEL');
  // Absence is preserved, not converted to an explicit claim from the server.
  // Consumers may apply the documented legacy text/image compatibility rule.
  const modalities = value.inputModalities;
  if (
    modalities !== undefined &&
    (!Array.isArray(modalities) ||
      modalities.length > 32 ||
      modalities.some((modality) => !token(modality, 64)) ||
      new Set(modalities).size !== modalities.length)
  )
    throw new Error('CODEX_MODEL_CATALOG_INVALID_MODALITIES');
}

/** No partial catalog escapes on a failed, looping or oversized pagination. */
export async function readCompleteCodexModels(
  readPage: (params: ModelListParams) => Promise<ModelListResponse>,
  limits = { pages: 20, entries: 2000, timeoutMs: 30_000 },
): Promise<ModelListResponse> {
  const models = new Map<string, Model>();
  const modelOwners = new Map<string, string>();
  const cursors = new Set<string>();
  let cursor: string | undefined;
  let count = 0;
  let bytes = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error('CODEX_MODEL_CATALOG_TIMEOUT')),
      limits.timeoutMs,
    );
  });
  try {
    for (let page = 0; page < limits.pages; page++) {
      const response = await Promise.race([
        readPage({
          includeHidden: true,
          limit: 100,
          ...(cursor ? { cursor } : {}),
        }),
        timeout,
      ]);
      if (
        !response ||
        !Array.isArray(response.data) ||
        (response.nextCursor !== null &&
          (typeof response.nextCursor !== 'string' ||
            !response.nextCursor ||
            response.nextCursor.length > 4096))
      )
        throw new Error('CODEX_MODEL_CATALOG_INVALID_PAGE');
      count += response.data.length;
      if (count > limits.entries)
        throw new Error('CODEX_MODEL_CATALOG_ENTRY_LIMIT');
      for (const item of response.data) {
        validatePickerFields(item);
        const itemBytes = Buffer.byteLength(JSON.stringify(item), 'utf8');
        bytes += itemBytes;
        if (itemBytes > 64 * 1024 || bytes > 8 * 1024 * 1024)
          throw new Error('CODEX_MODEL_CATALOG_METADATA_LIMIT');
        const existing = models.get(item.id);
        if (existing && !isDeepStrictEqual(existing, item))
          throw new Error('CODEX_MODEL_CATALOG_CONFLICTING_DUPLICATE');
        const owner = modelOwners.get(item.model);
        if (owner && owner !== item.id)
          throw new Error('CODEX_MODEL_CATALOG_AMBIGUOUS_MODEL');
        modelOwners.set(item.model, item.id);
        models.set(item.id, structuredClone(item));
      }
      if (response.nextCursor === null)
        return { data: [...models.values()], nextCursor: null };
      if (cursors.has(response.nextCursor))
        throw new Error('CODEX_MODEL_CATALOG_CURSOR_LOOP');
      cursors.add(response.nextCursor);
      cursor = response.nextCursor;
    }
    throw new Error('CODEX_MODEL_CATALOG_PAGE_LIMIT');
  } finally {
    clearTimeout(timer);
  }
}
