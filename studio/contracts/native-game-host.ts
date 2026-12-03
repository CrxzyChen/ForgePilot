import { validMediaState, type MediaState } from './media-control.ts';
import { validAudioInputState, type AudioInputState } from './audio-input-control.ts';
import { validWindowResult, type WindowResult } from './window-control.ts';
import { decodeUtf8Fatal } from './utf8.ts';
import { ProjectError } from './project.ts';
import { isRenderQuality, type RenderQuality } from './render-quality.ts';

export const NATIVE_GAME_HOST = 'native-game-host/1';
export type NativeGameOperation =
  | 'media'
  | 'audio-input'
  | 'window'
  | 'read-state'
  | 'pause'
  | 'resume'
  | 'step'
  | 'close';
export type NativeGameState = {
  media?: MediaState;
  audioInput?: AudioInputState;
  window?: WindowResult;
  renderQuality?: RenderQuality;
  tick: number;
  paused: boolean;
  overloaded: boolean;
  failed: boolean;
  inFlight: boolean;
  queuedDeliveries: number;
  pendingInputs: number;
  cancelled: boolean;
  ended: boolean;
};
export type NativeGameTerminal = {
  media?: MediaState;
  audioInput?: AudioInputState;
  tick: number;
  workerReleased: true;
  audioReleased: true;
  rendererReleased: true;
  windowReleased: true;
};
export type NativeGameReply = {
  protocol: typeof NATIVE_GAME_HOST;
  owner: string;
  sequence: number;
  status: 'READY' | 'STATE' | 'REJECTED' | 'CLOSED' | 'FAILED';
  state: NativeGameState | NativeGameTerminal | null;
  error: string | null;
};
const fail = (): never => {
  throw new ProjectError(
    'NATIVE_GAME_HOST_PROTOCOL',
    'Invalid native game host response.',
  );
};
const uint = (v: unknown): v is number =>
  Number.isSafeInteger(v) && Number(v) >= 0;
export function decodeNativeGameReply(
  bytes: Uint8Array,
  owner: string,
): NativeGameReply {
  if (bytes.byteLength > 8192) return fail();
  let r: Record<string, unknown>;
  try {
    r = JSON.parse(
      decodeUtf8Fatal(bytes),
    ) as Record<string, unknown>;
  } catch {
    return fail();
  }
  if (
    !r ||
    typeof r !== 'object' ||
    Array.isArray(r) ||
    Object.keys(r).sort().join(',') !==
      'error,owner,protocol,sequence,state,status' ||
    r.protocol !== NATIVE_GAME_HOST ||
    r.owner !== owner ||
    !uint(r.sequence) ||
    !['READY', 'STATE', 'REJECTED', 'CLOSED', 'FAILED'].includes(
      r.status as string,
    ) ||
    (r.error !== null && (typeof r.error !== 'string' || r.error.length > 512))
  )
    return fail();
  if (
    (r.status === 'REJECTED' || r.status === 'FAILED') !==
    (typeof r.error === 'string')
  )
    return fail();
  if (r.status === 'FAILED' && r.state === null)
    return r as unknown as NativeGameReply;
  const state = r.state as Record<string, unknown>;
  if (
    !state ||
    typeof state !== 'object' ||
    Array.isArray(state) ||
    !uint(state.tick)
  )
    return fail();
  if (r.status === 'CLOSED' || r.status === 'FAILED') {
    if (
      ('audioInput' in state && (!validAudioInputState(state.audioInput) || (r.status === 'CLOSED' && state.audioInput.active))) ||
      ('media' in state && (!validMediaState(state.media) || (r.status==='CLOSED' && (state.media.active || (state.media.gpu.ready && state.media.gpu.live))))) ||
      Object.keys(state).filter(k=>k!=='audioInput'&&k!=='media').sort().join(',') !==
        'audioReleased,rendererReleased,tick,windowReleased,workerReleased' ||
      ![
        'workerReleased',
        'audioReleased',
        'rendererReleased',
        'windowReleased',
      ].every((k) => state[k] === true)
    )
      return fail();
  } else {
    if (
      ('audioInput' in state && !validAudioInputState(state.audioInput)) ||
      ('media' in state && !validMediaState(state.media)) ||
      ('window' in state && !validWindowResult(state.window)) ||
      state.version !== 'player-host-dispatch/1' ||
      (state.renderQuality !== undefined && !isRenderQuality(state.renderQuality)) ||
      ![
        'paused',
        'overloaded',
        'failed',
        'inFlight',
        'cancelled',
        'ended',
      ].every((k) => typeof state[k] === 'boolean') ||
      !uint(state.queuedDeliveries) ||
      state.queuedDeliveries > 8 ||
      !uint(state.pendingInputs) ||
      state.pendingInputs > 256
    )
      return fail();
  }
  return r as unknown as NativeGameReply;
}
