/** Syntax status equivalent to JSON.parse(Buffer.toString('utf8')), without
 * constructing text or values. UTF-8 replacement decoding preserves ASCII
 * delimiters/control bytes; other bytes are permitted only inside strings.
 * Storage is O(nesting depth), scanning is O(input bytes), with no depth cap. */
export function validJsonBytes(bytes: Uint8Array): boolean {
  const parents: number[] = [];
  // 0 root value; 1/2 array first/next value; 3 array separator;
  // 4/5 object first/next key; 6 colon; 7 object value; 8 separator; 9 done.
  let state = 0,
    i = 0;
  while (true) {
    while (
      i < bytes.length &&
      (bytes[i] === 32 || bytes[i] === 9 || bytes[i] === 10 || bytes[i] === 13)
    )
      i++;
    if (i === bytes.length) return state === 9 && parents.length === 0;
    const byte = bytes[i];
    if (
      (byte === 93 && (state === 1 || state === 3)) ||
      (byte === 125 && (state === 4 || state === 8))
    ) {
      state = parents.pop()!;
      i++;
      continue;
    }
    if (state === 3 || state === 8) {
      if (byte !== 44) return false;
      state = state === 3 ? 2 : 5;
      i++;
      continue;
    }
    if (state === 6) {
      if (byte !== 58) return false;
      state = 7;
      i++;
      continue;
    }
    if (state === 4 || state === 5) {
      if (byte !== 34) return false;
      i = stringEnd(bytes, i + 1);
      if (i < 0) return false;
      state = 6;
      continue;
    }
    if (state === 9) return false;
    state = state === 0 ? 9 : state === 7 ? 8 : 3;
    if (byte === 91 || byte === 123) {
      parents.push(state);
      state = byte === 91 ? 1 : 4;
      i++;
      continue;
    }
    if (byte === 34) {
      i = stringEnd(bytes, i + 1);
      if (i < 0) return false;
      continue;
    }
    if (
      byte === 116 &&
      bytes[i + 1] === 114 &&
      bytes[i + 2] === 117 &&
      bytes[i + 3] === 101
    ) {
      i += 4;
      continue;
    }
    if (
      byte === 102 &&
      bytes[i + 1] === 97 &&
      bytes[i + 2] === 108 &&
      bytes[i + 3] === 115 &&
      bytes[i + 4] === 101
    ) {
      i += 5;
      continue;
    }
    if (
      byte === 110 &&
      bytes[i + 1] === 117 &&
      bytes[i + 2] === 108 &&
      bytes[i + 3] === 108
    ) {
      i += 4;
      continue;
    }
    if (byte === 45) i++;
    if (bytes[i] === 48) i++;
    else {
      if (!(bytes[i]! >= 49 && bytes[i]! <= 57)) return false;
      do {
        i++;
      } while (digit(bytes[i]));
    }
    if (bytes[i] === 46) {
      i++;
      if (!digit(bytes[i])) return false;
      do {
        i++;
      } while (digit(bytes[i]));
    }
    if (bytes[i] === 101 || bytes[i] === 69) {
      i++;
      if (bytes[i] === 43 || bytes[i] === 45) i++;
      if (!digit(bytes[i])) return false;
      do {
        i++;
      } while (digit(bytes[i]));
    }
  }
}

function digit(byte: number | undefined): boolean {
  return byte !== undefined && byte >= 48 && byte <= 57;
}

function stringEnd(bytes: Uint8Array, start: number): number {
  for (let i = start; i < bytes.length; i++) {
    const byte = bytes[i]!;
    if (byte === 34) return i + 1;
    if (byte < 32) return -1;
    if (byte !== 92) continue;
    const escape = bytes[++i];
    if (
      escape === 34 ||
      escape === 92 ||
      escape === 47 ||
      escape === 98 ||
      escape === 102 ||
      escape === 110 ||
      escape === 114 ||
      escape === 116
    )
      continue;
    if (escape !== 117) return -1;
    const end = i + 4;
    while (i < end) {
      const hex = bytes[++i];
      if (
        hex === undefined ||
        !(
          (hex >= 48 && hex <= 57) ||
          (hex >= 65 && hex <= 70) ||
          (hex >= 97 && hex <= 102)
        )
      )
        return -1;
    }
  }
  return -1;
}
