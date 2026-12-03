import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';

const output = mkdtempSync(resolve('artifacts/r9-history-conflicts-'));
mkdirSync(join(output, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const checks = [];
for (const direction of ['undo', 'redo']) {
  for (const kind of ['text', 'binary', 'created', 'deleted', 'multi-file']) {
    manager.closeProject();
    const { root } = manager.createProject({
      parentDirectory: join(output, 'projects'),
      directoryName: `${direction}-${kind}`,
      name: 'R9 history conflict',
      preset: 'empty-3d',
      initializeGit: false,
    });
    const options = {
      projectRoot: root,
      kernelCliPath: resolve('target/debug/kernelctl.exe'),
    };
    let registry = new StudioCommandRegistry(options);
    const before = kind === 'created' ? null : Buffer.from([0, 255, 1]);
    const after =
      kind === 'deleted'
        ? null
        : kind === 'binary'
          ? Buffer.from([0, 254, 2])
          : Buffer.from('edited');
    const paths =
      kind === 'multi-file' ? ['first.txt', 'second.txt'] : ['review.txt'];
    for (const path of paths)
      if (before) writeFileSync(join(root, path), before);
    registry.applyApprovedFiles(
      'R9 fixture',
      paths.map((path) => ({ path, content: after })),
    );
    if (direction === 'redo') registry.execute('history.undo');
    // Reopen to verify persistence, not only an in-memory cursor.
    registry.dispose();
    registry = new StudioCommandRegistry(options);
    const historyPath = join(root, '.aigame/local/workspace-history.json');
    const journalPath = join(
      root,
      '.aigame/local/pending-workspace-transaction.json',
    );
    const history = readFileSync(historyPath);
    const target = join(root, paths.at(-1));
    const external = Buffer.from('external-newer');
    writeFileSync(target, external);
    const sibling =
      paths.length > 1 && existsSync(join(root, paths[0]))
        ? readFileSync(join(root, paths[0]))
        : null;
    assert.throws(() => registry.execute(`history.${direction}`), {
      code: 'WORKSPACE_HISTORY_CONFLICT',
    });
    assert.deepEqual(readFileSync(target), external);
    assert.deepEqual(readFileSync(historyPath), history);
    assert.equal(existsSync(journalPath), false);
    if (sibling) assert.deepEqual(readFileSync(join(root, paths[0])), sibling);
    // Restoring the expected bytes permits the same operation and its inverse.
    const expected = direction === 'undo' ? after : before;
    if (expected === null) rmSync(target);
    else writeFileSync(target, expected);
    registry.execute(`history.${direction}`);
    const desired = direction === 'undo' ? before : after;
    for (const path of paths) {
      assert.equal(existsSync(join(root, path)), desired !== null);
      if (desired) assert.deepEqual(readFileSync(join(root, path)), desired);
    }
    registry.execute(`history.${direction === 'undo' ? 'redo' : 'undo'}`);
    assert.equal(
      JSON.parse(readFileSync(historyPath, 'utf8')).cursor,
      JSON.parse(history.toString()).cursor,
    );
    registry.dispose();
    checks.push({ direction, kind, passed: true });
  }
}
manager.closeProject();
const sources = Object.fromEntries(
  [
    'scripts/check-r9-history-conflicts.mjs',
    'studio/workspace/studio-command-registry.ts',
  ].map((path) => [
    path,
    createHash('sha256').update(readFileSync(path)).digest('hex'),
  ]),
);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      node: process.version,
      platform: process.platform,
      sources,
      checks,
      passed: true,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ output, checks, passed: true }, null, 2));
