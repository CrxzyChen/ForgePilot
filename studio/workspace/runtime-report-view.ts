import { createHash } from 'node:crypto';
import { ProjectError } from '../contracts/project.ts';
import { assertJsonReturnBudget } from '../contracts/json-return-budget.ts';
import { validNativeSdkAccessDiagnostic } from '../runtime-host/native-sdk-access-work.ts';
import { validNativeSdkSpatialDiagnostic } from '../runtime-host/native-sdk-spatial-work.ts';
import { validNativeWorldWorkDiagnostic } from '../runtime-host/native-world-work.ts';
import { validNativeSpatialWorkDiagnostic } from '../runtime-host/native-spatial-work.ts';
import {
  readRuntimeSnapshots,
  validateRuntimeSnapshotPages,
} from '../runtime-host/runtime-snapshot-pages.ts';
import { type RuntimeSnapshotPages } from '../contracts/runtime-test-data.ts';
import {
  testReportView,
  TEST_REPORT_VIEW_PROPERTIES,
} from './runtime-test-report-view.ts';

export const RUNTIME_TRACE_VIEW_PROPERTIES = {
  ...TEST_REPORT_VIEW_PROPERTIES,
  section: { type: 'string', enum: [...TEST_REPORT_VIEW_PROPERTIES.section.enum, 'observation'] },
  expectedTraceId: { type: 'string', minLength: 1 },
};

const TRACE_RETURN_BYTES = 1024 * 1024;
function admitTraceView<T>(value: T): T {
  assertJsonReturnBudget(value, TRACE_RETURN_BYTES, {
    exceeded: () => new ProjectError(
      'RUNTIME_TRACE_RESPONSE_LIMIT',
      'Runtime trace view exceeds 1 MiB; use summary or a smaller page.',
      { maxReturnedBytes: TRACE_RETURN_BYTES },
    ),
    invalid: () => new ProjectError('RUNTIME_TRACE_RESPONSE_INVALID', 'Runtime trace view must contain plain JSON data.'),
  });
  return value;
}

/** Project only the transport reply; never mutate or advance the live simulation. */
export function runtimeReportView(
  report: unknown,
  query: Record<string, unknown> = {},
): unknown {
  if (report === null || report === undefined) {
    if (query.expectedTraceId !== undefined)
      throw new ProjectError(
        'RUNTIME_TRACE_CHANGED',
        'The requested trace is no longer available.',
      );
    return report;
  }
  const encoded = JSON.stringify(report);
  const traceId = `trace:${createHash('sha256').update(encoded).digest('hex')}`;
  if (query.expectedTraceId !== undefined && query.expectedTraceId !== traceId)
    throw new ProjectError(
      'RUNTIME_TRACE_CHANGED',
      'Runtime advanced or changed; read the current summary before paging.',
      { expectedTraceId: query.expectedTraceId, traceId },
    );
  const { expectedTraceId: _expected, ...page } = query;
  const source = report as Record<string, unknown>;
  if (
    source.sdkAccess !== undefined &&
    !validNativeSdkAccessDiagnostic(source.sdkAccess)
  )
    throw new ProjectError(
      'RUNTIME_TRACE_DIAGNOSTIC_INVALID',
      'Invalid SDK access diagnostic.',
    );
  if (
    source.sdkSpatial !== undefined &&
    !validNativeSdkSpatialDiagnostic(source.sdkSpatial)
  )
    throw new ProjectError(
      'RUNTIME_TRACE_DIAGNOSTIC_INVALID',
      'Invalid SDK spatial diagnostic.',
    );
  const archive = source.snapshotPages as RuntimeSnapshotPages | undefined;
  if (
    source.spatialWork !== undefined &&
    !validNativeSpatialWorkDiagnostic(source.spatialWork)
  )
    throw new ProjectError(
      'RUNTIME_TRACE_DIAGNOSTIC_INVALID',
      'Invalid native spatial work diagnostic.',
    );
  if (
    source.worldWork !== undefined &&
    !validNativeWorldWorkDiagnostic(source.worldWork)
  )
    throw new ProjectError(
      'RUNTIME_TRACE_DIAGNOSTIC_INVALID',
      'Invalid native world work diagnostic.',
    );
  const identity = {
    traceId,
    sessionId:
      source.sessionId ??
      (source.renderSnapshot as Record<string, unknown> | undefined)?.sessionId,
    generation:
      source.generation ??
      (source.renderSnapshot as Record<string, unknown> | undefined)?.generation,
  };
  if (page.section === 'observation') {
    if (['offset', 'limit', 'tick', 'objectId'].some(key => page[key] !== undefined))
      throw new ProjectError('RUNTIME_TRACE_QUERY_INVALID',
        'Native observation uses components selection, not collection paging or filters.');
    if (!Object.hasOwn(source, 'observation'))
      throw new ProjectError('RUNTIME_TRACE_OBSERVATION_UNAVAILABLE',
        'This trace does not contain a native component observation.');
    const selected = {
      status: source.status, tick: source.tick, ...identity,
      view: 'observation', paged: false, observation: source.observation,
    };
    admitTraceView(selected);
    return structuredClone(selected);
  }
  let projected: Record<string, unknown>;
  try {
    if (archive) {
      validateRuntimeSnapshotPages(archive);
      // Validate the public query before any decompression.
      testReportView({ result: { snapshots: [] } }, page, 3 * 1024 * 1024, TRACE_RETURN_BYTES);
      if (page.section === 'snapshots') {
        const matches: unknown[] = [];
        const offset = Number(page.offset ?? 0),
          limit = Number(page.limit ?? 20);
        let total = 0;
        for (let first = 0; first < archive.count; first += 100) {
          for (const value of readRuntimeSnapshots(
            archive,
            first,
            Math.min(100, archive.count - first),
          )) {
            if (
              page.tick !== undefined &&
              (value as Record<string, unknown>).tick !== page.tick
            )
              continue;
            if (total >= offset && matches.length < limit) matches.push(value);
            total++;
          }
        }
        const result = testReportView(
          { result: { snapshots: matches } },
          { ...page, offset: 0, tick: undefined },
          undefined,
          TRACE_RETURN_BYTES,
        ) as Record<string, unknown>;
        const count = (result.items as unknown[]).length;
        projected = {
          ...result,
          offset,
          total,
          nextOffset: offset + count < total ? offset + count : null,
        };
      } else {
        projected = testReportView(
          { result: report },
          page,
          Math.max(Buffer.byteLength(encoded), 3 * 1024 * 1024),
          TRACE_RETURN_BYTES,
        ) as Record<string, unknown>;
        if (projected.view === 'summary') {
          const summary = projected.result as Record<string, unknown>;
          (summary.counts as Record<string, unknown>).snapshots = archive.count;
          summary.snapshotStorage = 'lossless-paged';
        }
      }
    } else {
      projected = testReportView(
        { result: report },
        page,
        Buffer.byteLength(encoded),
        TRACE_RETURN_BYTES,
      ) as Record<string, unknown>;
    }
  } catch (error) {
    if (error instanceof ProjectError)
      throw new ProjectError(
        error.code.replace('TEST_RESULT', 'RUNTIME_TRACE'),
        error.message.replaceAll('test', 'runtime'),
        error.details,
      );
    throw error;
  }
  if (!projected.view) {
    try {
      return admitTraceView({ ...source, ...identity });
    } catch (error) {
      // Identity is added after projection. Auto still offers an explicitly
      // labelled summary when only that final addition crosses the budget.
      if ((page.section === undefined || page.section === 'auto') &&
          error instanceof ProjectError && error.code === 'RUNTIME_TRACE_RESPONSE_LIMIT')
        return runtimeReportView(report, { ...query, section: 'summary' });
      throw error;
    }
  }
  if (projected.view === 'summary')
    return admitTraceView({
      ...(projected.result as Record<string, unknown>),
      ...identity,
      view: 'summary',
      paged: true,
      ...(source.sdkAccess === undefined
        ? {}
        : { sdkAccess: structuredClone(source.sdkAccess) }),
      ...(source.sdkSpatial === undefined
        ? {}
        : { sdkSpatial: structuredClone(source.sdkSpatial) }),
      ...(source.worldWork === undefined
        ? {}
        : { worldWork: structuredClone(source.worldWork) }),
      ...(source.spatialWork === undefined
        ? {}
        : { spatialWork: structuredClone(source.spatialWork) }),
      detail: {
        tool: 'runtime.read_trace',
        arguments: {
          expectedTraceId: traceId,
          section: 'diagnostics',
          limit: 20,
        },
      },
    });
  const { testRunId: _testRun, path: _path, ...contents } = projected;
  return admitTraceView({ ...contents, ...identity });
}
