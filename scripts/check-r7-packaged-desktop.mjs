import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { unzipSync } from 'fflate';
import { verifyStudioLicenses } from './studio-license-files.mjs';

const bundle = resolve(
  process.argv[2] ??
    'artifacts/studio-windows/AI-Game-Studio-0.4.0-preview.1-r7-delivery-20260911b-win-x64',
);
const editable = resolve(
  'artifacts/r7-editable-delivery-bY40Ry/R7-Signal-Lantern-editable.zip',
);
const evidence = mkdtempSync(resolve('artifacts/r7-packaged-desktop-'));
const project = join(evidence, 'project');
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const manifest = JSON.parse(
  readFileSync(join(bundle, 'STUDIO-BUILD-MANIFEST.json')),
);
assert.equal(manifest.cleanGate.ok, true);
assert.match(manifest.source.contentSha256, /^[a-f0-9]{64}$/);
verifyStudioLicenses(resolve('.'), join(bundle, 'resources/app'));
const studioZipSha256 = digest(readFileSync(`${bundle}.zip`));
assert.equal(
  studioZipSha256,
  readFileSync(`${bundle}.zip.sha256`, 'utf8').trim().split(/\s+/)[0],
);
for (const [path, hash] of Object.entries(manifest.files))
  assert.equal(digest(readFileSync(join(bundle, path))), hash, path);
assert.equal(
  digest(readFileSync(editable)),
  'c6d9cee296d1159c8f3aebfab084b34280f0133689b442c9b6c7398f17d2eee8',
);
const files = unzipSync(readFileSync(editable));
for (const [path, bytes] of Object.entries(files)) {
  assert(
    !path.includes('\\') &&
      !path.includes(':') &&
      !path.startsWith('/') &&
      !path.split('/').includes('..'),
  );
  if (path.endsWith('/')) mkdirSync(join(project, path), { recursive: true });
  else {
    mkdirSync(join(project, path, '..'), { recursive: true });
    writeFileSync(join(project, path), bytes);
  }
}
const env = {
  ...process.env,
  AIGAME_STUDIO_OPEN_PROJECT: project,
  AIGAME_STUDIO_USER_DATA: join(evidence, 'user-data'),
};
delete env.ELECTRON_RUN_AS_NODE;
delete env.AIGAME_STUDIO_ROOT;
for (const key of Object.keys(env))
  if (key.startsWith('AIGAME_STUDIO_P') || key === 'AIGAME_STUDIO_SMOKE')
    delete env[key];
const child = spawn(
  join(bundle, 'AI Game Studio.exe'),
  ['--inspect-brk=127.0.0.1:0'],
  { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
);
let output = '',
  socket,
  sequence = 0;
const pending = new Map();
let pausedAtEntry = false;
child.stdout.on('data', (data) => {
  output += data;
});
child.stderr.on('data', (data) => {
  output += data;
});
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
async function until(test, label, timeout = 60000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await test()) return;
    if (child.exitCode !== null)
      throw new Error(`Studio exited ${child.exitCode}: ${label}`);
    await pause(100);
  }
  throw new Error(`Timed out: ${label}`);
}
function send(method, params = {}) {
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`Inspector timeout: ${method}`));
    }, 45000);
    pending.set(id, {
      resolve: (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      reject,
    });
    socket.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression, awaitPromise = true) {
  const result = await send('Runtime.evaluate', {
    expression,
    awaitPromise,
    returnByValue: true,
  });
  if (result.exceptionDetails)
    throw new Error(JSON.stringify(result.exceptionDetails));
  return result.result?.value;
}
const js = (code) =>
  evaluate(
    `globalThis.__r7window.webContents.executeJavaScript(${JSON.stringify(code)})`,
  );
const click = (selector) =>
  js(
    `(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e||e.disabled)throw new Error('Unavailable control: '+${JSON.stringify(selector)});e.click();return true})()`,
  );
const fieldValue = (selector) =>
  js(`document.querySelector(${JSON.stringify(selector)})?.value`);
async function enterText(selector, value) {
  await js(
    `(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e||e.disabled)throw new Error('Field unavailable');e.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));return true})()`,
  );
  // Let React commit the draft before its onBlur closure commits the value.
  await js(
    `document.querySelector(${JSON.stringify(selector)}).dispatchEvent(new FocusEvent('focusout',{bubbles:true}))`,
  );
}
const saveMaterial = () =>
  js(
    `(()=>{const b=[...document.querySelectorAll('.material-document button')].find(e=>e.textContent.trim()==='保存材质');if(!b||b.disabled)throw new Error('Save unavailable');b.click();return true})()`,
  );
const shot = async (name) => {
  await js(
    'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))',
  );
  const base64 = await evaluate(
    'globalThis.__r7window.webContents.capturePage().then(image=>image.toPNG().toString("base64"))',
  );
  writeFileSync(join(evidence, `${name}.png`), Buffer.from(base64, 'base64'));
};
try {
  await until(
    () => /ws:\/\/127\.0\.0\.1:\d+\/[^\s]+/.test(output),
    'local Node inspector',
  );
  const endpoint = output.match(/ws:\/\/127\.0\.0\.1:\d+\/[^\s]+/)[0];
  socket = new WebSocket(endpoint);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    if (message.method === 'Debugger.paused') pausedAtEntry = true;
    const item = pending.get(message.id);
    if (!item) return;
    pending.delete(message.id);
    if (message.error) item.reject(new Error(JSON.stringify(message.error)));
    else item.resolve(message.result);
  });
  await send('Debugger.enable');
  await send('Runtime.runIfWaitingForDebugger');
  await until(() => pausedAtEntry, 'application entry breakpoint');
  await evaluate(
    `globalThis.__r7electron=process.getBuiltinModule('module').createRequire(${JSON.stringify(join(bundle, 'resources/app/package.json'))})('electron');
    __r7electron.app.on('browser-window-created',(_event,w)=>{globalThis.__r7window=w;w.setFocusable(false);w.webContents.setBackgroundThrottling(false)}); true`,
    false,
  );
  await send('Debugger.resume');
  await until(
    () =>
      evaluate(
        '!!globalThis.__r7window && !globalThis.__r7window.webContents.isLoading()',
      ),
    'product window',
  );
  await until(
    () => js('!!document.querySelector(".ide-workspace")'),
    'workspace',
  );
  const identity = await evaluate(
    '({packaged:__r7electron.app.isPackaged,appPath:__r7electron.app.getAppPath(),focused:__r7window.isFocused(),focusable:__r7window.isFocusable()})',
  );
  assert.equal(identity.packaged, true);
  assert.equal(resolve(identity.appPath), join(bundle, 'resources/app'));
  assert.equal(identity.focusable, false);
  assert.equal(identity.focused, false);
  await click('.tree-row[title^="scenes/main.game.json"]');
  await until(
    () =>
      js(
        'Number(document.querySelector(".engine-viewport")?.dataset.modelResourcesReady)>0',
      ),
    'scene resource',
  );
  await shot('scene');
  await click('.tree-row[title^="models/signal-lantern.model.json"]');
  await until(
    () =>
      js(
        'document.querySelector(".model-editor")?.dataset.modelStatus==="ready"',
      ),
    'editable model',
  );
  assert.equal(
    await js(
      'Number(document.querySelector(".model-editor").dataset.modelTriangles)',
    ),
    1732,
  );
  assert.equal(
    await js('document.querySelector(".model-editor").dataset.modelKind'),
    'recipe',
  );
  await shot('model');
  await click('[aria-label="模型部件树"] [role="treeitem"]');
  await click('[aria-label="UV 工作区"]');
  await until(
    () =>
      js(
        `!!document.querySelector(${JSON.stringify('[aria-label="中央 UV 工作区"]')})`,
      ),
    'UV workspace',
  );
  const uvFaces = await js(
    'document.querySelectorAll("[data-uv-face]").length',
  );
  assert(
    uvFaces > 0,
    'UV must contain actual face geometry, not an empty workspace',
  );
  await shot('uv');
  await click('.tree-row[title^="assets/materials/ochre-shell.material.json"]');
  await until(
    () =>
      js(
        `!!document.querySelector(${JSON.stringify('[aria-label="共享材质名称"]')})`,
      ),
    'material editor',
  );
  assert.equal(
    await js(
      `document.querySelector(${JSON.stringify('[aria-label="共享材质名称"]')}).disabled`,
    ),
    false,
  );
  await until(
    () =>
      js(
        'document.querySelector(".material-document-preview output")?.textContent.startsWith("预览就绪")',
      ),
    'material GPU preview',
  );
  const previewGeometry = await js(
    `(()=>{const b=document.querySelector('.material-document-body').getBoundingClientRect();const c=document.querySelector('.material-document-preview canvas').getBoundingClientRect();return {bodyWidth:b.width,bodyBottom:b.bottom,canvasBottom:c.bottom,canvasHeight:c.height}})()`,
  );
  assert(
    previewGeometry.bodyWidth > 600,
    'This case must exercise side-by-side material panels',
  );
  assert(
    previewGeometry.canvasHeight >= 145 &&
      previewGeometry.canvasBottom <= previewGeometry.bodyBottom + 1,
    'Material preview must fit without property-list stretching',
  );
  await shot('material');
  const materialPath = 'assets/materials/ochre-shell.material.json';
  const materialFile = join(project, materialPath);
  const originalMaterial = JSON.parse(readFileSync(materialFile, 'utf8'));
  const nameSelector = '[aria-label="共享材质名称"]';
  const testName = `${originalMaterial.name} - packaged edit check`;
  await enterText(nameSelector, testName);
  await until(
    () =>
      js(
        'document.querySelector(".material-document .model-editor-toolbar")?.textContent.includes("源文件未保存")',
      ),
    'material dirty feedback',
  );
  await saveMaterial();
  await until(
    () => JSON.parse(readFileSync(materialFile, 'utf8')).name === testName,
    'material persisted',
  );
  await until(
    () =>
      js(
        'document.querySelector(".material-document .model-editor-toolbar")?.textContent.includes("源文件已保存")',
      ),
    'material saved feedback',
  );
  await click('[aria-label="关闭 ochre-shell.material.json"]');
  await click('.tree-row[title^="assets/materials/ochre-shell.material.json"]');
  await until(
    async () => (await fieldValue(nameSelector)) === testName,
    'saved material reopen',
  );
  await shot('material-reopened');
  await enterText(nameSelector, originalMaterial.name);
  await saveMaterial();
  await until(
    () =>
      JSON.parse(readFileSync(materialFile, 'utf8')).name ===
      originalMaterial.name,
    'material restored',
  );
  assert.deepEqual(
    JSON.parse(readFileSync(materialFile, 'utf8')),
    originalMaterial,
  );
  const current = await js(
    '(async()=>{const r=await window.aiGameStudio.projects.current();if(!r.ok)throw new Error(JSON.stringify(r.error));return r.value.root})()',
  );
  assert.equal(resolve(current), project);
  for (const [path, bytes] of Object.entries(files)) {
    if (
      path.endsWith('/') ||
      path.startsWith('.ai/') ||
      path.startsWith('.codex/') ||
      path === 'settings/project.json'
    )
      continue;
    if (path === 'assets/asset-manifest.json') {
      const before = JSON.parse(Buffer.from(bytes).toString('utf8'));
      const after = JSON.parse(readFileSync(join(project, path), 'utf8'));
      const normalize = (manifest) => ({
        ...manifest,
        assets: [...manifest.assets].sort((a, b) => a.id.localeCompare(b.id)),
      });
      // Saving replaces the material registration at the end of this ID-addressed list.
      assert.deepEqual(normalize(after), normalize(before));
      continue;
    }
    assert.equal(
      digest(readFileSync(join(project, path))),
      digest(bytes),
      `Authored source changed: ${path}`,
    );
  }
  const result = {
    result: 'passed',
    evidence,
    bundle,
    studioZipSha256,
    packagedSource: manifest.source,
    studioLicensesVerified: true,
    project,
    identity,
    actualPackagedMain: true,
    packagedFilesVerified: Object.keys(manifest.files).length,
    sceneResourceLoaded: true,
    recipeEditor: true,
    triangles: 1732,
    uvWorkspace: true,
    uvFaces,
    materialControls: true,
    materialGpuPreview: true,
    previewGeometry,
    authoredSourcesUnchanged: true,
    assetManifestEntriesUnchanged: true,
    assetManifestOrderMayChange: true,
    separateUserData: true,
    independentMachine: false,
    userAcceptance: false,
    editingAndSave: 'MATERIAL_RENAME_SAVE_CLOSE_REOPEN_RESTORE_PASSED',
  };
  writeFileSync(join(evidence, 'result.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
  void evaluate('__r7electron.app.exit(0)').catch(() => {});
} catch (error) {
  if (socket?.readyState === WebSocket.OPEN) {
    await shot('failure').catch(() => {});
    void evaluate('__r7electron.app.exit(1)').catch(() => {});
  }
  writeFileSync(
    join(evidence, 'failure.json'),
    JSON.stringify({ error: String(error), evidence }, null, 2),
  );
  throw error;
} finally {
  socket?.close();
  await pause(500);
  if (child.exitCode === null) child.kill(); // Only this disposable test child.
}
