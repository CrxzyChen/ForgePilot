import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { app, ipcMain } from 'electron';

const config = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const { out, root, appRoot, changeId, expected } = config;
process.env.AIGAME_STUDIO_ROOT = appRoot;
process.env.AIGAME_STUDIO_USER_DATA = out + '/user-data';
process.env.AIGAME_STUDIO_UI2_GATE_PROJECT = root;
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = out + '/compute';
delete process.env.AIGAME_STUDIO_OPEN_PROJECT;
let win,
  started = false;
const cases = [],
  errors = [];
// Observe real handlers without replacing results, timing, or admission behavior.
const reads = [],
  cancellations = [];
const ordinaryHandle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, handler) =>
  ordinaryHandle(channel, async (event, ...args) => {
    if (channel === 'studio:workspace:model-import-preview-cancel')
      cancellations.push(args[0]);
    if (channel !== 'studio:changeset:read-file-review')
      return handler(event, ...args);
    const observation = { input: args[0], requestId: args[1], settled: false };
    reads.push(observation);
    try {
      const result = await handler(event, ...args);
      observation.ok = result.ok;
      observation.error = result.error;
      if (result.ok)
        observation.sides = Object.fromEntries(
          ['before', 'after'].map((side) => {
            const p = result.value[side];
            return [
              side,
              {
                exists: p.exists,
                fileHash: p.fileHash,
                total: p.total,
                nextOffset: p.nextOffset,
              },
            ];
          }),
        );
      return result;
    } finally {
      observation.settled = true;
    }
  });
const js = (code) => win.webContents.executeJavaScript(code);
async function until(predicate) {
  const end = Date.now() + 20000;
  while (Date.now() < end) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw Error('Main-process observation timed out');
}
async function open(id) {
  const selector = `.changeset-card[data-change-id="${id}"] .changeset-file-link`;
  await wait(`document.querySelector(${JSON.stringify(selector)})`);
  await js(`document.querySelector(${JSON.stringify(selector)}).click()`);
}
async function closeReview(name) {
  await js(
    `document.querySelector(${JSON.stringify('button[aria-label="关闭 ' + name + ' (AI Diff)"]')}).click()`,
  );
  await wait(
    "!document.querySelector('.monaco-diff-editor') && !document.querySelector('.diff-loading')",
  );
}
async function completeModels() {
  await wait("document.querySelector('.monaco-diff-editor')");
  const values = await models();
  for (const side of ['before', 'after'])
    assert(
      values.some(
        (v) =>
          v.hash === expected[side + 'Hash'] &&
          v.length === expected[side + 'Length'],
      ),
      JSON.stringify(values),
    );
  return values;
}
async function captureSettled(path) {
  await wait(
    "Array.from(document.querySelectorAll('.monaco-diff-editor .view-line')).some(e=>e.textContent.includes('OLD-FIRST'))",
  );
  await wait("document.querySelector('.diff-stats [data-tone=added]')");
  await js(
    'document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))',
  );
  await new Promise((r) => setTimeout(r, 500));
  const geometry = await js(
    `Array.from(document.querySelectorAll('.monaco-diff-editor .view-line')).filter(e=>e.textContent.includes('FIRST')).map(e=>{const ancestors=[];for(let p=e;p && ancestors.length<8;p=p.parentElement){const r=p.getBoundingClientRect(),s=getComputedStyle(p);ancestors.push({tag:p.tagName,className:p.className,text:p===e?p.textContent:undefined,x:r.x,y:r.y,width:r.width,height:r.height,color:s.color,visibility:s.visibility,opacity:s.opacity,overflow:s.overflow,transform:s.transform});}return ancestors;})`,
  );
  writeFileSync(path + '.geometry.json', JSON.stringify(geometry, null, 2));
  writeFileSync(path, (await win.webContents.capturePage()).toPNG());
}
async function visibleFirstText(value = 'OLD-FIRST') {
  return js(`Array.from(document.querySelectorAll('.monaco-diff-editor .view-line')).filter(e=>e.textContent===${JSON.stringify(value)}).map(e=>{
    const text=e.querySelector('span'),r=text.getBoundingClientRect();let box={left:r.left,right:r.right,top:r.top,bottom:r.bottom};const clips=[];
    for(let p=text.parentElement;p;p=p.parentElement){const s=getComputedStyle(p),r=p.getBoundingClientRect(),paint=s.contain==='strict'||s.contain==='content'||s.contain.includes('paint');if(paint||['hidden','clip','auto','scroll'].includes(s.overflowX)){box.left=Math.max(box.left,r.left);box.right=Math.min(box.right,r.right);}if(paint||['hidden','clip','auto','scroll'].includes(s.overflowY)){box.top=Math.max(box.top,r.top);box.bottom=Math.min(box.bottom,r.bottom);}if(paint||s.overflowX!=='visible'||s.overflowY!=='visible')clips.push({className:p.className,overflowX:s.overflowX,overflowY:s.overflowY,contain:s.contain});}
    return {visible:box.right>box.left&&box.bottom>box.top,box,clips};})`);
}
async function wheel(deltaY) {
  // Chromium's synthetic WheelEvent leaves the legacy wheelDeltaY at zero.
  // Monaco 0.52 reads that field first; provide the equivalent pixel delta.
  return js(
    `(()=>{const event=new WheelEvent('wheel',{bubbles:true,cancelable:true,deltaY:${deltaY},deltaMode:0});Object.defineProperty(event,'wheelDeltaY',{value:${-deltaY * 3}});const consumed=!document.querySelector('.modified-in-monaco-diff-editor .monaco-scrollable-element').dispatchEvent(event);return {deltaY:event.deltaY,wheelDeltaY:event.wheelDeltaY,consumed};})()`,
  );
}
async function wait(code) {
  const end = Date.now() + 20000;
  while (Date.now() < end) {
    const value = await js(`Boolean(${code})`);
    if (value) return value;
    await new Promise((r) => setTimeout(r, 30));
  }
  throw Error('Timed out: ' + code);
}
async function models() {
  return js(`(async()=>{
    const models=window.__r17ReviewModels?.()??[];
    return Promise.all(models.map(async m=>({uri:m.uri,length:m.value.length,hash:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(m.value)))).map(n=>n.toString(16).padStart(2,'0')).join('')})));
  })()`);
}
async function check(id, run) {
  try {
    cases.push({ id, status: 'PASS', details: await run() });
  } catch (e) {
    cases.push({ id, status: 'FAIL', error: String(e.stack ?? e) });
  }
}
async function probe() {
  if (started) return;
  started = true;
  try {
    await wait(
      "document.querySelector('.ide-shell-v2') && window.aiGameStudio",
    );
    await js('document.querySelector(\'button[title="源代码管理"]\')?.click()');
    const selector = `.changeset-card[data-change-id="${changeId}"] .changeset-file-link`;
    await wait(`document.querySelector(${JSON.stringify(selector)})`);
    await js(`document.querySelector(${JSON.stringify(selector)}).click()`);
    await wait(
      "document.querySelector('.diff-editor') || document.querySelector('.monaco-diff-editor') || document.querySelector('.diff-loading[data-error=true]')",
    );
    await check('large-omitted-unicode-initial-open', async () => {
      const values = await models();
      assert(
        values.some(
          (v) =>
            v.hash === expected.beforeHash &&
            v.length === expected.beforeLength,
        ),
        JSON.stringify(values),
      );
      assert(
        values.some(
          (v) =>
            v.hash === expected.afterHash && v.length === expected.afterLength,
        ),
        JSON.stringify(values),
      );
      return { models: values };
    });
    await captureSettled(out + '/initial.png');
    await check(
      'inline-deleted-text-survives-origin-offset-clipping',
      async () => {
        const visibility = await visibleFirstText();
        assert(
          visibility.some((v) => v.visible),
          JSON.stringify(visibility),
        );
        assert.equal(
          await js(
            "getComputedStyle(document.querySelector('.modified-in-monaco-diff-editor .monaco-scrollable-element')).overflow",
          ),
          'hidden',
        );
        return { visibility, outerViewportClips: true };
      },
    );
    // Durable tab state uses the ordinary document session; reload exercises restoration.
    await new Promise((r) => setTimeout(r, 900));
    const loaded = new Promise((r) =>
      win.webContents.once('did-finish-load', r),
    );
    win.webContents.reload();
    await loaded;
    await wait(
      "document.querySelector('.monaco-diff-editor') || document.querySelector('.diff-loading[data-error=true]')",
    );
    await check('large-omitted-unicode-restored-tab', async () => {
      const values = await models();
      assert(
        values.some(
          (v) =>
            v.hash === expected.beforeHash &&
            v.length === expected.beforeLength,
        ),
        JSON.stringify(values),
      );
      assert(
        values.some(
          (v) =>
            v.hash === expected.afterHash && v.length === expected.afterLength,
        ),
        JSON.stringify(values),
      );
      return { models: values };
    });
    await captureSettled(out + '/restored.png');
    await check(
      'inline-scroll-side-by-side-and-small-file-preserved',
      async () => {
        const wheelDown = await wheel(570);
        await new Promise((r) => setTimeout(r, 300));
        assert(!(await visibleFirstText()).some((v) => v.visible));
        writeFileSync(
          out + '/scrolled.png',
          (await win.webContents.capturePage()).toPNG(),
        );
        const wheelUp = await wheel(-570);
        await new Promise((r) => setTimeout(r, 300));
        assert((await visibleFirstText()).some((v) => v.visible));
        await js(
          "document.querySelector('button[aria-label=并排布局]').click()",
        );
        await wait(
          "document.querySelector('.diff-editor[data-layout=side-by-side]')",
        );
        await captureSettled(out + '/side-by-side.png');
        const original = await visibleFirstText(),
          modified = await visibleFirstText('NEW-FIRST');
        assert(original.some((v) => v.visible));
        assert(modified.some((v) => v.visible));
        assert.equal(
          await js(
            "getComputedStyle(document.querySelector('.modified-in-monaco-diff-editor .lines-content')).overflow",
          ),
          'hidden',
        );
        await js(
          "document.querySelector('button[aria-label=自动布局]').click()",
        );
        await wait(
          "document.querySelector('.diff-editor[data-layout=inline]')",
        );
        await open(config.smallChangeId);
        await wait(
          "Array.from(document.querySelectorAll('.view-line')).some(e=>e.textContent==='SMALL-FIRST')",
        );
        await js(
          'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))',
        );
        const small = await visibleFirstText('SMALL-FIRST');
        assert(small.some((v) => v.visible));
        await js(
          'document.querySelector(\'button[aria-label="关闭 small-review.txt (AI Diff)"]\').click()',
        );
        await wait(
          '!document.querySelector(\'button[aria-label="关闭 small-review.txt (AI Diff)"]\')',
        );
        await open(changeId);
        await completeModels();
        return {
          inlineScroll: true,
          wheelDown,
          wheelUp,
          sideBySideOriginal: original,
          sideBySideModified: modified,
          small,
        };
      },
    );
    await check('closed-models-disposed-and-fresh-reopen', async () => {
      await closeReview('review.txt');
      assert.equal(
        (await models()).filter((m) =>
          [expected.beforeHash, expected.afterHash].includes(m.hash),
        ).length,
        0,
      );
      const count = reads.length;
      await open(changeId);
      const values = await completeModels();
      assert(reads.length > count);
      return {
        freshRequest: reads.at(-1).requestId,
        models: values,
        closedModels: 0,
      };
    });
    await check('corrupt-evidence-error-and-explicit-retry', async () => {
      await closeReview('review.txt');
      const cache =
        root + '/.aigame/local/changes/review-content/' + expected.beforeHash;
      const original = readFileSync(cache);
      try {
        writeFileSync(cache, 'CORRUPTED EVIDENCE');
        await open(changeId);
        await wait("document.querySelector('.diff-loading[data-error=true]')");
        assert.equal(
          reads.at(-1).error?.code,
          'CHANGESET_REVIEW_HASH_MISMATCH',
        );
        assert.equal(
          await js("Boolean(document.querySelector('.monaco-diff-editor'))"),
          false,
        );
        const failed = reads.at(-1).requestId;
        win.setSize(960, 640);
        await new Promise((r) => setTimeout(r, 100));
        const boxes = await js(
          "Array.from(document.querySelectorAll('.diff-loading button')).map(e=>{const r=e.getBoundingClientRect();return {text:e.textContent,x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height,viewport:[innerWidth,innerHeight]}})",
        );
        assert.equal(boxes.length, 2);
        assert(
          boxes.every(
            (b) =>
              b.width > 0 &&
              b.height > 0 &&
              b.x >= 0 &&
              b.y >= 0 &&
              b.right <= b.viewport[0] &&
              b.bottom <= b.viewport[1],
          ),
          JSON.stringify(boxes),
        );
        writeFileSync(
          out + '/error.png',
          (await win.webContents.capturePage()).toPNG(),
        );
        writeFileSync(cache, original);
        await js(
          "Array.from(document.querySelectorAll('.diff-loading button')).find(e=>e.textContent==='重新读取').click()",
        );
        await completeModels();
        assert.notEqual(reads.at(-1).requestId, failed);
        return {
          rejectedCode: 'CHANGESET_REVIEW_HASH_MISMATCH',
          failed,
          retry: reads.at(-1).requestId,
          buttons: boxes,
        };
      } finally {
        writeFileSync(cache, original);
        win.setSize(1440, 920);
      }
    });
    await check('close-inflight-cancels-without-stale-completion', async () => {
      await closeReview('review.txt');
      const count = reads.length;
      await open(changeId);
      await until(() => reads.length > count);
      const reading = reads.at(-1);
      assert.equal(reading.settled, false);
      await js(
        "Array.from(document.querySelectorAll('.diff-loading button')).find(e=>e.textContent==='关闭此标签').click()",
      );
      await until(
        () => reading.settled && cancellations.includes(reading.requestId),
      );
      assert.equal(reading.ok, false);
      assert.match(reading.error.code, /CANCELLED/);
      await wait(
        "!document.querySelector('.monaco-diff-editor') && !document.querySelector('.diff-loading')",
      );
      assert.equal(
        (await models()).filter((m) =>
          [expected.beforeHash, expected.afterHash].includes(m.hash),
        ).length,
        0,
      );
      await open(changeId);
      await completeModels();
      assert.notEqual(reads.at(-1).requestId, reading.requestId);
      return {
        cancelled: reading.requestId,
        error: reading.error.code,
        reopened: reads.at(-1).requestId,
      };
    });
    await closeReview('review.txt');
    await check('true-empty-file-is-existing-not-unavailable', async () => {
      await open(config.emptyChangeId);
      await wait("document.querySelector('.monaco-diff-editor')");
      const read = reads.findLast((r) => r.input.id === config.emptyChangeId);
      assert.equal(read.ok, true);
      assert.deepEqual(read.sides.before, {
        exists: false,
        fileHash: null,
        total: 0,
        nextOffset: null,
      });
      assert.deepEqual(read.sides.after, {
        exists: true,
        fileHash:
          'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        total: 0,
        nextOffset: null,
      });
      await closeReview('empty-review.txt');
      return read.sides;
    });
    await check('binary-is-explicit-unavailable-not-empty', async () => {
      await open(config.binaryChangeId);
      await wait("document.querySelector('.diff-loading[data-error=true]')");
      assert.match(
        await js("document.querySelector('.diff-loading').textContent"),
        /二进制资源.*尚未完成资源内容审阅/,
      );
      assert.equal(
        await js("Boolean(document.querySelector('.monaco-diff-editor'))"),
        false,
      );
      assert.equal(reads.at(-1).error.code, 'CHANGESET_REVIEW_BINARY');
      await closeReview('binary-review.txt');
      return { code: 'CHANGESET_REVIEW_BINARY', emptyDiff: false };
    });
    await check(
      'switch-inflight-cancels-and-reopens-exact-version',
      async () => {
        await open(config.emptyChangeId);
        await wait("document.querySelector('.monaco-diff-editor')");
        const count = reads.length;
        await open(changeId);
        await until(() => reads.length > count);
        const reading = reads.at(-1);
        assert.equal(reading.settled, false);
        await js(
          "Array.from(document.querySelectorAll('.document-tab-select')).find(e=>e.textContent.includes('empty-review.txt')).click()",
        );
        await until(
          () => reading.settled && cancellations.includes(reading.requestId),
        );
        assert.equal(reading.ok, false);
        assert.match(reading.error.code, /CANCELLED/);
        await wait("document.querySelector('.monaco-diff-editor')");
        assert.equal(
          (await models()).filter((m) =>
            [expected.beforeHash, expected.afterHash].includes(m.hash),
          ).length,
          0,
        );
        await open(changeId);
        await completeModels();
        return {
          cancelled: reading.requestId,
          code: reading.error.code,
          reopened: reads.at(-1).requestId,
        };
      },
    );
  } catch (e) {
    errors.push(String(e.stack ?? e));
  } finally {
    writeFileSync(
      out + '/ipc-observation.json',
      JSON.stringify({ reads, cancellations }, null, 2),
    );
    const dom = await js('document.body.innerText').catch(String);
    writeFileSync(out + '/dom.txt', dom);
    writeFileSync(
      out + '/ui-result.json',
      JSON.stringify(
        {
          status:
            errors.length || cases.some((c) => c.status === 'FAIL')
              ? 'FAIL'
              : 'PASS',
          cases,
          errors,
          versions: process.versions,
          observer:
            'Read-only Monaco model enumeration injected only into this private build',
          qualification: 'NOT_RUN',
        },
        null,
        2,
      ),
    );
    win?.destroy();
    app.exit(errors.length || cases.some((c) => c.status === 'FAIL') ? 1 : 0);
  }
}
app.on('browser-window-created', (_e, w) => {
  win = w;
  w.webContents.once('did-finish-load', () => {
    w.showInactive();
    void probe();
  });
});
await import(pathToFileURL(appRoot + '/dist/electron/main/main.js').href);
