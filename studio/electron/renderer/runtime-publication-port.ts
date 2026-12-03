import type { RuntimePublicationDelivery } from '../../workspace/native-runtime-controller-transport.ts';
import type { RuntimeSessionSummary } from '../../workspace/workspace-types.ts';
import { subscribeRuntimePublications } from '../../workspace/runtime-publication-subscription.ts';
import {ControllerPortLayoutDecoder,type RuntimeControllerPortDelivery} from '../runtime-controller-port-layout.ts';

const version = 'runtime-publication-port/1';
/** The payload never crosses a contextBridge callback. Existing admission owns it. */
export function subscribeWorkbenchRuntimePort(
  root: string,
  publish: (runtime: RuntimeSessionSummary) => void,
  onError: (message: string) => void,
) {
  const api = window.aiGameStudio.workspace, id = crypto.randomUUID();
  let active = true, port: MessagePort | undefined, serial = 0, request = 0;
  let listener: ((delivery: RuntimePublicationDelivery) => void) | undefined;
  const layouts=new ControllerPortLayoutDecoder();
  let receiving:{delivery:RuntimeControllerPortDelivery;serial:number}|undefined;
  let pending: { request: number; resolve(): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> } | undefined;
  const dispose = () => {
    if (!active) return;
    active = false;
    layouts.clear(); receiving=undefined;
    clearTimeout(readyTimer);
    window.removeEventListener('message', handoff);
    if (pending) { clearTimeout(pending.timer); pending.reject(Error('RUNTIME_PORT_CANCELLED')); pending = undefined; }
    unsubscribe(); listener = undefined;
    if (port) { port.onmessage = null; port.onmessageerror = null; port.close(); port = undefined; }
    void api.closeRuntimePublicationPort(id).catch(() => {});
  };
  const fail = (reason: string) => { if (active) { dispose(); onError(reason); } };
  const sendRefresh = () => {
    if (!port || !pending) return;
    try { port.postMessage({ version, kind: 'refresh', request: pending.request }); }
    catch { fail('RUNTIME_PORT_SEND_FAILED'); }
  };
  const receive = ({ data }: MessageEvent) => {
    if (!active || !port) return;
    try {
      if (!data || data.version !== version) throw Error('RUNTIME_PORT_DELIVERY');
      if (data.kind === 'refreshed') {
        if (!pending || data.request !== pending.request || Reflect.ownKeys(data).length !== 3) throw Error('RUNTIME_PORT_REFRESH_ACK');
        const done = pending; pending = undefined; clearTimeout(done.timer); done.resolve(); return;
      }
      if (data.kind !== 'publication' || data.serial !== serial + 1 || !Number.isSafeInteger(data.serial) || Reflect.ownKeys(data).length !== 4 || !Object.hasOwn(data, 'delivery'))
        throw Error('RUNTIME_PORT_DELIVERY');
      serial = data.serial;
      receiving={delivery:data.delivery,serial};
      listener!(layouts.expand(data.delivery,serial));
      receiving=undefined;
      if (!active || !port) return;
      // Admission can request a fresh baseline; this ACK only retires transport
      // storage, never asserts UI paint or successful world/SDK execution.
      port.postMessage({ version, kind: 'ack', serial });
    } catch (error) { fail(error instanceof Error ? error.message : 'RUNTIME_PORT_DELIVERY'); }
    finally {receiving=undefined;}
  };
  const handoff = (event: MessageEvent) => {
    const data = event.data;
    if (event.source !== window || !data || data.version !== version || data.id !== id) return;
    if (!active || data.kind !== 'ready' || port || event.ports.length !== 1) {
      for (const extra of event.ports) extra.close();
      if (active && data.kind === 'closed') fail(String(data.reason));
      else if (active && data.kind === 'ready') fail('RUNTIME_PORT_DUPLICATE_HANDOFF');
      return;
    }
    clearTimeout(readyTimer);
    port = event.ports[0]!; port.onmessage = receive;
    port.onmessageerror = () => fail('RUNTIME_PORT_MESSAGE_ERROR'); port.start(); sendRefresh();
  };
  const readyTimer = setTimeout(() => fail('RUNTIME_PORT_HANDOFF_TIMEOUT'), 5000);
  window.addEventListener('message', handoff);
  const unsubscribe = subscribeRuntimePublications(
    (receive) => { listener = receive; return () => { listener = undefined; }; },
    () => new Promise<void>((resolve, reject) => {
      if (!active) { reject(Error('RUNTIME_PORT_CANCELLED')); return; }
      if (pending) { reject(Error('RUNTIME_PORT_REFRESH_BUSY')); return; }
      const next = ++request;
      pending = { request: next, resolve, reject, timer: setTimeout(() => fail('RUNTIME_PORT_REFRESH_TIMEOUT'), 5000) };
      sendRefresh();
    }),
    runtime=>{if(receiving)layouts.commit(receiving.delivery,receiving.serial,runtime);publish(runtime);},
    'message-port-transfer/1',
  );
  void api.openRuntimePublicationPort(id, root)
    .then(result => { if (!result.ok) fail(result.error.code); })
    .catch(error => fail(error instanceof Error ? error.message : 'RUNTIME_PORT_OPEN_FAILED'));
  return dispose;
}
