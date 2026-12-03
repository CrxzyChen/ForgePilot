import { deferredSchemaValidator } from '../resource-validation/deferred-schema-validator.ts';
import { readFileSync, statSync } from 'node:fs';
import Ajv from 'ajv';
import schema from '../../schemas/native-project-replay.schema.json' with { type: 'json' };
import { ProjectError } from '../contracts/project.ts';
import { assertJsonReturnBudget } from '../contracts/json-return-budget.ts';
import type { NativeInput } from '../contracts/session-data.ts';
import type { NativeUiCompilerBackendV2 } from '../compiler/native-ui-backend-v2.ts';
import { prepareNativeSessionDefinition } from '../compiler/native-project-loader.ts';
import { resolveWorkspacePath } from '../compiler/project-path.ts';
import { readNativeInputLog } from '../runtime-host/native-input-recording.ts';

export const NATIVE_REPLAY_LIMITS = Object.freeze({
  sourceBytes: 4 * 1024 * 1024,
  ticks: 3600,
  inputs: 4096,
  inputsPerTick: 256,
  reportBytes: 1024 * 1024,
});
type Definition = {
  version: 'native-project-replay/1';
  scene?: string;
  seed: number;
  ticks: number;
  inputs: Array<NativeInput & { tick: number }>;
  expectedHashes?: string[];
};
const validate = deferredSchemaValidator(() => new Ajv({ strict: false, allErrors: true }).compile(schema));
function reject(message: string, details?: unknown): never {
  const code = 'NATIVE_REPLAY_DEFINITION_INVALID';
  // Admit before detaching the validator's aggregate. Invalid input still
  // rejects; omitted diagnostics are explicit and never presented as complete.
  assertJsonReturnBudget(
    { ok: false, code, message, details },
    NATIVE_REPLAY_LIMITS.reportBytes,
    {
      exceeded: () => new ProjectError(
        code,
        'Replay definition is invalid; diagnostic details exceed 1 MiB. Narrow the source to inspect its errors.',
        { diagnosticsStatus: 'OMITTED_OVER_BUDGET', maxErrorBytes: NATIVE_REPLAY_LIMITS.reportBytes },
      ),
      invalid: () => new ProjectError(
        code,
        'Replay definition is invalid; diagnostic details are not plain JSON.',
        { diagnosticsStatus: 'OMITTED_INVALID', maxErrorBytes: NATIVE_REPLAY_LIMITS.reportBytes },
      ),
    },
  );
  throw new ProjectError(code, message, structuredClone(details));
}
export function parseNativeProjectReplay(value: unknown): Definition {
  if (!validate.validate(value))
    reject(
      'Expected bounded native-project-replay/1; legacy replay definitions require explicit migration.',
      { errors: validate.validate.errors },
    );
  const definition = value as Definition;
  const perTick = new Map<number, number>();
  for (const input of definition.inputs) {
    const numbers = Array.isArray(input.value) ? input.value : [input.value];
    if (
      input.tick >= definition.ticks ||
      numbers.some(
        (n) =>
          typeof n === 'number' &&
          (!Number.isFinite(n) ||
            (Number.isInteger(n) && !Number.isSafeInteger(n))),
      )
    )
      reject('Invalid input Tick or numeric value.');
    const count = (perTick.get(input.tick) ?? 0) + 1;
    if (count > NATIVE_REPLAY_LIMITS.inputsPerTick)
      reject('Too many inputs at one Tick.');
    perTick.set(input.tick, count);
  }
  if (
    definition.expectedHashes &&
    definition.expectedHashes.length !== definition.ticks
  )
    reject('Expected hashes must cover every committed Tick.');
  return structuredClone(definition);
}
export function prepareNativeReplayAdmission(
  root: string, file: string, compilerBackend?: NativeUiCompilerBackendV2,
) {
  const inputLog = file.startsWith('native-input-log:')
    ? readNativeInputLog(root, file)
    : undefined;
  if (!inputLog && !/^replays\/.+\.input\.json$/u.test(file))
    reject('Select replays/*.input.json or an exported native input log.');
  const path = inputLog?.path ?? resolveWorkspacePath(root, file);
  if (
    !statSync(path).isFile() ||
    statSync(path).size > NATIVE_REPLAY_LIMITS.sourceBytes
  )
    reject('Replay source exceeds 4 MiB.');
  const source = inputLog?.bytes ?? readFileSync(path);
  if (source.length > NATIVE_REPLAY_LIMITS.sourceBytes)
    reject('Replay source exceeds 4 MiB.');
  let parsed: unknown;
  try {
    parsed = inputLog?.log.recipe ?? JSON.parse(source.toString('utf8'));
  } catch {
    reject('Replay source must be JSON.', { path: file });
  }
  const definition = parseNativeProjectReplay(parsed);
  // Replay only reads this internal definition. Share the session owner's bounded,
  // immutable cache, whose hits revalidate dependency contents and backend identity.
  const project = prepareNativeSessionDefinition(
    root,
    undefined,
    undefined,
    compilerBackend,
  );
  if (project.command.persistence !== undefined)
    throw new ProjectError(
      'NATIVE_REPLAY_PERSISTENCE_UNAVAILABLE',
      'Replay v1 does not perform persistence or external I/O.',
      { path: file },
    );
  const frames: NativeInput[][] = Array.from(
    { length: definition.ticks },
    () => [],
  );
  for (const { tick, ...input } of definition.inputs) {
    const type = project.command.input_actions[input.action];
    if (
      !type ||
      (type === 'boolean'
        ? typeof input.value !== 'boolean'
        : type === 'number'
          ? typeof input.value !== 'number'
          : !Array.isArray(input.value) ||
            input.value.length !== (type === 'vec2' ? 2 : 3))
    )
      reject(
        'Input action/value is not declared by the selected native project.',
        { path: file, tick, action: input.action },
      );
    frames[tick]!.push(input);
  }
  return { inputLog, path, source, definition, project, frames };
}

/** Recheck exactly the existing recipe/compiled-project conflict scope. */
export function assertNativeReplayAdmissionCurrent(
  root: string, file: string, admission: ReturnType<typeof prepareNativeReplayAdmission>,
  compilerBackend?: NativeUiCompilerBackendV2,
) {
  const { inputLog, source, path, project } = admission;
  if (inputLog) readNativeInputLog(root, file);
  if (
    !source.equals(readFileSync(path)) ||
    prepareNativeSessionDefinition(root, undefined, undefined, compilerBackend).command
      .project_revision !== project.command.project_revision
  )
    throw new ProjectError(
      'NATIVE_REPLAY_SOURCE_CHANGED',
      'Replay or selected project source changed during execution.',
      { path: file },
    );
}
