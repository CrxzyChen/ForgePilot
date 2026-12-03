import { parentPort, workerData } from 'node:worker_threads';
import { NativeStudioRuntime } from './runtime-control-service.ts';
import { NativeSessionHost } from './session-host-service.ts';
import { RuntimePublicationEncoder } from './native-runtime-publication.ts';
import { packRuntimeControllerPublication } from './native-runtime-controller-transport.ts';
import { RuntimePublicationCharge } from '../electron/runtime-publication-charge.ts';
import { ProjectError } from '../contracts/project.ts';
import { RUNTIME_OWNER_PROTOCOL as version, runtimeOwnerLimits as limits, runtimeOwnerError } from './runtime-owner-protocol.ts';

if (!parentPort || workerData.version !== version) throw Error('RUNTIME_OWNER_PROTOCOL');
const port = parentPort;
const encoder = new RuntimePublicationEncoder('immutable-transport');
const charge = new RuntimePublicationCharge();
const outstanding = new Map<number, { bytes: number; at: number }>();
const uiPending = new Map<number, { resolve(): void; reject(e: unknown): void; cleanup(): void }>();
let serial = 0, pendingBytes = 0, uiSerial = 0, terminal = false, disposing = false;
let retirement: Promise<void> | undefined;
const send = (value: Record<string, unknown>, transfer: ArrayBuffer[] = []) =>
  port.postMessage({ version, ...value }, transfer);
function publish(kind: 'publication' | 'ui', value: unknown) {
  if (terminal || disposing) throw new ProjectError('RUNTIME_OWNER_CLOSED', 'Runtime owner delivery is closed.');
  const bytes = charge.measure(value, limits.messageBytes).bytes;
  if (outstanding.size >= limits.publications || pendingBytes + bytes > limits.pendingBytes)
    throw new ProjectError('RUNTIME_OWNER_PUBLICATION_LIMIT', 'Runtime owner delivery credit exhausted.');
  const id = ++serial;
  outstanding.set(id, { bytes, at: performance.now() }); pendingBytes += bytes;
  const buffer = kind === 'publication' && (value as { version?: string }).version === 'runtime-controller-publication/1'
    ? (value as ReturnType<typeof packRuntimeControllerPublication> & { controller: { values: ArrayBuffer } }).controller.values : undefined;
  send({ kind, serial: id, value }, buffer ? [buffer] : []);
}
function deliverUi(value: Parameters<import('../contracts/native-ui-session-v2.ts').NativeUiDeliveryV2>[0], signal: AbortSignal) {
  if (terminal || disposing || uiPending.size >= limits.commands)
    return Promise.reject(new ProjectError('RUNTIME_OWNER_UI_LIMIT', 'UI delivery is unavailable.'));
  return new Promise<void>((resolve, reject) => {
    const id = ++uiSerial;
    const abort = () => {
      const row = uiPending.get(id); if (!row) return;
      uiPending.delete(id); row.cleanup(); send({ kind: 'ui2-cancel', id });
      reject(new ProjectError('RUNTIME_OWNER_UI_ABORTED', 'UI delivery aborted.'));
    };
    const timer = setTimeout(() => {
      abort();
    }, limits.commandMs);
    timer.unref();
    const cleanup = () => { clearTimeout(timer); signal.removeEventListener('abort', abort); };
    uiPending.set(id, { resolve, reject, cleanup });
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) { abort(); return; }
    try { charge.measure(value, limits.messageBytes); send({ kind: 'ui2', id, value }); }
    catch (error) { uiPending.delete(id); cleanup(); reject(error); }
  });
}
const runtime = new NativeStudioRuntime(workerData.root, workerData.executable,
  value => {
    // Terminal failure explicitly reports unconfirmed delivery. Retirement
    // cannot publish another successful state into that failed stream.
    if (terminal) return;
    try { publish('publication', packRuntimeControllerPublication(encoder.encode(value))); }
    catch (error) { void failOwner(error); throw error; }
  },
  value => { if (!terminal) publish('ui', value); },
  workerData.compilerBackend,
  deliverUi,
  workerData.collectCommitLedger ? {
    version: 'studio-commit-collection/1',
    retired: report => send({ kind: 'ledger', report }),
  } : undefined, workerData.initialGeneration,workerData.execution);

async function retire() {
  if (!retirement) retirement = (async () => {
    try { await runtime.stop(); }
    finally { await NativeSessionHost.shutdownIdleWorkers(); }
  })();
  return retirement;
}
async function failOwner(error: unknown) {
  if (terminal) return;
  terminal = true;
  // Unwind the current publication before stop emits its final state.
  await Promise.resolve();
  let retirementError: ReturnType<typeof runtimeOwnerError> | undefined;
  try { await retire(); } catch (e) { retirementError = runtimeOwnerError(e); }
  send({ kind: 'terminal', error: runtimeOwnerError(error), retirementError,
    delivery: { outcome: 'unconfirmed', count: outstanding.size, bytes: pendingBytes, lastSerial: serial } });
}
const watchdog = setInterval(() => {
  const first = outstanding.values().next().value;
  if (first && performance.now() - first.at > limits.publicationMs)
    void failOwner(new ProjectError('RUNTIME_OWNER_PUBLICATION_TIMEOUT', 'Runtime owner delivery acknowledgment timed out.'));
}, 250);
watchdog.unref();
port.on('message', async message => {
  if (!message || message.version !== version) { void failOwner(Error('RUNTIME_OWNER_PROTOCOL')); return; }
  if (message.kind === 'ack') {
    const first = outstanding.keys().next().value;
    if (first === undefined || message.serial !== first) { void failOwner(Error('RUNTIME_OWNER_ACK_ORDER')); return; }
    const row = outstanding.get(first)!; pendingBytes -= row.bytes; outstanding.delete(first); return;
  }
  if (message.kind === 'consumer-failed') { void failOwner(message.error); return; }
  if (message.kind === 'ui2-reply') {
    const row = uiPending.get(message.id);
    if (!row) return; // A cancelled delivery may finish downstream.
    uiPending.delete(message.id); row.cleanup();
    if (message.error) row.reject(new ProjectError(message.error.code, message.error.message, message.error.details));
    else row.resolve();
    return;
  }
  if (message.kind !== 'request' || !Number.isSafeInteger(message.id)) { void failOwner(Error('RUNTIME_OWNER_PROTOCOL')); return; }
  const { id, op, args } = message;
  try {
    if ((terminal || disposing) && op !== 'dispose') throw new ProjectError('RUNTIME_OWNER_FAILED', 'Restart the runtime owner.');
    let value: unknown;
    switch (op) {
      case 'execute': value = await runtime.execute(args[0], args[1]); break;
      case 'input': {
        const expected = args[1];
        if (expected && !runtime.ownsInputSession(expected.sessionId, expected.generation))
          throw new ProjectError('WORKSPACE_RUNTIME_INPUT_STALE', 'Input belongs to a retired session.');
        value = await runtime.queueInputAsync(args[0]); break;
      }
      case 'ui2Resource': value = await runtime.ui2Resource(args[0], args[1]); break;
      case 'ui2VerifyFont': value = await runtime.ui2VerifyFont(args[0], args[1]); break;
      case 'dispose':
        // Stop publishes its final state while credit is still live.
        try { await retire(); } finally { disposing = true; }
        break;
      default: throw Error('RUNTIME_OWNER_OPERATION');
    }
    send({ kind: 'reply', id, value });
  } catch (error) {
    send({ kind: 'reply', id, error: runtimeOwnerError(error) });
  } finally {
    if (op === 'dispose') {
      clearInterval(watchdog);
      for (const row of uiPending.values()) { row.cleanup(); row.reject(Error('RUNTIME_OWNER_CLOSED')); }
      uiPending.clear(); port.close();
    }
  }
});
send({ kind: 'ready' });
