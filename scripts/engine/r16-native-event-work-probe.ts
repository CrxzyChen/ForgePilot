/** Diagnostic only: successful calls, never retained-listener or memory counts. */
export function installNativeEventWorkProbe() {
  const targetIds = new WeakMap<object, number>();
  let serial = 0;
  type Row = { operation: string; event: string; targetKind: string; stack: string; calls: number; targets: Set<number> };
  const rows = new Map<string, Row>();
  const originals: Array<{ owner: object; name: string; descriptor: PropertyDescriptor }> = [];
  let overflow = false;
  const record = (target: object, operation: string, event: string) => {
    let id = targetIds.get(target);
    if (!id) { id = ++serial; targetIds.set(target, id); }
    const targetKind = target === window ? 'window' : target === document ? 'document'
      : target instanceof HTMLCanvasElement ? 'canvas' : target instanceof HTMLElement ? 'html'
        : target instanceof SVGElement ? 'svg' : 'other-event-target';
    const stack = (new Error().stack ?? '').split('\n').slice(3).join('\n');
    const key = JSON.stringify([operation, event, targetKind, stack]);
    let row = rows.get(key);
    if (!row) {
      if (rows.size >= 2048) { overflow = true; return; }
      row = { operation, event, targetKind, stack, calls: 0, targets: new Set() }; rows.set(key, row);
    }
    row.calls++; row.targets.add(id);
  };
  for (const name of ['addEventListener', 'removeEventListener']) {
    const owner = EventTarget.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(owner, name)!;
    if (typeof descriptor.value !== 'function' || !descriptor.configurable) throw Error('EVENT_METHOD_NOT_WRAPPABLE');
    originals.push({ owner, name, descriptor });
    Object.defineProperty(owner, name, { ...descriptor, value: function (this: EventTarget, ...args: unknown[]) {
      const result = Reflect.apply(descriptor.value, this, args);
      record(this, name, typeof args[0] === 'string' ? args[0] : '(non-string)');
      return result;
    } });
  }
  const global = globalThis as unknown as Record<string, { prototype?: object } | undefined>;
  const owners: object[] = [window];
  for (const name of ['Window', 'Document', 'HTMLElement', 'SVGElement', 'HTMLMediaElement', 'AudioScheduledSourceNode', 'BaseAudioContext', 'MessagePort', 'Worker']) {
    const owner = global[name]?.prototype;
    if (owner && !owners.includes(owner)) owners.push(owner);
  }
  const slots: Array<{ owner: string; name: string }> = [];
  const skipped: string[] = [];
  for (const [index, owner] of owners.entries()) {
    for (const name of Object.getOwnPropertyNames(owner)) {
      if (!/^on[a-z]+$/.test(name)) continue;
      const descriptor = Object.getOwnPropertyDescriptor(owner, name)!;
      if (!descriptor.set || !descriptor.configurable) { skipped.push(index + ':' + name); continue; }
      originals.push({ owner, name, descriptor }); slots.push({ owner: String(index), name });
      // The wrapper forwards the actual native receiver with Reflect.apply.
      // oxlint-disable-next-line typescript/unbound-method
      const setter = descriptor.set;
      Object.defineProperty(owner, name, { ...descriptor, set: function (this: EventTarget, value: unknown) {
        Reflect.apply(setter, this, [value]);
        record(this, value === null ? 'set-null' : 'set-' + typeof value, name);
      } });
    }
  }
  const flush = () => {
    const result = { overflow, serial, rows: [...rows.values()].map(row => ({ ...row, targets: [...row.targets] })) };
    rows.clear(); return result;
  };
  // Exercise native once/abort/options getters and IDL setters on detached targets.
  const event = new EventTarget(); let calls = 0, captureReads = 0;
  const callback = () => calls++;
  event.addEventListener('r16-test', callback, { once: true, get capture() { captureReads++; return false; } });
  event.dispatchEvent(new Event('r16-test')); event.dispatchEvent(new Event('r16-test'));
  const controller = new AbortController();
  event.addEventListener('r16-test', callback, { signal: controller.signal }); controller.abort();
  event.dispatchEvent(new Event('r16-test')); event.removeEventListener('r16-test', callback);
  const button = document.createElement('button'); button.onclick = callback; button.click(); button.onclick = null; button.click();
  if (calls !== 2 || captureReads !== 1) throw Error('EVENT_PROBE_CHANGED_NATIVE_SEMANTICS');
  flush();
  return { slots, skipped, selfCheck: { calls, captureReads }, flush,
    restore() {
      for (const { owner, name, descriptor } of originals) Object.defineProperty(owner, name, descriptor);
      for (const { owner, name, descriptor } of originals) {
        const actual = Object.getOwnPropertyDescriptor(owner, name)!;
        for (const key of ['value', 'get', 'set', 'writable', 'enumerable', 'configurable'] as const)
          if (actual[key] !== descriptor[key]) throw Error('EVENT_DESCRIPTOR_NOT_RESTORED');
      }
      return { restored: true, descriptors: originals.length, overflow };
    }
  };
}
