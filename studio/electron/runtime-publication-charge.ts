import { isTransferredNativeRenderData, transferredNativeRenderScalarCharge } from '../presentation/native-render-bridge.ts';

/** Conservative transport accounting. Does not serialize, copy buffers or retain DTOs. */
export class RuntimePublicationCharge {
  readonly #frozen = new WeakMap<object, { bytes: number; height: number }>();
  measure(value: unknown, limit: number): { bytes: number; visited: number } {
    let visited = 0;
    const path = new WeakSet<object>();
    // Recursive calls return bytes directly. These scratch scalars belong to
    // this invocation, including when a proxy trap reenters measure().
    let childHeight = 0,
      childImmutable = true;
    const bounded = (n: number) => {
      if (!Number.isSafeInteger(n) || n > limit)
        throw Error("RUNTIME_PORT_MESSAGE_BYTES");
      return n;
    };
    const walk = (v: unknown, depth: number): number => {
      if (++visited > 131072 || depth > 128)
        throw Error("RUNTIME_PORT_CHARGE_LIMIT");
      if (
        v === null ||
        v === undefined ||
        typeof v === "boolean" ||
        typeof v === "number"
      ) {
        childHeight = 0;
        childImmutable = true;
        return 8;
      }
      if (typeof v === "string") {
        childHeight = 0;
        childImmutable = true;
        return bounded(16 + v.length * 2);
      }
      if (typeof v !== "object") throw Error("RUNTIME_PORT_CHARGE_VALUE");
      if (v instanceof ArrayBuffer) {
        childHeight = 0;
        childImmutable = false;
        return bounded(32 + v.byteLength);
      }
      if (ArrayBuffer.isView(v)) {
        if (!(v.buffer instanceof ArrayBuffer))
          throw Error("RUNTIME_PORT_CHARGE_VALUE");
        childHeight = 0;
        childImmutable = false;
        return bounded(64 + v.buffer.byteLength);
      }
      const proto = Object.getPrototypeOf(v);
      if (!Array.isArray(v) && proto !== Object.prototype && proto !== null)
        throw Error("RUNTIME_PORT_CHARGE_VALUE");
      if (path.has(v)) throw Error("RUNTIME_PORT_CHARGE_CYCLE");
      const cached = this.#frozen.get(v);
      if (cached) {
        if (depth + cached.height > 128)
          throw Error("RUNTIME_PORT_CHARGE_LIMIT");
        childHeight = cached.height;
        childImmutable = true;
        return bounded(cached.bytes);
      }
      const scalar = transferredNativeRenderScalarCharge(v);
      if (scalar && scalar.bytes <= limit && depth + scalar.height <= 128 && visited + scalar.values <= 131072) {
        // Preserve the original logical visit count and cache entry. If any
        // boundary could fail, the original walk below decides error ordering.
        visited += scalar.values;
        childHeight = scalar.height;
        childImmutable = true;
        this.#frozen.set(v, scalar);
        return bounded(scalar.bytes);
      }
      path.add(v);
      let bytes = 32,
        height = 0,
        immutable = Object.isFrozen(v);
      const transferred = isTransferredNativeRenderData(v);
      try {
        for (const key of Object.keys(v)) {
          let child: unknown;
          if (transferred) {
            // The installed Worker receiver owns this detached data graph;
            // structured clone removed accessors before its recursive freeze.
            child = (v as Record<string, unknown>)[key];
          } else {
            const field = Object.getOwnPropertyDescriptor(v, key)!;
            if (!("value" in field)) throw Error("RUNTIME_PORT_CHARGE_ACCESSOR");
            child = field.value;
          }
          bytes = bounded(bytes + 16 + key.length * 2);
          const childBytes = walk(child, depth + 1);
          bytes = bounded(bytes + childBytes);
          height = Math.max(height, childHeight + 1);
          immutable &&= childImmutable;
        }
      } finally {
        path.delete(v);
      }
      if (immutable) this.#frozen.set(v, { bytes, height });
      childHeight = height;
      childImmutable = immutable;
      return bytes;
    };
    return { bytes: walk(value, 0), visited };
  }
}
