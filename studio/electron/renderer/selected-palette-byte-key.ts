const decoder = new TextDecoder('latin1', { fatal: true, ignoreBOM: true });
function encode(bytes: Uint8Array): string {
  // A leading NUL prevents host decoder BOM probing from consuming input bytes.
  const input = new Uint8Array(bytes.byteLength + 1);
  input.set(bytes, 1);
  const value = decoder.decode(input);
  if (value.length !== input.length || value.charCodeAt(0) !== 0)
    throw Error('SELECTED_PALETTE_BYTE_ENCODING_UNAVAILABLE');
  return value.slice(1);
}
const alphabet = encode(Uint8Array.from({ length: 256 }, (_, i) => i));
// Definitions are admitted once on this actual host; keys never cross hosts.
if (alphabet.length !== 256 || new Set(alphabet).size !== 256)
  throw Error('SELECTED_PALETTE_BYTE_ENCODING_UNAVAILABLE');
for (let i = 0; i < 256; i++)
  if (encode(Uint8Array.of(i)) !== alphabet[i])
    throw Error('SELECTED_PALETTE_BYTE_ENCODING_UNAVAILABLE');

/** Exact private representation, not a hash. Call only after palette validation. */
export function selectedPaletteByteKey(bytes: Uint8Array): string {
  return encode(bytes);
}
