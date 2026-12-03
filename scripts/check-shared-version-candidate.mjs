import assert from 'node:assert/strict';
import { mock } from 'node:test';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createHash } from 'node:crypto';

// Control only the compiler/native backend boundary. This suite exercises real
// snapshot copying, byte guards, full-candidate handoff and retirement; it does
// not claim successful ordinary compiler or native/GPU admission.
let compile = () => {
  throw Error('Unexpected compile');
};
let calls = 0;
mock.module(
  new URL('../studio/compiler/native-player-package.ts', import.meta.url).href,
  {
    namedExports: {
      compileNativePlayerPackage: (...args) => {
        calls++;
        return compile(...args);
      },
    },
  },
);
mock.module(
  new URL('../studio/compiler/native-ui-backend-v2.ts', import.meta.url).href,
  {
    namedExports: {
      nativeUiBackendIdentityV2: () => 'controlled-backend-identity',
    },
  },
);
const { admitSharedAssetVersionCandidate } =
  await import('../studio/asset-library/version-candidate-admission.ts');
const { workspaceFingerprint } =
  await import('../studio/workspace/workspace-fingerprint.ts');
const base = resolve('artifacts/c11-version-transition-20261106');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'candidate-admission-checks-'));
const cases = [];
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const put = (root, path, value) => {
  const target = join(root, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(
    target,
    typeof value === 'string' ? value : JSON.stringify(value),
  );
};
function fixture() {
  const directory = mkdtempSync(join(output, 'case-'));
  const root = join(directory, 'project'),
    cacheRoot = join(directory, 'cache');
  put(root, 'project.aigame.json', {
    schemaVersion: '1.0.0',
    id: 'project:neutral',
    name: 'Neutral candidate',
    engine: { version: '0.4.0-preview.1', projectFormat: '1.0.0' },
    entry: { scene: 'scenes/main.game.json' },
    templates: [{ id: 'neutral', version: '1' }],
    targets: ['windows'],
    defaultTarget: 'windows',
    capabilities: [],
    paths: {
      assets: 'assets',
      scenes: 'scenes',
      tests: 'tests',
      replays: 'replays',
    },
  });
  put(root, 'scenes/main.game.json', { value: 'old-scene' });
  put(root, 'animations/skins.json', { value: 'old-skin' });
  put(root, 'scripts/untouched.ts', 'export const untouched = 1;');
  const paths = ['scenes/main.game.json', 'animations/skins.json'];
  const before = paths.map((path) => ({
    path,
    content: readFileSync(join(root, path)).toString('base64'),
    encoding: 'base64',
  }));
  const after = paths.map((path, i) => ({
    path,
    content: JSON.stringify({ value: i ? 'new-skin' : 'new-scene' }),
  }));
  const host = {
    cacheRoot,
    inspectorExecutable: resolve('controlled-player.exe'),
    uiFontPath: resolve('controlled-font.ttf'),
  };
  return {
    root,
    cacheRoot,
    host,
    plan: { before, after },
    fingerprint: workspaceFingerprint(root),
  };
}
const clean = (f) => assert.deepEqual(readdirSync(f.cacheRoot), []);
function check(name, body) {
  try {
    body();
    cases.push({ name, status: 'PASS' });
  } catch (error) {
    cases.push({
      name,
      status: 'FAIL',
      error: String(error),
      stack: error.stack,
    });
    process.exitCode = 1;
  }
}
try {
  check(
    'complete-multifile-candidate-preserves-original-and-cleans-scratch',
    () => {
      const f = fixture(),
        start = calls;
      compile = (root, project, scene, version, presentation, backend) => {
        assert.notEqual(root, f.root);
        assert.equal(
          JSON.parse(readFileSync(join(root, 'scenes/main.game.json'))).value,
          'new-scene',
        );
        assert.equal(
          JSON.parse(readFileSync(join(root, 'animations/skins.json'))).value,
          'new-skin',
        );
        assert.equal(
          readFileSync(join(root, 'scripts/untouched.ts'), 'utf8'),
          'export const untouched = 1;',
        );
        assert.equal(project.id, 'project:neutral');
        assert.equal(scene, 'scenes/main.game.json');
        assert.equal(version, '0.4.0-preview.1');
        assert.equal(typeof presentation, 'function');
        assert.deepEqual(backend, {
          imageInspectorExecutable: f.host.inspectorExecutable,
          uiFontPath: f.host.uiFontPath,
        });
        return { payload: { multiFile: true } };
      };
      const result = admitSharedAssetVersionCandidate(
        f.root,
        f.plan,
        f.fingerprint,
        f.host,
      );
      assert.equal(
        result.packageHash,
        hash(JSON.stringify({ multiFile: true })),
      );
      assert.equal(calls, start + 1);
      assert.equal(workspaceFingerprint(f.root), f.fingerprint);
      clean(f);
    },
  );
  check('stale-baseline-and-missing-read-guard-fail-before-compiler', () => {
    const f = fixture(),
      start = calls;
    f.plan.before[0].content = Buffer.from('stale').toString('base64');
    assert.throws(
      () =>
        admitSharedAssetVersionCandidate(f.root, f.plan, f.fingerprint, f.host),
      /守卫已变化/,
    );
    clean(f);
    assert.equal(calls, start);
    const g = fixture();
    g.plan.before.pop();
    assert.throws(
      () =>
        admitSharedAssetVersionCandidate(g.root, g.plan, g.fingerprint, g.host),
      /缺少原文件守卫/,
    );
    clean(g);
    assert.equal(calls, start);
  });
  check('compiler-failure-is-preserved-and-original-is-not-written', () => {
    const f = fixture();
    compile = () => {
      throw Error('CONTROLLED_COMPILE_FAILURE');
    };
    assert.throws(
      () =>
        admitSharedAssetVersionCandidate(f.root, f.plan, f.fingerprint, f.host),
      /CONTROLLED_COMPILE_FAILURE/,
    );
    assert.equal(workspaceFingerprint(f.root), f.fingerprint);
    clean(f);
  });
  check('project-change-during-compile-rejects-returned-success', () => {
    const f = fixture();
    compile = () => {
      put(f.root, 'scripts/untouched.ts', 'external edit');
      return { payload: {} };
    };
    assert.throws(
      () =>
        admitSharedAssetVersionCandidate(f.root, f.plan, f.fingerprint, f.host),
      /项目已变化/,
    );
    assert.equal(
      readFileSync(join(f.root, 'scripts/untouched.ts'), 'utf8'),
      'external edit',
    );
    clean(f);
  });
  check('candidate-change-during-compile-rejects-returned-success', () => {
    const f = fixture();
    compile = (root) => {
      put(root, 'scripts/untouched.ts', 'unexpected mutation');
      return { payload: {} };
    };
    assert.throws(
      () =>
        admitSharedAssetVersionCandidate(f.root, f.plan, f.fingerprint, f.host),
      /候选源码发生变化/,
    );
    assert.equal(workspaceFingerprint(f.root), f.fingerprint);
    clean(f);
  });
  check('cancel-during-compile-drops-success-and-retires-candidate', () => {
    const f = fixture(),
      owner = new AbortController();
    compile = () => {
      owner.abort();
      return { payload: {} };
    };
    assert.throws(
      () =>
        admitSharedAssetVersionCandidate(
          f.root,
          f.plan,
          f.fingerprint,
          f.host,
          owner.signal,
        ),
      (e) => e.code === 'ASSET_LIBRARY_CANCELLED',
    );
    assert.equal(workspaceFingerprint(f.root), f.fingerprint);
    clean(f);
  });
  check('missing-trusted-font-and-project-local-scratch-reject', () => {
    const f = fixture(),
      start = calls;
    assert.throws(
      () =>
        admitSharedAssetVersionCandidate(f.root, f.plan, f.fingerprint, {
          ...f.host,
          uiFontPath: 'relative.ttf',
        }),
      /宿主缓存、解码器和字体/,
    );
    assert.throws(
      () =>
        admitSharedAssetVersionCandidate(f.root, f.plan, f.fingerprint, {
          ...f.host,
          cacheRoot: f.root,
        }),
      /原项目之外/,
    );
    assert.equal(calls, start);
    assert.equal(workspaceFingerprint(f.root), f.fingerprint);
  });
} finally {
  mock.restoreAll();
  const result = {
    scope: 'CONTROLLED_COMPILER_BOUNDARY_ONLY',
    native: 'NOT_RUN',
    cases,
    passed: cases.filter((c) => c.status === 'PASS').length,
    failed: cases.filter((c) => c.status === 'FAIL').length,
  };
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(result, null, 2) + '\n',
  );
  console.log(JSON.stringify({ output, ...result }));
}
