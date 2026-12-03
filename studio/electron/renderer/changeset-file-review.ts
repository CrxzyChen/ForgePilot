import type {
  ChangeSetFileReview,
  StudioChangeSet,
} from '../../contracts/commands/changesets.ts';

const MAX_BYTES = 32 * 1024 * 1024;
/** Validate the complete immutable evidence before giving Monaco either model. */
export async function validateChangeSetFileReview(
  change: StudioChangeSet,
  path: string,
  review: ChangeSetFileReview,
  signal: AbortSignal,
) {
  const file = change.files.find((f) => f.path === path);
  if (
    !file ||
    review.id !== change.id ||
    review.proposalHash !== change.proposalHash ||
    review.path !== path
  )
    throw new Error('提案版本已变化，请重新打开文件审阅。');
  const result = { before: '', after: '' };
  for (const side of ['before', 'after'] as const) {
    signal.throwIfAborted();
    const page = review[side],
      expected = side === 'before' ? file.beforeHash : file.afterHash;
    if (page?.authoring !== undefined && (page.authoring !== 'model-source/1.2.0' || !/^models\/.+\.model\.json$/u.test(path)))
      throw new Error('未知的制作源审阅合同。');
    const maximum = page?.authoring === 'model-source/1.2.0' ? 128 * 1024 * 1024 : MAX_BYTES;
    if (
      !page ||
      page.id !== change.id ||
      page.proposalHash !== change.proposalHash ||
      page.path !== path ||
      page.side !== side ||
      page.fileHash !== expected ||
      page.offset !== 0 ||
      page.offsetUnit !== 'utf16' ||
      page.nextOffset !== null
    )
      throw new Error('文件审阅内容不完整或版本不一致。');
    if (expected === null) {
      if (page.exists !== false || page.text !== null || page.total !== 0)
        throw new Error('文件缺失状态与提案不一致。');
      continue;
    }
    if (
      page.exists !== true ||
      typeof page.text !== 'string' ||
      page.text.length !== page.total ||
      page.total > maximum
    )
      throw new Error('文件内容未完整取得，无法显示差异。');
    const bytes = new TextEncoder().encode(page.text);
    if (bytes.length > maximum) throw new Error('文件内容超过审阅大小上限。');
    const hash = Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
      (n) => n.toString(16).padStart(2, '0'),
    ).join('');
    signal.throwIfAborted();
    if (hash !== expected)
      throw new Error('文件审阅内容校验失败，请重新打开。');
    result[side] = page.text;
  }
  return result;
}
