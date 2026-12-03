import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { app } from 'electron';
import { probeMediaFormats } from './r17-workbench-media-format-probe.mjs';
const config = JSON.parse(readFileSync(process.argv[2], 'utf8')),
  { out, root, appRoot, prepared } = config;
process.env.AIGAME_STUDIO_ROOT = appRoot;
process.env.AIGAME_STUDIO_USER_DATA = out + '/user-data';
process.env.AIGAME_STUDIO_UI2_GATE_PROJECT = root;
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = out + '/compute';
delete process.env.AIGAME_STUDIO_OPEN_PROJECT;
let win,
  started = false;
const cases = [],
  errors = [];
let formatCases = [];
const js = (code) => win.webContents.executeJavaScript(code);
async function observeUrls() {
  await js(
    `(()=>{const urls=new Map(),create=URL.createObjectURL.bind(URL),revoke=URL.revokeObjectURL.bind(URL);window.__resourceUrls=urls;URL.createObjectURL=blob=>{const url=create(blob);urls.set(url,{blob,revoked:false});return url;};URL.revokeObjectURL=url=>{const entry=urls.get(url);if(entry){entry.revoked=true;entry.blob=null;}revoke(url);};})()`,
  );
}
async function check(id, run) {
  try {
    cases.push({ id, status: 'PASS', details: await run() });
  } catch (error) {
    cases.push({ id, status: 'FAIL', error: String(error.stack ?? error) });
  }
}
async function wait(code) {
  const end = Date.now() + 15000;
  while (Date.now() < end) {
    if (await js(`Boolean(${code})`)) return;
    await new Promise((r) => setTimeout(r, 30));
  }
  throw Error('Timed out: ' + code);
}
async function probe() {
  if (started) return;
  started = true;
  try {
    await wait(
      "document.querySelector('.ide-shell-v2') && window.aiGameStudio",
    );
    await js("document.querySelector('button[title=源代码管理]').click()");
    await observeUrls();
    for (const spec of prepared) {
      try {
        const selector = `.changeset-card[data-change-id="${spec.id}"] button[title="打开 ${spec.path} 的 ChangeSet Diff"]`;
        await wait(`document.querySelector(${JSON.stringify(selector)})`);
        await js(`document.querySelector(${JSON.stringify(selector)}).click()`);
        await wait(
          "document.querySelector('.changeset-resource-review') || document.querySelector('.diff-loading[data-error=true]')",
        );
        assert.equal(
          await js(
            "Boolean(document.querySelector('.changeset-resource-review'))",
          ),
          true,
          await js("document.querySelector('.diff-loading')?.textContent"),
        );
        const side = `.changeset-resource-side[data-side="${spec.side}"]`;
        await wait(
          `document.querySelector(${JSON.stringify(side)})?.dataset.state==='ready'`,
        );
        const evidence = await js(
          `(async()=>{const e=document.querySelector(${JSON.stringify(side)}),media=e.querySelector('img,audio');if(!media)return {hash:e.dataset.hash,inspection:e.dataset.inspection,body:e.textContent};const bytes=await window.__resourceUrls.get(media.src).blob.arrayBuffer();return {hash:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(v=>v.toString(16).padStart(2,'0')).join(''),size:bytes.byteLength,width:media.naturalWidth,height:media.naturalHeight,duration:media.duration};})()`,
        );
        assert.equal(evidence.hash, spec.hash);
        if (spec.kind !== 'model') assert.equal(evidence.size, spec.size);
        if (spec.kind === 'image') {
          assert.equal(evidence.width, 128);
          assert.equal(evidence.height, 96);
          const pixels = await js(
            `(()=>{const image=document.querySelector(${JSON.stringify(side + ' img')}),canvas=document.createElement('canvas');canvas.width=128;canvas.height=96;const context=canvas.getContext('2d');context.drawImage(image,0,0);return [[10,10],[100,10],[100,80]].map(([x,y])=>Array.from(context.getImageData(x,y,1,1).data));})()`,
          );
          assert.deepEqual(pixels, [
            [30, 160, 210, 255],
            [220, 90, 60, 255],
            [80, 180, 100, 255],
          ]);
          evidence.pixels = pixels;
        }
        if (spec.kind === 'audio') {
          assert(Math.abs(evidence.duration - 1) < 0.01);
          await js(
            `document.querySelector(${JSON.stringify(side + ' audio')}).muted=true`,
          );
          await js(
            `document.querySelector(${JSON.stringify(side + ' button[data-action=play]')}).click()`,
          );
          await wait(
            `document.querySelector(${JSON.stringify(side + ' audio')})?.currentTime>0`,
          );
          await js(
            `window.__resourceLastAudio=document.querySelector(${JSON.stringify(side + ' audio')})`,
          );
        }
        if (spec.kind === 'model') {
          assert.equal(
            await js(
              "window.__resourceLastAudio?.paused && !window.__resourceLastAudio?.getAttribute('src')",
            ),
            true,
          );
          await js('window.__resourceLastAudio=null');
        }
        if (spec.kind === 'model') {
          assert.equal(evidence.inspection, 'static-glb');
          assert.match(evidence.body, /尚未.*形状|形状.*尚未/);
        }
        await js(
          'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))',
        );
        writeFileSync(
          out + '/' + spec.name + '.png',
          (await win.webContents.capturePage()).toPNG(),
        );
        cases.push({ id: spec.name, status: 'PASS', details: evidence });
      } catch (error) {
        cases.push({
          id: spec.name,
          status: 'FAIL',
          error: String(error.stack ?? error),
        });
      }
    }
    await check('media-urls-released-on-switch-and-close', async () => {
      const before = await js(
        'Array.from(window.__resourceUrls.values()).map(e=>({revoked:e.revoked,bytes:e.blob?.size??0}))',
      );
      assert.equal(before.filter((e) => !e.revoked).length, 1);
      assert(before.some((e) => e.revoked));
      await js(
        "document.querySelector('.document-tab.active .document-tab-close').click()",
      );
      await wait(
        "!document.querySelector('.changeset-resource-review') || document.querySelector('.changeset-resource-side[data-state=ready]')",
      );
      const entries = await js(
        'Array.from(window.__resourceUrls.values()).map(e=>({revoked:e.revoked,bytes:e.blob?.size??0}))',
      );
      assert(entries.every((e) => e.revoked && e.bytes === 0));
      return { entries, audioStoppedOnSwitch: true };
    });
    await check('restored-resource-tab-exact-evidence', async () => {
      const spec = prepared[0],
        selector = `.changeset-card[data-change-id="${spec.id}"] button[title="打开 ${spec.path} 的 ChangeSet Diff"]`;
      await js(`document.querySelector(${JSON.stringify(selector)}).click()`);
      await wait(
        "document.querySelector('.changeset-resource-side[data-side=after]')?.dataset.state==='ready'",
      );
      await new Promise((r) => setTimeout(r, 700));
      const loaded = new Promise((r) =>
        win.webContents.once('did-finish-load', r),
      );
      win.webContents.reload();
      await loaded;
      await observeUrls();
      await wait(
        "document.querySelector('.changeset-resource-side[data-side=after]')?.dataset.state==='ready'",
      );
      const value = await js(
        "document.querySelector('.changeset-resource-side[data-side=after]').dataset.hash",
      );
      assert.equal(value, spec.hash);
      return { hash: value, restored: true };
    });
    await check('narrow-and-150-percent-layout', async () => {
      const observations = [];
      for (const zoom of [1, 1.5]) {
        win.setSize(zoom === 1 ? 960 : 1440, zoom === 1 ? 720 : 1080);
        await win.webContents.setZoomFactor(zoom);
        await new Promise((r) => setTimeout(r, 200));
        const geometry = await js(
          "(()=>{const root=document.querySelector('.changeset-resource-review'),r=root.getBoundingClientRect();return {viewport:[innerWidth,innerHeight],root:[r.x,r.y,r.width,r.height],scrollWidth:root.scrollWidth,clientWidth:root.clientWidth,columns:getComputedStyle(document.querySelector('.changeset-resource-sides')).gridTemplateColumns};})()",
        );
        assert(geometry.root[2] > 200);
        assert(geometry.scrollWidth <= geometry.clientWidth + 1);
        assert.equal(geometry.columns.split(' ').length, 1);
        observations.push({ zoom, ...geometry });
        writeFileSync(
          out + `/layout-${zoom}.png`,
          (await win.webContents.capturePage()).toPNG(),
        );
      }
      await win.webContents.setZoomFactor(1);
      win.setSize(1440, 920);
      return observations;
    });
    await check('local-media-only-csp', async () => {
      const result = await js(
        `(async()=>{const policy=document.querySelector('meta[http-equiv="Content-Security-Policy"]').content;const blocked=await Promise.all(['img','audio'].map(tag=>new Promise(resolve=>{const element=document.createElement(tag),url='https://example.invalid/resource-review-'+tag;const done=value=>{clearTimeout(timer);document.removeEventListener('securitypolicyviolation',listener);element.removeAttribute('src');if(tag==='audio')element.load();resolve(value);};const listener=event=>{if(event.blockedURI===url)done(true);};const timer=setTimeout(()=>done(false),1500);document.addEventListener('securitypolicyviolation',listener);element.src=url;if(tag==='audio')element.load();})));return {policy,blocked};})()`,
      );
      const directives = Object.fromEntries(
        result.policy
          .split(';')
          .map((s) => s.trim().split(/\s+/))
          .filter((x) => x[0])
          .map(([key, ...values]) => [key, values]),
      );
      assert.deepEqual(directives['img-src'], ["'self'", 'data:', 'blob:']);
      assert.deepEqual(directives['media-src'], ["'self'", 'data:', 'blob:']);
      for (const key of ['connect-src', 'object-src', 'frame-src'])
        assert.deepEqual(directives[key], ["'none'"]);
      assert.deepEqual(directives['script-src'], ["'self'"]);
      assert.deepEqual(result.blocked, [true, true]);
      return result;
    });
    if (config.extraFormats?.length)
      formatCases = await probeMediaFormats({ specs: config.extraFormats, js, wait, win, out });
  } catch (error) {
    errors.push(String(error.stack ?? error));
  } finally {
    writeFileSync(
      out + '/dom.txt',
      await js('document.body.innerText').catch(String),
    );
    const status =
      errors.length || [...cases, ...formatCases].some((c) => c.status === 'FAIL') ? 'FAIL' : 'PASS';
    writeFileSync(
      out + '/ui-result.json',
      JSON.stringify(
        {
          status,
          cases,
          formatCases,
          errors,
          versions: process.versions,
          qualification: 'NOT_RUN',
          physicalAudibility: 'NOT_RUN',
          modelShapePresentation: 'NOT_EXERCISED_BY_METADATA_CASES',
        },
        null,
        2,
      ),
    );
    win?.destroy();
    app.exit(status === 'PASS' ? 0 : 1);
  }
}
app.on('browser-window-created', (_event, w) => {
  win = w;
  w.webContents.once('did-finish-load', () => {
    w.showInactive();
    void probe();
  });
});
await import(pathToFileURL(appRoot + '/dist/electron/main/main.js').href);
