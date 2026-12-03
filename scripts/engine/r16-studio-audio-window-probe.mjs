import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import { app } from "electron";

const { out, root, appRoot, observer } = JSON.parse(
  readFileSync(process.argv[2], "utf8"),
);
process.env.AIGAME_STUDIO_ROOT = appRoot;
process.env.AIGAME_STUDIO_USER_DATA = out + "/user-data";
process.env.AIGAME_STUDIO_UI2_GATE_PROJECT = root;
delete process.env.AIGAME_STUDIO_OPEN_PROJECT;
let win,
  started = false,
  capture;
const cases = [],
  errors = [],
  consoleErrors = [],
  stages = [];
const write = (name, value) =>
  writeFileSync(out + "/" + name + ".json", JSON.stringify(value, null, 2));
const js = (code) => win.webContents.executeJavaScript(code);
const wait = async (code) => {
  for (let i = 0; i < 600; i++) {
    const value = await js(code);
    if (value) return value;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw Error("Timed out: " + code);
};
const click = async (selector) => {
  const point = await js(
    `(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e||e.disabled)throw Error('Missing/disabled control');const b=e.getBoundingClientRect();return{x:Math.round(b.x+b.width/2),y:Math.round(b.y+b.height/2)}})()`,
  );
  win.webContents.sendInputEvent({
    type: "mouseDown",
    ...point,
    button: "left",
    clickCount: 1,
  });
  win.webContents.sendInputEvent({
    type: "mouseUp",
    ...point,
    button: "left",
    clickCount: 1,
  });
};
const call = (command, input = {}) =>
  js(
    `(async()=>{const r=await window.aiGameStudio.workspace.execute(${JSON.stringify(command)},${JSON.stringify(input)});if(!r.ok)throw Error(JSON.stringify(r.error));return r.value.data;})()`,
  );
const inspect = () => js(`window.__audioMeasure.inspect()`);
async function observerStart() {
  const child = spawn(observer, [out + "/loopback"], {
    windowsHide: true,
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stdout = "",
    stderr = "",
    waiting,
    failure;
  const pending = [];
  const read = () =>
    pending.length
      ? Promise.resolve(pending.shift())
      : new Promise((yes, no) => {
          const timer = setTimeout(() => {
            waiting = undefined;
            no(Error("Observer reply timeout"));
          }, 10000);
          waiting = (row) => {
            clearTimeout(timer);
            yes(row);
          };
        });
  child.stdout.on("data", (s) => {
    stdout += s;
  });
  child.stderr.on("data", (s) => {
    stderr += s;
  });
  child.on("error", (e) => {
    failure = e;
  });
  createInterface({ input: child.stdout }).on("line", (line) => {
    const row = JSON.parse(line);
    if (waiting) {
      const resolve = waiting;
      waiting = undefined;
      resolve(row);
    } else pending.push(row);
  });
  const ended = new Promise((resolve) =>
    child.once("close", (code) => resolve(code)),
  );
  capture = {
    async stage(name, audible) {
      assert(!failure);
      if (audible)
        await wait(
          "window.__audioMeasure.inspect().starts-window.__audioMeasure.inspect().stops===32",
        );
      child.stdin.write(name + "\n");
      const row = await read();
      assert.equal(row.stage, name);
      assert.deepEqual(row.errors, []);
      assert.equal(row.overrun, false);
      stages.push({ name, audible, state: await inspect(), capture: row });
    },
    async close() {
      if (child.exitCode === null) child.stdin.end("close\n");
      const timer = setTimeout(() => child.kill(), 8000);
      const code = await ended.finally(() => clearTimeout(timer));
      write("observer-process", { stdout, stderr, code });
      assert.equal(code, 0);
    },
  };
  const ready = await read();
  assert.equal(ready.status, "ready");
  assert.equal(ready.endpointCount, 1);
  write("observer-ready", ready);
  return ready;
}

async function probe() {
  if (started) return;
  started = true;
  let failure;
  try {
    await wait(
      "!!document.querySelector('.titlebar-run button[title=运行游戏]')",
    );
    await js(`(()=>{
      const NativeContext=window.AudioContext,contexts=[],events=[],publications=[];
      window.aiGameStudio.workspace.onRuntimePublication(p=>{if(publications.length<256)publications.push(p.runtime)});
      window.__audioPublications=publications;
      let starts=0,stops=0,decodes=0;
      window.AudioContext=class extends NativeContext {
        constructor(...args){super(...args);contexts.push(this);events.push({op:'create',context:contexts.length-1});}
        async close(){events.push({op:'close-begin',context:contexts.indexOf(this)});await super.close();events.push({op:'closed',context:contexts.indexOf(this)});}
        createBufferSource(){const source=super.createBufferSource(),start=source.start.bind(source),stop=source.stop.bind(source);source.start=(...args)=>{starts++;return start(...args)};source.stop=(...args)=>{stops++;return stop(...args)};return source;}
      };
      const decode=OfflineAudioContext.prototype.decodeAudioData;
      OfflineAudioContext.prototype.decodeAudioData=function(...args){decodes++;return decode.apply(this,args)};
      window.__audioMeasure={loss:()=>contexts.at(-1).suspend(),inspect:()=>({starts,stops,decodes,contexts:contexts.map(c=>({state:c.state,rate:c.sampleRate})),events,device:document.querySelector('.studio-audio-panel')?.textContent,status:document.querySelector('.game-runtime-editor header [data-status]')?.textContent,ui:document.querySelector('[data-game-ui]')?.dataset.gameUi,alerts:[...document.querySelectorAll('[role=alert]')].map(e=>e.textContent)})};
    })()`);
    const endpoint = await observerStart();
    await capture.stage("initial", false);
    await click('.titlebar-run button[title="运行游戏"]');
    await wait("window.__audioMeasure.inspect().starts===32");
    await wait(
      "document.querySelector('[data-game-ui]')?.dataset.gameUi==='ready'",
    );
    await click(".studio-audio-trigger");
    await wait(
      "document.querySelector('.studio-audio-status')?.textContent==='输出已就绪'",
    );
    let state = await inspect();
    assert.equal(state.decodes, 4);
    assert.equal(state.contexts.length, 1);
    assert(state.device.includes(endpoint.endpoint));
    writeFileSync(
      out + "/workbench-audio-ready.png",
      (await win.webContents.capturePage()).toPNG(),
    );
    await capture.stage("playing", true);
    cases.push({
      id: "ordinary-Workbench-source-SDK-worker-hook-device-start",
      status: "PASS",
      state,
    });
    await click('.titlebar-run button[title="暂停"]');
    await wait("window.__audioMeasure.inspect().status==='paused'");
    await capture.stage("paused", false);
    await click('.titlebar-run button[title="继续游戏"]');
    await wait("window.__audioMeasure.inspect().status==='running'");
    await capture.stage("resumed", true);
    state = await inspect();
    assert.equal(state.contexts.length, 1);
    assert.equal(state.decodes, 4);
    assert.equal(state.starts, 64, "Resume must start each of32voices once");
    assert.equal(
      state.stops,
      32,
      "Command/publication copies must preserve live cursors",
    );
    cases.push({
      id: "ordinary-toolbar-pause-resume-keeps-context-PCM",
      status: "PASS",
      state,
    });
    await js("window.__audioMeasure.loss()");
    if (!(await js("!!document.querySelector('.studio-audio-panel')")))
      await click(".studio-audio-trigger");
    await wait(
      "document.querySelector('.studio-audio-status')?.textContent==='音频输出不可用'",
    );
    await capture.stage("device-unavailable", false);
    await click(".studio-audio-actions button:last-child");
    await wait(
      "document.querySelector('.studio-audio-status')?.textContent==='输出已就绪'",
    );
    await capture.stage("recovered", true);
    state = await inspect();
    assert.equal(state.contexts.length, 2);
    assert.equal(state.contexts[0].state, "closed");
    assert.equal(state.decodes, 4);
    cases.push({
      id: "ordinary-device-panel-recovers-observed-context-loss",
      status: "PASS",
      state,
    });
    const scenes = [];
    for (const family of ["ui", "audio", "mixed"]) {
      const conflicts = [];
      let switched = false;
      // Pause acknowledges scheduling immediately; an already submitted Tick
      // can still commit. Refresh the identity after a precise busy/stale reply.
      for (let attempt = 0; attempt < 40; attempt++) {
        const paused = await call("runtime.pause");
        assert(paused.sessionId && Number.isInteger(paused.tick), paused);
        try {
          await call("runtime.switch_scene", {
            sceneId: "scene:" + family,
            sessionId: paused.sessionId,
            generation: paused.generation,
            expectedTick: paused.tick,
          });
          switched = true;
          break;
        } catch (e) {
          assert(
            /RUNTIME_CHECKPOINT_CONFLICT|RUNTIME_SESSION_BUSY/.test(String(e)),
            String(e),
          );
          conflicts.push({
            identity: {
              sessionId: paused.sessionId,
              generation: paused.generation,
              tick: paused.tick,
            },
            error: String(e),
          });
          await new Promise((r) => setTimeout(r, 25));
        }
      }
      assert(switched, JSON.stringify(conflicts));
      await call("runtime.resume", { continuous: true });
      await wait("window.__audioMeasure.inspect().status==='running'");
      await capture.stage("scene-" + family, family !== "ui");
      scenes.push({ family, conflicts, state: await inspect() });
    }
    cases.push({
      id: "ordinary-scene-family-replacement-retires-old-audio",
      status: "PASS",
      scenes,
    });
    await click('.titlebar-run button[title="停止"]');
    await wait(
      "window.__audioMeasure.inspect().contexts.every(c=>c.state==='closed')",
    );
    await capture.stage("stopped", false);
    const count = (await inspect()).contexts.length;
    await click('.titlebar-run button[title="运行游戏"]');
    await wait(
      `window.__audioMeasure.inspect().contexts.length>${count}&&window.__audioMeasure.inspect().contexts.at(-1).state==='running'`,
    );
    await capture.stage("reopened", true);
    await click('.titlebar-run button[title="停止"]');
    await wait(
      "window.__audioMeasure.inspect().contexts.every(c=>c.state==='closed')",
    );
    await capture.stage("final-stop", false);
    cases.push({
      id: "ordinary-stop-reopen-final-retirement",
      status: "PASS",
      state: await inspect(),
    });
  } catch (e) {
    failure = String(e.stack ?? e);
    write("failure-state", await inspect().catch(String));
    write("failure-publications", await js("window.__audioPublications").catch(String));
    write("failure-dom", await js("document.body.innerText").catch(String));
    writeFileSync(
      out + "/failed.png",
      (await win.webContents.capturePage()).toPNG(),
    );
  } finally {
    await call("runtime.stop").catch((e) => errors.push(String(e)));
    if (capture) await capture.close().catch((e) => errors.push(String(e)));
    write("workbench-result", {
      status: failure || errors.length ? "FAIL" : "PASS",
      cases,
      failure,
      errors,
      consoleErrors,
      stages,
      versions: process.versions,
      fullWorkbench: true,
      physicalOsInput: false,
      physicalUnplug: false,
      qualification: "NOT_RUN",
    });
    win?.destroy();
    app.exit(failure || errors.length ? 1 : 0);
  }
}

app.on("browser-window-created", (_e, w) => {
  win = w;
  w.webContents.on("console-message", (_event, level, message) => {
    if (level >= 2) consoleErrors.push({ level, message });
  });
  w.webContents.once("did-finish-load", () => {
    w.showInactive();
    void probe();
  });
});
await import(pathToFileURL(appRoot + "/dist/electron/main/main.js").href);
