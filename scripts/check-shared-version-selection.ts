import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type {
  LibraryImportReview,
  LibraryManagerApi,
} from '../studio/contracts/library-manager.ts';
import type { SharedAssetVersionDiscovery } from '../studio/contracts/shared-asset-versions.ts';
import {
  assertVersionDiscovery,
  prepareVersionSelection,
  versionChangeForSelection,
  type VersionSelectionIdentity,
} from '../studio/electron/renderer/features/shared-assets/shared-version-selection.ts';
import { PreviewRequestOwner } from '../studio/electron/renderer/features/shared-assets/preview-request-owner.ts';

const out = resolve(
  process.argv[2] ?? `artifacts/shared-version-ui-${Date.now()}`,
);
assert(!existsSync(out), 'fresh evidence directory required');
mkdirSync(out, { recursive: true });
const cases: Array<{ name: string; passed: boolean; error?: string }> = [];
async function check(name: string, body: () => void | Promise<void>) {
  try {
    await body();
    cases.push({ name, passed: true });
  } catch (error) {
    cases.push({ name, passed: false, error: String(error) });
  }
}
const identity: VersionSelectionIdentity = {
  libraryId: 'library:neutral',
  assetId: 'asset:effect',
  kind: 'effect',
  installedReleaseHash: '1'.repeat(64),
};
const target = { revision: 2, releaseHash: '2'.repeat(64) };
function fixture(): SharedAssetVersionDiscovery {
  return {
    version: 'shared-asset-version-instances/1',
    ...identity,
    scene: {
      path: 'scenes/main.scene.json',
      name: '中性场景',
      sourceHash: '3'.repeat(64),
    },
    scope: 'current-runtime-scene',
    conflicts: [],
    candidates: ['effect:a', 'effect:b'].map((instanceId) => ({
      instanceId,
      label: instanceId,
      selection: {
        kind: 'effect',
        scenePath: 'scenes/main.scene.json',
        expectedSceneHash: '3'.repeat(64),
        instanceId,
        expectedSourceHash: '4'.repeat(64),
        systemId: 'system:game',
        expectedModuleHash: '5'.repeat(64),
        expectedBindingHash: '6'.repeat(64),
        expectedFrameworkHash: '7'.repeat(64),
        slots: { 'cue:dust': 2 },
        busId: 'bus:effects',
      },
    })),
  };
}
function review(): LibraryImportReview {
  return {
    intent: 'import',
    token: 'token:review',
    projectRoot: 'D:/neutral',
    name: 'Neutral',
    libraryId: identity.libraryId,
    assetId: identity.assetId,
    ...target,
    resourceId: 'effect:neutral',
    bytes: 100,
    dependencies: 1,
    files: [{ path: 'scenes/main.scene.json', action: 'modify' }],
    versionChangeReview: {
      version: 'shared-asset-version-review/1',
      from: { revision: 1, releaseHash: identity.installedReleaseHash },
      to: target,
      instances: [
        {
          kind: 'effect',
          instanceId: 'effect:b',
          previousSourceHash: '4'.repeat(64),
          nextSourceHash: '8'.repeat(64),
        },
      ],
      savedGames: 'source-revision-validation-required',
    },
  };
}
function apiFixture() {
  const inputs: Array<Parameters<LibraryManagerApi['prepareImport']>> = [];
  const cancelled: string[] = [];
  let value = review();
  let gate = Promise.resolve();
  const api: Pick<LibraryManagerApi, 'prepareImport' | 'cancel'> = {
    prepareImport: async (...args) => {
      inputs.push(args);
      await gate;
      return { ok: true, value };
    },
    cancel: async (token) => {
      cancelled.push(token);
      return { ok: true, value: undefined };
    },
  };
  return {
    api,
    inputs,
    cancelled,
    reply: (next: LibraryImportReview) => {
      value = next;
    },
    wait: (next: Promise<void>) => {
      gate = next;
    },
  };
}

await check(
  'instances-start-unselected-and-only-explicit-typed-guards-are-copied',
  () => {
    const value = fixture(),
      before = structuredClone(value);
    assert.throws(
      () => versionChangeForSelection(value, [], identity),
      /明确勾选/,
    );
    const selected = versionChangeForSelection(value, ['effect:b'], identity)!;
    assert.deepEqual(selected, {
      version: 'shared-asset-version-change/1',
      instances: [value.candidates[1].selection],
    });
    assert.notEqual(selected.instances[0], value.candidates[1].selection);
    selected.instances[0].expectedSceneHash = 'f'.repeat(64);
    assert.deepEqual(value, before);
    const animation = fixture();
    animation.kind = 'animation';
    animation.candidates = [
      {
        instanceId: 'animation:actor',
        label: '角色',
        selection: {
          kind: 'animation',
          instanceId: 'animation:actor',
          scenePath: animation.scene.path,
          expectedSceneHash: animation.scene.sourceHash,
          expectedSourceHash: '4'.repeat(64),
          clockKey: { object: 'object:clock', component: 'animation:clock' },
          skinKeys: [{ object: 'object:body', component: 'animation:skin' }],
          expectedClockCatalogHash: '5'.repeat(64),
          expectedSkinCatalogHash: '6'.repeat(64),
        },
      },
    ];
    assert.deepEqual(
      versionChangeForSelection(animation, ['animation:actor'], {
        ...identity,
        kind: 'animation',
      })!.instances,
      [animation.candidates[0].selection],
    );
  },
);
await check(
  'discovery-rejects-wrong-owner-source-kind-duplicate-and-stale-scene',
  () => {
    for (const key of [
      'libraryId',
      'assetId',
      'installedReleaseHash',
    ] as const) {
      const value = fixture();
      value[key] += '-old';
      assert.throws(() => assertVersionDiscovery(value, identity), /不匹配/);
    }
    const kind = fixture();
    kind.kind = 'animation';
    assert.throws(() => assertVersionDiscovery(kind, identity), /不匹配/);
    const duplicate = fixture();
    duplicate.candidates.push(structuredClone(duplicate.candidates[0]));
    assert.throws(
      () => assertVersionDiscovery(duplicate, identity),
      /重复或失效/,
    );
    const stale = fixture();
    stale.candidates[1].selection.expectedSceneHash = 'a'.repeat(64);
    assert.throws(() => assertVersionDiscovery(stale, identity), /重复或失效/);
  },
);
await check(
  'conflicts-never-fall-back-to-resource-only-and-empty-discovery-is-explicit',
  () => {
    const conflict = fixture();
    conflict.candidates = [];
    conflict.conflicts.push({
      instanceId: null,
      path: 'scripts/effects/modified.ts',
      code: 'ASSET_LIBRARY_LOCAL_CONFLICT',
      message: 'Modified module',
    });
    assert.throws(
      () => versionChangeForSelection(conflict, [], identity),
      /冲突/,
    );
    const empty = fixture();
    empty.candidates = [];
    assert.equal(versionChangeForSelection(empty, [], identity), undefined);
    assert.throws(
      () => versionChangeForSelection(empty, ['effect:a'], identity),
      /失效/,
    );
    assert.throws(
      () =>
        versionChangeForSelection(
          fixture(),
          ['effect:a', 'effect:a'],
          identity,
        ),
      /失效/,
    );
  },
);
await check(
  'upgrade-and-rollback-prepare-exact-target-with-selected-instances-only',
  async () => {
    for (const revision of [2, 1]) {
      const f = apiFixture(),
        destination = { revision, releaseHash: String(revision).repeat(64) };
      const current = { ...identity, installedReleaseHash: '3'.repeat(64) },
        discovery = fixture();
      discovery.installedReleaseHash = current.installedReleaseHash;
      const returned = review();
      returned.revision = revision;
      returned.releaseHash = destination.releaseHash;
      returned.versionChangeReview!.to = destination;
      returned.versionChangeReview!.from = {
        revision: 3,
        releaseHash: current.installedReleaseHash,
      };
      f.reply(returned);
      assert.equal(
        await prepareVersionSelection(
          f.api,
          current,
          destination,
          discovery,
          ['effect:b'],
          () => true,
        ),
        returned,
      );
      assert.equal(f.inputs.length, 1);
      assert.deepEqual(f.inputs[0], [
        identity.libraryId,
        {
          assetId: identity.assetId,
          ...destination,
          expectedInstalledHash: current.installedReleaseHash,
          versionChange: {
            version: 'shared-asset-version-change/1',
            instances: [discovery.candidates[1].selection],
          },
        },
      ]);
      assert.deepEqual(f.cancelled, []);
    }
  },
);
await check(
  'selection-replacement-and-unmount-retire-late-review-token-without-installing',
  async () => {
    for (const boundary of ['replace', 'close']) {
      const f = apiFixture(),
        owner = new PreviewRequestOwner();
      let release!: () => void;
      f.wait(
        new Promise<void>((done) => {
          release = done;
        }),
      );
      const current = owner.current();
      const pending = prepareVersionSelection(
        f.api,
        identity,
        target,
        fixture(),
        ['effect:b'],
        current,
      );
      if (boundary === 'close') owner.close();
      else owner.begin();
      release();
      assert.equal(await pending, null);
      assert.deepEqual(f.cancelled, ['token:review']);
      assert.equal(
        await prepareVersionSelection(
          f.api,
          identity,
          target,
          fixture(),
          ['effect:b'],
          current,
        ),
        null,
      );
      assert.equal(f.inputs.length, 1);
    }
  },
);
await check(
  'wrong-review-or-missing-migration-retired-and-host-errors-remain-visible',
  async () => {
    for (const mutate of [
      (v: LibraryImportReview) => {
        v.assetId = 'asset:other';
      },
      (v: LibraryImportReview) => {
        delete v.versionChangeReview;
      },
      (v: LibraryImportReview) => {
        v.versionChangeReview!.instances[0].instanceId = 'effect:a';
      },
    ]) {
      const f = apiFixture(),
        value = review();
      mutate(value);
      f.reply(value);
      await assert.rejects(
        () =>
          prepareVersionSelection(
            f.api,
            identity,
            target,
            fixture(),
            ['effect:b'],
            () => true,
          ),
        /不匹配/,
      );
      assert.deepEqual(f.cancelled, ['token:review']);
    }
    const f = apiFixture();
    f.api.prepareImport = async () => ({
      ok: false,
      error: { code: 'ASSET_LIBRARY_LOCAL_CONFLICT', message: 'Local edit' },
    });
    await assert.rejects(
      () =>
        prepareVersionSelection(
          f.api,
          identity,
          target,
          fixture(),
          ['effect:b'],
          () => true,
        ),
      /ASSET_LIBRARY_LOCAL_CONFLICT/,
    );
    assert.deepEqual(f.cancelled, []);
  },
);
await check(
  'rendered-form-and-review-explain-explicit-selection-version-and-save-boundary',
  async () => {
    // Pure React server render, not an Electron or interaction/geometry claim.
    const folder = resolve('studio/electron/renderer/features/shared-assets');
    const emitted = new Map<string, string>();
    for (const name of ['AssetVersionChangeForm', 'AssetVersionChangeReview']) {
      const source = readFileSync(join(folder, name + '.tsx'), 'utf8');
      const code = ts.transpileModule(source, {
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          jsx: ts.JsxEmit.ReactJSX,
          target: ts.ScriptTarget.ES2022,
        },
      }).outputText;
      const dest = join(out, name + '.mjs');
      writeFileSync(
        dest,
        code.replace(/from ['"]\.\/([^'"]+)['"]/g, (_all, file: string) => {
          const local =
            emitted.get(file.replace(/\.tsx$/, '')) ?? join(folder, file);
          return `from ${JSON.stringify(pathToFileURL(local).href)}`;
        }),
      );
      emitted.set(name, dest);
    }
    const originalWindow = Object.getOwnPropertyDescriptor(
      globalThis,
      'window',
    );
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: { aiGameStudio: { assetLibraries: {} } },
    });
    try {
      const form = await import(
        pathToFileURL(emitted.get('AssetVersionChangeForm')!).href
      );
      const view = await import(
        pathToFileURL(emitted.get('AssetVersionChangeReview')!).href
      );
      const html = renderToStaticMarkup(
        createElement(form.AssetVersionChangeForm, {
          identity,
          fromRevision: 3,
          target: { revision: 1, releaseHash: '1'.repeat(64) },
          busy: false,
          run: async () => {},
          onPrepared: () => {},
        }),
      );
      assert.match(html, /回退项目素材版本/);
      assert.match(html, /项目 r3 → 所选库版本 r1/);
      assert.match(html, /检查已应用实例/);
      assert.match(html, /旧存档仍按项目源版本校验，版本不匹配会拒绝加载/);
      assert.doesNotMatch(html, /type="checkbox"|审核所选实例版本切换/);
      const reviewed = renderToStaticMarkup(
        createElement(view.AssetVersionChangeReview, {
          value: review().versionChangeReview,
        }),
      );
      assert.match(reviewed, /effect:b/);
      assert.match(reviewed, /项目版本 r1 → r2/);
      assert.match(reviewed, /不会回滚运行中的物理状态/);
      assert.match(reviewed, /选择旧库版本也不等同于恢复原项目的全部文件/);
      writeFileSync(join(out, 'initial-form.html'), html);
      writeFileSync(join(out, 'review.html'), reviewed);
    } finally {
      if (originalWindow)
        Object.defineProperty(globalThis, 'window', originalWindow);
      else Reflect.deleteProperty(globalThis, 'window');
    }
  },
);
const result = {
  scope:
    'Pure selection/lifecycle logic and React static markup; Electron/native/GPU NOT_RUN',
  passed: cases.filter((row) => row.passed).length,
  failed: cases.filter((row) => !row.passed).length,
  ignored: 0,
  cases,
};
writeFileSync(join(out, 'result.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
if (result.failed) process.exitCode = 1;
