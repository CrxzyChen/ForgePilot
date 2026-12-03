import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

// node scripts/check-studio-draft-file-actions.mjs [built-electron-directory]
const score = 'scripts/behaviors/score.ts';
const hud = 'scripts/behaviors/hud.ts';
const reward = 'scripts/behaviors/reward.ts';
const savedScore = 'const points = 1;';
const scoreDraft = 'const points = 10;';
const initialHud = 'const label = "Score";';
const changedHud = 'const label = "Points";';
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const read = (path) => readFileSync(path, 'utf8');
const put = (path, value) =>
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');

async function launch() {
  const electron = (await import('electron')).default;
  const { ProjectManager } =
    await import('../studio/project/project-manager.ts');
  const base = resolve('artifacts/studio-draft-file-actions');
  mkdirSync(base, { recursive: true });
  const out = mkdtempSync(join(base, 'run-'));
  console.log(out);
  const bundle = process.argv[2]
    ? resolve(process.argv[2])
    : join(out, 'electron');
  if (!process.argv[2]) {
    const build = spawnSync(process.execPath, ['scripts/build-electron.mjs'], {
      env: { ...process.env, AIGAME_STUDIO_BUILD_OUTPUT: bundle },
      encoding: 'utf8',
      windowsHide: true,
      timeout: 240000,
    });
    writeFileSync(join(out, 'build.log'), build.stdout + build.stderr);
    assert.equal(build.status, 0, build.error?.message || 'See build.log');
  }
  const manager = new ProjectManager({
    templateRoot: resolve('templates'),
    storageDirectory: join(out, 'settings'),
    engineVersion: 'test',
  });
  const project = manager.createProject({
    name: 'Studio draft file actions',
    directoryName: 'project',
    parentDirectory: out,
    preset: 'empty-2d',
    initializeGit: false,
  });
  manager.closeProject();
  mkdirSync(dirname(join(project.root, score)), { recursive: true });
  writeFileSync(join(project.root, score), savedScore);
  writeFileSync(join(project.root, hud), initialHud);
  mkdirSync(join(project.root, 'scripts/moved'), { recursive: true });
  writeFileSync(
    join(project.root, 'scripts/moved/keep.md'),
    'Drop destination',
  );
  const entries = [
    'studio/electron/renderer/Workbench.tsx',
    'studio/electron/renderer/features/documents/document-session.ts',
  ];
  const sources = {};
  const assets = join(bundle, 'renderer/assets');
  for (const mapName of readdirSync(assets).filter((name) =>
    /^index-.*\.js\.map$/u.test(name),
  )) {
    const map = JSON.parse(read(join(assets, mapName)));
    map.sources.forEach((name, index) => {
      const source = entries.find((s) => name.endsWith(s));
      if (source) sources[source] = sha(map.sourcesContent[index]);
    });
  }
  for (const source of entries) {
    assert(sources[source], 'Missing bundled source: ' + source);
    if (!process.argv[2])
      assert.equal(sources[source], sha(readFileSync(source)), source);
  }
  put(join(out, 'binding.json'), {
    bundle,
    sources,
    checkerSha256: sha(readFileSync(import.meta.filename)),
  });
  const env = {
    ...process.env,
    AIGAME_STUDIO_ROOT: resolve('.'),
    AIGAME_STUDIO_USER_DATA: join(out, 'profile'),
    AIGAME_COMPUTE_SERVICE_DIRECTORY: join(out, 'service'),
    AIGAME_STUDIO_UI2_GATE_PROJECT: project.root,
    DRAFT_GATE_OUTPUT: out,
    DRAFT_GATE_MAIN: join(bundle, 'main/main.js'),
  };
  delete env.ELECTRON_RUN_AS_NODE;
  const run = spawnSync(electron, [import.meta.filename], {
    env,
    windowsHide: true,
    encoding: 'utf8',
    timeout: 200000,
  });
  writeFileSync(join(out, 'electron.log'), run.stdout + run.stderr);
  const result = join(out, 'result.json');
  assert.equal(
    run.status,
    0,
    existsSync(result) ? read(result) : run.error?.message || run.stderr,
  );
  assert.equal(JSON.parse(read(result)).status, 'PASS');
}

async function exercise(window, out, project, report) {
  const web = window.webContents;
  const js = (expression) => web.executeJavaScript(expression);
  const until = async (predicate, message) => {
    const deadline = Date.now() + 15000;
    while (!(await predicate())) {
      if (Date.now() >= deadline)
        throw Error('Timed out waiting for ' + message);
      await delay(70);
    }
  };
  const selector = (css) =>
    'document.querySelector(' + JSON.stringify(css) + ')';
  const button = (text, scope) =>
    'Array.from(' +
    selector(scope) +
    '?.querySelectorAll("button") ?? []).find(b=>b.textContent.trim()===' +
    JSON.stringify(text) +
    ')';
  const click = async (expression) => {
    await until(
      () =>
        js('Boolean((' + expression + ') && !(' + expression + ').disabled)'),
      expression,
    );
    await js('(' + expression + ').click()');
  };
  const setInput = (css, value) =>
    js(
      '(()=>{const e=' +
        selector(css) +
        '; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,' +
        JSON.stringify(value) +
        '); e.dispatchEvent(new Event("input",{bubbles:true}));})()',
    );
  const treeRow = (path) =>
    selector(
      '.tree-row[title="' +
        path +
        '"], .tree-row[title^="' +
        path +
        ' · Git："]',
    );
  const explorer = () =>
    click(selector('.activity-bar button[aria-label="资源管理器"]'));
  const tab = (path) => selector('.document-tab-select[title="' + path + '"]');
  const dirty = (path) =>
    js('Boolean(' + tab(path) + '?.textContent.includes("●"))');
  const active = () =>
    js(selector('.document-tab.active .document-tab-select') + '?.title');
  const source = (path) =>
    existsSync(join(project, path))
      ? read(join(project, path)).replaceAll('\r\n', '\n')
      : null;
  const showFile = async (path) => {
    await explorer();
    const parts = path.split('/');
    for (let i = 1; i < parts.length; i++) {
      if (
        !(await js('Boolean(' + treeRow(parts.slice(0, i + 1).join('/')) + ')'))
      )
        await click(treeRow(parts.slice(0, i).join('/')));
    }
  };
  const open = async (path) => {
    await showFile(path);
    await click(treeRow(path));
    await until(async () => (await active()) === path, 'active tab ' + path);
  };
  const edit = async (path, value) => {
    await open(path);
    const field = selector('.source-editor .monaco-editor textarea[aria-label="源码编辑器 ' + path + '"]');
    await until(() => js('Boolean(' + field + ')'), 'Monaco ' + path);
    await js(field + '.focus()');
    const modifiers = [process.platform === 'darwin' ? 'meta' : 'control'];
    web.sendInputEvent({
      type: 'keyDown',
      keyCode: 'A',
      modifiers,
    });
    web.sendInputEvent({ type: 'keyUp', keyCode: 'A', modifiers });
    // insertText can reach Chromium before the queued select-all keystroke.
    // These fixtures are single-line sources fully exposed by Monaco's input.
    await until(() => js(`(input => input && input === document.activeElement &&
      input.value.length > 0 && input.selectionStart === 0 &&
      input.selectionEnd === input.value.length)(${field})`), 'full selection in ' + path);
    await web.insertText(value);
    await until(() => dirty(path), 'dirty ' + path);
    assert.equal(await js(field + '.value'), value, 'draft before file action: ' + path);
  };
  const save = async (path, expected) => {
    assert.equal(await active(), path);
    await click(selector('.source-actions button'));
    await until(async () => !(await dirty(path)), 'save ' + path);
    assert.equal(source(path), expected);
  };
  const search = async (query, replacement) => {
    await click(selector('.activity-bar button[aria-label="搜索"]'));
    await setInput('.search-tool input[placeholder="在项目内容中搜索"]', query);
    await setInput('.search-tool input[placeholder="替换为"]', replacement);
    await click(button('搜索', '.search-actions'));
    await until(
      () => js(selector('.search-tool>small') + '?.textContent === "1 个匹配"'),
      'single search result',
    );
  };
  const replace = () => click(button('全部替换', '.search-actions'));
  const renamePrompt = async (path, target) => {
    await showFile(path);
    await js(
      treeRow(path) +
        '.dispatchEvent(new MouseEvent("contextmenu",{bubbles:true}))',
    );
    await click(button('重命名 / 移动', '.file-context-menu'));
    await until(
      () => js('Boolean(' + selector('.studio-text-dialog input') + ')'),
      'rename form',
    );
    await setInput('.studio-text-dialog input', target);
  };
  const test = async (name, run) => {
    const row = { name, status: 'RUNNING', observations: {} };
    report.cases.push(row);
    try {
      await run(row.observations);
      row.status = 'PASS';
    } catch (error) {
      row.status = 'FAIL';
      row.error = String(error.stack ?? error);
      writeFileSync(
        join(out, name + '.txt'),
        await js('document.body.innerText'),
      );
    }
    put(join(out, 'result.json'), report);
  };
  await until(() => js('Boolean(' + selector('.main-menu') + ')'), 'Workbench');
  assert.equal(
    (await js('window.aiGameStudio.projects.current()')).value.root,
    project,
  );
  // The synchronous Chromium confirm dialog uses scripted choices; rename input, Monaco,
  // workspace IPC, file operations and actual disk writes use the normal Studio entry points.
  await js(
    'window.draftGateDialogs=[]; window.draftGateApprove=false; window.confirm=message=>{window.draftGateDialogs.push(message);return message.startsWith("替换项目")&&window.draftGateApprove;}; void 0',
  );
  await test('replace-unrelated-dirty-script', async (observed) => {
    await edit(score, scoreDraft);
    await search('Score', 'Points');
    await replace();
    assert.equal(source(hud), initialHud);
    assert.equal(await dirty(score), true);
    observed.cancelPreservedDraftAndDisk = true;
    await js('window.draftGateApprove=true');
    await replace();
    await until(() => source(hud) === changedHud, 'HUD replacement');
    await until(
      () => js(selector('.search-tool>small') + '?.textContent === "0 个匹配"'),
      'replace reply',
    );
    Object.assign(observed, {
      hud: source(hud),
      scoreOnDisk: source(score),
      scoreDirty: await dirty(score),
    });
    assert.equal(observed.scoreDirty, true);
    assert.equal(observed.scoreOnDisk, savedScore);
    await save(score, scoreDraft);
    observed.savedScore = source(score);
  });
  await test('rename-dirty-script', async (observed) => {
    if (source(score) !== savedScore) {
      await edit(score, savedScore);
      await save(score, savedScore);
    }
    await edit(score, scoreDraft);
    const confirmationCount = await js('window.draftGateDialogs.length');
    await renamePrompt(score, reward);
    await click(button('取消', '.studio-text-dialog'));
    assert.equal(source(reward), null);
    assert.equal(await dirty(score), true);
    observed.cancelPreservedPathAndDraft = true;
    await renamePrompt(score, reward);
    await click(selector('.studio-text-dialog button[type="submit"]'));
    await until(() => source(reward) !== null, 'rename on disk');
    await until(
      () => js('Boolean(' + treeRow(reward) + ')'),
      'renamed tree row',
    );
    await delay(250);
    Object.assign(observed, {
      active: await active(),
      oldDisk: source(score),
      newDisk: source(reward),
      newDirty: await dirty(reward),
      oldDirty: await dirty(score),
      discardPrompts: await js(
        'window.draftGateDialogs.slice(' + confirmationCount + ')',
      ),
    });
    assert.equal(observed.oldDisk, null);
    assert.equal(observed.newDisk, savedScore);
    assert.equal(observed.active, reward);
    assert.equal(observed.newDirty, true);
    assert.deepEqual(observed.discardPrompts, []);
    await save(reward, scoreDraft);
    observed.savedReward = source(reward);
  });
  await test('replace-matching-dirty-script', async (observed) => {
    const draft = changedHud + ' // unpublished';
    await edit(hud, draft);
    await search('Points', 'Tokens');
    await js('window.draftGateApprove=true');
    await replace();
    await until(
      () => source(hud) === 'const label = "Tokens";',
      'matching disk edit',
    );
    await until(
      () => js(selector('.search-tool>small') + '?.textContent === "0 个匹配"'),
      'matching reply',
    );
    Object.assign(observed, { dirty: await dirty(hud), disk: source(hud) });
    assert.equal(observed.dirty, true);
    await save(hud, 'const label = "Tokens"; // unpublished');
    observed.savedHud = source(hud);
  });
  await test('drop-dirty-script', async (observed) => {
    const target = 'scripts/moved/hud.ts';
    const draft = 'const label = "New location";';
    await edit(hud, draft);
    await js(
      '(()=>{const dataTransfer=new DataTransfer(); const event=t=>new DragEvent(t,{bubbles:true,cancelable:true,dataTransfer}); ' +
        treeRow(hud) +
        '.dispatchEvent(event("dragstart"));' +
        treeRow('scripts/moved') +
        '.dispatchEvent(event("drop"));})()',
    );
    await until(() => source(target) !== null, 'file drop');
    await until(async () => (await active()) === target, 'moved tab');
    Object.assign(observed, {
      active: await active(),
      oldDisk: source(hud),
      newDirty: await dirty(target),
    });
    assert.equal(observed.oldDisk, null);
    assert.equal(observed.newDirty, true);
    await save(target, draft);
    observed.savedAtDestination = source(target);
  });
  report.confirmations = await js('window.draftGateDialogs');
}

async function runElectron() {
  const { app } = await import('electron');
  const out = process.env.DRAFT_GATE_OUTPUT;
  const project = process.env.AIGAME_STUDIO_UI2_GATE_PROJECT;
  let started = false;
  app.on('browser-window-created', (_event, window) => {
    window.webContents.once('did-finish-load', async () => {
      if (started) return;
      started = true;
      const report = {
        status: 'RUNNING',
        electron: process.versions.electron,
        project,
        cases: [],
      };
      try {
        await exercise(window, out, project, report);
        report.status = report.cases.every((row) => row.status === 'PASS')
          ? 'PASS'
          : 'FAIL';
      } catch (error) {
        report.status = 'FAIL';
        report.error = String(error.stack ?? error);
      }
      put(join(out, 'result.json'), report);
      app.exit(report.status === 'PASS' ? 0 : 1);
    });
  });
  await import(pathToFileURL(process.env.DRAFT_GATE_MAIN).href);
}

if (process.versions.electron) await runElectron();
else await launch();
