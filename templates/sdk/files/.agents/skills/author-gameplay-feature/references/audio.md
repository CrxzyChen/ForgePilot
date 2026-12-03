# Game audio authoring

Check `component.types` for `audio:voice` and installed SDK discovery for
`controlAudio`/`readAudio`. Registration and selection do not prove the scene,
resource or output device works. The native voice is distinct from legacy
`audio:source`; do not install a custom descriptor under either engine type.

Select audio1 explicitly in a supported manifest (`game-project/6` through `/9`):

```json
"audio": {"version":"native-scene-audio/1","source":"assets/voices.json"}
```

Do not add `audio:voice` to `builtin_components`: the explicit audio selection
installs its engine schema. Migrate an older manifest deliberately using its
installed contract. Keep the selected rendering, physics and other capabilities.

Use `scene.component.add` and `scene.component.update` through the existing
ChangeSet workflow. Inspect the created component's semantic ID and bind that
exact ID; never predict its generated ID or use its array position. The source
file has this shape (replace all example identities with the authored ones):

```json
{
  "version":"native-audio-bindings/1",
  "buses":["bus:master"],
  "voices":[{"id":"voice:effect","key":{"object":"game:actor","component":"game:voice-component"}}]
}
```

Each bound component has `schemaVersion: "native-audio-voice/1"`, matching
`voiceId`, a declared resource `clipId`, declared `busId`, boolean `playing` and
`loop`, and `volume` in 0..1. Authored `anchorTick`, `positionUnits` and
`playSequence` are zero. Never paste a running checkpoint clock into the scene.
The compiler checks the complete voice/binding set, resource IDs and source
hashes; a valid component edit alone does not establish a runnable audio scene.

Use the selected `native-resource-catalog/2` for versioned WAV audio resources.
Obtain project-relative paths and exact content hashes from resource/import
inspection; do not invent lengths, hashes or decoded data. Loading validates
bounded WAV metadata; the playback consumer separately decodes and verifies the
sample rate and frame count. Follow installed limits and report unsupported
formats or budgets instead of silently changing the game's content.

Grant the exact bound component key in each controlling system's `writable`.
Use `controlAudio({voice, control})` for play/pause/resume/stop/seek/volume/bus;
check the installed declarations for arguments. `readAudio` reads committed
state, so a control's new value becomes visible after Tick commit. Do not write
clock fields directly or update positions every Tick. Ordinary playback shares
framework PCM; game scripts must not implement resource caches or device handles.

Validate through the affected host: play, pause/resume and scene exit as relevant
to the change. State assertions cannot prove audible output; real output or signal
tests belong to audio-output acceptance. Select only the requested delivery scope.
For Project10 audio2, use [audio2.md](audio2.md) instead of this audio1 source
shape. Audio1 has no spatial gain or component-driven bus volume/mute. Unavailable
features and allocation policies are engine gaps;
do not claim them from component discovery or replace them with hidden host code.
