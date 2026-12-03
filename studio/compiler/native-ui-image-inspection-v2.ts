import { spawn, spawnSync } from "node:child_process";
import { isAbsolute } from "node:path";
import { ProjectError } from "../contracts/project.ts";
import type { NativePlayerImageCostSelection } from './native-player-image-cost.ts';

export const NATIVE_UI_IMAGE_LIMITS_V2 = Object.freeze({
  entries: 1024,
  dimension: 8192,
  encodedBytes: 25 * 1024 * 1024,
  decodedBytes: 64 * 1024 * 1024,
  aggregateDecodedBytes: 256 * 1024 * 1024,
});
export type NativeUiImageInspectionV2 = Readonly<{
  width: number;
  height: number;
  encodedBytes: number;
  decodedBytes: number;
}>;

const fail = (): never => {
  throw new ProjectError('NATIVE_UI_IMAGE_INVALID', 'UI image decode or budget validation failed.');
};
function imageBudget(bytes: Uint8Array, mime: 'image/png' | 'image/jpeg', remainingDecodedBytes: number, installedInspector: string) {
  const limits = NATIVE_UI_IMAGE_LIMITS_V2;
  const fail = (): never => {
    throw new ProjectError(
      "NATIVE_UI_IMAGE_INVALID",
      "UI image decode or budget validation failed.",
    );
  };
  if (
    !(bytes instanceof Uint8Array) ||
    !(bytes.buffer instanceof ArrayBuffer) ||
    bytes.byteLength < 8 ||
    bytes.byteLength > limits.encodedBytes ||
    !["image/png", "image/jpeg"].includes(mime) ||
    !Number.isSafeInteger(remainingDecodedBytes) ||
    remainingDecodedBytes < 0 ||
    remainingDecodedBytes > limits.aggregateDecodedBytes ||
    typeof installedInspector !== "string" ||
    !isAbsolute(installedInspector) ||
    installedInspector.length > 4096
  )
    return fail();
  return Math.min(remainingDecodedBytes, limits.decodedBytes);
}
function imageResult(value: unknown, bytes: Uint8Array, mime: 'image/png' | 'image/jpeg', budget: number): NativeUiImageInspectionV2 {
  const limits = NATIVE_UI_IMAGE_LIMITS_V2;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail();
  const data = value as Record<string, unknown>;
  const fields = [
    "kind",
    "mimeType",
    "width",
    "height",
    "encodedBytes",
    "decodedBytes",
  ];
  if (
    Object.keys(data).length !== fields.length ||
    Object.keys(data).some((key) => !fields.includes(key)) ||
    data.kind !== "ui-image/2" ||
    data.mimeType !== mime ||
    typeof data.width !== "number" ||
    typeof data.height !== "number" ||
    ![data.width, data.height].every(
      (n) => Number.isInteger(n) && n >= 1 && n <= limits.dimension,
    ) ||
    data.encodedBytes !== bytes.byteLength ||
    data.decodedBytes !== data.width * data.height * 4 ||
    typeof data.decodedBytes !== "number" ||
    data.decodedBytes > budget
  )
    return fail();
  return Object.freeze({
    width: data.width,
    height: data.height,
    encodedBytes: bytes.byteLength,
    decodedBytes: data.decodedBytes,
  });
}
/** Cold, device-free admission through the installed Player's actual decoder.
 * Executable selection belongs to trusted host composition, never game data. */
export function inspectNativeUiImageV2(
  bytes: Uint8Array,
  mime: "image/png" | "image/jpeg",
  remainingDecodedBytes: number,
  installedInspector: string,
  observe?: () => NativePlayerImageCostSelection,
): NativeUiImageInspectionV2 {
  const budget = imageBudget(bytes, mime, remainingDecodedBytes, installedInspector);
  const observation = observe?.();
  const result = spawnSync(
    installedInspector,
    ["--inspect-ui-image-v2-stdin", String(budget), ...(observation?.args ?? [])],
    {
      input: bytes,
      encoding: "utf8",
      windowsHide: true,
      timeout: 20000,
      maxBuffer: observation?.maxBuffer ?? 16384,
      env: {
        SystemRoot: process.env.SystemRoot,
        WINDIR: process.env.WINDIR,
        NODE_ENV: "production",
      },
    },
  );
  const selected = observation?.consume(result.stdout ?? '', result.status, !!result.error);
  if (result.error || result.status !== 0) return fail();
  let value: unknown;
  try {
    value = observation ? selected : JSON.parse(result.stdout);
  } catch {
    return fail();
  }
  return imageResult(value, bytes, mime, budget);
}

/** Live UI admission uses the same decoder and validation without waiting on
 * the Electron main thread. Resolve only after the owned child has closed. */
export async function inspectNativeUiImageAsyncV2(
  bytes: Uint8Array,
  mime: 'image/png' | 'image/jpeg',
  remainingDecodedBytes: number,
  installedInspector: string,
  signal?: AbortSignal,
): Promise<NativeUiImageInspectionV2> {
  const stale = () => new ProjectError('NATIVE_UI_SESSION_STALE', 'UI image admission retired.');
  if (signal?.aborted) throw stale();
  const budget = imageBudget(bytes, mime, remainingDecodedBytes, installedInspector);
  const stdout = await new Promise<string>((yes, no) => {
    const child = spawn(installedInspector, ['--inspect-ui-image-v2-stdin', String(budget)], {
      windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
      env: {SystemRoot:process.env.SystemRoot, WINDIR:process.env.WINDIR, NODE_ENV:'production'},
    });
    let output = '', outputBytes = 0, errorBytes = 0, failed = false;
    const stop = () => { failed = true; child.kill(); };
    const timer = setTimeout(stop, 20000);
    const abort = () => stop();
    signal?.addEventListener('abort', abort, {once:true});
    child.on('error', stop);
    child.stdin.on('error', stop);
    child.stdout.on('data', (data: Buffer) => {
      outputBytes += data.length;
      if (outputBytes > 16384) stop();
      else if (!failed) output += data.toString('utf8');
    });
    child.stderr.on('data', (data: Buffer) => {
      errorBytes += data.length;
      if (errorBytes > 16384) stop();
    });
    child.once('close', code => {
      clearTimeout(timer);signal?.removeEventListener('abort', abort);
      if (signal?.aborted) no(stale());
      else if (failed || code !== 0) no(new ProjectError('NATIVE_UI_IMAGE_INVALID', 'UI image decode or budget validation failed.'));
      else yes(output);
    });
    if (signal?.aborted) stop();
    else child.stdin.end(bytes);
  });
  if (signal?.aborted) throw stale();
  let value: unknown;
  try { value = JSON.parse(stdout); } catch { return fail(); }
  return imageResult(value, bytes, mime, budget);
}
