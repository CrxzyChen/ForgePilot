import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export function auditWorkspaceFiles(root, expected) {
  // Exclude derived/local roots only, never nested source with the same names.
  const excludedRoots = new Set([
    '.git',
    '.aigame',
    'node_modules',
    'out',
    'dist',
    'target',
  ]);
  const remaining = new Set(
    [...expected].filter(([, hash]) => hash !== null).map(([path]) => path),
  );
  let checked = 0;
  const walk = (directory, prefix) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = prefix + entry.name;
      if (!prefix && excludedRoots.has(entry.name)) continue;
      assert(
        !entry.isSymbolicLink(),
        `Linked source is not auditable: ${path}`,
      );
      if (entry.isDirectory()) walk(join(directory, entry.name), `${path}/`);
      else {
        assert(entry.isFile(), `Unsupported source entry: ${path}`);
        // Reject before reading unknown files, including unexpected secrets.
        assert(
          remaining.has(path),
          `Source missing from history or deleted: ${path}`,
        );
        const actual = createHash('sha256')
          .update(readFileSync(join(directory, entry.name)))
          .digest('hex');
        assert.equal(
          actual,
          expected.get(path),
          `Source differs from workspace history: ${path}`,
        );
        remaining.delete(path);
        checked += 1;
      }
    }
  };
  walk(root, '');
  assert.equal(
    remaining.size,
    0,
    `Source files missing: ${[...remaining].join(', ')}`,
  );
  return { checkedFiles: checked, excludedRoots: [...excludedRoots] };
}

// Verify bytes, not operator identity. UI command labels cannot prove authorship.
export function auditWorkspaceEvidence(baselineFiles, history, changes) {
  assert.equal(
    history.cursor,
    history.entries.length,
    'Undone history requires explicit reconciliation',
  );
  const expected = new Map(Object.entries(baselineFiles));
  const remaining = new Map(changes.map((change) => [change.id, change]));
  const nonChangeSetOperations = [];
  const digest = (file) => {
    if (file.content === null) return null;
    assert(
      file.encoding === undefined || file.encoding === 'base64',
      'Unsupported snapshot encoding',
    );
    return createHash('sha256')
      .update(Buffer.from(file.content, file.encoding ?? 'utf8'))
      .digest('hex');
  };
  for (const entry of history.entries) {
    const before = new Map(
      entry.before.map((file) => [file.path, digest(file)]),
    );
    const after = new Map(entry.after.map((file) => [file.path, digest(file)]));
    assert.equal(before.size, entry.before.length, 'Duplicate before path');
    assert.equal(after.size, entry.after.length, 'Duplicate after path');
    const compare = (a, b) => a.localeCompare(b);
    assert.deepEqual(
      [...before.keys()].sort(compare),
      [...after.keys()].sort(compare),
    );
    const changeId = entry.label.match(
      /^应用 ChangeSet (changeset:[0-9a-f-]+):/,
    )?.[1];
    if (changeId) {
      const change = remaining.get(changeId);
      assert(change, `Unknown or duplicate ChangeSet ${changeId}`);
      assert.equal(change.files.length, before.size);
      for (const file of change.files) {
        assert.equal(
          before.get(file.path),
          file.beforeHash,
          'History/ChangeSet before mismatch',
        );
        assert.equal(
          after.get(file.path),
          file.afterHash,
          'History/ChangeSet after mismatch',
        );
      }
      remaining.delete(changeId);
    } else {
      nonChangeSetOperations.push({
        id: entry.id,
        label: entry.label,
        createdAt: entry.createdAt,
        paths: [...before.keys()],
      });
    }
    for (const [path, beforeHash] of before) {
      assert.equal(
        expected.get(path) ?? null,
        beforeHash,
        `Broken workspace history at ${entry.id}: ${path}`,
      );
      expected.set(path, after.get(path));
    }
  }
  assert.equal(remaining.size, 0, 'Applied ChangeSet missing from history');
  return { expected, nonChangeSetOperations };
}
