import type { RuntimeAssetReference } from "../../contracts/runtime-session-protocol.ts";
import type { NativeImageResource } from "../native-image-resource.ts";

type Entry = {
  key: string;
  path: string;
  hash: string;
  state: "pending" | "running" | "ready" | "failed";
  url?: string;
  bytes?: number;
};
/** Disposable, revision-keyed image view. No per-frame reads or public handles. */
export class NativeImageResourceLoader {
  readonly #entries = new Map<string, Entry>();
  #active = 0;
  #disposed = false;
  error: string | undefined;
  private readonly read: (
    path: string,
    hash: string,
  ) => Promise<NativeImageResource>;
  private readonly changed: () => void;
  private readonly urls: {
    create: (image: NativeImageResource) => string;
    revoke: (url: string) => void;
  };
  constructor(
    read: (path: string, hash: string) => Promise<NativeImageResource>,
    changed: () => void,
    urls: {
      create: (image: NativeImageResource) => string;
      revoke: (url: string) => void;
    },
  ) {
    this.read = read;
    this.changed = changed;
    this.urls = urls;
  }
  static selects(this: void, resource: RuntimeAssetReference) {
    return (
      resource.kind === "image" && /\.(png|jpe?g)$/iu.test(resource.projectPath)
    );
  }
  setTargets(resources: RuntimeAssetReference[]) {
    if (this.#disposed) return;
    const targets = new Map<string, RuntimeAssetReference>();
    for (const resource of resources.filter(
      NativeImageResourceLoader.selects,
    )) {
      const hash = resource.derivedHash ?? resource.sourceHash;
      if (
        !/^[a-f0-9]{64}$/u.test(hash) ||
        (targets.size >= 1024 && !targets.has(hash))
      ) {
        this.error = "NATIVE_IMAGE_RESOURCE_IDENTITY_OR_CAPACITY";
        this.changed();
        return;
      }
      targets.set(hash, resource);
    }
    for (const [key, entry] of this.#entries)
      if (!targets.has(key)) {
        if (entry.url) this.urls.revoke(entry.url);
        this.#entries.delete(key);
      }
    let changed = false;
    for (const [key, resource] of targets)
      if (!this.#entries.has(key)) {
        this.#entries.set(key, {
          key,
          path: resource.projectPath,
          hash: key,
          state: "pending",
        });
        changed = true;
      }
    if (changed || [...this.#entries.values()].every(entry => entry.state !== 'failed')) this.error = undefined;
    this.pump();
  }
  sources(resources: RuntimeAssetReference[]) {
    return Object.fromEntries(
      resources
        .filter(NativeImageResourceLoader.selects)
        .flatMap((resource) => {
          const entry = this.#entries.get(
            resource.derivedHash ?? resource.sourceHash,
          );
          return entry?.state === "ready"
            ? [[resource.projectPath, entry.url!]]
            : [];
        }),
    );
  }
  dispose() {
    this.#disposed = true;
    for (const entry of this.#entries.values())
      if (entry.url) this.urls.revoke(entry.url);
    this.#entries.clear();
  }
  retry() {
    if (this.#disposed) return;
    this.error = undefined;
    for (const entry of this.#entries.values())
      if (entry.state === "failed") entry.state = "pending";
    this.pump();
  }
  private pump() {
    while (!this.#disposed && this.#active < 2) {
      const entry = [...this.#entries.values()].find(
        (e) => e.state === "pending",
      );
      if (!entry) break;
      entry.state = "running";
      this.#active++;
      void this.read(entry.path, entry.hash)
        .then((image) => {
          if (this.#disposed || this.#entries.get(entry.key) !== entry) return;
          const resident = [...this.#entries.values()].reduce(
            (n, e) => n + (e.bytes ?? 0),
            0,
          );
          if (
            resident + image.bytes.byteLength > 256 * 1024 * 1024 ||
            image.width > 4096 ||
            image.height > 4096 ||
            image.width < 1 ||
            image.height < 1
          )
            throw Error("NATIVE_IMAGE_RESOURCE_RESIDENCY_BUDGET");
          entry.bytes = image.bytes.byteLength;
          entry.url = this.urls.create(image);
          entry.state = "ready";
          this.changed();
        })
        .catch((error: unknown) => {
          if (this.#disposed || this.#entries.get(entry.key) !== entry) return;
          entry.state = "failed";
          this.error = `${entry.path}: ${String(error)}`;
          this.changed();
        })
        .finally(() => {
          this.#active--;
          this.pump();
        });
    }
  }
}
