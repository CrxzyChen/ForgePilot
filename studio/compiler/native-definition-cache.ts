/** Bounded immutable source-derived values. Validation runs before every reuse. */
export class NativeDefinitionCache<T, ValidationContext = undefined> {
  readonly #entries = new Map<
    string,
    { value: T; valid: (context?: ValidationContext) => boolean; bytes: number }
  >();
  #bytes = 0;
  #hits = 0;
  #loads = 0;
  #evictions = 0;
  readonly maxEntries: number;
  readonly maxBytes: number;
  constructor(maxEntries = 4, maxBytes = 8 * 1024 * 1024) {
    this.maxEntries = maxEntries;
    this.maxBytes = maxBytes;
    if (
      !Number.isSafeInteger(maxEntries) ||
      maxEntries < 1 ||
      maxEntries > 4 ||
      !Number.isSafeInteger(maxBytes) ||
      maxBytes < 1 ||
      maxBytes > 8 * 1024 * 1024
    )
      throw Error('Invalid native definition cache budget.');
  }
  get work() {
    return {
      hits: this.#hits,
      loads: this.#loads,
      evictions: this.#evictions,
      entries: this.#entries.size,
      chargedBytes: this.#bytes,
    };
  }
  #remove(key: string) {
    const old = this.#entries.get(key);
    if (old) {
      this.#entries.delete(key);
      this.#bytes -= old.bytes;
      this.#evictions++;
    }
  }
  get(
    key: string,
    load: () => { value: T; valid: (context?: ValidationContext) => boolean; metadataBytes: number },
    context?: ValidationContext,
  ): T {
    const old = this.#entries.get(key);
    if (old) {
      try {
        if (old.valid(context)) {
          this.#hits++;
          this.#entries.delete(key);
          this.#entries.set(key, old);
          return old.value;
        }
      } catch (error) {
        this.#remove(key);
        throw error;
      }
      this.#remove(key);
    }
    this.#loads++;
    const entry = load();
    let bytes = entry.metadataBytes + 2 * key.length + 256;
    const pending: unknown[] = [entry.value];
    const objects = new Set<object>();
    while (pending.length && bytes <= this.maxBytes) {
      const value = pending.pop();
      if (typeof value === 'string') bytes += 32 + 2 * value.length;
      else if (value && typeof value === 'object') {
        if (objects.has(value)) continue;
        objects.add(value);
        bytes += 64;
        for (const name of Object.keys(value)) {
          bytes += 32 + 2 * name.length;
          if (bytes > this.maxBytes) break;
          pending.push((value as Record<string, unknown>)[name]);
        }
      } else bytes += 16;
    }
    // Oversized definitions remain caller-owned; never install an unbounded entry.
    if (bytes > this.maxBytes) return entry.value;
    for (const object of objects) Object.freeze(object);
    while (
      this.#entries.size >= this.maxEntries ||
      this.#bytes + bytes > this.maxBytes
    )
      this.#remove(this.#entries.keys().next().value!);
    this.#entries.set(key, { value: entry.value, valid: entry.valid, bytes });
    this.#bytes += bytes;
    return entry.value;
  }
}
