import type { FileState } from '../studio/contracts/project-transaction.ts';
import type { SharedAssetOperationResults } from '../studio/contracts/library-operations.ts';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { SharedAssetController } from '../studio/electron/shared-asset-controller.ts';
import { SharedAssetStore } from '../studio/asset-library/store.ts';
import { LibraryConnectionRegistry } from '../studio/asset-library/connections.ts';
import { workspaceFingerprint } from '../studio/workspace/workspace-fingerprint.ts';
import { nativeUiBackendIdentityV2 } from '../studio/compiler/native-ui-backend-v2.ts';

import { hash } from '../studio/asset-library/files.ts';

const output = resolve(process.argv.at(-1)!);
assert(output.endsWith('.json') && !existsSync(output));
mkdirSync(dirname(output), { recursive: true });
const base = output.slice(0, -5) + '-fixtures';
assert(!existsSync(base));
mkdirSync(base);
const invalidPrefab = 'prefabs/unselected.prefab.json';
const assetId = 'asset:neutral';
const releaseHash = 'a'.repeat(64);
type Prepared = SharedAssetOperationResults['projectPrepare'];
const state = (
  path: string,
  content: string | null,
  encoding: 'utf8' | 'base64' = 'utf8',
): FileState => ({ path, content, encoding });
function put(root: string, path: string, data: string | Buffer) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), data);
}
function code(action: () => unknown, expected: string) {
  assert.throws(action, (error: unknown) => {
    assert(error instanceof Error);
    assert.equal((error as Error & { code: string }).code, expected);
    return true;
  });
}
function fixture(name: string) {
  const dir = join(base, name);
  mkdirSync(dir);
  mkdirSync(join(dir, 'projects'));
  const manager = new ProjectManager({
    templateRoot: resolve('templates'),
    storageDirectory: join(dir, 'settings'),
    engineVersion: '0.4.0-preview.1',
  });
  const project = manager.createProject({
    parentDirectory: join(dir, 'projects'),
    directoryName: 'project',
    name: 'Guard test',
    preset: 'empty-3d',
    initializeGit: false,
  });
  const root = project.root;
  put(root, 'notes/change.txt', 'before');
  put(root, invalidPrefab, '{}');
  put(root, 'assets/unrelated.bin', Buffer.from([0, 1, 2, 255]));
  const registry = new StudioCommandRegistry({
    projectRoot: root,
    kernelCliPath: resolve('target/debug/kernelctl.exe'),
  });
  const writes: Array<{
    paths: string[];
    expected: Record<string, string | null> | undefined;
    fingerprint: string | undefined;
  }> = [];
  const apply = registry.applyApprovedFiles.bind(registry);
  registry.applyApprovedFiles = (...args) => {
    writes.push({
      paths: args[1].map((f) => f.path),
      expected: args[2],
      fingerprint: args[3],
    });
    return apply(...args);
  };
  const store = SharedAssetStore.initialize(join(dir, 'library'));
  const connections = new LibraryConnectionRegistry(join(dir, 'preferences'));
  connections.connect(
    { libraryId: store.libraryId, root: store.root, name: 'Neutral' },
    null,
  );
  const abort = new AbortController();
  let current = true;
  const executable = join(dir, 'backend.exe'),
    font = join(dir, 'font.ttf');
  writeFileSync(executable, 'backend identity only; never executed');
  writeFileSync(font, 'font identity only; never decoded');
  const controller = new SharedAssetController({
    storageRoot: connections.root,
    inspectorExecutable: executable,
    uiFontPath: font,
    project: () => ({
      root,
      registry,
      signal: abort.signal,
      isCurrent: () => current,
    }),
    trash: async () => {
      throw Error('Not exercised');
    },
  });
  let prepared: Prepared;
  // Only the worker result boundary is controlled. Controller registration,
  // confirmation, native authoring validators, lock, disk transaction and undo are real.
  (controller as unknown as { execute: () => Promise<Prepared> }).execute =
    async () => prepared;
  const prepare = async (
    before: FileState[],
    after: FileState[],
    backend = false,
  ) => {
    const fingerprint = workspaceFingerprint(root);
    prepared = {
      fingerprint,
      plan: {
        before,
        after,
        label: 'Scoped shared import',
        message: 'Controlled worker plan',
        data: {
          libraryId: store.libraryId,
          assetId,
          name: 'Neutral',
          revision: 1,
          releaseHash,
          resourceId: 'mesh:neutral',
          kind: 'model',
          files: [],
          assets: {},
          runtime: {},
          identities: {},
        },
      },
      ...(backend
        ? {
            candidateAdmission: {
              version: 'shared-asset-version-candidate/1' as const,
              sourceFingerprint: fingerprint,
              capturedSourceHash: fingerprint,
              candidateHash: fingerprint,
              packageHash: 'b'.repeat(64),
              backendIdentity: nativeUiBackendIdentityV2({
                imageInspectorExecutable: executable,
                uiFontPath: font,
              }),
            },
          }
        : {}),
    };
    return controller.prepareImport(store.libraryId, {
      assetId,
      revision: 1,
      releaseHash,
      expectedInstalledHash: null,
    });
  };
  return {
    root,
    registry,
    controller,
    prepare,
    writes,
    abort,
    executable,
    switchProject: () => {
      current = false;
    },
    close: () => {
      controller.dispose();
      registry.dispose();
    },
  };
}
const checks: Array<{ id: string; status: string; error?: string }> = [];
async function check(id: string, body: () => Promise<void>) {
  if (
    process.argv.includes('--alias-baseline') &&
    id !== 'windows-case-alias-readonly-guard-refused'
  )
    return;
  try {
    await body();
    checks.push({ id, status: 'PASS' });
  } catch (error) {
    checks.push({ id, status: 'FAIL', error: String(error) });
  }
}
const before = [
  state('notes/change.txt', 'before'),
  state(invalidPrefab, '{}'),
];
const after = [
  state('notes/change.txt', 'after'),
  state(invalidPrefab, Buffer.from('{}').toString('base64'), 'base64'),
];
await check('unchanged-invalid-prefab-not-written-or-validated', async () => {
  const f = fixture('unchanged');
  try {
    const review = await f.prepare(before, after);
    assert.deepEqual(review.files, [
      { path: 'notes/change.txt', action: 'modify' },
    ]);
    assert(f.controller.confirmImport(review.token).transactionId);
    assert.deepEqual(
      f.writes[0]!.paths,
      review.files.map((x) => x.path),
    );
    assert.equal(f.writes[0]!.expected![invalidPrefab], hash('{}'));
    assert.equal(readFileSync(join(f.root, invalidPrefab), 'utf8'), '{}');
    assert.equal(
      readFileSync(join(f.root, 'notes/change.txt'), 'utf8'),
      'after',
    );
  } finally {
    f.close();
  }
});
if (!process.argv.includes('--baseline')) {
  await check(
    'changed-invalid-prefab-refuses-without-partial-write',
    async () => {
      const f = fixture('invalid-change');
      try {
        const fingerprint = workspaceFingerprint(f.root);
        const review = await f.prepare(before, [
          state('notes/change.txt', 'after'),
          state(invalidPrefab, '{"invalid":true}'),
        ]);
        code(
          () => f.controller.confirmImport(review.token),
          'NATIVE_PREFAB_INVALID',
        );
        assert.equal(workspaceFingerprint(f.root), fingerprint);
        code(
          () => f.controller.confirmImport(review.token),
          'ASSET_LIBRARY_INVALID',
        );
      } finally {
        f.close();
      }
    },
  );
  await check(
    'readonly-guard-and-unlisted-binary-changes-rejected-by-full-fingerprint',
    async () => {
      for (const path of [invalidPrefab, 'assets/unrelated.bin']) {
        const f = fixture(
          path === invalidPrefab ? 'guard-race' : 'binary-race',
        );
        try {
          const review = await f.prepare(before, after);
          put(f.root, path, 'changed after review');
          const changed = workspaceFingerprint(f.root);
          code(
            () => f.controller.confirmImport(review.token),
            'CHANGESET_BASE_CHANGED',
          );
          assert.equal(workspaceFingerprint(f.root), changed);
          assert.equal(
            readFileSync(join(f.root, 'notes/change.txt'), 'utf8'),
            'before',
          );
        } finally {
          f.close();
        }
      }
    },
  );
  await check(
    'add-modify-remove-base64-review-equals-write-set-and-undo',
    async () => {
      const f = fixture('mixed');
      try {
        put(f.root, 'notes/remove.txt', 'remove');
        put(f.root, 'assets/same.bin', Buffer.from([0, 255]));
        const initial = workspaceFingerprint(f.root);
        const prior = [
          ...before,
          state('notes/remove.txt', 'remove'),
          state('assets/same.bin', 'AP8=', 'base64'),
          state('assets/new.bin', null),
        ];
        const next = [
          ...after,
          state('notes/remove.txt', null),
          state('assets/same.bin', 'AP8=', 'base64'),
          state('assets/new.bin', 'Af4=', 'base64'),
        ];
        const review = await f.prepare(prior, next);
        assert.deepEqual(review.files, [
          { path: 'notes/change.txt', action: 'modify' },
          { path: 'notes/remove.txt', action: 'remove' },
          { path: 'assets/new.bin', action: 'add' },
        ]);
        f.controller.confirmImport(review.token);
        assert.deepEqual(
          f.writes[0]!.paths,
          review.files.map((x) => x.path),
        );
        assert.equal(Object.keys(f.writes[0]!.expected!).length, prior.length);
        assert.equal(f.writes[0]!.fingerprint, initial);
        assert.deepEqual(
          readFileSync(join(f.root, 'assets/new.bin')),
          Buffer.from([1, 254]),
        );
        assert(!existsSync(join(f.root, 'notes/remove.txt')));
        // Later unrelated guarded data must neither block undo nor get overwritten.
        put(f.root, invalidPrefab, '{"later":true}');
        f.registry.execute('history.undo', {});
        assert.equal(
          readFileSync(join(f.root, invalidPrefab), 'utf8'),
          '{"later":true}',
        );
        assert.equal(
          readFileSync(join(f.root, 'notes/change.txt'), 'utf8'),
          'before',
        );
        assert.equal(
          readFileSync(join(f.root, 'notes/remove.txt'), 'utf8'),
          'remove',
        );
        assert(!existsSync(join(f.root, 'assets/new.bin')));
        assert.deepEqual(
          readFileSync(join(f.root, 'assets/same.bin')),
          Buffer.from([0, 255]),
        );
      } finally {
        f.close();
      }
    },
  );
  await check(
    'cancel-project-lifetime-and-backend-change-preserve-authored-files',
    async () => {
      for (const kind of ['cancel', 'switch', 'abort', 'backend']) {
        const f = fixture(kind);
        try {
          const review = await f.prepare(before, after, kind === 'backend'),
            fingerprint = workspaceFingerprint(f.root);
          if (kind === 'cancel') f.controller.cancel(review.token);
          else if (kind === 'switch') f.switchProject();
          else if (kind === 'abort') f.abort.abort();
          else writeFileSync(f.executable, 'changed backend');
          code(
            () => f.controller.confirmImport(review.token),
            kind === 'cancel'
              ? 'ASSET_LIBRARY_INVALID'
              : kind === 'backend'
                ? 'NATIVE_UI_BACKEND_CHANGED'
                : 'ASSET_LIBRARY_PROJECT_CHANGED',
          );
          assert.equal(workspaceFingerprint(f.root), fingerprint);
          assert.equal(f.writes.length, 0);
        } finally {
          f.close();
        }
      }
    },
  );
  await check('excluded-readonly-guard-explicitly-refused', async () => {
    const f = fixture('excluded');
    try {
      const path = 'assets/.aigame/guard.wav';
      put(f.root, path, 'old');
      const fingerprint = workspaceFingerprint(f.root);
      put(f.root, path, 'new');
      assert.equal(
        workspaceFingerprint(f.root),
        fingerprint,
        'This directory is outside fingerprint coverage.',
      );
      await assert.rejects(
        f.prepare(
          [...before, state(path, 'new')],
          [...after, state(path, 'new')],
        ),
        (error: unknown) => {
          assert(error instanceof Error);
          assert.equal(
            (error as Error & { code: string }).code,
            'ASSET_LIBRARY_GUARD_SCOPE',
          );
          return true;
        },
      );
      assert.equal(f.writes.length, 0);
      assert.equal(
        readFileSync(join(f.root, 'notes/change.txt'), 'utf8'),
        'before',
      );
    } finally {
      f.close();
    }
  });
  await check('windows-case-alias-readonly-guard-refused', async () => {
    const f = fixture('excluded-case-alias');
    try {
      const physical = 'assets/.aigame/guard.wav';
      const alias = 'assets/.AIGAME/guard.wav';
      put(f.root, physical, 'old');
      assert.equal(readFileSync(join(f.root, alias), 'utf8'), 'old');
      const fingerprint = workspaceFingerprint(f.root);
      put(f.root, physical, 'new');
      assert.equal(readFileSync(join(f.root, alias), 'utf8'), 'new');
      assert.equal(workspaceFingerprint(f.root), fingerprint);
      await assert.rejects(
        f.prepare(
          [...before, state(alias, 'new')],
          [...after, state(alias, 'new')],
        ),
        (error: unknown) => {
          assert(error instanceof Error);
          assert.equal(
            (error as Error & { code: string }).code,
            'ASSET_LIBRARY_GUARD_SCOPE',
          );
          return true;
        },
      );
      assert.equal(f.writes.length, 0);
      assert.equal(
        readFileSync(join(f.root, 'notes/change.txt'), 'utf8'),
        'before',
      );
    } finally {
      f.close();
    }
  });
}
const failed = checks.filter((c) => c.status === 'FAIL').length;
const result = {
  status: failed ? 'FAIL' : 'PASS',
  passed: checks.length - failed,
  failed,
  checks,
  scope:
    'Controlled worker result only; real controller, registry validation, workspace fingerprint/write lock, file transactions and undo. No native/compiler/GPU/window calls or real library release validation.',
};
writeFileSync(output, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify(result));
if (failed) process.exitCode = 1;
