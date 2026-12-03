// Appended only to the isolated measurement module. No product protocol export.
const __r16AudioLedger = {
  events: [], bytes: 0, overflow: false, errors: [], elapsedMs: 0,
  owners: new WeakMap(), ownerCount: 0,
};
function __r16RecordAudio(owner, data) {
  const begin = performance.now();
  try {
    if (!__r16AudioLedger.owners.has(owner))
      __r16AudioLedger.owners.set(owner, ++__r16AudioLedger.ownerCount);
    const row = { index: __r16AudioLedger.events.length,
      owner: __r16AudioLedger.owners.get(owner), atMs: begin,
      ...data, work: owner.work };
    const bytes = new TextEncoder().encode(JSON.stringify(row)).byteLength;
    if (__r16AudioLedger.events.length >= 8192 || __r16AudioLedger.bytes + bytes > 2097152)
      __r16AudioLedger.overflow = true;
    else {
      __r16AudioLedger.events.push(row);
      __r16AudioLedger.bytes += bytes;
    }
  } catch (error) {
    if (__r16AudioLedger.errors.length < 8) __r16AudioLedger.errors.push(String(error));
  } finally { __r16AudioLedger.elapsedMs += performance.now() - begin; }
}
for (const name of ['update', 'unavailable', 'replaceDevice', 'dispose']) {
  const original = NativeStudioAudioOutputV2.prototype[name];
  NativeStudioAudioOutputV2.prototype[name] = function (...args) {
    __r16RecordAudio(this, { op: name + '-before' });
    try {
      const result = Reflect.apply(original, this, args);
      __r16RecordAudio(this, { op: name + '-return' });
      return result;
    } catch (error) {
      __r16RecordAudio(this, { op: name + '-throw', error: String(error) });
      throw error;
    }
  };
}
const __r16InspectAudio = () => ({ events: __r16AudioLedger.events.slice(), bytes: __r16AudioLedger.bytes,
  overflow: __r16AudioLedger.overflow, errors: __r16AudioLedger.errors.slice(),
  elapsedMs: __r16AudioLedger.elapsedMs, ownerCount: __r16AudioLedger.ownerCount,
  limits: { events: 8192, bytes: 2097152 }, qualification: 'NOT_RUN' });
globalThis.__r16AudioSourceWork = {
  record: __r16RecordAudio,
  inspect: __r16InspectAudio,
  // Regression harness only: every drained result is persisted, including failures.
  drain: () => {
    const result = __r16InspectAudio();
    __r16AudioLedger.events = []; __r16AudioLedger.bytes = 0;
    __r16AudioLedger.overflow = false; __r16AudioLedger.errors = [];
    __r16AudioLedger.elapsedMs = 0;
    return result;
  },
};
