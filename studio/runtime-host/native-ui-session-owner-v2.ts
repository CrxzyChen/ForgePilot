import {readNativeUiProjectSource,type NativeUiProjectSource} from '../compiler/native-ui-project-source.ts';
import { ProjectError } from "../contracts/project.ts";
import type { NativeUiCommandV2 } from "../contracts/native-ui-session-v2.ts";
import type { NativeUiLayoutSourceV2 } from "../compiler/native-ui-prepared-source-v2.ts";
import {
  readNativeUiResourceSourceV2,
  type NativeUiResourceSourceV2,
} from "../compiler/native-ui-resource-source-v2.ts";
import { copyNativeUiPairV2 } from "../resource-validation/native-ui-command-v2.ts";
import { NativeUiHostV2 } from "./native-ui-host-v2.ts";

type Options = Omit<Parameters<typeof NativeUiHostV2.open>[0], "signal">;
/** Runtime-owned UI2 lifecycle. A replacement awaits retirement of the old
 * process; old semantic tokens cannot redirect calls to the replacement. */
export class NativeUiSessionOwnerV2 {
  readonly #options: Options;
  #epoch = 0;
  #host: NativeUiHostV2 | undefined;
  #abort: AbortController | undefined;
  #opening: Promise<NativeUiHostV2> | undefined;
  #closing: Promise<void> = Promise.resolve();
  constructor(options: Options) {
    this.#options = { ...options };
  }
  get summary() {
    return this.#host && !this.#host.summary.closed
      ? this.#host.summary
      : undefined;
  }
  owns(token: string) {
    return this.summary?.token === token;
  }
  async open(
    source: NativeUiLayoutSourceV2,
    viewport: readonly [number, number],
  ) {
    return this.#open(source, viewport);
  }
  async openWithResources(
    source: NativeUiResourceSourceV2,
    viewport: readonly [number, number],
  ) {
    const admitted = readNativeUiResourceSourceV2(source);
    return this.#open(admitted.layout, viewport, admitted);
  }
  async openWithProjectResources(source:NativeUiProjectSource,viewport:readonly [number,number]) {
    const admitted=readNativeUiProjectSource(source);
    return this.#open(admitted.layout,viewport,undefined,admitted);
  }
  async #open(
    source: NativeUiLayoutSourceV2,
    viewport: readonly [number, number],
    resources?: NativeUiResourceSourceV2,
    project?: NativeUiProjectSource,
  ) {
    const size = copyNativeUiPairV2(viewport, true);
    const closing = this.close();
    const epoch = this.#epoch;
    await closing;
    if (epoch !== this.#epoch) throw this.#stale();
    const abort = new AbortController();
    this.#abort = abort;
    const opening = project ? NativeUiHostV2.openWithProjectResources({...this.#options,signal:abort.signal},project,size) : resources
      ? NativeUiHostV2.openWithResources(
          { ...this.#options, signal: abort.signal },
          resources,
          size,
        )
      : NativeUiHostV2.open(
          { ...this.#options, signal: abort.signal },
          source,
          size,
        );
    this.#opening = opening;
    try {
      const host = await opening;
      if (epoch !== this.#epoch) {
        await host.dispose();
        throw this.#stale();
      }
      this.#host = host;
      return host.summary;
    } finally {
      if (this.#opening === opening) {
        this.#opening = undefined;
        this.#abort = undefined;
      }
    }
  }
  #stale() {
    return new ProjectError(
      "NATIVE_UI_SESSION_STALE",
      "UI2 session was closed or replaced.",
    );
  }
  async request(token: string, command: NativeUiCommandV2) {
    const host = this.#host;
    if (!host || !this.owns(token)) throw this.#stale();
    const result = await host.request(command);
    if (this.#host !== host) throw this.#stale();
    return result;
  }
  async closeToken(token: string) {
    if (!this.owns(token)) throw this.#stale();
    await this.close();
  }
  close(): Promise<void> {
    this.#epoch++;
    this.#abort?.abort();
    const host = this.#host,
      opening = this.#opening;
    this.#host = undefined;
    this.#opening = undefined;
    this.#abort = undefined;
    this.#closing = Promise.all([
      this.#closing,
      host?.dispose(),
      opening?.then(
        (value) => value.dispose(),
        () => {},
      ),
    ]).then(() => {});
    return this.#closing;
  }
}
