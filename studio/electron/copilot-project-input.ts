import { createHash } from 'node:crypto';
import { lstat, open, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import type { UserInput } from '../../generated/codex-app-server/v2/UserInput.ts';
import { assertCopilotInputModalities } from './copilot-model-selection.ts';

const maxBytes = 16 * 1024 * 1024;
const maxTotalBytes = 20 * 1024 * 1024;

export type CopilotProjectAttachment = Readonly<{
  path: string;
  kind: 'image' | 'reference';
}>;

/** Project-relative, explicitly selected files only; never follow linked ancestors. */
async function attachmentPath(root: string, value: unknown): Promise<string> {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > 4096 ||
    isAbsolute(value) ||
    Array.from(value).some(
      (character) => character.charCodeAt(0) < 32 || character === ':',
    )
  )
    throw new Error('附件必须是项目内的相对文件路径。');
  const parts = value.replaceAll('\\', '/').split('/');
  if (parts.some((part) => !part || part === '.' || part === '..'))
    throw new Error('附件路径包含非法层级。');
  let current = root;
  for (const part of parts) {
    current = join(current, part);
    if ((await lstat(current)).isSymbolicLink())
      throw new Error('附件不能通过链接访问其他位置。');
  }
  const resolved = await realpath(current);
  const within = relative(root, resolved);
  if (
    !within ||
    isAbsolute(within) ||
    within === '..' ||
    within.startsWith(`..${sep}`)
  )
    throw new Error('附件超出当前项目。');
  return resolved;
}

export function imageMime(bytes: Buffer): string {
  if (
    bytes.length >= 24 &&
    bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
  )
    return 'image/png';
  if (
    bytes.length >= 4 &&
    bytes[0] === 255 &&
    bytes[1] === 216 &&
    bytes[2] === 255
  )
    return 'image/jpeg';
  if (
    bytes.length >= 16 &&
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP'
  )
    return 'image/webp';
  if (
    bytes.length >= 13 &&
    ['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6))
  )
    return 'image/gif';
  throw new Error(
    '图片附件必须是 PNG、JPEG、WebP 或 GIF，不能只修改文件后缀。',
  );
}

/** Snapshot image bytes once, so later file edits cannot change an in-flight/retried input. */
export async function prepareCopilotProjectInput(
  projectRoot: string,
  prompt: string,
  attachments: readonly CopilotProjectAttachment[],
  model: { inputModalities?: unknown },
): Promise<{
  input: UserInput[];
  attachments: Array<CopilotProjectAttachment & { sha256: string | null }>;
}> {
  if (
    !Array.isArray(attachments) ||
    attachments.length > 16 ||
    attachments.some(
      (item) =>
        !item ||
        typeof item.path !== 'string' ||
        !['image', 'reference'].includes(item.kind),
    )
  )
    throw new Error('附件格式无效或超过 16 个。');
  const selected = attachments.map(({ path, kind }) => ({ path, kind }));
  assertCopilotInputModalities(
    model,
    selected.some((item) => item.kind === 'image')
      ? ['text', 'image']
      : ['text'],
  );
  const root = await realpath(projectRoot);
  const input: UserInput[] = [
    { type: 'text', text: prompt, text_elements: [] },
  ];
  const metadata: Array<CopilotProjectAttachment & { sha256: string | null }> =
    [];
  let total = 0;
  for (const attachment of selected) {
    const path = await attachmentPath(root, attachment.path);
    const file = await open(path, 'r');
    try {
      const stat = await file.stat();
      if (!stat.isFile()) throw new Error('只能附加文件。');
      if (attachment.kind === 'reference') {
        input.push({
          type: 'text',
          text: `Attached project file reference (not file content): ${JSON.stringify(attachment.path)}`,
          text_elements: [],
        });
        metadata.push({ ...attachment, sha256: null });
        continue;
      }
      if (
        stat.size === 0 ||
        stat.size > maxBytes ||
        total + stat.size > maxTotalBytes
      )
        throw new Error('图片附件超过限制：单张 16 MiB，总计 20 MiB。');
      // Bounded handle reads even when another process grows the source file.
      const bytes = Buffer.alloc(stat.size + 1);
      let size = 0;
      while (size < bytes.length) {
        const result = await file.read(bytes, size, bytes.length - size, size);
        if (!result.bytesRead) break;
        size += result.bytesRead;
      }
      const after = await file.stat();
      if (
        size !== stat.size ||
        after.size !== stat.size ||
        after.mtimeMs !== stat.mtimeMs
      )
        throw new Error('图片在读取期间发生变化，请重试。');
      const snapshot = bytes.subarray(0, size);
      const mime = imageMime(snapshot);
      total += size;
      input.push({
        type: 'image',
        url: `data:${mime};base64,${snapshot.toString('base64')}`,
      });
      metadata.push({
        ...attachment,
        sha256: createHash('sha256').update(snapshot).digest('hex'),
      });
    } finally {
      await file.close();
    }
  }
  return { input, attachments: metadata };
}
