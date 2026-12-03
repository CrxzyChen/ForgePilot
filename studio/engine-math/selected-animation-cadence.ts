/** Disposable presentation decisions; this never advances authoritative clocks. */
export type SelectedActorInput = {
  actor: string;
  revision: string;
  distance: number;
  /** Admitted clock multiplier; omitted only by unit-rate internal callers. */
  playbackRate?: number;
  playing: boolean;
  tick: number;
};
export type SelectedActorDecision = Readonly<{
  refresh: boolean;
  cadence: 1 | 2 | 4;
  sampledTick: number;
}>;
type Row = {
  revision: string;
  cadence: 1 | 2 | 4;
  poseFrame: number;
  sampledTick: number;
  clockTick: number;
  playing: boolean;
};
export function selectedPoseCadence(distance: number): 1 | 2 | 4 {
  if (!Number.isFinite(distance) || distance < 0)
    throw Error('NATIVE_ANIMATION_LOD_DISTANCE_INVALID');
  return distance < 15 ? 1 : distance < 30 ? 2 : 4;
}
export function selectedPlaybackPoseCadence(distance: number, playbackRate = 1): 1 | 2 | 4 {
  const budget = selectedPoseCadence(distance);
  if (!Number.isFinite(playbackRate) || playbackRate < 0 || playbackRate > 16)
    throw Error('NATIVE_ANIMATION_CADENCE_RATE_INVALID');
  const rate = Math.max(1, playbackRate);
  // Distance LOD must not multiply the temporal gap of accelerated playback.
  return 4 * rate <= budget ? 4 : 2 * rate <= budget ? 2 : 1;
}
export class SelectedAnimationCadence {
  private rows = new Map<string, Row>();
  private pending:
    | {
        frame: number;
        rows: Map<string, Row>;
        decisions: Map<string, SelectedActorDecision>;
      }
    | undefined;
  private lastFrame = -1;
  private work = {
    presentedFrames: 0,
    actorsConsidered: 0,
    actorRefreshes: 0,
    heldPoses: 0,
    lastFrameActors: 0,
    lastFrameRefreshes: 0,
  };
  /** The caller has proved that every input is unchanged since the last frame. */
  canHold(frame: number): boolean {
    if (!Number.isSafeInteger(frame) || frame < 0 || frame <= this.lastFrame)
      throw Error('NATIVE_ANIMATION_PRESENTATION_ORDER_INVALID');
    if (this.pending || !this.rows.size) return false;
    for (const row of this.rows.values())
      if (row.playing && row.clockTick !== row.sampledTick &&
          frame - row.poseFrame >= row.cadence) return false;
    return true;
  }
  /** Same committed state/counters as begin+commit when no actor needs refresh. */
  hold(frame: number): void {
    if (!this.canHold(frame)) throw Error('NATIVE_ANIMATION_HOLD_INVALID');
    this.lastFrame = frame;
    this.work.presentedFrames++;
    this.work.actorsConsidered += this.rows.size;
    this.work.heldPoses += this.rows.size;
    this.work.lastFrameActors = this.rows.size;
    this.work.lastFrameRefreshes = 0;
  }
  begin(
    frame: number,
    inputs: readonly SelectedActorInput[],
  ): ReadonlyMap<string, SelectedActorDecision> {
    // A failed replacement must not leave an older candidate committable.
    this.pending = undefined;
    if (!Number.isSafeInteger(frame) || frame < 0 || frame <= this.lastFrame)
      throw Error('NATIVE_ANIMATION_PRESENTATION_ORDER_INVALID');
    if (inputs.length > 4096)
      throw Error('NATIVE_ANIMATION_ACTOR_BUDGET_EXCEEDED');
    const rows = new Map<string, Row>(),
      decisions = new Map<string, SelectedActorDecision>();
    for (const input of inputs) {
      if (
        typeof input.actor !== 'string' ||
        !/^animation-instance:[a-z0-9][a-z0-9_./-]*$/u.test(input.actor) ||
        input.actor.length > 160 ||
        typeof input.revision !== 'string' ||
        !input.revision ||
        input.revision.length > 32768 ||
        typeof input.playing !== 'boolean' ||
        !Number.isSafeInteger(input.tick) ||
        input.tick < 0 ||
        rows.has(input.actor)
      )
        throw Error('NATIVE_ANIMATION_CADENCE_INPUT_INVALID');
      const cadence = selectedPlaybackPoseCadence(input.distance, input.playbackRate),
        previous = this.rows.get(input.actor);
      if (previous && input.tick < previous.clockTick)
        throw Error('NATIVE_ANIMATION_CLOCK_ORDER_INVALID');
      const changed =
        !previous ||
        previous.revision !== input.revision ||
        previous.cadence !== cadence;
      const refresh =
        changed ||
        (input.playing &&
          input.tick !== previous.sampledTick &&
          frame - previous.poseFrame >= cadence);
      const sampledTick = refresh ? input.tick : previous.sampledTick;
      rows.set(input.actor, {
        revision: input.revision,
        cadence,
        poseFrame: refresh ? frame : previous.poseFrame,
        sampledTick,
        clockTick: input.tick,
        playing: input.playing,
      });
      decisions.set(
        input.actor,
        Object.freeze({ refresh, cadence, sampledTick }),
      );
    }
    // Only a completely validated candidate can be committed.
    this.pending = { frame, rows, decisions };
    return decisions;
  }
  commit(): void {
    if (!this.pending) throw Error('NATIVE_ANIMATION_CADENCE_FRAME_MISSING');
    const { frame, rows, decisions } = this.pending,
      refreshed = [...decisions.values()].filter((d) => d.refresh).length;
    this.rows = rows;
    this.lastFrame = frame;
    this.pending = undefined;
    this.work.presentedFrames++;
    this.work.actorsConsidered += rows.size;
    this.work.actorRefreshes += refreshed;
    this.work.heldPoses += rows.size - refreshed;
    this.work.lastFrameActors = rows.size;
    this.work.lastFrameRefreshes = refreshed;
  }
  abort(): void {
    this.pending = undefined;
  }
  clear(): void {
    this.rows.clear();
    this.pending = undefined;
    this.lastFrame = -1;
  }
  report() {
    return { ...this.work, residentActors: this.rows.size,
      pendingActors:[...this.rows.values()].filter(row=>row.playing && row.clockTick!==row.sampledTick).length };
  }
  observations() {
    return [...this.rows].map(([actor,row])=>({actor,cadence:row.cadence,
      sampledTick:row.sampledTick,clockTick:row.clockTick,poseFrame:row.poseFrame}));
  }
}
