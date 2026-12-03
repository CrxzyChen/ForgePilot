"""Create a bounded measurement-only CPAL source copy; never edit installed crates."""
import hashlib
import json
from pathlib import Path
import shutil
import sys
import tempfile

assert sys.platform == 'win32'
base = Path('artifacts/engine-functional/r16-wasapi-packet-observer').resolve()
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
candidates = list((Path.home() / '.cargo/registry/src').glob('*/cpal-0.16.0'))
assert len(candidates) == 1, 'Exact installed CPAL0.16 source required'
original = candidates[0]
copy = out / 'cpal'
shutil.copytree(original, copy)
sha = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
hashes = {str(p): sha(p) for p in original.rglob('*') if p.is_file()}


def patch(relative, before, after):
    path = copy / relative
    content = path.read_text(encoding='utf-8')
    assert content.count(before) == 1, (relative, 'Installed CPAL anchor differs')
    path.write_text(content.replace(before, after), encoding='utf-8')


patch('src/lib.rs', 'pub struct InputCallbackInfo {\n    timestamp: InputStreamTimestamp,\n}', '''pub struct InputCallbackInfo {
    timestamp: InputStreamTimestamp,
    #[cfg(target_os = "windows")]
    r16_wasapi_packet: Option<[u64; 4]>,
}''')
patch('src/lib.rs', '''impl InputCallbackInfo {
    pub fn new(timestamp: InputStreamTimestamp) -> Self {
        Self { timestamp }
    }''', '''impl InputCallbackInfo {
    pub fn new(timestamp: InputStreamTimestamp) -> Self {
        Self { timestamp, #[cfg(target_os = "windows")] r16_wasapi_packet: None }
    }
    /// Measurement-only: frames, raw flags, device frame position, QPC100ns.
    #[cfg(target_os = "windows")]
    pub fn r16_wasapi_packet(&self) -> Option<[u64; 4]> { self.r16_wasapi_packet }''')
patch('src/host/wasapi/stream.rs', '''            let mut qpc_position: u64 = 0;
            let result = capture_client.GetBuffer(''', '''            let mut qpc_position: u64 = 0;
            let mut r16_device_position: u64 = 0;
            let result = capture_client.GetBuffer(''')
patch('src/host/wasapi/stream.rs', '''                flags.as_mut_ptr(),
                None,
                Some(&mut qpc_position),''', '''                flags.as_mut_ptr(),
                Some(&mut r16_device_position),
                Some(&mut qpc_position),''')
patch('src/host/wasapi/stream.rs', '''            debug_assert!(!buffer.is_null());

            let data = buffer as *mut ();''', '''            let r16_flags = flags.assume_init();
            // WASAPI SILENT permits ignoring the packet data pointer. Use aligned
            // zero storage so the callback receives the documented silent data.
            let r16_silence = if r16_flags & 2 != 0 {
                Some(vec![0u64; (frames_available as usize * stream.bytes_per_frame as usize + 7) / 8])
            } else { None };
            if let Some(ref silence) = r16_silence { buffer = silence.as_ptr() as *mut u8; }
            debug_assert!(!buffer.is_null());

            let data = buffer as *mut ();''')
patch('src/host/wasapi/stream.rs', '            let info = InputCallbackInfo { timestamp };', '''            let info = InputCallbackInfo { timestamp,
                r16_wasapi_packet: Some([frames_available as u64, r16_flags as u64,
                    r16_device_position, qpc_position]) };''')
(out / 'src').mkdir()
shutil.copyfile('scripts/engine/wasapi-packet-observer.rs', out / 'src/main.rs')
(out / 'Cargo.toml').write_text('''[package]
name = "r16-wasapi-packet-observer"
version = "0.0.0"
edition = "2024"
[workspace]
exclude = ["cpal"]
[dependencies]
cpal = { path = "cpal" }
serde_json = "1.0"
''', encoding='utf-8')
shutil.copyfile('Cargo.lock', out / 'Cargo.lock')
assert all(sha(Path(p)) == h for p, h in hashes.items())
modified = {p.relative_to(copy).as_posix(): sha(p) for p in copy.rglob('*') if p.is_file() and hashes[str(original / p.relative_to(copy))] != sha(p)}
assert set(modified) == {'src/lib.rs', 'src/host/wasapi/stream.rs'}
(out / 'source-provenance.json').write_text(json.dumps({'status': 'PREPARED_NOT_BUILT', 'installed': hashes, 'modifiedCopy': modified, 'observerSource': sha(Path('scripts/engine/wasapi-packet-observer.rs')), 'preparer': sha(Path(__file__)), 'contract': sha(Path('docs/testing/R16-WASAPI-PACKET-OBSERVATION.json')), 'scope': 'Measurement-only CPAL0.16 copy; ordinary host and installed sources unchanged; no qualification'}, indent=2), encoding='utf-8')
print(out)
