/** Ordinary Electron host + actual configured Blender. Isolated project/userdata only. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { app, ipcMain } from 'electron';

const config = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const { out, root, appRoot, mainEntry, toolConfig, spec, existingJobId } =
  config;
const expectedProbeState = config.expectedProbeState ?? 'ready';
assert(['ready', 'unavailable'].includes(expectedProbeState));
process.env.AIGAME_STUDIO_ROOT = appRoot;
process.env.AIGAME_STUDIO_USER_DATA =
  config.userDataDirectory ?? join(out, 'user-data');
process.env.AIGAME_STUDIO_UI2_GATE_PROJECT = root;
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, 'compute');
delete process.env.AIGAME_STUDIO_OPEN_PROJECT;
const cases = [],
  errors = [],
  calls = [],
  network = [];
let win,
  started = false,
  completedJob = null;
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const remote = (value) => {
  try {
    const url = new URL(String(value));
    return (
      ['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol) &&
      !['localhost', '127.0.0.1', '::1', '[::1]'].includes(url.hostname)
    );
  } catch {
    return false;
  }
};
const nativeFetch = globalThis.fetch;
globalThis.fetch = async (input, ...args) => {
  const url =
    typeof input === 'string' || input instanceof URL
      ? String(input)
      : input.url;
  if (remote(url)) {
    network.push({ source: 'node', url });
    throw Error('EXTERNAL_ART_GATE_REMOTE_NETWORK_FORBIDDEN');
  }
  return nativeFetch(input, ...args);
};
app.on('web-contents-created', (_event, contents) => {
  contents.session.webRequest.onBeforeRequest(
    { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
    (details, reply) => {
      if (remote(details.url))
        network.push({ source: 'chromium', url: details.url });
      reply({ cancel: remote(details.url) });
    },
  );
});
const handle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, listener) =>
  handle(channel, async (event, ...args) => {
    if (
      !channel.startsWith('studio:external-art:') &&
      channel !== 'studio:asset-candidate:model-preview'
    )
      return listener(event, ...args);
    const record = { channel, startedAt: Date.now() };
    calls.push(record);
    try {
      const result = await listener(event, ...args);
      record.finishedAt = Date.now();
      record.ok = result.ok;
      if (!result.ok) record.error = result.error;
      else if (channel === 'studio:asset-candidate:model-preview') {
        record.sha256 = result.value.sha256;
        record.bounds =
          result.value.model.animation?.bounds ??
          result.value.model.draw.geometry.bounds;
      } else record.value = result.value;
      return result;
    } catch (error) {
      record.error = String(error);
      throw error;
    }
  });
const js = (source) => win.webContents.executeJavaScript(source);
async function wait(source, duration = 30000) {
  const deadline = Date.now() + duration;
  while (Date.now() < deadline) {
    if (await js(`(async()=>Boolean(await (${source})))()`)) return;
    await sleep(75);
  }
  throw Error('Timed out: ' + source);
}
async function click(selector) {
  await wait(`document.querySelector(${JSON.stringify(selector)})`);
  await js(`document.querySelector(${JSON.stringify(selector)}).click()`);
  await sleep(50);
}
async function input(label, value) {
  await js(
    `(()=>{const e=document.querySelector('input[aria-label=${JSON.stringify(label)}]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(String(value))});e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
  );
  await sleep(30);
}
async function capture(name, canvasOnly = false) {
  await js(
    'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))',
  );
  let rect;
  if (canvasOnly)
    rect = await js(
      '(()=>{const r=document.querySelector(".asset-candidate-review canvas").getBoundingClientRect();return{x:Math.ceil(r.x),y:Math.ceil(r.y),width:Math.floor(r.width)-1,height:Math.floor(r.height)-1}})()',
    );
  const image = await win.webContents.capturePage(rect);
  writeFileSync(join(out, `${name}.png`), image.toPNG());
  return { name, sha256: hash(image.toPNG()), size: image.getSize() };
}
async function check(id, action) {
  try {
    const details = await action();
    cases.push({ id, status: 'PASS', details });
    console.log(JSON.stringify({ id, status: 'PASS' }));
  } catch (error) {
    cases.push({ id, status: 'FAIL', error: String(error.stack ?? error) });
    throw error;
  }
}
async function observeGl() {
  await js(
    `(()=>{window.__externalArtGpu=[];const seen=new WeakSet(),original=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(...args){const gl=original.apply(this,args);if(args[0]!=='webgl2'||!gl||seen.has(gl))return gl;seen.add(gl);const r={canvas:this,counts:{},draws:0};window.__externalArtGpu.push(r);for(const type of ['Buffer','Texture','Program','Shader','Framebuffer','Renderbuffer','VertexArray','TransformFeedback']){r.counts[type]={created:0,deleted:0};for(const verb of ['create','delete']){const name=verb+type;if(typeof gl[name]!=='function')continue;const f=gl[name].bind(gl);gl[name]=(...values)=>{const result=f(...values);if((verb==='create'&&result)||(verb==='delete'&&values[0]))r.counts[type][verb==='create'?'created':'deleted']++;return result;}}}for(const name of ['drawArrays','drawElements']){const f=gl[name].bind(gl);gl[name]=(...values)=>{r.draws++;return f(...values)}}return gl;}})()`,
  );
}
async function dragCanvas(dx, dy, button = 'left') {
  const point = await js(
    '(()=>{const c=document.querySelector(".asset-candidate-review canvas");c.scrollIntoView({block:"center"});const r=c.getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()',
  );
  win.webContents.sendInputEvent({ type: 'mouseMove', ...point });
  win.webContents.sendInputEvent({
    type: 'mouseDown',
    ...point,
    button,
    clickCount: 1,
  });
  await sleep(40);
  win.webContents.sendInputEvent({
    type: 'mouseMove',
    x: point.x + dx,
    y: point.y + dy,
    modifiers: [button === 'left' ? 'leftButtonDown' : 'middleButtonDown'],
  });
  await sleep(40);
  win.webContents.sendInputEvent({
    type: 'mouseUp',
    x: point.x + dx,
    y: point.y + dy,
    button,
    clickCount: 1,
  });
  await sleep(80);
}
async function run() {
  if (started) return;
  started = true;
  try {
    await wait(
      'document.querySelector(".ide-shell-v2")&&window.aiGameStudio.externalArt',
      60000,
    );
    await check(
      'ordinary-settings-read-local-config-without-generation',
      async () => {
        await click('.activity-bar [aria-label="设置"]');
        await wait('document.querySelector(".settings-nav")');
        await js(
          'Array.from(document.querySelectorAll(".settings-nav button")).find(e=>e.textContent==="Studio 设置").click()',
        );
        await wait(
          'document.querySelector(".external-art-settings")&&!document.querySelector(".external-art-settings").getAttribute("aria-busy").includes("true")',
        );
        const initial = await js('window.aiGameStudio.externalArt.getConfig()');
        assert.equal(initial.ok, true);
        if (!initial.value.blenderExecutable) {
          await click('[data-action="external-art-probe"]');
          await wait(
            'document.querySelector(".external-art-settings output[data-state=not-configured]")',
          );
          assert.equal(
            calls.filter((call) => call.channel === 'studio:external-art:start')
              .length,
            0,
          );
        }
        return {
          initialConfig: initial.value,
          image: await capture('actual-tool-initial-settings'),
        };
      },
    );
    await check('ordinary-settings-persist-and-actual-tool-probe', async () => {
      for (const [label, value] of [
        ['Blender 可执行文件', toolConfig.blenderExecutable],
        ['MPFB2 插件目录', toolConfig.mpfbAddonPath],
        ['MPFB 资源目录', toolConfig.mpfbAssetsPath],
      ])
        await input(label, value);
      await click('[data-action="external-art-save"]');
      await wait(
        '!document.querySelector("[data-action=external-art-probe]").disabled',
      );
      const saved = await js('window.aiGameStudio.externalArt.getConfig()');
      assert.equal(saved.ok, true);
      assert.deepEqual(saved.value, toolConfig);
      await click('[data-action="external-art-probe"]');
      await wait(
        'document.querySelector(".external-art-settings output[data-state=ready], .external-art-settings output[data-state=unavailable], .external-art-settings [role=alert]")',
        180000,
      );
      const status = await js(
        'document.querySelector(".external-art-settings").innerText',
      );
      assert.equal(
        await js(
          `!!document.querySelector(".external-art-settings output[data-state=${expectedProbeState}]")`,
        ),
        true,
        status,
      );
      const image = await capture('actual-tool-settings');
      return {
        saved: saved.value,
        actualProbe: calls
          .filter((call) => call.channel === 'studio:external-art:probe')
          .at(-1),
        image,
      };
    });
    await click('.activity-bar [aria-label="资源"]');
    await click('.local-character-tool > summary');
    await wait(
      'document.querySelector("[data-action=character-probe]")&&!document.querySelector("[data-action=character-probe]").disabled',
    );
    if (expectedProbeState === 'unavailable' || config.probeOnly) {
      await check(
        expectedProbeState === 'unavailable'
          ? 'ordinary-resources-unavailable-assets-block-generation'
          : 'ordinary-resources-ready-without-generation',
        async () => {
          await click('[data-action="character-probe"]');
          await wait(
            `document.querySelector(".local-character-tool output[data-state=${expectedProbeState}]")`,
            180000,
          );
          assert.equal(
            await js(
              'document.querySelector("[data-action=character-start]").disabled',
            ),
            expectedProbeState === 'unavailable',
          );
          assert.equal(
            calls.filter((call) => call.channel === 'studio:external-art:start')
              .length,
            0,
          );
          return {
            image: await capture(`actual-tool-${expectedProbeState}-resources`),
            probe: calls
              .filter((call) => call.channel === 'studio:external-art:probe')
              .at(-1),
          };
        },
      );
      return;
    }
    await check(
      existingJobId
        ? 'existing-real-job-recovered-by-ordinary-resources'
        : 'ordinary-ui-starts-one-real-character-task',
      async () => {
        if (!existingJobId) {
          await click('[data-action="character-probe"]');
          await wait(
            'document.querySelector(".local-character-tool output[data-state=ready]")',
            180000,
          );
          const labels = {
            name: '人物名称',
            gender: '性别形态',
            age: '年龄形态',
            height: '身高形态',
            weight: '体重形态',
            muscle: '肌肉形态',
          };
          for (const [key, label] of Object.entries(labels))
            await input(label, spec[key]);
          await click('[data-action="character-start"]');
        }
        const deadline = Date.now() + 12 * 60 * 1000;
        let lastStatus = '';
        while (Date.now() < deadline) {
          const result = await js(
            `window.aiGameStudio.externalArt.listJobs(${JSON.stringify(root)})`,
          );
          assert.equal(result.ok, true, JSON.stringify(result));
          const current = existingJobId
            ? result.value.find((job) => job.id === existingJobId)
            : result.value.find((job) => job.spec.name === spec.name);
          if (current) {
            if (`${current.status}:${current.stage}` !== lastStatus) {
              lastStatus = `${current.status}:${current.stage}`;
              console.log(
                JSON.stringify({
                  job: current.id,
                  status: current.status,
                  stage: current.stage,
                  message: current.message,
                }),
              );
            }
            if (current.status === 'failed' || current.status === 'cancelled')
              throw Error(JSON.stringify(current));
            if (current.status === 'awaitingReview') {
              completedJob = current;
              break;
            }
          }
          await sleep(1000);
        }
        assert(
          completedJob?.assetJobId && completedJob?.candidateId,
          'No completed candidate within bounded generation time',
        );
        await wait(
          `document.querySelector('[data-local-job="${completedJob.id}"] [data-action="character-review"]')`,
        );
        const starts = calls.filter(
          (call) => call.channel === 'studio:external-art:start',
        );
        assert.equal(starts.length, existingJobId ? 0 : 1);
        writeFileSync(
          join(out, 'completed-job.json'),
          JSON.stringify(completedJob, null, 2),
        );
        return {
          job: completedJob,
          starts: starts.length,
          image: await capture('actual-character-ready'),
        };
      },
    );
    await observeGl();
    await click(
      `[data-local-job="${completedJob.id}"] [data-action="character-review"]`,
    );
    await wait(
      'document.querySelector(".asset-candidate-review .changeset-model-review[data-model-state=ready]") || document.querySelector(".asset-candidate-review [role=alert]")',
      180000,
    );
    await check(
      'ordinary-review-actual-materials-and-animated-candidate',
      async () => {
        assert.equal(
          await js(
            '!!document.querySelector(".asset-candidate-review .changeset-model-review[data-model-state=ready]")',
          ),
          true,
          await js(
            'document.querySelector(".asset-candidate-review").innerText',
          ),
        );
        const candidates = await js(
          'window.aiGameStudio.workspace.assetJobs.list()',
        );
        assert.equal(candidates.ok, true);
        const job = candidates.value.find(
          (item) => item.id === completedJob.assetJobId,
        );
        assert(job);
        assert.equal(job.selectedCandidateId, null);
        assert.equal(job.importedAssetId, null);
        const candidate = job.candidates.find(
          (item) => item.id === completedJob.candidateId,
        );
        assert(candidate);
        assert.equal(candidate.media.kind, 'model');
        assert(
          candidate.media.animations >= 2,
          'Need independent eye/face and body animation evidence',
        );
        const frames = [await capture('actual-character-initial', true)];
        for (let view = 1; view <= 3; view++) {
          for (let step = 0; step < 6; step++)
            await click(
              '.asset-candidate-review button[aria-label="右转候选模型"]',
            );
          frames.push(await capture(`actual-character-orbit-${view}`, true));
        }
        await click(
          '.asset-candidate-review [data-action="reset-model-camera"]',
        );
        const clips = await js(
          'Array.from(document.querySelector(".asset-candidate-review select[aria-label=预览动作]").options).filter(e=>e.value).map(e=>({value:e.value,name:e.textContent}))',
        );
        const animatedFrames = [];
        for (let i = 0; i < clips.length; i++) {
          const clip = clips[i];
          await js(
            `(()=>{const e=document.querySelector('.asset-candidate-review select[aria-label="预览动作"]');e.value=${JSON.stringify(clip.value)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
          );
          await sleep(150);
          const max = Number(
            await js(
              'document.querySelector(".asset-candidate-review input[aria-label=动作进度]").max',
            ),
          );
          const states = [];
          for (const fraction of [0, 0.25, 0.5, 0.75]) {
            await input('动作进度', max * fraction);
            states.push(
              await capture(
                `actual-animation-${i}-${Math.round(fraction * 100)}`,
                true,
              ),
            );
          }
          // MPFB eye test closes at .90-.96s, between coarse quarter samples.
          if (/blink|expression|idle/.test(clip.name)) {
            const durationText = await js(
              'document.querySelector(".asset-candidate-review [data-animation-tick]").textContent',
            );
            const seconds = Number(
              durationText.split('/')[1].replace(/[^0-9.]/g, ''),
            );
            assert(seconds > 0);
            await input('动作进度', (max * 0.93) / seconds);
            states.push(
              await capture(`actual-animation-${i}-blink-closed-093`, true),
            );
          }
          assert(
            new Set(states.map((frame) => frame.sha256)).size > 1,
            `Animation ${clip.name} did not visibly change sampled frames`,
          );
          animatedFrames.push({ clip, max, states });
        }
        const detailFrames = [];
        if (config.detailViews) {
          await click(
            '.asset-candidate-review [data-action="reset-model-camera"]',
          );
          const admitted = calls.findLast(
            (call) =>
              call.channel === 'studio:asset-candidate:model-preview' &&
              call.ok,
          );
          assert(admitted?.bounds);
          const bounds = admitted.bounds;
          const distance =
            Math.hypot(...bounds.min.map((value, i) => bounds.max[i] - value)) *
            1.8;
          const height = await js(
            'document.querySelector(".asset-candidate-review canvas").clientHeight',
          );
          await js(
            'window.__externalArtPointer=[];document.querySelector(".asset-candidate-review canvas").addEventListener("pointermove",event=>window.__externalArtPointer.push({buttons:event.buttons,x:event.clientX,y:event.clientY}))',
          );
          await dragCanvas(-79, -52);
          const targetRise = (bounds.max[1] - bounds.min[1]) * 0.43;
          await dragCanvas(
            0,
            Math.round((targetRise * height * 2.41421356) / (2 * distance)),
            'middle',
          );
          assert(
            await js(
              'window.__externalArtPointer.some(event=>event.buttons===1)&&window.__externalArtPointer.some(event=>event.buttons===4)',
            ),
            'Real canvas drag was not delivered',
          );
          for (let zoom = 0; zoom < 10; zoom++)
            await click(
              '.asset-candidate-review button[aria-label="放大候选模型"]',
            );
          for (let i = 0; i < clips.length; i++) {
            const clip = clips[i];
            await js(
              `(()=>{const e=document.querySelector('.asset-candidate-review select[aria-label="预览动作"]');e.value=${JSON.stringify(clip.value)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
            );
            await sleep(120);
            const max = Number(
              await js(
                'document.querySelector(".asset-candidate-review input[aria-label=动作进度]").max',
              ),
            );
            const text = await js(
              'document.querySelector(".asset-candidate-review [data-animation-tick]").textContent',
            );
            const seconds = Number(text.split('/')[1].replace(/[^0-9.]/g, ''));
            for (const second of /gaze/.test(clip.name)
              ? [0, 0.8, 1.6, 2.6, 3.2]
              : [0, 0.93, 1.14, 1.8]) {
              await input('动作进度', (max * second) / seconds);
              detailFrames.push(
                await capture(
                  `actual-face-${i}-${Math.round(second * 100)}`,
                  true,
                ),
              );
            }
          }
          await input('动作进度', 0);
          for (let step = 0; step < 2; step++)
            await click(
              '.asset-candidate-review button[aria-label="右转候选模型"]',
            );
          detailFrames.push(
            await capture('actual-face-three-quarter-right', true),
          );
          for (let step = 0; step < 4; step++)
            await click(
              '.asset-candidate-review button[aria-label="左转候选模型"]',
            );
          detailFrames.push(
            await capture('actual-face-three-quarter-left', true),
          );
        }
        const gpu = await js(
          'window.__externalArtGpu.map(r=>({connected:r.canvas.isConnected,counts:r.counts,draws:r.draws}))',
        );
        assert(
          gpu.some(
            (record) =>
              record.draws > 0 &&
              record.counts.Texture.created > 0 &&
              record.counts.Buffer.created > 0,
          ),
        );
        await capture('actual-character-dialog');
        return {
          candidate: {
            id: candidate.id,
            sha256: candidate.sha256,
            media: candidate.media,
          },
          clips,
          frames,
          animatedFrames,
          detailFrames,
          gpu,
          selected: false,
          imported: false,
        };
      },
    );
    await check('ordinary-review-close-reclaims-gpu', async () => {
      await click('.asset-candidate-review button[aria-label="关闭模型审阅"]');
      await wait('!document.querySelector(".asset-candidate-review")');
      await sleep(200);
      const gpu = await js(
        'window.__externalArtGpu.map(r=>({connected:r.canvas.isConnected,counts:r.counts,draws:r.draws}))',
      );
      for (const record of gpu) {
        assert.equal(record.connected, false);
        for (const counts of Object.values(record.counts))
          assert.equal(counts.created, counts.deleted);
      }
      return gpu;
    });
  } catch (error) {
    errors.push(String(error.stack ?? error));
  } finally {
    // A bounded gate must not leave its own Blender job running on failure.
    try {
      const listed = await js(
        `window.aiGameStudio.externalArt.listJobs(${JSON.stringify(root)})`,
      );
      if (listed.ok)
        for (const job of listed.value) {
          if (job.status !== 'running' && job.status !== 'validating') continue;
          const cancelled = await js(
            `window.aiGameStudio.externalArt.cancel(${JSON.stringify({ projectRoot: root, id: job.id })})`,
          );
          if (!cancelled.ok)
            errors.push(
              `Isolated job cleanup failed: ${JSON.stringify(cancelled)}`,
            );
        }
    } catch (error) {
      errors.push(`Isolated task cleanup: ${String(error)}`);
    }
    try {
      writeFileSync(
        join(out, 'final-dom.txt'),
        await js('document.body.innerText'),
      );
      await capture('final');
    } catch {}
    const status =
      errors.length ||
      cases.some((test) => test.status !== 'PASS') ||
      cases.length !==
        (expectedProbeState === 'ready' && !config.probeOnly ? 5 : 3)
        ? 'FAIL'
        : 'PASS';
    writeFileSync(
      join(out, 'integration-result.json'),
      JSON.stringify(
        {
          status,
          scope:
            'ORDINARY_STUDIO_HOST_ACTUAL_BLENDER_ISOLATED_PROJECT_NO_ADOPTION',
          cases,
          errors,
          calls,
          network,
          completedJob,
          importAndRollback: 'NOT_RUN_BY_THIS_PROBE',
          versions: process.versions,
        },
        null,
        2,
      ),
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
    void run();
  });
});
await import(pathToFileURL(mainEntry).href);
