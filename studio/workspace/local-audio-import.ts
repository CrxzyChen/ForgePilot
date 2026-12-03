import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, extname, relative, resolve } from 'node:path';
import { resolveWorkspacePath } from '../compiler/project-path.ts';
import { ProjectError } from '../contracts/project.ts';
import { inspectAudioCandidateDetails } from './audio-candidate-inspection.ts';

/** Local generation has no provider job or provider review. The enclosing
 * ChangeSet owns preview, approval, audit and rollback, including the bytes. */
export function prepareLocalAudioImport(
  inputRoot: string,
  args: Record<string, unknown>,
  inspector: string,
) {
  const fail = (message: string): never => {
    throw new ProjectError('LOCAL_AUDIO_IMPORT_INVALID', message);
  };
  const text = (value: unknown, name: string): string =>
    typeof value === 'string' && value.length > 0 && value.length <= 512
      ? value
      : fail(`${name} 必须是非空字符串。`);
  const digest = (value: unknown, name: string): string => {
    const result = text(value, name);
    return /^[a-f0-9]{64}$/u.test(result) ? result : fail(`${name} 不是 SHA-256。`);
  };
  const sourcePath = text(args.sourcePath, 'sourcePath');
  if (!sourcePath.startsWith('.aigame/local/asset-candidates/'))
    fail('本地音频必须来自当前项目的受控候选目录。');
  const outputName = text(args.outputName, 'outputName');
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*\.(wav|ogg)$/u.test(outputName))
    fail('outputName 必须是安全的 WAV 或 Ogg 文件名。');
  const expectedSha256 = digest(args.expectedSha256, 'expectedSha256');
  const generator = args.generator as Record<string, unknown> | undefined;
  const generatorPath = text(generator?.path, 'generator.path');
  if (!generatorPath.startsWith('scripts/'))
    fail('生成器必须是当前项目 scripts 目录中的源文件。');
  const generatorSha256 = digest(generator?.sha256, 'generator.sha256');
  const license = text(args.license, 'license');
  const restrictions = args.restrictions ?? [];
  if (!Array.isArray(restrictions) || restrictions.length > 32)
    fail('restrictions 必须是最多 32 项的字符串列表。');
  const checkedRestrictions = (restrictions as unknown[]).map(value => text(value, 'restriction'));
  // Preview clones retain the trusted original root. Never accept a root from
  // tool arguments, or follow junctions/symlinks to another project or file.
  const read = (path: string, expected: string, maxBytes: number): Buffer => {
    const root = resolve(inputRoot);
    const absolute = resolveWorkspacePath(root, path, true);
    let cursor = absolute;
    while (cursor !== root) {
      if (lstatSync(cursor).isSymbolicLink()) fail('本地来源不能经过符号链接或目录联接。');
      const parent = dirname(cursor);
      if (parent === cursor) fail('来源不属于当前项目。');
      cursor = parent;
    }
    const within = relative(realpathSync(root), realpathSync(absolute));
    if (within.startsWith('..') || resolve(root, within) !== absolute)
      fail('来源不属于当前项目。');
    const stat = lstatSync(absolute);
    if (!stat.isFile() || stat.size < 1 || stat.size > maxBytes)
      fail('本地来源不是预算内的普通文件。');
    const bytes = readFileSync(absolute);
    if (bytes.length > maxBytes || createHash('sha256').update(bytes).digest('hex') !== expected)
      throw new ProjectError('LOCAL_AUDIO_HASH_MISMATCH', '候选或生成器内容与预览输入哈希不符。');
    return bytes;
  };
  read(generatorPath, generatorSha256, 1024 * 1024);
  const bytes = read(sourcePath, expectedSha256, 25 * 1024 * 1024);
  const mime = extname(outputName) === '.wav' ? 'audio/wav' : 'audio/ogg';
  const media = inspectAudioCandidateDetails(bytes, mime, inspector);
  return {
    bytes,
    provenance: {
      schemaVersion: '1.0.0',
      type: 'local-authored',
      source: 'project-generator-output',
      sourcePath,
      candidateSha256: expectedSha256,
      generator: { path: generatorPath, sha256: generatorSha256 },
      license,
      restrictions: checkedRestrictions,
      media,
    },
  };
}
