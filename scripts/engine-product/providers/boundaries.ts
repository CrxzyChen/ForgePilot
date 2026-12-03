import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const files = 'crates/platform/api/src/files.rs';
const ui = 'crates/engine-presentation/src/ui/files.rs';
const resources = 'crates/servers/resources/src/source.rs';
const driver = 'crates/platform/drivers/src/files.rs';
const stream = 'crates/platform/drivers/src/stream_files.rs';
const clean = (s: string) => s.replace(/\/\*[\s\S]*?\*\//gu, ' ').replace(/\/\/[^\n]*/gu, ' ').replace(/"(?:\\.|[^"\\])*"/gu, '""');

export function validateProviderBoundaries(read = (p: string) => readFileSync(p, 'utf8')) {
  for (const path of [files, ui, resources]) {
    const code = clean(read(path));
    assert(!/\b(?:File|OpenOptions|AsRawHandle|RawHandle|AsRawFd|RawFd)\b/u.test(code), 'Provider contract exposes native handle: ' + path);
    assert(!/\b(?:ai_game_platform_drivers|std\s*::\s*(?:fs|net))\b/u.test(code), 'Provider consumer bypasses backend: ' + path);
  }
  const native = clean(read(driver));
  for (const name of ['NativeRead', 'NativeWrite', 'NativeLease']) {
    const body = native.match(new RegExp('pub\\s+struct\\s+' + name + '\\s*[({]([^)}]*)[)}]', 'u'))?.[1];
    assert(body !== undefined && !/\bpub\b/u.test(body), 'Provider handle field is public: ' + name);
  }
  const restricted = clean(read(stream));
  assert(!/\b(?:std\s*::\s*(?:fs|net)|NativeFiles|File|TcpStream|UdpSocket)\b/u.test(restricted), 'Restricted provider escapes its owned byte namespace');
  assert(!/\bstatic\b/u.test(restricted), 'Restricted provider adds a global mount');
  return [files, ui, resources, driver, stream];
}

export function providerControls() {
  const rows: string[] = [];
  for (const [name, path, transform, pattern] of [
    ['files-raw-return', files, (s: string) => s + '\nfn bypass() -> std::fs::File {}', /native handle/u],
    ['ui-raw-return', ui, (s: string) => s + '\nfn bypass() -> std::fs::File {}', /native handle/u],
    ['resources-direct-io', resources, (s: string) => s + '\nuse std::fs;', /bypasses backend/u],
    ['resources-concrete-driver', resources, (s: string) => s + '\nuse ai_game_platform_drivers::files;', /bypasses backend/u],
    ['native-reader-field', driver, (s: string) => s.replace('NativeRead(fs::File)', 'NativeRead(pub fs::File)'), /field is public/u],
    ['native-writer-field', driver, (s: string) => s.replace('NativeWrite(fs::File)', 'NativeWrite(pub fs::File)'), /field is public/u],
    ['native-lease-field', driver, (s: string) => s.replace('_file: fs::File', 'pub _file: fs::File'), /field is public/u],
    ['stream-implicit-network', stream, (s: string) => s + '\nuse std::net::TcpStream;', /escapes/u],
    ['stream-global-mount', stream, (s: string) => s + '\nstatic MOUNT: usize = 0;', /global mount/u],
  ] as const) {
    assert.throws(() => validateProviderBoundaries(p => p === path ? transform(readFileSync(p, 'utf8')) : readFileSync(p, 'utf8')), pattern);
    rows.push('provider-' + name);
  }
  return rows;
}
