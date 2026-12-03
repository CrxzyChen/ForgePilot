import assert from 'node:assert/strict';
import { parentPort, workerData } from 'node:worker_threads';

const MAX_REQUEST = 64 * 1024, MAX_RESULT = 64 * 1024 * 1024;
export async function createObserver() {
  assert(parentPort && workerData.identity === 'studio-observer-isolate/1');
  const consoleErrors = [];
  let sequence = 0, mainPending, cdpPending, cdpSequence = 0, finished = false;
  const counters = { mainRequests: 0, cdpRequests: 0, peakMainPending: 0, peakCdpPending: 0 };
  const rejectPending = (pending, message) => {
    if (pending) { clearTimeout(pending.timer); pending.reject(Error(message)); }
  };
  parentPort.on('message', message => {
    if (message.kind === 'console') { consoleErrors.push(message.value); return; }
    assert.equal(message.kind, 'response');
    assert(mainPending && message.id === mainPending.id, 'OBSERVER_UNKNOWN_MAIN_REPLY');
    const pending = mainPending; mainPending = undefined; clearTimeout(pending.timer);
    if (message.error) pending.reject(Error(message.error)); else pending.resolve(message.value);
  });
  parentPort.on('close', () => { if (!finished) rejectPending(mainPending, 'OBSERVER_MAIN_CLOSED'); });
  function main(method, args = []) {
    assert(!mainPending, 'OBSERVER_MAIN_CONCURRENCY');
    const message = { kind: 'request', id: ++sequence, method, args };
    assert(Buffer.byteLength(JSON.stringify(message)) <= MAX_REQUEST, 'OBSERVER_MAIN_REQUEST_CAPACITY');
    counters.mainRequests++; counters.peakMainPending = 1;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('OBSERVER_MAIN_TIMEOUT:' + method)), 20000);
      mainPending = { id: message.id, resolve, reject, timer }; parentPort.postMessage(message);
    });
  }
  const socket = new WebSocket(workerData.rendererUrl);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('OBSERVER_CDP_CONNECT_TIMEOUT')), 20000);
    socket.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
    socket.addEventListener('error', () => { clearTimeout(timer); reject(Error('OBSERVER_CDP_CONNECT_FAILED')); }, { once: true });
  });
  socket.addEventListener('message', event => {
    assert.equal(typeof event.data, 'string');
    assert(Buffer.byteLength(event.data) <= MAX_RESULT, 'OBSERVER_CDP_RESULT_CAPACITY');
    const message = JSON.parse(event.data);
    if (message.id === undefined) return; // CDP notifications are not request replies.
    assert(cdpPending && message.id === cdpPending.id, 'OBSERVER_UNKNOWN_CDP_REPLY');
    const pending = cdpPending; cdpPending = undefined; clearTimeout(pending.timer);
    if (message.error) pending.reject(Error(JSON.stringify(message.error))); else pending.resolve(message.result);
  });
  socket.addEventListener('close', () => { if (!finished) rejectPending(cdpPending, 'OBSERVER_CDP_CLOSED'); });
  socket.addEventListener('error', () => { if (!finished) rejectPending(cdpPending, 'OBSERVER_CDP_ERROR'); });
  function cdp(method, params = {}) {
    assert(!cdpPending, 'OBSERVER_CDP_CONCURRENCY');
    assert.equal(socket.readyState, WebSocket.OPEN, 'OBSERVER_CDP_NOT_OPEN');
    const message = JSON.stringify({ id: ++cdpSequence, method, params });
    assert(Buffer.byteLength(message) <= MAX_REQUEST, 'OBSERVER_CDP_REQUEST_CAPACITY');
    counters.cdpRequests++; counters.peakCdpPending = 1;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('OBSERVER_CDP_TIMEOUT:' + method)), 20000);
      cdpPending = { id: cdpSequence, resolve, reject, timer }; socket.send(message);
    });
  }
  async function js(code) {
    // Same bounded plain-data/undefined envelope as the existing transport control.
    const expression = '(async()=>{const value=await(0,eval)('+JSON.stringify(code)+');const missing=[];let budget=4096;const walk=(v,path)=>{if(--budget<0||path.length>32)throw Error("PROBE_RESULT_BOUND");if(v===undefined){missing.push(path);return;}if(v===null||typeof v==="string"||typeof v==="boolean")return;if(typeof v==="number"&&Number.isFinite(v)&&!Object.is(v,-0))return;if(typeof v!=="object"||(!Array.isArray(v)&&Object.getPrototypeOf(v)!==Object.prototype))throw Error("PROBE_RESULT_NOT_PLAIN");for(const key of Object.keys(v))walk(v[key],path.concat(key));};walk(value,[]);return{value,missing};})()';
    const reply = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: false });
    if (reply.exceptionDetails) {
      const detail = reply.exceptionDetails;
      if (detail.exception?.objectId) await cdp('Runtime.releaseObject', { objectId: detail.exception.objectId });
      throw Error('EVALUATE_FAILED:' + (detail.exception?.description ?? detail.text));
    }
    assert(!reply.result.objectId && !('unserializableValue' in reply.result));
    const envelope = reply.result.value; assert(envelope && Array.isArray(envelope.missing));
    for (const path of envelope.missing) {
      if (!path.length) return undefined;
      let owner = envelope.value; for (const key of path.slice(0, -1)) owner = owner[key];
      Object.defineProperty(owner, path.at(-1), { value: undefined, writable: true, enumerable: true, configurable: true });
    }
    return envelope.value;
  }
  const data = async (method, args) => Buffer.from(await main(method, args));
  return {
    js, consoleErrors, counters,
    mainMemory: () => main('main-memory'), resourceCount: () => main('audio-count'),
    async preflight() {
      const rows = [];
      for (const code of ['void 0', 'null', '({unicode:"中文",number:17,flag:true,rows:[{},[],null],absent:undefined})', 'Promise.resolve({rows:[1,"ok"],state:"ready"})']) {
        const direct = await main('preflight-value', [code]), remote = await js(code);
        assert.deepEqual(remote, direct); rows.push({ code, matched: true });
      }
      for (const evaluate of [code => main('preflight-value', [code]), js]) {
        await assert.rejects(evaluate('Promise.reject(Error("N08_EXPECTED_EVALUATION_FAILURE"))'), /N08_EXPECTED_EVALUATION_FAILURE/u);
      }
      return { rows, errorRejectedBoth: true, pid: process.pid, versions: process.versions };
    },
    app: {
      getAppMetrics: () => main('app-metrics'),
      async finish(code) {
        await main('finish', [code, { counters, workerMemory: process.memoryUsage() }]);
        finished = true; socket.close(); parentPort.close();
      },
    },
    win: {
      setContentSize: (...args) => main('set-content-size', args),
      webContents: {
        insertCSS: (...args) => main('insert-css', args),
        getZoomFactor: () => main('get-zoom'), setZoomFactor: (...args) => main('set-zoom', args),
        sendInputEvent: (...args) => main('send-input', args),
        async capturePage(...args) { const bytes = await data('capture-page', args); return { toPNG: () => bytes }; },
        debugger: { isAttached: () => true, attach() { throw Error('OBSERVER_CDP_ALREADY_CONNECTED'); }, sendCommand: cdp },
      },
    },
    nativeImage: { createFromBuffer(bytes) { return { toBitmap: () => data('bitmap', [Buffer.from(bytes).toString('base64')]) }; } },
  };
}
