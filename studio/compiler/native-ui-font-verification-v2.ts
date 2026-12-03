import { createHash } from 'node:crypto';
import { open } from 'node:fs/promises';
import { NATIVE_UI_FONT_V2 } from '../contracts/native-ui-resources-v2.ts';
import type { NativeUiFontVerificationV2 } from '../contracts/native-ui-presentation-resource-v2.ts';
import type { NativeUiViewSummaryV2 } from '../contracts/native-ui-view-v2.ts';
import { ProjectError } from '../contracts/project.ts';
import { nativeUiCompilerBackendV2, type NativeUiCompilerBackendV2 } from './native-ui-backend-v2.ts';

/** Revalidate every byte without allocating or transferring another full font. */
export async function verifyNativeUiFontSourceV2(
  view: NativeUiViewSummaryV2,
  id: string,
  backend: NativeUiCompilerBackendV2 | undefined,
  assertCurrent: () => void,
): Promise<NativeUiFontVerificationV2> {
  assertCurrent();
  const font = view.font;
  if (!font || id !== font.id || font.id !== NATIVE_UI_FONT_V2.id ||
      font.sha256 !== NATIVE_UI_FONT_V2.sha256 || font.bytes !== NATIVE_UI_FONT_V2.bytes ||
      font.weight !== NATIVE_UI_FONT_V2.weight)
    throw new ProjectError('NATIVE_UI_FONT_CHANGED', 'Expected the admitted engine font.');
  const fd = await open(nativeUiCompilerBackendV2(backend).uiFontPath, 'r');
  try {
    assertCurrent();
    const stat = await fd.stat();
    assertCurrent();
    if (!stat.isFile() || stat.size !== font.bytes)
      throw new ProjectError('NATIVE_UI_RESOURCE_CHANGED', 'Presentation resource size changed.');
    const scratch = new Uint8Array(65536);
    const hash = createHash('sha256');
    let count = 0;
    // One extra byte detects growth after stat; the final EOF read detects shrink.
    while (count <= font.bytes) {
      assertCurrent();
      const { bytesRead } = await fd.read(scratch, 0, Math.min(scratch.length, font.bytes + 1 - count), count);
      assertCurrent();
      if (!bytesRead) break;
      hash.update(scratch.subarray(0, bytesRead));
      count += bytesRead;
    }
    if (count !== font.bytes || hash.digest('hex') !== font.sha256)
      throw new ProjectError('NATIVE_UI_RESOURCE_CHANGED', 'Presentation resource bytes changed.');
    return { version: 'native-ui-font-verification/1', token: view.token,
      kind: 'font', metadata: NATIVE_UI_FONT_V2, mime: 'font/ttf' };
  } finally {
    await fd.close();
  }
}
