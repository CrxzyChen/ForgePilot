# Optional gameplay recipes

`surface-feedback.ts` is reusable authored gameplay code for the installed Game
SDK 2 Project10/rendering1/audio2 contract, not a new SDK export or backend.
Register a project copy as a source module. Supply explicit collision proxies,
surface response bindings and writer permissions. Engine `render:burst3d/4`
owns detached particle lifetime, transform capture and rendering. Audio2 owns
voice clocks, gain and device delivery. No game IDs, live ECS or GPU handles
enter this recipe.

Damage lives in committed gameplay state. Feed accepted hits directly to the
bounded response dispatcher in the same callback. Rendering may coalesce frames;
damage and destruction never depend on a rendered particle. Each layer selects a
slot not written in the current Tick; overload increments `omitted`. Existing
burst capacity handles overlap across Ticks. Slots are fixed, not created per hit.
Each slot ends in `/transform` and `/burst`; spatial voice objects use `/emitter`.
Use fixed settings per slot so detached earlier emissions retain their origin.
Pause/restart/scene stop call `clearFeedback`; resume persistent state effects
from gameplay state. Damage transitions occur once, after which repeated hits are
no-ops. Snapshot/restores preserve gameplay state; expired transient particles are
not fabricated. Box proxies are not mesh-accurate collision or solver rollback.

`sampleDestruction` accepts an authored finite timeline: settling, smooth sinking,
fire decay, smoke fade and retirement. `feedbackAnchor` transforms local emission
points with the native `Rz * Ry * Rx` rotation order (unit-scale attachments).
Sample from committed damage age;
stop age progression during game pause. Emit new bursts at transformed anchors,
then let previously captured bursts drift independently. End new emissions before
the source submerges; do not cancel their remaining lifetimes at retirement.
For six-tick automatic fire, provision each response's burst capacity for its
duration divided by cadence. The component's per-emitter16-particle and scene
16-emitter/256-particle caps still apply. Overload remains explicit and bounded.

Keep fully opaque background geometry `OPAQUE`. Marking an enclosing sky mesh
`BLEND` makes its center participate in transparent sorting and can paint over
distant smoke; increasing particle alpha does not fix that material error.

## Explicit effect clocks and deferred dispatch

`composite-effect.ts` also offers opt-in `effect-execution/2` with a serializable
`effect-state/2`. Existing `effectState(prepared)` callers keep version 1 behavior.
Select a stable clock ID, keep the complete state in the owning system, and pass
the real `GameContext` alongside a separate semantic clock:

```ts
const state = effectState(prepared, {
  version: 'effect-execution/2',
  clockId: 'game:combat',
});
const clock = {
  version: 'effect-clock/1' as const,
  id: 'game:combat',
  tick: combatTick,
  paused: false,
};
enqueueEffect(
  context,
  state,
  prepared,
  {
    version: 'effect-event/2',
    position,
    normal,
    audioDelays: [
      { cueId: 'effect:report', additionalTicks: soundTravelTicks },
    ],
  },
  clock,
);
// Capture all events before dispatch when an admission budget includes due work.
advanceEffect(context, state, prepared, clock);
```

`triggerEffect(..., event2, clock)` is the immediate enqueue-and-dispatch entry.
`enqueueEffect` alone never dispatches; even due work continues to count toward
capacity until `advanceEffect`. `pendingEffectCues(context, state, prepared,
clock, 'voice')` is a validated read-only count, allowing a caller to share its
existing capacity with another producer. It does not impose a new global limit.

Audio delays target known cue IDs. Source delay plus additional delay stays at
most600 Ticks, and source duration plus the largest addition stays at most4200.
Neither source data nor the lifetime of already-authored visual layers changes.
Late audio is omitted. Runtime and semantic time must be monotonic, and semantic
time cannot outrun Runtime. Paused semantic time does not freeze particles or
audio that have already been submitted. To stop those while retaining future
sound, call `clearEffect(context, state, prepared, pausedClock, {
cancelPending: ['burst', 'light'], stopActive: ['burst', 'voice', 'light'] })`.
Full clear remains the default. A distinct `lastDrain` anchor preserves mapping
across enqueue, cancellation and clear. Ambiguous late visual timing rejects
before SDK writes instead of inventing a Runtime timestamp.

Preparation freezes source/bindings once. Operations copy and validate at most
64KiB of state and inspect at most64 pending events ×36 cues; ordered dispatch
sorts only due cues. No operation scans the world or reads resources. Batch event
capture and advance once at the owning system's dispatch boundary. These bounds
are not measured Tick-performance qualification. Preserve failures, source and
clock identities, per-cue progress and the complete state on save/restore.

## Committed-motion footsteps

`footsteps.ts` is an optional pure value recipe. Copy and register it as ordinary
project source alongside `composite-effect.ts`; it adds no SDK backend. Configure
one actor and transform key, the applied effect's `sourceHash` and `bindingHash`,
and an authored stride. `prepareFootsteps` freezes the definition;
`footstepState` creates its JSON state; `advanceFootsteps` returns
`{ state, event, reason }` without mutating its arguments or issuing SDK calls.
The exact normalized `definitionKey` and `lastSampleKey` are JSON identities,
not guest-computed cryptographic hashes. A changed configuration requires an
explicit new state; silently adapting saved cadence is rejected.

Pass the already-read committed position and four fields from
`readCharacterMovement`. Do not pass its collision array, input intent or
animation time. The movement result describes the completed physics Tick and
has `snapshotTick === context.tick`; a new `moveCharacter` request is still an
uncommitted intent. Read before changing this actor's transform in the callback.

```ts
const footsteps = prepareFootsteps({
  version: 'footsteps/1',
  body: actorId,
  transform: { object: actorId, component: transformId },
  effectSourceHash: preparedEffect.sourceHash,
  effectBindingHash: preparedEffect.binding.bindingHash,
  distancePerStep: 0.8,
  maxDistancePerTick: 0.2,
  continuityTolerance: 0.0001,
  footHeight: 0.9,
  sideOffset: 0.1,
});

// In the existing movement callback, reuse its position and movement values.
const next = advanceFootsteps(
  footsteps,
  gameState.footsteps ?? footstepState(footsteps),
  {
    tick: context.tick,
    body: actorId,
    transform: { object: actorId, component: transformId },
    position,
    movement:
      movement === null
        ? null
        : {
            snapshotTick: movement.snapshotTick,
            translation: movement.translation,
            grounded: movement.grounded,
            slidingDownSlope: movement.slidingDownSlope,
          },
  },
);
// Advance effects even on idle/airborne frames: pending cues retain their clocks.
advanceEffect(context, gameState.effect, preparedEffect);
if (next.event)
  triggerEffect(context, gameState.effect, preparedEffect, {
    position: next.event.position,
    normal: next.event.normal,
  });
gameState.footsteps = next.state;
// Persist the entire existing gameState, including movement x/z and effect state.
```

Only continuous, grounded, non-sliding samples accumulate corrected XZ distance.
Both full position displacement and corrected translation must fit the authored
per-Tick bound and agree within tolerance. Stride is 0.05–4m; maximum displacement
is 0.0001m–stride; tolerance is at most `min(0.01m, maximum/4)`. Horizontal travel
of at most 0.0001m is idle and clears the unfinished stride, so holding a movement
key against a wall or repeatedly stopping cannot manufacture a footfall. Missing,
skipped, rewound, airborne, sliding, regrounded, oversized or discontinuous samples
reanchor without an event. Duplicate identical Ticks return no event; changed
duplicate content, malformed state, wrong identity and nonfinite numbers reject.
Coordinate subtraction/norm comparisons allow only a `Number.EPSILON` rounding
bound derived from finite coordinate magnitude; authored continuity tolerance
never increases maximum displacement. Accepted rounding at the maximum is capped
at that maximum for accumulation.

There is at most one event per Tick, with no catch-up loop. Its side alternates,
starting left. Right is actual travel direction crossed with world-up;
`sideOffset` is 0–1m. `footHeight` is 0–4m **down from the actor center**:
`event.position.y = position.y - footHeight`. Normal is world-up. These anchors
are authored estimates, not measured foot-bone contacts, surface normals or
material recognition. Definition/sample keys are at most 2KiB, state at most
8KiB; Tick and step sequence are bounded by 2147483646. Out-of-range output
anchors reject before the caller issues effect commands.

Persist the footstep state and the existing effect state together using the
ordinary complete solver-save path. A save at Tick T can contain a footstep
anchor consumed through T−1 and the solver's completed T result: consume that
unprocessed result once after restoration, just as uninterrupted execution does.
Do not reset every restored first Tick or replay a backlog. Pausing without
advancing authoritative Tick produces no new footfall. Caller errors must escape
through the normal failed-session boundary; this pure recipe cannot roll back
already delivered audio. Actual physics, visible dust and audio/hearing require
their own ordinary integration evidence.
