import type { StudioFileDiff } from '../../contracts/commands/changesets.ts';
import { ProjectError } from '../../contracts/project.ts';

export const CHANGESET_DIFF_BUDGET_BYTES = 256 * 1024;

/** Exact ordinary file-diff JSON charge, without a serialized aggregate copy. */
export function assertChangeSetDiffBudget(files: readonly StudioFileDiff[]): void {
  let bytes = 0;
  const charge = (count: number) => {
    bytes += count;
    if (bytes > CHANGESET_DIFF_BUDGET_BYTES)
      throw new ProjectError(
        'CHANGESET_DIFF_BUDGET_EXCEEDED',
        'ChangeSet file-diff preview exceeds 256 KiB. Replan a smaller proposal.',
        { maxDiffPreviewBytes: CHANGESET_DIFF_BUDGET_BYTES },
      );
  };
  const string = (value: string) => {
    charge(2);
    if (value.length > CHANGESET_DIFF_BUDGET_BYTES - bytes) charge(value.length);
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
  const fields = ['path', 'beforeHash', 'afterHash', 'beforeText', 'afterText'] as const;
  charge(2);
  for (const [index, file] of files.entries()) {
    if (index) charge(1);
    charge(2);
    for (const [fieldIndex, key] of fields.entries()) {
      if (fieldIndex) charge(1);
      string(key); charge(1);
      const value = file[key];
      if (value === null) charge(4);
      else string(value);
    }
  }
}
