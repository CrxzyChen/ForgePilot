import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { validateSourceHandoff } from '../contracts/source-handoff.ts';
import { ProjectError } from '../contracts/project.ts';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';

/** Check at the actual cold preparation boundary; the existing project revision guards staging. */
export function verifySourceHandoff(root: string, value: unknown): void {
  if (value === undefined) return; // Existing explicit disk consumers retain their contract.
  try { validateSourceHandoff(value); }
  catch { throw new ProjectError('SOURCE_HANDOFF_ARGUMENT', '制作来源交接无效。'); }
  if (resolve(value.projectRoot) !== resolve(root))
    throw new ProjectError('SOURCE_HANDOFF_PROJECT', '项目已切换，请重新发起运行或构建。');
  for (const file of value.files) {
    assertModelTransactionPaths(root, [file.path]);
    let hash: string;
    try { hash = createHash('sha256').update(readFileSync(join(root, file.path))).digest('hex'); }
    catch { throw new ProjectError('SOURCE_HANDOFF_STALE', '已确认的文件不存在或无法读取，请重新确认来源。'); }
    if (hash !== file.hash)
      throw new ProjectError('SOURCE_HANDOFF_STALE', '已保存版本发生变化，请重新确认来源。');
  }
}
