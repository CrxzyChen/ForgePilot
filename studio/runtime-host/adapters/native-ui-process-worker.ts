import { spawn } from 'node:child_process';
import { parentPort, workerData } from 'node:worker_threads';

const port = parentPort!;
const options = workerData as { executable: string; projectRoot: string; args: string[] };
let stopping = false;
const child = spawn(options.executable, options.args, {
  cwd: options.projectRoot,
  windowsHide: true,
  stdio: ['pipe', 'pipe', 'pipe'],
  env: {
    SystemRoot: process.env.SystemRoot,
    WINDIR: process.env.WINDIR,
    ELECTRON_RUN_AS_NODE: '1',
    NODE_ENV: 'production',
  },
});
// Worker shutdown must not leave its native process behind.
process.on('exit', () => { child.kill(); });
port.postMessage({ kind: 'started', pid: child.pid });
function stop() {
  if (stopping) return;
  stopping = true;
  child.kill();
  // A paused pipe must not prevent close after cancellation.
  child.stdout.resume();
  child.stderr.resume();
}
child.on('error', error => port.postMessage({ kind: 'error', message: error.message }));
child.stdin.on('error', error => {
  port.postMessage({ kind: 'write-error', message: error.message });
  stop();
});
for (const name of ['stdout', 'stderr'] as const) {
  const stream = child[name];
  stream.on('data', (chunk: Buffer) => {
    if (stopping) return;
    stream.pause();
    // Exactly one in-flight chunk per pipe. Do not clone Node's pooled backing.
    const bytes = new Uint8Array(chunk.length);
    bytes.set(chunk);
    port.postMessage({ kind: name, bytes }, [bytes.buffer]);
  });
}
child.once('close', (code, signal) => {
  port.postMessage({ kind: 'closed', code, signal });
  port.close();
});
port.on('message', (message: { kind: string; frame?: string; stream?: 'stdout' | 'stderr' }) => {
  if (message.kind === 'kill') stop();
  else if (!stopping && message.kind === 'write' && typeof message.frame === 'string')
    child.stdin.write(message.frame);
  else if (!stopping && message.kind === 'ack' && message.stream)
    child[message.stream].resume();
});
port.on('close', stop);
