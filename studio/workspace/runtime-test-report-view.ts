import { ProjectError } from '../contracts/project.ts';
import { assertJsonReturnBudget } from '../contracts/json-return-budget.ts';

const collections = [
  'snapshots',
  'timeline',
  'systemTrace',
  'diagnostics',
  'watches',
  'audioEvents',
  'physicsEvents',
  'saveRequests',
  'assertions',
  'observations',
] as const;
const defaultMaxBytes = 2 * 1024 * 1024;
export const TEST_REPORT_VIEW_PROPERTIES = {
  section: { type: 'string', enum: ['auto', 'summary', 'all', ...collections] },
  offset: { type: 'integer', minimum: 0 },
  limit: { type: 'integer', minimum: 1, maximum: 100 },
  tick: { type: 'integer', minimum: 0 },
  objectId: { type: 'string', minLength: 1 },
};
type RecordValue = Record<string, unknown>;
const record = (value: unknown): RecordValue =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as RecordValue)
    : {};

/** Bound the tool reply, not the durable evidence. Never reruns or rewrites the test. */
export function testReportView(
  report: unknown,
  query: RecordValue = {},
  sourceBytes?: number,
  maxBytes = defaultMaxBytes,
): unknown {
  const admit = <T>(value: T): T => {
    assertJsonReturnBudget(value, maxBytes, {
      exceeded: () => new ProjectError(
        'TEST_RESULT_RESPONSE_LIMIT',
        `Report view exceeds ${maxBytes / 1024 / 1024} MiB; use a smaller page or inspect the durable local report.`,
        { maxReturnedBytes: maxBytes },
      ),
      invalid: () => new ProjectError('TEST_RESULT_RESPONSE_INVALID', 'Report view must contain plain JSON data.'),
    });
    return value;
  };
  const document = record(report),
    result = record(document.result);
  const section = query.section ?? 'auto';
  if (typeof section !== 'string')
    throw new ProjectError(
      'TEST_RESULT_QUERY_INVALID',
      'Section must be a string.',
    );
  const offset = query.offset ?? 0,
    limit = query.limit ?? 20;
  if (
    !['auto', 'summary', 'all', ...collections].includes(section) ||
    !Number.isSafeInteger(offset) ||
    Number(offset) < 0 ||
    !Number.isSafeInteger(limit) ||
    Number(limit) < 1 ||
    Number(limit) > 100 ||
    (query.tick !== undefined &&
      (!Number.isSafeInteger(query.tick) || Number(query.tick) < 0)) ||
    (query.objectId !== undefined &&
      (typeof query.objectId !== 'string' || !query.objectId))
  )
    throw new ProjectError(
      'TEST_RESULT_QUERY_INVALID',
      'Invalid bounded test evidence query.',
    );
  if (
    ['auto', 'all', 'summary'].includes(section) &&
    ['offset', 'limit', 'tick', 'objectId'].some(
      (key) => query[key] !== undefined,
    )
  )
    throw new ProjectError(
      'TEST_RESULT_QUERY_INVALID',
      'Choose a collection section before paging or filtering.',
    );
  if (section === 'all' || section === 'auto') {
    if (
      (sourceBytes === undefined || sourceBytes <= maxBytes) &&
      Buffer.byteLength(JSON.stringify(report)) <= maxBytes
    )
      return admit(report);
    if (section === 'all')
      throw new ProjectError(
        'TEST_RESULT_RESPONSE_LIMIT',
        `Report exceeds ${maxBytes / 1024 / 1024} MiB; use summary or a paged section.`,
      );
  }
  const identity = { testRunId: document.testRunId, path: document.path };
  const counts = Object.fromEntries(
    collections.map((key) => [
      key,
      Array.isArray(result[key]) ? result[key].length : 0,
    ]),
  );
  if (section === 'summary' || section === 'auto')
    return admit({
      ...identity,
      view: 'summary',
      paged: true,
      result: {
        status: result.status,
        tick: result.tick,
        stateHash: result.stateHash,
        ...(result.version === 'native-project-test-result/1'
          ? {
              version: result.version,
              backend: result.backend,
              sessionId: result.sessionId,
              executionRevision: result.executionRevision,
              sourceSha256: result.sourceSha256,
            }
          : {}),
        counts,
        diagnostics: (Array.isArray(result.diagnostics)
          ? result.diagnostics
          : []
        )
          .slice(0, 20)
          .map((value) => {
            const diagnostic = record(value);
            return {
              code: (typeof diagnostic.code === 'string'
                ? diagnostic.code
                : ''
              ).slice(0, 200),
              severity: diagnostic.severity,
              tick: diagnostic.tick,
              message: (typeof diagnostic.message === 'string'
                ? diagnostic.message
                : ''
              ).slice(0, 2000),
              file: (typeof diagnostic.file === 'string'
                ? diagnostic.file
                : ''
              ).slice(0, 1024),
              line: diagnostic.line,
            };
          }),
      },
      detail: {
        tool: 'test.result',
        arguments: {
          id: document.testRunId,
          section: 'diagnostics',
          offset: 0,
          limit: 20,
        },
      },
    });
  let values = (
    Array.isArray(result[section]) ? result[section] : []
  ) as unknown[];
  if (query.tick !== undefined)
    values = values.filter((value) => record(value).tick === query.tick);
  if (query.objectId !== undefined) {
    if (section === 'snapshots')
      values = values.map((value) => {
        const snapshot = record(value),
          scene = record(snapshot.scene);
        return {
          ...snapshot,
          scene: {
            ...scene,
            objects: (Array.isArray(scene.objects) ? scene.objects : []).filter(
              (object) => record(object).id === query.objectId,
            ),
          },
        };
      });
    else
      values = values.filter(
        (value) =>
          (section === 'assertions' || section === 'observations'
            ? record(record(value).target).objectId
            : record(value).objectId) === query.objectId,
      );
  }
  const items: unknown[] = [];
  let bytes = 4096;
  for (
    let index = Number(offset);
    index < Math.min(values.length, Number(offset) + Number(limit));
    index++
  ) {
    const size = Buffer.byteLength(JSON.stringify(values[index]));
    if (bytes + size > maxBytes) {
      if (!items.length)
        throw new ProjectError(
          'TEST_RESULT_ITEM_LIMIT',
          `One item exceeds ${maxBytes / 1024 / 1024} MiB; narrow snapshots with objectId or inspect the durable local report.`,
          { section, offset: index },
        );
      break;
    }
    items.push(values[index]);
    bytes += size;
  }
  return admit({
    ...identity,
    view: section,
    offset,
    total: values.length,
    nextOffset:
      Number(offset) + items.length < values.length
        ? Number(offset) + items.length
        : null,
    items,
  });
}
