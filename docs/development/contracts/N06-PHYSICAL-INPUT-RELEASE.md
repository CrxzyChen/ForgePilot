# N06 physical input release across world replacement

Identity: `engine-player-physical-release/1`, frozen 2026-10-17 before the fix.

- Failure: `artifacts/engine-functional/R16/player-lifecycle-dpi100-ready/run-WEPnAu/result.json`, raw `artifacts/engine-functional/r16-player-lifecycle-dpi100-ready/run-gsV4sO/window/result.json`. Two completed cycles, then an unexpected scene replacement after a C key-up rejected with `NATIVE_WORLD_TRANSITION`; the third cycle cannot return to the main scene. Preserve the failure and original timeouts/assertions.
- Physical key/button release retires the locally held state independently of runtime admission. A rejected release remains explicitly rejected, but a coalesced release fence retries it before new input if the current session can continue. Never evict accepted input or replay a rejected press.
- World replacement seeds only actually held, compatible actions. A released key must seed zero; a still-held key must preserve its value. Pointer release follows the same rule. Duplicate release after blur must not generate another input.
- Existing bounded release ownership is retained. Shutdown, cancellation and failed sessions must not revive input; unknown actions must not create retry owners. Saving without world replacement must eventually deliver the deferred release.
- Validate actual scheduled PlayerApp handoff, queue pressure and terminal handling, then rerun the original 30-cycle Release Player window scenario. Do not weaken dispatch admission or alter game fixtures to hide the failure.
- This corrects input ownership only. Audio listening, physical second-endpoint/DPI deferrals and v3 memory qualification remain separate.
