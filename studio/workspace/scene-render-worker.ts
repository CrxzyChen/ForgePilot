import {
  validSceneSourceControl,
  validScenePickControl,
  validSceneTransformControl,
} from '../contracts/scene-render-preview.ts';
import {
  openSceneNativeSession,
  validSceneViewControl,
} from './scene-render-native-session.ts';
import type { SceneRenderPreviewInput } from './scene-render-source.ts';
import { startWindowsComputeGuard } from '../runtime-host/compute-process-guard.ts';
import { commandError } from '../commands/command-result.ts';
import { ProjectError } from '../contracts/project.ts';
import { isAbsolute } from 'node:path';

/** One worker owns source checks, one native renderer and one frame request. */
process.once('message', async (input: SceneRenderPreviewInput) => {
  const lifetime = new AbortController();
  let session: Awaited<ReturnType<typeof openSceneNativeSession>> | undefined;
  let active: Promise<void> | undefined, problem: unknown;
  const send = (value: Record<string, unknown>) => {
    if (process.connected)
      process.send?.(value, (error) => {
        if (error) lifetime.abort();
      });
  };
  const cancel = () => lifetime.abort();
  const control = (message: unknown) => {
    if (!message || typeof message !== 'object') {
      problem = Error('Invalid scene control.');
      cancel();
      return;
    }
    const m = message as {
      type?: unknown;
      view?: unknown;
      pick?: unknown;
      transform?: unknown;
      rebase?:unknown;
    };
    if (m.type === 'cancel') {
      cancel();
      return;
    }
    if (
      !session ||
      active ||
      !(
        (m.type === 'view' && validSceneViewControl(m.view)) ||
        (m.type === 'pick' && validScenePickControl(m.pick)) ||
        (m.type === 'transform' && validSceneTransformControl(m.transform)) || (m.type==='rebase' && validSceneSourceControl(m.rebase))
      )
    ) {
      problem = Error('Invalid, premature or concurrent scene control.');
      cancel();
      return;
    }
    active = (
      m.type==='rebase' && validSceneSourceControl(m.rebase)
        ? session.rebase(m.rebase).then(result=>{if(!lifetime.signal.aborted)send({type:'rebase',...result,sequence:(m.rebase as {sequence:number}).sequence});})
        :       m.type === 'pick' && validScenePickControl(m.pick)
        ? session.pick(m.pick).then((result) => {
            if (!lifetime.signal.aborted)
              send({
                type: 'pick',
                result,
                sequence: (m.pick as { sequence: number }).sequence,
              });
          })
        : (m.type === 'transform' && validSceneTransformControl(m.transform)
            ? session.transform(m.transform)
            : session.render(
                m.view as import('./scene-render-native-session.ts').SceneViewControl,
              )
          ).then((result) => {
            if (!lifetime.signal.aborted)
              send({
                type: 'frame',
                ...result,
                sequence: (
                  (m.type === 'transform' ? m.transform : m.view) as {
                    sequence: number;
                  }
                ).sequence,
              });
          })
    )
      .catch((error) => {
        problem = error;
        cancel();
      })
      .finally(() => {
        active = undefined;
      });
  };
  process.on('message', control);
  process.once('disconnect', cancel);
  try {
    if (process.platform === 'win32') {
      if (
        typeof input.computeGuardExecutable !== 'string' ||
        !isAbsolute(input.computeGuardExecutable)
      )
        throw new ProjectError(
          'SCENE_RENDER_PREVIEW_INPUT',
          '场景预览需要宿主提供绝对计算守护路径。',
        );
      await startWindowsComputeGuard(process.ppid, input.computeGuardExecutable);
    }
    session = await openSceneNativeSession(input, lifetime.signal);
    if (lifetime.signal.aborted) throw Error('Scene preview cancelled.');
    send({ type: 'ready', image: session.initial, cost: session.cost });
    await session.closed;
    if (active) await active;
    if (problem) throw problem;
    if (session.failure() && !lifetime.signal.aborted) throw session.failure();
    if (!lifetime.signal.aborted)
      throw Error('Native scene renderer exited unexpectedly.');
    send({ type: 'retired' });
  } catch (error) {
    send({
      type: 'failure',
      error:
        error instanceof ProjectError
          ? commandError(error)
          : {
              code:
                lifetime.signal.aborted && !problem
                  ? 'SCENE_RENDER_PREVIEW_CANCELLED'
                  : 'SCENE_RENDER_PREVIEW_FAILED',
              message: String(error),
            },
    });
  } finally {
    await session?.close();
    process.removeListener('message', control);
    process.removeListener('disconnect', cancel);
    if (process.connected) process.disconnect();
  }
});
