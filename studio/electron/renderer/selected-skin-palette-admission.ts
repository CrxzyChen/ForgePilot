import { nativeControllerPaletteGroup, type NativeControllerPaletteFrame } from '../../animation/native-controller-palette.ts';
import { selectedPaletteByteKey } from './selected-palette-byte-key.ts';

declare const paletteBrand: unique symbol;
export type OwnedSelectedSkinPalette = { readonly [paletteBrand]: true };
type Admission = { key(): string; copy(): Uint8Array };
type Owned = { bytes: Uint8Array; admission?: Admission; work: { validated: number; encoded: number } };
const owned = new WeakMap<OwnedSelectedSkinPalette, Owned>();

function validate(bytes: Uint8Array, boneCount: number) {
  if (!Number.isInteger(boneCount) || boneCount < 1 || boneCount > 16384 || bytes.byteLength !== boneCount * 64)
    throw Error('Animation palette size mismatch');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let offset = 0; offset < bytes.byteLength; offset += 4) {
    const value = view.getFloat32(offset, true), slot = offset / 4 % 16;
    if (!Number.isFinite(value)) throw Error('Nonfinite animation palette');
    if ((slot === 3 || slot === 7 || slot === 11) && value !== 0 || slot === 15 && Math.abs(value - 1) > 1e-5)
      throw Error('Animation palette must be affine');
  }
}

/** Generic mutable bytes are always checked again. Only our private copy may
 * reuse admission. Neither branch exposes mutable bytes retained by a token. */
export function admitSelectedSkinPalette(palette: Uint8Array | OwnedSelectedSkinPalette, boneCount: number): Admission {
  const item = owned.get(palette as OwnedSelectedSkinPalette);
  if (!item) {
    if (!(palette instanceof Uint8Array)) throw Error('SELECTED_SKIN_PALETTE_OWNER_INVALID');
    validate(palette, boneCount);
    return { key: () => selectedPaletteByteKey(palette), copy: () => palette.slice() };
  }
  if (!Number.isInteger(boneCount) || boneCount < 1 || boneCount > 16384 || item.bytes.byteLength !== boneCount * 64)
    throw Error('Animation palette size mismatch');
  if (!item.admission) {
    validate(item.bytes, boneCount); item.work.validated++;
    let key: string | undefined;
    item.admission = Object.freeze({
      key: () => { if (key === undefined) { key = selectedPaletteByteKey(item.bytes); item.work.encoded++; } return key; },
      copy: () => item.bytes.slice(),
    });
  }
  return item.admission;
}

/** Owned by one model-plan batch, never by a viewport or global frame history. */
export function createControllerSkinPaletteBatch() {
  const frames = new Map<NativeControllerPaletteFrame, Map<string, Map<string, OwnedSelectedSkinPalette>>>();
  const work = { validated: 0, encoded: 0 };
  let closed = false, copies = 0, reused = 0, bytes = 0;
  return {
    get(frame: NativeControllerPaletteFrame, actor: string, skin: string): OwnedSelectedSkinPalette {
      if (closed) throw Error('SELECTED_SKIN_PALETTE_BATCH_CLOSED');
      const group = nativeControllerPaletteGroup(frame, skin);
      const actors = frames.get(frame) ?? new Map<string, Map<string, OwnedSelectedSkinPalette>>();
      const groups = actors.get(actor) ?? new Map<string, OwnedSelectedSkinPalette>();
      const old = groups.get(group); if (old) { reused++; return old; }
      // Native controller frames admit exactly16bones; charge copied bytes,
      // worst-case UTF16 key and token/map overhead before retaining a row.
      if (copies >= 4096 || bytes + 1024 * 3 + 256 > 16 * 1024 * 1024)
        throw Error('SELECTED_SKIN_PALETTE_BATCH_BUDGET');
      const packed = frame.packedPalette(actor, skin);
      if (packed.byteLength !== 1024) throw Error('Animation palette size mismatch');
      const token = Object.freeze({}) as OwnedSelectedSkinPalette;
      owned.set(token, { bytes: packed, work });
      groups.set(group, token); actors.set(actor, groups); frames.set(frame, actors);
      copies++; bytes += packed.byteLength * 3 + 256; return token;
    },
    clear() { frames.clear(); closed = true; },
    report: () => ({ copies, reused, ...work, chargedBytes: bytes, frameRows: frames.size, closed }),
  };
}
export type ControllerSkinPaletteBatch = ReturnType<typeof createControllerSkinPaletteBatch>;
