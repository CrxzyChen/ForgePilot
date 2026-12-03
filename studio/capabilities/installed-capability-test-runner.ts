import { createInstalledTestScratch } from './installed-test-scratch.ts';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { ProjectError } from '../contracts/project.ts';
import { NativeSessionHost } from '../workspace/session-host-service.ts';
import { NATIVE_COMPONENT_TEST, NATIVE_SDK_TEST, NATIVE_ADMISSION_TEST } from './installed-capability-test-catalog.ts';
import { runInstalledSdkContractTest } from './installed-sdk-test-host.ts';
import { installedComponentTestFixture } from './installed-component-test-fixture.ts';
import { runInstalledAuthoringTest } from './installed-authoring-test-host.ts';
import { NATIVE_HIERARCHY_TEST, NATIVE_3D_TEST, NATIVE_PREFAB_TEST, NATIVE_UI_TEST, NATIVE_ANIMATION_TEST, NATIVE_CAPABILITY_LIFECYCLE_TEST } from './installed-authoring-test-protocol.ts';

const hash = (bytes: string | Buffer) =>
  createHash('sha256').update(bytes).digest('hex');

/** Trusted host selects the executable; callers may choose only a compiled recipe ID. */
export async function runInstalledCapabilityTest(
  id: string,
  executable: string,
  signal: AbortSignal,
) {
  if (
    id === NATIVE_HIERARCHY_TEST ||
    id === NATIVE_3D_TEST ||
    id === NATIVE_PREFAB_TEST ||
    id === NATIVE_UI_TEST ||
    id === NATIVE_ANIMATION_TEST ||
    id === NATIVE_CAPABILITY_LIFECYCLE_TEST
  ) {
    try {
      return await runInstalledAuthoringTest(id, signal);
    } catch (error) {
      signal.throwIfAborted();
      return {
        version: 'installed-authoring-test-result/1',
        recipe: id,
        backend: 'game-runtime',
        status: 'failed',
        qualification: 'NOT_EVALUATED',
        diagnostics: [
          {
            code: 'AUTHORING_TEST_FAILED',
            severity: 'error',
            message: error instanceof Error ? error.message : String(error),
          },
        ],
      };
    }
  }
  if (id === NATIVE_SDK_TEST || id === NATIVE_ADMISSION_TEST)
    return runInstalledSdkContractTest(signal, id);
  if (id !== NATIVE_COMPONENT_TEST)
    throw new ProjectError(
      'CAPABILITY_TEST_UNKNOWN',
      'No installed implementation for this recipe ID.',
    );
  signal.throwIfAborted();
  const canonicalExecutable = realpathSync(executable);
  const executableSha256 = hash(readFileSync(canonicalExecutable));
  const scratch = createInstalledTestScratch();
  const root = scratch.root;
  const fixture = installedComponentTestFixture();
  const fixtureHashes = Object.fromEntries(
    Object.entries(fixture).map(([p, bytes]) => [p, hash(bytes)]),
  );
  const runs: Array<Record<string, unknown>> = [];
  const diagnostics: Array<{
    code: string;
    severity: 'error';
    message: string;
  }> = [];
  const check = (condition: boolean, message: string) => {
    if (!condition)
      throw new ProjectError('CAPABILITY_TEST_ASSERTION_FAILED', message);
  };
  let reference: unknown;
  try {
    for (const [path, bytes] of Object.entries(fixture)) {
      const file = join(root, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, bytes, { flag: 'wx' });
    }
    for (let repetition = 0; repetition < 2; repetition++) {
      signal.throwIfAborted();
      const host = await NativeSessionHost.open(root, canonicalExecutable, {
        observeSdkAccess: true,
        signal,
      });
      const cancel = () => {
        void host.close();
      };
      signal.addEventListener('abort', cancel, { once: true });
      try {
        signal.throwIfAborted();
        const identity = await host.observeNative([]);
        const initial = await host.checkpoint();
        const receipt = await host.advanceSummary([[], []]);
        check(
          !receipt.failure && receipt.next_tick === 2,
          'Two native Ticks must commit.',
        );
        check(
          isDeepStrictEqual(receipt.sdk_access_work, {
            version: 'native-sdk-access-counters/1',
            read_field: 12,
            write_field: 6,
            read_batch: 2,
            write_batch: 2,
            read_view: 0,
            view_read: 0,
            overflowed: false,
          }),
          'Observed SDK entry counts differ from the fixed recipe.',
        );
        const state = await host.observeNative([
          { object: 'fixture:actor', component: 'instance:state' },
          { object: 'fixture:guard', component: 'instance:state' },
        ]);
        check(
          isDeepStrictEqual(
            state.components.map((r) => r.component?.value),
            [{ value: 4 }, { value: 41 }],
          ),
          'Actor or protected component state differs.',
        );
        const completed = await host.checkpoint();
        if (repetition === 0) reference = completed;
        else
          check(
            isDeepStrictEqual(completed, reference),
            'Independent native process checkpoint differs.',
          );
        await host.restore(initial);
        const restored = await host.observeNative([]);
        check(
          restored.session !== identity.session && restored.tick === 0,
          'Restore must create a new world at Tick zero.',
        );
        await host.advanceSummary([[]]);
        const resumed = await host.advanceSummary([[]]);
        check(
          !resumed.failure &&
            isDeepStrictEqual(await host.checkpoint(), completed),
          'Restored single-Tick batches differ from the initial run.',
        );
        check(
          isDeepStrictEqual(resumed.sdk_access_work, receipt.sdk_access_work),
          'Restored world counters must reset, then count the same calls.',
        );
        runs.push({
          repetition,
          pid: host.pid,
          initial: identity,
          restored,
          receipt,
          resumed,
          state,
          checkpointSha256: hash(JSON.stringify(completed)),
        });
      } finally {
        signal.removeEventListener('abort', cancel);
        await host.close();
      }
    }
    signal.throwIfAborted();
    check(
      hash(readFileSync(canonicalExecutable)) === executableSha256 &&
        realpathSync(executable) === canonicalExecutable,
      'Runtime executable changed during the recipe.',
    );
    for (const [path, expected] of Object.entries(fixtureHashes))
      check(
        hash(readFileSync(join(root, path))) === expected,
        'Fixture source changed during the recipe.',
      );
  } catch (error) {
    if (signal.aborted) throw error;
    diagnostics.push({
      code:
        error instanceof ProjectError ? error.code : 'CAPABILITY_TEST_FAILED',
      severity: 'error',
      message: error instanceof Error ? error.message : String(error),
    });
  } finally {
    scratch.remove();
  }
  return {
    version: 'installed-capability-test-result/1',
    recipe: id,
    backend: 'game-runtime',
    status: diagnostics.length ? 'failed' : 'completed',
    qualification: 'NOT_EVALUATED',
    inputCoverage: 'FIXTURE_AND_NATIVE_EXECUTABLE',
    executable: canonicalExecutable,
    executableSha256,
    fixtureHashes,
    fixtureSha256: hash(JSON.stringify(fixtureHashes)),
    runs,
    diagnostics,
  };
}
