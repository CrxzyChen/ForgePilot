// Appended only to a private, byte-prefix-preserving copy of the verified preload.
(() => {
  // oxlint-disable-next-line typescript/no-require-imports -- Appended to Electron's existing sandboxed CommonJS preload, without rebuilding it.
  const { contextBridge } = require('electron');
  const NativeChannel = globalThis.MessageChannel;
  const rows = [];
  globalThis.MessageChannel = class extends NativeChannel {
    constructor() {
      super();
      const port = this.port1;
      // oxlint-disable-next-line typescript/unbound-method -- Reflect.apply below preserves the caller's original receiver.
      const post = port.postMessage;
      let row;
      port.postMessage = function (...args) {
        const result = Reflect.apply(post, this, args);
        const data = args[0];
        if (data?.version === 'full-state-relay/1' && data.kind === 'state') {
          if (!row) {
            row = { sent: 0, acknowledged: 0, maximum: 0, invalid: 0, histogram: Array(257).fill(0) };
            rows.push(row);
            port.addEventListener('message', ({ data: control }) => {
              if (control?.version !== 'full-state-relay/1' || control.kind !== 'ack') return;
              if (control.serial !== row.acknowledged + 1 || control.serial > row.sent) row.invalid++;
              row.acknowledged = control.serial;
            });
          }
          if (data.serial !== row.sent + 1) row.invalid++;
          row.sent = data.serial;
          const pending = row.sent - row.acknowledged;
          if (!Number.isInteger(pending) || pending < 1 || pending > 256) row.invalid++;
          else row.histogram[pending]++;
          row.maximum = Math.max(row.maximum, pending);
        }
        return result;
      };
    }
  };
  contextBridge.exposeInMainWorld('r16FullStateQueue', {
    snapshot: () => rows.map(row => ({ ...row, histogram: row.histogram.slice() })),
  });
})();
