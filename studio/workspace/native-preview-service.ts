import { validPreviewStaging } from './player-staging-budget.ts';
import { validateSourceHandoff, type SourceHandoff } from '../contracts/source-handoff.ts';
import { verifySourceHandoff } from './source-handoff.ts';
import type { MediaRequest, MediaState } from '../contracts/media-control.ts';
import type { AudioInputRequest, AudioInputState } from '../contracts/audio-input-control.ts';
import type { WindowRequest, WindowResult } from '../contracts/window-control.ts';
import { nativePreviewObservationArgs, type NativePreviewObservation } from './native-preview-observation.ts';
import { nativePreviewTrace, type NativePreviewTrace } from './native-preview-trace.ts';
import { prepareNativeTextures, type TexturePreparation } from './native-texture-preparation.ts';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { createScratch, scratchDirectory } from './workspace-storage.mjs';
import { basename, dirname, join, resolve } from 'node:path';
import { ProjectError } from '../contracts/project.ts';
import {copyNativePreviewDiagnostics} from '../contracts/native-preview-diagnostics.ts';
import { isRenderQuality, type RenderQuality } from '../contracts/render-quality.ts';
import {
  NATIVE_GAME_HOST,
  type NativeGameOperation,
} from '../contracts/native-game-host.ts';
import {
  NATIVE_PREVIEW_COMMANDS,
  type NativePreviewStatus,
} from '../contracts/native-preview.ts';
import { NativeGameHostClient } from '../runtime-host/adapters/native-game-host-client.ts';

let retiredWorkspace: Promise<void> = Promise.resolve();

type Options = { cameraConsentMs?:number; mediaRoot?:string; microphoneConsentMs?: number; windowCount?: number; projectRoot: string; executable: string; uiFontPath?: string; observation?: NativePreviewObservation };
type Prepared = {
  projectRevision: string;
  copiedFiles: number;
  copiedBytes: number;
  supplementalBytes: number;
  catalogSourceBytes?: number;
};
type Session = {
  status: NativePreviewStatus;
  scratch: string;
  cancel: boolean;
  worker?: Worker;
  texturePreparation?: { controller: AbortController; done: Promise<TexturePreparation> };
  child?: ChildProcessWithoutNullStreams;
  client?: NativeGameHostClient;
  trace?: NativePreviewTrace;
  retired: Promise<void>;
  retire: () => void;
  retiring?: Promise<void>;
  stopping?: Promise<void>;
};
const workerEntry = import.meta.url.endsWith('.ts')
  ? new URL('./player-diagnostic-worker.ts', import.meta.url)
  : new URL('../player-diagnostic-worker/worker.js', import.meta.url);
const failure = (code: string) =>
  new ProjectError(code, '原生游戏预览操作失败。');
export function validatePreviewArguments(command: string, args: Record<string, unknown>) {
  const launch = command === 'player.preview.start' || command === 'player.preview.restart';
  if (args.source !== undefined) validateSourceHandoff(args.source);
  if (Object.keys(args).some((k) => !launch || (k !== 'scene' && k !== 'quality' && k !== 'source')) ||
      ('quality' in args && !isRenderQuality(args.quality)) ||
      (args.scene !== undefined && (typeof args.scene !== 'string' || args.scene.length > 240))) {
    throw failure('NATIVE_PREVIEW_ARGUMENT');
  }
}
const idle = (): NativePreviewStatus => ({
  version: 'native-preview/1',
  owner: null,
  status: 'idle',
  tick: 0,
  scene: null,
  projectRevision: null,
  requestedQuality: null,
  renderQuality: null,
  error: null,
  forced: false,
  overloadObserved: false,
  processRetired: true,
  terminal: null,
});

/** Owns one ordinary native game process; content preparation runs outside the UI thread. */
export class NativePreviewService {
  readonly #options: Options;
  #session?: Session;
  #disposed = false;
  constructor(options: Options) {
    if (options.windowCount !== undefined && (!Number.isInteger(options.windowCount) || options.windowCount < 1 || options.windowCount > 8)) throw failure('WINDOW_COUNT_ARGUMENT');
    if(options.microphoneConsentMs!==undefined&&(!Number.isInteger(options.microphoneConsentMs)||options.microphoneConsentMs<1||options.microphoneConsentMs>2000))throw failure('AUDIO_INPUT_CONSENT_ARGUMENT');
    if(options.cameraConsentMs!==undefined&&(!Number.isInteger(options.cameraConsentMs)||options.cameraConsentMs<1||options.cameraConsentMs>2000))throw failure('CAMERA_CONSENT_ARGUMENT');
    this.#options = { ...options };
  }
  async media(request:MediaRequest):Promise<MediaState>{const client=this.#session?.client;if(!client||this.#disposed)throw failure('NATIVE_PREVIEW_NOT_RUNNING');const reply=await client.media(request);const state=reply.state as import('../contracts/native-game-host.ts').NativeGameState;if(!state.media)throw failure('MEDIA_HOST_RESPONSE');return state.media;}
  async audioInput(request: AudioInputRequest): Promise<AudioInputState> {
    const client=this.#session?.client;
    if(!client||this.#disposed)throw failure('NATIVE_PREVIEW_NOT_RUNNING');
    const reply=await client.audioInput(request);
    const state=reply.state as import('../contracts/native-game-host.ts').NativeGameState;
    if(!state.audioInput)throw failure('AUDIO_INPUT_HOST_RESPONSE');return state.audioInput;
  }
  async window(request: WindowRequest): Promise<WindowResult> {
    const client=this.#session?.client;
    if (!client || this.#disposed) throw failure('NATIVE_PREVIEW_NOT_RUNNING');
    const reply=await client.request('window',request);
    const state=reply.state as import('../contracts/native-game-host.ts').NativeGameState;
    if (!state.window) throw failure('WINDOW_CONTROL_RESPONSE');
    return state.window;
  }
  snapshot(): NativePreviewStatus {
    return structuredClone(this.#session?.status ?? idle());
  }
  async execute(
    command: string,
    args: Record<string, unknown>,
  ): Promise<NativePreviewStatus> {
    if (!(NATIVE_PREVIEW_COMMANDS as readonly string[]).includes(command))
      throw failure('NATIVE_PREVIEW_COMMAND');
    const action = command.slice('player.preview.'.length);
    validatePreviewArguments(command, args);
    if (this.#disposed) throw failure('NATIVE_PREVIEW_DISPOSED');
    if (action === 'start' || action === 'restart') verifySourceHandoff(this.#options.projectRoot, args.source);
    if (action === 'stop') {
      if (this.#session) await this.#stop(this.#session);
      return this.snapshot();
    }
    if (action === 'restart') {
      const quality = (args.quality as RenderQuality | undefined) ?? this.#session?.status.requestedQuality ?? 'high';
      if (this.#session) await this.#stop(this.#session);
      return this.#start(args.scene as string | undefined, quality, args.source as SourceHandoff | undefined);
    }
    if (action === 'start')
      return this.#start(args.scene as string | undefined, (args.quality as RenderQuality | undefined) ?? 'high', args.source as SourceHandoff | undefined);
    const session = this.#session;
    if (action === 'status') {
      if (
        session?.client &&
        !session.client.busy &&
        !session.client.closed &&
        ['running', 'paused'].includes(session.status.status)
      ) {
        try {
          await session.client.request('read-state');
          this.#update(session);
        } catch (reason) {
          if (
            !session.client.closed ||
            !session.client.terminal ||
            session.client.terminalError
          ) {
            session.status.error =
              reason instanceof ProjectError
                ? reason.code
                : 'NATIVE_PREVIEW_CONTROL';
            session.status.status = 'failed';
            if (session.status.error === 'NATIVE_GAME_HOST_QUALITY_CHANGED') {
              session.child?.stdin.end();
              void this.#stop(session).catch(() => {});
            }
          }
        }
      }
      return this.snapshot();
    }
    if (
      !session?.client ||
      !['running', 'paused'].includes(session.status.status)
    )
      throw failure('NATIVE_PREVIEW_NOT_RUNNING');
    await session.client.request(action as NativeGameOperation);
    this.#update(session);
    return this.snapshot();
  }
  async dispose() {
    this.#disposed = true;
    const retirement = this.#session
      ? this.#stop(this.#session)
      : Promise.resolve();
    const previous = retiredWorkspace;
    // A new workspace may prepare only after the disposed owner's process retires.
    retiredWorkspace = Promise.allSettled([previous, retirement]).then(
      () => {},
    );
    await retirement;
  }
  #update(session: Session) {
    if (
      session !== this.#session ||
      session.cancel ||
      session.status.processRetired
    )
      return;
    if (session.client?.closed) return;
    const state = session.client?.lastState;
    if (!state) return;
    session.status.tick = state.tick;
    session.status.status = state.failed
      ? 'failed'
      : state.paused
        ? 'paused'
        : 'running';
    session.status.overloadObserved ||= state.overloaded;
    if (!state.failed && !state.overloaded && session.status.error === 'NATIVE_GAME_HOST_OVERLOAD') session.status.error = null;
    if (state.failed || state.overloaded)
      session.status.error = state.failed
        ? 'NATIVE_GAME_HOST_SESSION_FAILED'
        : 'NATIVE_GAME_HOST_OVERLOAD';
    // A failed VM cannot continue. Retire its native resources through the same
    // acknowledged close path; preserve the failure and any forced-close flag.
    if (state.failed) void this.#stop(session).catch(() => {});
  }
  async #start(scene: string | undefined, quality: RenderQuality, source?: SourceHandoff) {
    if (this.#session && !this.#session.status.processRetired)
      throw failure('NATIVE_PREVIEW_BUSY');
    let retire!: () => void;
    const session: Session = {
      status: {
        ...idle(),
        owner: `preview:${randomUUID()}`,
        status: 'preparing',
        scene: scene ?? null,
        requestedQuality: quality,
        processRetired: false,
      },
      scratch: createScratch('preview', 'aigame-native-preview-'),
      cancel: false,
      retired: new Promise((r) => {
        retire = r;
      }),
      retire: () => retire(),
    };
    this.#session = session;
    try {
      await retiredWorkspace;
      if (session.cancel || this.#disposed)
        throw failure('NATIVE_PREVIEW_CANCELLED');
      const prepared = await this.#prepare(session, scene, source);
      session.status.projectRevision = prepared.projectRevision;
      if (session.cancel || this.#disposed)
        throw failure('NATIVE_PREVIEW_CANCELLED');
      const controller = new AbortController();
      const done = prepareNativeTextures(this.#options.executable, join(session.scratch, 'player.json'), controller.signal);
      session.texturePreparation = { controller, done };
      try { await done; } finally { session.texturePreparation = undefined; }
      if (session.cancel || this.#disposed) throw failure('NATIVE_PREVIEW_CANCELLED');
      session.trace = nativePreviewTrace(this.#options.observation, session.status.owner!);
      const child = spawn(
        this.#options.executable,
        [
          '--package',
          join(session.scratch, 'player.json'),
          ...(this.#options.cameraConsentMs ? ['--allow-camera-ms',String(this.#options.cameraConsentMs)] : []),
          ...(this.#options.mediaRoot ? ['--media-root',resolve(this.#options.mediaRoot)] : []),
          ...(this.#options.microphoneConsentMs ? ['--allow-microphone-ms',String(this.#options.microphoneConsentMs)] : []),
          ...(this.#options.windowCount ? ['--window-count', String(this.#options.windowCount)] : []),
          '--native-host-stdio',
          NATIVE_GAME_HOST,
          '--native-host-owner',
          session.status.owner!,
          '--render-quality', quality,
          ...nativePreviewObservationArgs(this.#options.observation, session.status.owner!),
          '--save-root',
          join(
            resolve(this.#options.projectRoot),
            '.aigame',
            'local',
            'native-preview-saves',
          ),
        ],
        {
          cwd: session.scratch,
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe'],
        },
      );
      session.child = child;
      child.stderr.on('data', (chunk: Buffer) => session.trace?.write(chunk));
      child.once('error', () => {
        session.status.error = 'NATIVE_PREVIEW_PROCESS';
      });
      child.once('close', (code, signal) => {
        session.status.terminal = session.client?.terminal ?? null;
        session.status.error ??= session.client?.terminalError ?? null;
        const clean =
          code === 0 &&
          signal === null &&
          !session.status.forced &&
          session.status.terminal !== null &&
          !session.status.error;
        if (!clean) session.status.error ??= 'NATIVE_PREVIEW_EXIT_UNPROVEN';
        session.status.status = clean ? 'stopped' : 'failed';
        session.client?.detach();
        void this.#retire(session);
      });
      session.client = new NativeGameHostClient(child, session.status.owner!);
      const ready = await session.client.ready;
      if (ready.renderQuality !== quality) throw failure('NATIVE_PREVIEW_QUALITY_MISMATCH');
      session.status.renderQuality = ready.renderQuality;
      if (session.cancel || this.#disposed)
        throw failure('NATIVE_PREVIEW_CANCELLED');
      this.#update(session);
      return this.snapshot();
    } catch (reason) {
      const cancelled =
        session.cancel &&
        reason instanceof ProjectError &&
        reason.code === 'NATIVE_PREVIEW_CANCELLED';
      if (!cancelled)
        session.status.error ??=
          reason instanceof ProjectError
            ? reason.code
            : 'NATIVE_PREVIEW_PREPARE';
      if (!session.child) {
        session.status.status = session.status.error ? 'failed' : 'stopped';
        await this.#retire(session);
      } else await this.#stop(session).catch(() => {});
      throw reason;
    }
  }
  #prepare(session: Session, scene?: string, source?: SourceHandoff): Promise<Prepared> {
    return new Promise((accept, reject) => {
      let result: Prepared | undefined, problem: Error | undefined;
      const worker = new Worker(workerEntry, {
        workerData: {
          root: this.#options.projectRoot,
          scratch: session.scratch,
          executable: this.#options.executable,
          uiFontPath: this.#options.uiFontPath,
          purpose: 'preview',
          source,
          scene,
        },
      });
      session.worker = worker;
      const timer = setTimeout(() => {
        problem = failure('NATIVE_PREVIEW_PREPARE_TIMEOUT');
        void worker.terminate();
      }, 60000);
      worker.on('message', (v: Prepared & { error?: { code: string; diagnostics?:unknown; projectRevision?:unknown } }) => {
        if (v.error) {
          problem = failure(v.error.code);
          if(typeof v.error.projectRevision==='string'&&/^[a-f0-9]{64}$/u.test(v.error.projectRevision))session.status.projectRevision=v.error.projectRevision;
          if(v.error.diagnostics!==undefined)try{session.status.diagnostics=copyNativePreviewDiagnostics(v.error.diagnostics);}catch{problem=failure('NATIVE_PREVIEW_PREPARE_PROTOCOL');}
        }
        else if (
          result ||
          !/^[a-f0-9]{64}$/u.test(v.projectRevision) ||
          !Number.isSafeInteger(v.copiedFiles) ||
          v.copiedFiles < 0 ||
          v.copiedFiles > 4096 ||
          !validPreviewStaging(v.copiedBytes, v.supplementalBytes, v.catalogSourceBytes)
        )
          problem = failure('NATIVE_PREVIEW_PREPARE_PROTOCOL');
        else result = v;
      });
      worker.once('error', (reason) => {
        problem = reason;
      });
      worker.once('exit', (code) => {
        clearTimeout(timer);
        session.worker = undefined;
        if (session.cancel) reject(failure('NATIVE_PREVIEW_CANCELLED'));
        else if (problem) reject(problem);
        else if (code !== 0 || !result)
          reject(failure('NATIVE_PREVIEW_PREPARE_EXIT'));
        else accept(result);
      });
    });
  }
  #retire(session: Session): Promise<void> {
    session.retiring ??= (async () => {
      try { await session.trace?.finish(); }
      catch { session.status.error ??= 'NATIVE_PREVIEW_TRACE_FINALIZATION'; }
      const directory = resolve(session.scratch);
      if (
        dirname(directory) !== resolve(scratchDirectory('preview')) ||
        !basename(directory).startsWith('aigame-native-preview-')
      )
        session.status.error = 'NATIVE_PREVIEW_SCRATCH_OWNER';
      else
        try {
          await rm(directory, { recursive: true, force: true });
        } catch {
          session.status.error ??= 'NATIVE_PREVIEW_SCRATCH_CLEANUP';
        }
      if (session.status.error) session.status.status = 'failed';
      session.status.processRetired = true;
      session.retire();
    })();
    return session.retiring;
  }
  #stop(session: Session): Promise<void> {
    if (session.status.processRetired) return Promise.resolve();
    session.stopping ??= (async () => {
      session.cancel = true;
      session.status.status = 'stopping';
      if (session.texturePreparation) {
        session.texturePreparation.controller.abort();
        await session.retired;
        return;
      }
      if (session.worker) {
        await session.worker.terminate();
        await session.retired;
        return;
      }
      try {
        if (session.client && !session.client.closed) {
          await session.client.waitForIdle();
          if (!session.client.closed) await session.client.request('close');
        }
      } catch (reason) {
        session.status.error ??=
          reason instanceof ProjectError ? reason.code : 'NATIVE_PREVIEW_CLOSE';
      }
      if (
        session.child &&
        session.child.exitCode === null &&
        session.child.signalCode === null
      ) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const exited = await Promise.race([
          session.retired.then(() => true),
          new Promise<false>((r) => {
            timer = setTimeout(() => r(false), 5000);
          }),
        ]);
        clearTimeout(timer);
        if (!exited) {
          session.status.forced = true;
          session.status.error ??= 'NATIVE_PREVIEW_CLOSE_TIMEOUT';
          session.child.kill();
          await session.retired;
        }
      } else await session.retired;
      if (session.status.forced) throw failure('NATIVE_PREVIEW_FORCED_CLOSE');
    })();
    return session.stopping;
  }
}
