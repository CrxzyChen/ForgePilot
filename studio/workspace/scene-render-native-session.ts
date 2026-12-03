import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { join, isAbsolute } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { ProjectError } from '../contracts/project.ts';
import {
  validSceneObserverCamera,
  type SceneObserverCamera,
  validSceneSourceControl,
  type SceneSourceControl,
  type SceneSourceResult,
  validSceneTransformControl,
  type SceneTransformControl,
  validScenePickControl,
  validScenePickHit,
  type ScenePickControl,
  type ScenePickHit,
  type ScenePickResult,
  validSceneSelectionGeometry,
  validSceneSelectionView,
  type SceneSelectionGeometry,
  type SceneSelectionView,
  type SceneRenderPreview,
} from '../contracts/scene-render-preview.ts';
import { validSceneRenderRequest } from '../contracts/scene-render-preview.ts';
import type { SceneRenderPreviewInput } from './scene-render-source.ts';
import { prepareSceneRenderSource } from './scene-render-source.ts';

const VERSION = 'scene-preview-control/5';
const failure = (code: string, message: string) =>
  new ProjectError('SCENE_RENDER_PREVIEW_' + code, message);
type ControlReply = {
  observerCamera?: SceneObserverCamera | null;
  status?: 'accepted'|'readmission-required';
  targetStateHash?:string;
  reusedFrame?:boolean;
  selectionView?: SceneSelectionView;
  hit?: ScenePickHit;
  frameSequence?: number;
  selectionGeometry?: SceneSelectionGeometry;
  version: string;
  kind: string;
  snapshotHash: string;
  stateHash: string;
  sequence: number;
  requestId?: string;
  width?: number;
  height?: number;
  cost?: Record<string, number>;
};
export type SceneViewControl = {
  requestId: string;
  sequence: number;
  worldMatrix: readonly number[] | null;
};
export function validSceneViewControl(v: unknown): v is SceneViewControl {
  if (!v || typeof v !== 'object') return false;
  const x = v as SceneViewControl;
  return (
    Object.keys(x).every((k) =>
      ['requestId', 'sequence', 'worldMatrix'].includes(k),
    ) &&
    typeof x.requestId === 'string' &&
    /^[a-zA-Z0-9_-]{1,128}$/u.test(x.requestId) &&
    Number.isSafeInteger(x.sequence) &&
    x.sequence > 0 &&
    (x.worldMatrix === null ||
      (Array.isArray(x.worldMatrix) &&
        x.worldMatrix.length === 16 &&
        x.worldMatrix.every(Number.isFinite)))
  );
}

/** Worker-owned native view; one request at a time, fixed admitted source, no IR writes. */
export async function openSceneNativeSession(
  input: SceneRenderPreviewInput,
  signal: AbortSignal,
) {
  if (
    !validSceneRenderRequest(input) ||
    !isAbsolute(input.projectRoot) ||
    !isAbsolute(input.inspectorExecutable) ||
    (input.uiFontPath !== undefined && !isAbsolute(input.uiFontPath)) ||
    !isAbsolute(input.outputDirectory)
  )
    throw failure('INPUT', '无效原生场景会话请求。');
  let prepared = await prepareSceneRenderSource(input, signal);
  let sourceHash=input.expectedSourceHash;
  const snapshotHash = createHash('sha256')
    .update(prepared.snapshot)
    .digest('hex');
  const snapshotPath = join(input.outputDirectory, 'snapshot.json'),
    output = join(input.outputDirectory, 'frame.png');
  await writeFile(snapshotPath, prepared.snapshot);
  if (signal.aborted) throw failure('CANCELLED', '场景预览已取消。');
  process.send?.({ type: 'progress', phase: 'building' });
  const child = spawn(
    input.inspectorExecutable,
    [
      '--scene-source-preview-stdio',
      snapshotPath,
      '--asset-root',
      input.projectRoot,
      '--output',
      output,
    ],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] },
  );
  let problem: Error | undefined,
    closing = false,
    exited = false,
    last = 0,
    frameSequence = 0,
    busy = false,
    stateHash = snapshotHash,
    baselineHash = snapshotHash,
    observerCamera: SceneObserverCamera | null = null;
  const decoder = new StringDecoder('utf8');
  let stdout = '',
    stderr = '',
    diagnosticBytes = 0;
  let settleClosed!: () => void;
  const closed = new Promise<void>((resolve) => {
    settleClosed = resolve;
  });
  let pending:
    | {
        kind: 'ready' | 'frame' | 'pick' | 'rebase';
        sequence: number;
        requestId?: string;
        stateHash: string;
        geometry: boolean;
        resolve: (reply: ControlReply) => void;
        reject: (e: unknown) => void;
        timer: ReturnType<typeof setTimeout>;
      }
    | undefined;
  const stop = (error: Error) => {
    problem ??= error;
    if (pending) {
      clearTimeout(pending.timer);
      pending.reject(problem);
      pending = undefined;
    }
    child.kill();
  };
  const expect = (
    kind: 'ready' | 'frame' | 'pick' | 'rebase',
    sequence: number,
    requestId?: string,
    targetStateHash = stateHash,
    geometry = kind === 'ready',
  ) =>
    new Promise<ControlReply>((resolve, reject) => {
      if (problem || closing || exited || pending) {
        reject(problem ?? failure('STATE', '场景预览会话不可接收请求。'));
        return;
      }
      pending = {
        kind,
        sequence,
        requestId,
        stateHash: targetStateHash,
        geometry,
        resolve,
        reject,
        timer: setTimeout(
          () => stop(failure('TIMEOUT', '场景渲染超过30秒。')),
          30000,
        ),
      };
    });
  const initialReply = expect('ready', 0);
  // Attach rejection immediately: cancellation can precede the async source check.
  void initialReply.catch(() => {});
  child.stdout.on('data', (bytes: Buffer) => {
    stdout += decoder.write(bytes);
    if (Buffer.byteLength(stdout) > 4 * 1024 * 1024 + 16384) {
      stop(failure('OUTPUT_LIMIT', '原生控制输出超过预算。'));
      return;
    }
    for (;;) {
      const end = stdout.indexOf('\n');
      if (end < 0) return;
      const line = stdout.slice(0, end);
      stdout = stdout.slice(end + 1);
      try {
        const reply = JSON.parse(line) as ControlReply;
        if (reply.version !== VERSION || reply.snapshotHash !== snapshotHash)
          throw Error('原生场景响应版本不符。');
        if (
          reply.kind === 'closed' &&
          closing &&
          reply.sequence === last &&
          !pending
        )
          continue;
        const p = pending;
        if (
          !p ||
          reply.kind !== p.kind ||
          reply.sequence !== p.sequence ||
          reply.requestId !== p.requestId ||
          reply.width !== 960 ||
          reply.height !== 540 ||
          (reply.stateHash !== p.stateHash && !(p.kind==='rebase' && reply.status==='readmission-required' && reply.stateHash===stateHash))
        )
          throw Error('原生场景响应身份不符。');
        if(p.kind==='rebase' && (reply.targetStateHash!==p.stateHash || !['accepted','readmission-required'].includes(reply.status??'')))throw Error('无效源接续状态。');
        if(p.kind==='rebase' && reply.status==='readmission-required') {
          if(reply.selectionGeometry!==undefined || reply.selectionView!==undefined || reply.cost!==undefined || reply.observerCamera!==undefined)throw Error('重新准入响应包含旧画面。');
        } else if (p.kind === 'pick') {
          if (
            !validScenePickHit(reply.hit) ||
            reply.frameSequence !== frameSequence ||
            reply.selectionGeometry !== undefined ||
            reply.selectionView !== undefined ||
            reply.observerCamera !== undefined
          )
            throw Error('原生场景选择结果或画面版本无效。');
        } else {
          if ((p.kind === 'ready' || p.kind === 'rebase')
            ? !validSceneObserverCamera(reply.observerCamera)
            : reply.observerCamera !== undefined)
            throw Error('原生观察相机摘要无效。');
          if (
            !validSceneSelectionView(reply.selectionView) ||
            (p.geometry
              ? !validSceneSelectionGeometry(reply.selectionGeometry)
              : reply.selectionGeometry !== undefined)
          )
            throw Error('原生场景选择数据无效。');
          const costKeys =
            p.kind === 'ready'
              ? [
                  'projectionMs',
                  'validationMs',
                  'deviceMs',
                  'renderReadbackMs',
                  'selectionPrepareMs',
                ]
              : p.kind==='rebase' ? ['sourceDecodeMs','fixedValidationMs','stateInstallMs','renderReadbackMs','selectionPrepareMs'] : p.geometry
                ? ['renderReadbackMs', 'stateInstallMs', 'selectionPrepareMs']
                : ['renderReadbackMs'];
          if (
            !reply.cost ||
            typeof reply.cost !== 'object' ||
            Array.isArray(reply.cost) ||
            Object.keys(reply.cost).length !== costKeys.length ||
            costKeys.some(
              (k) => !Number.isFinite(reply.cost![k]) || reply.cost![k] < 0,
            )
          )
            throw Error('原生场景耗时响应无效。');
        }
        if(p.kind==='rebase' && reply.status==='accepted' && typeof reply.reusedFrame!=='boolean')throw Error('缺少帧复用状态。');
        if (p.kind === 'ready' || p.kind === 'rebase' && reply.status === 'accepted')
          observerCamera = reply.observerCamera!;
        clearTimeout(p.timer);
        pending = undefined;
        p.resolve(reply);
      } catch (e) {
        stop(failure('PROTOCOL', String(e)));
        return;
      }
    }
  });
  child.stderr.on('data', (b: Buffer) => {
    diagnosticBytes += b.length;
    if (stderr.length < 2048)
      stderr += b.toString('utf8').slice(0, 2048 - stderr.length);
    if (diagnosticBytes > 1024 * 1024)
      stop(failure('OUTPUT_LIMIT', '原生诊断输出超过预算。'));
  });
  child.on('error', (e) => stop(failure('FAILED', e.message)));
  child.stdin.on('error', (e) => {
    if (!closing) stop(failure('FAILED', e.message));
  });
  const abort = () => stop(failure('CANCELLED', '场景预览已取消。'));
  child.once('close', (code) => {
    exited = true;
    signal.removeEventListener('abort', abort);
    if (code !== 0 || !closing || pending)
      stop(failure('FAILED', '原生场景会话退出：' + stderr));
    settleClosed();
  });
  signal.addEventListener('abort', abort, { once: true });
  if (signal.aborted) abort();
  const image = async (
    requestId: string,
    reply: ControlReply,
  ): Promise<SceneRenderPreview> => {
    if (problem || signal.aborted)
      throw problem ?? failure('CANCELLED', '场景预览已取消。');
    await prepared.assertCurrent();
    const info = await stat(output);
    if (!info.isFile() || info.size > 4 * 1024 * 1024)
      throw failure('OUTPUT_LIMIT', '预览图片超过预算。');
    const png = await readFile(output);
    if (
      png.length !== info.size ||
      png.length < 24 ||
      !png
        .subarray(0, 8)
        .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
      png.readUInt32BE(16) !== 960 ||
      png.readUInt32BE(20) !== 540
    )
      throw failure('OUTPUT', '预览图片协议无效。');
    if (problem || signal.aborted)
      throw problem ?? failure('CANCELLED', '场景预览已取消。');
    return {
      kind: 'scene-render-preview',
      requestId,
      path: input.path,
      sourceHash,
      snapshotHash,
      stateHash: reply.stateHash,
      width: 960,
      height: 540,
      dataUrl: 'data:image/png;base64,' + png.toString('base64'),
      selectionView: reply.selectionView!,
      observerCamera,
      ...(reply.selectionGeometry
        ? { selectionGeometry: reply.selectionGeometry }
        : {}),
    };
  };
  try {
    const ready = await initialReply,
      initial = await image(input.requestId, ready);
    return {
      initial,
      cost: ready.cost,
      closed,
      failure: () => problem,
      async render(view: SceneViewControl) {
        if (busy || closing || exited || problem)
          throw (
            problem ?? failure('STATE', '视角请求无效、过期或已有请求执行中。')
          );
        if (!validSceneViewControl(view) || view.sequence <= last) {
          const error = failure('INPUT', '无效或过期的视角控制。');
          stop(error);
          await closed;
          throw error;
        }
        busy = true;
        try {
          await prepared.assertCurrent();
          const reply = expect('frame', view.sequence, view.requestId);
          void reply.catch(() => {});
          child.stdin.write(
            JSON.stringify({
              ...view,
              operation: 'view',
              version: VERSION,
              snapshotHash,
              stateHash,
            }) + '\n',
          );
          const result = await reply;
          last = view.sequence;
          frameSequence = view.sequence;
          return {
            image: await image(view.requestId, result),
            cost: result.cost,
          };
        } catch (e) {
          stop(e instanceof Error ? e : Error(String(e)));
          await closed;
          throw e;
        } finally {
          busy = false;
        }
      },
      async rebase(control:SceneSourceControl):Promise<{result:SceneSourceResult;cost?:Record<string,number>}> {
        if(busy || closing || exited || problem)throw problem ?? failure('STATE','场景会话不可接续新源。');
        if(!validSceneSourceControl(control) || control.sequence<=last || control.expectedSourceHash!==sourceHash) {
          const error=failure('INPUT','源接续请求无效或已过期。');stop(error);await closed;throw error;
        }
        busy=true;
        try {
          const started=performance.now();
          const next=await prepareSceneRenderSource({...input,expectedSourceHash:control.nextSourceHash},signal,false);
          await next.assertCurrent();
          const readmission=():SceneSourceResult=>({kind:'source-readmission',requestId:control.requestId,path:input.path,previousSourceHash:sourceHash,sourceHash:control.nextSourceHash});
          if(next.resourceIdentity!==prepared.resourceIdentity)return {result:readmission()};
          const targetHash=createHash('sha256').update(next.snapshot).digest('hex');
          await writeFile(join(input.outputDirectory,'state.json'),next.snapshot);
          if(signal.aborted || problem)throw problem??failure('CANCELLED','源接续已取消。');
          const preparationMs=performance.now()-started;
          const response=expect('rebase',control.sequence,control.requestId,targetHash,true);void response.catch(()=>{});
          child.stdin.write(JSON.stringify({version:VERSION,operation:'rebase',requestId:control.requestId,sequence:control.sequence,snapshotHash,stateHash:targetHash})+'\n');
          const reply=await response;last=control.sequence;
          await next.assertCurrent();
          if(reply.status==='readmission-required')return {result:readmission()};
          prepared=next;sourceHash=control.nextSourceHash;baselineHash=targetHash;stateHash=targetHash;frameSequence=last;
          return {result:{kind:'source-adopted',image:await image(control.requestId,reply),reusedFrame:reply.reusedFrame!},cost:{...reply.cost,preparationMs}};
        } catch(e){stop(e instanceof Error?e:Error(String(e)));await closed;throw e;}
        finally {busy=false;}
      },
      async transform(control: SceneTransformControl) {
        if (busy || closing || exited || problem)
          throw problem ?? failure('STATE', '场景会话正在执行请求。');
        if (!validSceneTransformControl(control) || control.sequence <= last) {
          const error = failure('INPUT', '无效或过期的变换控制。');
          stop(error);
          await closed;
          throw error;
        }
        busy = true;
        try {
          await prepared.assertCurrent();
          const started = performance.now();
          const snapshot = prepared.transform(control.edit);
          const targetHash = createHash('sha256')
            .update(snapshot)
            .digest('hex');
          if (targetHash !== baselineHash)
            await writeFile(
              join(input.outputDirectory, 'state.json'),
              snapshot,
            );
          await prepared.assertCurrent();
          if (signal.aborted || problem)
            throw problem ?? failure('CANCELLED', '变换预览已取消。');
          const preparationMs = performance.now() - started;
          const response = expect(
            'frame',
            control.sequence,
            control.requestId,
            targetHash,
            true,
          );
          void response.catch(() => {});
          child.stdin.write(
            JSON.stringify({
              version: VERSION,
              operation: 'state',
              requestId: control.requestId,
              sequence: control.sequence,
              snapshotHash,
              stateHash: targetHash,
            }) + '\n',
          );
          const reply = await response;
          last = control.sequence;
          frameSequence = last;
          stateHash = targetHash;
          return {
            image: await image(control.requestId, reply),
            cost: { ...reply.cost, preparationMs },
          };
        } catch (e) {
          stop(e instanceof Error ? e : Error(String(e)));
          await closed;
          throw e;
        } finally {
          busy = false;
        }
      },
      async pick(control: ScenePickControl): Promise<ScenePickResult> {
        if (busy || closing || exited || problem)
          throw problem ?? failure('STATE', '场景会话不可接收查询。');
        if (
          !validScenePickControl(control) ||
          control.sequence <= last ||
          control.frameSequence !== frameSequence
        ) {
          const error = failure('INPUT', '选择请求无效或画面已过期。');
          stop(error);
          await closed;
          throw error;
        }
        busy = true;
        try {
          await prepared.assertCurrent();
          const response = expect('pick', control.sequence, control.requestId);
          void response.catch(() => {});
          child.stdin.write(
            JSON.stringify({
              ...control,
              operation: 'pick',
              version: VERSION,
              snapshotHash,
              stateHash,
            }) + '\n',
          );
          const reply = await response;
          last = control.sequence;
          await prepared.assertCurrent();
          if (problem || signal.aborted)
            throw problem ?? failure('CANCELLED', '场景选择已取消。');
          return {
            ...reply.hit!,
            requestId: control.requestId,
            path: input.path,
            sourceHash,
            snapshotHash,
            stateHash,
            frameSequence,
          };
        } catch (e) {
          stop(e instanceof Error ? e : Error(String(e)));
          await closed;
          throw e;
        } finally {
          busy = false;
        }
      },
      async close() {
        if (!closing && !exited) {
          if (busy) stop(failure('CANCELLED', '场景预览已取消。'));
          else {
            closing = true;
            child.stdin.end();
          }
        }
        const force = setTimeout(() => child.kill(), 2000);
        try {
          await closed;
        } finally {
          clearTimeout(force);
        }
      },
    };
  } catch (e) {
    stop(e instanceof Error ? e : Error(String(e)));
    await closed;
    throw e;
  }
}
