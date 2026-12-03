/** Exercises the built native bridge and ordinary candidate dialog, not a UI mock. */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { app, ipcMain } from 'electron';

const config = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const { out, root, appRoot, mainEntry } = config;
process.env.AIGAME_STUDIO_ROOT = appRoot;
process.env.AIGAME_STUDIO_USER_DATA = join(out, 'user-data');
process.env.AIGAME_STUDIO_UI2_GATE_PROJECT = root;
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, 'compute');
delete process.env.AIGAME_STUDIO_OPEN_PROJECT;
const cases = [],
  errors = [],
  network = [],
  calls = [];
let win,
  started = false;
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const host = (url) => {
  try {
    return new URL(String(url)).hostname;
  } catch {
    return 'invalid';
  }
};
const remote = (url) =>
  /^(https?|wss?):/i.test(String(url)) &&
  !['localhost', '127.0.0.1', '::1', '[::1]'].includes(host(url));
const nativeFetch = globalThis.fetch;
globalThis.fetch = async (input, ...args) => {
  const url =
    typeof input === 'string' || input instanceof URL
      ? String(input)
      : input.url;
  if (remote(url)) {
    network.push({ layer: 'node-fetch', host: host(url) });
    throw Error('SINGLE_IMPORT_REMOTE_NETWORK_FORBIDDEN');
  }
  return nativeFetch(input, ...args);
};
app.on('web-contents-created', (_event, contents) => {
  contents.session.webRequest.onBeforeRequest(
    { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
    (details, reply) => {
      const blocked = remote(details.url);
      if (blocked) network.push({ layer: 'chromium', host: host(details.url) });
      reply({ cancel: blocked });
    },
  );
});
const nativeHandle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, listener) =>
  nativeHandle(channel, async (event, ...args) => {
    const tracked =
      channel.startsWith('studio:asset-import-review:') ||
      channel.startsWith('studio:changeset:');
    if (!tracked) return listener(event, ...args);
    const record = { channel, args, startedAt: Date.now() };
    calls.push(record);
    try {
      const result = await listener(event, ...args);
      record.result = result;
      record.finishedAt = Date.now();
      return result;
    } catch (error) {
      record.error = String(error);
      throw error;
    }
  });
const js = (code) => win.webContents.executeJavaScript(code);
async function wait(code, timeout = 45000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await js(`Boolean(${code})`)) return;
    await sleep(40);
  }
  throw Error(`Timed out: ${code}`);
}
async function until(fn, timeout = 45000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (fn()) return;
    await sleep(40);
  }
  throw Error('Timed out waiting for native import transaction.');
}
async function check(id, operation) {
  try {
    const details = await operation();
    cases.push({ id, status: 'PASS', details });
    console.log(JSON.stringify({ id, status: 'PASS' }));
  } catch (error) {
    cases.push({ id, status: 'FAIL', error: String(error.stack ?? error) });
    throw error;
  }
}
const dialog = '.asset-candidate-review';
const item = (key) => {
  const value = config.items.find((entry) => entry.key === key);
  assert(value, key);
  return value;
};
async function click(selector) {
  await wait(`document.querySelector(${JSON.stringify(selector)})`);
  await js(`document.querySelector(${JSON.stringify(selector)}).click()`);
}
async function open(key) {
  const selected = item(key);
  const selector = `button[data-candidate-id="${selected.candidateId}"][data-action="review-model"],button[data-candidate-id="${selected.candidateId}"][data-action="open-candidate-review"]`;
  await click(selector);
  await wait(
    `document.querySelector(${JSON.stringify(dialog)})?.dataset.candidateId===${JSON.stringify(selected.candidateId)}`,
  );
  return selected;
}
async function close() {
  if (await js(`!!document.querySelector(${JSON.stringify(dialog)})`)) {
    await wait(
      `document.querySelector(${JSON.stringify(`${dialog} [data-action="close-candidate-review"]`)})?.disabled===false`,
    );
    await click(`${dialog} [data-action="close-candidate-review"]`);
  }
  await wait(`!document.querySelector(${JSON.stringify(dialog)})`);
}
async function review(key) {
  const selected = item(key);
  await until(() =>
    calls.some(
      (call) =>
        call.channel === 'studio:asset-import-review:prepare' &&
        call.args[0]?.candidateId === selected.candidateId &&
        call.result?.ok,
    ),
  );
  const prepared = calls
    .filter(
      (call) =>
        call.channel === 'studio:asset-import-review:prepare' &&
        call.args[0]?.candidateId === selected.candidateId &&
        call.result?.ok,
    )
    .at(-1).result.value;
  assert.equal(prepared.sha256, selected.sha256);
  assert.equal(prepared.version, 'asset-import-review/1');
  assert(
    prepared.files.length >= 2,
    'Actual import must include resource/manifest/provenance scope.',
  );
  await wait(
    `document.querySelector(${JSON.stringify(dialog)})?.textContent.includes(${JSON.stringify(prepared.files[0].path)})`,
  );
  const text = await js(
    `document.querySelector(${JSON.stringify(dialog)}).innerText`,
  );
  for (const file of prepared.files)
    assert(text.includes(file.path), `Preview omitted ${file.path}`);
  return prepared;
}
async function job(key) {
  const response = await js('window.aiGameStudio.workspace.assetJobs.list()');
  assert.equal(response.ok, true, JSON.stringify(response));
  return response.value.find((value) => value.id === item(key).jobId);
}
async function confirmButton() {
  await wait(
    `Array.from(document.querySelectorAll(${JSON.stringify(`${dialog} button`)})).some(button=>button.textContent.trim()==='确认导入'&&!button.disabled)`,
  );
  await js(
    `Array.from(document.querySelectorAll(${JSON.stringify(`${dialog} button`)})).find(button=>button.textContent.trim()==='确认导入').click()`,
  );
}
async function narrowScopeAccessibility(prepared, key, zoom = 1) {
  win.setSize(960, 640);
  win.webContents.setZoomFactor(zoom);
  await sleep(100);
  const geometry = await js(
    `(()=>{const d=document.querySelector(${JSON.stringify(dialog)}),f=d.querySelector('footer'),b=d.querySelector('[data-action="confirm-candidate-import"]'),r=b.getBoundingClientRect(),m=d.querySelector('main'),u=d.querySelector('.asset-import-scope ul');return{viewport:[innerWidth,innerHeight],button:{top:r.top,bottom:r.bottom,left:r.left,right:r.right},footerBottom:f.getBoundingClientRect().bottom,mainOverflow:getComputedStyle(m).overflowY,listOverflow:getComputedStyle(u).overflowY};})()`,
  );
  assert(
    geometry.button.top >= 0 &&
      geometry.button.bottom <= geometry.viewport[1] &&
      geometry.button.left >= 0 &&
      geometry.button.right <= geometry.viewport[0],
    JSON.stringify(geometry),
  );
  assert(['auto', 'scroll'].includes(geometry.mainOverflow));
  assert(['auto', 'scroll'].includes(geometry.listOverflow));
  if (key === 'image') {
    await wait(
      `document.querySelector(${JSON.stringify(`${dialog} .asset-candidate-image`)})?.naturalWidth>0`,
    );
    const mediaBounds = await js(
      `(()=>{const d=document.querySelector(${JSON.stringify(dialog)}),r=d.querySelector('.asset-candidate-image').getBoundingClientRect(),s=d.querySelector('.asset-import-scope').getBoundingClientRect();return{imageBottom:r.bottom,imageHeight:r.height,scopeTop:s.top};})()`,
    );
    assert(
      mediaBounds.imageHeight > 80 &&
        mediaBounds.imageBottom <= mediaBounds.scopeTop,
      JSON.stringify(mediaBounds),
    );
    geometry.media = mediaBounds;
  }
  const visited = [];
  for (let index = 0; index < prepared.files.length; index++) {
    const bounds = await js(
      `(()=>{const e=document.querySelectorAll(${JSON.stringify(`${dialog} .asset-import-scope li`)})[${index}];e.scrollIntoView({block:'nearest'});const r=e.getBoundingClientRect(),f=document.querySelector(${JSON.stringify(`${dialog} footer`)}).getBoundingClientRect();return{top:r.top,bottom:r.bottom,text:e.innerText,footerTop:f.top};})()`,
    );
    assert(bounds.text.includes(prepared.files[index].path));
    assert(
      bounds.top >= 0 && bounds.bottom <= bounds.footerTop + 1,
      JSON.stringify(bounds),
    );
    visited.push(prepared.files[index].path);
  }
  await js(
    'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
  );
  await sleep(150);
  writeFileSync(
    join(out, `${key}-scope-960x640-${Math.round(zoom * 100)}.png`),
    (await win.webContents.capturePage()).toPNG(),
  );
  win.webContents.setZoomFactor(1);
  win.setSize(1440, 920);
  await sleep(100);
  return { geometry, allFilesReachable: visited };
}
async function importThroughUi(key) {
  const selected = await open(key);
  const prepared = await review(key);
  let narrowLayout;
  if (key === 'model') {
    await wait(
      `document.querySelector(${JSON.stringify(`${dialog} .changeset-model-review`)})?.dataset.modelState==='ready'`,
    );
    narrowLayout = await narrowScopeAccessibility(prepared, key);
  }
  if (key === 'image')
    narrowLayout = await narrowScopeAccessibility(prepared, key, 1.5);
  const beforeCalls = calls.filter(
    (call) => call.channel === 'studio:asset-import-review:confirm',
  ).length;
  writeFileSync(
    join(out, `${key}-review.png`),
    (await win.webContents.capturePage()).toPNG(),
  );
  await confirmButton();
  await until(() =>
    calls.some(
      (call) =>
        call.channel === 'studio:asset-import-review:confirm' &&
        call.args[0]?.candidateId === selected.candidateId &&
        call.result?.ok,
    ),
  );
  await wait(
    `document.querySelector(${JSON.stringify(dialog)})?.innerText.includes('已导入')`,
  );
  const imported = await job(key);
  assert.equal(imported.status, 'imported');
  assert.equal(imported.selectedCandidateId, selected.candidateId);
  assert(imported.importChangeSetId && imported.importedAssetId);
  assert.equal(
    calls.filter(
      (call) => call.channel === 'studio:asset-import-review:confirm',
    ).length,
    beforeCalls + 1,
  );
  const listing = await js('window.aiGameStudio.workspace.changeSets.list()');
  assert.equal(listing.ok, true);
  const change = listing.value.find(
    (value) => value.id === imported.importChangeSetId,
  );
  assert(change, 'ChangeSet audit record must persist.');
  assert.equal(change.status, 'applied', JSON.stringify(change));
  assert(change.approval, 'Import must retain actual ChangeSet approval.');
  assert.equal(
    hash(readFileSync(join(root, 'assets/imported', selected.outputName))),
    selected.sha256,
  );
  assert.equal(hash(readFileSync(join(root, selected.path))), selected.sha256);
  assert.equal(
    await js("!!document.querySelector('.workbench-review-dialog')"),
    false,
  );
  const importCalls = calls.filter(
    (call) =>
      call.channel === 'studio:asset-import-review:confirm' &&
      call.args[0]?.candidateId === selected.candidateId,
  );
  const details = {
    candidateId: selected.candidateId,
    changeId: imported.importChangeSetId,
    assetId: imported.importedAssetId,
    files: prepared.files,
    confirmCalls: importCalls.length,
    status: imported.status,
    changeStatus: change.status,
    unchangedCandidate: true,
    narrowLayout,
  };
  writeFileSync(
    join(out, `${key}-imported.png`),
    (await win.webContents.capturePage()).toPNG(),
  );
  await close();
  return details;
}
async function probe() {
  if (started) return;
  started = true;
  try {
    await wait("document.querySelector('.ide-shell-v2')&&window.aiGameStudio");
    await click('button[title="资源"]');
    await wait("document.querySelector('.asset-workflow')");
    await check(
      'native-specialized-import-does-not-loosen-general-changeset-review',
      async () => {
        assert.equal(
          await js("'select' in window.aiGameStudio.workspace.assetJobs"),
          false,
        );
        const proposed = await js(
          `window.aiGameStudio.workspace.changeSets.propose(${JSON.stringify({ summary: 'Ordinary proposal still requires ordinary review', operations: [{ command: 'project.file.create', input: { path: 'docs/unapproved.txt', content: 'Must not be applied by asset selection.\n' } }] })})`,
        );
        assert.equal(proposed.ok, true, JSON.stringify(proposed));
        const value = proposed.value;
        assert.equal(value.reviewProtocol, 'changeset-review/2');
        const rejected = await js(
          `window.aiGameStudio.workspace.changeSets.approve(${JSON.stringify(value.id)},${JSON.stringify(value.operations.map((operation) => operation.id))})`,
        );
        assert.equal(rejected.ok, false);
        assert.equal(rejected.error.code, 'CHANGESET_REVIEW_REQUIRED');
        assert.equal(existsSync(join(root, 'docs/unapproved.txt')), false);
        return {
          changeId: value.id,
          code: rejected.error.code,
          oldSelectionBridgeRemoved: true,
        };
      },
    );
    await check(
      'closing-full-scope-review-cancels-without-selecting-or-importing',
      async () => {
        const before = hash(readFileSync(config.jobsPath));
        await open('cancel');
        const prepared = await review('cancel');
        const geometry = await js(
          `(()=>{const e=document.querySelector(${JSON.stringify(dialog)}),r=e.getBoundingClientRect();return{left:r.left,right:r.right,width:innerWidth,scroll:e.scrollWidth,client:e.clientWidth};})()`,
        );
        assert(
          geometry.left >= -1 &&
            geometry.right <= geometry.width + 1 &&
            geometry.scroll <= geometry.client + 1,
          JSON.stringify(geometry),
        );
        await close();
        await until(() =>
          calls.some(
            (call) =>
              call.channel === 'studio:asset-import-review:cancel' &&
              call.args[0]?.requestId === prepared.requestId &&
              call.result?.ok,
          ),
        );
        assert.equal(hash(readFileSync(config.jobsPath)), before);
        assert.equal(
          existsSync(join(root, 'assets/imported', item('cancel').outputName)),
          false,
        );
        const cancelledConfirm = await js(
          `window.aiGameStudio.workspace.assetJobs.confirmImportReview(${JSON.stringify({ reviewId: prepared.reviewId, jobId: prepared.jobId, candidateId: prepared.candidateId, expectedSha256: prepared.sha256, scopeHash: prepared.scopeHash })})`,
        );
        assert.equal(cancelledConfirm.ok, false);
        assert.equal((await job('cancel')).status, 'awaitingReview');
        return {
          scopeFiles: prepared.files,
          cancelCode: cancelledConfirm.error.code,
          geometry,
          jobsUnchanged: true,
        };
      },
    );
    await check(
      'actual-model-preview-and-one-confirm-apply-the-bound-transaction',
      () => importThroughUi('model'),
    );
    await check('image-uses-the-same-one-confirm-import-flow', () =>
      importThroughUi('image'),
    );
    await check('audio-uses-the-same-one-confirm-import-flow', () =>
      importThroughUi('audio'),
    );
    await check(
      'unselected-candidate-and-source-bytes-retained-no-provider-call',
      async () => {
        assert.equal((await job('cancel')).status, 'awaitingReview');
        assert.equal(network.length, 0, JSON.stringify(network));
        for (const selected of config.items)
          assert.equal(
            hash(readFileSync(join(root, selected.path))),
            selected.sha256,
          );
        return {
          unselectedCandidateRetained: true,
          candidateSourceFiles: config.items.length,
          providerOperations: 0,
          paidOperations: 0,
        };
      },
    );
  } catch (error) {
    errors.push(String(error.stack ?? error));
  } finally {
    try {
      writeFileSync(
        join(out, 'final.png'),
        (await win.webContents.capturePage()).toPNG(),
      );
      writeFileSync(join(out, 'dom.txt'), await js('document.body.innerText'));
    } catch {}
    const status =
      cases.length === 6 &&
      cases.every((entry) => entry.status === 'PASS') &&
      !errors.length
        ? 'PASS'
        : 'FAIL';
    writeFileSync(
      join(out, 'ui-result.json'),
      `${JSON.stringify({ status, cases, errors, calls, network, versions: process.versions, scope: config.scope, providerOperations: 'FORBIDDEN', actualUserProjectImport: 'NOT_RUN' }, null, 2)}\n`,
    );
    win?.destroy();
    app.exit(status === 'PASS' ? 0 : 1);
  }
}
app.on('browser-window-created', (_event, window) => {
  if (win) return;
  win = window;
  win.setSize(1440, 920);
  win.webContents.once('did-finish-load', () => {
    win.showInactive();
    void probe();
  });
});
await import(pathToFileURL(mainEntry).href);
