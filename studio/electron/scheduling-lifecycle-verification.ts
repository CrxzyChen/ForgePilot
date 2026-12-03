import assert from 'node:assert/strict';
import { cpSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { BrowserWindow } from 'electron';
import { ModelBuildJobs } from '../model/model-build-jobs.ts';
import { StudioCommandRegistry } from '../workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../workspace/changesets/index.ts';
import { computeNativePath } from '../runtime-host/compute-native-path.ts';

export async function verifySchedulingLifecycle(
  window: BrowserWindow,
  config: {
    chain: string;
    output: string;
    input: Record<string, unknown>;
    contentionRoot: string;
    measurement: {
      cancelAtMs: number;
      projectSwitchAtMs: number;
      cancelAckLimitMs: number;
      cooperativeStopLimitMs: number;
    };
  },
  ports: { approveProject(root: string): void },
) {
  const base = resolve(process.env.AIGAME_STUDIO_R9_GATE_PROJECT!);
  assert(base.startsWith(resolve(config.output) + sep));
  const evaluate = <T>(source: string): Promise<T> =>
    window.webContents.executeJavaScript(source);
  const cases = [];
  for (const mode of ['cancel', 'switch', 'close']) {
    const oldRoot = join(config.output, config.chain + '-' + mode + '-old'),
      newRoot = join(config.output, config.chain + '-' + mode + '-new');
    cpSync(base, oldRoot, {
      recursive: true,
      filter: (p) => !p.split(/[\\/]/).includes('.aigame'),
    });
    cpSync(oldRoot, newRoot, { recursive: true });
    ports.approveProject(oldRoot);
    ports.approveProject(newRoot);
    assert(
      (await evaluate<{ ok: boolean }>('window.aiGameStudio.projects.close()'))
        .ok,
    );
    const opened = await evaluate<{ ok: boolean }>(
      `window.aiGameStudio.projects.open(${JSON.stringify(oldRoot)})`,
    );
    assert(opened.ok, `actual projectOpen failed: ${JSON.stringify(opened)}`);
    // Exercise real queued model cancellation, not a no-op on a finished small build.
    // Existing headless owner gates cover running and cache-completion cancellation.
    const blockers: Promise<unknown>[] = [];
    let contention: StudioCommandRegistry | undefined;
    if (config.chain === 'model') {
      assert(
        resolve(config.contentionRoot).startsWith(resolve(config.output) + sep),
      );
      const kernelCliPath = join(
        dirname(computeNativePath('game-runtime')),
        process.platform === 'win32' ? 'kernelctl.exe' : 'kernelctl',
      );
      contention = new StudioCommandRegistry({
        projectRoot: config.contentionRoot,
        kernelCliPath,
      });
      const changes = new StudioChangeSetService({
        projectRoot: config.contentionRoot,
        kernelCliPath,
        registry: contention,
      });
      for (let i = 0; i < 8; i++)
        blockers.push(
          changes
            .prepareProposalAsync({
              summary: 'R9 real queue contention',
              operations: [
                {
                  command: 'project.file.write',
                  input: {
                    path: 'review.txt',
                    content: 'candidate',
                    baseHash: createHash('sha256')
                      .update('initial')
                      .digest('hex'),
                  },
                },
              ],
            })
            .catch(() => undefined),
        );
    }
    await evaluate(
      `window.__r9Input=${JSON.stringify(config.input)};window.__r9Request=null;window.__r9Job=null;window.__r9Sequence=0;window.__r9Busy=false;`,
    );
    let stopped = false,
      inFlight = false,
      completed = 0;
    const work = async () => {
      if (config.chain === 'model') {
        const jobs = new ModelBuildJobs(oldRoot);
        assert(resolve(jobs.cache).startsWith(resolve(config.output) + sep));
        for (const file of readdirSync(jobs.cache)) {
          assert(/^[a-f0-9]{64}\.json$/.test(file));
          unlinkSync(join(jobs.cache, file));
        }
      }
      return evaluate<{ ok: boolean; error?: unknown }>(`(async()=>{
        const api=window.aiGameStudio.workspace;window.__r9Busy=true;
        window.__r9Request='r9-'+${JSON.stringify(mode)}+'-'+window.__r9Sequence++;
        try{
          if(${JSON.stringify(config.chain)}==='changeset')return await api.changeSets.propose(window.__r9Input,window.__r9Request);
          if(${JSON.stringify(config.chain)}==='animation')return await api.animationQuery({requestId:window.__r9Request,command:'animation.preview',input:window.__r9Input});
          if(${JSON.stringify(config.chain)}==='runtime')return await api.execute('runtime.start',window.__r9Input);
          let result=await api.execute('model.build.start',{...window.__r9Input,idempotencyKey:window.__r9Request});
          if(!result.ok)return result;
          window.__r9Job=result.value.data.id;
          do {await new Promise(r=>setTimeout(r,5));result=await api.execute('model.build.status',{id:window.__r9Job});if(!result.ok)return result;}while(['running','queued'].includes(result.value.data.status));
          return result.value.data.status==='succeeded'?result:{ok:false,error:result.value.data};
        }finally{window.__r9Busy=false;}
      })()`);
    };
    const began = performance.now();
    const running = (async () => {
      while (!stopped) {
        inFlight = true;
        const result = await work();
        inFlight = false;
        if (!result.ok) return result;
        completed++;
      }
      return { ok: true };
    })();
    // Attach rejection handling before the action timer to avoid an unhandled IPC failure.
    const settled = running.then(
      (result) => ({ result, error: null }),
      (error) => ({ result: null, error: String(error) }),
    );
    await delay(
      Math.max(
        0,
        (mode === 'cancel'
          ? config.measurement.cancelAtMs
          : config.measurement.projectSwitchAtMs) -
          (performance.now() - began),
      ),
    );
    assert(inFlight, `${config.chain}/${mode}: no in-flight IPC`);
    assert(
      await evaluate<boolean>('window.__r9Busy'),
      `${config.chain}/${mode}: no in-flight operation`,
    );
    stopped = true;
    const actionAtMs = performance.now() - began,
      actionStart = performance.now();
    const action =
      mode === 'switch'
        ? `(async()=>{const closed=await window.aiGameStudio.projects.close();if(!closed.ok)return closed;return window.aiGameStudio.projects.open(${JSON.stringify(newRoot)});})()`
        : mode === 'close'
          ? 'window.aiGameStudio.projects.close()'
          : config.chain === 'runtime'
            ? "window.aiGameStudio.workspace.execute('runtime.stop',{})"
            : config.chain === 'model'
              ? "window.aiGameStudio.workspace.execute('model.build.cancel',{id:window.__r9Job})"
              : 'window.aiGameStudio.workspace.cancelModelImportPreview(window.__r9Request)';
    const acknowledgement = await evaluate<{ ok: boolean }>(action);
    const acknowledgementMs = performance.now() - actionStart;
    assert(acknowledgement.ok, `${config.chain}/${mode}: action rejected`);
    if (mode === 'cancel')
      assert(
        acknowledgementMs <= config.measurement.cancelAckLimitMs,
        'cancel acknowledgement too slow',
      );
    const outcome = await settled;
    assert(outcome.error === null, JSON.stringify(outcome));
    assert.equal(
      outcome.result?.ok,
      false,
      `${config.chain}/${mode}: old in-flight result was accepted`,
    );
    if (config.chain === 'model') {
      const job = await evaluate<string>('window.__r9Job');
      const jobs = new ModelBuildJobs(oldRoot);
      while (jobs.get(job).ownerPid !== null) {
        assert(
          performance.now() - actionStart <
            config.measurement.cooperativeStopLimitMs,
        );
        await delay(5);
      }
      assert.equal(jobs.get(job).status, 'cancelled');
      assert.equal(jobs.get(job).artifactHash, null);
    }
    const stoppedMs = performance.now() - actionStart;
    assert(
      stoppedMs <= config.measurement.cooperativeStopLimitMs,
      'in-flight operation did not stop',
    );
    contention?.dispose();
    await Promise.all(blockers);
    if (mode === 'cancel')
      assert(
        (
          await evaluate<{ ok: boolean }>(
            'window.aiGameStudio.projects.close()',
          )
        ).ok,
      );
    if (mode !== 'switch')
      assert(
        (
          await evaluate<{ ok: boolean }>(
            `window.aiGameStudio.projects.open(${JSON.stringify(newRoot)})`,
          )
        ).ok,
      );
    const snapshot = await evaluate<{ ok: boolean; value: unknown }>(
      'window.aiGameStudio.workspace.snapshot()',
    );
    assert(snapshot.ok);
    const current = await evaluate<{ ok: boolean; value: { root: string } }>(
      'window.aiGameStudio.projects.current()',
    );
    assert.equal(resolve(current.value.root), resolve(newRoot));
    const proposals = await evaluate<{ ok: boolean; value: unknown[] }>(
      'window.aiGameStudio.workspace.changeSets.list()',
    );
    assert(proposals.ok);
    assert.equal(proposals.value.length, 0);
    await delay(100);
    const after = await evaluate<{ ok: boolean; value: unknown }>(
      'window.aiGameStudio.workspace.snapshot()',
    );
    assert.deepEqual(
      after.value,
      snapshot.value,
      'late old result altered new workspace',
    );
    cases.push({
      mode,
      completed,
      actionAtMs,
      acknowledgementMs,
      stoppedMs,
      contentionTasks: blockers.length,
      oldResultRejected: true,
      newProjectStable: true,
    });
  }
  assert(
    (await evaluate<{ ok: boolean }>('window.aiGameStudio.projects.close()'))
      .ok,
  );
  writeFileSync(
    join(config.output, config.chain + '-result.json'),
    JSON.stringify(
      {
        passed: true,
        chain: config.chain,
        cases,
        actualStudioIpc: true,
        externalCodexPort: 'stubbed; no network session',
        scope:
          'Real project open/close, cancellation and in-flight command result rejection through preload IPC',
      },
      null,
      2,
    ),
  );
}
