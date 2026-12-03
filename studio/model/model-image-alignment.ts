/** Lossless compatibility for embedded PNG views only. Native decoding still validates CRC/content. */
export function normalizeEmbeddedPngAlignment(input: Uint8Array) {
  const unchanged = { bytes: input, paddingBytes: 0 };
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (
    input.length < 20 ||
    input.length % 4 !== 0 ||
    signature.some((value, index) => input[index] !== value)
  )
    return unchanged;
  const view = new DataView(input.buffer, input.byteOffset, input.byteLength);
  let offset = 8;
  for (let chunks = 0; chunks < 4096 && offset + 12 <= input.length; chunks++) {
    const length = view.getUint32(offset, false);
    const end = offset + length + 12;
    if (end > input.length) return unchanged;
    const isEnd = view.getUint32(offset + 4, false) === 0x49454e44;
    if (isEnd) {
      const paddingBytes = input.length - end;
      if (length !== 0 || paddingBytes < 1 || paddingBytes > 3)
        return unchanged;
      for (let index = end; index < input.length; index++)
        if (input[index] !== 0) return unchanged;
      return { bytes: input.subarray(0, end), paddingBytes };
    }
    offset = end;
  }
  return unchanged;
}
