/** Actual Electron candidate review: native admission, real WebGL and import. */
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
  calls = [],
  consoleErrors = [];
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
    throw Error('ANIMATION_REVIEW_REMOTE_NETWORK_FORBIDDEN');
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
      channel.includes('model-preview') ||
      channel.startsWith('studio:changeset:');
    if (!tracked) return listener(event, ...args);
    const record = { channel, args, startedAt: Date.now() };
    calls.push(record);
    try {
      const result = await listener(event, ...args);
      record.finishedAt = Date.now();
      // Do not duplicate megabytes of admitted vertex/texture payload in evidence.
      record.result =
        channel === 'studio:asset-candidate:model-preview' && result?.ok
          ? {
              ok: true,
              value: {
                sha256: result.value.sha256,
                animation: result.value.model.animation
                  ? {
                      clips: result.value.model.animation.clips,
                      durations: result.value.model.animation.source.clips.map(
                        (clip) => ({
                          id: clip.id,
                          durationTicks: clip.durationTicks,
                        }),
                      ),
                    }
                  : null,
              },
            }
          : result;
      return result;
    } catch (error) {
      record.error = String(error);
      throw error;
    }
  });
const js = (code) => win.webContents.executeJavaScript(code);
async function wait(code, timeout = 45000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await js(`Boolean(${code})`)) return;
    await sleep(40);
  }
  throw Error(`Timed out: ${code}`);
}
async function until(fn, timeout = 45000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (fn()) return;
    await sleep(40);
  }
  throw Error('Timed out waiting for native transaction.');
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
const viewport = `${dialog} .changeset-model-review`;
const clipSelect = `${viewport} select[aria-label="预览动作"]`;
const seekSlider = `${viewport} input[aria-label="动作进度"]`;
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
  await click(
    `button[data-candidate-id="${selected.candidateId}"][data-action="review-model"],button[data-candidate-id="${selected.candidateId}"][data-action="open-candidate-review"]`,
  );
  await wait(
    `document.querySelector(${JSON.stringify(dialog)})?.dataset.candidateId===${JSON.stringify(selected.candidateId)}`,
  );
  await wait(
    `document.querySelector(${JSON.stringify(viewport)})?.dataset.modelState==='ready'`,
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
  assert(prepared.files.length >= 2);
  await wait(
    `document.querySelector(${JSON.stringify(dialog)})?.textContent.includes(${JSON.stringify(prepared.files[0].path)})`,
  );
  return prepared;
}
async function job(key) {
  const response = await js('window.aiGameStudio.workspace.assetJobs.list()');
  assert.equal(response.ok, true, JSON.stringify(response));
  return response.value.find((value) => value.id === item(key).jobId);
}
const previewCalls = () =>
  calls.filter(
    (call) => call.channel === 'studio:asset-candidate:model-preview',
  ).length;
async function settle() {
  await js(
    'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))',
  );
  await sleep(150);
}
async function capture(name) {
  await settle();
  const rect = await js(
    `(()=>{const r=document.querySelector(${JSON.stringify(`${viewport} canvas`)}).getBoundingClientRect();return{x:Math.ceil(r.x),y:Math.ceil(r.y),width:Math.floor(r.width)-1,height:Math.floor(r.height)-1};})()`,
  );
  assert(rect.width > 100 && rect.height > 100, JSON.stringify(rect));
  const image = await win.webContents.capturePage(rect);
  writeFileSync(join(out, `${name}.png`), image.toPNG());
  return {
    name,
    bitmap: image.toBitmap(),
    size: image.getSize(),
    sha256: hash(image.toPNG()),
  };
}
function difference(a, b) {
  assert.deepEqual(a.size, b.size);
  let pixels = 0,
    totalDifference = 0;
  for (let i = 0; i < a.bitmap.length; i += 4) {
    const d =
      Math.abs(a.bitmap[i] - b.bitmap[i]) +
      Math.abs(a.bitmap[i + 1] - b.bitmap[i + 1]) +
      Math.abs(a.bitmap[i + 2] - b.bitmap[i + 2]);
    if (d > 12) pixels++;
    totalDifference += d;
  }
  return {
    pixels,
    fraction: pixels / (a.bitmap.length / 4),
    totalDifference,
    a: a.sha256,
    b: b.sha256,
  };
}
async function selectClip(id) {
  await js(
    `(()=>{const e=document.querySelector(${JSON.stringify(clipSelect)});e.value=${JSON.stringify(id)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await settle();
}
async function seek(tick) {
  await js(
    `(()=>{const e=document.querySelector(${JSON.stringify(seekSlider)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(String(tick))});e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await settle();
}
async function animationState() {
  return js(
    `(()=>{const e=document.querySelector(${JSON.stringify(viewport)}),t=e?.querySelector('[data-animation-tick]');return{state:e?.dataset.animationState,tick:Number(t?.dataset.animationTick??e?.dataset.animationTick),range:e?.querySelector('input[aria-label="动作进度"]')?.value};})()`,
  );
}
async function installGpuObservation() {
  await js(`(()=>{
    window.__candidateReviewGl=[];
    const seen=new WeakSet(),original=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(...args){
      const gl=original.apply(this,args);
      if(args[0]!=='webgl2'||!gl||seen.has(gl))return gl;
      seen.add(gl);const record={canvas:this,gl,counts:{},uploads:{bufferData:0,texImage2D:0,texStorage2D:0,texSubImage2D:0},paletteUploads:0,draws:0};window.__candidateReviewGl.push(record);
      for(const type of ['Buffer','Texture','Program','Shader','Framebuffer','Renderbuffer','VertexArray','TransformFeedback']){
        record.counts[type]={created:0,deleted:0};
        for(const verb of ['create','delete']){const name=verb+type;if(typeof gl[name]!=='function')continue;const f=gl[name].bind(gl);gl[name]=(...values)=>{const result=f(...values);if((verb==='create'&&result)||(verb==='delete'&&values[0]))record.counts[type][verb==='create'?'created':'deleted']++;return result;};}
      }
      for(const name of Object.keys(record.uploads)){const f=gl[name].bind(gl);gl[name]=(...values)=>{
        // The skin palette is a dynamic 4 x boneCount RGBA32F texture, not a material image.
        const palette=name==='texSubImage2D'&&values[4]===4&&values[6]===gl.RGBA&&values[7]===gl.FLOAT&&values[8] instanceof Float32Array&&values[8].length===values[5]*16;
        if(palette)record.paletteUploads++;else record.uploads[name]++;
        return f(...values);
      };}
      for(const name of ['drawArrays','drawElements']){const f=gl[name].bind(gl);gl[name]=(...values)=>{record.draws++;return f(...values);};}
      return gl;
    };
  })()`);
}
async function gpuSnapshot() {
  return js(
    'window.__candidateReviewGl.map(r=>({connected:r.canvas.isConnected,lost:r.gl.isContextLost(),counts:r.counts,uploads:r.uploads,paletteUploads:r.paletteUploads,draws:r.draws}))',
  );
}
async function checkGpuRetired(index) {
  await sleep(100);
  const snapshot = (await gpuSnapshot())[index];
  assert(snapshot && !snapshot.connected, JSON.stringify(snapshot));
  for (const [kind, count] of Object.entries(snapshot.counts))
    assert.equal(
      count.deleted,
      count.created,
      `${kind} leaks: ${JSON.stringify(snapshot)}`,
    );
  const draws = snapshot.draws;
  await sleep(200);
  assert.equal(
    (await gpuSnapshot())[index].draws,
    draws,
    'Detached view must stop animation draws.',
  );
  return snapshot;
}
async function probe() {
  if (started) return;
  started = true;
  try {
    await wait("document.querySelector('.ide-shell-v2')&&window.aiGameStudio");
    await click('button[title="资源"]');
    await wait("document.querySelector('.asset-workflow')");
    await installGpuObservation();
    if (config.mode === 'visibility-lifecycle') {
      await check(
        'real-hide-show-pauses-after-disabling-gate-focus-emulation',
        async () => {
          await open('animated');
          await review('animated');
          const beforeIpc = previewCalls();
          await click(`${viewport} [data-action="toggle-model-animation"]`);
          await sleep(150);
          await js(
            `(()=>{window.__candidateVisibility=[];document.addEventListener('visibilitychange',()=>window.__candidateVisibility.push({hidden:document.hidden,time:performance.now()}));})()`,
          );
          // main.ts smoke mode enables this CDP feature, which deliberately
          // suppresses Page Visibility. Disable only the harness feature.
          await win.webContents.debugger.sendCommand(
            'Emulation.setFocusEmulationEnabled',
            { enabled: false },
          );
          win.webContents.setBackgroundThrottling(true);
          win.hide();
          await sleep(400);
          win.showInactive();
          await wait('!document.hidden');
          const events = await js('window.__candidateVisibility');
          assert(
            events.some((event) => event.hidden),
            JSON.stringify(events),
          );
          assert.equal((await animationState()).state, 'paused');
          const paused = await animationState();
          await sleep(200);
          assert.deepEqual(await animationState(), paused);
          assert.equal(previewCalls(), beforeIpc);
          const index = (await gpuSnapshot()).length - 1;
          await close();
          const gpu = await checkGpuRetired(index);
          return {
            events,
            paused,
            preparationCalls: 0,
            gpu,
            visibilityEventsWereNotMocked: true,
          };
        },
      );
    } else {
      await check('real-skin-only-bind-pose-and-close-release', async () => {
        const before = hash(readFileSync(config.jobsPath));
        await open('rig');
        const prepared = await review('rig');
        const text = await js(
          `document.querySelector(${JSON.stringify(dialog)}).innerText`,
        );
        assert(text.includes('绑定姿态') && text.includes('未包含动作'), text);
        assert.equal(
          await js(
            `!!document.querySelector(${JSON.stringify(`${viewport} [data-action="toggle-model-animation"]`)})`,
          ),
          false,
        );
        const image = await capture('rig-bind-pose');
        writeFileSync(
          join(out, 'rig-dialog.png'),
          (await win.webContents.capturePage()).toPNG(),
        );
        const index = (await gpuSnapshot()).length - 1;
        assert((await gpuSnapshot())[index].draws > 0);
        await close();
        const retired = await checkGpuRetired(index);
        await until(() =>
          calls.some(
            (call) =>
              call.channel === 'studio:asset-import-review:cancel' &&
              call.args[0]?.requestId === prepared.requestId &&
              call.result?.ok,
          ),
        );
        assert.equal(hash(readFileSync(config.jobsPath)), before);
        return { image: image.sha256, gpu: retired, jobStoreUnchanged: true };
      });
      await check(
        'real-clip-selection-seek-play-pause-no-per-frame-ipc',
        async () => {
          await open('animated');
          await review('animated');
          const options = await js(
            `Array.from(document.querySelector(${JSON.stringify(clipSelect)}).options).map(e=>({value:e.value,text:e.textContent}))`,
          );
          assert.equal(
            options.filter((option) => option.value).length,
            2,
            JSON.stringify(options),
          );
          await selectClip('');
          const bind = await capture('animated-bind-pose');
          await selectClip(options.filter((option) => option.value)[1].value);
          const max = Number(
            await js(
              `document.querySelector(${JSON.stringify(seekSlider)}).max`,
            ),
          );
          assert(max > 1);
          await seek(0);
          const zero = await capture('animated-clip-zero');
          await seek(Math.floor(max * 0.35));
          const later = await capture('animated-clip-later');
          const bindDifference = difference(bind, zero),
            motionDifference = difference(zero, later);
          assert(bindDifference.pixels > 100, JSON.stringify(bindDifference));
          assert(
            motionDifference.pixels > 100,
            JSON.stringify(motionDifference),
          );
          const sampleTick = Math.floor(max * 0.35);
          await selectClip(options.filter((option) => option.value)[0].value);
          await seek(sampleTick);
          const otherClip = await capture('animated-other-clip-same-tick');
          const clipDifference = difference(later, otherClip);
          assert(clipDifference.pixels > 100, JSON.stringify(clipDifference));
          await selectClip('');
          const bindAgain = await capture('animated-bind-restored');
          assert.equal(
            bindAgain.sha256,
            bind.sha256,
            'Returning to bind pose must restore exact GPU output.',
          );
          await selectClip(options.filter((option) => option.value)[1].value);
          await seek(sampleTick);
          const beforeIpc = previewCalls();
          const beforeGpu = await gpuSnapshot();
          const state0 = await animationState();
          await click(`${viewport} [data-action="toggle-model-animation"]`);
          await wait(
            `document.querySelector(${JSON.stringify(viewport)})?.dataset.animationState==='playing'`,
          );
          await sleep(420);
          const playing = await animationState();
          assert.notEqual(
            playing.tick,
            state0.tick,
            JSON.stringify({ state0, playing }),
          );
          await click(`${viewport} [data-action="toggle-model-animation"]`);
          await wait(
            `document.querySelector(${JSON.stringify(viewport)})?.dataset.animationState==='paused'`,
          );
          const paused = await animationState();
          await sleep(250);
          assert.deepEqual(await animationState(), paused);
          assert.equal(previewCalls(), beforeIpc);
          const afterGpu = await gpuSnapshot();
          assert.deepEqual(
            afterGpu.at(-1).counts,
            beforeGpu.at(-1).counts,
            'Playback must not recreate geometry/GPU buffers.',
          );
          assert.deepEqual(
            afterGpu.at(-1).uploads,
            beforeGpu.at(-1).uploads,
            'Playback must not reupload immutable weights/geometry/textures.',
          );
          await click(`${viewport} [data-action="reset-model-animation"]`);
          assert.equal((await animationState()).tick, 0);
          writeFileSync(
            join(out, 'animated-dialog.png'),
            (await win.webContents.capturePage()).toPNG(),
          );
          return {
            options,
            max,
            bindDifference,
            motionDifference,
            clipDifference,
            exactBindPoseRestored: true,
            state0,
            playing,
            paused,
            previewRequestsDuringPlayback: previewCalls() - beforeIpc,
            gpuCounts: afterGpu.at(-1).counts,
            gpuUploads: afterGpu.at(-1).uploads,
          };
        },
      );
      await check('seeking-pauses-playback', async () => {
        const beforeIpc = previewCalls();
        await click(`${viewport} [data-action="toggle-model-animation"]`);
        await sleep(100);
        await seek(1);
        assert.equal((await animationState()).state, 'paused');
        assert.equal((await animationState()).tick, 1);
        const pausedState = await animationState();
        await sleep(200);
        assert.deepEqual(await animationState(), pausedState);
        assert.equal(previewCalls(), beforeIpc);
        return {
          pausedState,
          seekPauses: true,
          preparationCalls: 0,
        };
      });
      await check(
        'playing-candidate-switch-retires-gpu-and-static-regression',
        async () => {
          await click(`${viewport} [data-action="toggle-model-animation"]`);
          const oldIndex = (await gpuSnapshot()).length - 1;
          await click(
            `${dialog} nav[aria-label="候选切换"] button:nth-child(2)`,
          );
          await wait(
            `document.querySelector(${JSON.stringify(dialog)})?.dataset.candidateId===${JSON.stringify(item('static').candidateId)}`,
          );
          await wait(
            `document.querySelector(${JSON.stringify(viewport)})?.dataset.modelState==='ready'`,
          );
          const retired = await checkGpuRetired(oldIndex);
          assert.equal(
            await js(`!!document.querySelector(${JSON.stringify(clipSelect)})`),
            false,
          );
          const image = await capture('static-rock');
          await close();
          await checkGpuRetired((await gpuSnapshot()).length - 1);
          assert.equal((await job('animated')).status, 'awaitingReview');
          return { retired, staticImage: image.sha256, noImportOnSwitch: true };
        },
      );
      await check(
        'context-loss-disables-import-and-cleans-animation-resources',
        async () => {
          await open('animated');
          await review('animated');
          await wait(
            `document.querySelector(${JSON.stringify(`${dialog} [data-action="confirm-candidate-import"]`)})?.disabled===false`,
          );
          const index = (await gpuSnapshot()).length - 1;
          await js(
            `document.querySelector(${JSON.stringify(`${viewport} canvas`)}).getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()`,
          );
          await wait(
            `document.querySelector(${JSON.stringify(viewport)})?.dataset.modelState==='error'`,
          );
          assert.equal(
            await js(
              `document.querySelector(${JSON.stringify(`${dialog} [data-action="confirm-candidate-import"]`)}).disabled`,
            ),
            true,
          );
          const text = await js(
            `document.querySelector(${JSON.stringify(viewport)}).innerText`,
          );
          assert(text.includes('上下文已丢失'), text);
          await close();
          const retired = await checkGpuRetired(index);
          assert.equal((await job('animated')).status, 'awaitingReview');
          return { retired, importDisabled: true, jobUnchanged: true };
        },
      );
      await check(
        'nonidentity-parent-node-animation-is-framed-and-visible',
        async () => {
          await open('node');
          await review('node');
          const options = await js(
            `Array.from(document.querySelector(${JSON.stringify(clipSelect)}).options).map(e=>({value:e.value,text:e.textContent}))`,
          );
          assert.equal(options.filter((option) => option.value).length, 1);
          await seek(0);
          const first = await capture('transformed-node-start');
          const duration = Number(
            await js(
              `document.querySelector(${JSON.stringify(seekSlider)}).max`,
            ),
          );
          await seek(duration / 2);
          const second = await capture('transformed-node-moved');
          const motion = difference(first, second);
          assert(motion.pixels > 100, JSON.stringify(motion));
          await selectClip('');
          const bound = await capture('transformed-node-bind-pose');
          assert.equal(bound.sha256, first.sha256);
          const index = (await gpuSnapshot()).length - 1;
          await close();
          await checkGpuRetired(index);
          return {
            parentTranslation: [100, 20, -40],
            parentScale: [3, 2, 1],
            duration,
            motion,
            bindMatchesInitialNodeTransform: true,
          };
        },
      );
      await check(
        'animated-candidate-retains-single-confirm-import-and-exact-source',
        async () => {
          const selected = await open('animated');
          const prepared = await review('animated');
          await wait(
            `document.querySelector(${JSON.stringify(`${dialog} [data-action="confirm-candidate-import"]`)})?.disabled===false`,
          );
          const before = calls.filter(
            (call) => call.channel === 'studio:asset-import-review:confirm',
          ).length;
          await click(`${dialog} [data-action="confirm-candidate-import"]`);
          await until(() =>
            calls.some(
              (call) =>
                call.channel === 'studio:asset-import-review:confirm' &&
                call.args[0]?.candidateId === selected.candidateId &&
                call.result?.ok,
            ),
          );
          const imported = await job('animated');
          assert.equal(imported.status, 'imported');
          assert.equal(
            calls.filter(
              (call) => call.channel === 'studio:asset-import-review:confirm',
            ).length,
            before + 1,
          );
          const listing = await js(
            'window.aiGameStudio.workspace.changeSets.list()',
          );
          assert.equal(listing.ok, true);
          const change = listing.value.find(
            (value) => value.id === imported.importChangeSetId,
          );
          assert.equal(change?.status, 'applied');
          assert(change.approval);
          assert.equal(
            hash(
              readFileSync(join(root, 'assets/imported', selected.outputName)),
            ),
            selected.sha256,
          );
          assert.equal(
            await js("!!document.querySelector('.workbench-review-dialog')"),
            false,
          );
          const index = (await gpuSnapshot()).length - 1;
          await close();
          await checkGpuRetired(index);
          return {
            changeId: change.id,
            status: change.status,
            files: prepared.files,
            confirmations: 1,
            originalGlbUnchanged: true,
          };
        },
      );
      await check(
        'no-source-change-provider-request-or-residual-drawing',
        async () => {
          assert.deepEqual(network, []);
          for (const selected of config.items)
            assert.equal(
              hash(readFileSync(join(root, selected.path))),
              selected.sha256,
            );
          const gpu = await gpuSnapshot();
          assert(gpu.length >= 4);
          for (let index = 0; index < gpu.length; index++)
            await checkGpuRetired(index);
          assert.equal((await job('rig')).status, 'awaitingReview');
          assert.equal((await job('static')).status, 'awaitingReview');
          return {
            contexts: gpu.length,
            sourceFiles: config.items.length,
            providerOperations: 0,
            paidOperations: 0,
          };
        },
      );
    }
    await check('normal-project-close-releases-session', async () => {
      const response = await js('window.aiGameStudio.projects.close()');
      assert.equal(response.ok, true, JSON.stringify(response));
      const current = await js('window.aiGameStudio.projects.current()');
      assert.equal(current.ok, true);
      assert.equal(current.value, null);
      assert.equal(existsSync(join(root, '.aigame/local/project.lock')), false);
      return { currentProject: null, projectLockPresent: false };
    });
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
      cases.length === (config.mode === 'visibility-lifecycle' ? 2 : 9) &&
      cases.every((entry) => entry.status === 'PASS') &&
      !errors.length
        ? 'PASS'
        : 'FAIL';
    writeFileSync(
      join(out, 'ui-result.json'),
      `${JSON.stringify({ status, cases, errors, calls, network, consoleErrors, versions: process.versions, scope: config.scope, mode: config.mode, actualUserProjectImport: 'NOT_RUN', hiddenWindowPause: { status: config.mode === 'visibility-lifecycle' ? status : 'NOT_RUN_SEPARATE_LIFECYCLE_CHECK', priorHarnessFailures: 'ui-Tosept/ui-4Kyciz/ui-B4qxd0 preserve real failed hide attempts before disabling CDP focus emulation. No visibility event was mocked.' } }, null, 2)}\n`,
    );
    process.exitCode = status === 'PASS' ? 0 : 1;
    win?.close();
    app.quit();
  }
}
app.on('browser-window-created', (_event, window) => {
  if (win) return;
  win = window;
  win.setSize(1440, 920);
  // Gate mode disables Chromium background throttling; restore the ordinary
  // setting so actual hide/show emits real document visibility changes.
  win.webContents.setBackgroundThrottling(true);
  win.webContents.on('console-message', (_event, level, message) => {
    if (level >= 2) consoleErrors.push({ level, message });
  });
  win.webContents.once('did-finish-load', () => {
    win.showInactive();
    void probe();
  });
});
await import(pathToFileURL(mainEntry).href);
