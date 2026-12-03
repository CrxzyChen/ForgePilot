import type { ModelGeometryResult } from '../../contracts/model-geometry.ts';
import { TransientPreviewQueue } from '../../model/transient-preview-queue.ts';

/** A gesture-local worker; cancellation terminates synchronous tessellation. */
export function createControlSurfacePreview(
  source: string,
  accept: (geometry: ModelGeometryResult) => void,
  fail: (error: unknown) => void,
  materialSources?: ReadonlyMap<string, string>,
  timeoutMs = 3000,
) {
  let worker: Worker | null = null;
  const queue = new TransientPreviewQueue<unknown[], ModelGeometryResult>(
    (operations, signal) =>
      new Promise((resolve, reject) => {
        worker ??= new Worker(
          new URL('./model-preview.worker.ts', import.meta.url),
          { type: 'module' },
        );
        const current = worker;
        const stop = () => {
          current.terminate();
          if (worker === current) worker = null;
        };
        const cleanup = () => {
          clearTimeout(timer);
          signal.removeEventListener('abort', abort);
          current.onmessage = null;
          current.onerror = null;
        };
        const abort = () => {
          cleanup();
          stop();
          reject(new Error('预览已取消'));
        };
        const timer = setTimeout(() => {
          cleanup();
          stop();
          reject(new Error('曲面预览超时；可取消或降低细分等级。'));
        }, timeoutMs);
        signal.addEventListener('abort', abort, { once: true });
        current.onmessage = (event) => {
          cleanup();
          if (event.data.error) reject(new Error(event.data.error.message));
          else if (event.data.geometry) resolve(event.data.geometry);
          else reject(new Error('曲面预览未返回几何。'));
        };
        current.onerror = (event) => {
          cleanup();
          stop();
          reject(new Error(event.message));
        };
        try {
          current.postMessage({
            source,
            operations,
            revision: 0,
            materialSources,
          });
        } catch (error) {
          cleanup();
          stop();
          reject(error);
        }
      }),
    (geometry) => {
      try {
        accept(geometry);
      } catch (error) {
        fail(error);
      }
    },
    fail,
    // Render completed samples during a continuous gesture; cancellation still
    // invalidates the entire generation. Otherwise a fast pointer starves drawing.
    true,
  );
  return {
    request: (operations: unknown[]) => queue.request(operations),
    cancel: () => queue.cancel(),
    dispose: () => {
      queue.dispose();
      worker?.terminate();
      worker = null;
    },
  };
}
