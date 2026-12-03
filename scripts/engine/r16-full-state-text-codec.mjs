// EXPERIMENT ONLY: native structured-clone remains the product transport.
// Plain data graphs preserve aliases, cycles, holes, undefined and number bits.
// Unsupported object types/accessors fail; no generic product admission claim.
export function encodeState(value) {
  const nodes = [], ids = new Map();
  const undefinedValue = [-1], negativeZero = [-4];
  function encode(v) {
    if (v === undefined) return undefinedValue;
    if (typeof v === 'number') {
      if (Object.is(v, -0)) return negativeZero;
      if (!Number.isFinite(v)) return [-2, String(v)];
      return v;
    }
    if (typeof v === 'bigint') return [-3, String(v)];
    if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
    if (typeof v !== 'object') throw Error('TEXT_CODEC_UNSUPPORTED_VALUE');
    if (ids.has(v)) return [ids.get(v)];
    const array = Array.isArray(v), proto = Object.getPrototypeOf(v);
    if (!array && proto !== Object.prototype && proto !== null) throw Error('TEXT_CODEC_UNSUPPORTED_OBJECT');
    const id = nodes.length, fields = [];
    ids.set(v, id); nodes.push([array ? v.length : -1, fields]);
    for (const key of Object.keys(v)) {
      const descriptor = Object.getOwnPropertyDescriptor(v, key);
      if (!descriptor || !Object.hasOwn(descriptor, 'value')) throw Error('TEXT_CODEC_UNSUPPORTED_ACCESSOR');
      fields.push(key, encode(descriptor.value));
    }
    return [id];
  }
  const root = encode(value);
  return JSON.stringify([root, nodes]);
}

export function decodeState(text) {
  const [root, nodes] = JSON.parse(text);
  const copies = nodes.map(([length]) => length < 0 ? {} : new Array(length));
  function decode(v) {
    if (!Array.isArray(v)) return v;
    if (v[0] >= 0) return copies[v[0]];
    if (v[0] === -1) return undefined;
    if (v[0] === -2) return Number(v[1]);
    if (v[0] === -3) return BigInt(v[1]);
    if (v[0] === -4) return -0;
    throw Error('TEXT_CODEC_INVALID_TAG');
  }
  for (let i = 0; i < nodes.length; i++) {
    const fields = nodes[i][1];
    for (let j = 0; j < fields.length; j += 2)
      Object.defineProperty(copies[i], fields[j], {value: decode(fields[j+1]), enumerable: true, writable: true, configurable: true});
  }
  return decode(root);
}
