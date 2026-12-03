# Local CPAL changes

CPAL 0.16.0 is retained. ALSA exposes its existing PCM address as a borrowed string. CoreAudio adds `Device::is_same_device`, comparing the existing AudioDeviceID only; the default-route wrapper flag is deliberately excluded from physical identity. Derived `PartialEq`/`Eq` and upstream routing behavior remain unchanged. An additive macOS test checks equal IDs with different default flags and distinct IDs.

Platform input/output inventory shares this identity method. Names and enumeration indices are never endpoint identity. This is session identity, not persistent physical-device qualification. UPSTREAM.json retains original file hashes and licenses. The N13-07 follow-up contract records this explicit amendment to the former byte-for-byte CoreAudio statement.
