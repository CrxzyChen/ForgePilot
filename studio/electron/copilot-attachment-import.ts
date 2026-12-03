import { randomUUID } from 'node:crypto';
import { mkdir, lstat, realpath, writeFile } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { imageMime } from './copilot-project-input.ts';

/** Explicit user-selected bytes only. No renderer-supplied destination paths. */
export async function importCopilotAttachment(
  root: string,
  input: { name: string; base64: string },
) {
  if (
    !input ||
    typeof input.name !== 'string' ||
    typeof input.base64 !== 'string' ||
    input.name.length > 255 ||
    input.base64.length > Math.ceil((16 * 1024 * 1024) / 3) * 4 ||
    !input.base64.length ||
    /[^A-Za-z0-9+/=]/.test(input.base64)
  )
    throw new Error('附件格式无效或超过 16 MiB。');
  const bytes = Buffer.from(input.base64, 'base64');
  if (bytes.toString('base64') !== input.base64)
    throw new Error('附件编码无效。');
  if (!bytes.length || bytes.length > 16 * 1024 * 1024)
    throw new Error('附件为空或超过 16 MiB。');
  const name =
    Array.from(input.name, (character) =>
      character.charCodeAt(0) < 32 || '\\/:*?"<>|'.includes(character)
        ? '_'
        : character,
    )
      .join('')
      .replace(/[. ]+$/g, '') || 'attachment';
  const extension = extname(name).toLowerCase();
  const isImage = ['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(
    extension,
  );
  if (isImage) imageMime(bytes);
  let directory = await realpath(root);
  for (const segment of ['.aigame', 'local', 'copilot-attachments']) {
    directory = join(directory, segment);
    await mkdir(directory).catch((error) => {
      if (error.code !== 'EEXIST') throw error;
    });
    const stat = await lstat(directory);
    if (stat.isSymbolicLink() || !stat.isDirectory())
      throw new Error('附件目录不能是链接或文件。');
  }
  const filename = `${randomUUID()}-${name}`;
  await writeFile(join(directory, filename), bytes, { flag: 'wx' });
  return {
    path: `.aigame/local/copilot-attachments/${filename}`,
    name,
    kind: isImage ? ('image' as const) : ('reference' as const),
  };
}
