import type { ChangeSetProposalInput } from '../../contracts/commands/changesets.ts';
import { ProjectError } from '../../contracts/project.ts';
import { changeSetCapacity, type ChangeSetCapacity } from '../../contracts/changeset-capacity.ts';
import { AUTHORING_DATA_SNAPSHOT_BUDGET } from './authoring-data-snapshot.ts';

export const CHANGESET_ADMISSION_BUDGET = Object.freeze({
  operations: 16,
  inputBytes: 4 * 1024 * 1024,
  files: 16,
  metadataBytes: 256 * 1024,
});

const invalid = () =>
  new ProjectError(
    'CHANGESET_ARGUMENT_INVALID',
    'ChangeSet 需要摘要、语义操作和无循环的 JSON 输入。',
  );

/** Submitted summary, commands and descriptions, before trim or task cloning.
 * Count the exact flat JSON string array without serializing a second copy. */
function assertMetadataBudget(proposal: ChangeSetProposalInput): void {
  let bytes = 2, field = 'summary', fields = 0;
  const charge = (count: number) => {
    bytes += count;
    if (bytes > CHANGESET_ADMISSION_BUDGET.metadataBytes)
      throw new ProjectError(
        'CHANGESET_METADATA_BUDGET_EXCEEDED',
        'ChangeSet 摘要、命令及描述的文本合计不能超过 256 KiB，请缩小提案。',
        { field, maxMetadataBytes: CHANGESET_ADMISSION_BUDGET.metadataBytes },
      );
  };
  const string = (value: string, address: string) => {
    field = address;
    if (fields++) charge(1);
    charge(2);
    if (value.length > CHANGESET_ADMISSION_BUDGET.metadataBytes - bytes)
      charge(value.length);
    for (let index = 0; index < value.length; index++) {
      const code = value.charCodeAt(index);
      if (code === 34 || code === 92) charge(2);
      else if (code <= 31) charge([8, 9, 10, 12, 13].includes(code) ? 2 : 6);
      else if (code <= 127) charge(1);
      else if (code <= 2047) charge(2);
      else if (code >= 0xd800 && code <= 0xdbff) {
        const next = value.charCodeAt(index + 1);
        if (next >= 0xdc00 && next <= 0xdfff) { charge(4); index++; }
        else charge(6);
      } else charge(code >= 0xdc00 && code <= 0xdfff ? 6 : 3);
    }
  };
  string(proposal.summary, 'summary');
  for (const [index, operation] of proposal.operations.entries()) {
    if (!operation || typeof operation.command !== 'string' ||
      (operation.description !== undefined && typeof operation.description !== 'string'))
      throw invalid();
    string(operation.command, `operations[${index}].command`);
    string(operation.description ?? '', `operations[${index}].description`);
  }
}

/** Count ordinary JSON input without allocating a serialized copy. Stop at the
 * first over-budget charge; aliases are counted at each occurrence, not cached. */
function assertInputBudget(input: unknown, operationIndex: number): number {
  let bytes = 0;
  const charge = (count: number) => {
    bytes += count;
    if (bytes > CHANGESET_ADMISSION_BUDGET.inputBytes)
      throw new ProjectError(
        'CHANGESET_INPUT_BUDGET_EXCEEDED',
        '单个 ChangeSet 操作的 JSON 输入不能超过 4 MiB。',
        { operationIndex, maxInputBytes: CHANGESET_ADMISSION_BUDGET.inputBytes },
      );
  };
  const string = (value: string) => {
    charge(2); // Quotes.
    if (value.length > CHANGESET_ADMISSION_BUDGET.inputBytes - bytes)
      charge(value.length); // UTF-16 length is a lower bound on JSON UTF-8 bytes.
    for (let index = 0; index < value.length; index++) {
      const code = value.charCodeAt(index);
      if (code === 34 || code === 92) charge(2);
      else if (code <= 31)
        charge([8, 9, 10, 12, 13].includes(code) ? 2 : 6);
      else if (code <= 127) charge(1);
      else if (code <= 2047) charge(2);
      else if (code >= 0xd800 && code <= 0xdbff) {
        const next = value.charCodeAt(index + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          charge(4);
          index++;
        } else charge(6); // Well-formed JSON escapes an unpaired surrogate.
      } else charge(code >= 0xdc00 && code <= 0xdfff ? 6 : 3);
    }
  };
  function* fields(value: Record<string, unknown>) {
    for (const key in value) {
      if (!Object.hasOwn(value, key)) continue;
      const item = value[key];
      if (
        item !== undefined &&
        typeof item !== 'function' &&
        typeof item !== 'symbol'
      )
        yield [key, item] as const;
    }
  }
  type Frame =
    | { kind: 'value'; value: unknown }
    | { kind: 'array'; value: unknown[]; index: number }
    | {
        kind: 'object';
        value: Record<string, unknown>;
        entries: ReturnType<typeof fields>;
        first: boolean;
      };
  const ancestors = new Set<object>();
  const stack: Frame[] = [{ kind: 'value', value: input }];
  while (stack.length) {
    const frame = stack.pop()!;
    if (frame.kind === 'array') {
      if (frame.index === frame.value.length) {
        ancestors.delete(frame.value);
        continue;
      }
      if (frame.index) charge(1);
      stack.push({ ...frame, index: frame.index + 1 });
      stack.push({ kind: 'value', value: frame.value[frame.index] });
      continue;
    }
    if (frame.kind === 'object') {
      const next = frame.entries.next();
      if (next.done) {
        ancestors.delete(frame.value);
        continue;
      }
      if (!frame.first) charge(1);
      string(next.value[0]);
      charge(1); // Colon.
      stack.push({ ...frame, first: false });
      stack.push({ kind: 'value', value: next.value[1] });
      continue;
    }
    const value = frame.value;
    if (value === null || value === undefined) charge(4);
    else if (typeof value === 'string') string(value);
    else if (typeof value === 'boolean') charge(value ? 4 : 5);
    else if (typeof value === 'number')
      charge(Number.isFinite(value) ? String(value).length : 4);
    else if (typeof value === 'function' || typeof value === 'symbol')
      charge(4); // JSON arrays represent unsupported entries as null.
    else if (typeof value === 'object') {
      if (ancestors.has(value)) throw invalid();
      ancestors.add(value);
      charge(2); // Brackets or braces.
      if (Array.isArray(value))
        stack.push({ kind: 'array', value, index: 0 });
      else {
        const prototype = Object.getPrototypeOf(value);
        if (prototype !== Object.prototype && prototype !== null)
          throw invalid();
        stack.push({
          kind: 'object',
          value: value as Record<string, unknown>,
          entries: fields(value as Record<string, unknown>),
          first: true,
        });
      }
    } else throw invalid();
  }
  return bytes;
}

export function assertChangeSetProposalBudget(
  proposal: ChangeSetProposalInput,
): void {
  const capacity = changeSetCapacity(proposal?.capacity);
  if (proposal?.reviewProtocol !== undefined && proposal.reviewProtocol !== 'changeset-review/2')
    throw new ProjectError('CHANGESET_REVIEW_PROTOCOL_UNSUPPORTED', 'Unsupported ChangeSet review protocol.');
  if (
    !proposal ||
    typeof proposal.summary !== 'string' ||
    !Array.isArray(proposal.operations) ||
    !proposal.operations.length
  )
    throw invalid();
  if (proposal.operations.length > capacity.operations)
    throw new ProjectError(
      'CHANGESET_OPERATION_BUDGET_EXCEEDED',
      `单个 ChangeSet 最多包含 ${capacity.operations} 个语义操作。`,
      { maxOperations: capacity.operations },
    );
  assertMetadataBudget(proposal);
  if (!proposal.summary.trim()) throw invalid();
  let totalInputBytes = 0;
  for (const [index, operation] of proposal.operations.entries()) {
    if (!operation || typeof operation.command !== 'string') throw invalid();
    const input = operation.input ?? {};
    if (typeof input !== 'object' || Array.isArray(input)) throw invalid();
    totalInputBytes += assertInputBudget(input, index + 1);
    if (totalInputBytes > capacity.inputBytes)
      throw new ProjectError('CHANGESET_TOTAL_INPUT_BUDGET_EXCEEDED', 'ChangeSet 操作输入合计超过 64 MiB。', { maxInputBytes: capacity.inputBytes });
  }
}

export function assertChangeSetFileBudget(files: number, selection?: ChangeSetCapacity): void {
  const capacity = changeSetCapacity(selection);
  if (files > capacity.files)
    throw new ProjectError(
      'CHANGESET_FILE_BUDGET_EXCEEDED',
      `单个 ChangeSet 最多修改 ${capacity.files} 个源码文件，请重新规划提案。`,
      { files, maxFiles: capacity.files },
    );
}

/** Classification comes from verified source snapshots, never from proposal flags. */
export function assertChangeSetSnapshotFileBudget(paths: readonly string[], beforeResources: ReadonlySet<string>, afterResources: ReadonlySet<string>, capacity?: ChangeSetCapacity): void {
  let sources = 0, resources = 0;
  for (const path of paths) {
    if (beforeResources.has(path) || afterResources.has(path)) resources++;
    else sources++;
  }
  assertChangeSetFileBudget(sources, capacity);
  if (resources > AUTHORING_DATA_SNAPSHOT_BUDGET.files)
    throw new ProjectError('CHANGESET_RESOURCE_FILE_BUDGET_EXCEEDED', '本次资源变更超过有界文件数量，请拆分资源操作。', { resources, maxFiles: AUTHORING_DATA_SNAPSHOT_BUDGET.files });
}
