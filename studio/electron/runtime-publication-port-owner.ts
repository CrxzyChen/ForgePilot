import type { RuntimePublicationDelivery } from "../workspace/native-runtime-controller-transport.ts";
import { ControllerPortLayoutEncoder } from "./runtime-controller-port-layout.ts";
import { RuntimePublicationCharge } from "./runtime-publication-charge.ts";

export const publicationPortLimits = Object.freeze({
  messages: 256,
  messageBytes: 4 * 1024 * 1024,
  pendingBytes: 64 * 1024 * 1024,
  oldestMs: 5000,
});
export interface PublicationPortClock {
  now(): number;
  set(callback: () => void, ms: number): unknown;
  clear(timer: unknown): void;
}
export type PublicationPortOptions = {
  clock?: PublicationPortClock;
  limits?: Partial<typeof publicationPortLimits>;
};
export type PublicationPortTerminal = {
  version: "runtime-publication-terminal/1";
  reason: string;
  outcome: "unconfirmed";
  firstSerial: number | null;
  lastSerial: number | null;
  count: number;
  chargedBytes: number;
  oldestAgeMs: number;
  deadlineLatenessMs: number;
};
const hostClock: PublicationPortClock = {
  now: () => performance.now(),
  set: (callback, ms) => {
    const timer = setTimeout(callback, ms);
    timer.unref();
    return timer;
  },
  clear: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
};

export interface RuntimePublicationPort {
  postMessage(value: unknown): void;
  start(): void;
  close(): void;
  on(event: "message", listener: (event: { data: unknown }) => void): unknown;
  on(event: "close", listener: () => void): unknown;
  removeListener(
    event: "message",
    listener: (event: { data: unknown }) => void,
  ): unknown;
  removeListener(event: "close", listener: () => void): unknown;
}
const version = "runtime-publication-port/1";
/** The native queue is bounded by acknowledgments; no second JS queue exists. */
export class RuntimePublicationPortOwner {
  readonly #layout = new ControllerPortLayoutEncoder();
  readonly #charge = new RuntimePublicationCharge();
  readonly #clock: PublicationPortClock;
  readonly #limits: typeof publicationPortLimits;
  readonly #outstanding: { serial: number; bytes: number; sentAt: number }[] =
    [];
  #pendingBytes = 0;
  #peakBytes = 0;
  #chargedNodes = 0;
  #timer: unknown;
  #terminal: PublicationPortTerminal | undefined;
  readonly #port: RuntimePublicationPort;
  readonly #owner: {
    alive(): boolean;
    refresh(): void;
    retired(reason: string, terminal: PublicationPortTerminal): void;
  };
  #closed = false;
  #ready = false;
  #sent = 0;
  #acknowledged = 0;
  #request = 0;
  constructor(
    port: RuntimePublicationPort,
    owner: {
      alive(): boolean;
      refresh(): void;
      retired(reason: string, terminal: PublicationPortTerminal): void;
    },
    options: PublicationPortOptions = {},
  ) {
    this.#clock = options.clock ?? hostClock;
    this.#limits = Object.freeze({
      ...publicationPortLimits,
      ...options.limits,
    });
    if (
      Object.values(this.#limits).some(
        (n) => !Number.isSafeInteger(n) || n <= 0,
      ) ||
      this.#limits.messages > 256 ||
      this.#limits.messageBytes > this.#limits.pendingBytes
    )
      throw Error("RUNTIME_PORT_LIMITS");
    this.#port = port;
    this.#owner = owner;
    port.on("message", this.#receive);
    port.on("close", this.#disconnected);
    port.start();
  }
  get work() {
    return {
      closed: this.#closed,
      ready: this.#ready,
      sent: this.#sent,
      acknowledged: this.#acknowledged,
      pending: this.#outstanding.length,
      capacity: this.#limits.messages,
      pendingChargedBytes: this.#pendingBytes,
      peakChargedBytes: this.#peakBytes,
      capacityChargedBytes: this.#limits.pendingBytes,
      messageCapacityBytes: this.#limits.messageBytes,
      oldestAgeMs: this.#outstanding.length
        ? Math.max(0, this.#clock.now() - this.#outstanding[0]!.sentAt)
        : 0,
      oldestLimitMs: this.#limits.oldestMs,
      chargedNodes: this.#chargedNodes,
      layout: this.#layout.work,
      terminal: this.#terminal,
    };
  }
  #expired() {
    if (this.#closed) return true;
    const oldest = this.#outstanding[0];
    if (oldest && this.#clock.now() - oldest.sentAt >= this.#limits.oldestMs) {
      this.close("RUNTIME_PORT_ACK_TIMEOUT");
      return true;
    }
    return false;
  }
  #arm() {
    if (this.#timer !== undefined) this.#clock.clear(this.#timer);
    this.#timer = undefined;
    const oldest = this.#outstanding[0];
    if (!oldest || this.#closed) return;
    this.#timer = this.#clock.set(
      () => {
        this.#timer = undefined;
        if (!this.#expired()) this.#arm();
      },
      Math.max(0, this.#limits.oldestMs - (this.#clock.now() - oldest.sentAt)),
    );
  }
  #disconnected = () => this.close("RUNTIME_PORT_DISCONNECTED");
  #receive = ({ data }: { data: unknown }) => {
    if (this.#expired()) return;
    if (!this.#owner.alive()) {
      this.close("RUNTIME_PORT_STALE");
      return;
    }
    try {
      if (!data || typeof data !== "object" || Array.isArray(data))
        throw Error("RUNTIME_PORT_CONTROL");
      const value = data as Record<string, unknown>;
      const field =
        value.kind === "ack"
          ? "serial"
          : value.kind === "refresh"
            ? "request"
            : "";
      if (
        !field ||
        value.version !== version ||
        Reflect.ownKeys(value).length !== 3 ||
        !["version", "kind", field].every((key) => Object.hasOwn(value, key)) ||
        !Number.isSafeInteger(value[field])
      )
        throw Error("RUNTIME_PORT_CONTROL");
      const number = value[field] as number;
      if (field === "serial") {
        if (number !== this.#acknowledged + 1 || number > this.#sent)
          throw Error("RUNTIME_PORT_ACK");
        this.#acknowledged = number;
        const retired = this.#outstanding.shift();
        if (!retired || retired.serial !== number)
          throw Error("RUNTIME_PORT_ACK");
        this.#pendingBytes -= retired.bytes;
        this.#arm();
      } else {
        if (number !== this.#request + 1) throw Error("RUNTIME_PORT_REFRESH");
        this.#request = number;
        this.#ready = true;
        this.#layout.clear();
        this.#owner.refresh();
        if (!this.#closed)
          this.#port.postMessage({
            version,
            kind: "refreshed",
            request: number,
          });
      }
    } catch (error) {
      this.close(
        error instanceof Error ? error.message : "RUNTIME_PORT_CONTROL",
      );
    }
  };
  publish(delivery: RuntimePublicationDelivery): void {
    if (this.#expired()) return;
    if (!this.#owner.alive()) {
      this.close("RUNTIME_PORT_STALE");
      return;
    }
    if (!this.#ready) return;
    if (this.#outstanding.length >= this.#limits.messages) {
      this.close("RUNTIME_PORT_OVERFLOW");
      return;
    }
    if (this.#sent === Number.MAX_SAFE_INTEGER) {
      this.close("RUNTIME_PORT_SEQUENCE_EXHAUSTED");
      return;
    }
    let message: unknown, charge: { bytes: number; visited: number };
    try {
      const serial = this.#sent + 1;
      message = {
        version,
        kind: "publication",
        serial,
        delivery: this.#layout.encode(delivery, serial),
      };
      charge = this.#charge.measure(message, this.#limits.messageBytes);
      this.#chargedNodes += charge.visited;
      if (this.#pendingBytes + charge.bytes > this.#limits.pendingBytes) {
        this.close("RUNTIME_PORT_PENDING_BYTES");
        return;
      }
    } catch (error) {
      this.close(
        error instanceof Error ? error.message : "RUNTIME_PORT_CHARGE_VALUE",
      );
      return;
    }
    // Reserve before sending; only metadata stays in JS, never the publication.
    const serial = ++this.#sent;
    this.#outstanding.push({
      serial,
      bytes: charge.bytes,
      sentAt: this.#clock.now(),
    });
    this.#pendingBytes += charge.bytes;
    this.#peakBytes = Math.max(this.#peakBytes, this.#pendingBytes);
    try {
      this.#port.postMessage(message);
      if (this.#outstanding.length === 1) this.#arm();
    } catch {
      this.close("RUNTIME_PORT_SEND_FAILED");
    }
  }
  close(reason: string): void {
    if (this.#closed) return;
    this.#closed = true;
    const first = this.#outstanding[0],
      last = this.#outstanding.at(-1);
    const age = first ? Math.max(0, this.#clock.now() - first.sentAt) : 0;
    this.#terminal = {
      version: "runtime-publication-terminal/1",
      reason,
      outcome: "unconfirmed",
      firstSerial: first?.serial ?? null,
      lastSerial: last?.serial ?? null,
      count: this.#outstanding.length,
      chargedBytes: this.#pendingBytes,
      oldestAgeMs: age,
      deadlineLatenessMs: Math.max(0, age - this.#limits.oldestMs),
    };
    if (this.#timer !== undefined) this.#clock.clear(this.#timer);
    this.#timer = undefined;
    this.#outstanding.length = 0;
    this.#pendingBytes = 0;
    this.#layout.clear();
    this.#port.removeListener("message", this.#receive);
    this.#port.removeListener("close", this.#disconnected);
    this.#port.close();
    this.#owner.retired(reason, this.#terminal);
  }
}
