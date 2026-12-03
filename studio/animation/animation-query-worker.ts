import { createHash } from 'node:crypto';
import { animationTextResourceBudget } from './animation-text-resource-budget.ts';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { animationQueries } from '../commands/domains/animation-queries.ts';
import { ANIMATION_BACKGROUND_COMMANDS } from './animation-background-commands.ts';
import { scanAnimationReferences } from './animation-reference-scan.ts';
import { AUTHORING_DATA_SNAPSHOT_BUDGET } from '../workspace/changesets/authoring-data-snapshot.ts';

export type AnimationQueryInput = {
  kind: 'animation-query';
  requestId: string;
  projectRoot: string;
  command: string;
  input: Record<string, unknown>;
};
/** Private worker transport. Reads a bounded snapshot; never proposes or applies writes. */
export function buildAnimationQuery(
  input: AnimationQueryInput,
  onProgress?: (phase: 'reading' | 'building') => void,
  /** Internal verified snapshot inventory, never decoded from a task payload. */
  authoringHashes: ReadonlyMap<string, string> = new Map(),
) {
  if (
    !animationQueries.has(input.command) ||
    !(ANIMATION_BACKGROUND_COMMANDS as readonly string[]).includes(
      input.command,
    )
  )
    throw Error(
      'ANIMATION_QUERY_COMMAND: only supported read-only queries allowed',
    );
  const files = new Map<
    string,
    { path: string; source: string; hash: string } | null
  >();
  const guards: {
    path: string;
    sha256: string | null;
    bytes: number | null;
  }[] = [];
  let bytes = 0;
  let authoringBytes = 0;
  const read = (path: string) => {
    if (files.has(path)) return files.get(path)!;
    if (files.size >= 256)
      throw Error('ANIMATION_QUERY_BUDGET: too many dependencies');
    assertModelTransactionPaths(input.projectRoot, [path]);
    const absolute = join(input.projectRoot, path);
    let info;
    try {
      info = lstatSync(absolute);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    if (!info) {
      files.set(path, null);
      guards.push({ path, sha256: null, bytes: null });
      return null;
    }
    if (
      !info.isFile() ||
      info.size > animationTextResourceBudget(path) ||
      (authoringHashes.has(path)
        ? authoringBytes + info.size > AUTHORING_DATA_SNAPSHOT_BUDGET.bytes
        : bytes + info.size > 64 * 1024 * 1024)
    )
      throw Error('ANIMATION_QUERY_BUDGET: dependency size exceeded');
    const buffer = readFileSync(absolute);
    if (authoringHashes.has(path)) authoringBytes += buffer.length;
    else bytes += buffer.length;
    if (buffer.length !== info.size)
      throw Error('ANIMATION_QUERY_STALE: file changed while reading');
    const file = {
      path,
      source: buffer.toString('utf8'),
      hash: createHash('sha256').update(buffer).digest('hex'),
    };
    if (authoringHashes.has(path) && authoringHashes.get(path) !== file.hash)
      throw Error('ANIMATION_QUERY_STALE: authoring source changed after admission');
    files.set(path, file);
    guards.push({ path, sha256: file.hash, bytes: buffer.length });
    return file;
  };
  onProgress?.('reading');
  onProgress?.('building');
  const data = animationQueries.execute(input.command, input.input, {
    read: read,
    scanReferences: (ids) => {
      const report = scanAnimationReferences(input.projectRoot, ids);
      for (const document of report.documents) {
        if (read(document.path)?.hash !== document.sha256)
          throw Error('ANIMATION_QUERY_STALE: reference document changed');
      }
      return report;
    },
  });
  return {
    kind: 'animation-query' as const,
    requestId: input.requestId,
    command: input.command,
    data,
    guards,
  };
}
