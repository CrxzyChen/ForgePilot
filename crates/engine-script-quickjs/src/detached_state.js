// The target has the same null prototype and own data descriptors as the eager
// SDK conversion. A Boolean read can finish before constructing nested rows.
// The serialized snapshot lives in the guest heap and never refers to live World state.
((flags, encoded) => {
  const target = Object.create(null);
  function restore(value) {
    if (value === null || typeof value !== "object") return value;
    if (!Array.isArray(value)) Object.setPrototypeOf(value, null);
    for (const key of Object.keys(value)) restore(value[key]);
    return value;
  }
  function hydrate() {
    if (encoded === null) return;
    const full = restore(JSON.parse(encoded));
    Object.defineProperties(target, Object.getOwnPropertyDescriptors(full));
    encoded = null;
  }
  const handler = Object.create(null);
  handler.get = (obj, key, receiver) => {
    if (encoded !== null && Object.hasOwn(flags, key)) return flags[key];
    hydrate();
    return Reflect.get(obj, key, receiver);
  };
  for (const op of ["has", "ownKeys", "getOwnPropertyDescriptor", "defineProperty",
                    "deleteProperty", "set", "setPrototypeOf", "preventExtensions"]) {
    handler[op] = (...args) => { hydrate(); return Reflect[op](...args); };
  }
  return new Proxy(target, handler);
})
