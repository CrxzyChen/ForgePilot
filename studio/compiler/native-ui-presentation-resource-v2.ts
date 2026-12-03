import { createHash } from 'node:crypto';
import { open, realpath } from 'node:fs/promises';
import { isAbsolute, relative, resolve } from 'node:path';
import { ProjectError } from '../contracts/project.ts';
import type { NativeUiViewSummaryV2 } from '../contracts/native-ui-view-v2.ts';
import type { NativeUiPresentationResourceV2 } from '../contracts/native-ui-presentation-resource-v2.ts';
import type { RuntimeAssetReference } from '../contracts/runtime-session-protocol.ts';
import {
  nativeUiCompilerBackendV2,
  type NativeUiCompilerBackendV2,
} from './native-ui-backend-v2.ts';

/** Cold, bounded asynchronous read. Session ownership is checked before every
 * chunk and after I/O; a retired view never receives an old payload. */
export async function readNativeUiPresentationResourceV2(
  root: string,
  view: NativeUiViewSummaryV2,
  sources: readonly RuntimeAssetReference[],
  id: string,
  backend: NativeUiCompilerBackendV2 | undefined,
  assertCurrent: () => void,
): Promise<NativeUiPresentationResourceV2> {
  assertCurrent();
  let file: string;
  let descriptor:
    | Omit<
        Extract<NativeUiPresentationResourceV2, { kind: 'font' }>,
        'bytes' | 'token'
      >
    | Omit<
        Extract<NativeUiPresentationResourceV2, { kind: 'image' }>,
        'bytes' | 'token'
      >;
  if (view.font && id === view.font.id) {
    file = nativeUiCompilerBackendV2(backend).uiFontPath;
    descriptor = { kind: 'font', metadata: view.font, mime: 'font/ttf' };
  } else {
    const metadata = view.images.find((row) => row.id === id);
    const source = sources.find((row) => row.id === id);
    if (
      !metadata ||
      !source ||
      source.kind !== 'image' ||
      (source.derivedHash ?? source.sourceHash) !== metadata.sha256
    )
      throw new ProjectError(
        'NATIVE_UI_IMAGE_RESOURCE',
        'Resource is not in the active UI document.',
      );
    const canonical = await realpath(root);
    file = await realpath(resolve(canonical, source.projectPath));
    const local = relative(canonical, file);
    if (
      isAbsolute(local) ||
      local === '..' ||
      local.startsWith('../') ||
      local.startsWith('..\\')
    )
      throw new ProjectError(
        'NATIVE_UI_SOURCE_ESCAPE',
        'UI resource escaped its project.',
      );
    descriptor = {
      kind: 'image',
      metadata,
      mime: /\.png$/iu.test(source.projectPath) ? 'image/png' : 'image/jpeg',
    };
  }
  assertCurrent();
  const expected =
    descriptor.kind === 'font'
      ? descriptor.metadata.bytes
      : descriptor.metadata.encodedBytes;
  if (
    !Number.isSafeInteger(expected) ||
    expected < 1 ||
    expected > 25 * 1024 * 1024
  )
    throw new ProjectError(
      'NATIVE_UI_RESOURCE_SIZE',
      'Invalid presentation resource size.',
    );
  const fd = await open(file, 'r');
  try {
    const stat = await fd.stat();
    assertCurrent();
    if (!stat.isFile() || stat.size !== expected)
      throw new ProjectError(
        'NATIVE_UI_RESOURCE_CHANGED',
        'Presentation resource size changed.',
      );
    const bytes = new Uint8Array(expected + 1);
    let count = 0;
    while (count < bytes.length) {
      assertCurrent();
      const result = await fd.read(
        bytes,
        count,
        Math.min(65536, bytes.length - count),
        count,
      );
      if (!result.bytesRead) break;
      count += result.bytesRead;
    }
    assertCurrent();
    if (
      count !== expected ||
      createHash('sha256').update(bytes.subarray(0, count)).digest('hex') !==
        descriptor.metadata.sha256
    )
      throw new ProjectError(
        'NATIVE_UI_RESOURCE_CHANGED',
        'Presentation resource bytes changed.',
      );
    return {
      ...descriptor,
      token: view.token,
      bytes: bytes.subarray(0, count),
    };
  } finally {
    await fd.close();
  }
}
