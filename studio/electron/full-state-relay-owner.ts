type RelayPort = Pick<MessagePort, 'postMessage' | 'start' | 'close' | 'onmessage' | 'onmessageerror'>;
/** Owns the native queue; acknowledgments bound pending complete snapshots. */
export class FullStateRelayOwner<T> {
  readonly #port: RelayPort;
  readonly #retired: (reason?: string) => void;
  #active = true;
  #ready = false;
  #sent = 0;
  #acknowledged = 0;
  #readyTimer: ReturnType<typeof setTimeout>;
  #ackTimer: ReturnType<typeof setTimeout> | undefined;
  constructor(port: RelayPort, retired: (reason?: string) => void) {
    this.#port = port; this.#retired = retired;
    port.onmessage = ({ data }) => {
      if (!this.#active) return;
      if (!data || typeof data !== 'object' || Array.isArray(data) || data.version !== 'full-state-relay/1' || !Object.hasOwn(data, 'version') || !Object.hasOwn(data, 'kind')) { this.close('FULL_STATE_RELAY_CONTROL'); return; }
      if (data.kind === 'ready' && Reflect.ownKeys(data).length === 2 && !this.#ready) {
        this.#ready = true; clearTimeout(this.#readyTimer); return;
      }
      if (data.kind !== 'ack' || !this.#ready || Reflect.ownKeys(data).length !== 3 || !Object.hasOwn(data, 'serial') || !Number.isSafeInteger(data.serial) || data.serial !== this.#acknowledged + 1 || data.serial > this.#sent) { this.close('FULL_STATE_RELAY_ACK'); return; }
      this.#acknowledged = data.serial;
      clearTimeout(this.#ackTimer); this.#ackTimer = undefined; this.#watchAcknowledgments();
    };
    port.onmessageerror = () => this.close('FULL_STATE_RELAY_MESSAGE_ERROR');
    this.#readyTimer = setTimeout(() => this.close('FULL_STATE_RELAY_HANDOFF_TIMEOUT'), 5000);
    port.start();
  }
  get work() { return { active: this.#active, ready: this.#ready, sent: this.#sent, acknowledged: this.#acknowledged, pending: this.#sent - this.#acknowledged, capacity: 256 }; }
  #watchAcknowledgments() {
    if (this.#active && this.#sent > this.#acknowledged && !this.#ackTimer)
      this.#ackTimer = setTimeout(() => this.close('FULL_STATE_RELAY_ACK_TIMEOUT'), 5000);
  }
  publish(value: T) {
    if (!this.#active) return;
    if (this.#sent - this.#acknowledged >= 256) { this.close('FULL_STATE_RELAY_OVERFLOW'); return; }
    if (this.#sent === Number.MAX_SAFE_INTEGER) { this.close('FULL_STATE_RELAY_SEQUENCE_EXHAUSTED'); return; }
    try { this.#port.postMessage({ version: 'full-state-relay/1', kind: 'state', serial: ++this.#sent, value }); this.#watchAcknowledgments(); }
    catch { this.close('FULL_STATE_RELAY_SEND_FAILED'); }
  }
  close(reason?: string) {
    if (!this.#active) return;
    this.#active = false; clearTimeout(this.#readyTimer); clearTimeout(this.#ackTimer); this.#ackTimer = undefined;
    this.#port.onmessage = null; this.#port.onmessageerror = null; this.#port.close(); this.#retired(reason);
  }
}
