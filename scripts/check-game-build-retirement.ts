import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { ProjectError } from '../studio/contracts/project.ts';
import {
  GAME_BUILD_CLEANUP_OPTIONS,
  prepareGameBuildOutput,
  selectGameBuildOutput,
} from '../studio/workspace/game-build-output.ts';

const root = mkdtempSync(resolve('artifacts/build-retirement-'));
const cases: { name: string; status: 'PASS' | 'FAIL'; error?: string }[] = [];
function run(name: string, check: (project: string, bundle: string) => void) {
  const project = join(root, name);
  const bundle = join(project, 'out/windows-release/package');
  mkdirSync(project, { recursive: true });
  try {
    check(project, bundle);
    cases.push({ name, status: 'PASS' });
  } catch (error) {
    cases.push({
      name,
      status: 'FAIL',
      error: error instanceof Error ? error.stack : String(error),
    });
  }
}
function put(path: string, value = 'keep') {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, value);
}
function io(code: string) {
  return Object.assign(new Error(`injected ${code}`), { code });
}
function failure(action: () => void) {
  let caught: unknown;
  try {
    action();
  } catch (error) {
    caught = error;
  }
  assert(
    caught instanceof ProjectError,
    'retirement must expose a structured failure',
  );
  assert.equal(caught.code, 'BUILD_OUTPUT_CLEANUP_FAILED');
  const details = caught.details as {
    failures: { path: string; code: string; message: string }[];
    originalError?: { code: string; message: string };
  };
  assert(details.failures.length > 0);
  for (const row of details.failures) {
    assert(row.path.startsWith('out/'));
    assert(
      row.code.length > 0 &&
        row.message.length > 0 &&
        row.message.length <= 1024,
    );
  }
  return { error: caught, ...details };
}
function busy(project: string, bundle: string, remove: typeof rmSync = rmSync) {
  put(join(bundle, 'old.txt'), 'old package');
  put(bundle + '.zip', 'old ZIP');
  return selectGameBuildOutput(project, bundle, (path, options) => {
    if (path === bundle) throw io('EPERM');
    remove(path, options);
  });
}

run('partial-bundle-retired-old-zip-preserved', (project, bundle) => {
  put(bundle + '.zip', 'old ZIP');
  put(join(project, 'out/windows-release/unrelated/file'));
  const selected = selectGameBuildOutput(project, bundle);
  put(join(bundle, 'game/textures/partial.bin'), 'partial blob');
  selected.retire(false);
  assert(!existsSync(bundle));
  assert.equal(readFileSync(bundle + '.zip', 'utf8'), 'old ZIP');
  assert.equal(
    readFileSync(join(project, 'out/windows-release/unrelated/file'), 'utf8'),
    'keep',
  );
});

run('started-archive-retired-with-file-only-removal', (project, bundle) => {
  const calls: { path: string; options: unknown }[] = [];
  const selected = selectGameBuildOutput(project, bundle, (path, options) => {
    calls.push({ path: String(path), options });
    rmSync(path, options);
  });
  put(bundle + '.zip', 'partial ZIP');
  selected.retire(true);
  assert(!existsSync(bundle) && !existsSync(bundle + '.zip'));
  assert.deepEqual(calls.at(-1), {
    path: bundle + '.zip',
    options: { ...GAME_BUILD_CLEANUP_OPTIONS, recursive: false },
  });
});

run('busy-bundle-isolated-generation-retired', (project, bundle) => {
  const selected = busy(project, bundle);
  assert(selected.relocated);
  put(join(selected.bundle, 'partial.bin'));
  put(selected.bundle + '.zip', 'new partial ZIP');
  selected.retire(true);
  assert(!existsSync(dirname(selected.bundle)));
  assert.equal(readFileSync(join(bundle, 'old.txt'), 'utf8'), 'old package');
  assert.equal(readFileSync(bundle + '.zip', 'utf8'), 'old ZIP');
});

run('preselection-storage-error-does-not-retire-request', (project, bundle) => {
  put(join(bundle, 'old.txt'));
  const original = io('EIO');
  assert.throws(
    () =>
      selectGameBuildOutput(project, bundle, () => {
        throw original;
      }),
    (error) => error === original,
  );
  assert.equal(readFileSync(join(bundle, 'old.txt'), 'utf8'), 'keep');
  assert.deepEqual(readdirSync(dirname(bundle)), ['package']);
});

run('selection-rejects-live-and-dangling-ancestor-links', (project, bundle) => {
  const outside = join(root, 'outside-selection');
  put(join(outside, 'sentinel'));
  mkdirSync(join(project, 'out'), { recursive: true });
  symlinkSync(outside, join(project, 'out/link'), 'junction');
  symlinkSync(
    join(root, 'absent-selection'),
    join(project, 'out/dangling'),
    'junction',
  );
  for (const path of [
    project,
    dirname(bundle),
    join(project, 'out/link/package'),
    join(project, 'out/dangling/package'),
  ]) {
    assert.throws(() => selectGameBuildOutput(project, path), {
      code: 'BUILD_OUTPUT_UNSAFE',
    });
    assert.throws(() => prepareGameBuildOutput(project, path), {
      code: 'BUILD_OUTPUT_UNSAFE',
    });
  }
  assert.equal(readFileSync(join(outside, 'sentinel'), 'utf8'), 'keep');
  assert(!existsSync(join(root, 'absent-selection')));
});

run(
  'replaced-ordinary-bundle-refused-independent-archive-retired',
  (project, bundle) => {
    const selected = selectGameBuildOutput(project, bundle);
    renameSync(bundle, bundle + '-original');
    put(join(bundle, 'replacement'));
    put(bundle + '.zip', 'owned partial ZIP');
    const result = failure(() => selected.retire(true));
    assert.deepEqual(
      result.failures.map((row) => row.code),
      ['BUILD_OUTPUT_IDENTITY_CONFLICT'],
    );
    assert.equal(readFileSync(join(bundle, 'replacement'), 'utf8'), 'keep');
    assert(existsSync(bundle + '-original'));
    assert(!existsSync(bundle + '.zip'));
  },
);

run(
  'retirement-rejects-replaced-ancestor-and-target-links',
  (project, bundle) => {
    const selected = selectGameBuildOutput(project, bundle);
    const originalParent = dirname(bundle) + '-original';
    renameSync(dirname(bundle), originalParent);
    const outside = join(root, 'outside-retirement');
    put(join(outside, 'package/sentinel'));
    symlinkSync(outside, dirname(bundle), 'junction');
    assert.equal(
      failure(() => selected.retire(false)).failures[0].code,
      'BUILD_OUTPUT_UNSAFE',
    );
    assert.equal(
      readFileSync(join(outside, 'package/sentinel'), 'utf8'),
      'keep',
    );
    assert(existsSync(join(originalParent, 'package/game')));

    const second = join(project, 'out/other/package');
    const target = selectGameBuildOutput(project, second);
    renameSync(second, second + '-original');
    symlinkSync(join(root, 'absent-retirement'), second, 'junction');
    assert.equal(
      failure(() => target.retire(false)).failures[0].code,
      'BUILD_OUTPUT_UNSAFE',
    );
    assert(lstatSync(second).isSymbolicLink());
    assert(!existsSync(join(root, 'absent-retirement')));
  },
);

run(
  'archive-directory-and-link-refused-bundle-still-retired',
  (project, bundle) => {
    for (const linked of [false, true]) {
      const path = bundle + (linked ? '-link' : '-directory');
      const selected = selectGameBuildOutput(project, path);
      const archive = path + '.zip';
      const outside = join(root, 'outside-archive');
      if (linked) {
        put(join(outside, 'sentinel'));
        symlinkSync(outside, archive, 'junction');
      } else put(join(archive, 'sentinel'));
      assert.equal(
        failure(() => selected.retire(true)).failures[0].code,
        'BUILD_OUTPUT_UNSAFE',
      );
      assert(!existsSync(path));
      assert.equal(
        readFileSync(join(linked ? outside : archive, 'sentinel'), 'utf8'),
        'keep',
      );
    }
  },
);

run('bounded-removal-errors-aggregate-and-can-retry', (project, bundle) => {
  let failing = false;
  const failedCalls: { path: string; options: unknown }[] = [];
  const selected = selectGameBuildOutput(project, bundle, (path, options) => {
    if (failing) {
      failedCalls.push({ path: String(path), options });
      throw io('EBUSY');
    }
    rmSync(path, options);
  });
  put(bundle + '.zip', 'partial ZIP');
  failing = true;
  const result = failure(() => selected.retire(true));
  assert.deepEqual(
    result.failures.map((row) => row.code),
    ['EBUSY', 'EBUSY'],
  );
  assert.deepEqual(failedCalls, [
    { path: bundle, options: GAME_BUILD_CLEANUP_OPTIONS },
    {
      path: bundle + '.zip',
      options: { ...GAME_BUILD_CLEANUP_OPTIONS, recursive: false },
    },
  ]);
  failing = false;
  selected.retire(true);
  assert(!existsSync(bundle) && !existsSync(bundle + '.zip'));
});

run('silent-noop-removal-is-not-reported-retired', (project, bundle) => {
  let ignore = false;
  const selected = selectGameBuildOutput(project, bundle, (path, options) => {
    if (!ignore) rmSync(path, options);
  });
  ignore = true;
  assert.equal(
    failure(() => selected.retire(false)).failures[0].code,
    'BUILD_OUTPUT_NOT_RETIRED',
  );
  assert(existsSync(bundle));
  ignore = false;
  selected.retire(false);
  assert(!existsSync(bundle));
});

run(
  'generation-siblings-preserved-only-empty-directory-removed',
  (project, bundle) => {
    const selected = busy(project, bundle);
    const generation = dirname(selected.bundle);
    put(join(generation, 'unowned.txt'));
    const result = failure(() => selected.retire(false));
    assert.equal(result.failures.length, 1);
    assert(['ENOTEMPTY', 'EEXIST'].includes(result.failures[0].code));
    assert(!existsSync(selected.bundle));
    assert.equal(readFileSync(join(generation, 'unowned.txt'), 'utf8'), 'keep');
    rmSync(join(generation, 'unowned.txt'));
    selected.retire(false);
    assert(!existsSync(generation));
    assert(existsSync(bundle));
  },
);

run(
  'selection-generation-failure-cleans-only-fresh-generation',
  (project, bundle) => {
    put(join(bundle, 'old.txt'));
    const original = io('EIO');
    assert.throws(
      () =>
        selectGameBuildOutput(project, bundle, (path) => {
          if (path === bundle) throw io('EPERM');
          throw original;
        }),
      (error) => error === original,
    );
    assert.deepEqual(readdirSync(dirname(bundle)), ['package']);
    assert.equal(readFileSync(join(bundle, 'old.txt'), 'utf8'), 'keep');
  },
);

run(
  'selection-and-cleanup-errors-preserve-original-cause',
  (project, bundle) => {
    put(join(bundle, 'old.txt'));
    const original = io('EIO');
    let firstFresh = true;
    const result = failure(() =>
      selectGameBuildOutput(project, bundle, (path) => {
        if (path === bundle) throw io('EPERM');
        if (firstFresh) {
          firstFresh = false;
          put(join(String(path), 'partial'));
          throw original;
        }
        throw io('EBUSY');
      }),
    );
    assert.equal(result.originalError?.code, 'EIO');
    assert.equal(result.originalError?.message, original.message);
    assert.equal((result.error as Error & { cause?: unknown }).cause, original);
    assert(result.failures.some((row) => row.code === 'EBUSY'));
    assert(
      result.failures.some((row) => ['ENOTEMPTY', 'EEXIST'].includes(row.code)),
    );
    assert.equal(readFileSync(join(bundle, 'old.txt'), 'utf8'), 'keep');
  },
);

run('replaced-generation-is-not-owned', (project, bundle) => {
  const selected = busy(project, bundle);
  const generation = dirname(selected.bundle);
  renameSync(generation, generation + '-original');
  put(join(selected.bundle, 'replacement'));
  put(selected.bundle + '.zip', 'replacement archive');
  const result = failure(() => selected.retire(true));
  assert.equal(result.failures.length, 3);
  assert(
    result.failures.every(
      (row) => row.code === 'BUILD_OUTPUT_IDENTITY_CONFLICT',
    ),
  );
  assert.equal(
    readFileSync(join(selected.bundle, 'replacement'), 'utf8'),
    'keep',
  );
  assert.equal(
    readFileSync(selected.bundle + '.zip', 'utf8'),
    'replacement archive',
  );
  assert(existsSync(generation + '-original'));
});

run(
  'completed-retirement-does-not-own-later-replacement',
  (project, bundle) => {
    const selected = selectGameBuildOutput(project, bundle);
    selected.retire(false);
    put(join(bundle, 'later'));
    selected.retire(false);
    assert.equal(readFileSync(join(bundle, 'later'), 'utf8'), 'keep');
  },
);

const outputArg = process.argv.indexOf('--output');
const output = outputArg < 0 ? undefined : process.argv[outputArg + 1];
assert(outputArg < 0 || output, '--output needs a new result path');
const sources = Object.fromEntries(
  [
    'studio/workspace/game-build-output.ts',
    'scripts/check-game-build-retirement.ts',
    'scripts/check-game-build-output.ts',
    'docs/development/contracts/C11-A2-FAILED-OUTPUT-LIFECYCLE.md',
  ].map((path) => [
    path,
    createHash('sha256').update(readFileSync(path)).digest('hex'),
  ]),
);
const result = {
  status: cases.every((row) => row.status === 'PASS')
    ? 'PASS_SCOPED_CPU'
    : 'FAIL',
  root,
  sources,
  passed: cases.filter((row) => row.status === 'PASS').length,
  failed: cases.filter((row) => row.status === 'FAIL').length,
  ignored: 0,
  cases,
  scope:
    'Real filesystem ownership and retirement; injected removal errors. No native, archive producer or game-build service execution.',
};
if (output) {
  assert(!existsSync(output), 'preserve previous evidence');
  mkdirSync(dirname(resolve(output)), { recursive: true });
  writeFileSync(output, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
}
console.log(JSON.stringify(result, null, 2));
if (result.failed) process.exitCode = 1;
