import { dirname, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { openSync, closeSync, fstatSync, readSync, read } from "node:fs";
import { open, type FileHandle } from "node:fs/promises";
import { ProjectError } from "../contracts/project.ts";

/** Trusted host composition only. These paths never come from project data. */
export type NativeUiCompilerBackendV2 = {
  imageInspectorExecutable: string;
  uiFontPath?: string;
};
export function nativeUiCompilerBackendV2(backend?: NativeUiCompilerBackendV2) {
  const source = import.meta.url.endsWith(".ts");
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
  const executable =
    backend?.imageInspectorExecutable ??
    (source
      ? resolve(
          root,
          "target/debug",
          process.platform === "win32"
            ? "ai-game-player.exe"
            : "ai-game-player",
        )
      : undefined);
  const font =
    backend?.uiFontPath ??
    (source
      ? resolve(root, "third-party/ai-game-sans-sc/AIGameSansSC.ttf")
      : undefined);
  if (!executable || !font || !isAbsolute(executable) || !isAbsolute(font))
    throw new ProjectError(
      "NATIVE_UI_BACKEND_UNAVAILABLE",
      "Installed UI2 requires explicit engine font and Player decoder paths.",
    );
  return { imageInspectorExecutable: executable, uiFontPath: font };
}

/** Compiler session cache invalidation includes the actual installed decoder and
 * font. Bounded streaming avoids retaining another executable/font payload. */
export function nativeUiBackendIdentityV2(backend?: NativeUiCompilerBackendV2) {
  const paths = nativeUiCompilerBackendV2(backend);
  return JSON.stringify(
    Object.values(paths).map((path) => {
      let fd: number | undefined;
      try {
        fd = openSync(path, "r");
        const stat = fstatSync(fd);
        if (!stat.isFile() || stat.size > 512 * 1024 * 1024)
          throw new ProjectError(
            "NATIVE_UI_BACKEND_UNAVAILABLE",
            "Invalid installed UI backend resource.",
          );
        const hash = createHash("sha256"),
          scratch = Buffer.allocUnsafe(65536);
        let count = 0;
        while (count <= stat.size) {
          const n = readSync(
            fd,
            scratch,
            0,
            Math.min(scratch.length, stat.size - count + 1),
            null,
          );
          if (!n) break;
          hash.update(scratch.subarray(0, n));
          count += n;
        }
        if (count !== stat.size)
          throw new ProjectError(
            "NATIVE_UI_BACKEND_CHANGED",
            "Installed UI backend changed during admission.",
          );
        return [path, count, hash.digest("hex")];
      } catch (cause) {
        if (cause instanceof ProjectError) throw cause;
        throw new ProjectError(
          "NATIVE_UI_BACKEND_UNAVAILABLE",
          "Cannot read installed UI backend resource.",
          { path, cause: cause instanceof Error ? cause.message : String(cause) },
        );
      } finally {
        if (fd !== undefined) closeSync(fd);
      }
    }),
  );
}

/** Live UI admission must allow host schedule and input callbacks between reads.
 * Keep the synchronous compiler identity format and full content checks. */
export async function nativeUiBackendIdentityAsyncV2(
  backend?: NativeUiCompilerBackendV2,
  assertCurrent: () => void = () => {},
) {
  const paths = nativeUiCompilerBackendV2(backend);
  const identities: [string, number, string][] = [];
  for (const path of Object.values(paths)) {
    let file: FileHandle | undefined;
    let cancelled = false;
    const check = () => {
      try { assertCurrent(); } catch (error) { cancelled = true; throw error; }
    };
    try {
      check();
      file = await open(path, 'r');
      check();
      const stat = await file.stat();
      if (!stat.isFile() || stat.size > 512 * 1024 * 1024)
        throw new ProjectError('NATIVE_UI_BACKEND_UNAVAILABLE', 'Invalid installed UI backend resource.');
      const hash = createHash('sha256');
      const scratch = Buffer.allocUnsafe(65536);
      let count = 0;
      // This private handle remains open until this single-read lane settles.
      // Reuse its callback instead of allocating FileHandle promise wrappers
      // for every chunk; the OS read still yields to host input/scheduling.
      const fd = file.fd;
      await new Promise<void>((done, reject) => {
        const next = () => {
          try {
            check();
            read(fd, scratch, 0, Math.min(scratch.length, stat.size - count + 1), null, received);
          } catch (cause) { reject(cause); }
        };
        const received = (cause: NodeJS.ErrnoException | null, bytesRead: number) => {
          if (cause) { reject(cause); return; }
          try {
            check();
            if (!bytesRead) { done(); return; }
            hash.update(bytesRead === scratch.length ? scratch : scratch.subarray(0, bytesRead));
            count += bytesRead;
            if (count <= stat.size) next();
            else done();
          } catch (error) { reject(error); }
        };
        next();
      });
      if (count !== stat.size)
        throw new ProjectError('NATIVE_UI_BACKEND_CHANGED', 'Installed UI backend changed during admission.');
      identities.push([path, count, hash.digest('hex')]);
    } catch (cause) {
      if (cancelled || cause instanceof ProjectError) throw cause;
      throw new ProjectError('NATIVE_UI_BACKEND_UNAVAILABLE', 'Cannot read installed UI backend resource.',
        {path, cause:cause instanceof Error ? cause.message : String(cause)});
    } finally {
      await file?.close();
    }
  }
  assertCurrent();
  return JSON.stringify(identities);
}
