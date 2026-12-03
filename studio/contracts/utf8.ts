/** UTF-8 accounting without an encoded payload allocation or host globals. */
export function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (let i = 0; i < value.length; i++) {
    const unit = value.charCodeAt(i);
    if (unit < 0x80) bytes++;
    else if (unit < 0x800) bytes += 2;
    else if (unit >= 0xd800 && unit <= 0xdbff &&
      value.charCodeAt(i + 1) >= 0xdc00 && value.charCodeAt(i + 1) <= 0xdfff) {
      bytes += 4;
      i++;
    } else bytes += 3; // Includes replacement of an unpaired UTF-16 surrogate.
  }
  return bytes;
}

/** Fatal UTF-8 decoding, including TextDecoder's default leading-BOM removal. */
export function decodeUtf8Fatal(bytes: Uint8Array): string {
  const invalid = (): never => { throw new TypeError('Invalid UTF-8 input.'); };
  const parts: string[] = [], units: number[] = [];
  let i = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
  while (i < bytes.length) {
    const first = bytes[i++];
    let scalar: number;
    if (first < 0x80) scalar = first;
    else {
      const trailing = first >= 0xc2 && first <= 0xdf ? 1 :
        first >= 0xe0 && first <= 0xef ? 2 :
          first >= 0xf0 && first <= 0xf4 ? 3 : invalid();
      if (i + trailing > bytes.length) invalid();
      const second = bytes[i];
      if ((first === 0xe0 && second < 0xa0) ||
        (first === 0xed && second >= 0xa0) ||
        (first === 0xf0 && second < 0x90) ||
        (first === 0xf4 && second >= 0x90)) invalid();
      scalar = first & (trailing === 1 ? 0x1f : trailing === 2 ? 0x0f : 0x07);
      for (const end = i + trailing; i < end; i++) {
        const next = bytes[i];
        if ((next & 0xc0) !== 0x80) invalid();
        scalar = (scalar << 6) | (next & 0x3f);
      }
    }
    if (scalar <= 0xffff) units.push(scalar);
    else {
      scalar -= 0x10000;
      units.push(0xd800 + (scalar >> 10), 0xdc00 + (scalar & 0x3ff));
    }
    // Bound spread arguments and intermediate UTF-16 storage for full frames.
    if (units.length >= 4096) { parts.push(String.fromCharCode(...units)); units.length = 0; }
  }
  if (units.length) parts.push(String.fromCharCode(...units));
  return parts.join('');
}
