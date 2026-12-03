import { ProjectError } from '../contracts/project.ts';
import { validateNativeSceneCatalog, type NativeSceneCatalog } from '../compiler/native-scene-catalog.ts';
export type { NativeSceneCatalog } from '../compiler/native-scene-catalog.ts';
import type { NativeInput } from '../contracts/session-data.ts';
import { NativeSessionHost } from './session-host-service.ts';
import type { NativeSaveConfiguration } from '../runtime-host/native-persistent-save.ts';

export type NativeSceneTransition = {
  receipt: 'native-scene-transition/1';
  status: 'switched' | 'failed' | 'cancelled';
  scene: string;
  originGeneration: number;
  generation: number;
  code?: string;
};

/** Trusted host lifecycle. Game code selects semantic scene IDs, never paths.
 * Generation-bound requests cannot cross a successful world replacement. */
export class NativeSceneSession {
  readonly #root: string;
  readonly #executable: string;
  readonly #scenes: Map<string, string>;
  readonly #options: {
    render?: boolean;
    persistence?: NativeSaveConfiguration;
  };
  #session: NativeSessionHost | undefined;
  #scene: string | undefined;
  #generation = 0;
  #closed = false;
  #tail: Promise<unknown> = Promise.resolve();
  #opening: AbortController | undefined;
  #pending = 0;

  constructor(
    root: string,
    executable: string,
    catalog: NativeSceneCatalog,
    options: { render?: boolean; persistence?: NativeSaveConfiguration } = {},
  ) {
    this.#scenes = validateNativeSceneCatalog(root, catalog);
    this.#root = root;
    this.#executable = executable;
    this.#options = structuredClone(options);
  }

  get state() {
    return {
      scene: this.#scene,
      generation: this.#generation,
      tick: this.#session?.tick,
      pid: this.#session?.pid,
      closed: this.#closed,
    };
  }

  renderSnapshot(sequence: number) {
    if (this.#closed) return undefined;
    return this.#session?.renderSnapshot(this.#generation, sequence);
  }

  #enqueue<T>(operation: () => Promise<T>): Promise<T> {
    if (this.#pending >= 64)
      return Promise.reject(
        new ProjectError('NATIVE_SCENE_QUEUE_FULL', 'Scene queue is full.'),
      );
    this.#pending++;
    const task = this.#tail.then(operation);
    this.#tail = task
      .then(
        () => {},
        () => {},
      )
      .finally(() => {
        this.#pending--;
      });
    return task;
  }

  switchScene(scene: string): Promise<NativeSceneTransition> {
    const originGeneration = this.#generation;
    const receipt = (
      status: NativeSceneTransition['status'],
      code?: string,
    ): NativeSceneTransition => ({
      receipt: 'native-scene-transition/1',
      status,
      scene,
      originGeneration,
      generation: this.#generation,
      ...(code ? { code } : {}),
    });
    return this.#enqueue(async () => {
      if (this.#closed || originGeneration !== this.#generation)
        return receipt('cancelled', 'NATIVE_SCENE_CANCELLED');
      const manifestPath = this.#scenes.get(scene);
      if (!manifestPath) return receipt('failed', 'NATIVE_SCENE_UNKNOWN');
      const abort = new AbortController();
      this.#opening = abort;
      let next: NativeSessionHost;
      try {
        next = await NativeSessionHost.open(this.#root, this.#executable, {
          ...this.#options,
          manifestPath,
          signal: abort.signal,
        });
      } catch (error) {
        return receipt(
          this.#closed ? 'cancelled' : 'failed',
          error instanceof ProjectError
            ? error.code
            : 'NATIVE_SCENE_OPEN_FAILED',
        );
      } finally {
        this.#opening = undefined;
      }
      if (this.#closed) {
        await next.close();
        return receipt('cancelled', 'NATIVE_SCENE_CANCELLED');
      }
      const previous = this.#session;
      this.#session = next;
      this.#scene = scene;
      this.#generation++;
      try {
        await previous?.close();
      } catch {
        // Commit already happened. Do not misreport the new world as uncommitted.
        return receipt('switched', 'NATIVE_SCENE_RETIRE_FAILED');
      }
      return receipt('switched');
    }).catch((error) =>
      receipt(
        'failed',
        error instanceof ProjectError
          ? error.code
          : 'NATIVE_SCENE_TRANSITION_FAILED',
      ),
    );
  }

  #withSession<T>(
    operation: (session: NativeSessionHost) => Promise<T>,
  ): Promise<T> {
    const generation = this.#generation;
    return this.#enqueue(async () => {
      if (this.#closed || generation !== this.#generation)
        throw new ProjectError(
          'NATIVE_SCENE_CANCELLED',
          'Request belongs to a closed or replaced scene.',
        );
      if (!this.#session)
        throw new ProjectError('NATIVE_SCENE_NOT_OPEN', 'Open a scene first.');
      return operation(this.#session);
    });
  }

  advance(frames: NativeInput[][]) {
    const owned = structuredClone(frames);
    return this.#withSession((session) => session.advance(owned));
  }
  checkpoint() {
    return this.#withSession((session) => session.checkpoint());
  }
  save(slot: string) {
    return this.#withSession((session) => session.savePersistent(slot));
  }
  load(slot: string) {
    return this.#withSession(async (session) => {
      const result = await session.loadPersistent(slot);
      if (result.status === 'loaded') this.#generation++;
      return result;
    });
  }
  async close() {
    this.#closed = true;
    this.#opening?.abort();
    await this.#session?.close();
    await this.#tail;
    this.#session = undefined;
    this.#scene = undefined;
  }
}
