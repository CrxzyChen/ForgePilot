import { Worker } from 'node:worker_threads';
import { ipcMain, MessageChannelMain } from 'electron';

// Diagnostic aggregates only. No payload is retained, serialized, or modified.
export function installMainMessageObserver() {
  const rows = new Map();
  const errors = [];
  let closed = false;
  function observe(label, value) {
    if (closed) return;
    try {
      if (!rows.has(label)) {
        if (rows.size >= 256) throw Error('MESSAGE_LABEL_CAPACITY');
        rows.set(label, { label, calls: 0, objects: 0, arrays: 0, properties: 0,
          keyUnits: 0, stringUnits: 0, binaryBytes: 0, primitives: 0,
          aliases: 0, accessors: 0, opaque: 0, truncated: 0, maximumNodes: 0 });
      }
      const row = rows.get(label), seen = new WeakSet();
      row.calls++;
      let nodes = 0;
      function walk(v, depth) {
        if (++nodes > 100000 || depth > 64) { row.truncated++; return; }
        if (typeof v === 'string') { row.stringUnits += v.length; return; }
        if (!v || typeof v !== 'object') { row.primitives++; return; }
        if (seen.has(v)) { row.aliases++; return; }
        seen.add(v);
        if (ArrayBuffer.isView(v)) { row.binaryBytes += v.byteLength; return; }
        if (v instanceof ArrayBuffer || v instanceof SharedArrayBuffer) { row.binaryBytes += v.byteLength; return; }
        const array = Array.isArray(v), prototype = Object.getPrototypeOf(v);
        if (!array && prototype !== Object.prototype && prototype !== null) { row.opaque++; return; }
        if (array) row.arrays++; else row.objects++;
        for (const key of Object.keys(v)) {
          const descriptor = Object.getOwnPropertyDescriptor(v, key);
          row.properties++; row.keyUnits += key.length;
          if (!descriptor || !Object.hasOwn(descriptor, 'value')) { row.accessors++; continue; }
          walk(descriptor.value, depth + 1);
          if (nodes > 100000) break;
        }
      }
      walk(value, 0); row.maximumNodes = Math.max(row.maximumNodes, nodes);
    } catch (error) { if (errors.length < 32) errors.push(String(error)); }
  }
  function settled(label, result) {
    if (result && typeof result.then === 'function') {
      void result.then(value => observe(label + ':reply', value), () => observe(label + ':rejected', undefined));
    } else observe(label + ':reply', result);
    return result;
  }
  const kind = value => typeof value?.kind === 'string'
    ? value.kind + (value.kind === 'request' && typeof value.op === 'string' ? ':' + value.op : '') : 'other';
  // oxlint-disable-next-line typescript/unbound-method -- Reflect.apply preserves the original receiver.
  const post = Worker.prototype.postMessage;
  Worker.prototype.postMessage = function (...args) {
    observe('worker:out:' + kind(args[0]), args[0]);
    return Reflect.apply(post, this, args);
  };
  // oxlint-disable-next-line typescript/unbound-method -- Reflect.apply preserves the original receiver.
  const emit = Worker.prototype.emit;
  Worker.prototype.emit = function (...args) {
    if (args[0] === 'message') observe('worker:in:' + kind(args[1]), args[1]);
    return Reflect.apply(emit, this, args);
  };
  // oxlint-disable-next-line typescript/unbound-method -- Reflect.apply preserves the original receiver.
  const handle = ipcMain.handle;
  ipcMain.handle = function (channel, listener) {
    return Reflect.apply(handle, this, [channel, function (...args) {
      observe('ipc:invoke:' + channel, args.slice(1));
      return settled('ipc:invoke:' + channel, Reflect.apply(listener, this, args));
    }]);
  };
  // Discover the installed port prototype without opening a consumer/window.
  const channel = new MessageChannelMain(), prototype = Object.getPrototypeOf(channel.port1);
  const portPost = prototype.postMessage;
  if (typeof portPost !== 'function' || channel.port1.postMessage !== portPost) throw Error('PORT_HOOK_UNAVAILABLE');
  prototype.postMessage = function (...args) {
    observe('port:out:' + kind(args[0]), args[0]);
    return Reflect.apply(portPost, this, args);
  };
  channel.port1.close(); channel.port2.close();
  return {
    attach(webContents) {
      const send = webContents.send;
      webContents.send = function (channel, ...args) {
        observe('ipc:send:' + channel, args);
        return Reflect.apply(send, this, [channel, ...args]);
      };
      const execute = webContents.executeJavaScript;
      webContents.executeJavaScript = function (...args) {
        observe('observer:executeJavaScript', args);
        return settled('observer:executeJavaScript', Reflect.apply(execute, this, args));
      };
      const command = webContents.debugger.sendCommand;
      webContents.debugger.sendCommand = function (method, ...args) {
        observe('observer:cdp:' + method, args);
        return settled('observer:cdp:' + method, Reflect.apply(command, this, [method, ...args]));
      };
    },
    finish() {
      closed = true;
      return { identity: 'r16-main-message-shape/1', rows: [...rows.values()], errors,
        limits: 'Counts observed call attempts and plain-data graph units, not actual wire bytes, V8 allocation bytes, queue size, retained size or RSS. Binary view spans counted individually; aliased objects visited once per observation. Extra traversal allocates and perturbs timing. No raw payloads retained.' };
    },
  };
}
