import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { resolve } from 'node:path';
import type { EnvironmentSample } from './performance-environment.ts';

export class PerformanceEnvironmentSampler {
  #child = spawn(
    'powershell.exe',
    [
      '-NoProfile',
      '-File',
      resolve('scripts/r10/read-performance-environment.ps1'),
    ],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] },
  );
  #lines = createInterface({ input: this.#child.stdout });
  #pending:
    | {
        resolve: (v: EnvironmentSample) => void;
        reject: (e: Error) => void;
        timer: ReturnType<typeof setTimeout>;
      }
    | undefined;
  #failure: Error | undefined;
  constructor() {
    this.#child.stderr.on('data', (chunk) => process.stderr.write(chunk));
    this.#child.on('error', (error) => this.#fail(error));
    this.#child.on('exit', (code) =>
      this.#fail(Error(`Environment sampler exited ${code}`)),
    );
    this.#lines.on('line', (line) => {
      const pending = this.#pending;
      if (!pending) {
        this.#fail(Error('Unsolicited environment sample'));
        return;
      }
      this.#pending = undefined;
      clearTimeout(pending.timer);
      try {
        const value = JSON.parse(line);
        if (value.error) throw Error(value.error);
        pending.resolve(value);
      } catch (error) {
        pending.reject(error as Error);
      }
    });
  }
  #fail(error: Error) {
    this.#failure ??= error;
    if (this.#pending) {
      clearTimeout(this.#pending.timer);
      this.#pending.reject(error);
      this.#pending = undefined;
    }
  }
  sample(ids: number[]): Promise<EnvironmentSample> {
    if (this.#failure) return Promise.reject(this.#failure);
    if (this.#pending)
      return Promise.reject(Error('Concurrent environment sample'));
    if (!ids.length || ids.some((id) => !Number.isSafeInteger(id) || id <= 0))
      return Promise.reject(Error('Invalid sample process IDs'));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#fail(Error('Environment sample timed out'));
        this.close();
      }, 15000);
      this.#pending = { resolve, reject, timer };
      this.#child.stdin.write(JSON.stringify({ ids }) + '\n');
    });
  }
  close() {
    this.#fail(Error('Environment sampler closed'));
    this.#child.stdin.end();
    this.#lines.close();
    this.#child.kill();
  }
}
