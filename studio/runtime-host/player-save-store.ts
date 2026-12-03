import { createHash, randomUUID } from 'node:crypto';
import {
  closeSync,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, parse, resolve } from 'node:path';
import { ProjectError } from '../contracts/project.ts';

const MAX_BYTES = 4 * 1024 * 1024;
const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex');
export type PlayerSave = {
  formatVersion: 1;
  gameId: string;
  dataVersion: number;
  payload: string;
  sha256: string;
};

/** Host-only persistence; root is chosen by application composition, never by gameplay. */
export class PlayerSaveStore {
  readonly #root: string;
  readonly #gameId: string;
  constructor(root: string, gameId: string) {
    if (!/^[a-z0-9][a-z0-9:_./-]{0,199}$/i.test(gameId))
      throw new ProjectError(
        'SAVE_GAME_ID_INVALID',
        'Invalid save game identity.',
      );
    this.#root = resolve(root);
    this.#gameId = gameId;
  }
  #path(slot: string): string {
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(slot))
      throw new ProjectError(
        'SAVE_SLOT_INVALID',
        'Save slot must be a stable ID, not a path.',
      );
    // Reject linked ancestors as well as linked slots. Do not follow a save
    // directory redirected out of the application's chosen storage root.
    const ancestors: string[] = [];
    for (let at = this.#root; ; at = dirname(at)) {
      ancestors.push(at);
      if (at === parse(at).root) break;
    }
    for (const at of ancestors) {
      if (
        existsSync(at) &&
        (lstatSync(at).isSymbolicLink() || !lstatSync(at).isDirectory())
      )
        throw new ProjectError(
          'SAVE_DIRECTORY_INVALID',
          'Save directory must contain ordinary directories only.',
        );
    }
    const path = join(this.#root, `${slot}.json`);
    if (
      existsSync(path) &&
      (lstatSync(path).isSymbolicLink() || !lstatSync(path).isFile())
    )
      throw new ProjectError(
        'SAVE_FILE_INVALID',
        'Save slot must be an ordinary file.',
      );
    return path;
  }
  write(slot: string, dataVersion: number, data: unknown): { sha256: string } {
    const path = this.#path(slot);
    if (!Number.isSafeInteger(dataVersion) || dataVersion < 1)
      throw new ProjectError(
        'SAVE_VERSION_INVALID',
        'Save data version must be a positive integer.',
      );
    let payload: string;
    try {
      payload = JSON.stringify(data, (_key, value) => {
        if (
          value === undefined ||
          typeof value === 'function' ||
          typeof value === 'symbol' ||
          (typeof value === 'number' && !Number.isFinite(value))
        )
          throw new Error('Non-JSON data');
        return value;
      });
      if (typeof payload !== 'string') throw new Error('Missing payload');
    } catch {
      throw new ProjectError(
        'SAVE_DATA_INVALID',
        'Save data must be finite JSON without cycles.',
      );
    }
    const hash = digest(
      JSON.stringify([1, this.#gameId, dataVersion, payload]),
    );
    const envelope: PlayerSave = {
      formatVersion: 1,
      gameId: this.#gameId,
      dataVersion,
      payload,
      sha256: hash,
    };
    const encoded = JSON.stringify(envelope);
    if (Buffer.byteLength(encoded) > MAX_BYTES)
      throw new ProjectError(
        'SAVE_SIZE_LIMIT',
        'Save exceeds the 4 MiB slot limit.',
      );
    mkdirSync(this.#root, { recursive: true });
    const temporary = join(this.#root, `.${slot}-${randomUUID()}.tmp`);
    let descriptor: number | undefined;
    try {
      descriptor = openSync(temporary, 'wx', 0o600);
      writeFileSync(descriptor, encoded, 'utf8');
      fsyncSync(descriptor);
      closeSync(descriptor);
      descriptor = undefined;
      this.#path(slot);
      renameSync(temporary, path);
    } catch (error) {
      // Cleanup must not replace the primary save failure. A failed close can
      // also prevent temporary-file removal on Windows; report both attempts.
      const cleanupFailures: Array<{ operation: string; error: string }> = [];
      if (descriptor !== undefined) {
        try {
          closeSync(descriptor);
        } catch (cleanupError) {
          cleanupFailures.push({
            operation: 'close',
            error: String(cleanupError),
          });
        }
      }
      try {
        if (existsSync(temporary)) unlinkSync(temporary);
      } catch (cleanupError) {
        cleanupFailures.push({
          operation: 'remove-temporary',
          error: String(cleanupError),
        });
      }
      throw new ProjectError(
        'SAVE_WRITE_FAILED',
        'Save was not committed.',
        cleanupFailures.length
          ? { cause: String(error), cleanupFailures }
          : String(error),
      );
    }
    return { sha256: hash };
  }
  read(
    slot: string,
  ):
    | { status: 'missing' }
    | { status: 'loaded'; dataVersion: number; data: unknown; sha256: string } {
    const path = this.#path(slot);
    if (!existsSync(path)) return { status: 'missing' };
    if (lstatSync(path).size > MAX_BYTES)
      throw new ProjectError(
        'SAVE_SIZE_LIMIT',
        'Save exceeds the 4 MiB slot limit.',
      );
    let envelope: PlayerSave;
    try {
      envelope = JSON.parse(readFileSync(path, 'utf8'));
    } catch {
      throw new ProjectError(
        'SAVE_CORRUPT',
        'Save is unreadable or contains invalid JSON.',
      );
    }
    if (!envelope || envelope.formatVersion !== 1)
      throw new ProjectError(
        'SAVE_FORMAT_UNSUPPORTED',
        'Unsupported save format; existing file was preserved.',
      );
    if (envelope.gameId !== this.#gameId)
      throw new ProjectError(
        'SAVE_GAME_MISMATCH',
        'Save belongs to another game.',
      );
    if (
      !Number.isSafeInteger(envelope.dataVersion) ||
      envelope.dataVersion < 1 ||
      typeof envelope.payload !== 'string' ||
      envelope.sha256 !==
        digest(
          JSON.stringify([
            1,
            envelope.gameId,
            envelope.dataVersion,
            envelope.payload,
          ]),
        )
    )
      throw new ProjectError('SAVE_CORRUPT', 'Save integrity check failed.');
    try {
      return {
        status: 'loaded',
        dataVersion: envelope.dataVersion,
        data: JSON.parse(envelope.payload),
        sha256: envelope.sha256,
      };
    } catch {
      throw new ProjectError('SAVE_CORRUPT', 'Invalid save payload.');
    }
  }
}
