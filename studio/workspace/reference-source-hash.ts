import { createHash } from 'node:crypto';
import { closeSync, openSync, readSync } from 'node:fs';
import { StringDecoder } from 'node:string_decoder';
import { isUtf8 } from 'node:buffer';

/** Hash the same decoded text as readFileSync(path, 'utf8'), without retaining
 * a whole source string. The caller owns scratch capacity, never cached bytes. */
export function referenceSourceFileHash(path: string, scratch: Uint8Array): string {
  if (!scratch.byteLength) throw Error('REFERENCE_HASH_EMPTY_SCRATCH');
  const fd = openSync(path, 'r');
  try {
    const hash = createHash('sha256');
    let decoder: StringDecoder | undefined;
    let carry: Uint8Array | undefined, carried = 0, required = 0;
    const decode = (bytes: Uint8Array) => {
      decoder ??= new StringDecoder('utf8');
      hash.update(decoder.write(bytes));
    };
    for (;;) {
      const count = readSync(fd, scratch, 0, scratch.byteLength, null);
      if (!count) break;
      let bytes = scratch.subarray(0, count);
      if (decoder) { decode(bytes); continue; }
      if (carried) {
        const take = Math.min(required - carried, bytes.length);
        carry!.set(bytes.subarray(0, take), carried);
        carried += take; bytes = bytes.subarray(take);
        if (carried < required) continue;
        const complete = carry!.subarray(0, carried);
        if (isUtf8(complete)) hash.update(complete);
        else decode(complete);
        carried = 0;
        if (decoder) { decode(bytes); continue; }
      }
      if (isUtf8(bytes)) { hash.update(bytes); continue; }
      // A valid prefix can end inside one UTF8 scalar. Retain only those bytes
      // before the caller reuses its scratch; never retain a view into scratch.
      let lead = bytes.length - 1;
      while (lead >= 0 && bytes.length - lead <= 3 && (bytes[lead]! & 0xc0) === 0x80) lead--;
      const first = bytes[lead] ?? 0;
      required = first >= 0xc2 && first <= 0xdf ? 2 :
        first >= 0xe0 && first <= 0xef ? 3 : first >= 0xf0 && first <= 0xf4 ? 4 : 0;
      if (lead >= 0 && required > bytes.length - lead && isUtf8(bytes.subarray(0, lead))) {
        hash.update(bytes.subarray(0, lead));
        carry ??= new Uint8Array(4);
        carried = bytes.length - lead; carry.set(bytes.subarray(lead));
      } else decode(bytes);
    }
    // Malformed/truncated sequences retain readFileSync('utf8') replacement
    // semantics. Once malformed input is found, use the original decoder path.
    if (carried) decode(carry!.subarray(0, carried));
    if (decoder) hash.update(decoder.end());
    return hash.digest('hex');
  } finally { closeSync(fd); }
}
