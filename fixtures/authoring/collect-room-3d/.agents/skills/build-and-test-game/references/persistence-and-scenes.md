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
