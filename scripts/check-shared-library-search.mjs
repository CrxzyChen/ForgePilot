// Run with node after building the Studio renderer. Only the fixture profile is opened.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { createJiti } from 'jiti';
import electron from 'electron';
import { scratchDirectory } from '../studio/workspace/workspace-storage.mjs';

if (!process.versions.electron) {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawnSync(electron, [import.meta.filename], {
    env,
    stdio: 'inherit',
    windowsHide: true,
  });
  if (child.error) throw child.error;
  process.exit(child.status ?? 1);
}

const { app } = electron;
const work = mkdtempSync(join(scratchDirectory('library-search'), 'check-'));
const profile = join(work, 'profile');
mkdirSync(profile);
process.env.AIGAME_STUDIO_USER_DATA = profile;
process.env.AIGAME_STUDIO_ROOT = resolve('.');
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(work, 'compute');
delete process.env.AIGAME_STUDIO_LIBRARY_ROOT;
const jiti = createJiti(import.meta.url);
const { SharedAssetStore } = await jiti.import(
  '../studio/asset-library/store.ts',
);
const { LibraryConnectionRegistry } = await jiti.import(
  '../studio/asset-library/connections.ts',
);
const { draftLibrarySource } = await jiti.import(
  '../studio/asset-library/source-import.ts',
);
const { editLibraryCatalog, libraryCatalog } = await jiti.import(
  '../studio/asset-library/catalog.ts',
);
const registry = new LibraryConnectionRegistry(profile);

function addLibrary(name) {
  const store = SharedAssetStore.initialize(join(work, name));
  registry.connect(
    { libraryId: store.libraryId, root: store.root, name },
    registry.snapshot().hash,
  );
  return store;
}

function material(store, releaseName, materialName, baseColor, tags) {
  const draft = draftLibrarySource(
    store,
    join(work, 'cache'),
    {
      metadata: { name: releaseName, tags: [], note: 'Search fixture' },
      license: 'Test fixture',
      source: {
        material: {
          schemaVersion: '1.0.0',
          materialId: 'material:search-test',
          name: materialName,
          baseColor,
        },
      },
      dependencies: [],
    },
    resolve(
      'target/debug/ai-game-player' +
        (process.platform === 'win32' ? '.exe' : ''),
    ),
  );
  const item = store.publish(draft.draftHash);
  editLibraryCatalog(store, {
    expectedHash: libraryCatalog(store).hash,
    operation: 'asset.edit',
    assetId: item.assetId,
    name: releaseName,
    tags,
  });
  return item;
}

const quay = addLibrary('海港'),
  station = addLibrary('车站');
material(quay, '木板', '船舷', [0.2, 0.3, 0.4, 1], ['木材', '船用']);
material(station, '木板', '椅面', [0.7, 0.5, 0.3, 1], ['木材', '户外']);
const retired = material(quay, '旧板', '旧木板', [0.1, 0.1, 0.1, 1], ['木材']);
editLibraryCatalog(quay, {
  expectedHash: libraryCatalog(quay).hash,
  operation: 'asset.archive',
  assetId: retired.assetId,
});
registry.connect(
  { libraryId: 'library:offline', root: join(work, '离线'), name: '离线' },
  registry.snapshot().hash,
);

async function exercise(contents) {
  const evaluate = (js) => contents.executeJavaScript(js);
  async function until(js) {
    for (let i = 0; i < 150; i++) {
      if (await evaluate(js)) return;
      await delay(80);
    }
    throw Error(
      'Expected ' +
        js +
        '\n' +
        (await evaluate('document.body.innerText.slice(0,900)')),
    );
  }
  const library = 'document.querySelector("[aria-label=已连接的素材库]")';
  const input = 'document.querySelector("[aria-label=搜索库内素材]")';
  const kind = 'document.querySelector("[aria-label=素材种类]")';
  const buttons = '[...document.querySelectorAll(".shared-asset-list button")]';
  const names = buttons + '.map(b=>b.querySelector("strong").textContent)';
  const origins =
    buttons +
    '.map(b=>b.querySelector(".shared-asset-origin")?.textContent.trim()).sort()';
  async function change(select, value) {
    await evaluate(
      `(()=>{const s=${select};s.value=${JSON.stringify(value)};s.dispatchEvent(new Event("change",{bubbles:true}))})()`,
    );
  }
  async function search(word) {
    await evaluate(
      `(()=>{const i=${input};Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(i,${JSON.stringify(word)});i.dispatchEvent(new Event("input",{bubbles:true}))})()`,
    );
  }
  async function matches(actual, expected) {
    await until(
      `JSON.stringify(${actual})===${JSON.stringify(JSON.stringify(expected))}`,
    );
  }
  const launch =
    '[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==="素材库管理器")';
  await until(launch + '!==undefined');
  await evaluate(launch + '.click()');
  await matches(names, ['木板']);
  const all = await evaluate(
    `[...${library}.options].find(o=>o.textContent==="全部素材库")?.value`,
  );
  assert.ok(all, 'Manager must expose all connected libraries');
  await change(library, all);
  await search('木材');
  await matches(origins, ['来源库 · 海港', '来源库 · 车站'].sort());
  await matches(names, ['木板', '木板']);
  await until(
    'document.querySelector(".shared-asset-catalog-errors")?.textContent.includes("离线")',
  );
  for (const [source, detail] of [
    ['海港', '船舷'],
    ['车站', '椅面'],
  ]) {
    await evaluate(
      `${buttons}.find(b=>b.textContent.includes(${JSON.stringify(source)})).click()`,
    );
    await until(
      `document.querySelector(".shared-material-preview strong")?.textContent===${JSON.stringify(detail)}`,
    );
    await until(
      `document.querySelector(".shared-asset-detail dd")?.textContent===${JSON.stringify(source)}`,
    );
  }
  await search('船用');
  await matches(origins, ['来源库 · 海港']);
  await search('木板');
  await matches(names, ['木板', '木板']);
  await change(kind, 'model');
  await matches(names, []);
  await change(kind, 'material');
  await matches(names, ['木板', '木板']);
  await search('户外');
  await change(library, quay.libraryId);
  await until(
    library +
      '.value===' +
      JSON.stringify(quay.libraryId) +
      ' && !' +
      library +
      '.disabled',
  );
  await matches(names, []);
  await change(library, station.libraryId);
  await matches(names, ['木板']);
  assert.equal(await evaluate(input + '.value'), '户外');
  assert.equal(await evaluate(kind + '.value'), 'material');
  // Switch away while the aggregate is reading. Its late replies must neither
  // replace the single-library rows nor bring back the offline-library error.
  const switchedWhileReading = await evaluate(`new Promise((resolve,reject) => {
    const select = ${library};
    const timer = setTimeout(() => { observer.disconnect(); reject(Error('No aggregate loading state')); }, 12000);
    const observer = new MutationObserver(() => {
      if (document.querySelector(".shared-asset-empty h3")?.textContent !== "正在读取素材库目录…") return;
      observer.disconnect(); clearTimeout(timer);
      const enabled = !select.disabled;
      select.value = ${JSON.stringify(station.libraryId)};
      select.dispatchEvent(new Event('change', { bubbles: true }));
      resolve(enabled);
    });
    observer.observe(document.querySelector('.library-manager'), {childList:true, subtree:true, characterData:true});
    select.value = ${JSON.stringify(all)};
    select.dispatchEvent(new Event('change', {bubbles:true}));
  })`);
  assert.equal(switchedWhileReading, true);
  await matches(names, ['木板']);
  assert.equal(
    await evaluate('document.querySelector(".shared-asset-catalog-errors")'),
    null,
  );
  await change(library, all);
  await search('木材');
  await matches(names, ['木板', '木板']);
  await evaluate(
    '[...document.querySelectorAll(".shared-asset-scopes button")].find(b=>b.textContent==="回收区").click()',
  );
  await matches(names, ['旧板']);
  await matches(origins, ['来源库 · 海港']);
  // Publish from outside the open manager, then exercise recycling and focus.
  for (let i = 1; i <= 24; i++) {
    material(
      station,
      '站牌' + String(i).padStart(2, '0'),
      '站台',
      [0.4, 0.4, 0.5, 1],
      ['线路'],
    );
  }
  await evaluate(
    '[...document.querySelectorAll(".shared-asset-scopes button")].find(b=>b.textContent==="素材").click()',
  );
  await search('线路');
  await matches(names, []);
  await evaluate('document.querySelector("[aria-label=刷新素材库]").click()');
  const list = 'document.querySelector(".shared-asset-list")';
  await until(list + '.firstElementChild?.ariaSetSize==="24"');
  assert(await evaluate(list + '.childElementCount < 24'));
  await evaluate(`${list}.scrollTop = ${list}.scrollHeight / 2`);
  await until(list + '.firstElementChild.ariaPosInSet > 1 && ' + list + '.lastElementChild.ariaPosInSet < 24');
  await evaluate(
    `(()=>{const b=${list}.querySelector('button');b.focus();b.dispatchEvent(new KeyboardEvent('keydown',{key:'End',bubbles:true}));})()`,
  );
  await until("document.activeElement?.closest('li')?.ariaPosInSet==='24'");
  await until(
    list + '.lastElementChild.querySelector("strong").textContent==="站牌24"',
  );
  await evaluate('document.activeElement.click()');
  await until(
    'document.querySelector(".shared-asset-detail h3")?.textContent==="站牌24"',
  );
  await search('站牌01');
  await matches(names, ['站牌01']);
  assert.equal(await evaluate(list + '.scrollTop'), 0);
}

const timeout = setTimeout(() => {
  console.error('Studio search test timed out');
  app.exit(1);
}, 65000);
app.once('browser-window-created', (_, win) => {
  win.show = () => {};
  win.maximize = () => {};
  win.setContentSize(960, 640);
  win.webContents.once('did-finish-load', async () => {
    try {
      await exercise(win.webContents);
      clearTimeout(timeout);
      console.log(
        'PASS: source previews, name/tag/kind search, scope cancellation, offline/archived entries, external publication, virtual scrolling and keyboard focus at 960px',
      );
      app.quit();
    } catch (error) {
      console.error(error);
      app.exit(1);
    }
  });
});
await import(pathToFileURL(resolve('dist/electron/main/main.js')).href);
