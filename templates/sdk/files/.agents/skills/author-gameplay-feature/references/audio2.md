# Selected Project10 audio2

Check the installed `game-runtime` backend, `scripts/game-sdk.d.ts`, manifest,
`component.types` and `runtime.sdk.describe`. These notes describe an explicit
source contract; they do not upgrade an installed engine or certify a device.
Keep local project rules. Game SDK2 remains the sole SDK.

Project10 requires `rendering: {version: "native-scene-render/1"}` and at least
one of audio2 or UI catalog5/document2. An audio-only project can omit UI. Select
`audio: {version: "native-scene-audio/2", source: "audio/voices.json"}`. Audio1
belongs to Project6–9; never mix it into Project10 or register custom audio types.
The referenced bindings file uses this shape, with actual authored semantic IDs:

```json
{
  "version": "native-audio-bindings/2",
  "buses": [{"id":"bus:master","key":{"object":"game:audio","component":"game:master"}}],
  "listener": {"object":"game:listener","component":"game:listener-state"},
  "voices": [{"id":"voice:effect","key":{"object":"game:actor","component":"game:voice"},"emitter":null}]
}
```

Bind 1–32 bus components including exactly one `bus:master`, one listener and
1–128 voices. Every voice declares `emitter`: null means nonspatial; otherwise
use a semantic object/component key for an `audio:emitter`. Shared emitter keys
are permitted. Initial bound components must exist, be enabled and match their
types. Add components through semantic tools and use the returned instance IDs.
The selected compiler installs all four schemas; do not add them to builtins or
custom descriptors.

- `audio:bus`: `{schemaVersion:"native-audio-bus/1",busId:"bus:master",volume:1,muted:false}`.
- `audio:listener`: `{schemaVersion:"native-audio-listener/1",position:{x:0,y:0,z:0}}`.
- `audio:emitter`: `{schemaVersion:"native-audio-emitter/1",position:{x:1,y:0,z:0},referenceDistance:1,maximumDistance:10}`.
- `audio:voice` retains the ten voice/1 fields in [audio.md](audio.md), with zero authored clocks and an existing clip/bus identity.

Bus volume is 0..1. Positions must be finite and within the installed bounds;
distance values must satisfy the installed strict positive interval. Use ordinary
`writeField`/`writeBatch` and exact writer permissions for bus/listener/emitter
state. Use `controlAudio` for voice intent and `readAudio` for committed state.
Do not write voice clocks, allocate extra runtime voices or implement device
handles in game scripts. Controls become visible after the authoritative Tick.
Invalid bound state fails that Tick; preserve failed-session handling.

Declare WAV resources in the selected resource catalog (catalog3 when mixed with
images). The compiler and Player independently check content hashes and decoded
metadata. Limits are 1–1024 clips, 64 MiB PCM per clip and 256 MiB unique decoded
content; aliases still require each physical path to match its content hash.
Use resource inspection for actual paths/hashes. Never hand-author compiled
controls2 metadata or treat a placeholder waveform as a successful import.

Output combines voice, master and selected child-bus gain with distance
attenuation. Missing/inactive spatial bindings are silent and diagnostic;
nonspatial voices do not require an active spatial listener. This does not imply
HRTF, environmental effects, occlusion, streaming or dynamic voice allocation.

Standalone export uses Player15; Player16 contains independently admitted
Player15 scenes. A catalog may combine audio-only, UI-only and mixed scenes.
Explicit mailbox2 and scene catalogs are still required for SDK scene requests.
Scene changes and restores must retire prior playback and use committed clocks.
Validate affected Studio and Player behavior, including pause/resume and exit.
Admission, deterministic state, PCM output and physical audibility are separate
checks; unmeasured device switching or performance remains unqualified.

Where installed, the Studio audio control and Player `--audio-device-stdio`
front door use semantic device/1 requests. Obtain the current hostSession,
inventoryRevision and device ID from inventory replies before selecting or
recovering. Device controls belong to host tooling, not the guest SDK. A failed
close retains its owner for retry; do not start a replacement device over it.
