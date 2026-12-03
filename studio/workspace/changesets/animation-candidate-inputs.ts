import { createHash } from 'node:crypto';
import { closeSync, fstatSync, lstatSync, mkdirSync, openSync, readSync, realpathSync, writeSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { assertModelTransactionPaths } from '../../compiler/resource-path.ts';
import { ProjectError } from '../../contracts/project.ts';

type Operation = { command: string; input: Record<string, unknown> };
type Candidate = { path: string; hash: string };
const prefix = '.aigame/local/asset-candidates/';
const maxFileBytes = 128 * 1024 * 1024;
const maxTotalBytes = 256 * 1024 * 1024;
function fail(code: string, path: string): never {
  throw new ProjectError(code, '动画导入候选不是已明确选择且哈希匹配的受控文件。', { path });
}

/** Only command-selected local candidates. Never inventories .aigame or credentials. */
function selected(operations: readonly Operation[]): Candidate[] {
  const candidates = new Map<string, string>();
  const add = (path: unknown, expected: unknown) => {
    if (typeof path !== 'string') return;
    if (path.startsWith('.aigame/') && !path.startsWith(prefix)) fail('ANIMATION_CANDIDATE_PATH_INVALID', path);
    if (!path.startsWith(prefix)) return; // Ordinary source is already in the project snapshot.
    if (path.length > 1024 || typeof expected !== 'string' || !/^[a-f0-9]{64}$/u.test(expected))
      fail('ANIMATION_CANDIDATE_INPUT_INVALID', path);
    const previous = candidates.get(path);
    if (previous !== undefined && previous !== expected) fail('ANIMATION_CANDIDATE_HASH_CONFLICT', path);
    candidates.set(path, expected);
    if (candidates.size > 257) fail('ANIMATION_CANDIDATE_COUNT_EXCEEDED', path);
  };
  for (const operation of operations) {
    if (!['animation.import.create', 'animation.import.reimport'].includes(operation.command)) continue;
    add(operation.input.sourcePath, operation.input.expectedSourceHash);
    const dependencies = operation.input.imageDependencies;
    if (dependencies === undefined) continue;
    if (!Array.isArray(dependencies) || dependencies.length > 256)
      fail('ANIMATION_CANDIDATE_INPUT_INVALID', '/imageDependencies');
    for (const dependency of dependencies) {
      if (!dependency || typeof dependency !== 'object' || Array.isArray(dependency))
        fail('ANIMATION_CANDIDATE_INPUT_INVALID', '/imageDependencies');
      const row = dependency as Record<string, unknown>;
      add(row.path, row.expectedHash);
    }
  }
  return [...candidates].map(([path, hash]) => ({ path, hash }));
}

/** Shares the existing local-input rule: trusted project root, bounded regular
 * files, no junction/symlink traversal, content pinned by the semantic operation.
 * A preview owns its disposable destination; failures never publish these bytes.
 */
function inspect(root: string, operations: readonly Operation[], destination?: string) {
  const entries = selected(operations);
  if (destination !== undefined && realpathSync(root) === realpathSync(destination))
    fail('CHANGESET_PREVIEW_ROOT_INVALID', destination);
  if (!entries.length) return;
  let total = 0;
  const scratch = Buffer.allocUnsafe(1024 * 1024);
  for (const entry of entries) {
    assertModelTransactionPaths(root, [entry.path]);
    const path = join(root, entry.path), initial = lstatSync(path);
    if (!initial.isFile() || initial.size < 1 || initial.size > maxFileBytes || total + initial.size > maxTotalBytes)
      fail('ANIMATION_CANDIDATE_BYTE_BUDGET_EXCEEDED', entry.path);
    const fd = openSync(path, 'r'), digest = createHash('sha256');
    let output: number | undefined, count = 0;
    try {
      const before = fstatSync(fd);
      if (!before.isFile() || before.size !== initial.size || before.ino !== initial.ino || before.dev !== initial.dev)
        fail('ANIMATION_CANDIDATE_SOURCE_CHANGED', entry.path);
      if (destination !== undefined) {
        assertModelTransactionPaths(destination, [entry.path]);
        const target = join(destination, entry.path);
        mkdirSync(dirname(target), { recursive: true });
        output = openSync(target, 'wx');
      }
      for (;;) {
        const length = readSync(fd, scratch, 0, Math.min(scratch.length, maxFileBytes - count + 1), null);
        if (!length) break;
        count += length;
        if (count > maxFileBytes || total + count > maxTotalBytes) fail('ANIMATION_CANDIDATE_BYTE_BUDGET_EXCEEDED', entry.path);
        const bytes = scratch.subarray(0, length); digest.update(bytes);
        if (output !== undefined) for (let offset = 0; offset < length;) {
          const written = writeSync(output, bytes, offset, length - offset);
          if (!written) fail('ANIMATION_CANDIDATE_COPY_FAILED', entry.path);
          offset += written;
        }
      }
      const after = fstatSync(fd);
      if (count !== initial.size || after.size !== initial.size || after.mtimeMs !== before.mtimeMs ||
        digest.digest('hex') !== entry.hash) fail('ANIMATION_CANDIDATE_HASH_MISMATCH', entry.path);
      assertModelTransactionPaths(root, [entry.path]);
      const final = lstatSync(path);
      if (final.ino !== after.ino || final.dev !== after.dev || final.size !== after.size || final.mtimeMs !== after.mtimeMs)
        fail('ANIMATION_CANDIDATE_SOURCE_CHANGED', entry.path);
    } finally {
      try { if (output !== undefined) closeSync(output); } finally { closeSync(fd); }
    }
    total += count;
  }
}

export function captureAnimationCandidateInputs(root: string, destination: string, operations: readonly Operation[]) {
  inspect(root, operations, destination);
}
export function verifyAnimationCandidateInputs(root: string, operations: readonly Operation[]) {
  inspect(root, operations);
}
