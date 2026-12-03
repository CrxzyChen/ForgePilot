import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { PlayerSaveStore } from '../studio/runtime-host/player-save-store.ts';

const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const cases = [
  'partial-write',
  'flush',
  'close',
  'rename',
  'rename-and-unlink',
  'write-and-close',
  'success',
];
if (process.argv[2] === '--case') {
  const mode = process.argv[3]!,
    root = process.argv[4]!;
  fs.mkdirSync(root, { recursive: true });
  const store = new PlayerSaveStore(root, 'fixture:io-fault');
  store.write('slot', 1, { tick: 1, state: 'old' });
  const slot = join(root, 'slot.json');
  const before = fs.readFileSync(slot);
  const original = {
    openSync: fs.openSync,
    writeFileSync: fs.writeFileSync,
    fsyncSync: fs.fsyncSync,
    closeSync: fs.closeSync,
    renameSync: fs.renameSync,
    unlinkSync: fs.unlinkSync,
  };
  let fd: number | undefined;
  const trace: string[] = [];
  const fail = (stage: string): never => {
    trace.push(`fail:${stage}`);
    throw Object.assign(Error(`Injected ${stage}`), { code: 'EIO' });
  };
  let caught: unknown;
  try {
    fs.openSync = ((...args: Parameters<typeof fs.openSync>) => {
      const result = original.openSync(...args);
      if (String(args[0]).endsWith('.tmp')) fd = result;
      return result;
    }) as typeof fs.openSync;
    fs.writeFileSync = ((
      file: Parameters<typeof fs.writeFileSync>[0],
      data: Parameters<typeof fs.writeFileSync>[1],
      options?: Parameters<typeof fs.writeFileSync>[2],
    ) => {
      if (
        file === fd &&
        (mode === 'partial-write' || mode === 'write-and-close')
      ) {
        assert(typeof data === 'string');
        original.writeFileSync(file, data.slice(0, 10), options);
        fail('write');
      }
      return original.writeFileSync(file, data, options);
    }) as typeof fs.writeFileSync;
    fs.fsyncSync = (handle: number) => {
      if (handle === fd && mode === 'flush') fail('flush');
      return original.fsyncSync(handle);
    };
    fs.closeSync = (handle: number) => {
      if (handle === fd && (mode === 'close' || mode === 'write-and-close'))
        fail('close');
      original.closeSync(handle);
      if (handle === fd) fd = undefined;
    };
    fs.renameSync = (from, to) => {
      if (mode === 'rename' || mode === 'rename-and-unlink') fail('rename');
      original.renameSync(from, to);
    };
    fs.unlinkSync = (path) => {
      if (mode === 'rename-and-unlink') fail('unlink');
      original.unlinkSync(path);
    };
    syncBuiltinESMExports();
    try {
      store.write('slot', 1, { tick: 2, state: 'new' });
    } catch (error) {
      caught = error;
    }
  } finally {
    Object.assign(fs, original);
    syncBuiltinESMExports();
    if (fd !== undefined) original.closeSync(fd);
  }
  const after = fs.readFileSync(slot);
  const loaded = new PlayerSaveStore(root, 'fixture:io-fault').read('slot');
  const error = caught as
    | { code?: string; message?: string; details?: unknown }
    | undefined;
  const record = {
    mode,
    trace,
    error: error
      ? { code: error.code, message: error.message, details: error.details }
      : null,
    before: sha(before),
    after: sha(after),
    loaded,
    temporaryFiles: fs.readdirSync(root).filter((p) => p.endsWith('.tmp')),
  };
  fs.writeFileSync(join(root, 'case.json'), JSON.stringify(record, null, 2));
  assert.equal(loaded.status, 'loaded');
  if (mode === 'success') {
    assert.equal(caught, undefined);
    assert.notEqual(record.before, record.after);
    assert.deepEqual(loaded.status === 'loaded' && loaded.data, {
      tick: 2,
      state: 'new',
    });
  } else {
    assert.equal(record.before, record.after);
    assert.deepEqual(loaded.status === 'loaded' && loaded.data, {
      tick: 1,
      state: 'old',
    });
    assert.equal(error?.code, 'SAVE_WRITE_FAILED');
    if (['close', 'rename-and-unlink', 'write-and-close'].includes(mode)) {
      const details = error?.details as {
        cause: string;
        cleanupFailures: Array<{ operation: string; error: string }>;
      };
      assert(details.cause.includes(trace[0]!.slice('fail:'.length)));
      assert(
        details.cleanupFailures.some(
          (item) =>
            item.operation ===
            (mode === 'rename-and-unlink' ? 'remove-temporary' : 'close'),
        ),
      );
    } else {
      assert.equal(record.temporaryFiles.length, 0);
    }
  }
} else {
  const base = resolve('artifacts/r10-save-io-faults-v1');
  fs.mkdirSync(base, { recursive: true });
  const output = fs.mkdtempSync(join(base, 'run-'));
  const files = [
    'scripts/check-r10-save-io-faults.ts',
    'studio/runtime-host/player-save-store.ts',
    'docs/testing/R10-SAVE-IO-FAULTS-v1.json',
  ];
  const hashes = Object.fromEntries(
    files.map((p) => [p, sha(fs.readFileSync(p))]),
  );
  const results = cases.map((mode) => {
    const root = join(output, mode);
    const child = spawnSync(
      process.execPath,
      [resolve('scripts/check-r10-save-io-faults.ts'), '--case', mode, root],
      { encoding: 'utf8', windowsHide: true, timeout: 15000 },
    );
    fs.writeFileSync(join(output, `${mode}.txt`), child.stdout + child.stderr);
    return {
      mode,
      exitCode: child.status,
      record: fs.existsSync(join(root, 'case.json'))
        ? JSON.parse(fs.readFileSync(join(root, 'case.json'), 'utf8'))
        : null,
    };
  });
  const hashesVerified = files.every(
    (p) => sha(fs.readFileSync(p)) === hashes[p],
  );
  const status =
    results.every((r) => r.exitCode === 0) && hashesVerified ? 'PASS' : 'FAIL';
  fs.writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      { status, qualification: 'NOT_RUN', hashes, hashesVerified, results },
      null,
      2,
    ),
  );
  console.log(status, 'save filesystem fault matrix', output);
  assert.equal(status, 'PASS');
}
