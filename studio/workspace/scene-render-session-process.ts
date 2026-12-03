import { spawn } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { createScratch } from './workspace-storage.mjs';
import { isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  validSceneObserverCamera,
  validSceneSourceControl,
  type SceneSourceControl,
  type SceneSourceResult,
  validSceneTransformControl,
  type SceneTransformControl,
  validScenePickControl,
  validScenePickHit,
  type ScenePickControl,
  type ScenePickResult,
  validSceneSelectionGeometry,
  validSceneSelectionView,
  type SceneRenderPreview,
} from '../contracts/scene-render-preview.ts';
import { ProjectError } from '../contracts/project.ts';
import { validSceneRenderRequest } from '../contracts/scene-render-preview.ts';
import type { SceneRenderPreviewInput } from './scene-render-source.ts';
import {
  validSceneViewControl,
  type SceneViewControl,
} from './scene-render-native-session.ts';

const fail = (code: string, message: string) =>
  new ProjectError('SCENE_RENDER_PREVIEW_' + code, message);
type Frame = { image: SceneRenderPreview; cost?: Record<string, number> };
/** Host owns the worker and scratch until its native descendant has retired. */
export function startSceneRenderSession(
  input: Omit<SceneRenderPreviewInput, 'outputDirectory'>,
  signal: AbortSignal,
  onProgress?: (phase: 'reading' | 'building') => void,
) {
  if (
    !validSceneRenderRequest(input) ||
    !isAbsolute(input.projectRoot) ||
    !isAbsolute(input.inspectorExecutable) ||
    (process.platform === 'win32' &&
      (typeof input.computeGuardExecutable !== 'string' ||
        !isAbsolute(input.computeGuardExecutable))) ||
    (input.uiFontPath !== undefined && !isAbsolute(input.uiFontPath))
  )
    throw fail('INPUT', '无效场景预览请求。');
  if (signal.aborted) throw fail('CANCELLED', '场景预览已取消。');
  const scratch = createScratch('preview', 'aigame-scene-view-');
  const workerUrl = import.meta.url.endsWith('.ts')
    ? new URL('./scene-render-worker.ts', import.meta.url)
    : new URL('../scene-render-worker/worker.js', import.meta.url);
  const child = spawn(
    process.execPath,
    ['--max-old-space-size=512', fileURLToPath(workerUrl)],
    {
      windowsHide: true,
      serialization: 'advanced',
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
      env: {
        SystemRoot: process.env.SystemRoot,
        WINDIR: process.env.WINDIR,
        NODE_ENV: 'production',
        ELECTRON_RUN_AS_NODE: '1',
      },
    },
  );
  let problem: Error | undefined,
    stopped = false,
    exited = false,
    snapshotHash: string | undefined,
    stateHash: string | undefined,
    sourceHash = input.expectedSourceHash,
    stderr = 0;
  let force: ReturnType<typeof setTimeout> | undefined;
  let settleClosed!: () => void;
  const closed = new Promise<void>((resolve) => {
    settleClosed = resolve;
  });
  let pending:
    | {
        requestId: string;
        sequence: number;
        kind: 'frame' | 'pick' | 'rebase';
        frameSequence?: number;
        geometry: boolean;
        sourceHash:string;
        resolve: (r: Frame | ScenePickResult | SceneSourceResult) => void;
        reject: (e: unknown) => void;
        timer: ReturnType<typeof setTimeout>;
      }
    | undefined;
  const stop = (error?: Error) => {
    problem ??= error;
    if (stopped || exited) return;
    stopped = true;
    if (child.connected) child.send({ type: 'cancel' }, () => {});
    force = setTimeout(() => child.kill(), 2000);
  };
  const cancel = () => stop(fail('CANCELLED', '场景预览已取消。'));
  const expect = (
    requestId: string,
    sequence: number,
    kind: 'frame' | 'pick' | 'rebase' = 'frame',
    frameSequence?: number,
    geometry = sequence === 0,
    targetSourceHash=sourceHash,
  ) =>
    new Promise<Frame | ScenePickResult | SceneSourceResult>((resolve, reject) => {
      if (pending || stopped || exited || problem) {
        reject(problem ?? fail('STATE', '预览会话不可用或已有帧等待。'));
        return;
      }
      pending = {
        requestId,
        sequence,
        kind,
        frameSequence,
        geometry,
        sourceHash:targetSourceHash,
        resolve,
        reject,
        timer: setTimeout(
          () => stop(fail('TIMEOUT', '场景准备或画面请求超过45秒。')),
          45000,
        ),
      };
    });
  const ready = expect(input.requestId, 0) as Promise<Frame>;
  void ready.catch(() => {});
  child.on('message', (value: unknown) => {
    if (stopped) return;
    try {
      if (!value || typeof value !== 'object') throw Error('无效预览响应。');
      const r = value as {
        type?: string;
        phase?: string;
        image?: SceneRenderPreview;
        result?: unknown;
        sequence?: number;
        cost?: Record<string, number>;
        error?: { code: string; message: string };
      };
      if (
        r.type === 'progress' &&
        (r.phase === 'reading' || r.phase === 'building') &&
        pending?.sequence === 0
      ) {
        onProgress?.(r.phase);
        return;
      }
      if (
        r.type === 'failure' &&
        typeof r.error?.code === 'string' &&
        typeof r.error.message === 'string'
      ) {
        stop(new ProjectError(r.error.code, r.error.message));
        return;
      }
      const p = pending;
      const source=r.result as SceneSourceResult | undefined;
      const image = p?.kind==='rebase' && source?.kind==='source-adopted' ? source.image : r.image;
      if (p?.kind === 'pick') {
        const hit = r.result as ScenePickResult | undefined;
        if (
          r.type !== 'pick' ||
          r.sequence !== p.sequence ||
          !validScenePickHit(hit) ||
          !hit ||
          hit.requestId !== p.requestId ||
          hit.path !== input.path ||
          hit.sourceHash !== sourceHash ||
          hit.snapshotHash !== snapshotHash ||
          hit.stateHash !== stateHash ||
          hit.frameSequence !== p.frameSequence
        )
          throw Error('场景选择响应身份或画面版本不符。');
        clearTimeout(p.timer);
        pending = undefined;
        p.resolve(hit);
        return;
      }

      if(p?.kind==='rebase') {
        if(r.type!=='rebase' || r.sequence!==p.sequence || !source)throw Error('源接续响应身份无效。');
        if(source.kind==='source-readmission') {
          if(source.requestId!==p.requestId || source.path!==input.path || source.previousSourceHash!==sourceHash || source.sourceHash!==p.sourceHash)throw Error('重新准入身份无效。');
          clearTimeout(p.timer);pending=undefined;p.resolve(source);return;
        }
        if(source.kind!=='source-adopted' || typeof source.reusedFrame!=='boolean')throw Error('无效源接续结果。');
      }

      if (
        !p ||
        r.type !== (p.kind==='rebase'?'rebase':p.sequence === 0 ? 'ready' : 'frame') ||
        (p.sequence !== 0 && r.sequence !== p.sequence) ||
        !image ||
        image.kind !== 'scene-render-preview' ||
        image.requestId !== p.requestId ||
        image.path !== input.path ||
        image.sourceHash !== p.sourceHash ||
        image.width !== 960 ||
        image.height !== 540 ||
        !/^[a-f0-9]{64}$/u.test(image.snapshotHash) ||
        !/^[a-f0-9]{64}$/u.test(image.stateHash) ||
        (!p.geometry && image.stateHash !== stateHash) ||
        (snapshotHash !== undefined && snapshotHash !== image.snapshotHash) ||
        !validSceneSelectionView(image.selectionView) ||
        !validSceneObserverCamera(image.observerCamera) ||
        (p.geometry
          ? !validSceneSelectionGeometry(image.selectionGeometry)
          : image.selectionGeometry !== undefined) ||
        typeof image.dataUrl !== 'string' ||
        !image.dataUrl.startsWith('data:image/png;base64,') ||
        image.dataUrl.length > 6 * 1024 * 1024
      )
        throw Error('场景画面响应版本或图片预算不符。');
      snapshotHash = image.snapshotHash;
      sourceHash = image.sourceHash;
      stateHash = image.stateHash;
      clearTimeout(p.timer);
      pending = undefined;
      p.resolve(p.kind==='rebase'?source!:{ image, cost: r.cost });
    } catch (error) {
      stop(fail('PROTOCOL', String(error)));
    }
  });
  child.stderr?.on('data', (b: Buffer) => {
    stderr += b.length;
    if (stderr > 16384) stop(fail('OUTPUT_LIMIT', '预览诊断输出超过预算。'));
  });
  child.on('error', (error) => stop(fail('FAILED', error.message)));
  child.once('close', (code) => {
    exited = true;
    if (force) clearTimeout(force);
    signal.removeEventListener('abort', cancel);
    if (code !== 0 || !stopped)
      problem ??= fail('FAILED', '场景工作进程意外退出。');
    if (pending) {
      clearTimeout(pending.timer);
      pending.reject(problem ?? fail('CANCELLED', '预览已关闭。'));
      pending = undefined;
    }
    // Scratch is exactly the host-created mkdtemp directory above; no project or
    // renderer input can select its deletion target.
    void rm(scratch, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 100,
    })
      .catch((error) => {
        problem ??= fail('RETIRE', String(error));
      })
      .finally(settleClosed);
  });
  signal.addEventListener('abort', cancel, { once: true });
  if (signal.aborted) cancel();
  else
    child.send({ ...input, outputDirectory: scratch }, (error) => {
      if (error) stop(fail('FAILED', error.message));
    });
  return {
    ready,
    closed,
    cancel,
    failure: () => problem,
    async render(view: SceneViewControl) {
      if (!validSceneViewControl(view)) {
        const error = fail('INPUT', '无效视角控制。');
        stop(error);
        throw error;
      }
      if (pending || stopped || exited || problem)
        throw problem ?? fail('STATE', '预览会话不可用或已有帧等待。');
      const result = expect(view.requestId, view.sequence);
      void result.catch(() => {});
      if (!stopped && !exited)
        child.send({ type: 'view', view }, (error) => {
          if (error) stop(fail('FAILED', error.message));
        });
      return result as Promise<Frame>;
    },
    async rebase(control:SceneSourceControl) {
      if(!validSceneSourceControl(control) || control.expectedSourceHash!==sourceHash){const error=fail('INPUT','源接续身份无效。');stop(error);throw error;}
      if(pending || stopped || exited || problem)throw problem??fail('STATE','场景预览正在执行请求。');
      const result=expect(control.requestId,control.sequence,'rebase',undefined,true,control.nextSourceHash);void result.catch(()=>{});
      child.send({type:'rebase',rebase:control},error=>{if(error)stop(fail('FAILED',error.message));});return result as Promise<SceneSourceResult>;
    },
    async transform(control: SceneTransformControl) {
      if (!validSceneTransformControl(control)) {
        const error = fail('INPUT', '无效变换控制。');
        stop(error);
        throw error;
      }
      if (pending || stopped || exited || problem)
        throw problem ?? fail('STATE', '场景预览正在执行请求。');
      const result = expect(
        control.requestId,
        control.sequence,
        'frame',
        undefined,
        true,
      );
      void result.catch(() => {});
      child.send({ type: 'transform', transform: control }, (error) => {
        if (error) stop(fail('FAILED', error.message));
      });
      return result as Promise<Frame>;
    },
    async pick(control: ScenePickControl) {
      if (!validScenePickControl(control)) {
        const error = fail('INPUT', '无效选择控制。');
        stop(error);
        throw error;
      }
      if (pending || stopped || exited || problem)
        throw problem ?? fail('STATE', '场景预览正在执行请求。');
      const result = expect(
        control.requestId,
        control.sequence,
        'pick',
        control.frameSequence,
      );
      void result.catch(() => {});
      child.send({ type: 'pick', pick: control }, (error) => {
        if (error) stop(fail('FAILED', error.message));
      });
      return result as Promise<ScenePickResult>;
    },
  };
}
