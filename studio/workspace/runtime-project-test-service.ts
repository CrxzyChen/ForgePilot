import type { NativeUiCompilerBackendV2 } from '../compiler/native-ui-backend-v2.ts';
import { isDeepStrictEqual } from 'node:util';
import { ProjectError } from '../contracts/project.ts';
import { NativeSessionHost } from './session-host-service.ts';
import type { RuntimeTestAssertion } from '../contracts/runtime-test-data.ts';
import { prepareNativeTestAdmission, assertNativeTestAdmissionCurrent, NATIVE_TEST_LIMITS } from './native-test-admission.ts';
export { parseNativeProjectTest, NATIVE_TEST_LIMITS } from './native-test-admission.ts';
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

type Sample = { found: boolean; value?: unknown };
/** Cold, bounded authoring operation. Owns an independent world, never the preview. */
export async function runNativeProjectTest(
  root: string,
  executable: string,
  file: string,
  signal: AbortSignal,
  compilerBackend?: NativeUiCompilerBackendV2,
  prepared?: ReturnType<typeof prepareNativeTestAdmission>,
) {
  const admission = prepared ?? prepareNativeTestAdmission(root, file);
  const { definition, sourceSha256 } = admission;
  const wanted = new Map<number, Map<string, RuntimeTestAssertion['target']>>();
  const key = (target: RuntimeTestAssertion['target']) =>
    JSON.stringify(target);
  for (const a of definition.assertions)
    for (const tick of [a.tick, a.compareTick]) {
      if (tick === undefined) continue;
      const targets = wanted.get(tick) ?? new Map();
      targets.set(key(a.target), a.target);
      wanted.set(tick, targets);
    }
  const observations: Array<{
    tick: number;
    session: string;
    revision: string;
    target: RuntimeTestAssertion['target'];
    sample: Sample;
  }> = [];
  const samples = new Map<string, Sample>();
  let bytes = 0;
  const diagnostics: Array<{
    code: string;
    severity: 'error';
    message: string;
    file: string;
    tick: number;
    systemId?: string;
  }> = [];
  const host = await NativeSessionHost.open(root, executable, {
    compilerBackend,
    scene: definition.scene,
    seed: definition.seed,
    render: false,
    componentObservation: inspectGameRuntimeSelection(root).version === 'game-project/10'
      ? 'presentation-audio2-components/1' : 'presentation-components/4',
    signal,
  });
  const cancel = () => {
    void host.close();
  };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    signal.throwIfAborted();
    const opened = await host.observeNative([]);
    const initial = {
      session: opened.session,
      revision: opened.revision,
      tick: opened.tick,
    };
    let identity = initial;
    const capture = async () => {
      for (const [targetKey, target] of wanted.get(host.tick) ?? []) {
        signal.throwIfAborted();
        let sample: Sample;
        if (target.componentId) {
          const observation = await host.observeNative(
            [{ object: target.objectId, component: target.componentId }],
            identity,
          );
          let value = observation.components[0]!.component?.value;
          for (const field of target.field?.split('.') ?? [])
            value =
              record(value) && Object.hasOwn(value, field)
                ? value[field]
                : undefined;
          sample = {
            found: value !== undefined,
            ...(value !== undefined ? { value } : {}),
          };
        } else {
          const observation = await host.observeObjectsNative(
            [target.objectId],
            identity,
          );
          sample = { found: observation.objects[0]!.exists };
        }
        const row = {
          tick: host.tick,
          session: identity.session,
          revision: identity.revision,
          target,
          sample,
        };
        bytes += Buffer.byteLength(JSON.stringify(row));
        if (bytes > NATIVE_TEST_LIMITS.observationBytes)
          throw new ProjectError(
            'NATIVE_TEST_OBSERVATION_LIMIT',
            'Selected assertion observations exceed 8 MiB.',
          );
        observations.push(row);
        samples.set(`${host.tick}:${targetKey}`, sample);
      }
    };
    await capture();
    for (let tick = 0; tick < definition.ticks; tick++) {
      signal.throwIfAborted();
      const frames = definition.inputs
        .filter((i) => i.tick === tick)
        .map(({ tick: _tick, ...input }) => input);
      const receipt = await host.advanceSummary(
        [frames],
        undefined,
        host.persistenceEnabled ? 'yield/1' : undefined,
      );
      if (
        receipt.failure ||
        receipt.persistence_yield ||
        receipt.next_tick !== tick + 1
      ) {
        diagnostics.push({
          code: receipt.failure?.code ?? 'NATIVE_TEST_BOUNDARY_UNSUPPORTED',
          severity: 'error',
          message:
            receipt.failure?.detail ??
            'Test v1 requires ordered Ticks in one world; persistence/scene transitions require a lifecycle test.',
          file: receipt.failure?.source ?? file,
          ...(receipt.failure?.system
            ? { systemId: receipt.failure.system }
            : {}),
          tick: host.tick,
        });
        break;
      }
      identity = {
        session: receipt.session,
        revision: receipt.revision,
        tick: receipt.next_tick,
      };
      await capture();
    }
    const assertions = definition.assertions.map((a) => {
      const actual = samples.get(`${a.tick}:${key(a.target)}`);
      const comparison =
        a.compareTick === undefined
          ? undefined
          : samples.get(`${a.compareTick}:${key(a.target)}`);
      const expected =
        a.compareTick === undefined ? a.expected : comparison?.value;
      let passed = false;
      const available =
        !!actual && (a.compareTick === undefined || !!comparison?.found);
      if (available)
        switch (a.operator) {
          case 'exists':
            passed = actual.found;
            break;
          case 'absent':
            passed = !actual.found;
            break;
          case 'equals':
            passed = actual.found && isDeepStrictEqual(actual.value, expected);
            break;
          case 'notEquals':
            passed = actual.found && !isDeepStrictEqual(actual.value, expected);
            break;
          case 'lessThan':
            passed =
              actual.found &&
              typeof actual.value === 'number' &&
              typeof expected === 'number' &&
              actual.value < expected;
            break;
          case 'greaterThan':
            passed =
              actual.found &&
              typeof actual.value === 'number' &&
              typeof expected === 'number' &&
              actual.value > expected;
            break;
        }
      if (!passed)
        diagnostics.push({
          code: available
            ? 'TEST_ASSERTION_FAILED'
            : 'TEST_ASSERTION_UNAVAILABLE',
          severity: 'error',
          message: `Assertion ${a.id} ${available ? 'failed' : 'was not evaluated at its required Tick'}.`,
          file,
          tick: a.tick,
        });
      return {
        ...a,
        status: passed ? 'passed' : available ? 'failed' : 'unavailable',
      };
    });
    signal.throwIfAborted();
    assertNativeTestAdmissionCurrent(admission);
    return {
      version: 'native-project-test-result/1',
      backend: 'native',
      status: diagnostics.length ? 'failed' : 'completed',
      testFile: file,
      sourceSha256,
      seed: definition.seed,
      tick: host.tick,
      activeScene: host.scenePath,
      executionRevision: initial.revision,
      sessionId: initial.session,
      stateHash: null,
      assertions,
      observations,
      diagnostics,
      limits: NATIVE_TEST_LIMITS,
    };
  } finally {
    signal.removeEventListener('abort', cancel);
    await host.close();
  }
}
import { inspectGameRuntimeSelection } from '../capabilities/runtime-support.ts';
