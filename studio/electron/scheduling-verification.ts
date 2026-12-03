import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, readdirSync, unlinkSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import type { BrowserWindow } from 'electron';
import { Session } from 'node:inspector';
import type { engineMcpLaunch } from './engine-mcp-launch.ts';

/** Development gate for the actual Studio renderer, preload and IPC handlers. */
export async function verifyScheduling(
  window: BrowserWindow,
  ports: { approveProject(root: string): void; nativeMcp?:()=>{projectRoot:string;config:ReturnType<typeof engineMcpLaunch>} },
) {
  const config = JSON.parse(
    readFileSync(process.env.AIGAME_STUDIO_R9_GATE_CONFIG!, 'utf8'),
  ) as {
    mode?: string;
    chain: string;
    output: string;
    input: Record<string, unknown>;
    contentionRoot: string;
    measurement: {
      reads: number;
      intervalMs: number;
      minimumSustainedWorkMs: number;
      queryP95LimitMs: number;
      queryMaxLimitMs: number;
      cancelAtMs: number;
      projectSwitchAtMs: number;
      cancelAckLimitMs: number;
      cooperativeStopLimitMs: number;
    };
  };
  if (config.mode === 'native-publication') {
    const { verifyNativePublication } =
      await import('./native-publication-verification.ts');
    return verifyNativePublication(window, config.output);
  }
  if (config.mode === 'native-canvas-release') {
    const { verifyNativeCanvasRelease } = await import('./native-canvas-release-verification.ts');
    return verifyNativeCanvasRelease(window, config.output);
  }
  if (config.mode === 'native-release') {
    const { verifyNativeRelease } = await import('./native-release-verification.ts');
    return verifyNativeRelease(window, config.output);
  }
  if (config.mode === 'native-ui') {
    const { verifyNativeUiWorkbench } = await import('./native-ui-workbench-verification.ts');
    return verifyNativeUiWorkbench(window, config.output, ports.nativeMcp);
  }
  if (config.mode === 'native-audio') {
    const {verifyNativeAudio} = await import('./native-audio-verification.ts');
    return verifyNativeAudio(window,config.output);
  }
  window.showInactive();
  if(config.mode==='script-debug'){
    const {verifyScriptDebug}=await import('./script-debug-verification.ts');
    return verifyScriptDebug(window,config.output);
  }
  if (config.mode === 'preview-debug') {
    const {verifyPreviewDebug} = await import('./preview-debug-verification.ts');
    return verifyPreviewDebug(window,config.output);
  }
  if (config.mode === 'ui-resources') {
    const {verifyUiResources} = await import('./ui-resources-verification.ts');
    return verifyUiResources(window,config.output);
  }
  if (config.mode === 'scene-gameplay') {
    const {verifySceneGameplay} = await import('./scene-gameplay-verification.ts');
    return verifySceneGameplay(window,config.output);
  }
  if (config.mode === 'source-handoff') {
    const { verifySourceHandoff } = await import('./source-handoff-verification.ts');
    return verifySourceHandoff(window, config.output);
  }
  if (config.mode === 'documents') {
    const { verifyDocumentSession } =
      await import('./document-session-verification.ts');
    return verifyDocumentSession(window, config.output, ports);
  }
  if (config.mode === 'lifecycle') {
    const { verifySchedulingLifecycle } =
      await import('./scheduling-lifecycle-verification.ts');
    return verifySchedulingLifecycle(window, config, ports);
  }
  const evaluate = <T>(source: string): Promise<T> =>
    window.webContents.executeJavaScript(source);
  const deadline = performance.now() + 30000;
  while (
    !(await evaluate<boolean>(
      `!!document.querySelector('input[placeholder="在项目内容中搜索"]')`,
    ))
  ) {
    await evaluate(
      `document.querySelector('.activity-bar button[aria-label="搜索"]')?.click()`,
    );
    if (performance.now() >= deadline) {
      writeFileSync(
        join(config.output, config.chain + '-mount.txt'),
        await evaluate<string>('document.body.innerText'),
      );
      writeFileSync(
        join(config.output, config.chain + '-mount.png'),
        (await window.webContents.capturePage()).toPNG(),
      );
      throw new Error('Workbench search input did not mount');
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  await evaluate(`(() => {
    const composer=document.querySelector('input[placeholder="在项目内容中搜索"]');
    composer.focus(); window.__r9Inputs=0;
    composer.addEventListener('input',()=>{window.__r9Inputs++});
    window.__r9Chain=${JSON.stringify(config.chain)};
    window.__r9Input=${JSON.stringify(config.input)};
    window.__r9Sequence=0;
    window.__r9Work=async()=>{
      const api=window.aiGameStudio.workspace;
      let result;
      if(window.__r9Chain==='changeset') result=await api.changeSets.propose(window.__r9Input);
      else if(window.__r9Chain==='model') {
        result=await api.execute('model.build.start',{...window.__r9Input,idempotencyKey:'electron-'+window.__r9Sequence++});
        if(!result.ok) throw Error(JSON.stringify(result));
        const id=result.value.data.id;
        do {
          await new Promise(r=>setTimeout(r,10));
          result=await api.execute('model.build.status',{id});
          if(!result.ok) throw Error(JSON.stringify(result));
        } while(['queued','running'].includes(result.value.data.status));
        if(result.value.data.status!=='succeeded') throw Error(JSON.stringify(result));
      } else result=await api.execute(window.__r9Chain==='runtime'?'runtime.start':'animation.preview',window.__r9Input);
      if(!result.ok) throw Error(JSON.stringify(result));
      return result;
    };
  })()`);
  await evaluate('window.__r9Work()');
  const profiler =
    process.env.AIGAME_STUDIO_R9_PROFILE === '1' ? new Session() : null;
  const profileCommand = (method: string): Promise<{ profile?: unknown }> =>
    new Promise((resolve, reject) =>
      profiler!.post(method, (error, result) =>
        error ? reject(error) : resolve(result ?? {}),
      ),
    );
  if (profiler) {
    profiler.connect();
    await profileCommand('Profiler.enable');
    await profileCommand('Profiler.start');
    await window.webContents.debugger.sendCommand('Profiler.enable');
    await window.webContents.debugger.sendCommand('Profiler.start');
  }
  const began = performance.now();
  const work = (async () => {
    let operations = 0;
    do {
      if (config.chain === 'model') {
        // Keep the frozen numerical workload active rather than timing cache hits.
        const root = resolve(process.env.AIGAME_STUDIO_R9_GATE_PROJECT!);
        assert(
          root.startsWith(resolve(config.output) + sep),
          'Only isolated gate cache may be removed',
        );
        const cache = join(root, '.aigame/model-jobs/cache');
        for (const file of readdirSync(cache)) {
          assert(/^[a-f0-9]{64}\.json$/.test(file));
          unlinkSync(join(cache, file));
        }
      }
      await evaluate('window.__r9Work()');
      operations++;
    } while (
      performance.now() - began <
      config.measurement.minimumSustainedWorkMs
    );
    return operations;
  })();
  const queries = evaluate<number[]>(
    `(async()=>{const begin=performance.now();return Promise.all(Array.from({length:${config.measurement.reads}},(_,i)=>new Promise((resolve,reject)=>{const due=begin+i*${config.measurement.intervalMs};setTimeout(async()=>{try{const response=await window.aiGameStudio.workspace.snapshot();if(!response.ok)throw Error(JSON.stringify(response));resolve(performance.now()-due)}catch(e){reject(e)}},Math.max(0,due-performance.now()))})))})()`,
  );
  const inputs = Promise.all(
    Array.from(
      { length: config.measurement.reads },
      (_, i) =>
        new Promise<number>((resolve, reject) => {
          const due = began + i * config.measurement.intervalMs;
          setTimeout(
            () => {
              window.webContents.sendInputEvent({ type: 'char', keyCode: 'x' });
              void evaluate(
                `new Promise((resolve,reject)=>{const deadline=performance.now()+3000;const poll=()=>{if(window.__r9Inputs>=${i + 1})requestAnimationFrame(()=>resolve(true));else if(performance.now()>deadline)reject(Error('input acknowledgement timed out'));else setTimeout(poll,1)};poll()})`,
              ).then(() => resolve(performance.now() - due), reject);
            },
            Math.max(0, due - performance.now()),
          );
        }),
    ),
  );
  const [operations, querySamples, inputSamples] = await Promise.all([
    work,
    queries,
    inputs,
  ]);
  if (profiler) {
    const main = await profileCommand('Profiler.stop');
    const renderer =
      await window.webContents.debugger.sendCommand('Profiler.stop');
    writeFileSync(
      join(config.output, config.chain + '-main.cpuprofile'),
      JSON.stringify(main.profile),
    );
    writeFileSync(
      join(config.output, config.chain + '-renderer.cpuprofile'),
      JSON.stringify(renderer.profile),
    );
    profiler.disconnect();
  }
  const summarize = (samples: number[]) => {
    const sorted = [...samples].sort((a, b) => a - b);
    return {
      samples,
      p95Ms: sorted[Math.ceil(sorted.length * 0.95) - 1],
      maxMs: sorted.at(-1)!,
    };
  };
  const query = summarize(querySamples),
    input = summarize(inputSamples);
  await window.webContents
    .capturePage()
    .then((image) =>
      writeFileSync(
        join(config.output, config.chain + '-workbench.png'),
        image.toPNG(),
      ),
    );
  const close = await evaluate<{ ok: boolean }>(
    'window.aiGameStudio.projects.close()',
  );
  assert(close.ok, 'Actual projectClose IPC failed');
  const afterClose = await evaluate<{ ok: boolean }>(
    'window.aiGameStudio.workspace.snapshot()',
  );
  assert(!afterClose.ok, 'Closed host still exposes old workspace');
  const passed = [query, input].every(
    (r) =>
      r.p95Ms <= config.measurement.queryP95LimitMs &&
      r.maxMs <= config.measurement.queryMaxLimitMs,
  );
  writeFileSync(
    join(config.output, config.chain + '-result.json'),
    JSON.stringify(
      {
        passed,
        chain: config.chain,
        operations,
        query,
        input,
        actualStudio: true,
        projectCloseIpc: true,
        scope:
          'Actual Workbench text input and snapshot IPC during sustained work; input timing includes event/animation-frame acknowledgement',
      },
      null,
      2,
    ),
  );
  assert(
    passed,
    `${config.chain}: real Electron responsiveness exceeded frozen limits`,
  );
}
