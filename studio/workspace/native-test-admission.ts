import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { ProjectError } from '../contracts/project.ts';
import { resolveWorkspacePath } from '../compiler/project-path.ts';
import type { NativeInput } from '../contracts/session-data.ts';
import { parseRuntimeAssertions } from './runtime-test-assertions.ts';
import type { RuntimeTestAssertion } from '../contracts/runtime-test-data.ts';
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
function reject(message: string): never {
  throw new ProjectError('NATIVE_TEST_DEFINITION_INVALID', message);
}
export const NATIVE_TEST_LIMITS = Object.freeze({
  ticks: 3600,
  assertions: 1000,
  inputs: 4096,
  inputsPerTick: 256,
  definitionBytes: 1024 * 1024,
  observationBytes: 8 * 1024 * 1024,
});
type Definition = {
  version: 'native-project-test/1';
  scene?: string;
  ticks: number;
  seed: number;
  assertions: RuntimeTestAssertion[];
  inputs: Array<NativeInput & { tick: number }>;
};
/** A separate version avoids silently interpreting legacy replay/command semantics. */
export function parseNativeProjectTest(value: unknown): Definition {
  if (!record(value) || value.version !== 'native-project-test/1')
    reject(
      'Expected native-project-test/1. Legacy test definitions require explicit migration.',
    );
  if (
    Object.keys(value).some(
      (k) =>
        ![
          'version',
          'scene',
          'ticks',
          'seed',
          'assertions',
          'inputs',
          'documentation',
        ].includes(k),
    )
  )
    reject(
      'Unknown test field; unsupported commands, hash assertions or replay files must not be silently ignored.',
    );
  if (
    !Number.isSafeInteger(value.ticks) ||
    Number(value.ticks) < 1 ||
    Number(value.ticks) > NATIVE_TEST_LIMITS.ticks ||
    !Number.isSafeInteger(value.seed) ||
    Number(value.seed) < 0 ||
    Number(value.seed) > 0xffffffff ||
    (value.scene !== undefined &&
      (typeof value.scene !== 'string' || !value.scene)) ||
    (value.documentation !== undefined &&
      typeof value.documentation !== 'string')
  )
    reject('Expected ticks 1..3600, uint32 seed and an optional scene path.');
  const assertions = parseRuntimeAssertions(value.assertions);
  if (!assertions.length)
    reject('At least one executable assertion is required.');
  for (const a of assertions) {
    if (
      a.tick > Number(value.ticks) ||
      (a.compareTick !== undefined && a.compareTick > Number(value.ticks))
    )
      reject('Assertion Tick is outside the test run.');
    if (
      a.operator === 'fitsUiContent' ||
      (!a.target.componentId &&
        (a.target.field !== undefined ||
          !['exists', 'absent'].includes(a.operator)))
    )
      reject(
        'Version 1 supports component values/fields and object existence; UI geometry requires its own consumer test.',
      );
  }
  const inputs = value.inputs ?? [];
  if (!Array.isArray(inputs) || inputs.length > NATIVE_TEST_LIMITS.inputs)
    reject('Too many semantic inputs.');
  const perTick = new Map<number, number>();
  for (const input of inputs) {
    if (
      !record(input) ||
      Object.keys(input).sort().join(',') !== 'action,phase,tick,value' ||
      !Number.isSafeInteger(input.tick) ||
      Number(input.tick) < 0 ||
      Number(input.tick) >= Number(value.ticks) ||
      typeof input.action !== 'string' ||
      input.action.length > 256 ||
      !/^[a-z0-9_./-]+:[a-z0-9_:./-]+$/iu.test(input.action) ||
      !['pressed', 'released', 'value'].includes(String(input.phase))
    )
      reject('Invalid semantic input.');
    const scalar = (v: unknown) =>
      typeof v === 'number' &&
      Number.isFinite(v) &&
      (!Number.isInteger(v) || Number.isSafeInteger(v));
    if (
      !(
        typeof input.value === 'boolean' ||
        scalar(input.value) ||
        (Array.isArray(input.value) &&
          [2, 3].includes(input.value.length) &&
          input.value.every(scalar))
      )
    )
      reject('Invalid input value.');
    const n = (perTick.get(Number(input.tick)) ?? 0) + 1;
    if (n > NATIVE_TEST_LIMITS.inputsPerTick)
      reject('Too many inputs at one Tick.');
    perTick.set(Number(input.tick), n);
  }
  return {
    version: 'native-project-test/1',
    scene: value.scene as string | undefined,
    ticks: Number(value.ticks),
    seed: Number(value.seed),
    assertions,
    inputs: inputs as Definition['inputs'],
  };
}

export function prepareNativeTestAdmission(root: string, file: string) {
  if (!/^tests\/.+\.test\.json$/u.test(file))
    reject('Select a tests/*.test.json file.');
  const path = resolveWorkspacePath(root, file);
  if (statSync(path).size > NATIVE_TEST_LIMITS.definitionBytes)
    reject('Test definition exceeds 1 MiB.');
  const source = readFileSync(path);
  if (source.length > NATIVE_TEST_LIMITS.definitionBytes)
    reject('Test definition exceeds 1 MiB.');
  const definition = parseNativeProjectTest(
    JSON.parse(source.toString('utf8')),
  );
  const sourceSha256 = createHash('sha256').update(source).digest('hex');
  return { path, source, definition, sourceSha256 };
}

export function assertNativeTestAdmissionCurrent(admission: ReturnType<typeof prepareNativeTestAdmission>) {
  if (!admission.source.equals(readFileSync(admission.path)))
    throw new ProjectError(
      'NATIVE_TEST_SOURCE_CHANGED',
      'Test definition changed during execution.',
    );
}
