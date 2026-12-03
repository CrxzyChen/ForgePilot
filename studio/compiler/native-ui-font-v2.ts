import { createHash } from "node:crypto";
import { openSync, closeSync, fstatSync, readSync } from "node:fs";
import { open } from "node:fs/promises";
import { resolve } from "node:path";
import { NATIVE_UI_FONT_V2 } from "../contracts/native-ui-resources-v2.ts";
import { ProjectError } from "../contracts/project.ts";
import {
  parseNativeUiFontCoverageV2,
  type NativeUiFontCoverageV2,
} from "../resource-validation/native-ui-font-v2.ts";

export type NativeUiAdmittedFontV2 = Readonly<{
  metadata: typeof NATIVE_UI_FONT_V2;
  coverage: NativeUiFontCoverageV2;
}>;
const fonts = new WeakSet<object>();
// One trusted-host path and immutable pinned-version cmap. No encoded bytes are
// retained. Even a warm admission reopens and hashes every byte before reuse.
let resident: { path: string; coverage: NativeUiFontCoverageV2 } | undefined;
/** Trusted composition provides the deployed font path. Source/game data only
 * selects semantic face/policy, never a path, URL or system-font fallback. */
export function loadNativeUiFontV2(path: string): NativeUiAdmittedFontV2 {
  const key = resolve(path);
  const file = openSync(path, "r");
  let bytes: Buffer<ArrayBuffer> | undefined;
  try {
    const stat = fstatSync(file);
    if (!stat.isFile() || stat.size !== NATIVE_UI_FONT_V2.bytes)
      throw new ProjectError(
        "NATIVE_UI_FONT_CHANGED",
        "Pinned font size differs.",
      );
    const warm = resident?.path === key ? resident.coverage : undefined;
    bytes = Buffer.alloc(warm ? 65536 : stat.size + 1);
    const hash = createHash("sha256");
    let count = 0;
    while (count <= stat.size) {
      const offset = warm ? 0 : count;
      const n = readSync(
        file,
        bytes,
        offset,
        Math.min(65536, stat.size + 1 - count),
        count,
      );
      if (!n) break;
      hash.update(bytes.subarray(offset, offset + n));
      count += n;
    }
    if (
      count !== stat.size ||
      hash.digest("hex") !== NATIVE_UI_FONT_V2.sha256
    )
      throw new ProjectError(
        "NATIVE_UI_FONT_CHANGED",
        "Pinned font bytes differ.",
      );
    const coverage = warm ?? parseNativeUiFontCoverageV2(bytes.subarray(0, count));
    resident = { path: key, coverage };
    const font = Object.freeze({ metadata: NATIVE_UI_FONT_V2, coverage });
    fonts.add(font);
    return font;
  } finally {
    try {
      // alloc owns a non-pooled backing. Coverage copies its cmap groups; no
      // returned value borrows this full-font scratch, including on rejection.
      bytes?.buffer.transfer(0);
    } finally {
      closeSync(file);
    }
  }
}
/** Live admission yields between bounded reads while retaining full-byte validation. */
export async function loadNativeUiFontAsyncV2(
  path: string,
  assertCurrent: () => void = () => {},
): Promise<NativeUiAdmittedFontV2> {
  assertCurrent();
  const key = resolve(path);
  const file = await open(path, 'r');
  let bytes: Buffer<ArrayBuffer> | undefined;
  let coverage: NativeUiFontCoverageV2;
  try {
    assertCurrent();
    const stat = await file.stat();
    assertCurrent();
    if (!stat.isFile() || stat.size !== NATIVE_UI_FONT_V2.bytes)
      throw new ProjectError('NATIVE_UI_FONT_CHANGED', 'Pinned font size differs.');
    const warm = resident?.path === key ? resident.coverage : undefined;
    bytes = Buffer.alloc(warm ? 65536 : stat.size + 1);
    const hash = createHash('sha256');
    let count = 0;
    while (count <= stat.size) {
      assertCurrent();
      const offset = warm ? 0 : count;
      const { bytesRead } = await file.read(bytes, offset,
        Math.min(65536, stat.size + 1 - count), count);
      assertCurrent();
      if (!bytesRead) break;
      hash.update(bytes.subarray(offset, offset + bytesRead));
      count += bytesRead;
    }
    if (count !== stat.size || hash.digest('hex') !== NATIVE_UI_FONT_V2.sha256)
      throw new ProjectError('NATIVE_UI_FONT_CHANGED', 'Pinned font bytes differ.');
    coverage = warm ?? parseNativeUiFontCoverageV2(bytes.subarray(0, count));
  } finally {
    try { bytes?.buffer.transfer(0); }
    finally { await file.close(); }
  }
  assertCurrent();
  resident = { path: key, coverage };
  const font = Object.freeze({ metadata: NATIVE_UI_FONT_V2, coverage });
  fonts.add(font);
  return font;
}

export function readNativeUiFontV2(value: unknown): NativeUiAdmittedFontV2 {
  if (!value || typeof value !== "object" || !fonts.has(value))
    throw new ProjectError(
      "NATIVE_UI_FONT_INVALID",
      "Unrecognized admitted font.",
    );
  return value as NativeUiAdmittedFontV2;
}
