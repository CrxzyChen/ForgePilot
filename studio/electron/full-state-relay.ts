import { contextBridge } from 'electron';
import { FullStateRelayOwner } from './full-state-relay-owner.ts';
import type { RuntimeSessionSummary } from '../workspace/workspace-types.ts';

/** Serialized by Electron: this function must have no module closure references. */
function installReceiver(id: string, callback: (value: RuntimeSessionSummary) => void, failed: (reason: string) => void) {
  let active = true, port: MessagePort | undefined, serial = 0;
  let consumer: typeof callback | undefined = callback;
  const remove = () => { window.removeEventListener('message', handoff); clearTimeout(handoffCleanup); };
  const dispose = () => {
    if (!active) return;
    active = false; consumer = undefined;
    if (port) { port.onmessage = null; port.onmessageerror = null; port.close(); port = undefined; remove(); }
    // A handoff already queued by preload must still have its endpoint closed.
    // The bounded cleanup retains no callback if the handoff never arrives.
    window.removeEventListener('pagehide', dispose);
  };
  const handoff = (event: MessageEvent) => {
    if (event.source !== window || event.data?.version !== 'full-state-relay/1' || event.data?.id !== id) return;
    if (event.data.kind !== 'ready' || event.ports.length !== 1 || port) {
      for (const extra of event.ports) extra.close();
      if (active) failed('FULL_STATE_RELAY_HANDOFF'); return;
    }
    const received = event.ports[0]!;
    clearTimeout(handoffCleanup);
    if (!active) { received.close(); remove(); return; }
    port = received;
    port.onmessageerror = () => failed('FULL_STATE_RELAY_MESSAGE_ERROR');
    port.onmessage = ({ data }) => {
      if (!active || !port) return;
      if (!data || data.version !== 'full-state-relay/1' || data.kind !== 'state' || Reflect.ownKeys(data).length !== 4 || !Object.hasOwn(data, 'value') || !Number.isSafeInteger(data.serial) || data.serial !== serial + 1) { failed('FULL_STATE_RELAY_DELIVERY'); return; }
      serial = data.serial;
      // Consumer errors remain ordinary window errors. Retire this transport
      // message even when a callback throws; subsequent states still deliver.
      try { consumer!(data.value); }
      finally {
        if (active && port) {
          try { port.postMessage({ version: 'full-state-relay/1', kind: 'ack', serial }); }
          catch { failed('FULL_STATE_RELAY_SEND_FAILED'); }
        }
      }
    };
    port.start();
    try { port.postMessage({ version: 'full-state-relay/1', kind: 'ready' }); }
    catch { failed('FULL_STATE_RELAY_SEND_FAILED'); }
  };
  const handoffCleanup = setTimeout(remove, 5000);
  window.addEventListener('message', handoff);
  window.addEventListener('pagehide', dispose, { once: true });
  return dispose;
}

/** Preserve the legacy full independent callback values without bridge copying. */
export function subscribeFullRuntimeState(
  listener: (value: RuntimeSessionSummary) => void,
  subscribe: (publish: (value: RuntimeSessionSummary) => void) => () => void,
) {
  const channel = new MessageChannel(), id = crypto.randomUUID();
  let unsubscribe = () => {}, cancelReceiver = () => {};
  const dispose = () => owner.close();
  const owner = new FullStateRelayOwner<RuntimeSessionSummary>(channel.port1, (reason) => {
    window.removeEventListener('pagehide', dispose);
    unsubscribe(); cancelReceiver();
    if (reason) contextBridge.executeInMainWorld({ func: (message: string) => {
      // An exception from Electron's serialized script can become "Script
      // error." at the window boundary. Preserve the explicit failure code.
      const event = new ErrorEvent('error', { message, error: Error(message), cancelable: true });
      if (window.dispatchEvent(event)) console.error(message);
    }, args: [reason] });
  });
  try {
    cancelReceiver = contextBridge.executeInMainWorld({ func: installReceiver, args: [id, listener, (reason: string) => owner.close(reason)] });
    window.addEventListener('pagehide', dispose, { once: true });
    window.postMessage({ version: 'full-state-relay/1', kind: 'ready', id }, '*', [channel.port2]);
    unsubscribe = subscribe(value => owner.publish(value));
    if (!owner.work.active) unsubscribe();
    return dispose;
  } catch (error) { channel.port2.close(); dispose(); throw error; }
}
