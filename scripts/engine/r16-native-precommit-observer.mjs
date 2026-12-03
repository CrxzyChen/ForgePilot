import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { basename, resolve } from 'node:path';
import { StringDecoder } from 'node:string_decoder';

export const clock = () => {
  const value = Date.now();
  return { unixBeforeNs: String(BigInt(value) * 1000000n),
    unixAfterNs: String(BigInt(value + 1) * 1000000n), kind: 'single-Date.now-sample-1ms-quantization' };
};

/** Test-only observer. Data strings are copied before the product transfers pipe
 * buffers to its worker; no reference to the original chunks survives. */
export function observeNativeProcess(child, options = {}) {
  const maxRecords = options.maxRecords ?? 2048, maxBytes = options.maxBytes ?? 32 * 1024 * 1024;
  const report = { version: 'native-precommit-observer/1', pid: child.pid,
    requests: [], replies: [], errors: [], bytes: 0, overflow: false, closed: false };
  const decoder = new StringDecoder('utf8');
  let pending = '', failed = false;
  const error = value => { if (!failed) report.errors.push(String(value)); failed = true; };
  function record(kind, frame, at) {
    if (failed) return;
    const bytes = Buffer.byteLength(frame);
    if (report[kind].length >= maxRecords || report.bytes + bytes > maxBytes) {
      report.overflow = true; error('OBSERVER_CAPACITY'); return;
    }
    report.bytes += bytes;
    report[kind].push({ index: report[kind].length, clock: at, frame });
  }
  const original = child.stdin.write;
  child.stdin.write = function (...args) {
    const at = clock();
    // The existing native host writes exactly one UTF8 JSON line per call.
    // Unsupported writes fail this observation, never alter product behavior.
    if (typeof args[0] !== 'string' || !args[0].endsWith('\n') || args[0].slice(0, -1).includes('\n'))
      error('UNEXPECTED_WRITE_FRAME');
    else record('requests', args[0], at);
    return original.apply(this, args);
  };
  child.stdout.on('data', chunk => {
    if (failed) return;
    const at = clock();
    try {
      if (report.bytes + Buffer.byteLength(pending) + chunk.length > maxBytes) {
        report.overflow = true; error('OBSERVER_CAPACITY'); return;
      }
      pending += decoder.write(chunk);
      let index;
      while ((index = pending.indexOf('\n')) >= 0) {
        const frame = pending.slice(0, index + 1); pending = pending.slice(index + 1);
        record('replies', frame, at);
      }
    } catch (e) { error(e); }
  });
  child.once('close', (code, signal) => {
    pending += decoder.end();
    if (pending) error('INCOMPLETE_REPLY_FRAME');
    report.closed = true; report.exitCode = code; report.signal = signal;
  });
  return report;
}

export function installNativePrecommitObserver(projectRoot) {
  const original = childProcess.spawn, reports = [];
  childProcess.spawn = function (...args) {
    const child = original.apply(this, args);
    if (basename(String(args[0])).toLowerCase() === 'game-runtime.exe' &&
        resolve(args[2]?.cwd ?? '.') === resolve(projectRoot)) reports.push(observeNativeProcess(child));
    return child;
  };
  syncBuiltinESMExports();
  return { reports, restore() { childProcess.spawn = original; syncBuiltinESMExports(); } };
}
