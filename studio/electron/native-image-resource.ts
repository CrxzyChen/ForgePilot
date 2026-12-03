import { open, realpath } from "node:fs/promises";
import { relative, isAbsolute, extname } from "node:path";
import { webcrypto } from "node:crypto";
import { resolveWorkspacePath } from "../compiler/project-path.ts";
import { inspectModelImageAsync } from "../model/model-image-inspection.ts";

export type NativeImageResource = {
  bytes: Uint8Array;
  mime: "image/png" | "image/jpeg";
  width: number;
  height: number;
};
let active = 0;
const waiting: Array<() => void> = [];
async function slot() {
  if (active < 2) {
    active++;
    return;
  }
  if (waiting.length >= 8) throw Error("NATIVE_IMAGE_RESOURCE_BUSY");
  await new Promise<void>((yes) => waiting.push(yes));
}
function release() {
  const next = waiting.shift();
  if (next) next();
  else active--;
}
/** Cold asynchronous I/O and SHA-256; full decode runs in the Rust inspector.
 * Two CPU processes plus eight queued requests. Stale projects never publish. */
export async function readNativeImageResource(
  root: string,
  path: string,
  expectedHash: string,
  current: () => boolean,
  inspector: string,
): Promise<NativeImageResource> {
  if (
    typeof path !== "string" ||
    typeof expectedHash !== "string" ||
    !/^[a-f0-9]{64}$/u.test(expectedHash)
  )
    throw Error("NATIVE_IMAGE_RESOURCE_REQUEST");
  const extension = extname(path).toLowerCase();
  const mime =
    extension === ".png"
      ? "image/png"
      : [".jpg", ".jpeg"].includes(extension)
        ? "image/jpeg"
        : undefined;
  if (!mime) throw Error("NATIVE_IMAGE_RESOURCE_FORMAT");
  await slot();
  try {
    if (!current()) throw Error("WORKSPACE_CHANGED");
    const canonicalRoot = await realpath(root);
    const target = await realpath(resolveWorkspacePath(canonicalRoot, path));
    const rel = relative(canonicalRoot, target);
    if (rel.startsWith("..") || isAbsolute(rel))
      throw Error("NATIVE_IMAGE_RESOURCE_ESCAPE");
    const file = await open(target, "r");
    let bytes: Buffer;
    try {
      const stats = await file.stat();
      if (!stats.isFile() || stats.size < 8 || stats.size > 64 * 1024 * 1024)
        throw Error("NATIVE_IMAGE_RESOURCE_SIZE");
      bytes = Buffer.alloc(stats.size + 1);
      let offset = 0;
      while (offset < bytes.length) {
        const { bytesRead } = await file.read(
          bytes,
          offset,
          bytes.length - offset,
          offset,
        );
        if (!bytesRead) break;
        offset += bytesRead;
      }
      if (offset !== stats.size) throw Error("NATIVE_IMAGE_RESOURCE_CHANGED");
      bytes = bytes.subarray(0, offset);
    } finally {
      await file.close();
    }
    const digest = Buffer.from(
      await webcrypto.subtle.digest("SHA-256", bytes),
    ).toString("hex");
    if (digest !== expectedHash) throw Error("NATIVE_IMAGE_RESOURCE_HASH");
    if (!current()) throw Error("WORKSPACE_CHANGED");
    const image = await inspectModelImageAsync(bytes, mime, inspector);
    if (!current()) throw Error("WORKSPACE_CHANGED");
    return { bytes, mime, width: image.width, height: image.height };
  } finally {
    release();
  }
}
