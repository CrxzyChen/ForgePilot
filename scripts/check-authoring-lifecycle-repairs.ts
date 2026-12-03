/// <reference types="node" />
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
import { DocumentSession } from '../studio/electron/renderer/features/documents/document-session.ts';
import { ownWorkbenchRuntimeSubscription } from '../studio/electron/renderer/workbench-project-close.ts';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';

const output = resolve(
  process.argv[2] ??
    mkdtempSync(resolve('artifacts/authoring-lifecycle-repairs-')),
);
mkdirSync(output, { recursive: true });
const paths = [
  'studio/electron/renderer/Workbench.tsx',
  'studio/electron/renderer/App.tsx',
  'studio/electron/renderer/features/documents/document-session.ts',
  'studio/electron/renderer/workbench-project-close.ts',
  import.meta.filename,
];
const sources = Object.fromEntries(
  paths.map((path) => [
    path,
    createHash('sha256').update(readFileSync(path)).digest('hex'),
  ]),
);
const parsed = (path: string) =>
  ts.createSourceFile(
    path,
    readFileSync(path, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
const workbench = parsed(paths[0]),
  app = parsed(paths[1]);
function variable(file: ts.SourceFile, name: string): ts.Expression {
  let found: ts.Expression | undefined;
  function visit(node: ts.Node) {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === name &&
      node.initializer
    )
      found = node.initializer;
    ts.forEachChild(node, visit);
  }
  visit(file);
  assert(found, `Missing ${name}`);
  return found;
}
function originalFunction(
  node: ts.Expression,
  file: ts.SourceFile,
  ports: Record<string, unknown>,
) {
  const text = ts.transpileModule(`const callback = ${node.getText(file)};`, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
    },
  }).outputText;
  return vm.runInNewContext('(()=>{' + text + '\nreturn callback;})()', ports);
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((r, j) => {
    resolve = r;
    reject = j;
  });
  return { resolve, reject, promise };
}
const tab = {
  path: 'scripts/review.ts',
  title: 'review.ts',
  kind: 'code' as const,
  pinned: false,
};
function setup(source = 'base') {
  const session = new DocumentSession([tab]);
  session.installRead(tab.path, session.generation(tab.path), {
    source,
    hash: 'base-hash',
  });
  return session;
}
function edit(session: DocumentSession, source: string) {
  session.updateBuffers((v) => ({
    ...v,
    [tab.path]: { ...v[tab.path], source },
  }));
}
const results: { name: string; status: 'PASS' | 'FAIL'; error?: string }[] = [];
async function check(name: string, work: () => unknown) {
  try {
    await work();
    results.push({ name, status: 'PASS' });
  } catch (error) {
    results.push({
      name,
      status: 'FAIL',
      error: error instanceof Error ? error.stack : String(error),
    });
    throw error;
  }
}
const tick = () => new Promise<void>((r) => setImmediate(r));

function closeFixture(
  session: DocumentSession,
  discard: boolean,
  close: () => Promise<void> = async () => {},
) {
  const calls = {
    confirm: 0,
    close: 0,
    unsubscribe: 0,
    cancelHandoff: 0,
    busy: false,
    errors: [] as string[],
  };
  const owner = ownWorkbenchRuntimeSubscription(() => () => {
    calls.unsubscribe++;
  });
  const runtimeSubscription = { current: owner };
  const run = originalFunction(variable(workbench, 'closeProject'), workbench, {
    runtimeSubscription,
    documentSession: session,
    sourceHandoff: {
      cancel: () => {
        calls.cancelHandoff++;
      },
    },
    setProjectClosing: (v: boolean) => {
      calls.busy = v;
    },
    onClose: async () => {
      calls.close++;
      await close();
    },
    onError: (e: string) => calls.errors.push(e),
    window: {
      confirm: () => {
        calls.confirm++;
        return discard;
      },
    },
  });
  return { run, calls, owner };
}

let overwrite: ts.Expression | undefined;
function findOverwrite(node: ts.Node) {
  if (
    ts.isJsxElement(node) &&
    node.openingElement.tagName.getText(workbench) === 'button' &&
    node.children.some(
      (child) =>
        ts.isJsxText(child) && child.text.trim() === '用编辑器版本覆盖',
    )
  ) {
    const attr = node.openingElement.attributes.properties.find(
      (a) => ts.isJsxAttribute(a) && a.name.getText(workbench) === 'onClick',
    );
    if (
      attr &&
      ts.isJsxAttribute(attr) &&
      attr.initializer &&
      ts.isJsxExpression(attr.initializer)
    )
      overwrite = attr.initializer.expression;
  }
  ts.forEachChild(node, findOverwrite);
}
findOverwrite(workbench);
assert(overwrite);
function conflictFixture() {
  const session = setup();
  session.updateBuffers((v) => ({
    ...v,
    [tab.path]: {
      ...v[tab.path],
      source: 'selected overwrite',
      externalConflict: true,
      externalSource: 'external',
      externalHash: 'external-hash',
    },
  }));
  const wait = deferred<void>(),
    tasks: Promise<void>[] = [],
    errors: string[] = [];
  let busy = false,
    writes = 0;
  const guardedBase = originalFunction(
    variable(workbench, 'guarded'),
    workbench,
    {
      setBusy: (v: boolean) => {
        busy = v;
      },
      onError: (v: string | null) => {
        if (v) errors.push(v);
      },
      appendConsole: () => {},
      setBottomPanel: () => {},
    },
  );
  const guarded = (work: () => Promise<void>) => {
    const task = guardedBase(work);
    tasks.push(task);
    return task;
  };
  const window = {
    aiGameStudio: {
      workspace: {
        readText: async () => ({
          ok: true,
          value: {
            path: tab.path,
            source: 'selected overwrite',
            hash: 'saved-hash',
          },
        }),
      },
    },
  };
  const unwrap = (r: { value: unknown }) => r.value;
  const run = originalFunction(overwrite!, workbench, {
    guarded,
    documentSession: session,
    activeTab: tab,
    activeBuffer: session.getSnapshot().buffers[tab.path],
    workspace: { root: 'fixture' },
    window,
    unwrap,
    execute: async () => {
      writes++;
      await wait.promise;
    },
  });
  const openFile = originalFunction(
    variable(workbench, 'openFile'),
    workbench,
    {
      documentKind: () => 'code',
      documentSession: session,
      window,
      unwrap,
      guarded,
    },
  );
  return {
    session,
    wait,
    run,
    openFile,
    errors,
    tasks,
    busy: () => busy,
    writes: () => writes,
  };
}

try {
  await check(
    'cancel-project-close-preserves-draft-and-runtime-subscription',
    async () => {
      const session = setup();
      edit(session, 'unsaved');
      const f = closeFixture(session, false),
        before = session.getSnapshot();
      f.run();
      await tick();
      assert.equal(f.calls.confirm, 1);
      assert.equal(f.calls.close, 0);
      assert.equal(f.calls.unsubscribe, 0);
      assert.equal(f.calls.cancelHandoff, 0);
      assert.equal(session.getSnapshot(), before);
      assert(session.isCurrent(tab.path, session.generation(tab.path)));
      f.owner.dispose();
      session.dispose();
    },
  );
  await check(
    'confirmed-project-close-freezes-new-edits-and-is-single-flight',
    async () => {
      const session = setup();
      edit(session, 'discard explicitly');
      const finish = deferred<void>(),
        f = closeFixture(session, true, () => finish.promise);
      f.run();
      f.run();
      await tick();
      assert.equal(f.calls.confirm, 1);
      assert.equal(f.calls.close, 1);
      assert.equal(f.calls.unsubscribe, 1);
      assert.equal(f.calls.cancelHandoff, 1);
      assert.equal(f.calls.busy, true);
      const before = session.getSnapshot();
      edit(session, 'late edit');
      assert.equal(session.getSnapshot(), before);
      let writes = 0;
      assert.equal(
        await session.save(tab.path, before.buffers[tab.path], async () => {
          writes++;
          return { source: 'late', hash: 'late' };
        }),
        false,
      );
      assert.equal(writes, 0);
      assert.throws(() => session.beginValidation(tab.path, 'base'), /CLOSING/);
      assert.equal(
        session.close([tab.path], () => true),
        false,
      );
      finish.resolve();
      await tick();
      f.owner.dispose();
      session.dispose();
    },
  );
  await check(
    'failed-project-close-restores-same-documents-and-save-admission',
    async () => {
      const session = setup();
      edit(session, 'keep after failure');
      const f = closeFixture(session, true, async () => {
          throw Error('CLOSE_FAILED');
        }),
        generation = session.generation(tab.path);
      f.run();
      await tick();
      assert.equal(f.calls.busy, false);
      assert(f.calls.errors.some((e) => e.includes('CLOSE_FAILED')));
      assert(session.isCurrent(tab.path, generation));
      assert.equal(
        session.getSnapshot().buffers[tab.path].source,
        'keep after failure',
      );
      edit(session, 'can continue editing');
      assert.equal(
        await session.save(
          tab.path,
          session.getSnapshot().buffers[tab.path],
          async () => ({ source: 'can continue editing', hash: 'saved' }),
        ),
        true,
      );
      f.owner.dispose();
      session.dispose();
    },
  );
  await check(
    'failed-project-close-republishes-buffers-so-a-rejected-tab-load-retries',
    () => {
      const session = new DocumentSession([tab]);
      const before = session.getSnapshot().buffers;
      const generation = session.generation(tab.path);
      assert(session.prepareClose(() => true));
      assert.equal(
        session.installRead(tab.path, generation, {
          source: 'late load',
          hash: 'late',
        }),
        false,
      );
      let publications = 0;
      const disconnect = session.subscribe(() => {
        publications++;
      });
      session.cancelClose();
      assert.equal(publications, 1);
      assert.notEqual(
        session.getSnapshot().buffers,
        before,
        'The active-tab loading effect depends on buffers, not on closing state.',
      );
      assert(
        session.installRead(tab.path, generation, {
          source: 'retried load',
          hash: 'retry',
        }),
      );
      assert.equal(
        session.getSnapshot().buffers[tab.path].source,
        'retried load',
      );
      disconnect();
      session.dispose();
    },
  );
  await check(
    'pending-save-validation-and-queued-validation-save-block-project-close',
    async () => {
      const session = setup();
      edit(session, 'saving');
      const disk = deferred<{ source: string; hash: string }>(),
        saving = session.save(
          tab.path,
          session.getSnapshot().buffers[tab.path],
          () => disk.promise,
        );
      const f = closeFixture(session, true);
      f.run();
      await tick();
      assert.equal(f.calls.close, 0);
      assert.equal(f.calls.confirm, 0);
      assert(f.calls.errors.some((e) => e.includes('DOCUMENT_CLOSE_PENDING')));
      disk.resolve({ source: 'saving', hash: 'saved' });
      await saving;
      const validation = session.beginValidation(tab.path, 'saved');
      f.run();
      await tick();
      assert.equal(f.calls.close, 0);
      session.requestValidatedSave();
      session.finishValidation(validation, 'saving');
      f.run();
      await tick();
      assert.equal(f.calls.close, 0);
      session.consumeValidatedSave();
      f.run();
      await tick();
      assert.equal(f.calls.close, 1);
      assert.equal(f.calls.confirm, 0);
      f.owner.dispose();
      session.dispose();
    },
  );
  await check(
    'conflict-overwrite-acknowledges-selected-source-and-prevents-duplicate-write',
    async () => {
      const f = conflictFixture();
      f.run();
      f.run();
      assert.equal(f.writes(), 1);
      assert.equal(f.session.saving, true);
      f.wait.resolve();
      await Promise.all(f.tasks);
      const buffer = f.session.getSnapshot().buffers[tab.path];
      assert.equal(buffer.source, 'selected overwrite');
      assert.equal(buffer.savedSource, buffer.source);
      assert.equal(buffer.externalConflict, undefined);
      assert.equal(buffer.baseHash, 'saved-hash');
      assert.equal(f.session.saving, false);
      f.session.dispose();
    },
  );
  await check('conflict-overwrite-preserves-typing-during-write', async () => {
    const f = conflictFixture();
    f.run();
    edit(f.session, 'newer edit');
    f.wait.resolve();
    await Promise.all(f.tasks);
    const buffer = f.session.getSnapshot().buffers[tab.path];
    assert.equal(buffer.source, 'newer edit');
    assert.equal(buffer.savedSource, 'selected overwrite');
    assert.equal(buffer.baseHash, 'saved-hash');
    f.session.dispose();
  });
  await check(
    'conflict-overwrite-cannot-replace-reopened-document-generation',
    async () => {
      const f = conflictFixture();
      f.run();
      assert(f.busy());
      f.session.close([tab.path], () => true);
      await f.openFile({ path: tab.path, kind: 'script' });
      assert.equal(f.busy(), false);
      edit(f.session, 'new incarnation draft');
      f.wait.resolve();
      await Promise.all(f.tasks);
      const buffer = f.session.getSnapshot().buffers[tab.path];
      assert.equal(buffer.source, 'new incarnation draft');
      assert.equal(buffer.savedSource, 'selected overwrite');
      assert.equal(f.errors.length, 0);
      f.session.dispose();
    },
  );
  await check(
    'conflict-overwrite-cannot-resurrect-closed-document-or-acknowledge-failed-write',
    async () => {
      const closed = conflictFixture();
      closed.run();
      closed.session.close([tab.path], () => true);
      closed.wait.resolve();
      await Promise.all(closed.tasks);
      assert.equal(closed.session.getSnapshot().buffers[tab.path], undefined);
      closed.session.dispose();
      const failed = conflictFixture();
      failed.run();
      const before = failed.session.getSnapshot();
      failed.wait.reject(Error('WRITE_FAILED'));
      await Promise.all(failed.tasks);
      assert.equal(failed.session.getSnapshot(), before);
      assert.equal(failed.session.saving, false);
      assert(failed.errors.some((e) => e.includes('WRITE_FAILED')));
      failed.session.dispose();
    },
  );
  await check(
    'real-project-snapshot-failure-releases-project-and-allows-retry-after-repair',
    async () => {
      const fixture = mkdtempSync(join(output, 'project-')),
        manager = new ProjectManager({
          templateRoot: resolve('templates'),
          storageDirectory: join(fixture, 'manager'),
          engineVersion: '0.4.0-preview.1',
        });
      const created = manager.createProject({
        parentDirectory: fixture,
        name: 'Authoring lifecycle',
        preset: 'empty-2d',
        initializeGit: false,
      });
      manager.closeProject();
      const input = join(created.root, 'input/actions.json'),
        valid = readFileSync(input, 'utf8');
      writeFileSync(input, '{ invalid-json');
      let registry: StudioCommandRegistry | undefined,
        closes = 0,
        cleanupFails = false;
      const ports: Record<string, unknown> = {
        busy: false,
        project: null,
        workspace: null,
        error: null,
        setOperationSeconds: () => {},
        setBusy: (v: boolean) => {
          ports.busy = v;
        },
        setError: (v: unknown) => {
          ports.error = v;
        },
        setProjectProgress: () => {},
        setProject: (v: unknown) => {
          ports.project = v;
        },
        setWorkspace: (v: unknown) => {
          ports.workspace = v;
        },
        setRecent: () => {},
        useCallback: (fn: unknown) => fn,
        unwrap: (r: {
          ok: boolean;
          value?: unknown;
          error?: { message: string };
        }) => {
          if (!r.ok) throw Error(r.error!.message);
          return r.value;
        },
      };
      const bridge = {
        projects: {
          open: async (path: string) => {
            try {
              const value = manager.openProject(path);
              registry = new StudioCommandRegistry({
                projectRoot: path,
                kernelCliPath: resolve('target/debug/kernelctl.exe'),
              });
              return { ok: true, value };
            } catch (e) {
              return { ok: false, error: { message: String(e) } };
            }
          },
          close: async () => {
            closes++;
            if (cleanupFails)
              return { ok: false, error: { message: 'CLOSE_FAILED' } };
            registry?.dispose();
            registry = undefined;
            manager.closeProject();
            return { ok: true, value: null };
          },
          recent: async () => ({ ok: true, value: manager.listRecent() }),
        },
        workspace: {
          snapshot: async () => {
            try {
              return { ok: true, value: await registry!.querySnapshot() };
            } catch (e) {
              return { ok: false, error: { message: String(e) } };
            }
          },
        },
      };
      ports.window = { aiGameStudio: bridge };
      ports.loadProjectWorkspace = originalFunction(
        variable(app, 'loadProjectWorkspace'),
        app,
        ports,
      );
      const open = originalFunction(variable(app, 'openProject'), app, ports),
        close = originalFunction(variable(app, 'closeProject'), app, ports);
      try {
        await open(created.root);
        assert(String(ports.error).includes('SyntaxError'));
        assert.equal(closes, 1);
        assert.equal(manager.activeRoot, null);
        assert.equal(ports.project, null);
        assert.equal(ports.workspace, null);
        writeFileSync(input, valid);
        await open(created.root);
        assert.equal(ports.error, null);
        assert(ports.project);
        assert(ports.workspace);
        assert.equal(manager.activeRoot, created.root);
        await close();
        writeFileSync(input, '{ invalid-json');
        cleanupFails = true;
        await open(created.root);
        assert(ports.project);
        assert.equal(ports.workspace, null);
        assert(String(ports.error).includes('CLOSE_FAILED'));
        assert.equal(manager.activeRoot, created.root);
        const priorCloses = closes;
        await open(created.root);
        assert.equal(
          closes,
          priorCloses,
          'An unresolved project cannot be replaced.',
        );
        cleanupFails = false;
        await close();
        assert.equal(manager.activeRoot, null);
        assert.equal(ports.project, null);
        writeFileSync(input, valid);
      } finally {
        registry?.dispose();
        manager.closeProject();
      }
    },
  );
  await check(
    'create-and-restore-use-same-snapshot-failure-cleanup',
    async () => {
      assert(
        variable(app, 'createProject')
          .getText(app)
          .includes('await loadProjectWorkspace(created)'),
      );
      assert(app.text.includes('void loadProjectWorkspace(result.value)'));
      assert(app.text.includes('重试关闭项目'));
      let closeCalls = 0;
      const ports: Record<string, unknown> = {
        project: null,
        workspace: null,
        error: null,
        busy: false,
        parentDirectory: 'fixture',
        name: 'new project',
        preset: 'empty-2d',
        setOperationSeconds: () => {},
        setBusy: (v: boolean) => {
          ports.busy = v;
        },
        setError: (v: unknown) => {
          ports.error = v;
        },
        setProjectProgress: () => {},
        setProject: (v: unknown) => {
          ports.project = v;
        },
        setWorkspace: (v: unknown) => {
          ports.workspace = v;
        },
        setRecent: () => {},
        useCallback: (fn: unknown) => fn,
        unwrap: (r: {
          ok: boolean;
          value?: unknown;
          error?: { message: string };
        }) => {
          if (!r.ok) throw Error(r.error!.message);
          return r.value;
        },
        window: {
          aiGameStudio: {
            projects: {
              create: async () => ({ ok: true, value: { root: 'created' } }),
              close: async () => {
                closeCalls++;
                return { ok: true, value: null };
              },
            },
            workspace: {
              snapshot: async () => ({
                ok: false,
                error: { message: 'SNAPSHOT_FAILED' },
              }),
            },
          },
        },
      };
      ports.loadProjectWorkspace = originalFunction(
        variable(app, 'loadProjectWorkspace'),
        app,
        ports,
      );
      await originalFunction(variable(app, 'createProject'), app, ports)();
      assert.equal(closeCalls, 1);
      assert.equal(ports.project, null);
      assert.equal(ports.workspace, null);
      assert(String(ports.error).includes('SNAPSHOT_FAILED'));
    },
  );
} catch {
  process.exitCode = 1;
} finally {
  const report = {
    status:
      results.length === 11 && results.every((r) => r.status === 'PASS')
        ? 'PASS'
        : 'FAIL',
    actualCaseCount: results.length,
    cases: results,
    sources,
    scope:
      'Unmodified current renderer callback execution with real DocumentSession/ProjectManager/Registry and controlled IPC; not an Electron/native/device qualification.',
  };
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(report, null, 2) + '\n',
  );
  console.log(JSON.stringify(report, null, 2));
}
