# Validate native persistence and scene transitions

For persistence changes, check the explicit mailbox capability and installed
host contract. Verify saved/missing/failed outcomes and successful load's world
replacement with source revision and slot evidence. Check input reconciliation
and pause state when affected; synthetic input commands do not prove actual
keyboard or window behavior. Studio and Player currently use distinct save
formats, so passing each host's save/load check does not establish interchange,
crash recovery or migration support. Replay and complete render/audio/UI
qualification remain separate work.
When implementing or accepting cross-scene Player restoration, check the installed
`/4` bundle and the applicable save contract (`/3` for component worlds, `/4`
for supported physical worlds). Save in a target scene, load from the entry scene in a new process,
and compare continued state with the uninterrupted run. When resource references
are affected, also check their packaged closure and rendering. A worker probe or
offscreen capture establishes only that path, not real window input behavior.

For physical save/load, compare continued solver and component state against an
uninterrupted run, and inspect restored presentation when affected. Check that
invalid source or payload rejection preserves the live world and valid slot when
changing restore admission. Exercise mailbox completion and retries when changing
dispatch. Dynamic physical prefabs need affected lifecycle coverage; static-body
continuation does not cover births, removal or ID reuse. For navigation checkpoints, require AIGEXEC2 and check affected replan, cancel,
retarget and follow continuation against the uninterrupted run. Separate process-level evidence from actual window, exported
package and installed-release acceptance; do not require every layer for an
unrelated local edit.

For scene-switch changes, verify the selected host and mailbox version. In
Studio/Worker, check the target scene and new session identity, failed target
validation preserving the old world, and cancellation of old queued work when
affected. Check input declarations and pause/restart behavior for the new scene.
For independent Player, verify the /4 compiled scene catalog through the window
worker path. Older bundles reject scene dispatch; headless Tick observation alone
does not exercise the host dispatch queue or prove a window/input journey.

When the requested acceptance includes full-state recovery, save after inputs,
randomness, system state, pending events and the selected solver/navigation have
actually changed. Close the writer process, read the real slot in a new process,
and compare both the restored state and subsequent uninterrupted trajectory.
Keep source/ABI/platform, fixture size, input sequence and backend fixed. A
component projection or saved screenshot cannot substitute for complete solver
state; VM heaps and external I/O are outside this recovery contract.

Check truncated payloads, digest/version/game/source/scene mismatches, slot/size
limits and failures before atomic rename when those boundaries change. Retain
the old valid file and world on prepublication rejection; inspect every request's
terminal outcome. During scene/load replacement, old-world input and resource
completions must not enter the new world. A write already committed before the
boundary remains committed; report physical power-loss durability and audible
playback separately when actually tested.

Separate explicit save/restore/cold scene cost from normal Tick work. Read the
installed host's actual counters rather than assuming that its Worker shares the
caller's compiler cache. Reuse unchanged TypeScript source emission, count each
new VM's factory compilation separately, and verify bounded queues, cache
residency and release after close. Slow disk work must stay outside guest callbacks
and caller input dispatch. Use the affected project's budgets and proportional
checks for ordinary changes; a global engine round's fixed cycles and hardware
matrix apply to that engine acceptance, not every local gameplay edit.
