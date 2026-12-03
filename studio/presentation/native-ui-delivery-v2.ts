import type { NativeUiDeliveryV2 } from "../contracts/native-ui-session-v2.ts";
import type { NativeUiPublicationV2 } from "../contracts/native-ui-publication-v2.ts";
import { ProjectError } from "../contracts/project.ts";

/** UI2 deltas cannot coalesce: each baseSequence names the last applied frame.
 * The host owns bounded command admission and timeout; this port retains one
 * publication until its exact watcher acknowledgement or cancellation. */
export class NativeUiPublicationDeliveryV2 {
  #token: string | undefined;
  #ready = false;
  #pending:
    | { token: string; sequence: number; finish(error?: unknown): void }
    | undefined;
  readonly #send: (value: NativeUiPublicationV2) => void;
  constructor(send: (value: NativeUiPublicationV2) => void) {
    this.#send = send;
  }
  get work() {
    return { inFlight: this.#pending ? 1 : 0 };
  }
  watch(token: string | undefined) {
    if (token === this.#token) return;
    this.#pending?.finish(
      new ProjectError("NATIVE_UI_DELIVERY_RETIRED", "UI2 consumer retired."),
    );
    this.#token = token;
    this.#ready = false;
  }
  unwatch(token: string) {
    if (this.#token === token) this.watch(undefined);
  }
  ack(token: string, sequence: number) {
    if (this.#pending?.token === token && this.#pending.sequence === sequence)
      this.#pending.finish();
  }
  readonly push: NativeUiDeliveryV2 = (value, signal) => {
    if (signal.aborted)
      throw new ProjectError("NATIVE_UI_DELIVERY_RETIRED", "UI2 host retired.");
    // No consumer: the host still commits its retained state. A future consumer
    // begins with an explicit reset snapshot, never a missing-base delta.
    if (value.token !== this.#token || (!this.#ready && !value.reset)) return;
    if (this.#pending)
      throw new ProjectError(
        "NATIVE_UI_DELIVERY_CAPACITY",
        "One UI2 publication may be in flight.",
      );
    return new Promise<void>((resolve, reject) => {
      const finish = (error?: unknown) => {
        if (this.#pending !== pending) return;
        this.#pending = undefined;
        signal.removeEventListener("abort", abort);
        if (error) reject(error);
        else {
          this.#ready = true;
          resolve();
        }
      };
      const pending = { token: value.token, sequence: value.sequence, finish };
      const abort = () =>
        finish(
          new ProjectError("NATIVE_UI_DELIVERY_RETIRED", "UI2 host retired."),
        );
      this.#pending = pending;
      signal.addEventListener("abort", abort, { once: true });
      try {
        if (signal.aborted) abort();
        else this.#send(value);
      } catch (error) {
        finish(error);
      }
    });
  };
}
