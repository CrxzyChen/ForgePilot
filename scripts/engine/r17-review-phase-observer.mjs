// Explicit private diagnostic only; never imported by Studio production entry points.
import {AsyncLocalStorage} from 'node:async_hooks';
import assert from 'node:assert/strict';

export class ReviewPhaseObserver {
  #storage = new AsyncLocalStorage();
  #restore = [];
  wrap(prototype, method, asynchronous) {
    const original = prototype[method];
    assert.equal(typeof original, 'function', method);
    const storage = this.#storage;
    prototype[method] = function (...args) {
      const context = storage.getStore(), state = context?.handle.state;
      if (!state) return Reflect.apply(original, this, args);
      if (state.records.length >= 128) {
        state.droppedRecords++;
        return Reflect.apply(original, this, args);
      }
      const row = {id: state.records.length, parentId: context.parentId, method,
        startedMs: performance.now(), endedMs: null, status: 'RUNNING'};
      state.records.push(row);
      const handle = context.handle;
      const finish = status => {
        if (handle.state) { row.status = status; row.endedMs = performance.now(); }
      };
      try {
        const value = storage.run({handle, parentId: row.id}, () => Reflect.apply(original, this, args));
        if (asynchronous) return Promise.resolve(value).then(
          result => { finish('SUCCEEDED'); return result; },
          error => { finish('FAILED'); throw error; });
        finish('SUCCEEDED');
        return value;
      } catch (error) { finish('FAILED'); throw error; }
    };
    this.#restore.push(() => { prototype[method] = original; });
  }
  async run(action) {
    const state = {records: [], droppedRecords: 0}, handle = {state};
    const startedMs = performance.now();
    let value, error, threw = false;
    try { value = await this.#storage.run({handle, parentId: null}, action); }
    catch (caught) { error = caught; threw = true; }
    finally { handle.state = undefined; }
    return {value, error, threw, observation: {startedMs, endedMs: performance.now(),
      ...state, complete: state.droppedRecords === 0 && state.records.every(r => r.status !== 'RUNNING'),
      timing: 'inclusive-main-process-monotonic-wall-time-not-additive'}};
  }
  dispose() { for (const restore of this.#restore.toReversed()) restore(); this.#restore = []; }
}
