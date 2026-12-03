import type { RuntimeRenderSnapshot } from '../../contracts/runtime-session-protocol.ts';
import type { NativeObservedRenderSnapshot } from '../../contracts/native-commit-ledger.ts';
import { viewportWorkerPicture } from './viewport-worker-observation.ts';

type Frame = { ordinal: number; drawId: string; tick: number; committedThrough: number;
  cutId: number; drawStartMs: number; drawEndMs: number; reusedPixels: boolean };
type Owner = { session: string; revision: string; generation: number };
type Geometry = { width: number; height: number; devicePixelRatio: number };
const active = new WeakMap<HTMLCanvasElement, ViewportDrawObservation>();
const safe = (n: number) => Number.isSafeInteger(n) && n >= 0;
/** Explicit renderer observer. These are draw callbacks, never OS presents. */
class ViewportDrawObservation {
  readonly #canvas: HTMLCanvasElement;
  readonly #limit: number;
  readonly #id = crypto.randomUUID();
  readonly #frames: Frame[] = [];
  #owner: Owner | undefined;
  #attempts = 0;
  #pending = 0;
  #failedDraws = 0;
  #status: 'COLLECTING' | 'CAPTURED' | 'STOPPED' | 'INVALID' = 'COLLECTING';
  #failure: string | undefined;
  readonly #geometry: Geometry | undefined;
  #geometryChecks = 0;
  constructor(canvas: HTMLCanvasElement, limit: number, geometry?: Geometry) {
    this.#canvas = canvas; this.#limit = limit; this.#geometry = geometry ? { ...geometry } : undefined;
  }
  #detach() { if (active.get(this.#canvas) === this) active.delete(this.#canvas); }
  #invalid(reason: string) { this.#failure ??= reason; this.#status = 'INVALID'; this.#detach(); }
  #checkGeometry() {
    const expected = this.#geometry;
    if (!expected) return true;
    this.#geometryChecks++;
    try {
      const canvas = this.#canvas, view = canvas.ownerDocument.defaultView;
      const rect = canvas.getBoundingClientRect();
      const worker = canvas.dataset.renderWorker === 'true';
      const gl = worker ? null : canvas.getContext('webgl2');
      const context = worker ? viewportWorkerPicture(canvas)?.context : gl && {
        lost: gl.isContextLost(), width: gl.drawingBufferWidth, height: gl.drawingBufferHeight,
      };
      if (canvas.isConnected && view && view.devicePixelRatio === expected.devicePixelRatio &&
          canvas.width === expected.width && canvas.height === expected.height &&
          rect.width * view.devicePixelRatio === expected.width && rect.height * view.devicePixelRatio === expected.height &&
          rect.x >= 0 && rect.y >= 0 && rect.right <= view.innerWidth && rect.bottom <= view.innerHeight &&
          context && !context.lost && context.width === expected.width && context.height === expected.height) return true;
    } catch { /* An unavailable context/layout invalidates observation, not ordinary drawing. */ }
    this.#invalid('DRAW_GEOMETRY_MISMATCH');
    return false;
  }
  stop() { if (this.#status === 'COLLECTING') this.#status = 'STOPPED'; this.#detach(); }
  report() {
    return { version: 'studio-viewport-draw-observation/1', status: this.#status,
      owner: this.#owner ? { ...this.#owner } : undefined, targetFrames: this.#limit,
      attempts: this.#attempts, pending: this.#pending, failedDraws: this.#failedDraws,
      failure: this.#failure, frames: this.#frames.map(row => ({ ...row })),
      ...(this.#geometry ? { geometry: { ...this.#geometry, checks: this.#geometryChecks } } : {}),
      qualification: 'NOT_RUN' as const };
  }
  begin(candidate: RuntimeRenderSnapshot) {
    if (this.#status !== 'COLLECTING') return undefined;
    if (++this.#attempts > 43200) { this.#invalid('DRAW_ATTEMPT_CAPACITY'); return undefined; }
    const cut = (candidate as NativeObservedRenderSnapshot).commitObservation;
    const prior = this.#frames.at(-1);
    if (!cut || cut.version !== 'studio-commit-observation/1' || cut.status !== 'OPEN' ||
        !safe(cut.cutId) || !safe(cut.committedThrough) || !safe(candidate.tick) ||
        !safe(candidate.generation) || candidate.generation < 1 || typeof cut.revision !== 'string' || !cut.revision ||
        typeof cut.session !== 'string' || !cut.session.startsWith('session:') || cut.session !== candidate.sessionId ||
        candidate.tick > cut.committedThrough ||
        (prior && (cut.cutId < prior.cutId || cut.committedThrough < prior.committedThrough))) {
      this.#invalid('INVALID_COMMIT_CUT'); return undefined;
    }
    const owner = { session: cut.session, revision: cut.revision, generation: candidate.generation };
    if (this.#owner && (owner.session !== this.#owner.session || owner.revision !== this.#owner.revision || owner.generation !== this.#owner.generation)) {
      this.#invalid('DRAW_OWNER_CHANGED'); return undefined;
    }
    this.#owner ??= owner;
    if (!this.#checkGeometry()) return undefined;
    const started = performance.now();
    let settled = false;
    const settle = () => { if (settled || this.#status !== 'COLLECTING') return false; settled = true; return true; };
    return {
      success: (drawn: RuntimeRenderSnapshot, reusedPixels = false) => {
        if (!settle()) return;
        if (!this.#checkGeometry()) return;
        if (drawn.sessionId !== owner.session || drawn.generation !== owner.generation ||
            (drawn as NativeObservedRenderSnapshot).commitObservation?.revision !== owner.revision || !safe(drawn.tick) ||
            drawn.tick > cut.committedThrough || (prior && drawn.tick < prior.tick)) {
          this.#invalid('INVALID_DRAWN_IDENTITY'); return;
        }
        const ordinal = this.#frames.length + 1;
        this.#frames.push({ ordinal, drawId: `${this.#id}:${ordinal}`, tick: drawn.tick,
          committedThrough: cut.committedThrough, cutId: cut.cutId,
          drawStartMs: started, drawEndMs: performance.now(), reusedPixels });
        if (ordinal === this.#limit) { this.#status = 'CAPTURED'; this.#detach(); }
      },
      pending: () => { if (settle()) this.#pending++; },
      failed: () => { if (settle()) { this.#failedDraws++; this.#invalid('DRAW_FAILED'); } },
    };
  }
}
export function observeViewportDraws(canvas: HTMLCanvasElement, frames = 4200, geometry?: Geometry) {
  if (!Number.isSafeInteger(frames) || frames < 1 || frames > 4200) throw Error('DRAW_OBSERVATION_LIMIT');
  if (geometry && (!Number.isSafeInteger(geometry.width) || geometry.width < 1 ||
      !Number.isSafeInteger(geometry.height) || geometry.height < 1 ||
      !Number.isFinite(geometry.devicePixelRatio) || geometry.devicePixelRatio <= 0)) throw Error('DRAW_OBSERVATION_GEOMETRY');
  if (active.has(canvas)) throw Error('DRAW_OBSERVATION_BUSY');
  const observer = new ViewportDrawObservation(canvas, frames, geometry); active.set(canvas, observer);
  return { stop: () => observer.stop(), report: () => observer.report() };
}
export function beginViewportDrawObservation(canvas: HTMLCanvasElement, snapshot: RuntimeRenderSnapshot) {
  return active.get(canvas)?.begin(snapshot);
}
export function retireViewportDrawObservation(canvas: HTMLCanvasElement) { active.get(canvas)?.stop(); }
