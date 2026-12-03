import { ProjectError } from '../contracts/project.ts';
import {
  NATIVE_UI_FONT_V2,
  type NativeUiFontRequestV2,
} from '../contracts/native-ui-resources-v2.ts';
import type { NativeUiDiagnosticV2 } from '../contracts/native-ui-publication-v2.ts';
import {
  nativeUiRecordV2,
  nativeUiNodeIdV2,
  nativeUiStringBytesV2,
} from './native-ui-publication-v2.ts';

const invalid = (): never => {
  throw new ProjectError(
    'NATIVE_UI_FONT_INVALID',
    'Invalid pinned font character mapping.',
  );
};
export type NativeUiFontCoverageV2 = Readonly<{
  groups: number;
  retainedBytes: number;
  supports: (codepoint: number) => boolean;
  glyphId: (codepoint: number) => number;
}>;

/** Cold parser for the pinned font's Unicode full-repertoire cmap12 only.
 * https://learn.microsoft.com/en-us/typography/opentype/spec/cmap#format-12-segmented-coverage
 * Other font files/formats are not a supported font-selection capability.
 * The compiler verifies the complete pinned bytes before using this result. */
export function parseNativeUiFontCoverageV2(
  bytes: Uint8Array,
): NativeUiFontCoverageV2 {
  if (
    !(bytes instanceof Uint8Array) ||
    !(bytes.buffer instanceof ArrayBuffer) ||
    bytes.byteLength !== NATIVE_UI_FONT_V2.bytes
  )
    return invalid();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const range = (offset: number, length: number) => {
    if (
      !Number.isSafeInteger(offset) ||
      !Number.isSafeInteger(length) ||
      offset < 0 ||
      length < 0 ||
      offset + length > view.byteLength
    )
      return invalid();
  };
  const u16 = (offset: number) => {
    range(offset, 2);
    return view.getUint16(offset, false);
  };
  const u32 = (offset: number) => {
    range(offset, 4);
    return view.getUint32(offset, false);
  };
  if (u32(0) !== 0x00010000) return invalid();
  const count = u16(4);
  if (count < 1 || count > 128) return invalid();
  range(12, count * 16);
  const tables = new Map<string, { offset: number; length: number }>();
  for (let i = 0; i < count; i++) {
    const offset = 12 + i * 16;
    const tag = String.fromCharCode(...bytes.subarray(offset, offset + 4));
    const start = u32(offset + 8),
      length = u32(offset + 12);
    range(start, length);
    if (tables.has(tag)) return invalid();
    tables.set(tag, { offset: start, length });
  }
  const cmap = tables.get('cmap'),
    maxp = tables.get('maxp');
  if (!cmap || !maxp || cmap.length < 4 || maxp.length < 6) return invalid();
  const glyphs = u16(maxp.offset + 4);
  if (glyphs < 2 || u16(cmap.offset) !== 0) return invalid();
  const encodings = u16(cmap.offset + 2);
  if (encodings < 1 || encodings > 64 || 4 + encodings * 8 > cmap.length)
    return invalid();
  let selected: number | undefined;
  for (let i = 0; i < encodings; i++) {
    const at = cmap.offset + 4 + i * 8;
    if (u16(at) === 3 && u16(at + 2) === 10) {
      if (selected !== undefined) return invalid();
      selected = u32(at + 4);
    }
  }
  if (
    selected === undefined ||
    selected < 4 + encodings * 8 ||
    selected + 16 > cmap.length
  )
    return invalid();
  const start = cmap.offset + selected,
    length = u32(start + 4),
    groups = u32(start + 12);
  if (
    u16(start) !== 12 ||
    u16(start + 2) !== 0 ||
    u32(start + 8) !== 0 ||
    groups < 1 ||
    groups > 65536 ||
    length !== 16 + groups * 12 ||
    selected + length > cmap.length
  )
    return invalid();
  const owned = new Uint32Array(groups * 3);
  let previous = -1;
  for (let i = 0; i < groups; i++) {
    const at = start + 16 + i * 12,
      a = u32(at),
      b = u32(at + 4),
      glyph = u32(at + 8);
    if (
      a > b ||
      a <= previous ||
      b > 0x10ffff ||
      (a <= 0xdfff && b >= 0xd800) ||
      glyph + b - a >= glyphs
    )
      return invalid();
    owned[i * 3] = a;
    owned[i * 3 + 1] = b;
    owned[i * 3 + 2] = glyph;
    previous = b;
  }
  return coverageFromGroups(owned);
}

/** A separate closure scope must not retain the parser's DataView/font buffer.
 * Each coverage owns only its validated groups, including after the input dies. */
function coverageFromGroups(owned: Uint32Array): NativeUiFontCoverageV2 {
  const groups = owned.length / 3;
  const glyphId = (codepoint: number) => {
    if (
      !Number.isInteger(codepoint) ||
      codepoint < 0 ||
      codepoint > 0x10ffff ||
      (codepoint >= 0xd800 && codepoint <= 0xdfff)
    )
      return 0;
    let lo = 0,
      hi = groups;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (owned[mid * 3 + 1]! < codepoint) lo = mid + 1;
      else hi = mid;
    }
    return lo < groups && owned[lo * 3]! <= codepoint
      ? owned[lo * 3 + 2]! + codepoint - owned[lo * 3]!
      : 0;
  };
  return Object.freeze({
    groups,
    retainedBytes: owned.byteLength,
    glyphId,
    supports: (codepoint: number) => glyphId(codepoint) !== 0,
  });
}

export function copyNativeUiFontRequestV2(
  value: unknown,
): NativeUiFontRequestV2 {
  const row = nativeUiRecordV2(value, ['face', 'missingFace', 'missingGlyph']);
  if (
    typeof row.face !== 'string' ||
    nativeUiStringBytesV2(row.face) > 256 ||
    !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(row.face) ||
    (row.missingFace !== 'bundled-default' && row.missingFace !== 'reject') ||
    (row.missingGlyph !== 'replacement' && row.missingGlyph !== 'reject')
  )
    return invalid();
  return Object.freeze({
    face: row.face,
    missingFace: row.missingFace,
    missingGlyph: row.missingGlyph,
  });
}
export function nativeUiFontSelectionV2(
  request: NativeUiFontRequestV2,
): readonly NativeUiDiagnosticV2[] {
  if (request.face === NATIVE_UI_FONT_V2.id) return Object.freeze([]);
  if (request.missingFace === 'reject')
    throw new ProjectError('NATIVE_UI_FONT_UNAVAILABLE', request.face);
  return Object.freeze([
    Object.freeze({
      code: 'UI_FONT_FALLBACK' as const,
      node: null,
      codepoint: null,
    }),
  ]);
}
/** Original text is retained by source state. This derived string is only for
 * rendering; unsupported scalars never silently fall through to an OS font. */
export function resolveNativeUiTextV2(
  coverage: NativeUiFontCoverageV2,
  request: NativeUiFontRequestV2,
  node: string,
  text: string,
) {
  nativeUiNodeIdV2(node);
  if (
    typeof text !== 'string' ||
    text.length > 65536 ||
    /\p{Cs}/u.test(text) ||
    nativeUiStringBytesV2(text) > 65536
  )
    throw new ProjectError('NATIVE_UI_TEXT_INVALID', node);
  let displayText = '';
  const missing = new Set<number>();
  for (const character of text) {
    const codepoint = character.codePointAt(0)!;
    if (codepoint === 10 || codepoint === 13 || coverage.supports(codepoint)) {
      displayText += character;
      continue;
    }
    if (request.missingGlyph === 'reject')
      throw new ProjectError(
        'NATIVE_UI_GLYPH_UNAVAILABLE',
        `Missing U+${codepoint.toString(16).toUpperCase()} in ${node}`,
        { node, codepoint },
      );
    if (!coverage.supports(0xfffd))
      throw new ProjectError(
        'NATIVE_UI_REPLACEMENT_UNAVAILABLE',
        'Pinned font has no U+FFFD replacement glyph.',
        { node, codepoint },
      );
    missing.add(codepoint);
    if (missing.size > 256)
      throw new ProjectError('NATIVE_UI_DIAGNOSTIC_CAPACITY', node);
    displayText += '\ufffd';
  }
  const diagnostics = Object.freeze(
    [...missing].map((codepoint) =>
      Object.freeze({ code: 'UI_GLYPH_REPLACEMENT' as const, node, codepoint }),
    ),
  );
  return Object.freeze({ displayText, diagnostics });
}
